import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const browser = await chromium.launch();
const page = await browser.newPage({viewport:{width:1280,height:920},hasTouch:true});
page.setDefaultTimeout(15000);
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.route('https://tile.openstreetmap.org/**', r=>r.fulfill({
    headers:{'Access-Control-Allow-Origin':'*'}, contentType:'image/svg+xml',
    body:'<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#dde8ee"/></svg>'
}));
const click = id => page.click('#'+id);
const shot = name => page.screenshot({path:process.env.OUT_DIR+'/'+name+'.png'});
const start = async () => {
    await page.goto(process.env.BASE_URL);
    await page.evaluate(()=>document.fonts.ready);
    await page.waitForFunction(()=>typeof tmc !== 'undefined');
};
const tools = async tab => {
    if (!await page.isVisible('#survey-tools')) await click('survey-tools-btn');
    if (!await page.isVisible('#tab-'+tab)) await click('survey-more');
    await click('tab-'+tab);
};
const fileAction = async id => {
    if(!await page.isVisible('#file-menu')) await click('file-menu-btn');
    await click(id);
};
const data = () => page.evaluate(()=>serializeProject().survey);
const open = async file => {
    const [picker]=await Promise.all([page.waitForEvent('filechooser'),fileAction('open-btn')]);
    await picker.setFiles(file);
};
const download = async action => {
    const [file]=await Promise.all([page.waitForEvent('download'), action()]);
    return readFile(await file.path(),'utf8');
};
const fixture = value => ({name:'survey.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))});
const escape = () => page.keyboard.press('Escape');

try {
    await start();
    await tools('tmc');
    await click('tmc-add');
    await click('tmc-stop');
    assert.ok(!await page.isVisible('#tmc-place'));
    await tools('tmc');
    await click('tmc-add');
    await page.mouse.click(460,420);
    await page.fill('#tmc-name','แยกตลาด');
    await page.fill('#tmc-1-am','145');
    await page.locator('#arm-editor summary').click();
    await page.fill('#arm-angle','12');
    await page.keyboard.press('Tab');
    await click('arm-reset');
    assert.equal(await page.inputValue('#arm-angle'),'0');
    await click('tmc-save');
    await tools('tmc');
    await click('tmc-fit');
    const initial = await data();
    assert.equal(initial.tmc[0].counts[1].am,145);
    assert.equal(initial.tmc[0].angles[0],null);
    console.log('PASS cancel placement, restore arm angles, preserve entered volume and locate diagrams');

    await click('export-image-btn');
    await click('frame-align');
    await click('align-all');
    await click('align-lock');
    await escape();
    assert.ok(!await page.isVisible('#align-panel'));
    assert.ok(await page.isVisible('#export-panel'));
    assert.equal(await page.evaluate(()=>tmc.serialize()[0].layoutLocked),true);
    await click('frame-align');
    await click('align-all');
    await click('align-unlock');
    await click('align-done');
    await page.locator('.tmc-handle').first().click();
    await escape();
    assert.ok(!await page.isVisible('#tmc-sizer'));
    assert.ok(await page.isVisible('#export-panel'));
    await escape();
    assert.ok(!await page.isVisible('#export-panel'));
    assert.deepEqual(await data(),initial);
    console.log('PASS Escape closes only the active alignment or size controls and then the frame');

    await tools('cases');
    await page.fill('#case-name','ทางเลือก 1');
    await click('case-copy');
    await page.fill('#case-name','ปัจจุบัน');
    await click('case-rename');
    assert.match(await page.innerText('#case-error'),/ไม่ซ้ำ/);
    await page.fill('#case-name','ทางเลือกใหม่');
    await click('case-rename');
    assert.equal(await page.inputValue('#case-select'),'ทางเลือกใหม่');
    await click('case-compare');
    await page.setViewportSize({width:320,height:568});
    await page.tap('#comparison-swap');
    assert.equal(await page.inputValue('#comparison-before'),'ทางเลือกใหม่');
    await shot('comparison-mobile');
    await page.tap('#comparison-close');
    await click('case-delete');
    await page.click('#action-confirm [value=cancel]');
    assert.equal((await data()).scenarios.length,2);
    await click('case-delete');
    await page.click('#action-confirm [value=accept]');
    assert.equal((await data()).scenarios.length,1);
    assert.ok(await page.isDisabled('#case-delete'));
    await click('survey-close');
    await page.setViewportSize({width:1280,height:920});
    await click('undo-btn');
    assert.equal((await data()).active,'ทางเลือกใหม่');
    await click('redo-btn');
    assert.equal((await data()).active,'ปัจจุบัน');
    console.log('PASS rename, compare, touch close, cancel and confirm scenario deletion, undo and redo');

    const project = JSON.parse(await download(()=>fileAction('save-btn')));
    await fileAction('delete-all-btn');
    await click('cancel-delete-all-btn');
    assert.equal((await data()).tmc.length,1);
    await fileAction('delete-all-btn');
    await click('confirm-delete-all-btn');
    assert.equal((await data()).tmc.length,0);
    await open(fixture(project));
    await page.waitForFunction(()=>tmc.count===1);
    assert.deepEqual((await data()).tmc,project.survey.tmc);
    const saved = await page.evaluate(()=>localStorage.getItem(AUTOSAVE_KEY));
    assert.deepEqual(JSON.parse(saved).survey.tmc,project.survey.tmc);
    const invalid = {...project,survey:{...project.survey,tmc:[],plan:{src:'corrupt',nw:[13,100],se:[14,99]}}};
    await open(fixture(invalid));
    await page.waitForFunction(()=>getEl('app-toast').textContent.includes('เปิดไฟล์นี้ไม่ได้'));
    assert.deepEqual((await data()).tmc,project.survey.tmc);
    assert.equal(await page.evaluate(()=>localStorage.getItem(AUTOSAVE_KEY)),saved);
    await page.reload();
    await page.waitForFunction(()=>tmc.count===1);
    assert.deepEqual((await data()).tmc,project.survey.tmc);
    console.log('PASS real file chooser, cancel clear, restore project and reject an unreadable site plan without data loss');

    const original = '{"app":"map-tools-classic","markers":[';
    await page.addInitScript(raw=>{
        if(!sessionStorage.getItem('seeded')) {
            sessionStorage.setItem('seeded','1');
            localStorage.setItem('map-tools-classic:autosave',raw);
        }
    },original);
    await page.setViewportSize({width:320,height:568});
    await page.reload();
    await page.waitForSelector('#save-warning');
    assert.equal(await download(()=>click('backup-btn')),original);
    const warning = await page.locator('#save-warning').boundingBox();
    const header = await page.locator('#finder').boundingBox();
    assert.ok(warning.y >= header.y + header.height);
    await shot('recovery-mobile');
    await open(fixture(project));
    await page.waitForFunction(()=>tmc.count===1 && getEl('save-warning').hidden);
    await page.reload();
    assert.equal(await download(()=>fileAction('restore-original')),original);
    assert.deepEqual((await data()).tmc,project.survey.tmc);
    assert.deepEqual(errors,[]);
    console.log('PASS unreadable autosave downloads original bytes before and after a new project on mobile');
} finally {
    await browser.close();
}
