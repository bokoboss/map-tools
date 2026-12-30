import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.setDefaultTimeout(8000);
const csv = rows => page.setInputFiles('#import-csv-input', {
    name: 'survey.csv', mimeType: 'text/csv', buffer: Buffer.from('code,name,lat,lng,type\n' + rows)
});
const codes = () => page.evaluate(() => markers.map(m => m.code));
const dialog = page.locator('#csv-duplicates');
const rows = page.locator('#point-rows tr');

try {
    await page.goto(process.env.BASE_URL);
    await page.waitForFunction(() => typeof importPointsCsv === 'function');
    await page.evaluate(() => {
        const write = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
            if (key === AUTOSAVE_KEY) throw new DOMException('storage full', 'QuotaExceededError');
            write.call(this, key, value);
        };
        window.restoreWrite = () => { Storage.prototype.setItem = write; };
    });
    await csv('TMC-01,แยกเหนือ,13.74,100.53,tmc_signal');
    await page.waitForSelector('#save-warning');
    const download = page.waitForEvent('download');
    await page.click('#backup-btn');
    assert.match((await download).suggestedFilename(), /\.json$/);
    await page.evaluate(() => window.restoreWrite());
    await page.waitForSelector('#save-warning', { state: 'hidden' });
    const saved = await page.evaluate(() => localStorage.getItem(AUTOSAVE_KEY));
    assert.equal(JSON.parse(saved).markers[0].code, 'TMC-01');
    await page.reload();
    await page.waitForFunction(() => document.querySelector('#save-status').textContent.length > 0);
    assert.equal(await page.evaluate(() => localStorage.getItem(AUTOSAVE_KEY)), saved);
    console.log('PASS failed save, backup, automatic retry without edits and restore timestamp');

    // Syntactically valid JSON can still be a different file or a partial project.
    const rejected = [
        { type: 'FeatureCollection', features: [] },
        { type: 'FeatureCollection', features: [], markers: [], shapes: [] },
        { name: 'Other application', markers: [] },
        { shapes: [] },
        { markers: [{ latlng: { lat: 13, lng: 100 } }, { latlng: null }] },
        { markers: [], version: 99 },
        { markers: [], survey: { tmc: [{ id: 1, point: { lat: 91, lng: 100 } }] } },
        { markers: [], survey: { flows: [{ from: 'A', to: 'B', period: 'am', volume: -1 }] } },
        { markers: [], shapes: [{ kind: 'circle', center: null, radius: 10 }] },
        { markers: [], drawnShapes: { features: [null] } }
    ];
    const before = await page.evaluate(() => projectSnapshot());
    for (const data of rejected) {
        await page.evaluate(() => { document.getElementById('app-toast').textContent = ''; });
        await page.setInputFiles('#file-input', {
            name: 'wrong.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data))
        });
        await page.waitForFunction(() => document.getElementById('app-toast').textContent.length > 0);
        assert.deepEqual(await page.evaluate(() => {
            autosaveNow();
            return { codes: markers.map(m => m.code), saved: localStorage.getItem(AUTOSAVE_KEY) };
        }), { codes: ['TMC-01'], saved });
        assert.deepEqual(await page.evaluate(() => projectSnapshot()), before);
        assert.match(await page.innerText('#app-toast'), /เปิดไฟล์นี้ไม่ได้/);
    }
    console.log('PASS unrelated JSON and invalid project data preserve current work and autosave');

    const batch = [
        ' tmc-01 ,ซ้ำ,13.71,100.51,tmc_signal',
        'MB-01,ช่วงถนน,13.72,100.52,mb',
        'mb-01,ซ้ำในไฟล์,13.73,100.53,mb',
        ',รหัสอัตโนมัติ,13.74,100.54,tmc_signal',
        'TMC-02,ใต้,13.75,100.55,tmc_signal'
    ].join('\n');
    await csv(batch);
    await dialog.waitFor();
    assert.match(await dialog.innerText(), /TMC-01, MB-01/);
    assert.deepEqual(await codes(), ['TMC-01']);
    await dialog.locator('[value=cancel]').click();
    await csv(batch);
    await dialog.locator('[value=skip]').click();
    await page.waitForFunction(() => markers.length === 4);
    assert.deepEqual(await codes(), ['TMC-01', 'MB-01', 'TMC-03', 'TMC-02']);
    // An immediate selection must not race a pending zoom from the CSV import.
    assert.ok(await page.evaluate(() => markers.slice(1).every(m => map.getBounds().contains(m.getLatLng()))),
        'all three newly imported points are visible before selecting a row');
    console.log('PASS duplicates across map and file, cancel, skip, reserved auto codes');

    await page.click('#toggle-points');
    await page.fill('#point-query', 'mb-01');
    assert.equal(await rows.count(), 1);
    await rows.locator('button').click();
    assert.ok(await page.evaluate(() => map.getZoom() >= 17 && map.getBounds().contains(markers[1].getLatLng())));
    await page.fill('#point-query', 'แยกเหนือ');
    assert.equal(await rows.count(), 1);
    await page.selectOption('#point-filter', 'mb');
    assert.equal(await rows.count(), 0);
    await page.fill('#point-query', '');
    await page.evaluate(() => map.setView(markers[0].getLatLng(), 17, { animate: false }));
    await page.locator('.leaflet-marker-icon').first().click();
    assert.match(await page.innerText('#point-rows [aria-current]'), /TMC-01/);
    assert.equal(await rows.count(), 4);
    console.log('PASS search by code and Thai label, type filter and two-way selection');

    await page.setViewportSize({ width: 375, height: 812 });
    await rows.first().locator('button').click();
    await page.screenshot({ path: process.env.OUT_DIR + '/points-mobile.png' });
    assert.ok(await page.evaluate(() => {
        const pin = markers[0].getElement().getBoundingClientRect();
        return pin.bottom < document.querySelector('#point-panel').getBoundingClientRect().top
            && document.documentElement.scrollWidth <= innerWidth;
    }));
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+z');
    assert.deepEqual(await codes(), ['TMC-01']);
    await csv(batch);
    await dialog.locator('[value=all]').click();
    await page.waitForFunction(() => markers.length === 6);
    await page.click('#toggle-points');
    assert.equal(await rows.count(), 6);
    await page.focus('#close-points');
    await page.keyboard.press('Control+z');
    assert.equal(await rows.count(), 1);
    await page.keyboard.press('Control+y');
    assert.equal(await rows.count(), 6);
    // Seed after beforeunload so the outgoing page cannot replace the test backup.
    const storageKey = await page.evaluate(() => AUTOSAVE_KEY);
    await page.addInitScript(key => localStorage.setItem(key, sessionStorage.getItem('backup')), storageKey);
    for (const raw of ['{invalid', JSON.stringify(rejected[1])]) {
        await page.evaluate(value => sessionStorage.setItem('backup', value), raw);
        await page.reload();
        await page.waitForSelector('#save-warning');
        assert.equal(await page.evaluate(() => { autosaveNow(); return localStorage.getItem(AUTOSAVE_KEY); }), raw);
        assert.equal(await page.evaluate(() => markers.length), 0);
    }
    console.log('PASS unreadable and partial backups survive startup and the next autosave');
    assert.deepEqual(errors, []);
    console.log('PASS mobile point visibility, import all, undo and redo update table');
} finally {
    await browser.close();
}
