import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1360, height: 940 }, hasTouch: true });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.setDefaultTimeout(10000);
await page.route('https://tile.openstreetmap.org/**', route => route.fulfill({
    headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"/>'
}));
const out = process.env.OUT_DIR;
const click = id => page.click('#' + id);
const choose = (field, value) => page.selectOption('#comparison-' + field, String(value));
const shot = name => page.screenshot({ path: out + '/comparison-' + name + '.png' });
const state = () => page.evaluate(() => ({
    survey: serializeProject().survey, historyIndex, saved: localStorage.getItem(AUTOSAVE_KEY),
    zoom: map.getZoom(), diagram: document.querySelector('.tmc-art svg')?.outerHTML
}));
const chart = i => page.locator('#comparison-charts figure').nth(i);
const values = (move, i = 2) => chart(i).locator('[data-move="' + move + '"] text').allTextContents();
const direction = code => page.locator('#comparison-rows tr').filter({ hasText: code }).locator('td').allTextContents();
const cases = async () => {
    if (!await page.isVisible('#survey-tools')) await click('survey-tools-btn');
    if (await page.isVisible('#survey-cases')) return;
    await click('survey-more');
    await click('tab-cases');
};
try {
    await page.goto(process.env.BASE_URL);
    await page.evaluate(() => document.fonts.ready);
    await cases();
    await click('case-compare');
    assert.match(await page.innerText('#case-error'), /อย่างน้อยสอง/);
    await page.evaluate(() => {
        const point = map.getCenter();
        function records(year) {
            const counts = [210, 1000, 0, 0, 170, 885, 145, 0, 205, 800, 133, 8, 262, 760, 92, 0].map((am, i) =>
                ({ am: am ? am + (i % 3 - 1) * year + year * 15 : 0, pm: 422 + 2 * i + year }));
            counts[1] = { am: 1000 + year * 100, pm: 120 - year * 60, amprojectIn: 3000 * year };
            counts[2] = { am: year * 17 };
            counts[3] = { am: 0 };
            counts[9] = { am: 800 - year * 160, pm: 220 };
            if (year === 0) delete counts[5].am;
            else delete counts[6].am;
            const road = { id: 7, point, name: 'แยกตัวอย่าง', period: 'both', counts, angle: 12, extra: 'project' };
            const six = Array.from({ length: 36 }, () => ({}));
            six[34] = { am: 200 + year * 10 };
            return [road, { ...road, id: 8, geometry: 'segment' },
                ...(year ? [] : [{ ...road, id: 9 }]),
                { ...road, id: 10, geometry: 'six', counts: six, angles: [5, 66, 180, 300, 120, 240] },
                { ...road, id: 11, point: { lat: point.lat + .01 * year, lng: point.lng } },
                { ...road, id: 12, missing: year ? 1 : -1 },
                { ...road, id: 13, angles: [year * 10] },
                { ...road, id: 14, counts: [{ am: year ? 0 : undefined, pm: 1 }] }];
        }
        loadProject({ survey: { active: 'ปัจจุบัน', tmc: records(0), scenarios: [
            { name: 'ปัจจุบัน' }, { name: 'ปีเปิดโครงการ', state: { tmc: records(1) } },
            { name: 'ปีอนาคต', state: { tmc: records(2) } }
        ] } });
        recordHistory();
        autosaveNow();
    });
    await cases();
    const original = await state();
    const centre = await page.evaluate(() => map.getCenter());
    await click('case-compare');
    assert.equal(await page.inputValue('#comparison-before'), 'ปัจจุบัน');
    assert.equal(await page.inputValue('#comparison-after'), 'ปีเปิดโครงการ');
    assert.deepEqual(await values('0-1', 0), ['1,000']);
    assert.deepEqual(await values('0-1', 1), ['1,100']);
    assert.deepEqual(await values('0-1'), ['+100', '(+10%)']);
    assert.deepEqual(await values('2-1'), ['-160', '(-20%)']);
    assert.deepEqual(await direction('N → S'), ['1,000', '1,100', '+100', '+10%']);
    assert.deepEqual(await direction('N → W'), ['0', '17', '+17', '–']);
    assert.deepEqual(await direction('N → N'), ['0', '0', '0', '–']);
    assert.deepEqual(await direction('E → W'), ['ว่าง', '901', '–', '–']);
    assert.deepEqual(await values('1-1'), []);
    assert.equal(await page.locator('#comparison-rows tr').count(), 16);
    assert.match(await page.innerText('#comparison-status'), /เทียบได้ 14 จาก 16/);
    await shot('desktop');
    console.log('PASS signed directional changes, base-only counts, true zeros, missing data and zero denominators');

    const [download] = await Promise.all([page.waitForEvent('download'), click('comparison-png')]);
    const file = out + '/comparison.png';
    await download.saveAs(file);
    const data = await readFile(file);
    assert.deepEqual([data.readUInt32BE(16), data.readUInt32BE(20)], [3000, 1650]);
    assert.ok(await page.evaluate(async png => {
        const img = new Image();
        img.src = 'data:image/png;base64,' + png;
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = 1500;
        canvas.height = 825;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        for (const x of [260, 750, 1240]) {
            const pixels = ctx.getImageData(x - 150, 245, 300, 300).data;
            let dark = 0, increase = 0, decrease = 0;
            for (let i = 0; i < pixels.length; i += 4) {
                const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]];
                if (r + g + b < 270) dark++;
                if (r - b > 70) increase++;
                if (b - r > 70) decrease++;
            }
            if (dark < 200 || (x === 1240 && (increase < 10 || decrease < 10))) return false;
        }
        return true;
    }, data.toString('base64')));
    for (const [paper, size] of [['a4l', 'A4'], ['a3l', 'A3']]) {
        await choose('paper', paper);
        await click('comparison-pdf');
        await page.waitForSelector('#pdf-preview[open]');
        assert.ok((await page.innerText('#pdf-details')).includes(size + ' แนวนอน'));
        await page.locator('#pdf-image').evaluate(image => image.decode());
        await click('pdf-close');
        assert.ok(await page.isVisible('#comparison-review'));
    }
    console.log('PASS exported image contains all three diagrams and both colours of movement change');

    await choose('after', 'ปีอนาคต');
    assert.deepEqual(await values('0-1'), ['+200', '(+20%)']);
    await click('comparison-swap');
    assert.deepEqual(await values('0-1'), ['-200', '(-16.7%)']);
    await choose('after', 'ปีเปิดโครงการ');
    await choose('period', 'pm');
    assert.deepEqual(await direction('N → S'), ['0', '60', '+60', '–']);
    await choose('before', 'ปัจจุบัน');
    assert.deepEqual(await values('0-1'), ['-60', '(-50%)']);
    await choose('period', 'am');
    await choose('point', 8);
    assert.equal(await page.locator('#comparison-rows tr').count(), 2);
    assert.deepEqual(await values('S-N'), ['-160', '(-20%)']);
    await choose('point', 10);
    assert.equal(await page.locator('#comparison-rows tr').count(), 36);
    assert.deepEqual(await values('B-A'), ['+10', '(+5%)']);
    console.log('PASS three years, two inactive scenarios, reverse percentages, AM/PM, segments and custom extra arms');

    for (const [id, message] of [[9, /ไม่มีเลขวง/], [11, /พิกัด/], [12, /รูปถนน/], [13, /ทิศทาง/]]) {
        await choose('point', id);
        assert.match(await page.innerText('#comparison-status'), message);
        assert.ok(await page.isDisabled('#comparison-png'));
        assert.equal(await page.locator('#comparison-charts svg').count(), 0);
    }
    await choose('point', 14);
    assert.ok(await page.isDisabled('#comparison-png'));
    await choose('point', 7);
    assert.deepEqual(await page.evaluate(() => {
        const d = tmc.serialize()[0];
        const diff = tmc.comparison({ ...d, excluded: [1] }, { ...d, excluded: [9] }, 'am');
        return ['N → S', 'S → N'].map(code => {
            const row = diff.rows.find(r => r.direction === code);
            return row.excluded.some(Boolean) && row.delta == null;
        });
    }), [true, true]);
    console.log('PASS reject unmatched IDs, locations, directions, empty comparisons and restrictions on either side');

    // Leaflet rounds the centre to a pixel when the viewport changes.
    assert.deepEqual(await page.evaluate(() => map.getCenter()), centre);
    assert.deepEqual(await state(), original);
    for (const [width, height] of [[320, 640], [844, 390]]) {
        await page.setViewportSize({ width, height });
        assert.ok(await page.evaluate(() => {
            const body = document.querySelector('.comparison-body');
            return body.scrollWidth <= body.clientWidth + 1 && getEl('comparison-png').getBoundingClientRect().bottom <= innerHeight;
        }));
        await shot('mobile-' + width);
    }
    await page.keyboard.press('Escape');
    await page.waitForSelector('#comparison-review', { state: 'hidden' });
    await page.setViewportSize({ width: 1360, height: 940 });
    assert.deepEqual(await state(), original);
    assert.deepEqual(errors, []);
    console.log('PASS mobile layout and read-only comparison preserve the active case, diagram, history and autosave');
} finally {
    await browser.close();
}
