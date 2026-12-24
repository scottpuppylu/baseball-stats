// WO-37 (PO-341/342): one menu holds every page, 搜尋 and the tools panel. Phones and desktops open it with 更多 in the bar,
// tablets with ☰ 更多 in the top line. Tests go through the same taps a person makes.
async function openMenu(page) {
  if (await page.locator('body.ui-nav-open').count()) return;
  // Which button opens it goes by width, not by which one happens to be drawn first while the page is still building.
  const tablet = await page.evaluate(() => innerWidth >= 768 && innerWidth < 1280);
  await page.locator(tablet ? '#uiDrawerToggle' : '#uiMoreNavigation').click();
  await page.locator('#mainNavigation').waitFor({state: 'visible'});
}
async function openPageFromMenu(page, key) { await openMenu(page); await page.locator(`#btnTab${key}`).click(); }
// id: flSearchButton (搜尋) or flToolsButton (日期、背景與工具)
async function openTool(page, id) { await openMenu(page); await page.locator(`.ua-nav-tools [data-open="${id}"]`).click(); await page.waitForTimeout(120); }
module.exports = {openMenu, openPageFromMenu, openTool};
