import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
try {
    await page.goto(process.env.BASE_URL);
    await page.evaluate(() => {
        loadProject({
            markers: [
                { pointType: 'tmc_signal', code: 'TMC-01', latlng: [13, 100] },
                { pointType: 'tmc_unsignal', code: ' tmc-01 ', latlng: [13.0001, 100] },
                { pointType: 'mb', code: '', latlng: [13.01, 100] },
                { pointType: 'general', labelText: 'ริมขอบ', latlng: [13, 100.02] }
            ],
            shapes: [{ kind: 'circle', center: [13, 100], radius: 20 }]
        });
        addShapeLayer(L.polygon([
            [[12.98, 99.98], [13.02, 99.98], [13.02, 100.02], [12.98, 100.02]],
            [[12.999, 99.999], [13.001, 99.999], [13.001, 100.001], [12.999, 100.001]]
        ]));
    });
    await page.click('#survey-tools-btn');
    await page.click('#tab-analysis');
    const findings = page.locator('#qa-results button');
    assert.equal(await findings.count(), 3);
    assert.equal(await findings.filter({ hasText: 'รหัสซ้ำ' }).count(), 2);
    assert.equal(await findings.filter({ hasText: 'ขาดรหัส' }).count(), 1);
    assert.equal(await findings.filter({ hasText: 'ห่างจาก' }).count(), 2);
    await page.fill('#qa-distance', '5');
    await page.click('#qa-check');
    assert.equal(await findings.filter({ hasText: 'ห่างจาก' }).count(), 0);
    console.log('PASS code review and configurable nearby distance');

    const areas = page.locator('#area-counts button');
    assert.match(await areas.nth(0).innerText(), /วงกลม 1 · 2 จุด/);
    assert.match(await areas.nth(1).innerText(), /รูปหลายเหลี่ยม 2 · 2 จุด.*MB.*หมุดทั่วไป/);
    await areas.nth(1).click();
    assert.ok(await page.isHidden('#survey-tools'));
    assert.ok(await page.evaluate(() => map.getBounds().contains([13, 100.02])));
    console.log('PASS area totals include boundary, exclude hole and zoom to area');

    await page.click('#survey-tools-btn');
    await page.click('#tab-analysis');
    const output = page.locator('#coord-output');
    for (const [zone, longitude] of [['47', 99], ['48', 105]]) {
        await page.selectOption('#coord-mode', 'll');
        await page.fill('#coord-input', '0, ' + longitude);
        await page.click('#coord-convert');
        await page.waitForSelector('#coord-convert:enabled');
        assert.equal(await output.innerText(), 'UTM ' + zone + 'N · 500000.00, 0.00 ม.');
        await page.selectOption('#coord-mode', zone);
        await page.fill('#coord-input', '500000, 0');
        await page.click('#coord-convert');
        assert.equal(await output.innerText(), '0.0000000, ' + longitude + '.0000000');
    }
    await page.selectOption('#coord-mode', 'll');
    await page.fill('#coord-input', '13, 120');
    await page.click('#coord-convert');
    assert.ok(await page.isHidden('#coord-show'));
    assert.match(await output.innerText(), /นอกโซน/);
    assert.deepEqual(errors, []);
    console.log('PASS WGS84 to UTM and back in both zones, out-of-zone validation');
} finally {
    await browser.close();
}
