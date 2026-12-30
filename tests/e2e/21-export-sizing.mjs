import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { crc32 } from 'node:zlib';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, hasTouch: true });
page.setDefaultTimeout(12000);
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.route('https://tile.openstreetmap.org/**', r => r.fulfill({
    headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#dfe9ee"/></svg>'
}));
const out = process.env.OUT_DIR;
const click = id => page.click('#' + id);
const size = () => page.innerText('#export-size-info');
const frame = () => page.locator('#export-frame').boundingBox();
async function exportPng(name, width, height, dpi) {
    const before = await page.evaluate(() => [map.getCenter(), map.getZoom(), map.getSize()]);
    const [download] = await Promise.all([
        page.waitForEvent('download', { timeout: 45000 }), click('export-run-btn')
    ]);
    const path = out + '/export-' + name + '.png';
    await download.saveAs(path);
    const png = await readFile(path);
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [width, height]);
    if (dpi) {
        const densities = [];
        for (let i = 8; i < png.length; i += png.readUInt32BE(i) + 12) {
            const type = png.toString('ascii', i + 4, i + 8);
            if (type === 'IDAT') break;
            if (type !== 'pHYs') continue;
            assert.equal(png.readUInt32BE(i + 17), crc32(png.subarray(i + 4, i + 17)));
            densities.push([png.readUInt32BE(i + 8), png.readUInt32BE(i + 12), png[i + 16]]);
        }
        assert.deepEqual(densities, [[Math.round(dpi / 0.0254), Math.round(dpi / 0.0254), 1]]);
    }
    await page.waitForSelector('#export-panel', { state: 'hidden' });
    assert.deepEqual(await page.evaluate(() => [map.getCenter(), map.getZoom(), map.getSize()]), before);
}

try {
    await page.goto(process.env.BASE_URL);
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => loadProject({ markers: [
        { latlng: { lat: 13.7563, lng: 100.5018 }, pointType: 'mb', code: 'MB-01', labelText: 'ตัวอย่าง' }
    ] }));
    await click('export-image-btn');
    assert.equal(await size(), '2339 × 1654 px');
    await page.fill('#export-title', 'แผนที่ตัวอย่าง');
    assert.equal(await page.innerText('#export-frame .export-title-text'), 'แผนที่ตัวอย่าง');
    for (const [id, selector] of [['north', '.export-north'], ['legend', '.survey-legend'], ['scale', '.leaflet-control-scale']]) {
        const overlay = page.locator('#export-frame ' + selector);
        assert.ok(await overlay.isVisible());
        assert.equal(await overlay.evaluate(el => getComputedStyle(el).pointerEvents), 'none');
        await page.uncheck('#export-' + id);
        assert.equal(await overlay.count(), 0);
        await page.check('#export-' + id);
    }
    await page.uncheck('#export-labels');
    assert.equal(await page.isVisible('#map .pin-label'), false);
    await page.check('#export-labels');
    assert.ok(await page.isVisible('#map .pin-label'));
    console.log('PASS live title, labels, north arrow, scale and legend without blocking map gestures');
    await click('export-screen');
    assert.equal(await size(), '1280 × 800 px');
    for (const id of ['export-frame', 'export-dpi', 'export-title', 'export-north', 'report-template']) {
        assert.equal(await page.isVisible('#' + id), false);
    }
    await exportPng('viewport', 1280, 800);
    console.log('PASS full viewport PNG, matching controls and map restoration');

    await click('export-image-btn');
    await click('export-screen');
    assert.equal(await page.inputValue('#export-paper'), 'a4l');
    await page.selectOption('#export-dpi', '200');
    await exportPng('paper-density', 2339, 1654, 200);

    await click('export-image-btn');
    for (const [format, w, h] of [
        ['classic', 1600, 1200], ['square', 1080, 1080], ['portrait', 1200, 1600],
        ['tall', 1080, 1920], ['wide', 1920, 1080]
    ]) {
        await page.selectOption('#export-paper', format);
        assert.equal(await size(), w + ' × ' + h + ' px');
        const box = await frame();
        assert.ok(Math.abs(box.width / box.height - w / h) < .005, format);
    }
    const expanded = await frame();
    await click('export-collapse');
    assert.ok((await frame()).width > expanded.width);
    assert.ok(await page.isVisible('#arrange-frame'));
    await exportPng('wide', 1920, 1080);
    console.log('PASS five image ratios and larger preview after folding the panel');

    await click('export-image-btn');
    await page.fill('#export-width', '0');
    assert.ok(await page.locator('#export-run-btn').isDisabled());
    assert.equal(await page.isVisible('#export-frame'), false);
    await page.fill('#export-width', '6000');
    await page.fill('#export-height', '6000');
    assert.ok(await page.locator('#save-frame').isDisabled());
    assert.match(await page.innerText('#export-error'), /20 ล้าน/);
    await click('export-screen');
    await click('export-collapse');
    await click('export-screen');
    assert.ok(await page.isVisible('#export-width'));
    assert.ok(await page.locator('#export-run-btn').isDisabled());
    await page.fill('#export-width', '1357');
    await page.fill('#export-height', '763');
    assert.equal(await page.inputValue('#export-paper'), 'custom');
    assert.equal(await size(), '1357 × 763 px');
    await page.fill('#export-title', 'พื้นที่ตัวอย่าง');
    await click('export-collapse');
    const original = await frame();
    page.once('dialog', d => d.accept('ตัวอย่าง'));
    await click('save-frame');
    await exportPng('custom', 1357, 763);
    await page.evaluate(() => loadProject(JSON.parse(JSON.stringify(serializeProject()))));
    await click('export-image-btn');
    await page.selectOption('#export-paper', 'square');
    await click('export-cancel-btn');
    await click('survey-tools-btn');
    await click('survey-more');
    await click('tab-views');
    await page.locator('#view-list button').first().click();
    await page.waitForSelector('#export-frame');
    assert.equal(await size(), '1357 × 763 px');
    assert.deepEqual(await frame(), original);
    assert.equal(await page.inputValue('#export-title'), 'พื้นที่ตัวอย่าง');
    await page.evaluate(() => { window.modernScreenshot = null; });
    await exportPng('fallback', 1357, 763);
    console.log('PASS custom pixels, invalid size recovery, JSON view recall and fallback renderer');

    await click('export-image-btn');
    await page.selectOption('#export-paper', 'a3l');
    await page.selectOption('#export-dpi', '150');
    await exportPng('fallback-density', 2480, 1754, 150);
    console.log('PASS A4 and A3 paper density metadata and checksums in both PNG renderers');

    for (const [width, height] of [[375, 812], [320, 580], [844, 390]]) {
        await page.setViewportSize({ width, height });
        await page.tap('#export-image-btn');
        await page.tap('#export-collapse');
        await page.selectOption('#export-paper', 'tall');
        assert.ok(await page.evaluate(() => ['export-panel', 'export-settings'].every(id => {
            const el = document.getElementById(id);
            return el.scrollWidth <= el.clientWidth + 1;
        })));
        await page.tap('#export-collapse');
        const rect = await frame();
        assert.ok(rect.y + rect.height <= height && rect.y > 0);
        await page.tap('#export-screen');
        assert.equal(await size(), width + ' × ' + height + ' px');
        if (width === 375) await exportPng('mobile', width, height);
        else await page.tap('#export-cancel-btn');
    }
    assert.deepEqual(errors, []);
    console.log('PASS touch controls, portrait and landscape previews and mobile viewport PNG');
} finally {
    await browser.close();
}
