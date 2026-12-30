import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, hasTouch: true });
page.setDefaultTimeout(10000);
const out = process.env.OUT_DIR;
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.route('https://tile.openstreetmap.org/**', r => r.fulfill({
    headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#dde8ee"/></svg>'
}));
const click = id => page.click('#' + id);
const state = () => page.evaluate(() => serializeProject().survey.tmc);
const tools = async () => { await click('survey-tools-btn'); await click('tab-tmc'); };
const preset = key => page.selectOption('#tmc-missing', key);
const paste = async rows => {
    await page.fill('#tmc-source', rows.join('\n'));
    await click('tmc-import');
};
const moveHandle = async (delta, touch) => {
    const b = await page.locator('.tmc-handle').first().boundingBox();
    const x = b.x + b.width / 2, y = b.y + b.height / 2;
    if (touch) {
        const session = await page.context().newCDPSession(page);
        for (const [type, d] of [['touchStart', 0], ['touchMove', delta / 2], ['touchMove', delta], ['touchEnd', 0]]) {
            await session.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: x + d, y: y + d }] });
        }
        await session.detach();
    } else {
        await page.mouse.move(x, y);
        // Finish a keyboard interaction immediately before starting the drag.
        await page.keyboard.press('Shift');
        await page.mouse.down();
        await page.mouse.move(x + delta / 2, y + delta / 2);
        // Hold the intermediate size past the 120 ms history debounce.
        await page.waitForTimeout(180);
        await page.mouse.move(x + delta, y + delta, { steps: 4 });
        await page.mouse.up();
    }
    await page.waitForSelector('#tmc-sizer');
    assert.equal(await page.isVisible('#tmc-editor'), false);
};
try {
    await page.goto(process.env.BASE_URL);
    await tools();
    await click('tmc-add');
    await page.mouse.click(445, 365);
    await preset('uturn');
    assert.equal(await page.locator('#tmc-preview [data-move]').count(), 0);
    assert.equal(await page.locator('#tmc-preview path[fill="#142531"]').count(), 0);
    await page.fill('#tmc-1-am', '135');
    await page.press('#tmc-1-am', 'Enter');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'tmc-3-am');
    await page.fill('#tmc-3-am', '27');
    assert.equal(await page.locator('#tmc-preview [data-turn="0"]').count(), 1);
    await preset('round');
    assert.equal(await page.locator('#tmc-preview [data-roundabout] circle').count(), 2);
    for (const key of ['round', 'skew', 'y', 'six', 'five', 'uturn', 'segment']) {
        await preset(key);
        assert.equal(await page.locator('#tmc-preview [data-arm] text').evaluateAll(
            text => text.some(t => /^[NEWSAB]$/.test(t.textContent))), false);
    }
    assert.equal(await page.locator('#tmc-directions button:visible').count(), 2);
    assert.equal(await page.locator('#tmc-inputs input').count(), 1);
    assert.equal(await page.locator('#tmc-preview [data-turn="0"]').count(), 0);
    await page.selectOption('#tmc-extra', 'project');
    await page.fill('#tmc-1-amprojectOut', '12');
    const segmentColors = () => page.locator('#tmc-preview [data-turn="180"] path').evaluateAll(
        paths => paths.map(path => path.getAttribute('stroke') || path.getAttribute('fill')));
    assert.deepEqual(await segmentColors(), ['#111', '#111']);
    await page.selectOption('#tmc-extra', 'none');
    assert.deepEqual(await segmentColors(), ['#111', '#111']);
    // Restore the base-only fixture for the empty-volume CSV validation below.
    await page.selectOption('#tmc-extra', 'project');
    assert.equal(await page.inputValue('#tmc-1-amprojectOut'), '12');
    await page.fill('#tmc-1-amprojectOut', '');
    assert.deepEqual(await segmentColors(), ['#111', '#111']);
    await page.selectOption('#tmc-extra', 'none');
    await page.fill('#tmc-angle', '90');
    await page.press('#tmc-1-am', 'Enter');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'tmc-9-am');
    await page.fill('#tmc-9-am', '0');
    await click('tmc-review');
    await click('tmc-large-zoom');
    assert.ok(await page.locator('#tmc-large div').evaluate(v => v.scrollWidth > v.clientWidth));
    await click('tmc-shrink');
    await click('tmc-save');
    const [first] = await state();
    assert.equal(first.geometry, 'segment');
    assert.equal(first.angle, 90);
    assert.equal(first.counts[3].am, 27);
    assert.equal(await page.locator('.tmc-bubble [data-turn="180"]').count(), 2);
    assert.deepEqual(await page.locator('.tmc-bubble [data-move] text').allTextContents(), ['135', '0']);
    console.log('PASS road and U-turn separation, roundabout, direction-free map, Enter and enlarged preview');

    await moveHandle(25, false);
    const [bigger] = await state();
    assert.ok(bigger.size > first.size);
    assert.deepEqual(bigger.point, first.point);
    assert.deepEqual(bigger.counts, first.counts);
    await page.keyboard.press('Control+z');
    assert.equal((await state())[0].size, first.size, 'undo must restore the pre-drag size in one step');
    assert.deepEqual(await state(), [first]);
    await page.keyboard.press('Control+y');
    assert.deepEqual(await state(), [bigger]);
    await moveHandle(-32, true);
    const [smaller] = await state();
    assert.ok(smaller.size < bigger.size);
    assert.deepEqual(smaller.point, first.point);
    await click('tmc-more');
    assert.equal((await state())[0].size, smaller.size + 20);
    await click('tmc-size-close');
    await page.reload();
    assert.equal((await state())[0].size, smaller.size + 20);
    console.log('PASS pointer and touch resizing, anchor, project reload, undo and redo');

    await tools();
    await page.locator('#survey-tmc summary').first().click();
    const download = page.waitForEvent('download');
    await click('tmc-csv');
    const table = (await readFile(await (await download).path(), 'utf8')).trim().split(/\r?\n/);
    assert.equal(table.length, 3);
    assert.ok(table.slice(1).every(row => row.includes('segment')));
    const before = await state();
    await paste(['id,from,to,am', '1,N,N,25']);
    assert.match(await page.innerText('#tmc-feedback'), /ตรง/);
    await paste(['id,from,to,am', '1,N,S,', '1,S,N,']);
    assert.ok(await page.isChecked('#tmc-import-keep'));
    await click('tmc-import-clear');
    assert.match(await page.innerText('#tmc-import-error'), /ไม่มีปริมาณ/);
    assert.ok(await page.isDisabled('#tmc-import-apply'));
    await click('tmc-import-cancel');
    assert.deepEqual(await state(), before);
    await paste(['id,lat,lng,geometry,from,to,am', '2,13.754,100.506,segment,N,S,148']);
    await click('tmc-import-apply');
    await page.waitForFunction(() => getEl('tmc-feedback').textContent.startsWith('นำเข้าแล้ว'));
    assert.equal((await state()).length, 2);
    await page.locator('#survey-tmc summary').nth(1).click();
    await page.selectOption('#balance-out', '1,2');
    await page.selectOption('#balance-in', '2,0');
    await click('balance-add');
    assert.match(await page.innerText('#balance-results'), /135 → 148/);
    await click('tmc-size-all');
    await page.fill('#tmc-scale', '280');
    assert.deepEqual((await state()).map(d => d.size), [280, 280]);
    await click('tmc-size-close');
    console.log('PASS segment-only CSV rows and balance totals, hidden data rollback and uniform sizing');

    await page.setViewportSize({ width: 375, height: 812 });
    const rows = [0, 1, 2].map(i => ({ ...first, id: i + 1, geometry: ['round', 'y', 'segment'][i],
        size: 320, angle: 0, point: { lat: 13.753 + i * .00015, lng: 100.506 }, offset: [210, -100] }));
    await page.evaluate(rows => { loadProject({ survey: { tmc: rows } }); recordHistory(); }, rows);
    const initial = await state();
    await tools();
    await click('tmc-pack');
    const arranged = await state();
    assert.deepEqual(arranged.map(d => d.point), initial.map(d => d.point));
    assert.ok(arranged.every(d => d.size >= 120 && d.size < 320));
    const overlap = await page.evaluate(() => {
        const rects = selector => [...document.querySelectorAll(selector)].map(node => node.getBoundingClientRect());
        const bubbles = rects('.tmc-bubble');
        const fixed = rects('#map-dock,#finder,#header-actions,#map .survey-legend,#map .leaflet-control-zoom');
        return bubbles.some((box, i) => box.left < 0 || box.top < 0 || box.right > innerWidth || box.bottom > innerHeight ||
            [...fixed, ...bubbles.slice(i + 1)].some(b => b.width && b.height &&
                box.left < b.right && box.right > b.left && box.top < b.bottom && box.bottom > b.top));
    });
    assert.equal(overlap, false);
    await page.screenshot({ path: out + '/tmc-packed-mobile.png' });
    await page.keyboard.press('Control+z');
    assert.deepEqual(await state(), initial);
    await page.keyboard.press('Control+y');
    assert.deepEqual(await state(), arranged);
    console.log('PASS packed mobile bubbles inside viewport, clear of controls, single undo and redo');

    await click('export-image-btn');
    await click('export-collapse');
    await page.selectOption('#export-paper', 'square');
    await click('export-collapse');
    await click('arrange-frame');
    assert.doesNotMatch(await page.innerText('#app-toast'), /พื้นที่ไม่พอ|นอกกรอบ/);
    assert.ok(await page.evaluate(() => {
        const frame = document.querySelector('#export-frame').getBoundingClientRect();
        const boxes = [...document.querySelectorAll('.tmc-bubble')].map(el => el.getBoundingClientRect());
        const overlay = [...document.querySelectorAll('#export-frame > *')].map(el => el.getBoundingClientRect());
        return boxes.length === 3 && boxes.every((a, i) => a.top > frame.top && a.left > frame.left &&
            a.bottom < frame.bottom && a.right < frame.right && ![...overlay, ...boxes.slice(i + 1)].some(b =>
                b.width && b.height && b.top < a.bottom && b.bottom > a.top && b.left < a.right && b.right > a.left));
    }));
    await click('export-cancel-btn');
    assert.deepEqual(await state(), arranged);
    await page.keyboard.press('Control+z');
    assert.deepEqual(await state(), initial);
    await page.keyboard.press('Control+y');
    assert.deepEqual(await state(), arranged);
    console.log('PASS compact square preview keeps three bubbles clear of other bubbles and decorations');

    await tools();
    await click('tmc-add');
    const under = await page.locator('.tmc-bubble').first().boundingBox();
    await page.touchscreen.tap(under.x + under.width / 2, under.y + under.height / 2);
    await click('tmc-save');
    assert.ok(await page.locator('#tmc-error').evaluate(el => {
        const r = el.getBoundingClientRect();
        return r.height > 0 && r.bottom <= document.querySelector('#tmc-save').getBoundingClientRect().top;
    }));
    for (const width of [375, 320]) {
        await page.setViewportSize({ width, height: 740 });
        await preset('segment');
        assert.ok(await page.evaluate(() => ['#tmc-editor', '.tmc-body', '#tmc-form footer'].every(selector => {
            const el = document.querySelector(selector);
            return el.scrollWidth <= el.clientWidth + 1;
        })));
    }
    await click('tmc-cancel');
    await page.click('#tmc-discard [value=discard]');
    await page.waitForSelector('#tmc-editor', { state: 'hidden' });
    assert.deepEqual(await state(), arranged);
    assert.deepEqual(errors, []);
    console.log('PASS mobile validation, narrow dialog and cancel without changes');
} finally {
    await browser.close();
}
