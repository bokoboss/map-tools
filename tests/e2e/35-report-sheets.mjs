import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1360, height: 940 }, hasTouch: true });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.setDefaultTimeout(12500);
await page.route('https://tile.openstreetmap.org/**', r => r.fulfill({
    headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"/>'
}));
const click = id => page.click('#' + id);
const expand = async () => {
    await click('export-image-btn');
    await page.selectOption('#export-paper', 'a4l');
    await page.selectOption('#export-dpi', '150');
    await page.locator('#report-template summary').click();
};
try {
    await page.goto(process.env.BASE_URL);
    await page.evaluate(() => localStorage.setItem(reportKey, JSON.stringify({ project: 'โครงการเดิม', figure: '12' })));
    await page.reload();
    await expand();
    assert.equal(await page.inputValue('#report-project'), 'โครงการเดิม');
    await page.fill('#report-name', 'แบบสำรวจ');
    await page.fill('#report-company', 'หน่วยงานทดสอบ');
    await page.fill('#report-author', 'สมมติ');
    await page.fill('#report-reviewer', 'ฝ่ายตรวจสอบ');
    await page.fill('#report-drawing', 'TM-123');
    await click('report-save');
    await page.reload();
    await expand();
    assert.equal(await page.inputValue('#report-name'), 'แบบสำรวจ');
    assert.equal(await page.inputValue('#report-company'), 'หน่วยงานทดสอบ');
    await page.selectOption('#report-templates', 'แม่แบบเดิม');
    assert.equal(await page.inputValue('#report-company'), '');
    await page.fill('#report-name', 'แบบย่อ');
    await page.uncheck('#report-frame');
    assert.ok(!await page.isVisible('#report-company'));
    await click('report-save');
    await page.locator('#report-template summary').click();
    await click('report-clear');
    assert.equal(await page.locator('#report-templates option').count(), 4);
    await page.fill('#report-name', 'แบบสำรวจ');
    await click('report-save');
    assert.match(await page.innerText('#action-message'), /แบบสำรวจ/);
    await page.keyboard.press('Escape');
    await page.selectOption('#report-templates', 'แบบย่อ');
    assert.ok(!await page.isChecked('#report-frame'));
    await click('report-delete');
    await page.click('#action-confirm [value=accept]');
    assert.equal(await page.locator('#report-templates option').count(), 3);
    await page.selectOption('#report-templates', 'แบบสำรวจ');
    assert.ok(await page.isChecked('#report-frame'));
    assert.equal(await page.inputValue('#report-drawing'), 'TM-123');
    console.log('PASS migration, named templates, frame preference, clearing inputs and selective deletion');

    await page.fill('#export-title', 'ปริมาณจราจรทดสอบ');
    await click('export-pdf');
    await page.waitForSelector('#pdf-preview[open]', { timeout: 30000 });
    await page.route('**/Sarabun-Regular.ttf', r => r.fulfill({ status: 404 }), { times: 1 });
    await click('pdf-save');
    await page.waitForSelector('#pdf-error:not(:empty)');
    assert.match(await page.innerText('#pdf-error'), /ฟอนต์ไทย/);
    const [file] = await Promise.all([page.waitForEvent('download', { timeout: 25000 }), click('pdf-save')]);
    const path = process.env.OUT_DIR + '/searchable.pdf';
    await file.saveAs(path);
    const data = await readFile(path);
    const texts = await page.evaluate(async src => {
        const { PDFDocument, PDFName, decodePDFRawStream } = PDFLib;
        const doc = await PDFDocument.load(Uint8Array.from(atob(src), ch => ch.charCodeAt(0)));
        const leaf = doc.getPages()[0].node;
        const fonts = leaf.Resources().lookup(PDFName.of('Font'));
        const font = fonts.lookup(fonts.keys()[0]);
        const decode = stream => new TextDecoder().decode(decodePDFRawStream(stream).decode());
        const unicode = decode(font.lookup(PDFName.of('ToUnicode')));
        const map = new Map([...unicode.matchAll(/<([a-f\d]{4})>\s+<([a-f\d]{4})>/gi)]
            .map(([, from, to]) => [parseInt(from, 16), String.fromCodePoint(parseInt(to, 16))]));
        const commands = decode(leaf.Contents().lookup(0));
        if (!commands.includes('3 Tr')) throw Error('The search text should not be overprinted');
        return [...commands.matchAll(/<([a-f\d]+)> Tj/gi)].map(([, line]) =>
            line.match(/..../g).map(id => map.get(parseInt(id, 16))).join(''));
    }, data.toString('base64'));
    for (const value of ['ปริมาณจราจรทดสอบ', 'โครงการเดิม', 'หน่วยงานทดสอบ', 'สมมติ', 'ฝ่ายตรวจสอบ', 'ผู้จัดทำ', 'TM-123']) {
        assert.ok(texts.includes(value), value);
    }
    assert.deepEqual(errors, []);
    console.log('PASS recoverable font failure and searchable Thai strings decoded from PDF page contents');
} finally {
    await browser.close();
}
