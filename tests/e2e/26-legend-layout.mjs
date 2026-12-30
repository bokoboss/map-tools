import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, hasTouch: true });
const out = process.env.OUT_DIR, errors = [];
page.setDefaultTimeout(10000);
page.on('pageerror', error => errors.push(error.message));
await page.route('https://tile.openstreetmap.org/**', route => route.fulfill({
    headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#7194a6"/></svg>'
}));
const legend = surface => page.locator(surface + ' .survey-legend');
const title = surface => legend(surface).locator('.survey-legend-title');
const map = '#map', frame = '#export-frame';
const click = id => page.click('#' + id);
const main = () => page.evaluate(() => {
    recordHistory();
    autosaveNow();
    return { layout: serializeProject().survey.legendLayout, history: historyIndex, autosave: localStorage.getItem(AUTOSAVE_KEY) };
});
const center = () => page.evaluate(() => [map.getCenter(), map.getZoom()]);
const box = async surface => {
    const bounds = await page.locator(surface).boundingBox();
    const r = await legend(surface).boundingBox();
    assert.ok(r.x >= bounds.x && r.y >= bounds.y && r.x + r.width <= bounds.x + bounds.width &&
        r.y + r.height <= bounds.y + bounds.height, JSON.stringify({ bounds, r }));
    return { x: r.x - bounds.x, y: r.y - bounds.y, width: r.width, height: r.height, bounds };
};
async function drag(surface, dx, dy, touch = false) {
    const before = await center();
    const r = await title(surface).boundingBox();
    const x = r.x + r.width / 2, y = r.y + r.height / 2;
    if (touch) {
        const session = await page.context().newCDPSession(page);
        for (const [type, f] of [['touchStart', 0], ['touchMove', .5], ['touchMove', 1], ['touchEnd', 0]]) {
            // Release a stationary drag. Chromium treats a fast flick as a
            // fling and can suppress the next tap on the settings button.
            if (type === 'touchEnd') await page.waitForTimeout(125);
            await session.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: x + dx * f, y: y + dy * f }] });
        }
        await session.detach();
    } else {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + dx / 2, y + dy / 2);
        await page.waitForTimeout(160); // A held drag must not commit an intermediate history entry.
        await page.mouse.move(x + dx, y + dy, { steps: 3 });
        await page.mouse.up();
    }
    assert.deepEqual(await center(), before);
    assert.equal(await page.isVisible('#legend-sizer'), false);
    return box(surface);
}
async function resize(surface, size) {
    await title(surface).click();
    await page.fill('#legend-size', String(size));
    assert.equal(await page.innerText('#legend-percent'), size + '%');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#legend-sizer', { state: 'hidden' });
    return box(surface);
}
async function download(id, filename) {
    const [file] = await Promise.all([page.waitForEvent('download', { timeout: 45000 }), click(id)]);
    const path = out + '/' + filename;
    await file.saveAs(path);
    return (await readFile(path)).toString('base64');
}
// Measure the light legend background against the solid tile fixture on all
// four sides, independently of the renderer and the downloaded PNG dimensions.
async function checkImage(encoded, rect, zip = false) {
    const result = await page.evaluate(async ({ encoded, rect, zip }) => {
        let blob = await (await fetch('data:application/octet-stream;base64,' + encoded)).blob();
        if (zip) {
            const entries = Object.values((await JSZip.loadAsync(blob)).files);
            if (entries.length !== 1) return entries.length;
            blob = await entries[0].async('blob');
        }
        const image = await createImageBitmap(blob);
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(image, 0, 0);
        const s = image.width / rect.bounds.width;
        const { x, y, width: w, height: h } = rect;
        const bright = (x, y) => ctx.getImageData(Math.round(x * s), Math.round(y * s), 1, 1).data[0] > 210;
        return [[x, y + h / 2, 1, 0], [x + w, y + h / 2, -1, 0],
            [x + w / 2, y, 0, 1], [x + w / 2, y + h, 0, -1]].map(([x, y, dx, dy]) =>
            [bright(x + 4 * dx, y + 4 * dy), bright(x - 4 * dx, y - 4 * dy)]);
    }, { encoded, rect, zip });
    assert.deepEqual(result, Array(4).fill([true, false]));
}
async function views() {
    await click('survey-tools-btn');
    await click('survey-more');
    await click('tab-views');
}
try {
    await page.goto(process.env.BASE_URL);
    await page.evaluate(async () => {
        await document.fonts.ready;
        const latlng = { lat: map.getCenter().lat + 2, lng: map.getCenter().lng };
        loadProject({ markers: [{ latlng, pointType: 'mb' }, { latlng, pointType: 'uturn' }] });
    });
    const original = await main(), start = await box(map);
    assert.equal(original.layout, undefined);
    const moved = await drag(map, 295, -190);
    assert.ok(Math.abs(moved.x - start.x - 295) < 1 && Math.abs(moved.y - start.y + 190) < 1);
    assert.equal((await main()).history, original.history + 1);
    await page.keyboard.press('Control+z');
    assert.deepEqual(await box(map), start);
    await page.keyboard.press('Control+y');
    assert.deepEqual(await box(map), moved);
    await title(map).press('Shift+ArrowRight');
    assert.ok(Math.abs((await box(map)).x - moved.x - 20) < 1);
    const bigger = await resize(map, 135);
    assert.ok(Math.abs(bigger.width / start.width - 1.35) < .01);
    const placed = await main();
    assert.equal(JSON.parse(placed.autosave).survey.legendLayout.size, 135);
    await page.reload();
    await page.evaluate(() => document.fonts.ready);
    assert.deepEqual(await box(map), bigger);
    console.log('PASS drag without panning, single undo, redo, arrow keys, scale and autosave restore');

    const restored = await main();
    await click('export-image-btn');
    await drag(frame, 65, -38);
    const paper = await resize(frame, 85);
    assert.deepEqual(await main(), restored);
    await page.uncheck('#export-legend');
    assert.equal(await legend(frame).count(), 0);
    await page.check('#export-legend');
    assert.deepEqual(await box(frame), paper);
    page.once('dialog', d => d.accept('คำอธิบาย'));
    await click('save-frame');
    const saved = await main();
    assert.equal(JSON.parse(saved.autosave).survey.views[0].legendLayout.size, 85);
    await checkImage(await download('export-run-btn', 'legend-paper.png'), paper);
    assert.deepEqual(await main(), saved);
    await page.evaluate(() => loadProject(JSON.parse(JSON.stringify(serializeProject()))));
    await views();
    await page.locator('#view-list button').first().click();
    await page.waitForSelector('#export-frame');
    assert.deepEqual(await box(frame), paper);
    await click('export-cancel-btn');
    assert.deepEqual(await box(map), bigger);
    console.log('PASS temporary paper layout, visibility, four PNG edges, project JSON and saved frame recall');

    await views();
    await page.uncheck('#batch-pm');
    const beforeZip = await main();
    await checkImage(await download('batch-run', 'legend.zip'), paper, true);
    await page.waitForSelector('#batch-progress', { state: 'hidden' });
    assert.deepEqual(await main(), beforeZip);
    await click('survey-close');
    await click('export-image-btn');
    await click('export-screen');
    const screen = await drag(map, 95, -45);
    await checkImage(await download('export-run-btn', 'legend-screen.png'), screen);
    assert.deepEqual(await main(), beforeZip);
    console.log('PASS ZIP and full-screen PNG match the preview and preserve the main map');

    // The debounced Leaflet moveend rebuilds the preview and would interrupt a touch drag.
    await page.evaluate(() => { map.once('moveend', () => { window.mobileMapResized = true; }); });
    await page.setViewportSize({ width: 375, height: 812 });
    await page.waitForFunction(() => window.mobileMapResized);
    await box(map);
    await page.tap('#export-image-btn');
    await page.tap('#export-screen');
    assert.ok(!await page.isVisible('#export-settings'));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.screenshot({ path: out + '/legend-mobile.png' });
    const mobile = await box(frame);
    const movedTouch = await drag(frame, -520, 450, true);
    assert.ok(movedTouch.x < mobile.x && movedTouch.y > mobile.y);
    await page.tap('#export-collapse');
    await page.tap('#export-legend-edit');
    await page.fill('#legend-size', '200');
    await page.tap('#legend-sizer button:last-child');
    await box(frame);
    await page.tap('#apply-layout');
    await page.tap('#export-cancel-btn');
    assert.equal((await main()).layout.size, 200);
    await box(map);
    await page.keyboard.press('Control+z');
    assert.deepEqual((await main()).layout, beforeZip.layout);
    await title(map).tap();
    await page.tap('#legend-reset');
    assert.equal((await main()).layout, undefined);
    await page.evaluate(() => {
        const project = serializeProject();
        project.survey.legendLayout = { x: 'invalid', y: 0, size: 5000 };
        loadProject(project);
    });
    assert.equal((await main()).layout, undefined);
    assert.deepEqual(errors, []);
    console.log('PASS mobile touch drag, clamping, explicit apply, undo, reset and invalid layout fallback');
} finally {
    await browser.close();
}
