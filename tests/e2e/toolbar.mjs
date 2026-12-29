// Exercise the same menus as users, including hidden controls on small screens.
// The CSV fixtures deliberately keep their original camera and label offsets.
export async function exportOriginalFrame(page) {
    await page.click('#export-run-btn');
    await page.waitForFunction(() => document.querySelector('#crop-warning[open], body.exporting, #export-panel.hidden'));
    if (await page.isVisible('#crop-warning')) await page.click('#crop-warning [value=keep]');
}

export async function openDisplay(page) {
    if (!await page.isVisible('#survey-tools')) await page.click('#survey-tools-btn');
    if (!await page.isVisible('#survey-display')) await page.click('#tab-display');
}

export async function clickTool(page, selector) {
    if (await page.locator('#file-menu ' + selector).count()) {
        if (!await page.isVisible('#file-menu')) await page.click('#file-menu-btn');
    } else if (await page.locator('#main-tool-panel ' + selector).count()) {
        if (!await page.isVisible('#main-tool-panel')) await page.click('#toggle-tool-panel-btn');
    } else if (await page.locator('#survey-display ' + selector).count()) {
        await openDisplay(page);
    }
    await page.click(selector);
    if (['#toggle-labels-btn', '#toggle-legend-btn'].includes(selector)) await page.click('#survey-close');
}
