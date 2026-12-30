import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chromium } from 'playwright';
import { clickTool } from './toolbar.mjs';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
page.setDefaultTimeout(15000);
const errors = [], development = [];
page.on('pageerror', error => errors.push(error.message));
const resources = new Map();
page.on('response', response => resources.set(response.url(), response));
await page.route('https://cdn.tailwindcss.com/**', route => {
    development.push(route.request().url());
    return route.abort();
});

try {
    await page.goto(process.env.BASE_URL);
    assert.deepEqual(development, []);
    const link = await page.locator('link[rel=stylesheet][href*="tailwind"]').evaluate(el => el.href);
    assert.equal(new URL(link).origin, new URL(page.url()).origin);
    assert.ok(resources.get(link).ok());
    assert.ok(await page.isVisible('#map'));
    assert.ok(!await page.isVisible('#pin-modal'));
    await clickTool(page, '#add-pin-btn');
    assert.ok(await page.isVisible('#pin-modal'));
    assert.ok(await page.locator('#pin-modal').evaluate(el => el.scrollWidth <= innerWidth));
    console.log('PASS local production CSS renders the mobile UI without a Tailwind runtime request');

    for (const [name, path] of [['html2canvas', '/html2canvas/1.4.1/html2canvas.min.js'], ['iro', '/@jaames/iro@5.5.2/dist/iro.min.js']]) {
        const resource = await page.locator('script[src*="' + path + '"]').evaluate(el =>
            ({ src: el.src, integrity: el.integrity, cors: el.crossOrigin }));
        const response = resources.get(resource.src);
        assert.ok(response?.ok(), name);
        const hash = createHash('sha512').update(await response.body()).digest('base64');
        assert.equal(resource.integrity, 'sha512-' + hash, name);
        assert.equal(resource.cors, 'anonymous');
    }
    assert.equal(await page.locator('[xintegrity]').count(), 0);
    assert.ok(await page.evaluate(() => typeof html2canvas === 'function' && typeof iro.ColorPicker === 'function'));
    await page.click('#marker-color-selector');
    await page.click('.preset-swatch[data-color="#f97316"]');
    assert.equal(await page.inputValue('#hex-input'), '#f97316');
    assert.deepEqual(errors, []);
    console.log('PASS pinned colour and image libraries match the actual SRI bytes and are usable');
} finally {
    await browser.close();
}
