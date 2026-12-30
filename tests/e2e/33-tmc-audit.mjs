import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1360, height: 920 }, hasTouch: true });
const out = process.env.OUT_DIR, errors = [];
page.setDefaultTimeout(10000);
page.on('pageerror', e => errors.push(e.message));
await page.route('https://tile.openstreetmap.org/**', route => route.fulfill({
    headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#dfebf0"/></svg>'
}));
const click = id => page.click('#' + id);
const state = () => page.evaluate(() => serializeProject().survey);
const view = () => page.evaluate(() => [map.getCenter(), map.getZoom(), historyIndex]);
const tools = async () => { await click('survey-tools-btn'); await click('tab-tmc'); };
const first = async () => (await state()).tmc.find(d => d.id === 1);
const closeEditor = async id => {
    await click(id);
    await page.waitForFunction(() => !getEl('tmc-editor').open && !history.state?.tmcEditor);
};
async function download(id) {
    const [file] = await Promise.all([page.waitForEvent('download', { timeout: 45000 }), click(id)]);
    const path = out + '/' + file.suggestedFilename();
    await file.saveAs(path);
    return path;
}
try {
    await page.goto(process.env.BASE_URL);
    await page.evaluate(async () => {
        await document.fonts.ready;
        const data = [1, 2, 3].map(id => {
            const counts = Array.from({ length: 16 }, () => ({ am: 0, pm: 0 }));
            counts[1] = { am: id === 1 ? 100 : 115, pm: 90 };
            if (id === 1) counts[4] = { am: 50, pm: 0, pmprojectIn: 12 };
            if (id === 3) delete counts[1].pm;
            return { id, name: id === 1 ? '=1+1' : 'แยก ' + id, period: 'both', counts,
                point: map.containerPointToLatLng([id * 340, 465]), size: 220, offset: [0, -172] };
        });
        loadProject({ survey: { tmc: data, layout: { autoZoom: true }, links: [
            { out: [1, 2], in: [2, 0], limit: 10 }, { out: [2, 2], in: [3, 0], limit: 0 }
        ] } });
        recordHistory();
        autosaveNow();
    });
    const before = await first();
    await tools();
    await page.locator('#tmc-list button').filter({ hasText: 'แก้ไข' }).first().click();
    await page.locator('#tmc-directions button').nth(1).click();
    const toggle = page.locator('.tmc-exclude[data-slot="4"]').first();
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
    assert.match(await page.innerText('#tmc-conflict'), /ทิศห้าม 2 ช่อง.*E → S.*50/);
    assert.match(await page.innerText('#tmc-progress'), /6\/6/);
    assert.equal(await page.locator('#tmc-preview [data-move="1-0"]').count(), 0);
    await page.click('#tmc-totals summary');
    const outgoing = page.locator('#tmc-totals tbody').nth(2).locator('tr').first().locator('td').last();
    assert.equal(await outgoing.innerText(), '100');
    await page.fill('#tmc-4-am', '');
    assert.equal(await page.innerText('#tmc-total-status'), 'ครบทุกช่อง · ไม่นับ 1 ทิศ');
    assert.match(await page.innerText('#tmc-conflict'), /1 ช่อง.*12/);
    await click('tmc-conflict');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'tmc-4-pmprojectIn');
    await page.fill('#tmc-4-pmprojectIn', '0');
    assert.equal(await page.isVisible('#tmc-conflict'), false);
    await page.fill('#tmc-4-pmprojectIn', '12');
    await page.fill('#tmc-4-am', '50');
    await page.selectOption('#tmc-extra', 'none');
    await page.click('#arm-editor summary');
    await page.fill('#arm-count', '2');
    await page.selectOption('#tmc-missing', 'segment');
    assert.equal(await page.isVisible('#tmc-conflict'), false);
    await page.selectOption('#tmc-missing', '-1');
    await page.locator('#tmc-directions button').nth(1).click();
    assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
    assert.equal(await page.inputValue('#tmc-4-am'), '50');
    await closeEditor('tmc-save');
    const edited = await first();
    assert.deepEqual(edited.excluded, [4]);
    assert.deepEqual(edited.counts, before.counts);
    assert.deepEqual(edited.lanes[1], ['S', 'S']);
    await page.keyboard.press('Control+z');
    assert.deepEqual(await first(), before);
    await page.keyboard.press('Control+y');
    assert.deepEqual(await first(), edited);
    await page.evaluate(() => autosaveNow());
    await page.reload();
    assert.deepEqual(await first(), edited);
    console.log('PASS exclusion across periods and lanes, positive supplementary warning, absent vs zero, totals, undo and reload');

    await click('export-image-btn');
    await page.selectOption('#export-paper', 'screen');
    await click('report-check');
    const issue = page.locator('#review-results button').filter({ hasText: 'ทิศห้าม' });
    assert.match(await issue.innerText(), /ทิศห้าม 1 ช่อง/);
    await issue.click();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'tmc-4-am');
    await closeEditor('tmc-cancel');
    await click('export-cancel-btn');
    assert.deepEqual(await first(), edited);
    console.log('PASS preflight selects the exact prohibited movement and ignores hidden volume types');

    await tools();
    await page.locator('#survey-tmc summary').nth(1).click();
    assert.match(await page.innerText('#balance-results .excess'), /100 → 115.*\+15/);
    const saved = await state(), camera = await view();
    await click('balance-map');
    assert.equal(await page.locator('.balance-link').count(), 2);
    assert.equal(await page.locator('.balance-point').count(), 3);
    assert.match(await page.innerText('.balance-link.excess'), /01\/S → 02\/N.*\+15/s);
    assert.match(await page.innerText('.balance-link.ok'), /0 · ในเกณฑ์/);
    await page.screenshot({ path: out + '/balance-map.png' });
    await page.selectOption('#balance-time', 'pm');
    assert.equal(await page.locator('.balance-link.excess').count(), 0);
    assert.match(await page.innerText('.balance-link.unknown'), /ข้อมูลไม่ครบ/);
    await click('balance-close');
    assert.equal(await page.locator('.balance-link').count(), 0);
    assert.deepEqual(await state(), saved);
    assert.deepEqual(await view(), camera);
    console.log('PASS multiple directed map balances, limits, incomplete period and view restoration with auto zoom enabled');

    await tools();
    const xlsx = await readFile(await download('tmc-audit-xlsx'));
    const sheets = await page.evaluate(async bytes => {
        const book = new ExcelJS.Workbook();
        await book.xlsx.load(Uint8Array.from(bytes));
        return book.worksheets.map(sheet => sheet.getSheetValues().slice(1).map(row => row.slice(1)));
    }, [...xlsx]);
    const [issues, pairs, absent] = sheets;
    assert.deepEqual(issues.filter(row => row[3] === 'มีปริมาณในทิศห้าม').map(row => [row[2], row[8]]), [['=1+1', 50], ['=1+1', 12]]);
    assert.equal(issues.filter(row => row[3] === 'ยังไม่ได้กรอก').length, 1);
    assert.deepEqual(pairs.slice(1).map(row => [row[6] ?? null, row[8]]),
        [[15, 'เกินเกณฑ์'], [0, 'ในเกณฑ์'], [0, 'ในเกณฑ์'], [null, 'ข้อมูลไม่ครบ']]);
    assert.deepEqual(absent[1].slice(3, 7), ['E', 'S', 50, 0]);
    assert.match(await page.innerText('#tmc-audit-status'), /ข้อสังเกต 5 รายการ/);
    console.log('PASS downloaded Excel audit, literal formula-like name, signed differences, missing and numeric zero');

    await page.locator('#survey-tmc summary').first().click();
    const table = await download('tmc-xlsx');
    await page.setInputFiles('#tmc-file', table);
    await page.waitForFunction(() => getEl('tmc-source').value.includes('excluded'));
    await click('tmc-import');
    assert.match(await page.innerText('#tmc-import-summary'), /ตรงกันทุกช่อง/);
    await click('tmc-import-cancel');
    await click('survey-more');
    await click('tab-cases');
    await page.fill('#case-name', 'ทดสอบ');
    await click('case-copy');
    await click('tab-tmc');
    await page.fill('#tmc-source', 'id,from,to,am\n1,E,S,60');
    await click('tmc-import');
    assert.match(await page.innerText('#tmc-import-summary'), /ทิศห้าม 2 ช่อง/);
    await click('tmc-import-apply');
    await page.waitForFunction(() => getEl('tmc-feedback').textContent.startsWith('นำเข้าแล้ว'));
    assert.deepEqual((await first()).excluded, [4]);
    await page.fill('#tmc-source', 'id,from,to,excluded\n1,E,S,0');
    await click('tmc-import');
    assert.match(await page.innerText('#tmc-import-list'), /สถานะทิศทาง/);
    await click('tmc-import-apply');
    await page.waitForFunction(() => getEl('tmc-feedback').textContent.startsWith('นำเข้าแล้ว'));
    assert.equal((await first()).excluded, undefined);
    assert.equal((await first()).counts[4].am, 60);
    await click('survey-more');
    await click('tab-cases');
    await page.selectOption('#case-select', 'ปัจจุบัน');
    assert.deepEqual(await first(), edited);
    console.log('PASS XLSX round trip, omitted flag retention, explicit reactivation and scenario independence');

    await click('survey-close');
    await page.setViewportSize({ width: 320, height: 670 });
    await tools();
    await page.tap('#balance-map');
    assert.ok(await page.evaluate(() => {
        const labels = [...document.querySelectorAll('.balance-link,.balance-point')].map(node => node.getBoundingClientRect());
        return labels.length === 5 && labels.every((a, i) => a.left >= 0 && a.right <= innerWidth &&
            labels.slice(i + 1).every(b => a.right < b.left || a.left > b.right || a.bottom < b.top || a.top > b.bottom));
    }));
    await page.screenshot({ path: out + '/balance-map-mobile.png' });
    await page.tap('#balance-close');
    await page.evaluate(() => {
        const point = map.getCenter();
        loadProject({ survey: { tmc: [
            { id: 1, point, geometry: 'segment', excluded: [1, 9], counts: [{}, { am: 0 }] },
            { id: 2, point, geometry: 'segment', counts: [{}, { am: 0 }] }
        ], links: [{ out: [1, 2], in: [2, 0], limit: 0 }] } });
    });
    assert.match(await page.textContent('#balance-results'), /ไม่มีทิศที่นับ/);
    assert.deepEqual(await page.evaluate(() => tmc.missingBase(tmc.serialize()[0])), []);
    console.log('PASS mobile balance labels clear their endpoints and absent directions are never measured zeros');

    await page.evaluate(() => {
        const counts = Array.from({ length: 36 }, () => ({ am: 0 }));
        counts[34].am = 62;
        loadProject({ survey: { tmc: [{ id: 1, point: map.getCenter(), geometry: 'six',
            excluded: [-1, 34, 34, 36, 0.5, '1'], counts }] } });
    });
    assert.deepEqual((await first()).excluded, [34]);
    assert.equal(await page.locator('.tmc-bubble [data-move="B-A"]').count(), 0);
    await tools();
    await page.locator('#tmc-list button').filter({ hasText: 'แก้ไข' }).first().tap();
    await page.tap('#tmc-conflict');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'tmc-34-am');
    assert.ok(await page.evaluate(() => ['tmc-editor', 'tmc-form', 'tmc-inputs'].every(id => {
        const el = getEl(id);
        return el.scrollWidth <= el.clientWidth + 1;
    })));
    await page.screenshot({ path: out + '/tmc-excluded-mobile.png' });
    await page.tap('.tmc-exclude[data-slot="34"]');
    assert.equal(await page.locator('#tmc-preview [data-move="B-A"]').count(), 1);
    assert.deepEqual(errors, []);
    console.log('PASS six-arm B to A, invalid flag guard, mobile warning and retained value on reactivation');
} finally {
    await browser.close();
}
