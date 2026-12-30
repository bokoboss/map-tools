import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { clickTool } from './toolbar.mjs';

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, hasTouch: true });
const out = process.env.OUT_DIR;
const errors = [];
page.on('pageerror', err => errors.push(err.stack));
page.setDefaultTimeout(15000);
// Use real vector styles, WebGL and provider tiles. Only the raster fallback is a fixture.
await page.route('https://tile.openstreetmap.org/**', route => route.fulfill({
    headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#dae1ef"/></svg>'
}));
const click = id => page.click('#' + id);
const menu = () => clickTool(page, '#toggle-layers-btn');
const shot = name => page.screenshot({ path: out + '/vector-style-' + name + '.png' });
const style = { hidePoi: true, hideBuildings: true, mainRoads: true, road: '#cc6611', land: '#faf7ee', water: '#6bbbdc' };
const state = () => page.evaluate(() => {
    recordHistory();
    autosaveNow();
    return { survey: serializeProject().survey, historyIndex, saved: localStorage.getItem(AUTOSAVE_KEY) };
});
async function ready() {
    await page.waitForFunction(() => {
        const gl = currentLayer.getMaplibreMap?.();
        return gl?.loaded() && gl.areTilesLoaded();
    }, null, { timeout: 50000 });
    await page.evaluate(() => waitForTiles());
}
async function choose(name) {
    await page.click('[data-basemap^="' + name + '"]');
    await page.waitForFunction(name => currentBaseMapName.startsWith(name), name, { timeout: 25000 });
    if (name.startsWith('Vector')) await ready();
}
const originals = () => page.evaluate(() => currentLayer.getMaplibreMap().getStyle().layers.map(layer =>
    [layer.id, layer.layout?.visibility ?? 'visible', layer.layout?.['text-field'], layer.filter, layer.paint]));

async function checkMap(openFreeMap) {
    await ready();
    // A rapid undo and redo can leave label tiles from the previous filter
    // fading out after loaded() becomes true. Inspect the completed frame.
    await page.evaluate(() => new Promise((resolve, reject) => {
        const gl = currentLayer.getMaplibreMap();
        const timer = setTimeout(() => reject(new Error('Vector redraw did not finish')), 30000);
        gl.once('idle', () => { clearTimeout(timer); resolve(); });
        gl.triggerRepaint();
    }));
    const facts = await page.evaluate(() => {
        const gl = currentLayer.getMaplibreMap(), layers = gl.getStyle().layers;
        const features = gl.queryRenderedFeatures();
        const classes = sources => [...new Set(features.filter(f => sources.includes(f.sourceLayer))
            .map(f => f.properties.class || f.properties.kind))];
        const group = names => layers.filter(layer => names.includes(layer['source-layer']));
        const clutter = group(['poi', 'pois', 'building', 'buildings', 'addresses']);
        return {
            hidden: clutter.length > 0 && clutter.every(l => l.layout?.visibility === 'none'),
            roads: classes(['transportation', 'streets']), names: classes(['transportation_name', 'street_labels']),
            land: gl.getPaintProperty('background', 'background-color'),
            water: group(['water', 'water_polygons']).map(l => l.paint['fill-color']),
            road: group(['transportation', 'streets']).map(l => l.paint?.['line-color']),
            thai: layers.some(l => JSON.stringify(l.layout?.['text-field'] || '').includes('name:th')),
            credit: map.attributionControl.getContainer().innerText
        };
    });
    assert.ok(facts.hidden);
    assert.ok(facts.roads.includes('primary'));
    assert.ok(facts.names.includes('primary') || facts.names.includes('secondary'));
    for (const minor of ['tertiary', 'residential', 'unclassified', 'minor', 'service', 'track', 'path']) {
        assert.ok(!facts.roads.includes(minor) && !facts.names.includes(minor), minor);
    }
    assert.equal(facts.land, style.land);
    assert.ok(facts.water.includes(style.water) && facts.road.includes(style.road));
    if (openFreeMap) assert.ok(facts.thai);
    assert.match(facts.credit, openFreeMap ? /OpenFreeMap/ : /VersaTiles/);
    assert.match(facts.credit, openFreeMap ? /OpenMapTiles/ : /ESA WorldCover/);
    assert.doesNotMatch(facts.credit, openFreeMap ? /VersaTiles/ : /OpenFreeMap/);
}

// Inspect the rendered map itself, including the saved view used by the PDF batch.
async function checkColors(url) {
    const counts = await page.evaluate(async ({ url, style }) => {
        const img = new Image();
        img.src = url || getEl('pdf-image').src;
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);
        const data = ctx.getImageData(0, 0, img.width, img.height).data;
        return [style.road, style.land, style.water, '#e24b4a'].map(hex => {
            const [r, g, b] = hex.slice(1).match(/../g).map(n => parseInt(n, 16));
            let matches = 0;
            for (let i = 0; i < data.length; i += 4) {
                if (Math.abs(data[i] - r) < 6 && Math.abs(data[i+1] - g) < 6 && Math.abs(data[i+2] - b) < 6) matches++;
            }
            return matches;
        });
    }, { url, style });
    assert.ok(counts.every(n => n > 80), JSON.stringify(counts));
}

try {
    await page.goto(process.env.BASE_URL);
    await page.evaluate(() => {
        map.setView([13.745, 100.505], 16, { animate: false });
        loadProject({ markers: [{ latlng: map.getCenter(), pointType: 'tmc_signal', code: 'TMC-01' }] });
        recordHistory();
    });
    await menu();
    assert.ok(await page.isVisible('#vector-hint') && !await page.isVisible('#vector-style'));
    assert.ok(!await page.evaluate(() => !!window.maplibregl));
    await choose('Vector · Liberty');
    const original = await originals();
    await menu();
    await page.check('#vector-hide-poi');
    await page.check('#vector-hide-buildings');
    await page.check('#vector-main-roads');
    for (const key of ['road', 'land', 'water']) await page.fill('#vector-' + key, style[key]);
    await checkMap(true);
    await shot('liberty');
    const styled = await state();
    assert.deepEqual(styled.survey.layout.vectorStyle, style);
    await click('vector-reset');
    await click('survey-close');
    await ready();
    assert.deepEqual(await originals(), original);
    assert.equal((await state()).survey.layout.vectorStyle, undefined);
    await click('undo-btn');
    assert.deepEqual((await state()).survey, styled.survey);
    await click('redo-btn');
    assert.deepEqual(await originals(), original);
    await click('undo-btn');
    await checkMap(true);
    console.log('PASS OpenFreeMap road classes, names, Thai labels, credits, colour controls, original filters, undo and redo');

    await click('export-image-btn');
    await page.selectOption('#export-dpi', '150');
    page.once('dialog', dialog => dialog.accept('ถนนสายหลัก'));
    await click('save-frame');
    const before = await state();
    assert.deepEqual(before.survey.views[0].layout.vectorStyle, style);
    const [png] = await Promise.all([page.waitForEvent('download', { timeout: 80000 }), click('export-run-btn')]);
    const path = out + '/vector-style-a4.png';
    await png.saveAs(path);
    await checkColors('data:image/png;base64,' + (await readFile(path)).toString('base64'));
    assert.deepEqual(await state(), before);
    await page.reload();
    assert.deepEqual((await state()).survey, before.survey);
    await checkMap(true);
    assert.equal(await page.evaluate(() => currentBaseMapName), before.survey.views[0].base);
    console.log('PASS actual A4 PNG pixels preserve the pin and customised map, reload restores Liberty and its style');

    await menu();
    await choose('Vector · Gray (');
    await checkMap(false);
    await page.setViewportSize({ width: 320, height: 640 });
    await menu();
    assert.ok(await page.locator('#layer-panel').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await shot('mobile');
    await page.tap('#map-fade');
    await page.tap('#vector-reset');
    assert.equal((await state()).survey.layout.baseFade, 45);
    await choose('แผนที่ปกติ');
    assert.doesNotMatch(await page.innerText('#map .leaflet-control-attribution'), /VersaTiles|OpenFreeMap/);
    await menu();
    assert.ok(!await page.isVisible('#vector-style'));
    await page.uncheck('#map-fade');
    await click('survey-close');
    console.log('PASS VersaTiles filters include street labels, narrow controls, independent fade and raster switch');

    await page.setViewportSize({ width: 1280, height: 900 });
    await click('survey-tools-btn');
    await click('survey-more');
    await click('tab-views');
    await page.uncheck('#batch-pm');
    const normal = await state();
    await click('batch-pdf');
    await page.waitForSelector('#pdf-preview[open]', { timeout: 80000 });
    await checkColors();
    await click('pdf-close');
    assert.deepEqual(await state(), normal);
    assert.equal(await page.evaluate(() => currentBaseMapName), 'แผนที่ปกติ');
    assert.doesNotMatch(await page.innerText('#map .leaflet-control-attribution'), /VersaTiles|OpenFreeMap/);
    await page.locator('#view-list button').first().click();
    await page.waitForSelector('#export-panel');
    await checkMap(true);
    await click('export-cancel-btn');
    await ready();
    assert.deepEqual(await originals(), original);
    assert.deepEqual(await state(), normal);
    await page.reload();
    assert.equal(await page.evaluate(() => currentBaseMapName), 'แผนที่ปกติ');
    assert.ok(!await page.evaluate(() => !!window.maplibregl));
    console.log('PASS a saved vector frame and batch export leave the raster preference and lazy loading intact');
    await page.evaluate(() => loadProject({ survey: { layout: { vectorStyle: {
        hidePoi: 'true', water: 'url(bad)', road: '#z12345', land: ['#123456'], custom: true
    } } } }));
    assert.equal((await state()).survey.layout.vectorStyle, undefined);
    assert.deepEqual(errors, []);
    console.log('PASS PDF batch uses saved colours, restores the raster, frame cancellation restores style, invalid options ignored');
} finally {
    await browser.close();
}
