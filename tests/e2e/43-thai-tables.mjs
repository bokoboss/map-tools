import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { clickTool } from './toolbar.mjs';

const browser = await chromium.launch();
const page = await browser.newPage();
page.setDefaultTimeout(12000);
const errors = [];
page.on('pageerror', error => errors.push(error.message));
// The Thai block in Windows-874 starts with ก at 0xA1.
const cp874 = text => Buffer.from(Array.from(text, c => c.charCodeAt(0) < 128
    ? c.charCodeAt(0) : c.charCodeAt(0) - 0x0e01 + 0xa1));
const upload = (id, buffer, name = 'สำรวจ.csv') => page.setInputFiles('#' + id,
    { name, buffer, mimeType: 'text/csv' });
const state = () => page.evaluate(() => serializeProject());
const click = id => page.click('#' + id);

try {
    await page.goto(process.env.BASE_URL);
    await upload('import-csv-input', cp874('code,name,lat,lng,type\r\nMB-01,แยกตลาด,13.74,100.54,mb'));
    await page.waitForFunction(() => markers.length === 1);
    assert.equal((await state()).markers[0].labelText, 'แยกตลาด');
    const header = 'รหัส,ชื่อ,ละติจูด,ลองจิจูด,ประเภท\r\n';
    await upload('import-csv-input', cp874(header + 'MB-02,"ถนนใหญ่, ฝั่งใต้",13.75,100.53,mb'));
    await page.waitForFunction(() => markers.length === 2);
    await upload('import-csv-input', Buffer.from('\ufeff' + header + 'MB-03,สะพาน 🚗,13.76,100.52,mb'));
    await page.waitForFunction(() => markers.length === 3);
    const names = ['แยกตลาด', 'ถนนใหญ่, ฝั่งใต้', 'สะพาน 🚗'];
    assert.deepEqual((await state()).markers.map(m => m.labelText), names);
    const [csv] = await Promise.all([page.waitForEvent('download'), clickTool(page, '#export-csv-btn')]);
    const downloaded = await readFile(await csv.path(), 'utf8');
    for (const name of names) assert.ok(downloaded.includes(name));
    console.log('PASS CP874 with Thai or English headers and UTF-8 BOM preserve names through CSV export');

    await click('survey-tools-btn');
    await click('tab-flow');
    await upload('flow-file', cp874('from;to;period;volume\nMB-01;MB-02;เช้า;1,200'));
    await page.waitForFunction(() => getEl('flow-source').value.includes('1,200'));
    await click('flow-apply');
    const [flow] = (await state()).survey.flows;
    assert.equal(flow.period, 'เช้า');
    assert.equal(flow.volume, 1200);
    console.log('PASS flow import preserves the Thai period and grouped count');

    await click('tab-tmc');
    if (!await page.isVisible('#tmc-source')) await page.locator('#survey-tmc summary').first().click();
    const table = 'id\tname\tlat\tlng\tfrom\tto\tam\tpm\n1\tแยกน้ำพุ\t13.75\t100.5\tN\tS\t0\t52';
    await upload('tmc-file', cp874(table), 'แยก.tsv');
    await page.waitForFunction(() => getEl('tmc-source').value.includes('52'));
    assert.equal(await page.inputValue('#tmc-source'), table);
    await click('tmc-import');
    await click('tmc-import-apply');
    await page.waitForFunction(() => tmc.count === 1);
    const [diagram] = (await state()).survey.tmc;
    assert.equal(diagram.name, 'แยกน้ำพุ');
    assert.deepEqual(diagram.counts.filter(c => Object.keys(c).length), [{ am: 0, pm: 52 }]);
    assert.deepEqual(errors, []);
    console.log('PASS TMC preview and import retain the Thai diagram name and explicit zero from CP874 TSV');
} finally {
    await browser.close();
}
