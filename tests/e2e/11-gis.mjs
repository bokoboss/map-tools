import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const browser = await chromium.launch();
const page = await browser.newPage();
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.setDefaultTimeout(12000);
const file = (name, data) => ({ name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) });
const point = (code, lng) => ({
    type: 'Feature', properties: { code, name: '<img onerror=alert(1)>', radii: [{ distance: 100 }] },
    geometry: { type: 'Point', coordinates: [lng, 13.75] }
});
async function openGIS() {
    await page.click('#survey-tools-btn');
    await page.click('#survey-more');
    await page.click('#tab-gis');
}
const snapshot = () => page.evaluate(() => serializeProject());
try {
    await page.goto(process.env.BASE_URL);
    await openGIS();
    const batch = {
        type: 'FeatureCollection',
        features: [
            point('TMC-01', 100.5), point('UT-01', 100.51),
            { type: 'Feature', properties: { road: 'test' }, geometry: {
                type: 'MultiLineString', coordinates: [
                    [[100.5, 13.74], [100.5, 13.76]], [[100.51, 13.74], [100.51, 13.76]]
                ]
            } },
            { type: 'Feature', properties: {}, geometry: {
                type: 'Polygon', coordinates: [
                    [[100.49, 13.74], [100.52, 13.74], [100.51, 13.77], [100.49, 13.74]],
                    [[100.5, 13.745], [100.505, 13.75], [100.51, 13.745], [100.5, 13.745]]
                ]
            } }
        ]
    };
    await page.setInputFiles('#gis-input', file('bad.geojson', { ...batch, features: [...batch.features, point('PC-01', 500)] }));
    await page.waitForFunction(() => document.querySelector('#gis-status').textContent.includes('นำเข้าไม่ได้'));
    assert.equal((await snapshot()).markers.length, 0);
    console.log('PASS invalid GIS coordinates reject the whole batch');

    await page.setInputFiles('#gis-input', file('survey.geojson', batch));
    await page.waitForFunction(() => markers.length === 2);
    const project = await snapshot();
    assert.equal(project.markers[0].latlng.lng, 100.5);
    assert.equal(project.markers[0].pointType, 'tmc_signal');
    assert.equal(project.shapes.length, 3);
    assert.equal(await page.locator('.pin-label img').count(), 0);
    console.log('PASS GIS imports survey points, splits multi-lines, and reads polygons');
    const kml = page.waitForEvent('download');
    await page.click('#file-menu-btn');
    await page.click('#export-kml-btn');
    assert.match(await readFile(await (await kml).path(), 'utf8'), /<innerBoundaryIs>/);
    console.log('PASS GIS polygon holes survive KML export');

    await openGIS();
    const download = page.waitForEvent('download');
    await page.click('#gis-export-btn');
    const exported = JSON.parse(await readFile(await (await download).path(), 'utf8'));
    assert.equal(exported.type, 'FeatureCollection');
    assert.equal(exported.features.length, 5);
    assert.equal(exported.features[0].properties.radii[0].distance, 100);
    assert.equal(exported.features[2].properties.road, 'test');
    console.log('PASS GeoJSON export retains feature attributes and radius metadata');

    await page.setInputFiles('#gis-baseline', file('old.json', { markers: [
        { code: 'tmc-01', latlng: { lat: 13.78, lng: 100.5 } },
        { code: 'MB-02', latlng: { lat: 13.73, lng: 100.5 } }
    ] }));
    await page.waitForFunction(() => document.querySelectorAll('#gis-changes button').length === 3);
    assert.match(await page.innerText('#gis-summary'), /เพิ่ม 1 ลบ 1 ย้าย 1/);
    assert.deepEqual((await snapshot()).markers, project.markers);
    await page.locator('#gis-changes button', { hasText: 'MB-02' }).click();
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => !markers.length && !drawnItems.getLayers().length);
    console.log('PASS compare added, removed and relocated points without changing project history');

    await openGIS();
    await page.setInputFiles('#gis-input', file('round-trip.geojson', exported));
    await page.waitForFunction(() => markers.length === 2);
    assert.deepEqual((await snapshot()).markers, project.markers);
    assert.deepEqual(errors, []);
    console.log('PASS GeoJSON round trip restores survey markers');
} finally {
    await browser.close();
}
