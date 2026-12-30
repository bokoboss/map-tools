import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, hasTouch: true });
const out = process.env.OUT_DIR;
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.setDefaultTimeout(10000);
await page.route('https://tile.openstreetmap.org/**', route => route.fulfill({
    headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#dfe9ee"/></svg>'
}));
const click = id => page.click('#' + id);
const shot = name => page.screenshot({ path: out + '/' + name + '.png' });

const choose = value => page.click('#crop-warning [value=' + value + ']');
const closed = () => page.waitForSelector('#export-panel.hidden', { state: 'attached' });
const main = () => page.evaluate(() => {
    recordHistory();
    autosaveNow();
    const { markers, survey } = serializeProject();
    return { markers, survey, history: [historyIndex, historyStack.length], autosave: localStorage.getItem(AUTOSAVE_KEY) };
});
const preview = () => page.evaluate(() => ({
    rows: tmc.serialize(), pin: pinOffsetFor(markers[0]), label: markers[0].getTooltip().options.offset, issues: clippedItems()
}));
const centre = () => page.evaluate(() => {
    const f = exportArea(), point = map.latLngToContainerPoint(tmc.serialize()[0].point);
    map.panBy(point.subtract([f.left + f.width / 2, f.top + f.height / 2]).round(), { animate: false });
});
async function frame(paper = 'square') {
    await click('export-image-btn');
    await click('export-collapse');
    await page.selectOption('#export-paper', paper);
    await centre();
}
async function warning() {
    await click('export-run-btn');
    await page.waitForSelector('#crop-warning[open]');
    return page.innerText('#crop-items');
}
async function png(value, name) {
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 45000 }), choose(value)]);
    const path = out + '/' + name + '.png';
    await download.saveAs(path);
    await closed();
    const data = await readFile(path);
    return [data.readUInt32BE(16), data.readUInt32BE(20)];
}
async function views() {
    await click('survey-tools-btn');
    await click('survey-more');
    await click('tab-views');
}
async function drag(selector, dx, dy) {
    const r = await page.locator(selector).first().boundingBox();
    const x = r.x + r.width / 2, y = r.y + r.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 6 });
    await page.mouse.up();
}
try {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(process.env.BASE_URL);
    await page.evaluate(async () => {
        await document.fonts.ready;
        const point = map.getCenter();
        const outside = { lat: point.lat, lng: point.lng + 2 };
        const row = { id: 1, point, size: 210, offset: [350, -75], name: 'ทางแยกทดสอบ',
            counts: [{ am: 125, pm: 80, amprojectIn: 21, amprojectOut: 15 }, { am: 80, pm: 100 }], extra: 'project' };
        loadProject({ markers: [
            { pointType: 'mb', latlng: point, code: 'MB-01', labelText: 'ถนนหลัก', labelOffset: [135, -25] },
            { pointType: 'mb', latlng: outside, code: 'MB-02', labelText: 'จุดไกล' }
        ], survey: { tmc: [row, { ...row, id: 2, point: outside, name: 'จุดไกล' }] } });
    });
    const original = await main();
    await frame();
    const rects = await page.evaluate(() => {
        const f = exportFrame.getBoundingClientRect(), p = map.latLngToContainerPoint(markers[0].getLatLng());
        return [f.left < p.x && p.x < f.right && f.top < p.y && p.y < f.bottom,
            document.querySelector('.tmc-bubble').getBoundingClientRect().left > f.right, f.width === f.height];
    });
    assert.deepEqual(rects, [true, true, true]);
    await shot('square-before');
    const problems = await warning();
    assert.match(problems, /TMC 01 ทางแยกทดสอบ · ไม่อยู่ในภาพ/);
    assert.match(problems, /MB-01 ถนนหลัก · ถูกตัด/);
    assert.doesNotMatch(problems, /จุดไกล|MB-02|TMC 02/);
    await shot('square-warning');
    await choose('edit');
    assert.ok(await page.isVisible('#export-panel'));
    await page.uncheck('#export-labels');
    const withoutLabels = await warning();
    assert.doesNotMatch(withoutLabels, /ป้าย MB-01/);
    assert.match(withoutLabels, /หมุด MB-01/);
    assert.match(withoutLabels, /เลข TMC 01/);
    await page.keyboard.press('Escape');
    await page.waitForSelector('#crop-warning', { state: 'hidden' });
    assert.ok(await page.isVisible('#export-panel'));
    await page.check('#export-labels');
    await click('export-collapse');
    await centre();
    assert.match(await warning(), /MB-01/);
    await choose('edit');
    await click('arrange-frame');
    const fitted = await preview();
    assert.deepEqual(fitted.issues, []);
    assert.ok(fitted.rows[0].size < 210);
    assert.deepEqual(fitted.rows[1], original.survey.tmc[1]);
    assert.notDeepEqual(fitted.label, original.markers[0].labelOffset);
    assert.ok(await page.evaluate(() => {
        const m = markers[0], centre = map.latLngToContainerPoint(m.getLatLng());
        const dot = m.getElement().querySelector('.pin-link circle').getBoundingClientRect();
        const a = m.getElement().getBoundingClientRect();
        const b = document.querySelector('.tmc-leader svg > circle').getBoundingClientRect();
        return centre.distanceTo([dot.left + dot.width / 2, dot.top + dot.height / 2]) < 1 &&
            (a.left > b.right || a.right < b.left || a.top > b.bottom || a.bottom < b.top);
    }));
    assert.deepEqual(await main(), original);
    await shot('square-fitted');
    await click('export-cancel-btn');
    assert.deepEqual(await main(), original);
    assert.equal(await page.locator('.pin-link').count(), 0);
    await page.reload();
    assert.equal((await main()).survey.tmc[0].size, 210);
    console.log('PASS 375×812 missing circle and clipped label, omitted anchors, hidden labels, collapsed frame, cancel and reload');

    const reloaded = await main();
    await frame();
    await warning();
    assert.deepEqual(await png('fit', 'square-automatic'), [1080,1080]);
    assert.deepEqual(await main(), reloaded);
    await frame('screen');
    assert.match(await warning(), /TMC 01/);
    assert.deepEqual(await png('keep', 'screen-original'), [375,812]);
    assert.deepEqual(await main(), reloaded);
    console.log('PASS auto-fit before square PNG and explicit full-screen original crop both restore main and autosave');

    await frame();
    await page.fill('#export-width', '2000');
    await page.fill('#export-height', '150');
    await centre();
    await warning();
    await choose('fit');
    await page.waitForFunction(() => getEl('crop-warning').open && getEl('crop-context').textContent.includes('ยังไม่พอ'));
    assert.match(await page.innerText('#crop-items'), /TMC 01/);
    await choose('edit');
    await page.keyboard.press('Escape');
    assert.deepEqual(await main(), reloaded);
    console.log('PASS custom ratio rechecked after an impossible fit, no silent capture');

    await frame();
    await click('arrange-frame');
    await page.locator('.tmc-handle').first().click();
    await page.fill('#tmc-scale', '150');
    await click('tmc-size-close');
    const sized = await preview();
    assert.equal(sized.rows[0].size, 150);
    await drag('.tmc-bubble', 18, -16);
    await drag('.pin-label', -12, 15);
    const moved = await preview();
    assert.notDeepEqual(moved.rows[0].offset, sized.rows[0].offset);
    assert.notDeepEqual(moved.label, sized.label);
    assert.deepEqual(await main(), reloaded);
    page.once('dialog', d => d.accept('จัตุรัส'));
    await click('save-frame');
    const saved = await main();
    assert.equal(saved.survey.views[0].bubbles[0].size, 150);
    assert.equal(saved.survey.views[0].bubbles[0].positionLocked, true);
    assert.equal(saved.survey.views[0].labelsAt[0].labelLocked, true);
    assert.deepEqual(saved.survey.views[0].layout, { autoZoom: true, lockManual: true });
    assert.deepEqual(saved.survey.views[0].labelsAt[0].offset, moved.label);
    assert.deepEqual(saved.survey.views[0].labelsAt[0].pinOffset, moved.pin);
    assert.deepEqual(saved.survey.tmc, reloaded.survey.tmc);
    assert.deepEqual(saved.markers, reloaded.markers);
    await click('export-cancel-btn');
    await views();
    await page.locator('#view-list button').first().click();
    await page.waitForSelector('#export-frame');
    assert.deepEqual((await preview()).rows, moved.rows);
    assert.deepEqual((await preview()).label, moved.label);
    assert.deepEqual((await preview()).pin, moved.pin);
    await click('export-cancel-btn');
    assert.deepEqual(await main(), saved);
    console.log('PASS temporary manual bubble sizing, dragging and label offsets stored only in the named frame');

    await frame();
    await click('arrange-frame');
    const plan = await preview();
    await click('apply-layout');
    await click('arrange-frame');
    await click('export-cancel-btn');
    const applied = await main();
    assert.deepEqual(applied.survey.tmc, plan.rows);
    assert.deepEqual(applied.markers[0].labelOffset, plan.label);
    assert.deepEqual(applied.markers[0].pinOffset, plan.pin);
    assert.deepEqual(applied.markers[0].latlng, original.markers[0].latlng);
    assert.equal(applied.history[0], saved.history[0] + 1);
    await page.keyboard.press('Control+z');
    assert.deepEqual((await main()).survey, saved.survey);
    assert.deepEqual((await main()).markers, saved.markers);
    const undone = await main();
    await frame();
    await click('arrange-frame');
    await page.evaluate(() => {
        window.modernScreenshot.domToBlob = () => { throw Error('test capture error'); };
        window.html2canvas = () => { throw Error('test fallback error'); };
    });
    await click('export-run-btn');
    await closed();
    assert.match(await page.innerText('#app-toast'), /ไม่สำเร็จ/);
    assert.deepEqual(await main(), undone);
    await page.keyboard.press('Control+y');
    assert.deepEqual((await main()).survey, applied.survey);
    await page.reload();
    assert.deepEqual((await main()).survey.tmc, plan.rows);
    assert.deepEqual((await main()).markers, applied.markers);
    console.log('PASS explicit apply is one undo, failed renderer preserves redo and applied layout survives reload');

    await frame('screen');
    await page.locator('.tmc-handle').first().click();
    await page.fill('#tmc-scale', '500');
    await click('tmc-size-close');
    page.once('dialog', d => d.accept('เต็มจอทดสอบ'));
    await click('save-frame');
    await click('export-cancel-btn');
    await views();
    await page.locator('#view-list button').nth(2).click();
    await page.waitForSelector('#export-panel');
    assert.equal((await preview()).rows[0].size, 500);
    await click('export-cancel-btn');
    await views();
    await page.locator('#view-list input').first().uncheck();
    await page.uncheck('#batch-pm');
    const batchStart = await main();
    await click('batch-run');
    await page.waitForSelector('#crop-warning[open]', { timeout: 25000 });
    assert.match(await page.innerText('#crop-context'), /เต็มจอทดสอบ.*ปัจจุบัน.*เช้า/);
    await choose('edit');
    await page.waitForSelector('#batch-progress', { state: 'hidden' });
    assert.deepEqual(await main(), batchStart);
    await click('batch-run');
    const [zip] = await Promise.all([page.waitForEvent('download', { timeout: 45000 }), choose('fit')]);
    assert.match(zip.suggestedFilename(), /1\.zip$/);
    await page.waitForSelector('#batch-progress', { state: 'hidden' });
    assert.deepEqual(await main(), batchStart);
    assert.deepEqual(errors, []);
    console.log('PASS full-screen saved frame and ZIP per-image crop guard, cancellation, fit and state restoration');
} finally {
    await browser.close();
}
