import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { clickTool } from './toolbar.mjs';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const session = await page.context().newCDPSession(page);
await session.send('Performance.enable');
async function layouts() {
    const { metrics } = await session.send('Performance.getMetrics');
    return metrics.find(m => m.name === 'LayoutCount').value;
}
const errors = [];
page.on('pageerror', error => errors.push(error.message));
const count = 400;
const labels = page.locator('.leaflet-tooltip.pin-label');
try {
    await page.goto(process.env.BASE_URL);
    await page.evaluate(() => document.fonts.ready);
    for (const visible of [true, false]) {
        if (!visible) await clickTool(page, '#toggle-labels-btn');
        await page.evaluate(() => clearMap());
        const start = await layouts();
        const load = await page.evaluate(n => {
            const rows = Array.from({ length: n }, (_, i) => ({
                labelText: 'จุดสำรวจ ' + (i + 1),
                latlng: [13.73 + Math.floor(i / 20) * .001, 100.51 + (i % 20) * .001]
            }));
            const t = performance.now();
            openSavedProject({ markers: rows, shapes: [] });
            document.body.offsetHeight;
            return Math.round(performance.now() - t);
        }, count);
        const loadLayouts = await layouts() - start;
        await page.evaluate(() => {
            recordHistory();
            createMarkerFromData({ labelText: 'ท้าย', latlng: markers[0].getLatLng() });
            recordHistory();
        });
        const beforeUndo = await layouts();
        const undoMs = await page.evaluate(() => {
            const t = performance.now();
            undo();
            document.body.offsetHeight;
            return Math.round(performance.now() - t);
        });
        const undoLayouts = await layouts() - beforeUndo;
        console.log({ count, visible, load, undoMs, loadLayouts, undoLayouts });
        // Leaflet keeps fading tooltips in the DOM briefly after removal.
        await page.waitForFunction(n => document.querySelectorAll('.leaflet-tooltip.pin-label').length === n, count);
        assert.equal(await labels.count(), count);
        assert.equal(await labels.last().textContent(), 'จุดสำรวจ 400');
        assert.equal(await labels.first().isVisible(), visible);
        // Check synchronous browser work, independent of runner CPU speed.
        assert.ok(loadLayouts < 50 && undoLayouts < 50, 'Layout must not run once per label');
        console.log('PASS opening and undoing 400 pins avoid per-label layout with labels ' + (visible ? 'shown' : 'hidden'));
    }
    await clickTool(page, '#toggle-labels-btn');
    const errorsInPixels = await page.evaluate(() => {
        map.setZoom(map.getZoom() + 1, { animate: false });
        const top = map.getContainer().getBoundingClientRect().top;
        return markers.map(m => {
            const tip = m.getTooltip();
            const el = tip.getElement(), box = el.getBoundingClientRect();
            const y = map.latLngToContainerPoint(m.getLatLng()).y + top + m._getTooltipAnchor()[1];
            return Math.abs(box.top + box.height / 2 - parseFloat(getComputedStyle(el).marginTop) - y);
        });
    });
    assert.ok(Math.max(...errorsInPixels) < 1);
    assert.deepEqual(errors, []);
    console.log('PASS showing labels again and zooming keeps every label aligned to its pin');
} finally {
    await browser.close();
}
