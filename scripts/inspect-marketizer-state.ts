import { chromium } from 'playwright';

async function main() {
  const browser = await chromium.launch({ headless: false, args: ['--start-maximized'] });
  const context = await browser.newContext({ viewport: null });
  const page = await context.newPage();

  // Login
  await page.goto('https://automationzone.surpaassaas.com/surpaas/', { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(3000);
  await page.locator('#loginForm\\:username').waitFor({ state: 'visible', timeout: 30000 });
  await page.locator('#loginForm\\:username').fill('dinesh@corenttech.com');
  await page.locator('#loginForm\\:password').fill('Corent@123$#');
  await page.locator('#loginForm\\:loginButton').click();
  await page.waitForLoadState('networkidle', { timeout: 60000 });
  await page.waitForTimeout(10000);

  // Navigate to Marketizer
  console.log('Navigating to Marketizer...');
  await page.locator('#mainPanel_blocker').waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
  await page.locator('#menuCLinkForm\\:appMarketizercCmdLink').click({ force: true });
  await page.waitForTimeout(5000);
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
  await page.locator('#mainPanel_blocker').waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(3000);

  // Screenshot
  await page.screenshot({ path: 'reports/screenshots/marketizer-page.png', fullPage: true });

  // Get all visible text
  console.log('\n=== VISIBLE TEXT ON MARKETIZER ===');
  const text = await page.evaluate(() => document.body.innerText.substring(0, 4000));
  console.log(text.substring(0, 3000));

  // All visible buttons and links
  console.log('\n=== ALL VISIBLE CLICKABLE ELEMENTS ===');
  const clickables = await page.evaluate(() => {
    const els = document.querySelectorAll('button, a, [role="button"], .MuiButtonBase-root');
    return Array.from(els)
      .filter(el => el.offsetWidth > 0 && el.offsetHeight > 0)
      .map(el => ({
        tag: el.tagName,
        id: el.id,
        text: (el.textContent || '').trim().substring(0, 60),
        className: el.className.substring(0, 80),
        href: (el as HTMLAnchorElement).href || '',
      }))
      .filter(el => el.text.length > 0)
      .slice(0, 40);
  });
  clickables.forEach((c, i) => console.log(`[${i}] <${c.tag}> id="${c.id}" text="${c.text}" class="${c.className.substring(0, 50)}"`));

  // Look for cards/tiles with publishement names
  console.log('\n=== CARDS / PUBLISHEMENT TILES ===');
  const cards = await page.evaluate(() => {
    const els = document.querySelectorAll('[class*="card"], [class*="Card"], [class*="tile"], [class*="Tile"], [class*="offer"], [class*="Offer"], .ui-panel-content');
    return Array.from(els)
      .filter(el => el.offsetWidth > 0 && el.offsetHeight > 0 && (el.textContent || '').trim().length > 5)
      .map(el => ({
        tag: el.tagName,
        id: el.id,
        className: el.className.substring(0, 80),
        text: (el.textContent || '').trim().substring(0, 100),
      }))
      .slice(0, 15);
  });
  cards.forEach((c, i) => console.log(`[${i}] <${c.tag}> id="${c.id}" class="${c.className.substring(0, 50)}" text="${c.text.substring(0, 80)}"`));

  console.log('\nDone');
  await page.waitForTimeout(5000);
  await browser.close();
}

main();
