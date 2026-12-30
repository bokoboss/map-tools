import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 820 }, hasTouch: true });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.setDefaultTimeout(12500);
await page.route('https://tile.openstreetmap.org/**', route => route.fulfill({
    contentType: 'image/svg+xml', headers: { 'Access-Control-Allow-Origin': '*' },
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#dde5ef"/></svg>'
}));
const click = id => page.click('#' + id);
const snap = file => page.screenshot({ path: process.env.OUT_DIR + '/' + file + '.png' });
const views = async () => {
    await click('survey-tools-btn');
    await click('survey-more');
    await click('tab-views');
};
const preview = async () => {
    await page.waitForSelector('#pdf-preview[open]', { timeout: 45000 });
    await page.locator('#pdf-image').evaluate(el => el.decode());
};
try {
    await page.goto(process.env.BASE_URL);
    await page.evaluate(async () => {
        await document.fonts.ready;
        const latlng = { lat: map.getCenter().lat + 3, lng: map.getCenter().lng };
        loadProject({ markers: ['mb', 'ped', 'od', 'uturn'].map(pointType => ({ pointType, latlng })) });
        recordHistory();

        // Measure both the frame and the live map as each renderer receives it.
        window.keyFits = surface => {
            const rect = selector => surface.querySelector(selector).getBoundingClientRect();
            const key = rect('.survey-legend'), area = surface.getBoundingClientRect();
            return key.width > 0 && key.height > 0 && key.top >= area.top && key.right <= area.right &&
                [rect('.leaflet-control-scale'), rect('.leaflet-control-attribution')].every(r =>
                    key.bottom <= r.top || key.right <= r.left);
        };
        window.captures = [];
        for (const [lib, method] of [[modernScreenshot, 'domToBlob'], [window, 'html2canvas']]) {
            const render = lib[method];
            lib[method] = (surface, options) => {
                captures.push(keyFits(surface));
                return render(surface, options);
            };
        }
    });
    await click('export-image-btn');
    await page.selectOption('#export-dpi', '150');
    await click('report-template summary');
    await page.fill('#report-name', 'โลโก้ A');
    await page.fill('#report-project', 'จุดตัวอย่าง');
    await page.fill('#report-figure', '1.2');
    await page.setInputFiles('#report-logo', fileURLToPath(new URL('../../assets/basemaps/osm.jpg', import.meta.url)));
    await page.waitForSelector('#report-preview');
    await click('report-save');
    await page.setViewportSize({ width: 320, height: 568 });
    await click('report-template summary');
    await click('report-remove');
    assert.equal(await page.locator('#export-frame .export-title-block img').count(), 0);
    await page.fill('#report-name', 'แบบ B');
    await page.uncheck('#report-frame');
    await click('report-save');
    await click('report-template summary');
    await click('report-clear');
    assert.equal(await page.inputValue('#report-project'), '');
    await page.selectOption('#report-templates', 'โลโก้ A');
    assert.ok(await page.isVisible('#report-preview'));
    assert.ok(await page.isChecked('#report-frame'));
    assert.equal(await page.locator('#export-frame .export-title-block img').count(), 1);
    await page.selectOption('#report-templates', 'แบบ B');
    assert.ok(!await page.isVisible('#report-preview'));
    assert.ok(!await page.isChecked('#report-frame'));
    await click('report-delete');
    await page.click('#action-confirm [value=cancel]');
    assert.equal(await page.inputValue('#report-templates'), 'แบบ B');
    await click('report-delete');
    await page.click('#action-confirm [value=accept]');
    assert.equal(await page.locator('#report-templates option').count(), 2);
    await click('report-template summary');
    console.log('PASS removing a logo, switching and clearing templates and cancelling deletion');

    await page.setViewportSize({ width: 568, height: 320 });
    await page.waitForFunction(() => exportFrame.getBoundingClientRect().bottom <= innerHeight);
    assert.ok(await page.evaluate(() => keyFits(exportFrame)));
    await click('report-check');
    await page.click('#report-review button[value=close]');
    await click('export-pdf');
    await preview();
    await snap('landscape-pdf');
    await click('pdf-close');
    const [png] = await Promise.all([page.waitForEvent('download', { timeout: 45000 }), click('export-run-btn')]);
    await png.saveAs(process.env.OUT_DIR + '/landscape-paper.png');
    assert.deepEqual(await page.evaluate(() => captures), [true, true]);
    assert.equal(await page.evaluate(() => serializeProject().survey.legendLayout), undefined);
    console.log('PASS landscape A4 preview, PDF and PNG keep the legend clear of scale and credit');

    await page.setViewportSize({ width: 320, height: 568 });
    await views();
    page.once('dialog', d => d.accept('มือถือ'));
    await click('view-add');
    page.once('dialog', d => d.accept('มือถือ'));
    await click('view-add');
    assert.match(await page.innerText('#action-title'), /บันทึกทับมุมมอง/);
    await page.tap('#action-confirm [value=accept]');
    assert.equal(await page.locator('#view-list input').count(), 1);
    await click('view-frame');
    await click('export-collapse');
    await click('export-screen');
    assert.ok(await page.evaluate(() => keyFits(map.getContainer())));
    await click('export-screen');
    await click('export-legend-edit');
    await click('legend-options summary');
    const entries = page.locator('#legend-entries > div');
    const first = await entries.first().locator('input').getAttribute('data-entry');
    await entries.first().locator('button').last().click();
    assert.equal(await entries.nth(1).locator('input').getAttribute('data-entry'), first);
    await click('legend-reset');
    await page.click('.legend-tools button:last-child');
    page.once('dialog', d => d.accept('รายงาน'));
    await click('save-frame');
    await click('export-cancel-btn');
    await views();
    await page.uncheck('#batch-am');
    await page.uncheck('#batch-pm');
    assert.ok(await page.isDisabled('#batch-pdf'));
    await page.check('#batch-both');
    await page.fill('#batch-start', '0');
    await click('batch-pdf');
    assert.match(await page.innerText('#batch-error'), /1–99999/);
    await page.fill('#batch-start', '11');
    await click('batch-check');
    await page.click('#report-review button[value=close]');
    await click('batch-pdf');
    await preview();
    await snap('narrow-pdf');
    assert.match(await page.getAttribute('#pdf-image', 'alt'), /รูปที่ 11 .*มือถือ/);
    await click('pdf-next');
    assert.match(await page.getAttribute('#pdf-image', 'alt'), /รูปที่ 12 .*รายงาน/);
    await click('pdf-fit');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#pdf-preview', { state: 'hidden' });
    assert.deepEqual(await page.evaluate(() => captures), [true, true, true, true]);
    await page.locator('#view-list .danger').last().click();
    await page.click('#action-confirm [value=accept]');
    assert.equal(await page.locator('#view-list input').count(), 1);
    await click('survey-close');
    console.log('PASS narrow screen, legend order, batch numbering, preview escape and view removal');

    await page.route('https://tile.openstreetmap.org/**', route => route.fulfill({ status: 403, body: 'Blocked' }));
    await page.reload();
    await page.waitForSelector('#basemap-warning');
    await click('basemap-dismiss');
    await click('export-image-btn');
    await click('export-collapse');
    await page.check('#frame-fade');
    await click('export-pdf');
    await page.waitForSelector('#export-warning[open]');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#export-panel');
    assert.ok(await page.isChecked('#frame-fade'));
    await click('export-pdf');
    await page.click('#export-warning button[value=continue]');
    await preview();
    await click('pdf-close');
    assert.ok(await page.isChecked('#frame-fade'));
    await click('export-pdf');
    await page.click('#export-warning button[value=cancel]');
    await page.waitForSelector('#basemap-alternative');
    assert.ok(!await page.isVisible('#export-panel'));
    assert.ok(!await page.isVisible('#pdf-preview'));
    assert.deepEqual(errors, []);
    console.log('PASS partial basemap warning keeps the PDF draft on Escape, allows preview and returns to map on request');
} finally {
    await browser.close();
}
