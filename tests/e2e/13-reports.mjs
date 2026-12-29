import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 850 } });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
async function openReport() {
    await page.click('#export-image-btn');
}
try {
    await page.goto(process.env.BASE_URL);
    await openReport();
    await page.click('#report-template summary');
    await page.fill('#report-project', 'สำรวจ <สถานี> 2569');
    await page.fill('#report-figure', '3.2-1');
    await page.setInputFiles('#report-logo', fileURLToPath(new URL('../../assets/basemaps/osm.jpg', import.meta.url)));
    await page.waitForSelector('#report-preview');
    await page.click('#report-save');
    await page.reload();
    await openReport();
    assert.equal(await page.inputValue('#report-project'), 'สำรวจ <สถานี> 2569');
    assert.equal(await page.inputValue('#report-figure'), '3.2-1');
    assert.match(await page.getAttribute('#report-preview', 'src'), /^data:image\/png;base64,/);
    console.log('PASS report project, figure and local logo restored');
    await page.fill('#export-title', 'แผนที่สำรวจ');
    const [download] = await Promise.all([
        page.waitForEvent('download', { timeout: 60000 }),
        page.click('#export-run-btn'),
        page.waitForSelector('.export-title-block img', { timeout: 5000 }).then(async () => {
            assert.match(await page.innerText('.export-title-block'), /สำรวจ <สถานี> 2569/);
            assert.match(await page.innerText('.export-title-block'), /รูปที่ 3\.2-1/);
        })
    ]);
    await download.saveAs(process.env.OUT_DIR + '/template-a4.png');
    await openReport();
    await page.click('#report-template summary');
    await page.click('#report-clear');
    assert.equal(await page.inputValue('#report-project'), '');
    assert.equal(await page.getAttribute('#report-preview', 'src'), null);
    console.log('PASS report template exported and cleared');

    await page.route('https://tile.openstreetmap.org/**', route => route.fulfill({ status: 403, body: 'Blocked' }));
    await page.reload();
    await page.waitForSelector('#basemap-warning');
    assert.match(await page.innerText('#basemap-message'), /โหลดไม่ครบ/);
    await openReport();
    await page.click('#export-run-btn');
    await page.click('#export-warning button[value=cancel]');
    await page.waitForSelector('#basemap-alternative');
    assert.equal(await page.isVisible('#export-panel'), false);
    assert.equal(await page.locator('.export-title-block').count(), 0);
    console.log('PASS missing tiles warn before export and allow cancel');
    await page.click('#basemap-alternative');
    await page.waitForFunction(() => currentBaseMapName.includes('Liberty'), null, { timeout: 25000 });
    assert.deepEqual(errors, []);
    console.log('PASS Liberty alternative activated');
} catch (error) {
    console.error(errors, await page.locator('body').innerText());
    throw error;
} finally {
    await browser.close();
}
