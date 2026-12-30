import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 920 } });
page.setDefaultTimeout(9000);
const errors = [];
page.on('pageerror', e => errors.push(e.message));
// The solid basemap makes the diagram colours and leader measurable in both PNG paths.
await page.route('https://tile.openstreetmap.org/**', route => route.fulfill({
    contentType: 'image/svg+xml', headers: { 'Access-Control-Allow-Origin': '*' },
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#dfebee"/></svg>'
}));
const state = () => page.evaluate(() => serializeProject().survey.tmc);
const bubble = page.locator('.tmc-bubble').first();
const click = id => page.click('#' + id);
async function begin(x, y) {
    await click('survey-tools-btn');
    await click('tab-tmc');
    await click('tmc-add');
    await page.mouse.click(x, y);
    await page.waitForSelector('#tmc-editor');
}
async function drag(dx, dy) {
    const box = await bubble.boundingBox(), x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 8 });
    await page.mouse.up();
    assert.equal(await page.isVisible('#tmc-editor'), false);
}

const blue = 'rgb(21, 84, 187)', red = 'rgb(191, 37, 50)';
const green = 'rgb(4, 120, 87)', purple = 'rgb(126, 34, 206)';
const suffixes = parent => page.locator(parent + ' tspan').evaluateAll(nodes =>
    nodes.map(el => [el.textContent, getComputedStyle(el).fill]));
const colors = selector => page.locator(selector).evaluateAll(nodes => nodes.map(el => getComputedStyle(el).color));
async function checkBlackArrow(selector) {
    const black = 'rgb(17, 17, 17)';
    const actual = await page.locator(selector + ' path').evaluateAll(paths =>
        paths.map(path => getComputedStyle(path)[path.hasAttribute('stroke') ? 'stroke' : 'fill']));
    assert.deepEqual(actual, [black, black], selector);
}
async function checkEditorColors(extra, incoming, outgoing) {
    for (const time of ['am', 'pm']) {
        assert.deepEqual(await colors('#tmc-1-' + time + extra + 'In'), [incoming]);
        assert.deepEqual(await colors('#tmc-1-' + time + extra + 'Out'), [outgoing]);
    }
    assert.deepEqual(await colors('#tmc-inputs thead th:nth-child(n+3)'), [incoming, outgoing, incoming, outgoing]);
    assert.deepEqual(await colors('#tmc-key b'), [incoming, outgoing]);
}

async function checkExport(paper) {
    const before = await state();
    await click('export-image-btn');
    await page.selectOption('#export-paper', paper);
    if (paper !== 'screen') await page.selectOption('#export-dpi', '150');
    const frame = await page.locator(paper === 'screen' ? '#map' : '#export-frame').boundingBox();
    // Sample the shaft and tip separately from the coloured volume suffixes.
    const arrow = await bubble.locator('[data-move="0-1"] path').evaluateAll(paths =>
        paths.map(path => {
            const { x, y, width, height } = path.getBoundingClientRect();
            return [x + width / 2, y + height / 2];
        }));
    const [download] = await Promise.all([
        page.waitForEvent('download', { timeout: 45000 }), click('export-run-btn')
    ]);
    const file = process.env.OUT_DIR + '/tmc-' + paper + '.png';
    await download.saveAs(file);
    await page.waitForSelector('#export-panel', { state: 'hidden' });
    assert.deepEqual(await state(), before);
    const image = (await readFile(file)).toString('base64');
    const result = await page.evaluate(async ({ image, frame, arrow }) => {
        const img = new Image();
        img.src = 'data:image/png;base64,' + image;
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);
        const scale = img.width / frame.width;
        const { point, offset: [dx, dy] } = serializeProject().survey.tmc[0];
        const { x, y } = map.latLngToContainerPoint(point);
        const pixels = (cx, cy, r) => ctx.getImageData((cx - r - frame.x) * scale, (cy - r - frame.y) * scale, 2 * r * scale, 2 * r * scale).data;
        const isNavy = (data, i) => data[i] < 50 && data[i + 1] < 80 && data[i + 2] < 100;
        const hasNavy = data => data.some((_, i) => i % 4 === 0 && isNavy(data, i));
        const colors = pixels(x + dx, y + dy, 145);
        const hasColor = (data, rgb) => data.some((_, i) =>
            i % 4 === 0 && rgb.every((value, j) => Math.abs(data[i + j] - value) < 42));
        return {
            shaft: hasColor(pixels(...arrow[0], 2), [17, 17, 17]),
            tip: hasColor(pixels(...arrow[1], 2), [17, 17, 17]),
            target: hasNavy(pixels(x, y, 13)), line: hasNavy(pixels(x + dx * .2, y + dy * .2, 7)),
            red: colors.some((r, i) => i % 4 === 0 && r > 150 && colors[i + 1] < 100 && colors[i + 2] < 110),
            blue: colors.some((r, i) => i % 4 === 0 && r < 90 && colors[i + 1] < 135 && colors[i + 2] > 150)
        };
    }, { image, frame, arrow });
    assert.deepEqual(result, { target: true, line: true, red: true, blue: true, shaft: true, tip: true });
    console.log('PASS TMC ' + paper + ' export has target, leader, black arrow and coloured volume suffixes');
}

try {
    await page.goto(process.env.BASE_URL);
    await begin(760, 620);
    await page.fill('#tmc-name', 'แยก <ทดสอบ>');
    await click('tmc-save');
    assert.match(await page.innerText('#tmc-error'), /อย่างน้อย/);
    await page.selectOption('#tmc-period', 'both');
    await page.fill('#tmc-1-am', '1,360');
    await page.fill('#tmc-1-pm', '1520');
    await page.fill('#tmc-2-am', '-2');
    await click('tmc-save');
    assert.ok(await page.isVisible('#tmc-editor'));
    await page.fill('#tmc-2-am', '0');
    assert.equal(await page.textContent('#tmc-preview [data-move="0-1"] text'), '1,360 (1,520)');
    await checkBlackArrow('#tmc-preview [data-move="0-1"]');
    assert.equal(await page.innerText('#tmc-key'), 'เช้า (เย็น)');
    await page.selectOption('#tmc-extra', 'project');
    await page.fill('#tmc-1-amprojectIn', '125');
    await page.fill('#tmc-1-amprojectOut', '0');
    await checkBlackArrow('#tmc-preview [data-move="0-1"].is-current');
    await checkBlackArrow('#tmc-inputs table:first-child tbody tr:nth-child(2)');
    await page.fill('#tmc-1-amprojectOut', '42');
    await page.fill('#tmc-1-pmprojectOut', '81');
    await page.focus('#tmc-1-am');
    await checkBlackArrow('#tmc-preview [data-move="0-1"].is-current');
    await checkBlackArrow('#tmc-inputs table:first-child tbody tr:nth-child(2)');
    const projectColors = [['+125', blue], ['+42', red], ['+81', red]];
    await checkEditorColors('project', blue, red);
    assert.deepEqual(await suffixes('#tmc-preview'), projectColors);
    await page.selectOption('#tmc-extra', 'construction');
    assert.equal(await page.inputValue('#tmc-1-amconstructionIn'), '');
    await page.fill('#tmc-1-amconstructionIn', '8');
    await page.fill('#tmc-1-pmconstructionOut', '16');
    await checkEditorColors('construction', blue, red);
    await checkBlackArrow('#tmc-inputs table:first-child tbody tr:nth-child(2)');
    await checkBlackArrow('#tmc-inputs table:last-child tbody tr:nth-child(2)');
    await checkBlackArrow('#tmc-preview [data-move="0-1"]');
    await page.selectOption('#tmc-period', 'pm');
    await checkBlackArrow('#tmc-preview [data-move="0-1"]');
    await click('tmc-review');
    await checkBlackArrow('#tmc-large [data-move="0-1"]');
    await click('tmc-shrink');
    await page.selectOption('#tmc-period', 'both');
    console.log('PASS black arrows for base, zero, single flow and mixed periods, focused row and enlarged preview');
    assert.deepEqual(await suffixes('#tmc-preview'), [['+8', blue], ['+16', red]]);
    await page.selectOption('#tmc-extra', 'project');
    assert.equal(await page.inputValue('#tmc-1-amprojectIn'), '125');
    await page.locator('#tmc-directions button').nth(2).click();
    await page.fill('#tmc-11-pm', '32');
    await click('tmc-save');
    await bubble.waitFor();
    assert.equal(await bubble.locator('[data-move]').count(), 3);
    assert.deepEqual(await bubble.locator('[data-move="0-1"] text').allTextContents(), ['1,360 +125 +42', '(1,520 +81)']);
    assert.equal(await bubble.locator('[data-move="0-2"] text').textContent(), '0 (–)');
    assert.equal(await bubble.locator('[data-move="2-3"] text').textContent(), '– (32)');
    assert.match(await page.innerText('.tmc-legend'), /รถโครงการ/);
    console.log('PASS periods, turn directions, zero, blank, validation and independent project/construction counts');

    assert.deepEqual(await suffixes('.tmc-bubble'), projectColors);
    assert.deepEqual(await colors('.tmc-legend div b'), [blue, red]);
    console.log('PASS TMC defaults, entry blue and exit red for both periods and volume types');

    const [first] = await state();
    await drag(-45, 95);
    const [moved] = await state();
    assert.deepEqual(moved.point, first.point);
    assert.deepEqual(moved.offset, [first.offset[0] - 45, first.offset[1] + 95]);
    await page.keyboard.press('Control+z');
    assert.deepEqual(await state(), [first]);
    await page.keyboard.press('Control+y');
    assert.deepEqual(await state(), [moved]);
    await page.evaluate(() => { autosaveNow(); map.setZoom(map.getZoom() + 1, { animate: false }); });
    assert.deepEqual(await state(), [moved]);
    await page.reload();
    await bubble.waitFor();
    assert.deepEqual(await state(), [moved]);
    console.log('PASS drag moves only the diagram, undo/redo, zoom and TMC-only autosave');
    await checkExport('a3l');
    await checkExport('screen');

    await bubble.click();
    await page.selectOption('#tmc-style', 'single');
    await page.selectOption('#tmc-missing', '0');
    assert.ok(await page.locator('#tmc-directions button').first().isDisabled());
    assert.ok(await page.locator('#tmc-6-am').isDisabled());
    await page.selectOption('#tmc-missing', '-1');
    await page.selectOption('#tmc-extra', 'construction');
    await page.selectOption('#tmc-period', 'am');
    await click('tmc-save');
    assert.equal((await state())[0].style, 'single');
    assert.equal(await bubble.locator('[data-move="0-1"] text').textContent(), '1,360 +8');
    await begin(840, 290);
    await page.fill('#tmc-name', 'อีกแยก');
    await page.fill('#tmc-0-am', '120');
    await page.fill('#tmc-0-amconstructionOut', '54');
    await click('tmc-save');
    const both = await state();
    assert.equal(both.length, 2);
    await click('survey-tools-btn');
    await page.locator('#tmc-colors summary').click();
    await page.fill('#tmc-in-color', '#047857');
    await page.fill('#tmc-out-color', '#7e22ce');
    const custom = [['+8', green], ['+54', purple]];
    assert.deepEqual(await suffixes('.tmc-bubble'), custom);
    assert.deepEqual(await colors('.tmc-legend div b'), [green, purple]);
    assert.deepEqual(await colors('#tmc-color-sample b'), [green, purple]);
    await checkBlackArrow('.tmc-bubble [data-move="0-1"]');
    await checkBlackArrow('.tmc-bubble [data-move="0-0"]');
    assert.deepEqual(await state(), both);
    await click('tmc-colors-reset');
    await checkBlackArrow('.tmc-bubble [data-move="0-1"]');
    await checkBlackArrow('.tmc-bubble [data-move="0-0"]');
    assert.deepEqual(await suffixes('.tmc-bubble'), [['+8', blue], ['+54', red]]);
    await page.keyboard.press('Control+z');
    assert.deepEqual(await suffixes('.tmc-bubble'), custom);
    await page.keyboard.press('Control+y');
    assert.equal(await page.inputValue('#tmc-in-color'), '#1554bb');
    await page.keyboard.press('Control+z');
    assert.deepEqual(await suffixes('.tmc-bubble'), custom);
    console.log('PASS one project palette updates both intersections, reset and undo/redo preserve counts');

    await click('tab-display');
    await page.uncheck('#visible-tmc');
    assert.equal(await page.locator('.tmc-bubble, .tmc-leader, .tmc-legend').count(), 0);
    await page.check('#visible-tmc');
    await click('survey-close');
    assert.deepEqual(await state(), both);
    const exported = await page.evaluate(() => JSON.stringify(serializeProject()));
    await page.evaluate(() => loadProject({ markers: [], shapes: [] }));
    assert.equal(await page.inputValue('#tmc-in-color'), '#1554bb');
    assert.equal(await page.inputValue('#tmc-out-color'), '#bf2532');
    assert.equal(await page.locator('.tmc-bubble').count(), 0);
    await page.setInputFiles('#file-input', { name: 'tmc.json', mimeType: 'application/json', buffer: Buffer.from(exported) });
    await page.waitForFunction(() => document.querySelectorAll('.tmc-bubble').length === 2);
    assert.deepEqual(await state(), both);
    assert.deepEqual(await suffixes('.tmc-bubble'), custom);
    await checkBlackArrow('.tmc-bubble [data-move="0-1"]');
    await checkBlackArrow('.tmc-bubble [data-move="0-0"]');
    console.log('PASS independent diagrams, three-arm restrictions, visibility and JSON round trip');

    await page.setViewportSize({ width: 375, height: 812 });
    await click('survey-tools-btn');
    await click('tab-tmc');
    await page.locator('#tmc-list button', { hasText: 'แก้ไข' }).first().click();
    await page.selectOption('#tmc-period', 'both');
    await checkEditorColors('construction', green, purple);
    await checkBlackArrow('#tmc-preview [data-move="0-1"]');
    await checkBlackArrow('#tmc-inputs table:first-child tbody tr:nth-child(2)');
    await checkBlackArrow('#tmc-inputs table:last-child tbody tr:nth-child(2)');
    assert.deepEqual(await suffixes('#tmc-preview'), [['+8', green], ['+16', purple]]);
    assert.ok(await page.evaluate(() => [...document.querySelectorAll('#tmc-editor,.tmc-body,#tmc-inputs')].every(el => el.scrollWidth <= el.clientWidth + 1)));
    await page.keyboard.press('Escape');
    await page.click('#tmc-discard [value=discard]');
    await page.waitForSelector('#tmc-editor', { state: 'hidden' });
    assert.deepEqual(await state(), both);
    await page.locator('#tmc-list button', { hasText: 'แก้ไข' }).first().click();
    await click('tmc-delete');
    await page.keyboard.press('Escape');
    assert.ok(await page.isVisible('#tmc-editor'));
    assert.deepEqual(await state(), both);
    await click('tmc-delete');
    await page.click('#action-confirm [value=accept]');
    await page.waitForSelector('#tmc-editor', { state: 'hidden' });
    assert.equal((await state()).length, 1);
    await page.keyboard.press('Control+z');
    assert.deepEqual(await state(), both);
    console.log('PASS mobile layout, draft cancellation, delete and undo');

    await click('survey-close');
    await page.setViewportSize({ width: 1280, height: 920 });
    await click('file-menu-btn');
    await click('delete-all-btn');
    assert.match(await page.innerText('#delete-all-message'), /TMC 2/);
    await click('confirm-delete-all-btn');
    assert.deepEqual(await state(), []);
    await page.keyboard.press('Control+z');
    assert.deepEqual(await state(), both);
    console.log('PASS clear and restore a project with only TMC diagrams');
    await page.evaluate(() => {
        const item = serializeProject().survey.tmc[0];
        for (const angle of [-45, 0, 45]) {
            for (const [period, extra] of [['am', 'none'], ['both', 'none'], ['both', 'project']]) {
                for (const n of [1, 2, 3, 4]) {
                    const counts = Array.from({ length: 16 }, (_, i) => i % 4 < n ?
                        { am: 1360, pm: 1520, amprojectIn: 12, pmprojectOut: 8 } : {});
                    const diagram = { ...item, period, counts, angle, extra };
                    loadProject({ survey: { tmc: [{ ...diagram, style: 'single' }] } });
                    const movements = document.querySelectorAll('.tmc-bubble [data-move]');
                    if (movements.length !== n * 4) throw Error('Missing movement');
                    const arrows = new Map();
                    for (const node of movements) {
                        // Compare the stroke, tip and scale independently of lane placement and label width.
                        arrows.set(node.dataset.move, node.firstElementChild);
                        // Local approach coordinates before rotation: x=0 is the road, y=0 the crossing.
                        const { x, y, width } = node.getBBox();
                        const { e, f } = node.transform.baseVal.getItem(0).matrix;
                        if (e + x + width > -3 || f + y < 3) throw Error('Movement crosses a road: ' + node.dataset.move);
                    }
                    loadProject({ survey: { tmc: [{ ...diagram, style: 'double' }] } });
                    // All four arms have equal width here. The first horizontal edge is at -halfWidth.
                    const road = document.querySelector('.tmc-bubble path').getAttribute('d');
                    const halfWidth = Math.abs(Number(road.match(/^M[\d.]+ (-[\d.]+)H/)[1]));
                    const mouth = halfWidth + 10;
                    for (const node of document.querySelectorAll('.tmc-bubble [data-move]')) {
                        if (!node.firstElementChild.isEqualNode(arrows.get(node.dataset.move))) {
                            throw Error('Arrow differs between road styles: ' + node.dataset.move);
                        }
                        const { x, y, width } = node.getBBox();
                        const { e, f } = node.transform.baseVal.getItem(0).matrix;
                        if (e + x < -halfWidth || e + x + width > halfWidth || f + y < mouth + 6) {
                            throw Error('Movement outside the approach: ' + node.dataset.move);
                        }
                    }
                }
            }
        }
    });
    console.log('PASS single-line labels and arrows stay left of the road on every approach');
    console.log('PASS all four movements use identical arrows on single and double roads');
    assert.deepEqual(errors, []);
    console.log('PASS double-line labels fit and arrows stop before the mouth');
} finally {
    await browser.close();
}
