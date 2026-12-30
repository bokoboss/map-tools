import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { clickTool } from './toolbar.mjs';

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const out = process.env.OUT_DIR;
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.setDefaultTimeout(15000);
// Deterministic colours let us check the actual pixels in both capture engines.
const headers = { 'Access-Control-Allow-Origin': '*' };
await page.route(/^https:\/\/(tile\.openstreetmap\.org|server\.arcgisonline\.com)\//, route => route.fulfill({
    headers, contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#0050a0"/></svg>'
}));
await page.route('https://tiles.openfreemap.org/styles/liberty', route => route.fulfill({
    headers, json: { version: 8, sources: {}, layers: [
        { id: 'base', type: 'background', paint: { 'background-color': '#0050a0' } }
    ] }
}));
const click = id => page.click('#' + id);
const state = () => page.evaluate(() => {
    recordHistory();
    autosaveNow();
    return { survey: serializeProject().survey, history: [historyIndex, historyStack.length],
        autosave: localStorage.getItem(AUTOSAVE_KEY) };
});
const saveFrame = async name => {
    page.once('dialog', dialog => dialog.accept(name));
    await click('save-frame');
};
async function download(id, name) {
    const [file] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), click(id)]);
    await file.saveAs(out + '/' + name);
    return (await readFile(out + '/' + name)).toString('base64');
}
async function pixels(data, fade) {
    const result = await page.evaluate(async data => {
        const image = new Image();
        image.src = 'data:image/png;base64,' + data;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const c = canvas.getContext('2d');
        c.drawImage(image, 0, 0);
        const background = [.02, .25, .98].map(x =>
            [...c.getImageData(image.width * x, image.height * .55, 1, 1).data].slice(0, 3));
        const rgb = c.getImageData(0, 0, image.width, image.height).data;
        let plan = 0, marker = 0;
        for (let i = 0; i < rgb.length; i += 4) {
            if (rgb[i] === 0 && rgb[i + 1] === 192 && rgb[i + 2] === 0) plan++;
            if (rgb[i] === 226 && rgb[i + 1] === 75 && rgb[i + 2] === 74) marker++;
        }
        return { background, plan, marker };
    }, data);
    for (const sample of result.background) {
        assert.ok(sample.every((n, i) => Math.abs(n - (80 * i + (255 - 80 * i) * fade / 100)) < 3),
            'expected ' + fade + '% fade, got ' + sample);
    }
    assert.ok(result.plan > 500 && result.marker > 50, JSON.stringify(result));
}
try {
    await page.goto(process.env.BASE_URL);
    await page.evaluate(() => openSavedProject({ markers: [], shapes: [] }));
    await clickTool(page, '#toggle-layers-btn');
    await page.check('#map-fade');
    const empty = await state();
    assert.equal(JSON.parse(empty.autosave).survey.layout.baseFade, 45);
    await page.reload();
    assert.equal(await page.inputValue('#map-base-fade'), '45');
    await page.evaluate(() => openSavedProject({ markers: [], survey: { layout: { baseFade: 'bad' } } }));
    assert.equal(await page.inputValue('#map-base-fade'), '0');
    assert.equal((await state()).autosave, null);
    console.log('PASS empty project fade survives reload and invalid legacy values return to normal');
    await page.evaluate(async () => {
        await document.fonts.ready;
        const canvas = document.createElement('canvas');
        const c = canvas.getContext('2d');
        c.fillStyle = '#00c000';
        c.fillRect(0, 0, canvas.width, canvas.height);
        const corner = (x, y) => {
            const p = map.containerPointToLatLng([x, y]);
            return [p.lat, p.lng];
        };
        loadProject({ markers: [{ latlng: map.getCenter(), pointType: 'tmc_signal', code: 'TMC-01', labelText: 'ตัวอย่าง' }],
            survey: { plan: { src: canvas.toDataURL(), nw: corner(720, 495), se: corner(800, 535), opacity: 100 } } });
        await planOverlay.ready();
        await waitForTiles();
    });
    const plain = await state();
    assert.equal(plain.survey.layout.baseFade, undefined);
    await clickTool(page, '#toggle-layers-btn');
    await page.check('#map-fade');
    assert.equal(await page.inputValue('#map-base-fade'), '45');
    await page.locator('#map-base-fade').press('ArrowRight');
    await click('survey-close');
    const faded = await state();
    assert.equal(faded.survey.layout.baseFade, 46);
    await pixels((await page.screenshot()).toString('base64'), 46);
    await click('undo-btn');
    assert.notEqual((await state()).survey.layout.baseFade, 46);
    await click('redo-btn');
    const restored = await state();
    assert.deepEqual(restored.survey, faded.survey);
    assert.deepEqual(restored.history, faded.history);
    await page.reload();
    assert.equal((await state()).survey.layout.baseFade, 46);
    console.log('PASS main basemap slider, opaque plan and pin, undo/redo and autosave reload');

    const before = await state();
    await click('export-image-btn');
    await page.uncheck('#frame-fade');
    assert.equal(await page.inputValue('#frame-base-fade'), '0');
    assert.deepEqual(await state(), before);
    await click('export-cancel-btn');
    assert.equal(await page.inputValue('#map-base-fade'), '46');
    await click('export-image-btn');
    await page.selectOption('#export-dpi', '150');
    await page.locator('#frame-base-fade').press('End');
    await saveFrame('พื้นหลังจาง');
    const saved = await state();
    assert.equal(saved.survey.views[0].layout.baseFade, 90);
    assert.equal(saved.survey.layout.baseFade, 46);
    await pixels(await download('export-run-btn', 'faded-paper.png'), 90);
    assert.deepEqual(await state(), saved);
    await click('export-image-btn');
    await click('export-screen');
    await page.uncheck('#frame-fade');
    await saveFrame('สีปกติ');
    await page.check('#frame-fade');
    await pixels(await download('export-run-btn', 'faded-screen.png'), 45);
    assert.equal((await state()).survey.layout.baseFade, 46);
    console.log('PASS preview cancellation, independent frame settings and real A4 and viewport PNG colours');

    await page.evaluate(() => openSavedProject(JSON.parse(JSON.stringify(serializeProject()))));
    await click('survey-tools-btn');
    await click('survey-more');
    await click('tab-views');
    await page.uncheck('#batch-pm');
    const batch = await state();
    const zip = await download('batch-run', 'fade-views.zip');
    await page.waitForSelector('#batch-progress', { state: 'hidden' });
    const jobs = await page.evaluate(async data => {
        const archive = await JSZip.loadAsync(data, { base64: true });
        return Promise.all(Object.values(archive.files).map(file => file.async('base64')));
    }, zip);
    assert.equal(jobs.length, 2);
    await pixels(jobs[0], 90);
    await pixels(jobs[1], 0);
    assert.deepEqual(await state(), batch);
    await page.locator('#view-list button').first().click();
    await page.waitForSelector('#export-panel');
    assert.equal(await page.inputValue('#frame-base-fade'), '90');
    await click('apply-layout');
    await click('export-cancel-btn');
    assert.equal((await state()).survey.layout.baseFade, 90);
    await click('undo-btn');
    assert.deepEqual((await state()).survey, batch.survey);
    console.log('PASS saved views after JSON, faded and normal ZIP pixels, restoration and one-step apply');

    await clickTool(page, '#toggle-layers-btn');
    await page.click('[data-basemap*="Hybrid"]');
    await page.evaluate(() => map.panBy([50, -25], { animate: false }));
    await click('export-image-btn');
    await page.selectOption('#export-paper', 'screen');
    await pixels(await download('export-run-btn', 'faded-hybrid.png'), 46);
    console.log('PASS overlapping Hybrid tiles receive the same fade as a single tile after panning');

    await clickTool(page, '#toggle-layers-btn');
    await page.click('[data-basemap^="Vector · Liberty"]');
    await page.waitForFunction(() => currentLayer.isVectorBasemap && currentLayer.getMaplibreMap().loaded());
    await page.evaluate(() => waitForTiles());
    await pixels((await page.screenshot()).toString('base64'), 46);
    await click('export-image-btn');
    await page.selectOption('#export-paper', 'screen');
    await pixels(await download('export-run-btn', 'faded-vector.png'), 46);
    await page.setViewportSize({ width: 320, height: 580 });
    await clickTool(page, '#toggle-layers-btn');
    await page.uncheck('#map-fade');
    assert.ok(await page.locator('#layer-panel').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await click('survey-close');
    await click('export-image-btn');
    await click('export-collapse');
    assert.ok(await page.locator('#export-settings').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    assert.equal(await page.inputValue('#frame-base-fade'), '0');
    assert.deepEqual(errors, []);
    console.log('PASS MapLibre canvas and PNG, narrow controls and one-click reset');
} finally {
    await browser.close();
}
