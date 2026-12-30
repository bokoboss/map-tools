import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, hasTouch: true });
page.setDefaultTimeout(9000);
const errors = [];
page.on('pageerror', error => errors.push(error.message));
await page.route('https://tile.openstreetmap.org/**', route => route.fulfill({
    headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#7799ae"/></svg>'
}));
const click = id => page.click('#' + id);
const mapKey = page.locator('#map .survey-legend');
const frameKey = page.locator('#export-frame .survey-legend');
const close = () => page.click('.legend-tools button:last-child');
const edit = async (framed = false) => {
    if (framed) await click('export-legend-edit');
    else await mapKey.locator('button').click();
    if (!await page.isVisible('#legend-scope')) await page.click('#legend-options summary');
};
const snapshot = () => page.evaluate(() => {
    recordHistory();
    autosaveNow();
    return { layout: serializeProject().survey.legendLayout, historyIndex, saved: localStorage.getItem(AUTOSAVE_KEY) };
});
const name = '<img src=x onerror=alert(1)> จุดนับ';
try {
    await page.goto(process.env.BASE_URL);
    await page.evaluate(async () => {
        await document.fonts.ready;
        const point = map.getCenter(), edge = map.containerPointToLatLng([65, 450]);
        const far = { lat: point.lat + 2, lng: point.lng };
        loadProject({ markers: [
            { pointType: 'mb', latlng: point }, { pointType: 'mb', latlng: edge },
            { pointType: 'mb', latlng: far }, { pointType: 'od', latlng: far },
            { pointType: 'ped', latlng: point }, { pointType: 'uturn', latlng: point }
        ], survey: { hidden: ['ped'], tmc: [
            { id: 1, point: edge, period: 'am', counts: [{ am: 15 }] },
            { id: 2, point: far, period: 'pm', counts: [{ pm: 30 }] }
        ] } });
    });
    const initial = await snapshot();
    assert.match(await mapKey.innerText(), /3 จุด/);
    assert.doesNotMatch(await mapKey.innerText(), /นับคนเดิน/);
    await edit();
    await page.selectOption('#legend-scope', 'frame');
    await close();
    assert.match(await mapKey.innerText(), /2 จุด/);
    assert.doesNotMatch(await mapKey.innerText(), /OD|เย็น/);
    assert.match(await mapKey.innerText(), /เช้า/);
    assert.equal((await snapshot()).historyIndex, initial.historyIndex + 1);
    await page.keyboard.press('Control+z');
    assert.match(await mapKey.innerText(), /3 จุด/);
    await page.keyboard.press('Control+y');
    await page.evaluate(() => map.panBy([155, 0], { animate: false }));
    assert.doesNotMatch(await mapKey.innerText(), /2 จุด|เช้า/);
    await page.evaluate(() => map.panBy([-155, 0], { animate: false }));
    assert.match(await mapKey.innerText(), /2 จุด/);
    console.log('PASS project and viewport counts, hidden types, TMC periods, pan, undo and redo');

    const before = await snapshot();
    await click('export-image-btn');
    assert.doesNotMatch(await frameKey.innerText(), /2 จุด|เช้า|เย็น|OD/);
    await edit(true);
    await page.fill('#legend-heading', 'รายการสำรวจ');
    await page.fill('[data-entry=mb]', name);
    await page.click('#legend-entries > div:has([data-entry=mb]) button:first-of-type');
    await page.uncheck('#legend-counts');
    await page.selectOption('#legend-columns', '2');
    await page.fill('#legend-font', '18');
    await page.fill('#legend-background', '#17324a');
    await page.fill('#legend-opacity', '85');
    await close();
    assert.equal(await frameKey.locator('.survey-legend-count,img').count(), 0);
    assert.equal(await frameKey.locator('.survey-legend-title').innerText(), 'รายการสำรวจ');
    assert.equal(await frameKey.locator('.survey-legend-row').first().innerText(), name);
    assert.equal(await frameKey.locator('.legend-columns .survey-legend-row').count(), 2);
    assert.deepEqual(await frameKey.evaluate(el => [el.style.fontSize, el.style.backgroundColor]), ['18px', 'rgba(23, 50, 74, 0.85)']);
    await frameKey.locator('button').press('ArrowRight');
    assert.deepEqual(await snapshot(), before);
    page.once('dialog', dialog => dialog.accept('รายการในกรอบ'));
    await click('save-frame');
    await click('export-cancel-btn');
    assert.deepEqual((await snapshot()).layout, before.layout);
    await page.reload();
    await click('survey-tools-btn');
    await click('survey-more');
    await click('tab-views');
    await page.locator('#view-list button').first().click();
    await frameKey.waitFor();
    assert.equal(await frameKey.locator('.survey-legend-row').first().innerText(), name);
    assert.equal(await frameKey.locator('.survey-legend-count').count(), 0);
    await page.screenshot({ path: process.env.OUT_DIR + '/legend-options.png' });
    await click('apply-layout');
    await click('export-cancel-btn');
    assert.equal((await snapshot()).layout.columns, 2);
    assert.match(await mapKey.innerText(), /เช้า/);
    console.log('PASS editable names escaped, reordering, two columns, style, preview isolation, saved view and apply');

    await page.setViewportSize({ width: 320, height: 700 });
    await click('export-image-btn');
    await click('export-collapse');
    await page.evaluate(() => map.panBy([1600, 0], { animate: false }));
    assert.equal(await frameKey.count(), 0);
    await edit(true);
    await page.selectOption('#legend-scope', 'project');
    assert.ok(await frameKey.isVisible());
    assert.ok(await page.locator('#legend-sizer').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await page.screenshot({ path: process.env.OUT_DIR + '/legend-options-mobile.png' });
    await click('legend-reset');
    await close();
    assert.equal(await frameKey.locator('.survey-legend-count').count(), 3);
    await click('export-cancel-btn');
    await page.evaluate(() => {
        const p = serializeProject();
        p.survey.legendLayout = { x: 0, y: 1, size: 100, background: 'url(bad)', font: 300, opacity: -10,
            entries: [{ id: '__proto__' }, null], heading: [] };
        loadProject(p);
    });
    assert.deepEqual((await snapshot()).layout, { x: 0, y: 1, size: 100 });
    assert.deepEqual(errors, []);
    console.log('PASS mobile empty frame recovery, reset, responsive panel and malformed project options');

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.evaluate(() => {
        const point = (x, y) => map.containerPointToLatLng([x, y]);
        loadProject({ survey: { legendLayout: { x: 0, y: 1, size: 100, scope: 'frame',
            font: 16, background: '#17324a', opacity: 85, heading: 'จุดในกรอบ' } },
            markers: [65, 720].map(x => ({ latlng: point(x, 465), pointType: 'mb' })) });
        const crossing = L.polyline([point(65, 620), point(1200, 620)]);
        crossing.feature = { properties: { mapToolsRoute: { mode: 'auto', meters: 1300, seconds: 180 } } };
        const outside = L.polygon([point(10, 10), point(35, 10), point(20, 75)]);
        outside.feature = { properties: { mapToolsRoute: { mode: 'pedestrian', minutes: 5 } } };
        drawnItems.addLayer(crossing);
        drawnItems.addLayer(outside);
        updateLegend();
        const capture = modernScreenshot.domToBlob;
        modernScreenshot.domToBlob = (el, options) => {
            window.capturedLegend = el.querySelector('.survey-legend').innerText;
            return capture(el, options);
        };
    });
    await click('export-image-btn');
    await page.selectOption('#export-paper', 'a4l');
    const preview = await frameKey.innerText();
    assert.match(preview, /1 จุด/);
    assert.match(preview, /รถยนต์/);
    assert.doesNotMatch(preview, /เดิน/);
    const [png] = await Promise.all([page.waitForEvent('download', { timeout: 45000 }), click('export-run-btn')]);
    await png.saveAs(process.env.OUT_DIR + '/legend-options-a4.png');
    assert.equal(await page.evaluate(() => window.capturedLegend), preview);
    assert.match(await mapKey.innerText(), /2 จุด/);
    assert.deepEqual(errors, []);
    console.log('PASS crossing route, excluded area, A4 capture matches the preview and restores viewport counts');

    await page.evaluate(() => {
        loadProject({ markers: [{ pointType: 'mb', latlng: map.getCenter() }], survey: {
            tmc: [{ id: 1, point: map.getCenter(), counts: [{ am: 22 }] }],
            legendLayout: { x: 0, y: 1, size: 100, entries: [{ id: 'tmc', label: 'ยอดแยก' }, { id: 'mb' }] }
        } });
        getEl('case-name').value = 'เฉพาะช่วงถนน';
        getEl('case-new').click();
    });
    await edit();
    await page.fill('[data-entry=mb]', 'จุดนับบนช่วงถนน');
    await close();
    await page.evaluate(() => {
        getEl('case-select').value = 'ปัจจุบัน';
        getEl('case-select').dispatchEvent(new Event('change'));
    });
    assert.deepEqual((await snapshot()).layout.entries, [
        { id: 'tmc', label: 'ยอดแยก' }, { id: 'mb', label: 'จุดนับบนช่วงถนน' }
    ]);
    assert.match(await mapKey.innerText(), /ยอดแยก/);
    console.log('PASS editing an entry preserves captions and order for other scenarios');

    await page.evaluate(() => loadProject({ markers: [] }));
    await click('survey-tools-btn');
    await click('tab-display');
    await click('map-legend-edit');
    if (!await page.isVisible('#legend-scope')) await page.click('#legend-options summary');
    await page.fill('#legend-heading', 'พื้นที่สำรวจ');
    await close();
    await page.reload();
    await page.waitForFunction(() => serializeProject().survey.legendLayout?.heading === 'พื้นที่สำรวจ');
    assert.deepEqual(errors, []);
    console.log('PASS legend settings made before the first pin survive autosave and reload');
} finally {
    await browser.close();
}
