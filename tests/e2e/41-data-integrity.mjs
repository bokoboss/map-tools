import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 840 } });
context.setDefaultTimeout(12000);
const errors = [];
context.on('page', page => page.on('pageerror', e => errors.push(e.message)));
const start = async () => {
    const page = await context.newPage();
    await page.goto(process.env.BASE_URL);
    await page.waitForSelector('#map.leaflet-container');
    return page;
};
const upload = (page, data) => page.setInputFiles('#file-input', {
    name: 'survey.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data))
});
const project = page => page.evaluate(() => serializeProject());
const saved = page => page.evaluate(() => localStorage.getItem('map-tools-classic:autosave'));
const pins = [
    { pointType: 'tmc_signal', code: 'TMC-01', latlng: [13.74, 100.53] },
    { pointType: 'mb', code: 'MB-01', latlng: [13.75, 100.54] }
];

try {
    const page = await start();
    await upload(page, { markers: pins, shapes: [] });
    await page.waitForFunction(() => serializeProject().markers.length === 2);
    await page.click('#survey-tools-btn');
    await page.click('#tab-flow');
    await page.selectOption('#flow-mode', 'lines');
    const apply = async text => {
        await page.fill('#flow-source', text);
        await page.click('#flow-apply');
    };
    const volumes = async () => (await project(page)).survey.flows.map(row => row.volume);
    await apply('from\tto\tperiod\tvolume\r\nTMC-01\tMB-01\tAM\t1,200\r\nTMC-01\tMB-01\tAM\t30\r\nMB-01\tTMC-01\tPM\t0');
    assert.deepEqual(await volumes(), [1200, 30, 0]);
    assert.equal(await page.innerText('.flow-tag'), 'AM · 1,230');
    await page.click('#flow-apply'); // Reapply the normalized CSV shown by the app.
    assert.deepEqual(await volumes(), [1200, 30, 0]);
    await page.click('#survey-close');
    await page.click('#file-menu-btn');
    const [exported] = await Promise.all([page.waitForEvent('download'), page.click('#save-btn')]);
    const file = JSON.parse(await readFile(await exported.path(), 'utf8'));
    assert.deepEqual(file.survey.flows.map(row => row.volume), [1200, 30, 0]);
    await page.click('#survey-tools-btn');
    await page.click('#tab-flow');
    await page.click('#flow-clear');
    assert.deepEqual(await volumes(), []);
    await upload(page, file);
    await page.waitForSelector('.flow-tag');
    assert.equal(await page.innerText('.flow-tag'), 'AM · 1,230');
    assert.deepEqual(await volumes(), [1200, 30, 0]);
    console.log('PASS Excel TSV preserves grouped counts, totals and zero through CSV and project round trips');

    const csv = 'from,to,period,volume\nTMC-01,MB-01,AM,';
    await apply(csv + '"1,234,567"');
    assert.equal(await page.innerText('.flow-tag'), 'AM · 1,234,567');
    await apply('volume;period;from;to\n1,200;AM;MB-01;TMC-01');
    assert.equal(await page.innerText('.flow-tag'), 'AM · 1,200');
    const previous = (await project(page)).survey.flows;
    await apply('from,to,period,volume,volume\nTMC-01,MB-01,AM,1,200');
    assert.match(await page.innerText('#flow-error'), /หัวตาราง/);
    assert.deepEqual((await project(page)).survey.flows, previous);
    for (const invalid of ['1,200', '"12,34"', '"1,200', '', '-1', '1.2', '9007199254740992']) {
        await apply(csv + '100\nMB-01,TMC-01,PM,' + invalid);
        assert.match(await page.innerText('#flow-error'), invalid === '"1,200' ? /คำพูด/ : /แถว 3/);
        assert.deepEqual((await project(page)).survey.flows, previous);
        assert.equal(await page.innerText('.flow-tag'), 'AM · 1,200');
    }
    await page.click('#survey-close');
    console.log('PASS quoted CSV and semicolon tables work, malformed replacements leave the entire old table intact');

    // Legacy ring IDs are opaque file data, including duplicates and quotes.
    const id = 'ring" data-source="imported-ring';
    const radii = [100, 250].map(distance => ({ id, distance, color: '#123abc' }));
    await upload(page, { markers: [{ labelText: 'Station', latlng: pins[0].latlng, radii }],
        drawnShapes: { type: 'FeatureCollection', features: [] } });
    await page.click('.leaflet-marker-icon[aria-label="Station"]');
    await page.click('.pin-popup [data-pin=radius]');
    assert.doesNotMatch(await page.innerHTML('#radius-list'), /imported-ring/);
    await page.locator('#radius-list [data-action=edit]').last().click();
    await page.fill('#radius-input', '300');
    await page.click('#add-radius-btn');
    assert.deepEqual((await project(page)).markers[0].radii.map(r => r.distance), [100, 300]);
    await page.locator('#radius-list [data-action=delete]').first().click();
    await page.click('#close-radius-modal-btn');
    assert.deepEqual((await project(page)).markers[0].radii.map(r => r.distance), [300]);
    console.log('PASS imported IDs stay out of radius markup and duplicate IDs edit and delete independently');

    await page.evaluate(() => autosaveNow());
    const other = await start();
    assert.deepEqual((await project(other)).markers, (await project(page)).markers);
    await other.setViewportSize({ width: 390, height: 844 });
    await other.waitForSelector('#save-warning');
    assert.match(await other.innerText('#save-error'), /แท็บอื่น/);
    const warning = await other.locator('#save-warning').boundingBox();
    assert.ok(warning.x >= 0 && warning.x + warning.width <= 390 && warning.y + warning.height <= 844);
    await upload(page, { markers: pins, shapes: [] });
    await page.waitForFunction(() => serializeProject().markers.length === 2);
    const latest = await saved(page);
    assert.deepEqual(JSON.parse(latest).markers.map(m => m.code), ['TMC-01', 'MB-01']);
    await upload(other, { markers: [pins[1]], shapes: [] });
    await other.waitForFunction(() => serializeProject().markers[0]?.code === 'MB-01');
    await other.evaluate(() => autosaveNow());
    assert.equal(await saved(page), latest, 'stale tab must not overwrite newer work');
    const [backup] = await Promise.all([other.waitForEvent('download'), other.click('#backup-btn')]);
    const draft = JSON.parse(await readFile(await backup.path(), 'utf8'));
    assert.deepEqual(draft.markers.map(m => m.code), ['MB-01']);
    await other.reload();
    assert.equal(await saved(page), latest, 'beforeunload must also respect the conflict');
    assert.deepEqual((await project(other)).markers, (await project(page)).markers);
    console.log('PASS two tabs keep the newer autosave, download the other draft and reload safely');

    await page.close();
    await other.reload();
    await upload(other, draft);
    await other.waitForFunction(() => serializeProject().markers.length === 1);
    assert.deepEqual(JSON.parse(await saved(other)).markers, draft.markers);
    assert.equal(await other.isVisible('#save-warning'), false);
    console.log('PASS closing the writer and reloading lets the remaining tab save the downloaded draft');

    // Simulate a write from an older client before the storage event arrives.
    // A same-document storage change emits no event in this tab.
    await other.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }));
    await other.reload();
    await other.evaluate(raw => localStorage.setItem('map-tools-classic:autosave', raw), latest);
    await upload(other, { app: 'map-tools-classic', version: 2, markers: [], shapes: [] });
    await other.waitForFunction(() => serializeProject().markers.length === 0);
    assert.equal(await saved(other), latest, 'clearing stale work must not delete another backup');
    assert.match(await other.innerText('#save-error'), /แท็บอื่น/);
    console.log('PASS without Web Locks a stale clear cannot delete a newer save before notification');

    await other.reload();
    const external = await start();
    await external.evaluate(() => localStorage.removeItem('map-tools-classic:autosave'));
    await other.waitForSelector('#save-warning');
    assert.match(await other.innerText('#save-error'), /แท็บอื่น/);
    await upload(other, draft);
    await other.waitForFunction(() => serializeProject().markers.length === 1);
    assert.equal(await saved(other), null);
    console.log('PASS storage notification pauses stale edits after an external clear');
    assert.deepEqual(errors, []);
} finally {
    await browser.close();
}
