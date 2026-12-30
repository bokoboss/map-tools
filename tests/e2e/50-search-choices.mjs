import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, hasTouch: true });
page.setDefaultTimeout(12000);
const errors = [];
page.on('pageerror', e => errors.push(e.message));
const endpoint = 'https://nominatim.openstreetmap.org/search?*';
const first = { lat: '13.75', lon: '100.51', display_name: '<b>วัด</b> ' + 'อำเภอเมือง'.repeat(12) };
const second = { lat: '13.76', lon: '100.53', display_name: 'วัดใหม่ เชียงใหม่' };
const pins = () => page.evaluate(() => serializeProject().markers);
const search = async q => {
    await page.fill('#search-input', q);
    await page.press('#search-input', 'Enter');
    await page.waitForFunction(() => !getEl('search-results').textContent.includes('กำลังค้นหา'));
};
const options = page.locator('#search-results button');
const pending = Promise.withResolvers();
await page.route(endpoint, route => {
    const q = new URL(route.request().url()).searchParams.get('q');
    if (q === 'เก่า') return pending.resolve(route);
    return route.fulfill({ json: q === 'เดียว' ? [second] : [first, second] });
});

try {
    await page.goto(process.env.BASE_URL);
    await search('วัด');
    assert.deepEqual(await pins(), []);
    assert.equal(await options.count(), 2);
    assert.equal(await options.first().textContent(), first.display_name);
    assert.equal(await options.locator('b').count(), 0);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    assert.ok(await options.last().evaluate(el => el === document.activeElement));
    await page.keyboard.press('Enter');
    assert.deepEqual((await pins()).map(m => m.labelText), [second.display_name]);
    assert.equal(await options.count(), 0);
    console.log('PASS ambiguous results render as plain text and keyboard selection places only the chosen pin');

    const before = await pins();
    await search('วัด');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Escape');
    assert.equal(await options.count(), 0);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'search-input');
    assert.deepEqual(await pins(), before);
    await search('วัด');
    await page.fill('#search-input', 'ชื่อใหม่');
    assert.equal(await options.count(), 0);
    await page.fill('#search-input', 'เก่า');
    await page.press('#search-input', 'Enter');
    const delayed = await pending.promise;
    await search('วัด');
    await delayed.fulfill({ json: [first] });
    assert.equal(await options.count(), 2);
    await page.mouse.click(980, 500);
    assert.equal(await options.count(), 0);
    assert.deepEqual(await pins(), before);
    console.log('PASS cancellation, revised input and late responses preserve the previous temporary pin');

    await page.setViewportSize({ width: 320, height: 568 });
    await search('วัด');
    assert.ok(await page.locator('#search-results').evaluate(el => {
        const r = el.getBoundingClientRect();
        return el.scrollWidth <= el.clientWidth && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
    }));
    await page.screenshot({ path: process.env.OUT_DIR + '/search-choices.png' });
    await options.first().tap();
    assert.deepEqual((await pins()).map(m => m.labelText), [first.display_name]);
    await search('เดียว');
    assert.deepEqual((await pins()).map(m => m.labelText), [second.display_name]);
    await search('13.74, 100.52');
    assert.ok(await page.isVisible('#pin-modal'));
    assert.deepEqual(errors, []);
    console.log('PASS touch selection replaces one temporary result while single matches and coordinates stay direct');
} finally {
    await browser.close();
}
