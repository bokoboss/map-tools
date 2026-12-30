import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { clickTool } from './toolbar.mjs';

const browser = await chromium.launch();
const page = await browser.newPage();
page.setDefaultTimeout(12000);
const errors = [];
page.on('pageerror', error => errors.push(error.message));
const points = [
    ['=1+2', '+ชื่อ, "ทดสอบ"'],
    ['+แยก', '-หัวมุม'],
    ['-01', '@ตลาด'],
    ['@รหัส', '=1+2'],
    ['MB-05', '  \t=จุดพิเศษ'],
    ['MB-06', '＝ชื่อเต็ม'],
    ["'รหัสเดิม", 'ป้าย; แยก\nถนน'],
    ['MB-08', 'จุดปกติ'],
    ['MB-09', 'ถนน;สายหลัก']
];
const data = points.map(([code, labelText], i) => ({
    pointType: 'mb', code, labelText, latlng: [-13.75, -100.5 + i * .001],
    radii: [{ distance: 150, color: '#185FA5' }]
}));
const download = async selector => {
    const [file] = await Promise.all([page.waitForEvent('download'), clickTool(page, selector)]);
    return readFile(await file.path(), 'utf8');
};
const pairs = () => page.evaluate(() => markers.map(m => [m.code, m.labelText]));

try {
    await page.goto(process.env.BASE_URL);
    await page.setInputFiles('#file-input', {
        name: 'points.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ markers: data, shapes: [] }))
    });
    await page.waitForFunction(n => markers.length === n, data.length);
    const before = await pairs();
    const csv = await download('#export-csv-btn');
    assert.ok(csv.startsWith('\ufeffรหัส,ประเภท,ชื่อ/รายละเอียด,'));
    for (const value of ['=1+2', '+แยก', '-01', '@รหัส', '-หัวมุม', '@ตลาด', '  \t=จุดพิเศษ', '＝ชื่อเต็ม']) {
        assert.ok(csv.includes('"\t' + value + '"'), 'missing text guard for ' + value);
    }
    assert.ok(csv.includes('"\t+ชื่อ, ""ทดสอบ"""'));
    assert.ok(csv.includes('"ป้าย; แยก\nถนน"'));
    assert.ok(csv.includes(',จุดปกติ,-13.750000,-100.493000,150'));
    assert.ok(csv.includes(',"ถนน;สายหลัก",'));
    assert.deepEqual(await pairs(), before);
    console.log('PASS CSV quotes spreadsheet-like codes and names as text, retaining UTF-8 BOM, numeric coordinates and radii');

    await page.click('#toggle-points');
    await page.fill('#point-query', 'หัวมุม');
    const filtered = await download('#csv-results');
    assert.equal(filtered.split('\r\n').length, 2);
    assert.ok(filtered.includes('"\t+แยก",') && filtered.includes(',"\t-หัวมุม",'));
    await page.click('#close-points');
    console.log('PASS filtered point exports apply the same protection to both user-controlled columns');

    await clickTool(page, '#delete-all-btn');
    await page.click('#confirm-delete-all-btn');
    await page.setInputFiles('#import-csv-input', {
        name: 'roundtrip.csv', mimeType: 'text/csv', buffer: Buffer.from(csv)
    });
    await page.waitForFunction(n => markers.length === n, data.length);
    assert.deepEqual((await pairs()).sort(), points.map(([code, name]) => [code, name.trim()]).sort());
    const again = await download('#export-csv-btn');
    assert.equal(again.split('"\t=1+2"').length - 1, 2);
    assert.deepEqual(errors, []);
    console.log('PASS re-import preserves literal apostrophes and trimmed names without accumulating guards');
} finally {
    await browser.close();
}
