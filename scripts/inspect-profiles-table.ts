import { chromium } from 'playwright';

async function main() {
  const browser = await chromium.launch({ headless: false, args: ['--start-maximized', '--window-size=1920,1080'] });
  const context = await browser.newContext({ viewport: { width: 1920, height: 1000 } });
  const page = await context.newPage();

  await page.goto('https://automationzone.qaops.smartersaas.com:9000/surpaas/', { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(3000);
  await page.locator('#loginForm\\:username').waitFor({ state: 'visible', timeout: 30000 });
  await page.locator('#loginForm\\:username').fill('dinesh@corenttech.com');
  await page.locator('#loginForm\\:password').fill('Corent@123$#');
  await page.locator('#loginForm\\:loginButton').click();
  await page.waitForLoadState('networkidle', { timeout: 60000 });
  await page.waitForTimeout(10000);

  await page.locator('#menuCLinkForm\\:appsaascCmdLink').scrollIntoViewIfNeeded();
  await page.locator('#menuCLinkForm\\:appsaascCmdLink').click({ force: true });
  await page.waitForTimeout(6000);
  await page.locator('#mainPanel_blocker').waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(4000);

  // Find the profiles data table (the one with PROFILE / TYPE / APPLICATION headers)
  console.log('\n=== PROFILE TABLE — cells after "APPLICATION" header ===');
  const tableData = await page.evaluate(() => {
    // Find the table containing "PROFILE" and "APPLICATION" headers
    const tables = Array.from(document.querySelectorAll('table, [class*="MuiTable"], [role="table"]'));
    for (const table of tables) {
      const txt = (table.textContent || '');
      if (txt.includes('PROFILE') && txt.includes('APPLICATION') && txt.includes('PROFILE STATUS')) {
        // Get data cells
        const cells = table.querySelectorAll('td, [class*="MuiTableCell"], [role="cell"], [role="gridcell"]');
        return Array.from(cells).map(c => (c.textContent || '').trim()).filter(t => t.length > 0 && t.length < 60).slice(0, 40);
      }
    }
    return ['table not found'];
  });
  tableData.forEach((c, i) => console.log(`[${i}] "${c}"`));

  // Also try: any clickable text in the profiles area that's a profile name
  console.log('\n=== CLICKABLE PROFILE NAMES (links/spans in table) ===');
  const names = await page.evaluate(() => {
    const region = Array.from(document.querySelectorAll('div')).find(d => (d.textContent || '').includes('APPLICATION PROFILES') || (d.textContent || '').includes('Manage access profiles'));
    if (!region) return ['region not found'];
    const clickables = region.querySelectorAll('a, span[class*="link"], [class*="clickable"], td a, [role="cell"] span');
    return Array.from(clickables).map(c => (c.textContent || '').trim()).filter(t => t.length > 2 && t.length < 50).slice(0, 20);
  });
  names.forEach((n, i) => console.log(`[${i}] "${n}"`));

  await page.screenshot({ path: 'reports/screenshots/profiles-table-full.png', fullPage: true });
  await page.waitForTimeout(12000);
  await browser.close();
}

main();
