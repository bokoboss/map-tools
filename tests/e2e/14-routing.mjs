import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: {width: 1200, height: 800} });
page.setDefaultTimeout(8000);
const errors = [];
page.on('pageerror', error => errors.push(error.message));
const requests = [];
let rejectRequest = false;
let delay = false;
const square = [[100.48,13.74],[100.52,13.74],[100.52,13.78],[100.48,13.78],[100.48,13.74]];
await page.route('https://valhalla1.openstreetmap.de/**', async route => {
    const url = new URL(route.request().url());
    const data = JSON.parse(url.searchParams.get('json'));
    requests.push(data);
    if (rejectRequest) return route.fulfill({status:429});
    if (delay) await new Promise(resolve => setTimeout(resolve, 500));
    if (url.pathname === '/route') {
        return route.fulfill({json:{routes:[{distance:2234, duration:603, geometry:{
            type:'LineString', coordinates:[[100.49,13.75],[100.5,13.76],[100.51,13.75]]
        }}]}});
    }
    await route.fulfill({json:{features:data.contours.map(({time}) => ({
        properties:{contour:time}, geometry:{type:'MultiPolygon', coordinates:[[square]]}
    }))}});
});
const click = id => page.click('#' + id);
const count = () => page.evaluate(() => drawnItems.getLayers().length);
try {
    await page.goto(process.env.BASE_URL);
    await click('survey-tools-btn');
    await click('tab-routing');
    await page.mouse.click(620,350);
    await page.mouse.click(750,430);
    await page.mouse.click(860,380);
    await page.selectOption('#route-mode','bicycle');
    await click('route-reverse');
    await click('route-run');
    await page.waitForSelector('#route-save');
    assert.equal(requests[0].locations.length,3);
    assert.ok(requests[0].locations[0].lon > requests[0].locations[2].lon);
    assert.equal(requests[0].costing,'bicycle');
    assert.match(await page.innerText('#route-status'),/2.23 กม.*10 นาที/);
    assert.equal(await count(),0);
    await click('route-save');
    assert.equal(await count(),1);
    await page.keyboard.press('Control+z');
    assert.equal(await count(),0);
    await page.keyboard.press('Control+y');
    assert.equal(await count(),1);
    console.log('PASS ordered via points, profile, network distance, preview and undo/redo');
    await page.setViewportSize({width:375,height:812});
    await click('survey-tools-btn');
    await click('route-area');
    await page.mouse.click(168,172);
    await page.fill('#route-times','0, 10');
    await click('route-run');
    assert.equal(requests.length,1);
    await page.fill('#route-times','15,5,10');
    await page.selectOption('#route-mode','pedestrian');
    await page.evaluate(() => { nextRouteTime = 0; });
    await click('route-run');
    await page.waitForSelector('#route-save');
    assert.deepEqual(requests[1].contours,[{time:5},{time:10},{time:15}]);
    assert.equal(requests[1].locations.length,1);
    assert.equal(requests[1].costing,'pedestrian');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await click('route-save');
    assert.equal(await count(),4);
    await page.evaluate(() => autosaveNow());
    await page.reload();
    assert.equal(await count(),4);
    assert.equal(await page.locator('.survey-legend .contour-color').count(),3);
    assert.match(await page.innerText('.survey-legend'),/2.23 กม/);
    console.log('PASS mobile isochrones, validation, cumulative areas, legend and reload');
    await click('survey-tools-btn');
    await click('tab-routing');
    await click('route-area');
    await page.fill('#route-coord','13.75, 100.51');
    await click('route-add');
    rejectRequest = true;
    await click('route-run');
    await page.waitForFunction(() => document.querySelector('#route-status').textContent.includes('เต็ม'));
    assert.ok(await page.isHidden('#route-save'));
    rejectRequest = false;
    delay = true;
    await page.evaluate(() => { nextRouteTime = 0; });
    await click('route-run');
    await click('route-reset');
    await page.waitForTimeout(650);
    assert.equal(await count(),4);
    assert.ok(await page.isHidden('#route-save'));
    assert.deepEqual(errors,[]);
    console.log('PASS provider errors and stale response cancellation preserve project');
} finally {
    await browser.close();
}
