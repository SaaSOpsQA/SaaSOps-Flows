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

  // Find the search input (placeholder "Search by name...")
  console.log('\n=== SEARCH INPUT ===');
  const searchInputs = await page.evaluate(() => {
    const els = document.querySelectorAll('input');
    return Array.from(els).filter(el => el.offsetWidth > 0).map(el => ({ id: el.id, placeholder: el.placeholder })).filter(i => i.placeholder.toLowerCase().includes('search') || i.placeholder.toLowerCase().includes('name'));
  });
  searchInputs.forEach((s, i) => console.log(`[${i}] id="${s.id}" placeholder="${s.placeholder}"`));

  // Scroll to the profiles table region and screenshot just that
  await page.evaluate(() => {
    const el = Array.from(document.querySelectorAll('*')).find(e => (e.textContent || '').trim() === 'PROFILE' || (e.textContent || '').includes('No profiles found') || (e.textContent || '').includes('APPLICATION PROFILES'));
    if (el) el.scrollIntoView({ block: 'center' });
  });
  await page.waitForTimeout(2000);

  // Now capture all divs that look like table data rows in the profiles React grid
  console.log('\n=== PROFILE GRID ROWS (react divs with profile data) ===');
  const gridRows = await page.evaluate(() => {
    // The profile rows likely have MULTI TENANT type text
    const all = Array.from(document.querySelectorAll('div, tr'));
    return all
      .filter(el => {
        const t = (el.textContent || '');
        return el.offsetWidth > 200 && t.includes('MULTI TENANT') && t.length < 200 && !t.includes('TOTAL');
      })
      .map(el => (el.textContent || '').trim().substring(0, 150))
      .slice(0, 10);
  });
  gridRows.forEach((r, i) => console.log(`[${i}] ${r}`));

  await page.screenshot({ path: 'reports/screenshots/profile-search-area.png', fullPage: true });
  await page.waitForTimeout(12000);
  await browser.close();
}

main();
