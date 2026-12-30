import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 820 }, hasTouch: true });
const errors = [];
page.setDefaultTimeout(12000);
page.on('pageerror', error => errors.push(error.message));
const press = id => page.tap('#' + id);
const state = () => page.evaluate(() => serializeProject());
const shot = name => page.screenshot({ path: process.env.OUT_DIR + '/survey-' + name + '.png' });

async function open(id) {
    if (!await page.isVisible('#survey-tools')) await press('survey-tools-btn');
    if (['gis', 'plan'].includes(id)) await press('survey-more');
    await press('tab-' + id);
    assert.ok(await page.isVisible('#survey-' + id));
    assert.ok(await page.evaluate(() => surveyTools.scrollWidth <= surveyTools.clientWidth + 1), id);
}

async function upload(id, name, buffer, mimeType = 'application/json') {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), press(id)]);
    await chooser.setFiles({ name, mimeType, buffer });
}

async function fitPlan(angle) {
    await page.fill('#plan-angle', String(angle));
    assert.ok(await page.evaluate(() => currentSnapshotMatches(projectSnapshot())));
    await press('plan-fit');
    await page.waitForFunction(() => getComputedStyle(getEl('app-toast')).opacity === '0');
    const image = await page.locator('.site-plan').boundingBox();
    const header = await page.locator('#map-header').boundingBox();
    const dock = await page.locator('#map-dock').boundingBox();
    const legend = await page.locator('#map .survey-legend').boundingBox();
    const { width } = page.viewportSize();
    assert.ok(image.x >= 0 && image.x + image.width <= width, JSON.stringify(image));
    assert.ok(image.y > header.y + header.height && image.y + image.height < dock.y, JSON.stringify(image));
    assert.ok(image.x > legend.x + legend.width || image.x + image.width < legend.x ||
        image.y > legend.y + legend.height || image.y + image.height < legend.y, JSON.stringify({ width, image, legend }));
    await shot('plan-' + width + '-' + angle);
    return image;
}

// Exercise the warning with missing tiles, then serve a local placeholder for the rest of the session.
let missingTiles = true;
await page.route('https://tile.openstreetmap.org/**', r => missingTiles ? r.fulfill({ status: 503 }) : r.fulfill({
    contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#ecf3fa"/></svg>'
}));
const stops = [[100.49, 13.75], [100.51, 13.75]];
const ring = [[100.48, 13.74], [100.52, 13.74], [100.52, 13.78], [100.48, 13.78], [100.48, 13.74]];
await page.route('https://valhalla1.openstreetmap.de/**', route => {
    const { pathname } = new URL(route.request().url());
    const json = pathname === '/route'
        ? { routes: [{ distance: 2234, duration: 603, geometry: { type: 'LineString', coordinates: stops } }] }
        : { features: [{ properties: { contour: 5 }, geometry: { type: 'Polygon', coordinates: [ring] } }] };
    return route.fulfill({ json });
});

try {
    await page.goto(process.env.BASE_URL);
    await press('basemap-dismiss');
    assert.ok(await page.isHidden('#basemap-warning'));
    missingTiles = false;
    await open('gis');
    const features = stops.map((coordinates, i) => ({
        type: 'Feature', geometry: { type: 'Point', coordinates },
        properties: { code: ['MB-01', 'TMC-01'][i], labelOffset: [10, 25] }
    }));
    await upload('gis-import-btn', 'stops.geojson', Buffer.from(JSON.stringify({ type: 'FeatureCollection', features })));
    await page.waitForSelector('#survey-tools', { state: 'hidden' });
    const initial = (await state()).markers;
    assert.equal(initial.length, 2);
    await open('gis');
    await upload('gis-compare-btn', 'old.json', Buffer.from(JSON.stringify({ markers: initial.slice(0, 1) })));
    await page.waitForSelector('#gis-changes button');
    assert.match(await page.innerText('#gis-changes'), /TMC-01 · เพิ่ม/);
    assert.deepEqual((await state()).markers, initial);
    await open('analysis');
    await press('coord-center');
    await page.waitForSelector('#coord-show');
    assert.match(await page.innerText('#coord-output'), /UTM 47N/);
    await press('coord-show');
    assert.equal(await page.evaluate(() => map.getZoom()), 18);
    console.log('PASS warning dismissal, GIS dialogs, comparison, center coordinates and zoom');

    await open('routing');
    await press('route-area');
    await page.selectOption('#route-pin', { index: 1 });
    await page.fill('#route-times', '5');
    await press('route-run');
    await press('route-save');
    assert.equal((await state()).shapes[0].feature.geometry.type, 'Polygon');
    await page.setViewportSize({ width: 320, height: 640 });
    await open('routing');
    await press('route-line');
    await page.selectOption('#route-pin', { index: 2 });
    await page.tap('#route-stops button[aria-label="ลบจุดที่ 2"]');
    assert.equal(await page.locator('#route-stops li').count(), 1);
    await page.selectOption('#route-pin', { index: 2 });
    await page.evaluate(() => { nextRouteTime = 0; });
    await press('route-run');
    await page.waitForSelector('#route-save');
    await shot('route');
    await press('route-save');
    assert.equal((await state()).shapes[1].feature.geometry.type, 'LineString');
    await open('display');
    assert.deepEqual(initial[0].labelOffset, [10, 25]);
    await press('reset-labels');
    assert.equal((await state()).markers[0].labelOffset, undefined);
    await press('visible-lines');
    await press('visible-areas');
    const hidden = await state();
    assert.deepEqual(hidden.survey.hidden, ['lines', 'areas']);
    assert.equal(hidden.shapes.length, 2);
    await press('show-all-layers');
    assert.deepEqual((await state()).survey.hidden, []);
    await press('toggle-layers-btn');
    await press('map-fade');
    await page.tap('[data-basemap="แผนที่ปกติ"]');
    assert.equal((await state()).survey.layout.baseFade, 45);
    await open('flow');
    const csv = 'from,to,period,volume\nMB-01,TMC-01,AM,45';
    await upload('flow-file', 'survey.csv', Buffer.from(csv), 'text/csv');
    await page.waitForFunction(() => getEl('flow-source').value.includes('MB-01'));
    await page.selectOption('#flow-mode', 'lines');
    await press('flow-apply');
    assert.equal(await page.innerText('.flow-tag'), 'AM · 45');
    await press('flow-clear');
    assert.deepEqual((await state()).survey.flows, []);
    console.log('PASS mobile routing and travel area, layers, label reset and traffic file');

    await page.setViewportSize({ width: 568, height: 320 });
    await open('plan');
    const png = await page.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = 400;
        canvas.height = 80;
        canvas.getContext('2d').fillRect(0, 0, 400, 80);
        return canvas.toDataURL().split(',')[1];
    });
    await upload('plan-file', 'plan.png', Buffer.from(png, 'base64'), 'image/png');
    await page.waitForSelector('#plan-settings');
    await page.fill('#plan-nw', '13.75, 100.4');
    await page.fill('#plan-se', '13.74, 100.53');
    await page.locator('#plan-opacity').press('ArrowRight');
    assert.equal(await page.inputValue('#plan-nw'), '13.75, 100.4');
    assert.equal(await page.inputValue('#plan-se'), '13.74, 100.53');
    await press('plan-apply');
    const image = await fitPlan(90);
    assert.ok(image.height > image.width);
    const plan = (await state()).survey.plan;
    assert.equal(plan.angle, 90);
    assert.equal(plan.opacity, 66);
    await open('plan');
    await press('plan-remove');
    await page.click('#action-confirm [value=cancel]');
    assert.deepEqual((await state()).survey.plan, plan);
    await press('plan-remove');
    await page.click('#action-confirm [value=accept]');
    assert.ok(!(await state()).survey.plan);
    await page.keyboard.press('Control+z');
    assert.deepEqual((await state()).survey.plan, plan);
    console.log('PASS plan draft coordinates, 90-degree fit, removal confirmation and undo');

    for (const [width, height] of [[568, 320], [844, 390]]) {
        await page.setViewportSize({ width, height });
        await open('display');
        await press('visible-plan');
        assert.equal(await page.locator('.site-plan').count(), 0);
        await press('toggle-layers-btn');
        await page.tap('[data-basemap="แผนที่ปกติ"]');
        for (const tab of ['analysis', 'routing', 'flow', 'gis', 'plan']) await open(tab);
        await fitPlan(-35);
        assert.deepEqual((await state()).survey.plan, { ...plan, angle: -35 });
    }
    console.log('PASS landscape controls, hidden plan refit and angled plan clear of legend');
    assert.deepEqual(errors, []);
} catch (error) {
    await shot('failure');
    throw error;
} finally {
    await browser.close();
}
