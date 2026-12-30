import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
page.setDefaultTimeout(15000);
const errors = [];
page.on('pageerror', error => errors.push(error.message));
const state = () => page.evaluate(() => serializeProject());
const click = id => page.click('#' + id);
const pin = page.locator('.leaflet-marker-icon[aria-label*="TMC-01"]');
const at = { lat: 13.745, lng: 100.53 };
const marker = { pointType: 'tmc_signal', code: 'TMC-01', labelText: 'แยกตลาด', latlng: at };
async function upload(data) {
    await page.setInputFiles('#file-input', {
        name: 'pins.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data))
    });
    await pin.waitFor();
}
async function openPinDiagram() {
    await pin.click();
    await page.click('.pin-popup [data-pin=tmc]');
    await page.waitForSelector('#tmc-editor[open]');
}
async function dragPin() {
    const box = await pin.boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 63, y + 46, { steps: 8 });
    await page.mouse.up();
}
try {
    await page.goto(process.env.BASE_URL);
    await upload({ markers: [marker], shapes: [] });
    await openPinDiagram();
    await page.fill('#tmc-1-am', '145');
    await page.fill('#tmc-2-am', '0');
    await click('tmc-save');
    await click('survey-tools-btn');
    await click('survey-more');
    await click('tab-cases');
    await page.fill('#case-name', 'ทางเลือก');
    await click('case-copy');
    await click('survey-close');
    const initial = await state();
    const before = await page.locator('.tmc-bubble').boundingBox();
    await dragPin();
    const moved = await state();
    const point = moved.markers[0].latlng;
    assert.notDeepEqual(point, initial.markers[0].latlng);
    assert.deepEqual(moved.survey.tmc[0].point, point);
    assert.deepEqual(moved.survey.scenarios.find(s => s.state).state.tmc[0].point, point);
    assert.deepEqual(moved.survey.tmc[0].counts, initial.survey.tmc[0].counts);
    assert.deepEqual(moved.survey.tmc[0].offset, initial.survey.tmc[0].offset);
    const after = await page.locator('.tmc-bubble').boundingBox();
    assert.ok(Math.abs(after.x - before.x + 63) < 2 && Math.abs(after.y - before.y - 46) < 2);
    await click('undo-btn');
    assert.deepEqual((await state()).survey, initial.survey);
    assert.deepEqual((await state()).markers, initial.markers);
    await click('redo-btn');
    assert.deepEqual((await state()).survey, moved.survey);
    console.log('PASS actual pin drag moves the diagram in both scenarios, preserves counts and layout and undoes in one step');

    await click('file-menu-btn');
    const [download] = await Promise.all([page.waitForEvent('download'), click('save-btn')]);
    const file = JSON.parse(await readFile(await download.path(), 'utf8'));
    await page.reload();
    await pin.waitFor();
    assert.deepEqual((await state()).survey.tmc[0].point, (await state()).markers[0].latlng);
    await openPinDiagram();
    assert.equal(await page.inputValue('#tmc-1-am'), '145');
    assert.equal(await page.inputValue('#tmc-2-am'), '0');
    await click('tmc-save');
    assert.equal((await state()).survey.tmc.length, 1);
    console.log('PASS after reload the pin opens its existing counts including zero without duplicating the diagram');

    // Independent diagrams at the same coordinates must never steal the pin.
    const independent = { id: 9, name: 'แยกอิสระ', point, offset: [-240, -180], counts: [{ am: 21 }] };
    file.survey.tmc.unshift(independent);
    await upload(file);
    await page.waitForFunction(() => serializeProject().survey.tmc.length === 2);
    await openPinDiagram();
    assert.equal(await page.inputValue('#tmc-1-am'), '145');
    await click('tmc-cancel');
    await dragPin();
    const next = await state();
    assert.deepEqual(next.survey.tmc.find(d => d.id === 9).point, point);
    assert.deepEqual(next.survey.tmc.find(d => d.id === 1).point, next.markers[0].latlng);
    console.log('PASS JSON preserves the link even when an unrelated diagram shares the coordinates');

    await upload({ markers: [marker], survey: { tmc: [{ ...independent, point: at }] } });
    await page.waitForFunction(() => serializeProject().survey.tmc.length === 1);
    await dragPin();
    const legacy = await state();
    assert.notDeepEqual(legacy.markers[0].latlng, at);
    assert.deepEqual(legacy.survey.tmc[0].point, legacy.markers[0].latlng);
    console.log('PASS an unambiguous legacy TMC pin and diagram move together');

    await upload({ markers: [{ ...marker, code: 'TMC-02' }, marker],
        survey: { tmc: [{ ...independent, point: at }] } });
    await page.waitForFunction(() => markers.length === 2);
    await dragPin();
    const ambiguous = await state();
    assert.ok(ambiguous.markers.some(m => m.latlng.lat !== at.lat));
    assert.deepEqual(ambiguous.survey.tmc[0].point, at);
    assert.equal(ambiguous.survey.tmc[0].pinId, undefined);
    assert.deepEqual(errors, []);
    console.log('PASS overlapping legacy pins leave an ambiguous diagram in its original position');
} finally {
    await browser.close();
}
