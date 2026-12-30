import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { clickTool, openDisplay } from './toolbar.mjs';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.setDefaultTimeout(12000);
const errors = [];
page.on('pageerror', e => errors.push(e.message));
const state = () => page.evaluate(() => serializeProject());
const click = selector => page.click(selector);
const escape = () => page.keyboard.press('Escape');
const pin = '.leaflet-marker-icon[aria-label^="MB-01"]';
const discard = '#action-confirm [value=accept]';

async function drag(dx, dy) {
    const r = await page.locator(pin).boundingBox();
    const x = r.x + r.width / 2, y = r.y + r.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 5 });
    await page.mouse.up();
}

try {
    await page.goto(process.env.BASE_URL);
    await clickTool(page, '#add-pin-btn');
    await page.selectOption('#pin-type-select', 'mb');
    await page.fill('#pin-label-input', 'ช่วงถนน');
    await click('#save-pin-btn');
    const symbol = pin + ' .survey-marker-icon svg';
    assert.ok(await page.isVisible(symbol));
    const square = 'rect[fill="#185FA5"]';
    assert.ok(await page.isVisible(symbol + ' ' + square));
    const arrow = await page.getAttribute(symbol + ' path', 'd');
    assert.equal(await page.getAttribute('.survey-legend ' + square + ' + path', 'd'), arrow);
    await click('#export-image-btn');
    assert.ok(await page.isVisible('#export-settings'));
    assert.ok(await page.isVisible(symbol + ' ' + square));
    assert.equal(await page.getAttribute(symbol + ' path', 'd'), arrow);
    await click('#export-cancel-btn');
    console.log('PASS blue MB square and two-way arrow match the legend and desktop export preview');

    await click(pin);
    await click('.pin-popup [data-pin=edit]');
    await page.fill('#pin-code-input', 'MB-17');
    await escape();
    await page.waitForSelector('#action-confirm[open]');
    assert.ok(await page.locator('#action-confirm [value=cancel]').evaluate(el => el === document.activeElement));
    await escape();
    assert.equal(await page.inputValue('#pin-code-input'), 'MB-17');
    assert.ok(await page.isVisible('#pin-modal'));
    await page.fill('#pin-label-input', 'ยังไม่บันทึก');
    await click('#manage-radius-btn');
    await escape();
    assert.ok(await page.isVisible('#pin-modal'));
    assert.equal(await page.inputValue('#pin-label-input'), 'ยังไม่บันทึก');
    await click('#delete-pin-btn');
    await escape();
    assert.equal(await page.inputValue('#pin-label-input'), 'ยังไม่บันทึก');
    await escape();
    await click(discard);
    await page.waitForSelector('#pin-modal', { state: 'hidden' });
    assert.equal((await state()).markers[0].code, 'MB-01');
    assert.equal((await state()).markers[0].labelText, 'ช่วงถนน');
    await clickTool(page, '#add-pin-btn');
    await page.selectOption('#pin-type-select', 'general');
    await page.fill('#pin-label-input', 'ร่างใหม่');
    await escape();
    await click('#action-confirm [value=cancel]');
    assert.equal(await page.inputValue('#pin-label-input'), 'ร่างใหม่');
    await click('#cancel-pin-btn');
    await click(discard);
    await page.waitForSelector('#pin-modal', { state: 'hidden' });
    assert.equal((await state()).markers.length, 1);
    console.log('PASS edited codes and new pins require explicit discard, Escape cancels only the top decision');

    const before = (await state()).markers[0].latlng;
    await drag(4, 2);
    assert.deepEqual((await state()).markers[0].latlng, before);
    await escape();
    await drag(75, 42);
    const moved = (await state()).markers[0].latlng;
    assert.notDeepEqual(moved, before);
    await openDisplay(page);
    await page.check('#lock-pins');
    await click('#survey-close');
    await drag(-68, 35);
    assert.deepEqual((await state()).markers[0].latlng, moved);
    console.log('PASS a small nudge keeps the pin fixed, a deliberate drag moves it and manual lock still works');

    await page.evaluate(() => {
        createTextLabel(map.containerPointToLatLng([550, 242]), 'ทางเข้า', 15);
        addShapeLayer(L.circle(map.containerPointToLatLng([886, 402]), { radius: 70 }));
    });
    const zoom = await page.evaluate(() => map.getZoom());
    await page.dblclick('.text-label-icon > div');
    assert.ok(await page.isVisible('#text-modal'));
    await page.fill('#text-label-input', 'ทางออก');
    await click('#save-text-btn');
    const text = (await state()).shapes.find(s => s.kind === 'text');
    assert.equal(text.text, 'ทางออก');
    assert.equal(text.rotation, 15);
    assert.equal(await page.evaluate(() => map.getZoom()), zoom);
    await click('.leaflet-overlay-pane path.leaflet-interactive');
    assert.match(await page.innerText('button[title="แก้ไขรูปทรง"]'), /รูปทรง/);
    const color = page.locator('button[title="แก้ไขสี"]');
    assert.match(await color.innerText(), /สี/);
    assert.ok(await color.locator('.ph-palette').isVisible());
    assert.match(await page.innerText('button[title="ลบรูปทรง"]'), /ลบ/);
    await page.screenshot({ path: process.env.OUT_DIR + '/shape-actions.png', animations: 'disabled' });
    await color.click();
    await click('#shape-color-selector');
    assert.ok(await page.isVisible('#color-picker-modal'));
    assert.deepEqual(errors, []);
    console.log('PASS double click edits rotated text without zooming, and labelled shape actions open the colour picker');
} finally {
    await browser.close();
}
