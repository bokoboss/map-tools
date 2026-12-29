import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1040 } });
page.setDefaultTimeout(10000);
const out = process.env.OUT_DIR, errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.route('https://tile.openstreetmap.org/**', r => r.fulfill({
    headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#dfebee"/></svg>'
}));
const click = id => page.click('#' + id);
const choose = action => page.click('#crop-warning [value=' + action + ']');
const settle = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
async function zoom(delta) {
    await page.evaluate(delta => { map.setZoom(map.getZoom() + delta, { animate: false }); }, delta);
    await settle();
}
const snapshot = () => page.evaluate(() => {
    const { markers, survey } = serializeProject();
    return { markers, survey, history: historyIndex };
});
const offsets = () => page.evaluate(() => ({
    pins: markers.map(m => [pinOffsetFor(m), labelOffsetFor(m)]),
    circles: tmc.serialize().map(d => [d.offset, d.size, d.badgeOffset])
}));
async function drag(selector, dx, dy) {
    const r = await page.locator(selector).first().boundingBox();
    const x = r.x + r.width / 2, y = r.y + r.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 6 });
    await page.mouse.up();
    await settle();
}

try {
    await page.goto(process.env.BASE_URL);
    await page.evaluate(async () => {
        await document.fonts.ready;
        const center = { lat: 13.74461, lng: 100.53238 };
        const tmc = [
            ['แยกปทุมวัน', 13.7462269257685, 100.53075492382],
            ['แยกเฉลิมเผ่า', 13.7453775689033, 100.535840392113],
            ['แยกจุฬาฯ 12', 13.7427252629168, 100.53023993969]
        ].map(([name, lat, lng], i) => ({ id: i + 1, name, point: { lat, lng }, size: 312 }));
        const pins = tmc.map(d => ({ pointType: 'tmc_signal', code: 'TMC-0' + d.id, latlng: d.point, labelText: d.name }));
        pins.push({ pointType: 'ped', code: 'PC-01', latlng: { lat: 13.74624, lng: 100.53092 }, labelText: 'ทางข้ามฝั่งสยาม' },
            { pointType: 'mb', code: 'MB-01', latlng: { lat: 13.74581, lng: 100.53330 }, labelText: 'ถนนพระราม 1' },
            { pointType: 'ped', code: 'PC-02', latlng: { lat: 13.74554, lng: 100.53581 }, labelText: 'ทางข้ามฝั่งเหนือ' });
        loadProject({ view: { center, zoom: 17 }, markers: pins, survey: { tmc } }, { fitView: true });
        recordHistory();
    });
    const original = await snapshot();
    await click('export-image-btn');
    await page.fill('#export-title', 'จุดสำรวจและปริมาณจราจรช่วงเช้า · ปทุมวัน (ข้อมูลสมมติ)');
    await click('export-collapse');
    await page.evaluate(() => {
        const r = exportArea();
        map.panBy(map.getSize().divideBy(2).subtract([r.left + r.width / 2, r.top + r.height / 2]).round(), { animate: false });
    });
    assert.equal(await page.isChecked('#frame-auto-zoom'), false);
    await click('arrange-frame');
    assert.equal(await page.isChecked('#frame-auto-zoom'), true);
    const initial = await offsets();
    await click('export-collapse');
    await page.uncheck('#frame-auto-zoom');
    await click('export-collapse');
    await zoom(-1);
    assert.deepEqual(await offsets(), initial);
    const issues = await page.evaluate(() => exportIssues());
    assert.ok(issues.count > 0);
    assert.deepEqual(issues.clipped, []);
    await click('export-run-btn');
    await page.waitForSelector('#crop-warning[open]');
    assert.equal(await page.innerText('#crop-title'), 'ซ้อนกัน ' + issues.count + ' คู่');
    assert.match(await page.innerText('#crop-summary'), /ป้าย กับ หมุด/);
    assert.match(await page.innerText('#crop-items'), /ป้าย .*ซ้อนกับ/);
    await choose('edit');
    await zoom(1);
    await click('export-collapse');
    await page.check('#frame-auto-zoom');
    await click('export-collapse');
    await zoom(-1);
    assert.notDeepEqual(await offsets(), initial);
    assert.deepEqual(await page.evaluate(() => exportIssues()), { clipped: [], pairs: [], count: 0, summary: '' });
    await page.screenshot({ path: out + '/zoom-arranged.png', clip: { x: 490, y: 300, width: 770, height: 320 } });
    assert.deepEqual(await snapshot(), original);
    await click('export-cancel-btn');
    assert.deepEqual(await snapshot(), original);
    console.log('PASS zoom opt-in, overlap-only preflight and automatic reflow of six pins and three TMC sites');

    await page.evaluate(() => {
        const center = map.getCenter(), point = map.containerPointToLatLng([580, 610]);
        loadProject({ markers: [{ latlng: center, pointType: 'mb', code: 'MB-01', labelText: 'จุดทดสอบ' }],
            survey: { tmc: [{ id: 1, point, offset: [-203, 0], size: 180 }] } });
        recordHistory();
    });
    await page.waitForFunction(() => document.querySelectorAll('.pin-label').length === 1);
    const beforeDrag = await snapshot();
    await click('export-image-btn');
    await page.selectOption('#export-paper', 'screen');
    assert.equal(await page.locator('.label-link').count(), 0);
    await drag('.pin-label', 110, 0);
    await drag('.tmc-bubble', -28, -14);
    const manual = await offsets();
    assert.ok(manual.pins[0][1][0] > 100);
    assert.ok(manual.circles[0][0][0] < -220);
    await click('arrange-frame');
    await zoom(-1);
    const locked = await offsets();
    assert.deepEqual(locked.pins[0][1], manual.pins[0][1]);
    assert.deepEqual(locked.circles[0], manual.circles[0]);
    assert.ok(await page.isVisible('.label-link'));
    await page.uncheck('#export-labels');
    await settle();
    assert.equal(await page.isVisible('.label-link'), false);
    await page.check('#export-labels');
    await page.waitForSelector('.label-link');
    await click('apply-layout');
    await page.uncheck('#frame-lock-manual');
    await click('arrange-frame');
    await settle();
    const unlocked = await offsets();
    assert.notDeepEqual(unlocked.pins[0][1], manual.pins[0][1]);
    assert.notDeepEqual(unlocked.circles[0], manual.circles[0]);
    assert.equal(await page.locator('.label-link').count(), 0);
    await click('export-cancel-btn');
    const applied = await snapshot();
    assert.equal(applied.history, beforeDrag.history + 1);
    assert.equal(applied.markers[0].labelLocked, true);
    assert.equal(applied.survey.tmc[0].positionLocked, true);
    assert.deepEqual(applied.survey.layout, { autoZoom: true, lockManual: true });
    await zoom(1);
    assert.deepEqual(await snapshot(), applied);
    await page.keyboard.press('Control+z');
    assert.deepEqual(await snapshot(), beforeDrag);
    await page.keyboard.press('Control+y');
    assert.deepEqual(await snapshot(), applied);
    await page.evaluate(() => autosaveNow());
    await page.reload();
    await page.evaluate(() => document.fonts.ready);
    await settle();
    assert.deepEqual(errors, []);
    assert.deepEqual((await snapshot()).markers, applied.markers);
    assert.deepEqual((await snapshot()).survey, applied.survey);
    await page.waitForSelector('.label-link');
    console.log('PASS manual locks survive zoom, explicit apply, undo/redo and reload, unlocking a preview affects only that preview');

    await click('export-image-btn');
    await page.selectOption('#export-paper', 'a4l');
    await page.selectOption('#export-dpi', '150');
    await settle();
    const sample = await page.evaluate(() => {
        const frame = exportArea(), r = document.querySelector('.label-link svg').getBoundingClientRect();
        return [(r.left + r.width / 2 - frame.left) / frame.width, (r.top + r.height / 2 - frame.top) / frame.height];
    });
    const [png] = await Promise.all([page.waitForEvent('download', { timeout: 45000 }), click('export-run-btn')]);
    await png.saveAs(out + '/label-line.png');
    const base64 = (await readFile(out + '/label-line.png')).toString('base64');
    const lineInk = await page.evaluate(async ({ base64, sample: [x, y] }) => {
        const image = new Image();
        image.src = 'data:image/png;base64,' + base64;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(image, 0, 0);
        const pixels = ctx.getImageData(x * image.width - 2, y * image.height - 4, 5, 9).data;
        return pixels.some((value, i) => i % 4 === 0 && value < 100 && pixels[i + 2] > value + 25);
    }, { base64, sample });
    assert.ok(lineInk, 'the downloaded paper PNG includes the dark stroke halfway between pin and label');
    console.log('PASS distant label leader is visible in the rendered paper PNG');

    await page.waitForSelector('#export-panel', { state: 'hidden' });
    await page.evaluate(() => {
        const at = x => map.containerPointToLatLng([x, 550]);
        loadProject({ markers: [
            { pointType: 'mb', code: 'MB-01', latlng: at(620), labelOffset: [0, -80], labelLocked: true },
            { pointType: 'mb', code: 'MB-02', latlng: at(820), labelOffset: [-200, -80], labelLocked: true },
            { pointType: 'ped', code: 'PC-01', latlng: at(620) }
        ], survey: { hidden: ['ped'] } });
        recordHistory();
    });
    const twoLocked = await snapshot();
    await click('export-image-btn');
    await page.selectOption('#export-paper', 'screen');
    await click('export-run-btn');
    await page.waitForSelector('#crop-warning[open]');
    assert.equal(await page.innerText('#crop-title'), 'ซ้อนกัน 1 คู่');
    assert.doesNotMatch(await page.innerText('#crop-items'), /PC-01/);
    await choose('fit');
    await page.waitForFunction(() => getEl('crop-warning').open && getEl('crop-context').textContent.includes('ยังไม่พอ'));
    assert.match(await page.innerText('#crop-context'), /ล็อกตำแหน่ง/);
    assert.equal(await page.isVisible('#crop-warning [value=fit]'), false);
    await choose('edit');
    await page.uncheck('#frame-lock-manual');
    await click('export-run-btn');
    const [screen] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), choose('fit')]);
    assert.equal(screen.suggestedFilename(), 'map-capture.png');
    await page.waitForSelector('#export-panel', { state: 'hidden' });
    assert.deepEqual(await snapshot(), twoLocked);
    console.log('PASS unresolved locked pair still warns, hidden layer is excluded, unlock and fit produces the screen PNG');

    await click('survey-tools-btn');
    await click('survey-more');
    await click('tab-views');
    await page.uncheck('#map-lock-manual');
    await page.check('#map-auto-zoom');
    await page.uncheck('#map-auto-zoom');
    await click('arrange-map');
    const off = await snapshot();
    assert.deepEqual(off.survey.layout, { autoZoom: false, lockManual: false });
    assert.equal(off.markers.some(m => m.labelLocked), false);
    await zoom(-2);
    assert.deepEqual(await snapshot(), off);
    console.log('PASS explicitly disabling zoom reflow persists across a manual layout and zooming on the main map');

    assert.deepEqual(errors, []);
} finally {
    await browser.close();
}
