import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { clickTool } from './toolbar.mjs';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, hasTouch: true });
page.setDefaultTimeout(7000);
const errors = [];
page.on('pageerror', error => errors.push(error.message));
const click = selector => page.click(selector);
const tool = selector => clickTool(page, selector);
const state = () => page.evaluate(() => serializeProject());
const context = text => page.locator('#context-menu a', { hasText: text }).click();
const rightClick = (x, y) => page.mouse.click(x, y, { button: 'right' });
async function drag(x, y, x2, y2) {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x2, y2, { steps: 6 });
    await page.mouse.up();
}
async function change(selector, value) {
    await page.fill(selector, value);
    await page.press(selector, 'Tab');
}

try {
    await page.goto(process.env.BASE_URL);
    await page.waitForSelector('#empty-hint');
    await page.evaluate(() => document.fonts.ready);
    await click('#empty-hint-close');

    // Return the two reverse lookups out of order, as on a slow connection.
    const reverse = 'https://nominatim.openstreetmap.org/reverse?*';
    const first = Promise.withResolvers();
    let count = 0;
    await page.route(reverse, route => {
        if (++count === 1) first.resolve(route);
        else return route.fulfill({ json: { display_name: 'ตำแหน่งล่าสุด' } });
    });
    const requested = page.waitForRequest(reverse);
    // Choose the second point up and to the left so a wider platform font
    // cannot place it under the first context menu.
    await rightClick(860, 480);
    const lookup = page.locator('#context-menu').getByRole('button', { name: /Nominatim/ });
    await lookup.click();
    await requested;
    const delayed = await first.promise;
    assert.ok(await lookup.isDisabled());
    await rightClick(350, 280);
    await Promise.all([page.waitForResponse(reverse), lookup.click()]);
    const address = page.locator('#context-menu [role=status]');
    await page.getByText('ตำแหน่งล่าสุด', { exact: true }).waitFor();
    const done = page.waitForEvent('requestfinished', req => req === delayed.request());
    await delayed.fulfill({ json: { display_name: 'ตำแหน่งเดิม' } });
    await done;
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await address.textContent(), 'ตำแหน่งล่าสุด');
    await context('เพิ่มหมุดที่นี่');
    await click('#cancel-pin-btn');
    assert.equal((await state()).markers.length, 0);
    console.log('PASS reverse lookup belongs to the selected location and cancel adds no pin');

    // Context-menu rotation and rotation within the text editor have different return paths.
    const addText = async (x, text) => {
        await tool('#add-text-btn');
        await page.mouse.click(x, 220);
        await page.fill('#text-label-input', text);
        await click(text ? '#save-new-text-btn' : '#cancel-new-text-btn');
    };
    const editText = async () => {
        await page.locator('.text-label-icon').first().click({ button: 'right' });
        await context('แก้ไขข้อความ');
    };
    await addText(690, 'ทางเข้า');
    await page.click('.text-label-icon', { button: 'right' });
    await context('หมุนข้อความ');
    await page.press('#rotation-slider', 'ArrowRight');
    await click('#close-rotate-modal-btn');
    await addText(880, 'ทางออก');
    await addText(510, '');
    assert.deepEqual((await state()).shapes.map(s => [s.text, s.rotation]), [['ทางเข้า', 1], ['ทางออก', 0]]);
    await editText();
    await page.fill('#text-label-input', 'ใหม่');
    await click('#rotate-text-btn');
    await page.press('#rotation-slider', 'ArrowRight');
    await page.keyboard.press('Escape');
    await click('#delete-text-btn');
    await click('#cancel-delete-btn');
    assert.equal(await page.inputValue('#text-label-input'), 'ใหม่');
    await click('#save-text-btn');
    await editText();
    await page.fill('#text-label-input', 'ยกเลิก');
    await click('#cancel-text-btn');
    assert.deepEqual((await state()).shapes.map(s => [s.text, s.rotation]), [['ใหม่', 2], ['ทางออก', 0]]);
    await editText();
    await click('#delete-text-btn');
    await click('#confirm-delete-btn');
    assert.deepEqual((await state()).shapes.map(s => s.text), ['ทางออก']);
    console.log('PASS separate text labels survive rotation, edit, cancel and deletion');

    await tool('#draw-polyline-btn');
    await page.mouse.click(450, 480);
    await click('#cancel-drawing');
    await tool('#draw-arrow-btn');
    await page.mouse.click(500, 420);
    await page.waitForTimeout(100); // Leaflet.draw debounces successive vertices.
    await page.mouse.click(800, 420);
    await click('#finish-drawing');
    await rightClick(660, 420);
    await context('แก้ไขสี');
    await click('#shape-color-selector');
    await change('#hex-input', '#e11d48');
    await click('#confirm-color-btn');
    await click('#close-shape-edit-btn');
    await rightClick(660, 420);
    await context('แก้ไขรูปทรง');
    await drag(800, 420, 820, 485);
    assert.equal((await state()).shapes[1].color, '#e11d48');
    assert.equal(await page.getAttribute('.arrow-head svg', 'fill'), '#e11d48');
    assert.ok(await page.evaluate(() => {
        const arrow = drawnItems.getLayers().find(l => l.isArrow);
        const [line, head] = arrow.getLayers();
        const point = map.latLngToContainerPoint(line.getLatLngs().at(-1));
        const transform = head.getElement().firstElementChild.style.transform;
        return point.distanceTo([820, 485]) < 2 && line.getLatLngs().at(-1).equals(head.getLatLng())
            && parseFloat(transform.slice('rotate('.length)) > 90;
    }));
    await rightClick(580, 436);
    await context('แก้ไขรูปทรง');
    await tool('#draw-circle-btn');
    await drag(970, 510, 1020, 530);
    await tool('#draw-rectangle-btn');
    await drag(290, 210, 445, 330);
    const shapes = (await state()).shapes;
    assert.deepEqual(shapes.map(s => s.kind), ['text', 'arrow', 'circle', 'geojson']);
    assert.ok(shapes[2].radius > 0);
    assert.equal(shapes[3].feature.geometry.type, 'Polygon');
    await page.mouse.click(970, 510);
    assert.match(await page.innerText('.leaflet-popup-content'), /รัศมี.*ตร\.ม\./s);
    await page.mouse.click(400, 450);
    assert.deepEqual(errors, []);
    console.log('PASS cancel line, draw and edit arrow, draw rectangle and measure circle');

    await tool('#add-pin-btn');
    await page.fill('#pin-label-input', 'จุด A');
    await click('#save-pin-btn');
    const pin = '.leaflet-marker-icon[aria-label="จุด A"]';
    await click(pin);
    await click('[data-pin=edit]');
    await page.fill('#pin-label-input', 'ฉบับร่าง');
    await click('#delete-pin-btn');
    await click('#cancel-delete-btn');
    await click('#marker-color-selector');
    await page.keyboard.press('Escape');
    assert.equal(await page.inputValue('#pin-label-input'), 'ฉบับร่าง');
    await click('#cancel-pin-btn');
    await click('#action-confirm [value=accept]');
    await page.waitForSelector('#pin-modal', { state: 'hidden' });
    assert.equal((await state()).markers[0].labelText, 'จุด A');
    await click(pin);
    await click('[data-pin=edit]');
    await click('#marker-color-selector');
    await change('#rgb-r-input', '255');
    assert.equal(await page.inputValue('#hex-input'), '#ff63eb');
    await change('#hsl-l-input', '0');
    assert.equal(await page.inputValue('#hex-input'), '#000000');
    await change('#hex-input', '#123abc');
    await click('#confirm-color-btn');
    await click('#save-pin-btn');
    assert.equal((await state()).markers[0].markerColor, '#123abc');
    console.log('PASS cancel deletion and color choice preserve edits, RGB, HSL and hex apply');

    await click(pin);
    await click('[data-pin=radius]');
    await page.fill('#radius-input', '520.25');
    await click('#radius-color-selector');
    for (const [width, height] of [[390, 844], [844, 390], [568, 320], [320, 568]]) {
        await page.setViewportSize({ width, height });
        const modal = page.locator('#color-picker-modal .modal-content');
        await modal.scrollIntoViewIfNeeded();
        assert.ok(await modal.evaluate(el => {
            const r = el.getBoundingClientRect();
            return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth;
        }), 'picker fits at ' + width);
        if (width === 568 || width === 320) {
            await page.screenshot({ path: process.env.OUT_DIR + '/color-picker-' + width + '.png' });
        }
        await page.tap('#cancel-color-btn');
        await page.tap('#radius-color-selector');
    }
    await page.tap('.preset-swatch[data-color="#f97316"]');
    await page.tap('#confirm-color-btn');
    await page.tap('#add-radius-btn');
    await page.tap('#radius-list [data-action=edit]');
    assert.ok((await page.locator('#radius-input').boundingBox()).width >= 100);
    await page.screenshot({ path: process.env.OUT_DIR + '/ring-editor-320.png' });
    await page.tap('#cancel-edit-radius-btn');
    await page.tap('#radius-list [data-action=edit]');
    await page.fill('#radius-input', '600');
    await page.tap('#radius-list [data-action=edit-color]');
    await page.tap('.preset-swatch[data-color="#3b82f6"]');
    await page.tap('#confirm-color-btn');
    await page.tap('#add-radius-btn');
    const [ring] = (await state()).markers[0].radii;
    assert.equal(ring.color, '#3b82f6');
    assert.equal(ring.distance, 600);
    await page.tap('#radius-list [data-action=edit]');
    await page.tap('#radius-list [data-action=delete]');
    assert.equal(await page.inputValue('#radius-input'), '');
    await page.fill('#radius-input', '100');
    await page.tap('#add-radius-btn');
    await page.tap('#close-radius-modal-btn');
    assert.equal((await state()).markers[0].radii[0].distance, 100);
    await page.tap('#toggle-points');
    await page.fill('#point-query', 'จุด A');
    await page.tap('#point-rows button');
    await page.tap('#close-points');
    assert.equal(await page.isVisible('#point-panel'), false);
    assert.deepEqual(errors, []);
    console.log('PASS touch controls, editable ring, delete during edit, point selection at 320px');

    // A saved place or a place with a ring is a user-owned point on subsequent searches.
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.route('https://nominatim.openstreetmap.org/search?*', route => {
        const q = new URL(route.request().url()).searchParams.get('q');
        return route.fulfill({ json: q === 'ไม่มีผล' ? [] : [{
            lat: '13.74', lon: '100.51', display_name: q + ' <ชื่อ>'
        }] });
    });
    const search = async text => {
        await page.fill('#search-input', text);
        await click('#perform-search-btn');
    };
    await search('สนาม');
    await page.waitForSelector('.pin-popup');
    assert.equal(await page.innerText('.pin-popup .pin-name'), 'สนาม <ชื่อ>');
    await click('.pin-popup [data-pin=edit]');
    await page.selectOption('#pin-type-select', 'mb');
    await page.fill('#pin-code-input', 'MB-18');
    await page.fill('#pin-label-input', 'สนาม 1');
    await click('#save-pin-btn');
    await search('ลาน');
    await page.waitForFunction(() => markers.at(-1).labelText === 'ลาน <ชื่อ>');
    await page.waitForSelector('.pin-popup');
    assert.deepEqual((await state()).markers.map(m => m.labelText), ['จุด A', 'สนาม 1', 'ลาน <ชื่อ>']);
    await click('.pin-popup [data-pin=radius]');
    await page.fill('#radius-input', '75');
    await click('#add-radius-btn');
    await click('#close-radius-modal-btn');
    await search('ที่จอดรถ');
    await page.waitForFunction(() => markers.at(-1).labelText === 'ที่จอดรถ <ชื่อ>');
    await search('ทางเข้า');
    await page.waitForFunction(() => markers.at(-1).labelText === 'ทางเข้า <ชื่อ>');
    assert.deepEqual((await state()).markers.map(m => m.labelText), ['จุด A', 'สนาม 1', 'ลาน <ชื่อ>', 'ทางเข้า <ชื่อ>']);
    await search('ไม่มีผล');
    await page.waitForFunction(() => document.querySelector('#search-status').textContent === 'ไม่พบผลลัพธ์');
    assert.equal((await state()).markers[1].code, 'MB-18');
    assert.equal((await state()).markers[2].radii[0].distance, 75);
    await search('13.75, 100.57');
    await click('#cancel-pin-btn');
    assert.equal((await state()).markers.length, 4);
    console.log('PASS named searches preserve edited results and rings, coordinate cancel adds nothing');
    assert.deepEqual(errors, []);
} finally {
    await browser.close();
}
