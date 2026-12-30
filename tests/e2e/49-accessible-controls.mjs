import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { clickTool } from './toolbar.mjs';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
page.setDefaultTimeout(12000);
const errors = [];
page.on('pageerror', e => errors.push(e.message));
const tap = selector => page.tap(selector);
const press = key => page.keyboard.press(key);
const snapshot = name => page.screenshot({ path: process.env.OUT_DIR + '/' + name + '.png', animations: 'disabled' });

try {
    await page.goto(process.env.BASE_URL);
    await tap('#empty-hint-close');
    for (const [width, height] of [[390, 844], [320, 568], [844, 390]]) {
        await page.setViewportSize({ width, height });
        assert.ok(await page.isVisible('.leaflet-control-zoom'));
        await tap('#export-image-btn');
        assert.equal(await page.getAttribute('#export-collapse', 'aria-expanded'), 'false');
        assert.ok(!await page.isVisible('#export-settings'));
        assert.ok(!await page.isVisible('.leaflet-control-zoom'));
        await snapshot('compact-' + width);
        await tap('#export-collapse');
        assert.ok(await page.isVisible('#export-paper'));
        await tap('#export-cancel-btn');
        assert.ok(await page.isVisible('.leaflet-control-zoom'));
    }
    console.log('PASS narrow and landscape phones start with compact settings and hide zoom only during export');

    await page.setViewportSize({ width: 320, height: 568 });
    await clickTool(page, '#toggle-info-btn');
    const guide = await page.innerText('#info-modal');
    assert.doesNotMatch(guide, /คลิกขวา|เมาส์|ดับเบิลคลิก/);
    assert.match(guide, /แตะข้อความ/);
    await page.focus('#close-info-btn');
    await press('Tab');
    assert.ok(await page.locator('#info-modal [role=region]').evaluate(el => el === document.activeElement));
    await press('PageDown');
    await page.waitForFunction(() => document.querySelector('#info-modal [role=region]').scrollTop > 0);
    await tap('#close-info-btn');
    await page.evaluate(() => createTextLabel(map.getCenter(), 'ป้าย'));
    await tap('.text-label-icon > div');
    assert.equal(await page.inputValue('#text-label-input'), 'ป้าย');
    await tap('#cancel-text-btn');
    console.log('PASS touch instructions match tap to edit text on a small screen');

    await clickTool(page, '#add-pin-btn');
    await tap('#marker-color-selector');
    await page.fill('#hex-input', '#12zz');
    assert.ok(await page.isVisible('#hex-error'));
    await press('Tab');
    assert.equal(await page.inputValue('#hex-input'), '#12zz');
    assert.equal(await page.getAttribute('#hex-input', 'aria-invalid'), 'true');
    assert.match(await page.innerText('#hex-error'), /HEX/);
    assert.ok(await page.isDisabled('#confirm-color-btn'));
    await snapshot('hex-invalid');
    await page.fill('#hex-input', 'abc');
    await press('Tab');
    assert.equal(await page.inputValue('#hex-input'), '#aabbcc');
    assert.ok(await page.isEnabled('#confirm-color-btn'));
    await page.fill('#hex-input', '#00000');
    await press('Shift+Tab');
    const focused = page.locator('#preset-palette button:focus');
    const value = await focused.getAttribute('data-color');
    assert.ok((await focused.getAttribute('aria-label')).includes(value));
    await press('Space');
    assert.equal(await page.inputValue('#hex-input'), value);
    assert.ok(!await page.isVisible('#hex-error'));
    await press('Shift+Tab');
    const next = await focused.getAttribute('data-color');
    await press('Enter');
    await tap('#confirm-color-btn');
    await tap('#save-pin-btn');
    assert.equal(await page.evaluate(() => markers[0].markerColor), next);
    console.log('PASS invalid HEX stays legible and blocks apply, shorthand and keyboard swatches recover the picker');

    const pin = '.leaflet-marker-icon:not(.text-label-icon)';
    const rect = await page.locator(pin).boundingBox();
    const position = () => page.evaluate(() => serializeProject().markers[0].latlng);
    const before = await position();
    const touch = await page.context().newCDPSession(page);
    const point = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: point.x + 4, y: point.y + 2 }] });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await touch.detach();
    assert.deepEqual(await position(), before);
    console.log('PASS small touch movements do not move the saved pin');
    await press('Escape');
    await tap(pin);
    await tap('#station-sheet [data-pin=radius]');
    await page.fill('#radius-input', '125');
    await tap('#add-radius-btn');
    for (const action of ['edit-color', 'edit', 'delete']) {
        const button = page.locator('#radius-list [data-action=' + action + ']');
        const rect = await button.boundingBox();
        assert.ok(rect.width >= 44 && rect.height >= 44);
        assert.match(await button.getAttribute('aria-label'), /125/);
    }
    assert.ok(await page.locator('#radius-list').evaluate(el => el.scrollWidth <= el.clientWidth));
    const contrast = await page.locator('#radius-list [data-action=delete]').evaluate(button => {
        const luminance = rgb => {
            const [r, g, b] = rgb.match(/\d+/g).map(n => {
                const channel = Number(n) / 255;
                return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
            });
            return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const text = luminance(getComputedStyle(button).color);
        const background = luminance(getComputedStyle(button.closest('[data-index]')).backgroundColor);
        return (Math.max(text, background) + 0.05) / (Math.min(text, background) + 0.05);
    });
    assert.ok(contrast >= 4.5, 'Delete action contrast is ' + contrast);
    await snapshot('radius-actions');
    await tap('#radius-list [data-action=delete]');
    assert.equal(await page.locator('#radius-list button').count(), 0);
    assert.deepEqual(errors, []);
    console.log('PASS each ring action has a distance-specific name and a 44px touch target at 320px');
} finally {
    await browser.close();
}
