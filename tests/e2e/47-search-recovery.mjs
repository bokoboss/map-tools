import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { clickTool } from './toolbar.mjs';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 850 } });
page.setDefaultTimeout(15000);
const errors = [];
page.on('pageerror', e => errors.push(e.message));
const pins = () => page.evaluate(() => serializeProject().markers);
const names = async () => (await pins()).map(m => m.labelText);
const search = async text => {
    await page.fill('#search-input', text);
    await page.click('#perform-search-btn');
    await page.waitForFunction(q => markers.at(-1)?.labelText === q, text);
};
const open = async project => {
    await page.setInputFiles('#file-input', {
        name: 'places.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project))
    });
    await page.waitForFunction(name => markers.at(-1)?.labelText === name, project.markers.at(-1).labelText);
};
await page.route('https://nominatim.openstreetmap.org/search?*', route => {
    const q = new URL(route.request().url()).searchParams.get('q');
    return route.fulfill({ json: [{ lat: '13.74', lon: '100.51', display_name: q }] });
});

try {
    await page.goto(process.env.BASE_URL);
    await search('ตลาด');
    await page.reload();
    assert.deepEqual(await names(), ['ตลาด']);
    await search('สถานี');
    await page.reload();
    assert.deepEqual(await names(), ['สถานี']);
    await search('โรงเรียน');
    assert.deepEqual(await names(), ['โรงเรียน']);
    await page.click('#undo-btn');
    assert.deepEqual(await names(), ['สถานี']);
    await page.click('#redo-btn');
    await search('ท่าเรือ');
    assert.deepEqual(await names(), ['ท่าเรือ']);
    console.log('PASS repeated searches across reload, undo and redo replace the single untouched result');

    const [download] = await Promise.all([page.waitForEvent('download'), clickTool(page, '#save-btn')]);
    const project = JSON.parse(await readFile(await download.path(), 'utf8'));
    await search('วัด');
    await open(project);
    await search('หัวมุม');
    assert.deepEqual(await names(), ['หัวมุม']);
    await page.click('.pin-popup [data-pin=edit]');
    await page.fill('#pin-label-input', 'จุดเก็บไว้');
    await page.click('#save-pin-btn');
    await page.reload();
    await search('วงเวียน');
    await page.click('.pin-popup [data-pin=radius]');
    await page.fill('#radius-input', '75');
    await page.click('#add-radius-btn');
    await page.click('#close-radius-modal-btn');
    await page.reload();
    await search('สะพาน');
    assert.deepEqual(await names(), ['จุดเก็บไว้', 'วงเวียน', 'สะพาน']);
    assert.equal((await pins())[1].radii[0].distance, 75);
    console.log('PASS portable JSON preserves replacement and saved or annotated results survive later searches');

    await page.reload();
    const box = await page.locator('.leaflet-marker-icon[aria-label="สะพาน"]').boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    const before = (await pins())[2].latlng;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 84, y + 52, { steps: 8 });
    await page.mouse.up();
    const moved = (await pins())[2].latlng;
    assert.notDeepEqual(moved, before);
    await page.reload();
    await search('แยก');
    assert.deepEqual(await names(), ['จุดเก็บไว้', 'วงเวียน', 'สะพาน', 'แยก']);
    assert.deepEqual((await pins())[2].latlng, moved);
    console.log('PASS dragging a recovered search result makes it permanent through another reload');

    // A legacy pin may have exactly the same colour and label as a result.
    const legacy = { labelText: 'ตลาด', markerColor: '#475569', latlng: [13.74, 100.51] };
    await open({ markers: [legacy], shapes: [] });
    await search('สถานี');
    await page.reload();
    await search('โรงเรียน');
    assert.deepEqual(await names(), ['ตลาด', 'โรงเรียน']);
    console.log('PASS legacy general pins are never classified as search results by colour or name');

    const flagged = { ...legacy, searchResult: true };
    await open({ markers: [{ ...flagged, labelText: 'จุดหนึ่ง' }, flagged], shapes: [] });
    await search('สถานี');
    assert.deepEqual(await names(), ['จุดหนึ่ง', 'ตลาด', 'สถานี']);
    await open({ markers: [{ ...flagged, pointType: 'mb', code: 'MB-31' }], shapes: [] });
    await search('โรงเรียน');
    assert.equal((await pins())[0].code, 'MB-31');
    assert.deepEqual(errors, []);
    console.log('PASS duplicate result flags and a flagged survey pin cannot silently delete project data');
} finally {
    await browser.close();
}
