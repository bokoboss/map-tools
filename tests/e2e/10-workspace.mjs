import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.setDefaultTimeout(9000);
const errors = [];
page.on('pageerror', error => errors.push(error.message));
try {
    await page.goto(process.env.BASE_URL);
    await page.setInputFiles('#import-csv-input', process.env.OUT_DIR + '/import-th.csv');
    await page.waitForFunction(() => markers.length === 7);
    await page.click('#toggle-points');
    await page.fill('#point-query', 'TMC-');
    const download = page.waitForEvent('download');
    await page.click('#csv-results');
    const result = await readFile(await (await download).path(), 'utf8');
    assert.equal(result.trim().split('\n').length, 3);
    assert.ok(result.includes('TMC-02') && !result.includes('UT-01'));
    await page.click('#fit-results');
    await page.waitForSelector('#point-panel', {state: 'hidden'});
    console.log('PASS filtered CSV and map selection');
    await page.click('#survey-tools-btn');
    await page.uncheck('#visible-tmc_signal');
    assert.ok(await page.evaluate(() => !map.hasLayer(markers[0]) && !map.hasLayer(markers[0].circleLayerGroup)
        && serializeProject().markers.length === 7));
    await page.click('#show-all-layers');
    await page.check('#lock-pins');
    assert.ok(await page.evaluate(() => map.hasLayer(markers[0]) && !markers[0].dragging.enabled()));
    console.log('PASS hide, restore and lock survey pins without dropping data');
    await page.check('#move-labels');
    await page.click('#survey-close');
    // The filtered fit can still be animating. Finish it before centering
    // the pin, otherwise its label moves between measurement and pointerdown.
    await page.waitForSelector('#map .leaflet-zoom-anim', { state: 'detached' });
    await page.evaluate(() => map.setView(markers[0].getLatLng(), 17, { animate: false }));
    const label = page.locator('.pin-label').filter({ hasText: 'TMC-01' });
    const box = await label.boundingBox();
    await page.mouse.move(box.x + 8, box.y + 6);
    await page.mouse.down();
    await page.mouse.move(box.x + 28, box.y + 46, { steps: 5 });
    await page.mouse.up();
    await page.waitForFunction(() => markers[0].labelOffset);
    assert.deepEqual(await page.evaluate(() => markers[0].labelOffset), [20, 40]);
    console.log('PASS drag label independently');
    await page.click('#survey-tools-btn');
    await page.click('#tab-flow');
    const csv = 'from,to,period,volume\nTMC-01,MB-01,AM,500\nTMC-01,MB-01,AM,250\nMB-01,TMC-01,PM,22';
    await page.fill('#flow-source', csv);
    await page.selectOption('#flow-mode', 'lines');
    await page.click('#flow-apply');
    assert.equal(await page.innerText('.flow-tag'), 'AM · 750');
    await page.selectOption('#flow-period', 'PM');
    await page.selectOption('#flow-mode', 'circles');
    assert.equal(await page.innerText('.flow-tag'), 'PM · 22');
    await page.fill('#flow-source', csv.replace('MB-01', 'MISSING'));
    await page.click('#flow-apply');
    assert.match(await page.innerText('#flow-error'), /แถว 2/);
    await page.evaluate(() => autosaveNow());
    await page.reload();
    assert.equal(await page.innerText('.flow-tag'), 'PM · 22');
    assert.deepEqual(await page.evaluate(() => markers[0].labelOffset), [20, 40]);
    assert.ok(await page.evaluate(() => !markers[0].dragging.enabled()));
    console.log('PASS flow aggregation, periods, invalid replacement and project restore');
    await page.click('#survey-tools-btn');
    await page.click('#tab-flow');
    await page.click('#flow-clear');
    await page.keyboard.press('Control+z');
    assert.equal(await page.innerText('.flow-tag'), 'PM · 22');
    await page.setViewportSize({ width: 375, height: 812 });
    await page.screenshot({ path: process.env.OUT_DIR + '/survey-flow.png' });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors, []);
    console.log('PASS undo flow deletion and mobile layout');
} finally {
    await browser.close();
}
