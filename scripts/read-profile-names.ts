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

  // Scroll to the profile table
  await page.evaluate(() => {
    const el = Array.from(document.querySelectorAll('*')).find(e => (e.textContent || '').trim() === 'PROFILE');
    if (el) el.scrollIntoView({ block: 'start' });
  });
  await page.waitForTimeout(2000);

  // The profiles table is a React grid. Dump ALL text nodes in the reactCompaas region
  // that are in the table area (below the PROFILE/TYPE/APPLICATION headers).
  console.log('\n=== ALL SHORT TEXT ELEMENTS IN REACT REGION ===');
  const texts = await page.evaluate(() => {
    const react = document.querySelector('#reactCompaas');
    if (!react) return ['no react region'];
    const walker = document.createTreeWalker(react, NodeFilter.SHOW_TEXT);
    const results: string[] = [];
    let node;
    while ((node = walker.nextNode())) {
      const t = (node.textContent || '').trim();
      const parent = node.parentElement;
      if (t.length > 2 && t.length < 40 && parent && parent.offsetWidth > 0) {
        // Skip menu items and common UI text
        if (['SaaS Success','SaaS Operations','Marketizer','Administration','Setup','PROFILE','TYPE','APPLICATION','TAG','ACTIONS','CREATED'].includes(t)) continue;
        results.push(t);
      }
    }
    return [...new Set(results)].slice(0, 50);
  });
  texts.forEach((t, i) => console.log(`[${i}] "${t}"`));

  await page.screenshot({ path: 'reports/screenshots/profile-names.png', fullPage: true });
  await page.waitForTimeout(12000);
  await browser.close();
}

main();
