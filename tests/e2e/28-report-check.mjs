import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1360, height: 940 } });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.setDefaultTimeout(9000);
await page.route('https://tile.openstreetmap.org/**', r => r.fulfill({
    contentType: 'image/svg+xml', headers: { 'Access-Control-Allow-Origin': '*' },
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"/>'
}));
const click = id => page.click('#' + id);
const rows = page.locator('#review-results button');
const button = text => rows.filter({ hasText: text }).first();
const close = () => page.click('#report-review button[value="close"]');
const project = () => page.evaluate(() => {
    const { survey, markers } = serializeProject();
    return { survey, markers, historyIndex, saved: localStorage.getItem(AUTOSAVE_KEY) };
});
async function review(paper = 'screen') {
    await click('export-image-btn');
    await page.selectOption('#export-paper', paper);
    await click('report-check');
    await page.waitForSelector('#report-review[open]');
}
async function batchReview() {
    await click('batch-check');
    await page.waitForSelector('#report-review[open]');
}

try {
    await page.goto(process.env.BASE_URL);
    await page.evaluate(async () => {
        await document.fonts.ready;
        const point = map.getCenter();
        const counts = Array.from({ length: 16 }, (_, i) => i === 1 ? { am: 0 } : { am: i, pm: 0 });
        loadProject({ survey: { tmc: [
            { id: 1, name: 'แยก <ทดสอบ>', point, size: 336, offset: [250, 0], counts, period: 'both' },
            { id: 2, point: { lat: 0, lng: 0 }, counts: [{}] }
        ] } });
        recordHistory();
        autosaveNow();
    });
    const initial = await project();
    await review();
    assert.equal(await rows.count(), 1);
    assert.match(await rows.first().innerText(), /<ทดสอบ>.*1 ช่อง/);
    assert.match(await rows.first().innerText(), /เหนือ → ใต้ · เย็น/);
    assert.deepEqual(await project(), initial);
    await close();
    await page.check('#frame-fade');
    await click('export-legend-edit');
    await page.fill('#legend-size', '130');
    await page.click('#legend-sizer button:last-child');
    await page.locator('.tmc-handle').first().click();
    await page.fill('#tmc-scale', '370');
    await click('tmc-size-close');
    await click('report-check');
    await rows.first().click();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'tmc-1-pm');
    await page.fill('#tmc-1-pm', '0');
    await click('tmc-save');
    await click('report-check');
    assert.equal(await rows.count(), 0);
    assert.deepEqual(await page.evaluate(() => [tmc.serialize().find(d => d.id === 1).size, activeLayout().baseFade, activeLegendLayout().size]),
        [370, 45, 130]);
    await close();
    await click('export-cancel-btn');
    const edited = (await project()).survey;
    assert.equal(edited.tmc[0].counts[1].pm, 0);
    assert.equal(edited.tmc[0].size, 336);
    assert.deepEqual(edited.layout, initial.survey.layout);
    assert.equal(edited.legendLayout, undefined);
    await page.keyboard.press('Control+z');
    assert.deepEqual((await project()).survey, initial.survey);
    console.log('PASS active direction and period, zero, outside frame, targeted entry and undo from review');

    await page.evaluate(() => {
        const data = serializeProject();
        const d = data.survey.tmc[0];
        d.size = 120;
        d.counts[1].pm = 0;
        d.offset = [160, 85];
        loadProject(data);
    });
    await review();
    assert.match(await button('ปรับขนาด').innerText(), /px/);
    await button('ปรับขนาด').click();
    await page.fill('#tmc-scale', '400');
    await click('tmc-size-close');
    await click('report-check');
    assert.equal(await rows.count(), 0);
    await close();
    await click('export-cancel-btn');
    assert.equal((await project()).survey.tmc[0].size, 120);
    await review('a4l');
    assert.match(await button('ปรับขนาด').innerText(), /pt/);
    await close();
    await page.selectOption('#export-dpi', '300');
    await click('report-check');
    assert.match(await button('ปรับขนาด').innerText(), /pt/);
    await close();
    await click('export-cancel-btn');
    console.log('PASS screen and paper type sizes, DPI-independent warning and temporary resizing');

    await page.evaluate(() => {
        const data = serializeProject();
        data.survey.hidden = ['tmc'];
        data.markers = ['PC-01','PC-02'].map(code => ({ pointType: 'ped', code, latlng: map.getCenter() }));
        loadProject(data);
        recordHistory();
        autosaveNow();
    });
    const original = await project();
    await review();
    assert.doesNotMatch(await page.innerText('#review-results'), /TMC/);
    await button('ซ้อนกับ').click();
    assert.equal(await page.locator('.report-locate').count(), 2);
    await click('report-check');
    await click('review-arrange');
    await page.waitForFunction(() => !getEl('review-results').textContent.includes('ซ้อนกับ'));
    await close();
    await click('export-cancel-btn');
    assert.deepEqual(await project(), original);
    console.log('PASS hidden TMC excluded, overlap located, rechecked layout isolated from project');
    await page.evaluate(() => {
        const point = map.getCenter();
        const item = { id: 7, point: { lat: point.lat, lng: point.lng }, period: 'am', size: 380,
            offset: [-270, 0], counts: Array.from({ length: 16 }, () => ({ am: 0, pm: 0 })) };
        const other = structuredClone(item);
        delete other.counts[9].pm;
        loadProject({ survey: { tmc: [item], active: 'ชุดเดิม',
            scenarios: [{ name: 'ชุดเดิม' }, { name: 'อนาคต', state: { tmc: [other] } }] } });
        recordHistory();
        autosaveNow();
    });
    await click('survey-tools-btn');
    await click('survey-more');
    await click('tab-views');
    page.once('dialog', d => d.accept('รวมแยก'));
    await click('view-add');
    await page.fill('#batch-start', '7');
    const saved = await project();
    await page.evaluate(() => {
        getEl('batch-check').click();
        if (!getEl('batch-progress').open) throw Error('Review has not started');
        getEl('batch-stop').click();
    });
    await page.waitForSelector('#batch-progress', { state: 'hidden' });
    assert.equal(await page.isVisible('#report-review'), false);
    assert.deepEqual(await project(), saved);
    await batchReview();
    assert.match(await page.innerText('#review-status'), /4 ภาพ/);
    assert.deepEqual(await page.locator('#review-results h4').allTextContents(), ['รูป 10 · รวมแยก · อนาคต · เย็น']);
    assert.deepEqual(await project(), saved);
    assert.equal(await page.evaluate(() => !!window.JSZip), false);
    await button('ไปกรอก').click();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'tmc-9-pm');
    assert.equal((await project()).survey.active, 'อนาคต');
    await page.fill('#tmc-9-pm', '9');
    await click('tmc-save');
    const result = (await project()).survey;
    assert.equal(result.tmc[0].counts[9].pm, 9);
    assert.equal(result.scenarios.find(s => s.name === 'ชุดเดิม').state.tmc[0].counts[9].pm, 0);
    console.log('PASS batch review checks each view, scenario and time, restores state and opens only the selected scenario');

    // A diagram can enter the paper before its numbered survey point.
    await page.evaluate(() => {
        loadProject({ survey: { tmc: [{ id: 1, name: 'วงริมภาพ', point: map.getCenter(), offset: [200, 190], size: 238,
            counts: Array.from({ length: 16 }, () => ({ am: 100 })) }] } });
        recordHistory();
    });
    await click('export-image-btn');
    await page.selectOption('#export-paper', 'a4l');
    const edge = () => page.evaluate(() => {
        const area = exportArea(), p = map.latLngToContainerPoint(tmc.serialize()[0].point);
        map.panBy([p.x - area.left - area.width / 3, p.y - area.top + 35], { animate: false });
    });
    await edge();
    const beforeEdge = (await project()).survey.tmc;
    await click('report-check');
    assert.match(await rows.first().innerText(), /วงริมภาพ.*พิกัดอยู่นอกกรอบ/);
    await button('ดูจุด').click();
    assert.deepEqual(await page.evaluate(() => clippedItems()), []);
    await edge();
    await click('export-pdf');
    await page.waitForSelector('#crop-warning[open]');
    assert.match(await page.innerText('#crop-items'), /พิกัดอยู่นอกกรอบ/);
    await page.click('#crop-warning [value=locate]');
    await page.waitForFunction(() => clippedItems().length === 0);
    assert.ok(await page.isVisible('#export-panel') && !await page.isVisible('#pdf-preview'));
    await click('export-cancel-btn');
    assert.deepEqual((await project()).survey.tmc, beforeEdge);
    console.log('PASS find the off-page TMC point from a visible diagram before export without changing survey data');
    assert.deepEqual(errors, []);
} finally {
    await browser.close();
}
