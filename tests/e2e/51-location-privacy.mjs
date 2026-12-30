import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.setDefaultTimeout(12000);
const requests = [], errors = [];
page.on('pageerror', e => errors.push(e.message));
const menu = page.locator('#context-menu');
const lookup = menu.getByRole('button', { name: /Nominatim/ });
const rightClick = (x, y) => page.mouse.click(x, y, { button: 'right' });

try {
    await page.addInitScript(() => {
        Object.defineProperty(navigator, 'clipboard', {
            value: { writeText: async text => { window.copied = text; } }
        });
    });
    await page.route('https://nominatim.openstreetmap.org/**', route => {
        requests.push(new URL(route.request().url()));
        return route.fulfill(requests.length === 1
            ? { status: 503, body: 'Unavailable' }
            : { json: { display_name: '<b>ชื่อสถานที่</b> ' + 'ถนน'.repeat(50) } });
    });
    await page.goto(process.env.BASE_URL);
    await page.click('#empty-hint-close');
    await rightClick(600, 370);
    await menu.locator('.copyable').click();
    assert.match(await page.evaluate(() => window.copied), /^-?\d+\.\d{6}, -?\d+\.\d{6}$/);
    await rightClick(450, 300);
    await menu.getByText('เพิ่มหมุดที่นี่').click();
    await page.click('#cancel-pin-btn');
    await rightClick(760, 460);
    await page.keyboard.press('Escape');
    assert.ok(!await menu.isVisible());
    assert.equal(requests.length, 0);
    console.log('PASS opening, copying coordinates, adding a pin and dismissing the menu stay local');

    await rightClick(580, 340);
    assert.match(await lookup.innerText(), /ส่งพิกัด/);
    const expected = await page.evaluate(() => {
        const point = map.containerPointToLatLng([580, 340]);
        return [point.lat.toFixed(6), point.lng.toFixed(6)];
    });
    await lookup.press('Enter');
    await menu.getByRole('status').filter({ hasText: /ไม่สำเร็จ/ }).waitFor();
    assert.equal(requests.length, 1);
    const request = requests[0];
    assert.equal(request.pathname, '/reverse');
    assert.deepEqual(['lat', 'lon'].map(key => request.searchParams.get(key)), expected);
    assert.ok(await menu.locator('.copyable').isVisible());
    console.log('PASS keyboard approval shares only the displayed coordinates and lookup failure leaves local actions available');

    await page.setViewportSize({ width: 320, height: 568 });
    await rightClick(255, 360);
    assert.equal(requests.length, 1);
    await lookup.click();
    await menu.getByRole('status').filter({ hasText: /ชื่อสถานที่/ }).waitFor();
    assert.equal(requests.length, 2);
    assert.equal(await menu.locator('b').count(), 0);
    assert.ok(await menu.evaluate(el => {
        const r = el.getBoundingClientRect();
        return r.top >= 0 && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight &&
            el.scrollWidth <= el.clientWidth;
    }));
    await page.keyboard.press('Escape');
    await rightClick(100, 155);
    assert.ok(await lookup.isEnabled());
    assert.equal(requests.length, 2);
    assert.deepEqual(errors, []);
    console.log('PASS each new location needs a separate choice and long address text stays inside the viewport');
} finally {
    await browser.close();
}
