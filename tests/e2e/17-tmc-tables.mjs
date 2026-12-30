import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1360, height: 960 } });
page.setDefaultTimeout(10000);
const out = process.env.OUT_DIR;
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.route('https://tile.openstreetmap.org/**', r => r.fulfill({
    headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#e2ebee"/></svg>'
}));
const click = id => page.click('#' + id);
const state = () => page.evaluate(() => serializeProject().survey);
const download = async (id, filename) => {
    const [file] = await Promise.all([page.waitForEvent('download', { timeout: 45000 }), click(id)]);
    await file.saveAs(out + '/' + filename);
    return readFile(out + '/' + filename);
};
try {
    await page.goto(process.env.BASE_URL);
    await click('survey-tools-btn');
    await click('tab-tmc');
    await page.locator('#survey-tmc summary').first().click();
    const table = [
        'id,name,lat,lng,from,to,am,pm',
        '1,ต้นทาง,13.756,100.501,N,S,100,120',
        '1,ต้นทาง,13.756,100.501,E,S,0,',
        '1,ต้นทาง,13.756,100.501,S,S,0,0',
        '1,ต้นทาง,13.756,100.501,W,S,30,0',
        '2,ปลายทาง,13.75,100.501,N,E,10,10',
        '2,ปลายทาง,13.75,100.501,N,S,110,110',
        '2,ปลายทาง,13.75,100.501,N,W,30,0',
        '2,ปลายทาง,13.75,100.501,N,N,0,0'
    ];
    const paste = async rows => {
        await page.fill('#tmc-source', rows.join('\n').replaceAll(',', '\t'));
        await click('tmc-import');
    };
    const applyImport = async () => {
        await click('tmc-import-apply');
        await page.waitForFunction(() => getEl('tmc-feedback').textContent.startsWith('นำเข้าแล้ว'));
    };
    await paste([...table, table[1]]);
    assert.match(await page.innerText('#tmc-feedback'), /แถว 10/);
    assert.equal((await state()).tmc.length, 0);
    await paste(table);
    assert.equal((await state()).tmc.length, 0);
    await applyImport();
    const initial = await state();
    assert.equal(initial.tmc.length, 2);
    assert.deepEqual(initial.tmc[0].counts[4], { am: 0 });
    assert.deepEqual(initial.tmc[0].counts[1], { am: 100, pm: 120 });
    await paste(['id,from,to,am', '1,N,S,444', '2,N,E,-10']);
    assert.deepEqual(await state(), initial);
    console.log('PASS Excel paste, zero, blank, duplicate and invalid final row rollback');

    const palette = { in: '#047857', out: '#7e22ce' };
    await page.locator('#tmc-colors summary').click();
    await page.fill('#tmc-in-color', palette.in);
    await page.fill('#tmc-out-color', palette.out);
    await page.locator('#tmc-colors summary').click();
    await page.locator('#survey-tmc summary').nth(1).click();
    await page.selectOption('#balance-out', '1,2');
    await page.selectOption('#balance-in', '2,0');
    await page.fill('#balance-limit', '19');
    await click('balance-add');
    assert.match(await page.innerText('#balance-results .excess'), /130 → 150.*\+20/);
    assert.match(await page.innerText('#balance-results'), /เย็น.*ข้อมูลไม่ครบ/);
    await page.fill('#balance-limit', '20');
    await click('balance-add');
    assert.equal(await page.locator('#balance-results .excess').count(), 0);
    assert.equal((await state()).links.length, 1);
    console.log('PASS directed arm totals, tolerance boundary and incomplete counts');

    const xlsx = await download('tmc-xlsx', 'traffic.xlsx');
    assert.equal(xlsx.slice(0, 2).toString(), 'PK');
    const csv = await download('tmc-csv', 'traffic.csv');
    assert.match(csv.toString(), /ต้นทาง/);
    await page.setInputFiles('#tmc-file', out + '/traffic.csv');
    await page.waitForFunction(() => document.getElementById('tmc-source').value.includes('ต้นทาง'));
    await click('tmc-import');
    assert.match(await page.innerText('#tmc-import-summary'), /ตรงกันทุกช่อง/);
    assert.ok(await page.isDisabled('#tmc-import-apply'));
    await click('tmc-import-cancel');
    assert.deepEqual((await state()).tmc, initial.tmc);
    await page.evaluate(() => setTraffic([{ from: 'A', to: 'B', period: 'AM', volume: 254 }], 'AM', 'lines'));
    await click('survey-more');
    await click('tab-cases');
    await page.fill('#case-name', 'มีโครงการ');
    await click('case-copy');
    await page.evaluate(() => setTraffic([{ from: 'A', to: 'B', period: 'AM', volume: 512 }], 'AM', 'lines'));
    await click('tab-tmc');
    await paste(['id,from,to,am', '1,N,S,444']);
    await applyImport();
    assert.equal((await state()).tmc[0].counts[1].am, 444);
    await click('survey-more');
    await click('tab-cases');
    await page.selectOption('#case-select', 'ปัจจุบัน');
    assert.equal((await state()).flows[0].volume, 254);
    assert.deepEqual((await state()).tmc, initial.tmc);
    await page.fill('#case-name', 'ทดสอบ XLSX');
    await click('case-new');
    assert.equal((await state()).tmc.length, 0);
    await click('tab-tmc');
    await page.setInputFiles('#tmc-file', out + '/traffic.xlsx');
    await page.waitForFunction(() => document.getElementById('tmc-source').value.includes('ต้นทาง'));
    await click('tmc-import');
    await applyImport();
    assert.deepEqual((await state()).tmc, initial.tmc);
    await page.evaluate(() => autosaveNow());
    await page.reload();
    assert.equal((await state()).active, 'ทดสอบ XLSX');
    assert.deepEqual((await state()).tmcColors, palette);
    await click('survey-tools-btn');
    await click('survey-more');
    await click('tab-cases');
    await page.selectOption('#case-select', 'มีโครงการ');
    assert.deepEqual((await state()).tmcColors, palette);
    assert.equal((await state()).flows[0].volume, 512);
    assert.equal((await state()).tmc[0].counts[1].am, 444);
    assert.equal((await state()).links.length, 1);
    console.log('PASS XLSX round trip, CSV export and independent scenarios after reload');

    await click('tab-tmc');
    await page.locator('#tmc-list button', { hasText: 'แก้ไข' }).first().click();
    for (const [key, n] of [['y', 3], ['round', 4], ['skew', 4], ['uturn', 2], ['five', 5], ['six', 6]]) {
        await page.selectOption('#tmc-missing', key);
        assert.equal(await page.locator('#tmc-preview [data-arm]').count(), n);
    }
    await page.locator('#tmc-directions button').last().click();
    await page.fill('#tmc-34-am', '232');
    await page.click('#arm-editor summary');
    await page.fill('#arm-angle', '245');
    await page.keyboard.press('Tab');
    await page.fill('#arm-count', '3');
    await page.locator('#arm-lanes select').first().selectOption('LS');
    await page.screenshot({ path: out + '/study-six.png' });
    await click('tmc-save');
    const six = (await state()).tmc.find(d => d.geometry === 'six');
    assert.equal(six.angles[5], 245);
    assert.deepEqual(six.lanes[5], ['LS', 'S', 'S']);
    assert.equal(six.counts[34].am, 232);
    await page.evaluate(() => loadProject(JSON.parse(JSON.stringify(serializeProject()))));
    assert.deepEqual((await state()).tmc.find(d => d.geometry === 'six'), six);
    assert.equal(await page.locator('.tmc-bubble [data-move="B-A"]').count(), 1);
    await page.setViewportSize({ width: 375, height: 812 });
    await click('survey-tools-btn');
    await click('tab-tmc');
    await page.locator('#tmc-list button', { hasText: 'แก้ไข' }).last().click();
    assert.ok(await page.evaluate(() => ['tmc-editor', 'tmc-directions', 'tmc-inputs', 'arm-editor'].every(id =>
        getEl(id).scrollWidth <= getEl(id).clientWidth + 1)));
    await page.keyboard.press('Escape');
    console.log('PASS all junction presets, custom angles, lanes and B-to-A retention');

    await page.evaluate(() => {
        const counts = Array.from({ length: 36 }, (_, i) => ({
            am: i, pm: 100 + i, amprojectIn: 25, amprojectOut: 12, pmprojectIn: 16, pmprojectOut: 8
        }));
        const lanes = Array.from({ length: 6 }, () => ['LS', 'S', 'RU']);
        function draw(style, geometry, options = {}) {
            const row = { id: 1, point: { lat: 13.75, lng: 100.5 }, style, geometry, counts,
                extra: 'project', period: 'both', ...options };
            loadProject({ survey: { tmc: [row] } });
            return document.querySelector('.tmc-bubble svg');
        }
        for (const style of ['single', 'double']) {
            const original = draw(style, 'standard').outerHTML;
            const overlay = draw(style, 'standard', { lanes, angles: [0, 90, 180, 270] }).cloneNode(true);
            if (overlay.querySelectorAll('[data-lane]').length !== 12) throw Error('Missing lane arrows');
            overlay.querySelectorAll('[data-lanes]').forEach(node => node.remove());
            if (overlay.outerHTML !== original) throw Error(style + ' four-arm layout changed after adding lanes');

            for (const [geometry, n] of [['y', 3], ['skew', 4], ['five', 5], ['six', 6], ['round', 4], ['uturn', 2]]) {
                const svg = draw(style, geometry, { lanes });
                if (['skew', 'six', 'round', 'uturn'].includes(geometry)) {
                    const bottom = [...svg.querySelectorAll('[data-arm="S"] [data-move] text')];
                    if (!bottom.length || bottom.some(t => t.getAttribute('text-anchor') !== 'start' ||
                        t.parentNode.getAttribute('transform') !== 'translate(0 6) rotate(90)')) {
                        throw Error('Bottom volume must start at the arrow in ' + geometry);
                    }
                }
                const movements = Array.from(svg.querySelectorAll('[data-move]'));
                if (new Set(movements.map(m => m.dataset.move)).size !== n * n ||
                    /NaN|Infinity/.test(svg.outerHTML) || [...svg.querySelectorAll('[textLength]')].some(t => +t.getAttribute('textLength') <= 0))
                    throw Error('Invalid movements or labels for ' + geometry);
                if (geometry === 'y' && !svg.querySelector('[data-move="N-E"] [data-turn="120"]'))
                    throw Error('Y turn does not follow the destination');
                for (const arm of svg.querySelectorAll('[data-arm]')) {
                    let end = -Infinity;
                    for (const m of arm.querySelectorAll('[data-move]')) {
                        const arrow = m.querySelector('[data-turn]');
                        if (arrow.querySelectorAll('path').length !== 2 || m.querySelectorAll('text').length !== 2)
                            throw Error('Expected an arrow and both periods for ' + m.dataset.move);
                        const [stem, tip] = arrow.querySelectorAll('path');
                        if (stem.getAttribute('stroke') !== '#111' || tip.getAttribute('fill') !== '#111')
                            throw Error('Expected black movement arrows in ' + style + ' ' + geometry + ' ' + m.dataset.move);
                        const box = arrow.getBBox();
                        const offset = m.transform.baseVal.getItem(0).matrix.e + arrow.transform.baseVal.getItem(0).matrix.e;
                        const scale = arrow.transform.baseVal.getItem(1).matrix.a;
                        const left = offset + box.x * scale;
                        if (left <= end) throw Error('Overlapping arrows in ' + style + ' ' + geometry + ' ' + m.dataset.move);
                        end = left + box.width * scale;
                    }
                }
            }
        }
    });
    console.log('PASS original four-arm SVG under lane overlays and separate directional arrows for all junctions');
    await page.evaluate(() => {
        const counts = Array.from({ length: 36 }, () => ({
            am: 1234, amprojectIn: 21, amprojectOut: 15,
            pm: 0, pmprojectIn: 38, pmprojectOut: 42
        }));
        // Measure rendered glyphs along each movement's local +Y axis, which
        // runs out from the arrow, irrespective of the arm's screen angle.
        for (const geometry of ['standard', 'skew', 'y', 'round', 'five', 'six', 'uturn', 'segment']) {
            const rotations = ['uturn','segment'].includes(geometry) ? [-180,-91,-90,-1,0,1,90,91,180] : [-45,-1,0,1,45];
            for (const angle of rotations) {
                tmc.restore([{ id: 1, point: map.getCenter(), geometry, angle, counts, extra: 'project', period: 'both' }]);
                const moves = document.querySelectorAll('.tmc-bubble [data-move]');
                if (!moves.length) throw Error('Empty ' + geometry);
                for (const move of moves) {
                    const lines = move.querySelectorAll('text');
                    if (lines.length !== 2) throw Error('Missing AM/PM volumes');
                    for (const [i, text] of lines.entries()) {
                        const label = [geometry, angle, move.dataset.move, text.textContent].join(' ');
                        const reversed = text.getAttribute('text-anchor') === 'end';
                        const expected = i ? ['0', '+38', '+42'] : ['1,234', '+21', '+15'];
                        const line = (reversed ? expected.reverse() : expected).join(' ');
                        if (text.textContent !== (i ? '(' + line + ')' : line)) throw Error('Missing spaces ' + label);
                        const screen = text.getCTM();
                        if (screen.a < -1e-6) throw Error('Upside-down volume ' + label);
                        const local = move.getCTM().inverse().multiply(screen);
                        const distance = token => {
                            const at = text.textContent.indexOf(token);
                            if (at < 0) throw Error('Missing ' + token + ' in ' + label);
                            const box = text.getExtentOfChar(at);
                            return new DOMPoint(box.x + box.width / 2, box.y + box.height / 2).matrixTransform(local).y;
                        };
                        const [base, enter, exit] = (i ? ['0','+38','+42'] : ['1,234','+21','+15']).map(distance);
                        if (!(base > 0 && base < enter && enter < exit)) throw Error('Incorrect volume order ' + label);
                        if (i && !/^\(.*\)$/.test(text.textContent)) throw Error('Missing PM parentheses ' + label);
                    }
                }
            }
        }
    });
    console.log('PASS rendered base, incoming and outgoing volumes stay in order at all tested arm rotations');
    assert.deepEqual(errors, []);
} finally {
    await browser.close();
}
