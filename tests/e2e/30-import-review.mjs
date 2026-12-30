import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1320, height: 920 }, hasTouch: true });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.setDefaultTimeout(10000);
await page.route('https://tile.openstreetmap.org/**', route => route.fulfill({
    headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"/>'
}));
const click = id => page.click('#' + id);
const state = () => page.evaluate(() => ({
    survey: serializeProject().survey, index: historyIndex, saved: localStorage.getItem(AUTOSAVE_KEY)
}));
const review = async () => {
    await click('tmc-import');
    await page.waitForSelector('#tmc-import-review[open]');
};
const apply = async () => {
    await click('tmc-import-apply');
    await page.waitForFunction(() => getEl('tmc-feedback').textContent.startsWith('นำเข้าแล้ว'));
};
const cells = kind => page.locator('#tmc-import-list tr[data-kind=' + kind + ']');
const shot = name => page.screenshot({ path: process.env.OUT_DIR + '/import-' + name + '.png' });
const openTable = async () => {
    if (!await page.isVisible('#survey-tools')) await click('survey-tools-btn');
    if (!await page.isVisible('#survey-tmc')) await click('tab-tmc');
    if (!await page.isVisible('#tmc-source')) await page.locator('#survey-tmc summary').first().click();
};

try {
    await page.goto(process.env.BASE_URL);
    await page.evaluate(() => {
        const counts = Array.from({ length: 16 }, () => ({}));
        counts[1] = { am: 10, pm: 0, amprojectIn: 22 };
        counts[4] = { am: 0 };
        counts[9] = { am: 52, pm: 82 };
        loadProject({ survey: { tmc: [{ id: 1, name: 'จุดเดิม', point: map.getCenter(), period: 'both', counts }] } });
        recordHistory();
        autosaveNow();
    });
    await openTable();
    const before = await state();
    const csv = [
        'id,name,lat,lng,from,to,am,pm',
        '1,,,,N,S,0,', '1,,,,S,N,,123', '1,,,,E,S,0,8',
        '2,<img src=x onerror=alert(1)>,13.75,100.5,N,S,17,22'
    ].join('\n');
    await page.setInputFiles('#tmc-file', { name: 'เปรียบเทียบ.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await page.waitForFunction(() => getEl('tmc-source').value.includes('123'));
    await review();
    assert.ok(await page.isChecked('#tmc-import-keep'));
    assert.match(await page.innerText('#tmc-import-summary'), /จุดใหม่ 1.*อัปเดต 1 จุด.*รวม 8 ช่อง/);
    assert.deepEqual(await Promise.all(['add', 'change', 'keep', 'clear'].map(kind => cells(kind).count())), [6, 2, 3, 0]);
    assert.equal(await page.locator('#tmc-import-list img').count(), 0);
    assert.match(await page.innerText('#tmc-import-list'), /<img src=x/);
    const north = cells('change').filter({ hasText: 'N → S' });
    assert.equal(await north.locator('td').nth(1).textContent(), '10');
    assert.equal(await north.locator('td').last().textContent(), '0เปลี่ยน');
    await click('tmc-import-clear');
    assert.equal(await cells('clear').count(), 3);
    assert.equal(await cells('clear').filter({ hasText: 'N → S' }).locator('td').nth(1).textContent(), '0');
    await shot('desktop');
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#tmc-import-review', { state: 'hidden' });
    assert.deepEqual(await state(), before);
    console.log('PASS CSV preview shows additions, changes, blank candidates and escaped names without touching history or autosave');

    await review();
    assert.ok(await page.isChecked('#tmc-import-keep'));
    await apply();
    const kept = await state();
    assert.equal(kept.index, before.index + 1);
    const [one, two] = kept.survey.tmc;
    assert.equal(one.name, 'จุดเดิม');
    assert.deepEqual(one.counts[1], { am: 0, pm: 0, amprojectIn: 22 });
    assert.deepEqual(one.counts[9], { am: 52, pm: 123 });
    assert.deepEqual(one.counts[4], { am: 0, pm: 8 });
    assert.deepEqual(two.counts[1], { am: 17, pm: 22 });
    assert.deepEqual(JSON.parse(kept.saved).survey.tmc, kept.survey.tmc);
    await page.keyboard.press('Control+z');
    assert.deepEqual((await state()).survey, before.survey);
    console.log('PASS safe default retains existing values, imports explicit zero and new points, and undoes in one step');

    await openTable();
    const bytes = await page.evaluate(async () => {
        if (!window.ExcelJS) await loadScript('https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js');
        const book = new ExcelJS.Workbook();
        book.addWorksheet('TMC').addRows([
            ['id', 'from', 'to', 'am', 'pm'], [1, 'N', 'S', null, 19], [1, 'S', 'N', 0, null]
        ]);
        return Array.from(new Uint8Array(await book.xlsx.writeBuffer()));
    });
    await page.setInputFiles('#tmc-file', { name: 'ทดสอบ.xlsx',
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(bytes) });
    await page.waitForFunction(() => getEl('tmc-source').value.includes('19'));
    await review();
    await click('tmc-import-clear');
    assert.equal(await cells('clear').count(), 2);
    await apply();
    const cleared = (await state()).survey.tmc[0];
    assert.deepEqual(cleared.counts[1], { pm: 19, amprojectIn: 22 });
    assert.deepEqual(cleared.counts[9], { am: 0 });
    assert.equal(cleared.name, 'จุดเดิม');
    await page.keyboard.press('Control+z');
    assert.deepEqual((await state()).survey, before.survey);
    console.log('PASS actual Excel import clears selected blanks while preserving absent columns and opposite movements');

    await openTable();
    const many = ['id,lat,lng,from,to,am,pm', ...Array.from({ length: 11 }, (_, i) =>
        [20 + i, 13.75, 100.51, 'N', 'S', 123456, 0].join(','))];
    await page.fill('#tmc-source', many.join('\n').replaceAll(',', '\t'));
    await page.setViewportSize({ width: 320, height: 640 });
    await review();
    assert.equal(await cells('add').count(), 40);
    await page.tap('#tmc-import-next');
    assert.equal(await cells('add').count(), 4);
    await page.tap('#tmc-import-prev');
    await shot('mobile');
    for (const [width, height] of [[320, 640], [844, 390]]) {
        await page.setViewportSize({ width, height });
        assert.ok(await page.evaluate(() => [getEl('tmc-import-review'), getEl('tmc-import-list')].every(el =>
            el.scrollWidth <= el.clientWidth + 1) && getEl('tmc-import-apply').getBoundingClientRect().bottom <= innerHeight));
    }
    await page.tap('#tmc-import-cancel');
    assert.deepEqual((await state()).survey, before.survey);
    console.log('PASS paged TSV review, mobile and landscape controls, cancellation');

    await page.setViewportSize({ width: 1320, height: 920 });
    await page.evaluate(() => {
        tmc.restore([{ ...tmc.serialize()[0], geometry: 'segment', lanes: [['L', 'SR']], angles: [18] }]);
        recordHistory();
    });
    await page.fill('#tmc-source', 'id,from,to,am\n1,N,S,77');
    await review();
    await apply();
    const segment = (await state()).survey.tmc[0];
    assert.deepEqual(segment.lanes[0], ['L', 'SR']);
    assert.equal(segment.angles[0], 18);
    assert.equal(segment.counts[1].am, 77);
    console.log('PASS omitted bearing and lane columns preserve hidden segment settings');

    await page.fill('#tmc-source', 'id,from,to,am\n1,N,S,555');
    await review();
    await page.evaluate(() => {
        getEl('case-name').value = 'สำเนา';
        getEl('case-copy').click();
    });
    assert.equal(await page.isVisible('#tmc-import-review'), false);
    assert.equal(await page.inputValue('#tmc-source'), '');
    assert.deepEqual((await state()).survey.tmc, [segment]);
    assert.equal((await state()).survey.active, 'สำเนา');
    // A slow local read must not overwrite the next scenario's paste box.
    await page.evaluate(() => {
        File.prototype.arrayBuffer = () => new Promise(resolve => { window.finishRead = resolve; });
    });
    await page.setInputFiles('#tmc-file', { name: 'late.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await page.waitForFunction(() => !!window.finishRead);
    await page.evaluate(() => {
        getEl('case-select').value = 'ปัจจุบัน';
        getEl('case-select').dispatchEvent(new Event('change'));
        window.finishRead(new TextEncoder().encode('id,from,to,am\n1,N,S,999').buffer);
    });
    assert.equal(await page.inputValue('#tmc-source'), '');
    assert.equal(await page.textContent('#tmc-feedback'), '');
    assert.deepEqual(errors, []);
    console.log('PASS switching scenarios invalidates the pending preview and stale asynchronous file read');
} finally {
    await browser.close();
}
