import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const browser = await chromium.launch();
const out = process.env.OUT_DIR;
try {
    for (const [width, height] of [[1290, 911], [430, 911], [360, 640]]) {
        const mobile = width <= 700;
        const page = await browser.newPage({ viewport: { width, height }, hasTouch: mobile });
        page.setDefaultTimeout(7000);
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        const press = selector => mobile ? page.tap(selector) : page.click(selector);
        const place = (x, y) => mobile ? page.touchscreen.tap(x, y) : page.mouse.click(x, y);
        const state = () => page.evaluate(() => serializeProject());
        const shot = name => page.screenshot({ path: out + '/main-' + width + '-' + name + '.png' });
        const visible = async selector => {
            const box = await page.locator(selector).boundingBox();
            assert.ok(box && box.x >= 0 && box.y >= 0 && box.x + box.width <= width + 1 &&
                box.y + box.height <= height + 1, selector + ' ' + JSON.stringify(box));
            return box;
        };
        await page.goto(process.env.BASE_URL);
        await page.waitForSelector('#empty-hint');
        await page.evaluate(() => document.fonts.ready);
        assert.equal((await state()).markers.length, 0);
        // Include narrow tablets and landscape phones at the desktop breakpoint.
        for (const [w, h] of mobile ? [[width, height]] : [[701, 620], [844, 390], [width, height]]) {
            await page.setViewportSize({ width: w, height: h });
            const { lines, overlap } = await page.evaluate(() => {
                const range = document.createRange();
                range.selectNodeContents(document.querySelector('#export-image-btn').lastChild);
                const dock = document.querySelector('#map-dock').getBoundingClientRect();
                const credit = document.querySelector('.leaflet-control-attribution').getBoundingClientRect();
                return {
                    lines: range.getClientRects().length,
                    overlap: credit.bottom > dock.top && credit.top < dock.bottom && credit.right > dock.left && credit.left < dock.right
                };
            });
            assert.equal(lines, 1, 'Export label wraps at ' + w);
            assert.equal(overlap, false, 'Dock covers attribution at ' + w);
        }
        assert.deepEqual(await page.locator('#map-dock button').allTextContents(), ['จุดสำรวจ', 'วาด', 'ปักหมุด', 'งานสำรวจ']);
        const dock = await visible('#map-dock');
        const finder = await visible('#finder');
        const hint = await visible('#empty-hint');
        assert.ok(dock.height <= (mobile ? 78 : 60) && finder.height <= (mobile ? 84 : 50));
        assert.ok(hint.height <= 48 && hint.y + hint.height < dock.y);
        for (const selector of ['#file-menu-btn','#toggle-search-btn','#search-input','#export-image-btn','#toggle-points',
            '#toggle-tool-panel-btn','#quick-pin-btn','#survey-tools-btn','#empty-hint-title','#empty-hint-close']) {
            const box = await visible(selector);
            assert.ok(box.height >= 44 && box.width >= 44);
        }
        await press('#empty-hint-title');
        for (const [id, input] of [['import','import-csv-input'],['open','file-input']]) {
            const [chooser] = await Promise.all([page.waitForEvent('filechooser'), press('#empty-hint-' + id)]);
            assert.equal(await chooser.element().getAttribute('id'), input);
            await chooser.setFiles([]);
        }
        assert.ok(await page.isVisible('#empty-hint-quick'));
        await press('#empty-hint-title');
        assert.ok(!await page.isVisible('#empty-hint-quick'));
        await press('#empty-hint-close');
        assert.ok(!await page.isVisible('#empty-hint'));
        console.log('PASS @' + width + ' compact toolbar and collapsible file shortcuts');
        await press('#file-menu-btn');
        for (const id of ['open-btn','save-btn','import-csv-btn','export-csv-btn','export-kml-btn','add-pin-btn','toggle-info-btn','delete-all-btn']) {
            assert.ok(await page.isVisible('#' + id), id);
        }
        await press('#toggle-info-btn');
        await press('#close-info-btn');
        await press('#survey-tools-btn');
        assert.equal(await page.locator('#survey-tools nav button[id^="tab-"]').count(), 9);
        assert.equal(await page.locator('#survey-tools nav button:visible').count(), 6);
        for (const id of ['analysis','routing','flow','tmc','gis','cases','views','plan','display']) {
            if (['gis','cases','views','plan'].includes(id)) await press('#survey-more');
            await press('#tab-' + id);
            assert.equal(await page.getAttribute('#tab-' + id, 'aria-pressed'), 'true');
            assert.ok(await page.isVisible('#survey-' + id));
            assert.equal(await page.getAttribute('#survey-more', 'aria-expanded'), 'false');
            assert.ok(await page.evaluate(() => surveyTools.scrollWidth <= surveyTools.clientWidth + 1), id);
        }
        await shot('layers');
        await press('#toggle-layers-btn');
        await visible('#layer-panel');
        assert.equal(await page.locator('#layer-options [data-basemap]').count(), 12);
        await press('#toggle-layers-btn');
        await press('#survey-close');
        console.log('PASS @' + width + ' toolbar, project commands, nine survey tabs and map backgrounds');

        await press('#quick-pin-btn');
        const bar = await visible('#quick-pin-bar');
        assert.ok(bar.y > (await visible('#finder')).y + 100);
        assert.match(await page.innerText('#quick-pin-next'), /TMC-01/);
        await visible('#quick-pin-done');
        await visible('#quick-pin-next');
        await shot('quick');
        await place(Math.round(width / 2), Math.round(height * .45));
        await page.waitForFunction(() => markers.length === 1);
        await press('#quick-pin-done');
        const pin = '.leaflet-marker-icon[aria-label^="TMC-01"]';
        const panel = mobile ? '#station-sheet' : '.pin-popup';
        await press(pin);
        await visible(panel + ' .pin-card');
        await press(panel + ' [data-pin=edit]');
        await page.fill('#pin-label-input', 'แยกปทุมวัน');
        await visible('#save-pin-btn');
        await press('#save-pin-btn');
        await press(pin);
        assert.equal(await page.innerText(panel + ' .pin-name'), 'TMC-01 · แยกปทุมวัน');
        // Leaflet removes the former tooltip after its fade-out finishes.
        await page.waitForSelector('.pin-label:visible', { state: 'hidden' });
        await visible(panel + ' [data-pin=tmc]');
        await shot('pin');
        await press(panel + ' [data-pin=radius]');
        await page.fill('#radius-input', '150');
        await press('#add-radius-btn');
        await press('#close-radius-modal-btn');
        assert.equal((await state()).markers[0].radii[0].distance, 150);
        await press(pin);
        await press(panel + ' [data-pin=tmc]');
        assert.equal(await page.inputValue('#tmc-name'), 'แยกปทุมวัน');
        await press('#tmc-cancel');
        assert.equal((await state()).survey.tmc.length, 0);
        await press('#toggle-points');
        assert.match(await page.innerText('#point-rows'), /แยกปทุมวัน/);
        await press('#close-points');
        console.log('PASS @' + width + ' pin, name, radius, TMC shortcut and point list');

        await press('#toggle-tool-panel-btn');
        await press('#draw-rectangle-btn');
        await press('#cancel-drawing');
        assert.equal((await state()).shapes.length, 0);
        await press('#toggle-tool-panel-btn');
        await press('#draw-polyline-btn');
        await place(65, 180);
        // Leaflet.draw ignores new vertices for 50 ms after the previous click.
        await page.waitForTimeout(100);
        await place(135, 215);
        await page.waitForTimeout(100);
        await place(206, 179);
        await press('#finish-drawing');
        assert.equal((await state()).shapes.length, 1);
        assert.equal(await page.evaluate(() => drawnItems.getLayers()[0].getLatLngs().length), 3);
        await press('#undo-btn');
        assert.equal((await state()).shapes.length, 0);
        await press('#redo-btn');
        assert.equal((await state()).shapes.length, 1);
        await press('#export-image-btn');
        assert.equal(await page.isVisible('#map-dock'), false);
        await visible('#export-run-btn');
        await press('#export-cancel-btn');
        await visible('#map-dock');
        await page.waitForFunction(() => JSON.parse(localStorage.getItem('map-tools-classic:autosave'))?.shapes?.length === 1);
        await page.reload();
        await page.waitForSelector(pin);
        assert.equal((await state()).markers[0].radii[0].distance, 150);
        assert.equal((await state()).shapes.length, 1);
        assert.deepEqual(errors, []);
        console.log('PASS @' + width + ' finish/cancel drawing, undo, redo, export controls and autosave reload');
        await page.close();
    }
} finally {
    await browser.close();
}
