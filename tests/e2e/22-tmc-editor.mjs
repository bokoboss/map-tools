import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createHash } from 'node:crypto';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, hasTouch: true });
const out = process.env.OUT_DIR;
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.setDefaultTimeout(10000);
await page.route('https://tile.openstreetmap.org/**', route => route.fulfill({
    headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#dfe9ee"/></svg>'
}));
const click = id => page.click('#' + id);
const shot = name => page.screenshot({ path: out + '/' + name + '.png' });

const open = () => page.locator('#tmc-list button', { hasText: 'แก้ไข' }).first().click();
const state = () => page.evaluate(() => serializeProject().survey.tmc);
const closePrompt = value => page.click('#tmc-discard button[value=' + value + ']');
const sizes = async () => (await state()).map(row => row.size);
try {
    await page.goto(process.env.BASE_URL);
    await page.evaluate(() => document.fonts.ready);
    // Keep the original double-road layouts independent of the single-road
    // reference, which uses the same arrows with centreline clearance.
    const diagrams = await page.evaluate(() => {
        const all = { double: [], single: [] };
        for (const style of Object.keys(all)) for (const period of ['am', 'both']) {
            for (const extra of ['none', 'project']) for (const angle of [0, 35, -45]) {
                const counts = Array.from({ length: 16 }, (_, i) =>
                    ({ am: 113 + i, pm: 408 + i, amprojectIn: 21, pmprojectOut: 24 }));
                tmc.restore([{ id: 1, name: 'สี่แยกมาตรฐาน', point: map.getCenter(), offset: [210,0],
                    size: 452, geometry: 'standard', style, period, extra, angle, counts }]);
                tmc.setVisible(true);
                const svg = document.querySelector('.tmc-art svg');
                if (svg.querySelectorAll('[data-move]').length !== 16) throw Error('Missing movements');
                all[style].push(svg.outerHTML);
            }
        }
        return all;
    });
    const digest = svgs => createHash('sha256').update(JSON.stringify(svgs)).digest('hex');
    assert.equal(digest(diagrams.double), '3154fab2edfe67672c15107d598e45baae939dead87e56ae4e085f53e1f2b167');
    assert.equal(digest(diagrams.single), '7608e06b2619cca374c60088acd5cdde0744e893a9d5fba1d04b3eeb869fc08d');
    console.log('PASS 24 standard SVGs match the verified base-first layouts, including geometry and black arrows');

    await page.evaluate(() => {
        const counts = Array.from({ length: 16 }, (_, i) => i === 1 ? { am: 125 } : i === 9 ? { am: 80 } : {});
        loadProject({ survey: { tmc: [160, 320].map((size, i) => ({
            id: i + 1, point: map.getCenter(), offset: [i ? 255 : -200, 0], size, geometry: 'segment', counts
        })) } });
        recordHistory();
        autosaveNow();
    });
    const initial = await state();
    await click('survey-tools-btn');
    await click('survey-more');
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'survey-more');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    assert.ok(await page.isVisible('#survey-gis'));
    assert.equal(await page.getAttribute('#survey-more', 'aria-expanded'), 'false');
    await click('survey-close');
    await click('survey-tools-btn');
    assert.ok(await page.isVisible('#survey-gis'));
    await page.evaluate(() => getEl('tab-views').click());
    assert.ok(await page.isVisible('#survey-views'));
    await click('tab-tmc');
    await shot('survey-desktop');
    console.log('PASS secondary tools by keyboard, direct shortcut, remembered tab and primary TMC');

    await open();
    await page.locator('#tmc-1-am').selectText();
    await page.locator('#tmc-1-am').pressSequentially('1000000');
    await page.fill('#tmc-angle', '15');
    assert.equal(await page.inputValue('#tmc-1-am'), '1000000');
    assert.equal(await page.inputValue('#tmc-angle'), '15');
    assert.match(await page.innerText('#tmc-error'), /เหนือ.*เช้า.*999,999/);
    assert.deepEqual(await page.locator('#tmc-preview [data-move] text').allTextContents(), ['125', '80']);
    for (const [key, value, original] of [['extra','project','none'], ['period','both','am'], ['missing','six','segment']]) {
        await page.selectOption('#tmc-' + key, value);
        assert.equal(await page.inputValue('#tmc-' + key), original);
    }
    await page.locator('#tmc-directions button').nth(2).click();
    await click('tmc-save');
    assert.equal(await page.inputValue('#tmc-1-am'), '1000000');
    assert.deepEqual(await state(), initial);
    await shot('tmc-invalid');
    await page.fill('#tmc-1-am', '0');
    await page.fill('#tmc-angle', '20');
    assert.equal(await page.inputValue('#tmc-1-am'), '0');
    await page.fill('#tmc-1-am', '');
    await page.fill('#tmc-angle', '15');
    assert.equal(await page.inputValue('#tmc-1-am'), '');
    await page.fill('#tmc-1-am', '0');
    await click('tmc-save');
    const edited = await state();
    assert.deepEqual([edited.find(d => d.id === 1).counts[1].am, edited.find(d => d.id === 1).counts[9].am], [0, 80]);
    await page.keyboard.press('Control+z');
    assert.deepEqual(await state(), initial);
    console.log('PASS invalid 1000000 survives 15° rotation, 125 and 80 stay intact, zero differs from blank');

    await click('survey-tools-btn');
    await click('tab-tmc');
    await open();
    await page.fill('#tmc-name', 'ชั่วคราว');
    await page.fill('#tmc-name', '');
    await page.locator('#tmc-directions button').nth(2).click();
    await click('tmc-close');
    assert.equal(await page.isVisible('#tmc-editor'), false);
    await open();
    await page.fill('#tmc-1-am', 'abc');
    await click('tmc-close');
    await closePrompt('stay');
    assert.equal(await page.inputValue('#tmc-1-am'), 'abc');
    await page.fill('#tmc-1-am', '333');
    await click('tmc-review');
    await page.keyboard.press('Escape');
    assert.ok(!await page.isVisible('#tmc-large') && !await page.isVisible('#tmc-discard'));
    await page.keyboard.press('Escape');
    await closePrompt('stay');
    await click('tmc-cancel');
    await closePrompt('stay');
    await page.goBack();
    await closePrompt('stay');
    assert.equal(await page.inputValue('#tmc-1-am'), '333');
    await page.goBack();
    await closePrompt('discard');
    await page.waitForSelector('#tmc-editor', { state: 'hidden' });
    assert.deepEqual(await state(), initial);
    console.log('PASS dirty guard on close, Esc, cancel and browser Back, nested preview and reverted edits');

    await click('tmc-size-all');
    await click('tmc-relative');
    await click('tmc-more');
    assert.deepEqual(await sizes(), [176, 352]);
    assert.deepEqual((await state()).map(r => r.point), initial.map(r => r.point));
    await page.keyboard.press('Control+z');
    assert.deepEqual(await state(), initial);
    await page.keyboard.press('Control+y');
    assert.deepEqual(await sizes(), [176, 352]);
    await page.setViewportSize({ width: 320, height: 640 });
    await page.tap('#survey-tools-btn');
    await page.tap('#tab-tmc');
    await page.tap('#tmc-size-all');
    await page.tap('#tmc-relative');
    await page.tap('#tmc-less');
    assert.deepEqual(await sizes(), [158, 317]);
    await page.tap('#tmc-equal');
    await page.fill('#tmc-scale', '240');
    assert.deepEqual(await sizes(), [240, 240]);
    await click('tmc-size-close');
    console.log('PASS independent percentage sizing, touch uniform mode, undo, redo and anchor stability');

    await page.tap('#survey-tools-btn');
    await page.tap('#survey-more');
    await shot('survey-more-mobile');
    await page.tap('#tab-tmc');
    await open();
    await page.selectOption('#tmc-missing', 'six');
    await page.selectOption('#tmc-period', 'both');
    await page.selectOption('#tmc-extra', 'project');
    await page.locator('#tmc-directions button').nth(5).tap();
    const inputs = page.locator('#tmc-inputs input:enabled');
    assert.equal(await inputs.count(), 36);
    await inputs.first().fill('0');
    await inputs.last().fill('12');
    assert.match(await page.innerText('#tmc-progress'), /2\/36/);
    for (const [width, height] of [[320,640], [375,812], [844,390]]) {
        await page.setViewportSize({ width, height });
        await inputs.last().focus();
        await page.locator('.tmc-body').evaluate(el => { el.scrollTop = el.scrollHeight; });
        assert.ok(await page.evaluate(() => {
            const body = document.querySelector('.tmc-body');
            const mini = getEl('tmc-mini').getBoundingClientRect();
            const leg = getEl('tmc-directions').querySelector('[aria-pressed=true]').textContent;
            const last = [...getEl('tmc-inputs').querySelectorAll('input')].at(-1).getBoundingClientRect();
            return mini.width >= 44 && mini.top >= 0 && mini.bottom <= body.getBoundingClientRect().top &&
                getEl('tmc-progress').textContent.includes(leg) && body.scrollTop > 0 &&
                last.bottom <= getEl('tmc-save').getBoundingClientRect().top && last.top >= body.getBoundingClientRect().top &&
                [body, getEl('tmc-form'), getEl('tmc-inputs')].every(el => el.scrollWidth <= el.clientWidth + 1);
        }), 'sticky mini and editable last row at ' + width);
        await shot('tmc-six-' + width);
        await page.tap('#tmc-mini');
        await page.tap('#tmc-large-zoom');
        await page.tap('#tmc-shrink');
        assert.equal(await inputs.last().inputValue(), '12');
    }
    await page.tap('#tmc-cancel');
    await closePrompt('discard');
    assert.deepEqual(errors, []);
    console.log('PASS 36 fields per leg, progress, anchored miniature and 2× preview on narrow and landscape displays');
} finally {
    await browser.close();
}
