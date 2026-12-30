import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1360, height: 940 }, hasTouch: true });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.setDefaultTimeout(12500);
page.setDefaultNavigationTimeout(45000);
await page.route('https://tile.openstreetmap.org/**', r => r.fulfill({
    headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"/>'
}));
const click = id => page.click('#' + id);
const start = async () => {
    await click('survey-tools-btn');
    await click('tab-tmc');
    await click('tmc-align');
};
const toggle = id => page.tap('#align-items button[value="' + id + '"]');
const state = () => page.evaluate(() => tmc.serialize());
const centers = () => page.evaluate(() => tmc.serialize().map(row => map.latLngToContainerPoint(row.point).add(row.offset)));
const apply = async mode => { await page.selectOption('#align-mode', mode); await click('align-apply'); };
const shot = name => page.screenshot({ path: process.env.OUT_DIR + '/' + name + '.png' });
try {
    await page.goto(process.env.BASE_URL);
    await page.evaluate(() => {
        const tmc = [200, 530, 1060].map((x, i) => ({ id: i + 1, point: map.containerPointToLatLng([x, 565]),
            size: 140 + 20 * i, name: 'แยก ' + i, offset: [0, -220 + i * 20], counts: [{ am: 32 }] }));
        loadProject({ survey: { tmc } });
        recordHistory();
        autosaveNow();
    });
    const initial = await state();
    await start();
    await page.locator('.tmc-bubble').first().tap();
    await toggle(2);
    await apply('y');
    let points = await centers();
    assert.equal(points[0].y, points[1].y);
    assert.notEqual(points[1].y, points[2].y);
    await toggle(3);
    await apply('space-x');
    points = await centers();
    assert.ok(Math.abs(points[1].x - points[0].x - 150 - (points[2].x - points[1].x - 170)) <= 1);
    await apply('top');
    points = await centers();
    assert.equal(points[0].y - 70, points[2].y - 90);
    await page.fill('#align-size', '190');
    await click('align-equal');
    assert.deepEqual((await state()).map(row => row.size), [190, 190, 190]);
    assert.deepEqual((await state()).map(row => row.point), initial.map(row => row.point));
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => tmc.serialize()[0]?.size === 140);
    assert.deepEqual((await state()).map(row => row.size), [140, 160, 180]);
    console.log('PASS subset selection, uneven diameters, equal gaps, edge alignment and undo without moving survey points');

    await start();
    await toggle(1);
    await click('align-lock');
    const locked = (await state())[0];
    assert.ok(locked.layoutLocked);
    assert.equal(await page.locator('.tmc-locked .tmc-handle').isVisible(), false);
    const p = (await centers())[1], y = (await centers())[0].y;
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    await page.mouse.move(p.x + 34, y + 4, { steps: 8 });
    await page.waitForSelector('#align-guide-y');
    await shot('align-snap');
    await page.mouse.up();
    assert.equal((await centers())[1].y, y);
    assert.ok(!await page.isVisible('#align-guide-y'));
    await click('align-done');
    const snapshot = () => page.evaluate(() => {
        recordHistory();
        autosaveNow();
        return [historyIndex, localStorage.getItem(AUTOSAVE_KEY)];
    });
    const beforeFrame = await snapshot();
    await click('export-image-btn');
    await click('export-cancel-btn');
    assert.deepEqual(await snapshot(), beforeFrame, 'restoring a locked marker should not create an extra undo');
    await click('survey-tools-btn');
    await click('tab-tmc');
    await page.locator('#survey-tmc summary').first().click();
    await page.fill('#tmc-source', 'id,from,to,am,size\n1,N,S,65,400');
    await click('tmc-import');
    await page.waitForFunction(() => getEl('tmc-feedback').textContent.includes('ปลดล็อกวง'));
    assert.deepEqual((await state())[0], locked);
    await click('survey-close');
    console.log('PASS lock survives spreadsheet sizing and frame close without phantom history or autosave');
    await page.locator('.tmc-locked').click();
    assert.ok(await page.isDisabled('#tmc-size'));
    await click('tmc-close');
    // Closing the editor navigates back one entry. Let that finish before reloading.
    await page.waitForFunction(() => !getEl('tmc-editor').open && !history.state?.tmcEditor);
    await page.evaluate(() => {
        mapLayout.lockManual = false;
        arrangeSurvey(false, true);
        autosaveNow();
    });
    assert.deepEqual((await state())[0], locked);
    await page.reload();
    await page.waitForFunction(() => tmc.count === 3);
    assert.deepEqual((await state())[0], locked);
    console.log('PASS magnetic guide on drag, hard lock independent of automatic layout settings and autosave');

    await click('export-image-btn');
    await click('frame-align');
    await click('align-all');
    await page.fill('#align-size', '160');
    await click('align-equal');
    assert.deepEqual((await state()).map(r => r.size), [140, 160, 160]);
    await click('align-unlock');
    assert.equal((await state())[0].layoutLocked, undefined);
    await click('align-done');
    await click('export-cancel-btn');
    assert.deepEqual((await state())[0], locked);
    await click('export-image-btn');
    await click('frame-align');
    await toggle(1);
    await click('align-unlock');
    await click('align-done');
    await click('apply-layout');
    await click('export-cancel-btn');
    assert.equal((await state())[0].layoutLocked, undefined);
    assert.ok(await page.locator('.tmc-bubble').first().evaluate(el => el.classList.contains('leaflet-marker-draggable')));
    console.log('PASS export layout isolated until explicit apply and unlock restores dragging');

    await page.setViewportSize({ width: 360, height: 740 });
    await start();
    await page.tap('#align-all');
    await shot('align-touch');
    assert.ok(await page.locator('#align-panel').evaluate(p => p.scrollWidth <= p.clientWidth + 1));
    assert.deepEqual(errors, []);
    console.log('PASS touch selection and mobile panel width');
} finally {
    await browser.close();
}
