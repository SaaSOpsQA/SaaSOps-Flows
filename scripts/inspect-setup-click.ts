import { chromium } from 'playwright';

async function main() {
  const browser = await chromium.launch({ headless: false, args: ['--start-maximized'] });
  const context = await browser.newContext({ viewport: null });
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
  await page.waitForTimeout(5000);
  await page.locator('#mainPanel_blocker').waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(3000);

  await page.locator('button:has-text("Create Profile")').first().click();
  await page.waitForTimeout(4000);
  await page.locator('button:has-text("Get Started")').first().click();
  await page.waitForTimeout(4000);

  // Inspect the "Setup" elements and their clickable structure
  console.log('\n=== SETUP ELEMENTS DETAIL ===');
  const setupDetails = await page.evaluate(() => {
    const els = Array.from(document.querySelectorAll('*')).filter(el => {
      const t = (el.textContent || '').trim();
      return t === 'Setup' && el.offsetWidth > 0 && el.offsetHeight > 0;
    });
    return els.map((el, i) => {
      const rect = el.getBoundingClientRect();
      return {
        idx: i,
        tag: el.tagName,
        className: el.className.substring(0, 70),
        parentTag: el.parentElement?.tagName,
        parentClass: el.parentElement?.className.substring(0, 60),
        grandparentClass: el.parentElement?.parentElement?.className.substring(0, 60),
        pos: `(${Math.round(rect.x)},${Math.round(rect.y)})`,
      };
    });
  });
  setupDetails.forEach(s => console.log(JSON.stringify(s)));

  // Also inspect the card structure and any radio at right
  console.log('\n=== CARDS with "Cloud Operations Management" ===');
  const cards = await page.evaluate(() => {
    const els = Array.from(document.querySelectorAll('div')).filter(el => {
      const t = (el.textContent || '');
      return t.includes('with Cloud Operations Management') && t.length < 400 && el.offsetWidth > 300;
    });
    return els.slice(0, 5).map(el => ({
      className: el.className.substring(0, 80),
      clickable: el.getAttribute('role') || el.onclick ? 'yes' : 'unknown',
      text: (el.textContent || '').trim().substring(0, 100),
    }));
  });
  cards.forEach((c, i) => console.log(`[${i}] class="${c.className}" text="${c.text}"`));

  // Try clicking the FIRST Setup and check if "Selected" appears
  console.log('\n=== Clicking first Setup element ===');
  await page.locator(':text-is("Setup")').first().scrollIntoViewIfNeeded();
  await page.locator(':text-is("Setup")').first().click();
  await page.waitForTimeout(2000);

  const selectedVisible = await page.locator('text="Selected"').first().isVisible().catch(() => false);
  console.log('After clicking Setup — "Selected" badge visible:', selectedVisible);

  const getStartedVisible = await page.locator('button:has-text("Get Started")').last().isVisible().catch(() => false);
  console.log('Get Started button visible:', getStartedVisible);

  await page.screenshot({ path: 'reports/screenshots/setup-click-result.png', fullPage: true });
  await page.waitForTimeout(12000);
  await browser.close();
}

main();
