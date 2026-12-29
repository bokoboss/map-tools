import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 840 } });
page.setDefaultTimeout(9000);
const errors = [], requests = [];
let response = 'ok';
page.on('pageerror', error => errors.push(error.message));
await page.route('https://valhalla1.openstreetmap.de/**', async route => {
    const url = new URL(route.request().url());
    const data = JSON.parse(url.searchParams.get('json'));
    requests.push({ path: url.pathname, data, time: Date.now() });
    if (response === 'busy') return route.fulfill({ status: 429 });
    if (response === 'slow') await new Promise(resolve => setTimeout(resolve, 500));
    const [a, b] = data.locations.map(({ lat, lon }) => [lon, lat]);
    // Dense vertices near the start, a long northbound segment, then two turns.
    const coordinates = response === 'invalid' ? [a, a] : a[0] < b[0]
        ? [a, [100.491,13.75], [100.492,13.75], [100.505,13.75], [100.505,13.76], [b[0],13.76], b]
        : [a, [a[0],13.745], [b[0],13.745], b];
    await route.fulfill({ json: { routes: [{ distance: 4200, duration: 610,
        geometry: { type: 'LineString', coordinates } }] } });
});
const click = id => page.click('#' + id);
const openFlow = async () => { await click('survey-tools-btn'); await click('tab-flow'); };
const idle = () => page.waitForFunction(() => flowJob === null);
const labels = async () => (await page.locator('.flow-tag').allTextContents()).sort();
const resetTimer = () => page.evaluate(() => { nextRouteTime = 0; });
try {
    await page.goto(process.env.BASE_URL);
    await page.evaluate(() => {
        for (const [code, lng] of [['A',100.49], ['B',100.51], ['C',100.52]]) {
            createMarkerFromData({ latlng: [13.75, lng], code, markerColor: '#2563eb', labelText: '', pointType: 'tmc_signal' });
        }
        updateLegend();
        map.setView([13.752,100.494], 15, { animate: false });
        recordHistory();
    });
    await openFlow();
    assert.equal(await page.inputValue('#flow-mode'), 'roads');
    const csv = 'from,to,period,volume\nA,B,AM,500\nA,B,AM,250\nB,A,AM,300\nA,B,PM,1500\nA,C,PM,0';
    await page.fill('#flow-source', csv);
    await click('flow-apply');
    await idle();
    assert.equal(requests.length, 2);
    assert.equal(requests[0].path, '/route');
    assert.deepEqual(requests[0].data, { costing: 'auto', format: 'osrm', directions_type: 'none', shape_format: 'geojson',
        locations: [{ lat: 13.75, lon: 100.49 }, { lat: 13.75, lon: 100.51 }] });
    assert.deepEqual(requests[1].data.locations, [...requests[0].data.locations].reverse());
    assert.ok(requests[1].time - requests[0].time >= 900);
    assert.deepEqual(await labels(), ['AM · 300', 'AM · 750']);
    assert.equal(await page.locator('.flow-road').count(), 2);
    assert.ok(await page.evaluate(() => {
        const [line, arrow, label, reverse] = trafficOverlay.getLayers();
        const head = arrow.getLatLng();
        return line.getLatLngs().length === 7 && reverse.getLatLngs().length === 4
            && line.options.weight === 7 && reverse.options.weight === 4
            && Math.abs(head.lng - 100.505) < 1e-6 && head.lat > 13.755 && head.lat < 13.76
            && arrow.getElement().firstElementChild.style.transform === 'rotate(0deg)'
            && Math.abs(label.getLatLng().lat - 13.75) < 1e-6 && label.getLatLng().lng > 100.5
            && drawnItems.getLayers().length === 0;
    }));
    await page.screenshot({ path: process.env.OUT_DIR + '/flow-road.png' });
    console.log('PASS car routes, directed pairs, rate limit, aggregate width, bend, local heading and distance-based label');

    await page.keyboard.press('Control+z');
    assert.equal(await page.locator('.flow-tag').count(), 0);
    await page.keyboard.press('Control+y');
    assert.deepEqual(await labels(), ['AM · 300', 'AM · 750']);
    await page.selectOption('#flow-period', 'PM');
    assert.deepEqual(await labels(), ['PM · 1,500']);
    assert.equal(await page.evaluate(() => trafficOverlay.getLayers()[0].options.weight), 12);
    await page.evaluate(() => { map.setZoom(14, { animate: false }); autosaveNow(); });
    await page.reload();
    await openFlow();
    await page.selectOption('#flow-period', 'AM');
    assert.deepEqual(await labels(), ['AM · 300', 'AM · 750']);
    await page.selectOption('#flow-mode', 'lines');
    assert.equal(await page.locator('.flow-road').count(), 0);
    await page.selectOption('#flow-mode', 'roads');
    assert.equal(await page.locator('.flow-road').count(), 2);
    assert.equal(requests.length, 2);
    console.log('PASS flow undo/redo, periods, zero volume, zoom, modes and autosave retain routes without extra requests');

    response = 'busy';
    await page.fill('#flow-source', csv + '\nA,C,AM,900');
    await click('flow-apply');
    await idle();
    assert.equal(requests.length, 3);
    assert.match(await page.innerText('#flow-route-status'), /เต็ม.*A → C/);
    assert.deepEqual(await labels(), ['AM · 300', 'AM · 750']);
    await click('export-image-btn');
    await click('export-run-btn');
    await page.waitForSelector('#export-warning[open]');
    assert.match(await page.innerText('#export-warning-title'), /ลูกศร/);
    await page.click('#export-warning button[value=cancel]');
    if (await page.isVisible('#export-panel')) await page.keyboard.press('Escape');
    await openFlow();
    response = 'invalid';
    await resetTimer();
    await click('flow-route');
    await idle();
    assert.match(await page.innerText('#flow-route-status'), /หาเส้นทางไม่ได้/);
    assert.equal(await page.locator('.flow-road').count(), 2);
    response = 'ok';
    await resetTimer();
    await click('flow-route');
    await idle();
    assert.equal(requests.length, 5);
    assert.equal(await page.locator('.flow-road').count(), 3);
    assert.ok(await page.isHidden('#flow-route'));
    console.log('PASS provider limits, incomplete export warning, invalid geometry and retry only missing pairs');

    await page.evaluate(() => { markers[2].setLatLng([13.75,100.53]).fire('dragend'); });
    assert.equal(await page.locator('.flow-road').count(), 2);
    assert.equal(await page.evaluate(() => serializeProject().survey.roads.length), 2);
    assert.equal(requests.length, 5);
    response = 'slow';
    await resetTimer();
    await Promise.all([page.waitForRequest('https://valhalla1.openstreetmap.de/**'), click('flow-route')]);
    await click('flow-route');
    await page.waitForTimeout(550);
    assert.equal(await page.locator('.flow-road').count(), 2);
    assert.equal(requests.at(-1).data.locations[1].lon, 100.53);
    await resetTimer();
    await Promise.all([page.waitForRequest('https://valhalla1.openstreetmap.de/**'), click('flow-route')]);
    await click('flow-clear');
    await page.waitForTimeout(550);
    assert.deepEqual(await labels(), []);
    assert.equal(await page.evaluate(() => serializeProject().survey.roads.length), 0);
    console.log('PASS move invalidates only relevant routes, cancel and clear ignore stale responses');

    const requestCount = requests.length;
    await page.evaluate(() => {
        const data = serializeProject();
        const flows = [{from:'A',to:'B',period:'AM',volume:500}, {from:'B',to:'A',period:'AM',volume:500}];
        loadProject({ ...data, survey: { flows, period: 'AM', mode: 'lines' } });
    });
    assert.equal(await page.inputValue('#flow-mode'), 'lines');
    assert.equal(await page.locator('.flow-tag').count(), 2);
    await page.evaluate(() => {
        const data = serializeProject();
        data.survey.mode = 'roads';
        const a = [100.49,13.75], b = [100.51,13.75];
        data.survey.roads = [[a + ',' + b, [a,b]], [b + ',' + a, [b,a]], null, ['bad', [[999,13]]]];
        loadProject(data);
    });
    const gap = () => page.evaluate(() => {
        const [a,,,b] = trafficOverlay.getLayers();
        return map.project(a.getLatLngs()[0]).distanceTo(map.project(b.getLatLngs().at(-1)));
    });
    assert.ok(Math.abs(await gap() - 13) < 0.1);
    await page.evaluate(() => { map.setZoom(16, { animate: false }); });
    assert.ok(Math.abs(await gap() - 13) < 0.1);
    await page.setViewportSize({ width: 375, height: 812 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && surveyTools.scrollWidth <= surveyTools.clientWidth));
    await page.evaluate(() => {
        map.invalidateSize();
        map.setZoom(12, { animate: false });
    });
    assert.ok(await page.evaluate(() => {
        const [, head, tag] = trafficOverlay.getLayers();
        const a = head.getElement().getBoundingClientRect(), b = tag.getElement().firstChild.getBoundingClientRect();
        return b.bottom < a.top;
    }));
    await click('flow-fit');
    assert.ok(await page.evaluate(() => {
        const box = surveyTools.getBoundingClientRect();
        return map.getZoom() > 12 && [...document.querySelectorAll('.flow-tag,.flow-arrow')].every(el => {
            const r = el.getBoundingClientRect();
            return r.top >= 0 && r.bottom < box.top && r.left >= 0 && r.right <= innerWidth;
        });
    }));
    await page.screenshot({ path: process.env.OUT_DIR + '/flow-fit-mobile.png' });
    assert.equal(requests.length, requestCount);
    console.log('PASS legacy projects, cached opposing lanes stay separated across zoom, mobile layout and no fetch on open');

    await page.evaluate(() => {
        for (let i = 0; i < 11; i++) {
            createMarkerFromData({latlng:[13.75,100.53 + i/1000], pointType:'tmc_signal', code:'P' + i, labelText:''});
        }
        updateLegend();
    });
    response = 'ok';
    await page.fill('#flow-source', ['from,to,period,volume', ...Array.from({length:11}, (_, i) => 'A,P' + i + ',AM,100')].join('\n'));
    await click('flow-apply');
    await page.waitForFunction(() => flowJob === null, null, { timeout: 18000 });
    assert.equal(requests.length, requestCount + 10);
    assert.match(await page.innerText('#flow-route-status'), /A → P10/);
    await click('flow-route');
    await idle();
    assert.equal(requests.length, requestCount + 11);
    assert.equal(await page.locator('.flow-road').count(), 11);
    assert.ok(await page.isHidden('#flow-route'));
    assert.deepEqual(errors, []);
    console.log('PASS ten-request batch and explicit continuation for remaining routes');
} finally {
    await browser.close();
}
