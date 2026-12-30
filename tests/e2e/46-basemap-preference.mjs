import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { clickTool } from './toolbar.mjs';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 850 } });
page.setDefaultTimeout(15000);
const errors = [];
page.on('pageerror', e => errors.push(e.message));
const normal = 'แผนที่ปกติ', hybrid = 'ภาพถ่ายดาวเทียม (Hybrid)';
const preference = 'map-tools-classic:basemap';
const select = async name => {
    await clickTool(page, '#toggle-layers-btn');
    await page.click('#layer-options [data-basemap="' + name + '"]');
};
async function check(name) {
    assert.equal(await page.evaluate(() => currentBaseMapName), name);
    assert.deepEqual(await page.evaluate(() => Object.keys(baseMaps).filter(k => map.hasLayer(baseMaps[k]))), [name]);
    assert.equal(await page.locator('#layer-options [aria-pressed=true]').getAttribute('data-basemap'), name);
}
async function views() {
    await page.click('#survey-tools-btn');
    await page.click('#survey-more');
    await page.click('#tab-views');
}

try {
    await page.goto(process.env.BASE_URL);
    await check(normal);
    await select(hybrid);
    await check(hybrid);
    await page.reload();
    await check(hybrid);
    assert.equal(await page.evaluate(() => localStorage.getItem(AUTOSAVE_KEY)), null);
    assert.equal(await page.evaluate(() => !!window.maplibregl), false);
    assert.match(await page.innerText('.leaflet-control-attribution'), /Esri/);
    console.log('PASS an empty map restores Hybrid, its credits and the selected menu item without creating a project');

    await views();
    page.once('dialog', dialog => dialog.accept('ดาวเทียม'));
    await page.click('#view-add');
    await page.click('#survey-close');
    await select(normal);
    await views();
    await page.locator('#view-list button').first().click();
    await check(hybrid);
    await page.reload();
    await check(normal);
    assert.equal(await page.evaluate(() => serializeProject().survey.views[0].base), hybrid);
    console.log('PASS opening a saved view does not replace the explicit browser preference');

    await page.evaluate(key => localStorage.setItem(key, '__proto__'), preference);
    await page.reload();
    await check(normal);
    await page.evaluate(key => {
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, value) {
            if (k === key) throw new DOMException('blocked', 'SecurityError');
            return set.call(this, k, value);
        };
    }, preference);
    await select(hybrid);
    await check(hybrid);
    assert.equal(await page.isVisible('#save-warning'), false);
    console.log('PASS unknown preferences and blocked writes leave the map and project usable');

    const script = '**/maplibre-gl@*/dist/maplibre-gl.js';
    await page.route(script, route => route.abort());
    await page.reload();
    await page.evaluate(key => localStorage.setItem(key, 'Vector · Bright'), preference);
    await page.reload();
    await page.waitForFunction(() => getEl('app-toast')?.textContent.includes('vector ไม่สำเร็จ'));
    await check(normal);
    await select(normal);
    await page.unroute(script);
    await page.reload();
    await check(normal);
    assert.equal(await page.evaluate(() => !!window.maplibregl), false);
    console.log('PASS unavailable vector scripts keep OSM usable and an explicit OSM selection clears the failed preference');

    let release;
    const gate = new Promise(resolve => { release = resolve; });
    await page.route(script, async route => { await gate; await route.continue(); });
    const loading = page.waitForRequest(script);
    await select('Vector · Bright');
    await loading;
    await select(hybrid);
    release();
    await page.evaluate(() => mapLibreLoading);
    await check(hybrid);
    await page.reload();
    await check(hybrid);
    console.log('PASS a slow vector request cannot override a newer selection or its saved preference');

    await page.addInitScript(() => {
        const original = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
            return kind.includes('webgl') ? null : original.call(this, kind, ...args);
        };
    });
    await page.evaluate(key => localStorage.setItem(key, 'Vector · Bright'), preference);
    await page.reload();
    await page.waitForFunction(() => getEl('app-toast')?.textContent.includes('เปิดแผนที่ไม่ได้'));
    await check(normal);
    assert.equal(await page.evaluate(() => {
        let vectors = 0;
        map.eachLayer(layer => { if (layer.isVectorBasemap) vectors++; });
        return vectors;
    }), 0);
    assert.equal(await page.locator('.leaflet-gl-layer').count(), 0);
    await select(hybrid);
    await check(hybrid);
    assert.deepEqual(errors, []);
    console.log('PASS failed WebGL initialisation leaves a single working raster layer and no broken adapter');
} finally {
    await browser.close();
}
