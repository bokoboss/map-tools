import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1320, height: 920 }, acceptDownloads: true });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.setDefaultTimeout(15000);
await page.route('https://tile.openstreetmap.org/**', route => route.fulfill({
    contentType: 'image/svg+xml', headers: { 'Access-Control-Allow-Origin': '*' },
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#dde5ef"/></svg>'
}));
const click = id => page.click('#' + id);
const preview = () => page.waitForSelector('#pdf-preview[open]', { timeout: 45000 });
const waitImage = () => page.locator('#pdf-image').evaluate(async image => {
    await image.decode();
    return [image.naturalWidth, image.naturalHeight];
});
const close = async () => {
    await click('pdf-close');
    await page.waitForFunction(() => !getEl('pdf-image').hasAttribute('src'));
};
const state = () => page.evaluate(() => ({
    survey: serializeProject().survey, center: map.getCenter(), zoom: map.getZoom(), historyIndex,
    saved: localStorage.getItem(AUTOSAVE_KEY), figure: reportFigure.value, title: exportTitle.value
}));
async function savePdf(fileName, sizes) {
    const [file] = await Promise.all([page.waitForEvent('download', { timeout: 45000 }), click('pdf-save')]);
    const path = process.env.OUT_DIR + '/' + fileName;
    await file.saveAs(path);
    const data = await readFile(path);
    assert.equal(data.subarray(0, 5).toString(), '%PDF-');
    // Read the actual download, including the page boxes and the embedded images.
    const facts = await page.evaluate(async data => {
        const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
        const doc = await PDFLib.PDFDocument.load(bytes);
        return doc.getPages().map(p => {
            const { width, height } = p.getSize();
            const objects = p.node.Resources().lookup(PDFLib.PDFName.of('XObject'));
            const image = objects.lookup(objects.keys()[0]);
            const dim = key => image.dict.lookup(PDFLib.PDFName.of(key)).asNumber();
            return [Math.round(width * 25.4 / 72), Math.round(height * 25.4 / 72), dim('Width'), dim('Height')];
        });
    }, data.toString('base64'));
    assert.deepEqual(facts, sizes);
}

try {
    await page.goto(process.env.BASE_URL);
    await page.evaluate(async () => {
        await document.fonts.ready;
        loadProject({ markers: [], survey: { tmc: [{ id: 1, name: 'จุด ก', point: map.getCenter(),
            style: 'single', size: 152, offset: [125, 0], counts: [{ am: 256, pm: 180 }] }] } });
        recordHistory();
        // Establish the saved baseline before the background timer or slow font downloads.
        autosaveNow();
    });
    await click('export-image-btn');
    await page.selectOption('#export-paper', 'custom');
    await page.fill('#export-width', '0');
    assert.ok(await page.isDisabled('#export-pdf'));
    await page.selectOption('#export-paper', 'a4l');
    await page.selectOption('#export-dpi', '150');
    await page.fill('#export-title', 'ปริมาณจราจร A4');
    await page.check('#frame-fade');
    const before = await state();
    await click('export-pdf');
    await preview();
    assert.deepEqual(await waitImage(), [1754, 1240]);
    assert.match(await page.getAttribute('#pdf-image', 'alt'), /รูปที่ 1 · ปริมาณจราจร A4/);
    assert.ok(await page.isDisabled('#pdf-prev') && await page.isDisabled('#pdf-next'));
    await click('pdf-fit');
    assert.equal(await page.getAttribute('#pdf-fit', 'aria-pressed'), 'true');
    await page.route('**/pdf-lib.min.js', r => r.abort(), { times: 1 });
    await click('pdf-save');
    await page.waitForSelector('#pdf-error:not(:empty)');
    assert.ok(await page.isEnabled('#pdf-save'));
    await savePdf('single.pdf', [[297, 210, 1754, 1240]]);
    await close();
    assert.ok(await page.isVisible('#export-panel'));
    assert.ok(await page.isChecked('#frame-fade'));
    assert.ok(await page.isVisible('#export-frame button.survey-legend-title'));
    await page.locator('#export-frame button.survey-legend-title').click();
    await page.waitForSelector('#legend-sizer:popover-open');
    await page.keyboard.press('Escape');
    assert.deepEqual(await state(), before);
    console.log('PASS A4 PDF preview, zoom, download retry and unchanged temporary frame');

    // Remember two formats, then select two scenarios and one period.
    for (const [key, name] of [['a4p', 'แนวตั้ง'], ['a3l', 'แนวนอน']]) {
        await page.selectOption('#export-paper', key);
        await page.fill('#export-title', 'ตัวอย่าง ' + name);
        page.once('dialog', d => d.accept(name));
        await click('save-frame');
    }
    await click('export-cancel-btn');
    await click('survey-tools-btn');
    await click('survey-more');
    await click('tab-cases');
    await page.fill('#case-name', 'อนาคต');
    await click('case-copy');
    await click('survey-more');
    await click('tab-views');
    await page.uncheck('#batch-pm');
    await page.fill('#batch-start', '7');
    assert.match(await page.innerText('#batch-pdf'), /4 หน้า/);
    const initial = await state();
    await page.evaluate(() => { getEl('batch-pdf').click(); getEl('batch-stop').click(); });
    await page.waitForSelector('#batch-progress', { state: 'hidden' });
    assert.ok(!await page.isVisible('#pdf-preview'));
    assert.deepEqual(await state(), initial);
    console.log('PASS cancelled PDF batch restores the scenario, map, history and autosave');

    await click('batch-pdf');
    await preview();
    assert.deepEqual(await waitImage(), [1240, 1754]);
    assert.match(await page.getAttribute('#pdf-image', 'alt'), /รูปที่ 7 .*แนวตั้ง · ปัจจุบัน · เช้า/);
    await click('pdf-next');
    assert.match(await page.getAttribute('#pdf-image', 'alt'), /รูปที่ 8 .*แนวตั้ง · อนาคต · เช้า/);
    await page.selectOption('#pdf-page', '3');
    assert.deepEqual(await waitImage(), [2480, 1754]);
    assert.match(await page.getAttribute('#pdf-image', 'alt'), /รูปที่ 10 .*แนวนอน · อนาคต · เช้า/);
    assert.ok(await page.isDisabled('#pdf-next'));
    await click('pdf-prev');
    assert.match(await page.getAttribute('#pdf-image', 'alt'), /รูปที่ 9 /);
    await savePdf('mixed.pdf', [[210, 297, 1240, 1754], [210, 297, 1240, 1754],
        [420, 297, 2480, 1754], [420, 297, 2480, 1754]]);
    await close();
    assert.deepEqual(await state(), initial);
    console.log('PASS mixed paper sizes, page sequence, figure offset, scenarios and PDF page count');

    await page.evaluate(() => {
        window.modernScreenshot = { domToBlob: () => Promise.reject(Error('failed')) };
        window.html2canvas = () => Promise.reject(Error('test fallback failure'));
    });
    await click('batch-pdf');
    await page.waitForSelector('#batch-error:not(:empty)');
    assert.match(await page.innerText('#batch-error'), /test fallback failure/);
    assert.ok(!await page.isVisible('#pdf-preview'));
    assert.deepEqual(await state(), initial);
    assert.deepEqual(errors, []);
    console.log('PASS failure in rendering does not publish a partial PDF or change project data');
} finally {
    await browser.close();
}
