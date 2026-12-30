import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { crc32 } from 'node:zlib';
import { chromium } from 'playwright';
import { clickTool } from './toolbar.mjs';

// A valid one-pixel PNG with a tEXt chunk sized to reach the exact upload limit.
function planPng(mib) {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64');
    const chunk = Buffer.alloc(mib * 1024 * 1024 - png.length, 65);
    chunk.writeUInt32BE(chunk.length - 12);
    chunk.write('tEXtDescription\0', 4);
    chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
    return Buffer.concat([png.subarray(0, -12), chunk, png.subarray(-12)]);
}

const browser = await chromium.launch();
const page = await browser.newPage();
page.setDefaultTimeout(15000);
const errors = [];
page.on('pageerror', error => errors.push(error.message));
const stored = () => page.evaluate(() => localStorage.getItem(AUTOSAVE_KEY));
async function upload(size) {
    const replacing = await page.evaluate(() => !!planOverlay.data);
    const name = size + '.png';
    await page.setInputFiles('#plan-file', { name, mimeType: 'image/png', buffer: planPng(size) });
    if (replacing) await page.click('#action-confirm [value=accept]');
    await page.waitForFunction(n => planOverlay.data?.name === n, name);
}
async function waitSaved(name) {
    await page.waitForFunction(n => !getEl('save-warning').hidden ||
        JSON.parse(localStorage.getItem(AUTOSAVE_KEY))?.survey.plan?.name === n, name);
    assert.equal(await page.isVisible('#save-warning'), false, await page.textContent('#save-error'));
}
async function download(button) {
    const [file] = await Promise.all([page.waitForEvent('download'), clickTool(page, button)]);
    return JSON.parse(await readFile(await file.path(), 'utf8'));
}
function checkImage(data, size) {
    const plan = data.survey.plan;
    assert.equal(plan.name, size + '.png');
    assert.ok(plan.src === 'data:image/png;base64,' + planPng(size).toString('base64'));
    assert.equal(plan.imageKey, undefined);
}

try {
    await page.goto(process.env.BASE_URL);
    for (const size of [4, 5]) {
        await upload(size);
        await waitSaved(size + '.png');
        await page.reload();
        await page.waitForFunction(n => planOverlay.data?.name === n &&
            document.querySelector('img.site-plan')?.naturalWidth === 1, size + '.png');
        checkImage(await download('#save-btn'), size);
        console.log('PASS ' + size + ' MiB site plan survives reload and portable JSON download byte for byte');
    }
    const backup = await stored();
    await page.evaluate(() => {
        window.originalOpen = IDBFactory.prototype.open;
        IDBFactory.prototype.open = () => { throw new DOMException('Blocked', 'SecurityError'); };
    });
    await upload(4);
    await page.waitForSelector('#save-warning');
    assert.ok((await stored()) === backup);
    checkImage(await download('#backup-btn'), 4);
    await page.evaluate(() => {
        IDBFactory.prototype.open = window.originalOpen;
        autosaveNow();
    });
    await page.waitForFunction(() => getEl('save-warning').hidden);
    await waitSaved('4.png');
    console.log('PASS blocked image storage retains the previous backup, offers the current file and retries');

    await page.click('#undo-btn');
    await waitSaved('5.png');
    await page.click('#redo-btn');
    await waitSaved('4.png');
    const portable = await download('#save-btn');
    checkImage(portable, 4);
    const fresh = await browser.newPage();
    await fresh.goto(process.env.BASE_URL);
    await fresh.setInputFiles('#file-input', { name: 'plan.json', mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(portable)) });
    await fresh.waitForFunction(() => document.querySelector('img.site-plan')?.naturalWidth === 1);
    await fresh.waitForFunction(() => !!localStorage.getItem(AUTOSAVE_KEY));
    await fresh.reload();
    await fresh.waitForFunction(() => planOverlay.data?.name === '4.png');
    console.log('PASS replacement, undo, redo and opening in a fresh browser preserve the embedded plan');

    const original = await fresh.evaluate(() => localStorage.getItem(AUTOSAVE_KEY));
    await fresh.addInitScript(() => {
        if (location.hash === '#blocked') {
            IDBFactory.prototype.open = () => { throw new DOMException('Blocked', 'SecurityError'); };
        }
    });
    await fresh.evaluate(() => { location.hash = 'blocked'; });
    await fresh.reload();
    await fresh.waitForSelector('#save-warning');
    assert.equal(await fresh.evaluate(() => {
        autosaveNow();
        return localStorage.getItem(AUTOSAVE_KEY);
    }), original);
    await fresh.evaluate(() => { location.hash = ''; });
    await fresh.reload();
    await fresh.waitForFunction(() => planOverlay.data?.name === '4.png');
    assert.deepEqual(errors, []);
    console.log('PASS a blocked read cannot replace the recoverable plan with an empty project');
} finally {
    await browser.close();
}
