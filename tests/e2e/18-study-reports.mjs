import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';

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
const click = async id => {
    if (['tab-views', 'tab-cases', 'tab-plan'].includes(id)) await page.click('#survey-more');
    await page.click('#' + id);
};
const state = () => page.evaluate(() => serializeProject().survey);
// The marker container alone misses oversized pin art. Measure the painted
// symbols, including the numbered end of each leader, in the same CSS pixels.
async function checkLayout(expected) {
    const result = await page.evaluate(() => {
        const items = [...document.querySelectorAll('.tmc-bubble, .tmc-leader svg > circle')];
        for (const m of markers) {
            if (!map.hasLayer(m)) continue;
            const tall = m.getElement().querySelector('.ph-map-pin');
            items.push(tall?.offsetWidth ? tall : m.getElement(), m.getTooltip()?.getElement());
        }
        const boxes = items.map(el => el?.getBoundingClientRect()).filter(r => r?.width && r.height);
        const hits = boxes.flatMap((a, i) => boxes.slice(i + 1).filter(b =>
            a.top < b.bottom && a.bottom > b.top && a.left < b.right && a.right > b.left));
        return { visible: boxes.length, overlaps: hits.length };
    });
    assert.deepEqual(result, { visible: expected, overlaps: 0 });
}
const download = async (id, filename) => {
    const [file] = await Promise.all([page.waitForEvent('download', { timeout: 45000 }), click(id)]);
    await file.saveAs(out + '/' + filename);
    return readFile(out + '/' + filename);
};
try {
    await page.goto(process.env.BASE_URL);
    await page.evaluate(() => document.fonts.ready);
    const prompt = text => page.once('dialog', d => d.accept(text));
    const snapshot = () => page.evaluate(() => ({
        survey: serializeProject().survey, markers: serializeProject().markers, centre: map.getCenter(),
        zoom: map.getZoom(), figure: reportFigure.value, history: historyStack.length, title: exportTitle.value,
        paper: exportPaper.value, base: currentBaseMapName
    }));
    await page.evaluate(() => {
        const point = { lat: 13.7563, lng: 100.5018 };
        loadProject({
            markers: ['TMC-01', 'TMC-02'].map((code, i) => ({ code, pointType: 'tmc_signal',
                labelText: 'ถนน ' + (i + 1), latlng: { ...point, lng: point.lng + i * .002 } })),
            survey: { tmc: [1, 2].map(id => ({ id, name: 'ทางแยก ' + id, size: 200,
                counts: [{ am: id * 120, pm: id * 140 }], point: { ...point, lng: point.lng + id * .003 },
                offset: [220, -100] })) }
        });
        recordHistory();
    });
    const original = await state();
    await click('survey-tools-btn');
    await click('tab-views');
    await click('arrange-map');
    assert.match(await page.innerText('#app-toast'), /ซูมเข้า/);
    const arranged = await state();
    assert.deepEqual(arranged.tmc.map(d => d.point), original.tmc.map(d => d.point));
    await checkLayout(8);
    await page.keyboard.press('Control+z');
    assert.deepEqual((await state()).tmc, original.tmc);
    await page.keyboard.press('Control+y');
    assert.deepEqual((await state()).tmc, arranged.tmc);
    console.log('PASS collision-free diagram and label arrangement, fixed coordinates and undo/redo');

    await click('survey-tools-btn');
    await click('tab-plan');
    const png = await page.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = 500; canvas.height = 260;
        const c = canvas.getContext('2d');
        c.fillStyle = '#0f9a7c'; c.fillRect(0,0,500,260);
        c.fillStyle = '#fff'; c.fillRect(18,18,464,224);
        c.fillStyle = '#0f9a7c'; c.fillRect(70,50,290,94);
        return canvas.toDataURL().split(',')[1];
    });
    await page.setInputFiles('#plan-file', { name: 'ผัง.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await page.waitForSelector('#plan-settings');
    await page.fill('#plan-nw', '13.78, 100.46');
    await page.fill('#plan-se', '13.718, 100.55');
    await click('plan-apply');
    await page.locator('#plan-angle').focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    const plan = (await state()).plan;
    assert.equal(plan.angle, 2);
    assert.deepEqual(plan.nw, [13.78, 100.46]);
    await click('plan-drag');
    const handle = await page.locator('.plan-handle.move').boundingBox();
    await page.mouse.move(handle.x + 16, handle.y + 16);
    await page.mouse.down();
    await page.mouse.move(handle.x + 46, handle.y + 36, { steps: 6 });
    await page.mouse.up();
    await click('plan-done');
    const moved = (await state()).plan;
    assert.notDeepEqual(moved.nw, plan.nw);
    await page.evaluate(() => { autosaveNow(); });
    await page.reload();
    await page.waitForSelector('.site-plan');
    assert.deepEqual((await state()).plan, moved);
    await click('survey-tools-btn');
    await click('tab-display');
    await page.uncheck('#visible-plan');
    assert.equal(await page.locator('.site-plan').count(), 0);
    await page.check('#visible-plan');
    console.log('PASS plan image anchors, rotation, drag, reload and visibility');

    await click('tab-views');
    await click('view-frame');
    await page.selectOption('#export-dpi', '150');
    await page.fill('#export-title', 'พื้นที่ศึกษา');
    await page.evaluate(() => map.panBy([0, -120], { animate: false }));
    await click('arrange-frame');
    await checkLayout(8);
    prompt('แผนหลัก');
    await click('save-frame');
    const saved = (await state()).views[0];
    assert.equal(saved.paper, 'a4l');
    await click('export-cancel-btn');
    await page.evaluate(() => map.setView([13.74, 100.546], 15, { animate: false }));
    await click('survey-tools-btn');
    await click('tab-display');
    await page.uncheck('#visible-tmc');
    await click('tab-views');
    await page.locator('#view-list button').first().click();
    await page.waitForSelector('#export-frame');
    await checkLayout(8);
    assert.ok(await page.evaluate(centre => {
        const frame = exportFrame.getBoundingClientRect();
        return !hiddenLayers.has('tmc') && map.latLngToContainerPoint(centre)
            .distanceTo(L.point(frame.left + frame.width/2, frame.top + frame.height/2)) <= 1;
    }, saved.center));
    await click('export-cancel-btn');
    await click('survey-tools-btn');
    await click('tab-cases');
    await page.fill('#case-name', 'มีโครงการ');
    await click('case-copy');
    await page.evaluate(() => {
        const data = serializeProject();
        data.survey.tmc[0].counts[0].am = 666;
        loadProject(data);
        recordHistory();
        const capture = window.modernScreenshot.domToBlob;
        window.labelsSeen = [];
        window.modernScreenshot.domToBlob = (...args) => {
            window.labelsSeen.push([document.querySelector('.export-title-text').textContent,
                document.querySelector('.tmc-bubble [data-move] text').textContent]);
            return capture(...args);
        };
    });
    await click('tab-views');
    await page.fill('#batch-start', '7');
    await page.evaluate(() => map.panBy([25, 40], { animate: false }));
    await page.waitForTimeout(200);
    const before = await snapshot();
    console.log('PASS paper centre, layers and zoom recalled after pan');

    const archive = await download('batch-run', 'study.zip');
    await page.waitForSelector('#batch-progress', { state: 'hidden' });
    const files = await page.evaluate(async data => {
        const zip = await JSZip.loadAsync(data, { base64: true });
        const names = Object.keys(zip.files);
        const first = await zip.files[names[0]].async('base64');
        return { names, first };
    }, archive.toString('base64'));
    assert.equal(files.names.length, 4);
    assert.match(files.names[0], /^007-.*ปัจจุบัน.*เช้า/);
    assert.match(files.names.at(-1), /^010-.*มีโครงการ.*เย็น/);
    const paper = Buffer.from(files.first, 'base64');
    assert.equal(paper.readUInt32BE(16), 1754);
    await writeFile(out + '/study-paper.png', paper);
    const labels = await page.evaluate(() => window.labelsSeen);
    assert.deepEqual(labels.map(([, count]) => count), ['120', '140', '666', '140']);
    assert.match(labels[2][0], /รูปที่ 9.*มีโครงการ.*เช้า/);
    assert.deepEqual(await snapshot(), before);
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem(AUTOSAVE_KEY)).survey), before.survey);
    console.log('PASS multi-scenario ZIP, sequential filenames, paper PNG and exact state restoration');

    await click('batch-run');
    await click('batch-stop');
    await page.waitForSelector('#batch-progress', { state: 'hidden' });
    assert.deepEqual(await snapshot(), before);
    await page.evaluate(() => {
        window.modernScreenshot.domToBlob = () => { throw Error('capture failed'); };
        window.html2canvas = () => { throw Error('fallback failed'); };
    });
    await click('batch-run');
    await page.waitForSelector('#batch-progress', { state: 'hidden' });
    assert.match(await page.innerText('#batch-error'), /fallback failed/);
    assert.deepEqual(await snapshot(), before);
    await page.setViewportSize({ width: 375, height: 812 });
    for (const tab of ['views', 'cases', 'plan', 'tmc']) {
        await click('tab-' + tab);
        assert.ok(await page.evaluate(() => surveyTools.scrollWidth <= surveyTools.clientWidth + 1));
    }
    await page.screenshot({ path: out + '/study-mobile.png' });
    console.log('PASS batch cancellation and narrow survey tabs');
    await click('survey-close');
    await page.setViewportSize({ width: 1360, height: 960 });
    const pins = () => page.evaluate(() => serializeProject().markers);
    await page.evaluate(() => {
        const latlng = map.getCenter();
        loadProject({
            markers: ['general', 'general', 'mb', 'ped', 'od'].map((pointType, i) =>
                ({ pointType, latlng, labelText: 'จุดทดสอบ ' + i })),
            survey: { hidden: ['od'], locked: true }
        });
        recordHistory();
    });
    const initial = await pins();
    await page.evaluate(() => arrangeSurvey(false));
    const placed = await pins();
    await checkLayout(8);
    assert.deepEqual(placed.map(m => m.latlng), initial.map(m => m.latlng));
    assert.deepEqual(placed.at(-1), initial.at(-1));
    assert.ok(await page.evaluate(() => markers.filter(m => map.hasLayer(m)).every(m => !m.dragging.enabled())));
    await page.evaluate(() => arrangeSurvey(false));
    assert.deepEqual(await pins(), placed);
    await page.keyboard.press('Control+z');
    assert.deepEqual(await pins(), initial);
    await page.keyboard.press('Control+y');
    assert.deepEqual(await pins(), placed);
    await checkLayout(8);
    await page.evaluate(() => getEl('reset-labels').click());
    assert.deepEqual(await pins(), initial);
    await click('export-image-btn');
    await page.selectOption('#export-paper', 'a3l');
    await click('arrange-frame');
    await checkLayout(8);
    await click('export-cancel-btn');
    assert.deepEqual(await pins(), initial);
    console.log('PASS coincident locked pins, hidden layer, stable repeat arrangement, undo, redo and reset');
    assert.deepEqual(errors, []);
} finally {
    await browser.close();
}
