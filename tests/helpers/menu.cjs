// WO-37 (PO-341/342): one menu holds every page, 搜尋 and the tools panel. Phones and desktops open it with 更多 in the bar,
// tablets with ☰ 更多 in the top line. Tests go through the same taps a person makes.
async function openMenu(page) {
  if (await page.locator('body.ui-nav-open').count()) return;
  await page.waitForFunction(() => ['uiMoreNavigation', 'uiDrawerToggle'].some(id => document.getElementById(id)?.getClientRects().length)); // the bar is built after load
  const more = page.locator('#uiMoreNavigation');
  await ((await more.isVisible()) ? more : page.locator('#uiDrawerToggle')).click();
  await page.locator('#mainNavigation').waitFor({state: 'visible'});
}
async function openPageFromMenu(page, key) { await openMenu(page); await page.locator(`#btnTab${key}`).click(); }
// id: flSearchButton (搜尋) or flToolsButton (日期、背景與工具)
async function openTool(page, id) { await openMenu(page); await page.locator(`.ua-nav-tools [data-open="${id}"]`).click(); await page.waitForTimeout(120); }
module.exports = {openMenu, openPageFromMenu, openTool};
