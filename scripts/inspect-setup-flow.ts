import { chromium } from 'playwright';

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  // Login
  await page.goto('https://automationtest.surpaassaas.com/surpaas/', { waitUntil: 'networkidle', timeout: 60000 });
  await page.locator('#loginForm\\:username').fill('dinesh@corenttech.com');
  await page.locator('#loginForm\\:password').fill('Corent@123$#');
  await page.locator('#loginForm\\:loginButton').click();
  await page.waitForLoadState('networkidle', { timeout: 60000 });
  await page.waitForTimeout(8000);

  // Click SaaS Operations
  await page.locator('#menuCLinkForm\\:appsaascCmdLink').click();
  await page.waitForTimeout(3000);

  // Look for any existing applications or "Your SaaS Landscape" tab content
  console.log('Clicking "Your SaaS Landscape" tab...');
  const landscapeTab = page.locator('a:has-text("Your SaaS Landscape")').first();
  if (await landscapeTab.isVisible()) {
    await landscapeTab.click();
    await page.waitForTimeout(5000);
    await page.waitForLoadState('networkidle', { timeout: 30000 });
  }

  // Get visible text on this tab
  const text = await page.evaluate(() => document.body.innerText.substring(0, 6000));
  console.log('\n=== YOUR SAAS LANDSCAPE TAB ===');
  
  // Extract just the SaaS landscape section
  const start = text.indexOf('SaaS Operations');
  const section = text.substring(start, start + 3000);
  console.log(section);

  // Look for application cards/tiles
  console.log('\n=== APPLICATION TILES/CARDS ===');
  const cards = await page.evaluate(() => {
    const candidates = document.querySelectorAll('[class*="appcard"], [class*="app-card"], [class*="tile"], [class*="product"], [class*="landscape"], .ui-panel');
    return Array.from(candidates)
      .map(el => ({
        tag: el.tagName,
        id: el.id,
        text: (el.textContent || '').trim().substring(0, 100),
        className: el.className.substring(0, 80),
        visible: window.getComputedStyle(el).display !== 'none',
      }))
      .filter(el => el.visible && el.text.length > 2)
      .slice(0, 20);
  });
  cards.forEach((c, i) => console.log(`[${i}] <${c.tag}> id="${c.id}" class="${c.className}" text="${c.text.substring(0, 80)}"`));

  // Check if there are any app names like "AtlasIQ" or "MyEKC" already registered
  console.log('\n=== Searching for AtlasIQ or MyEKC ===');
  const appFound = await page.evaluate(() => {
    const bodyText = document.body.innerHTML;
    return {
      hasAtlasIQ: bodyText.includes('AtlasIQ'),
      hasMyEKC: bodyText.includes('MyEKC'),
      hasSurpaas: bodyText.includes('SURPAAS') || bodyText.includes('Surpaas'),
    };
  });
  console.log(appFound);

  // Look for the "Create Application Profile" button
  console.log('\n=== CREATE APPLICATION PROFILE button ===');
  const createBtn = page.locator('#profilecreationForm\\:create_application_profile_sidebar');
  console.log('Visible:', await createBtn.isVisible());

  // Look for any datatable with application rows
  console.log('\n=== DATA TABLES ===');
  const tables = await page.evaluate(() => {
    const dts = document.querySelectorAll('.ui-datatable');
    return Array.from(dts)
      .map(el => ({
        id: el.id,
        visible: window.getComputedStyle(el).display !== 'none',
        rows: el.querySelectorAll('tbody tr').length,
        headerText: (el.querySelector('thead') as HTMLElement)?.innerText?.substring(0, 200) || 'no header',
      }))
      .filter(dt => dt.visible)
      .slice(0, 10);
  });
  tables.forEach((t, i) => console.log(`[${i}] id="${t.id}" rows=${t.rows} header="${t.headerText}"`));

  await page.screenshot({ path: 'reports/screenshots/landscape.png', fullPage: true });
  await browser.close();
}

main();
