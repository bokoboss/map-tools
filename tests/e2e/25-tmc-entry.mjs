import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 920 }, hasTouch: true });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.setDefaultTimeout(9000);
await page.route('https://tile.openstreetmap.org/**', route => route.fulfill({
    headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"/>'
}));

const load = data => page.evaluate(options => {
    tmc.restore([{ id: 7, point: map.getCenter(), offset: [280, 0], size: 452, ...options }]);
    tmc.setVisible(true);
}, data);
const missing = () => page.evaluate(() => tmc.missingBase(tmc.serialize()[0]));
const close = async () => {
    await page.keyboard.press('Escape');
    if (await page.isVisible('#tmc-discard')) await page.click('#tmc-discard [value="discard"]');
    await page.waitForFunction(() => !getEl('tmc-editor').open && !history.state?.tmcEditor);
};
async function selected(id, value) {
    assert.deepEqual(await page.evaluate(() => {
        const input = document.activeElement;
        const current = document.querySelector('#tmc-preview .is-current');
        return [input.id, input.value, input.selectionStart, input.selectionEnd,
            input.dataset.movement === current?.dataset.move || !current && !input.value];
    }), ['tmc-' + id, value, 0, value.length, true]);
}
// A pair of base counts shares one rotated SVG label. Aim at a real digit.
async function digit(selector, token) {
    const [x, y] = await page.locator(selector).evaluate((node, token) => {
        const box = node.getExtentOfChar(node.textContent.indexOf(token));
        const point = new DOMPoint(box.x + box.width / 2, box.y + box.height / 2).matrixTransform(node.getScreenCTM());
        return [point.x, point.y];
    }, token);
    await page.mouse.click(x, y);
}
async function totals() {
    const rows = page.locator('#tmc-totals tbody tr');
    await rows.first().waitFor();
    return rows.evaluateAll(rows => rows.map(row => [...row.querySelectorAll('td')].map(cell => cell.textContent)));
}

try {
    await page.goto(process.env.BASE_URL);
    await page.evaluate(() => document.fonts.ready);
    const counts = Array.from({ length: 16 }, () => ({}));
    counts[2] = { am: 0, pm: 12 };
    counts[5] = { am: 120, pm: 451 };
    counts[9] = { pm: 995 };
    counts[15] = { am: 151, pm: 99, pmprojectIn: 50, pmprojectOut: 70 };
    await load({ period: 'both', angle: 30, counts });
    const east = '.tmc-bubble [data-move="1-1"]';
    await digit(east + ' text', '451');
    await selected('5-pm', '451');
    await digit('#tmc-preview [data-move="0-2"] text', '0');
    await selected('2-am', '0');
    await page.locator('#tmc-preview [data-move="2-1"] path[fill="#111"]').click();
    await selected('9-pm', '995');
    await page.click('#tmc-preview');
    assert.ok(await page.isVisible('#tmc-large'));
    await digit('#tmc-large [data-move="1-1"] text', '120');
    assert.equal(await page.isVisible('#tmc-large'), false);
    await selected('5-am', '120');
    await close();
    console.log('PASS map, preview and expanded arrows and individual AM/PM digits select the correct field');

    const rect = await page.locator(east + ' text').boundingBox();
    const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 45, y + 10, { steps: 6 });
    await page.mouse.up();
    assert.equal(await page.isVisible('#tmc-editor'), false);
    assert.deepEqual(await page.evaluate(() => tmc.serialize()[0].offset), [325, 10]);
    await page.locator(east + ' path[fill="#111"]').click();
    await selected('5-am', '120');
    await page.fill('#tmc-5-am', '1000000');
    await page.click('#tmc-preview [data-move="0-2"] text');
    assert.equal(await page.inputValue('#tmc-5-am'), '1000000');
    assert.match(await page.innerText('#tmc-error'), /999,999/);
    await page.fill('#tmc-5-am', '120');
    await page.selectOption('#tmc-extra', 'project');
    await page.locator('#tmc-preview [data-move="3-3"] tspan').first().click();
    await selected('15-pmprojectOut', '70');
    await page.click('#tmc-expand');
    await page.locator('#tmc-large [data-move="3-3"] tspan').last().click();
    await selected('15-pmprojectIn', '50');
    await close();
    console.log('PASS Leaflet drag, invalid draft protection and reversed supplementary label targets');

    // Three arms with north absent. Ignore retained north volumes and supplementary counts.
    const t = Array.from({ length: 16 }, (_, i) => ({ am: i, pm: 0, amprojectIn: 100 }));
    delete t[5].am;
    await load({ missing: 0, extra: 'project', period: 'both', counts: t });
    assert.deepEqual(await missing(), [{ from: 1, to: 3, time: 'am' }]);
    await page.click('.tmc-bubble');
    await page.click('#tmc-totals summary');
    assert.deepEqual(await totals(), [
        ['11 ขาด 1', '30'], ['0', '0'], ['29', '29'], ['0', '0'], ['42', '23 ขาด 1'], ['0', '0']
    ]);
    await page.screenshot({ path: process.env.OUT_DIR + '/tmc-entry-desktop.png' });
    await page.locator('#tmc-totals button').last().click();
    await selected('5-am', '');
    await page.fill('#tmc-5-am', '0');
    assert.equal(await page.textContent('#tmc-total-status'), 'ครบทุกช่อง');
    await page.fill('#tmc-5-am', '1000');
    assert.deepEqual((await totals()).filter((_, i) => i % 2 === 0), [['1,011', '30'], ['29', '29'], ['42', '1,023']]);
    await page.fill('#tmc-5-am', '');
    assert.equal(await page.textContent('#tmc-total-status'), 'ขาด 1 ช่อง');
    await page.selectOption('#tmc-period', 'pm');
    assert.deepEqual(await totals(), Array.from({ length: 3 }, () => ['0', '0']));
    await close();
    console.log('PASS live directed totals and missing-field links exclude absent arms and preserve zero');

    await load({ geometry: 'segment', period: 'am', counts: [{ am: 999 }, { am: 0 }] });
    assert.deepEqual(await missing(), [{ from: 2, to: 0, time: 'am' }]);
    assert.equal(await page.evaluate(() => tmc.openMovement(7, 0, 0, 'am')), false);
    assert.equal(await page.evaluate(() => tmc.openMovement(7, 2, 0, 'pm')), true);
    await selected('9-pm', '');
    await page.click('#tmc-totals summary');
    assert.deepEqual(await totals(), [['0', '– ขาด 1'], ['– ขาด 1', '– ขาด 1'], ['– ขาด 1', '0'], ['– ขาด 1', '– ขาด 1']]);
    await close();
    assert.equal(await page.evaluate(() => tmc.serialize()[0].period), 'am');
    console.log('PASS segments use only two through movements and hidden periods open in the draft');

    const dense = Array.from({ length: 16 }, () => ({ am: 123456, pm: 234567 }));
    await load({ size: 120, angle: 25, period: 'both', counts: dense });
    assert.ok(await page.locator('.tmc-bubble [data-move] text').evaluateAll(labels => labels.every(label => {
        const box = label.getExtentOfChar(label.getNumberOfChars() - 2);
        const point = new DOMPoint(box.x + box.width / 2, box.y + box.height / 2).matrixTransform(label.getScreenCTM());
        return document.elementFromPoint(point.x, point.y) === label;
    })), 'a transparent corner of the resize target covers a small movement label');
    console.log('PASS outer volume digits remain clickable at the 120 px minimum diagram size');

    const six = Array.from({ length: 36 }, () => ({ am: 0, pm: 0 }));
    six[34] = { pm: 562 };
    await load({ geometry: 'six', angles: [5, 68, 186, 301, 125, 240], period: 'both', counts: six });
    assert.deepEqual(await missing(), [{ from: 5, to: 4, time: 'am' }]);
    await page.tap('.tmc-bubble [data-move="B-A"] text');
    await page.setViewportSize({ width: 320, height: 640 });
    await page.tap('#tmc-mini');
    await page.tap('#tmc-large-zoom');
    await page.tap('#tmc-large [data-move="B-A"] path[fill="#111"]');
    await selected('34-pm', '562');
    await page.tap('#tmc-totals summary');
    assert.equal((await totals()).length, 12);
    assert.deepEqual((await totals())[9], ['0', '562']);
    assert.deepEqual((await totals())[11], ['562', '0']);
    assert.ok(await page.locator('.tmc-body').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await page.screenshot({ path: process.env.OUT_DIR + '/tmc-entry-mobile.png' });
    await page.locator('#tmc-totals button').first().tap();
    await selected('34-am', '');
    assert.ok(await page.locator('#tmc-34-am').evaluate(el => {
        const body = el.closest('.tmc-body').getBoundingClientRect();
        const field = el.getBoundingClientRect();
        return field.top >= body.top - 1 && field.bottom <= body.bottom + 1;
    }));
    assert.deepEqual(errors, []);
    console.log('PASS custom six-arm mobile zoom, B to A, full leg table and missing field scrolling');
} finally {
    await browser.close();
}
