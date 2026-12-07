import { chromium } from 'playwright';

async function main() {
  const browser = await chromium.launch({ headless: false, args: ['--start-maximized'] });
  const context = await browser.newContext({ viewport: null });
  const page = await context.newPage();

  // Login
  await page.goto('https://automationzone.qaops.smartersaas.com:9000/surpaas/', { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(3000);
  await page.locator('#loginForm\\:username').waitFor({ state: 'visible', timeout: 30000 });
  await page.locator('#loginForm\\:username').fill('dinesh@corenttech.com');
  await page.locator('#loginForm\\:password').fill('Corent@123$#');
  await page.locator('#loginForm\\:loginButton').click();
  await page.waitForLoadState('networkidle', { timeout: 60000 });
  await page.waitForTimeout(10000);

  // Navigate to SaaS Operations
  await page.locator('#menuCLinkForm\\:appsaascCmdLink').scrollIntoViewIfNeeded();
  await page.locator('#menuCLinkForm\\:appsaascCmdLink').click({ force: true });
  await page.waitForTimeout(5000);
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
  await page.locator('#mainPanel_blocker').waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(3000);

  // Click Create Profile
  console.log('Clicking Create Profile...');
  await page.locator('button:has-text("Create Profile")').first().click();
  await page.waitForTimeout(4000);

  // Inspect the flow selection dialog
  console.log('\n=== FLOW SELECTION — VISIBLE TEXT ===');
  const text = await page.evaluate(() => document.body.innerText.substring(0, 3500));
  console.log(text.substring(0, 3000));

  // All clickable cards/options
  console.log('\n=== FLOW OPTIONS / CARDS ===');
  const cards = await page.evaluate(() => {
    const els = document.querySelectorAll('div, button, a, li, [role="button"], [class*="card"], [class*="option"], [class*="tile"]');
    return Array.from(els)
      .filter(el => {
        const t = (el.textContent || '').toLowerCase();
        return el.offsetWidth > 0 && el.offsetHeight > 0 && el.children.length < 5 &&
          (t.includes('onboard') || t.includes('multi-tenant') || t.includes('single') || t.includes('monetiz') || t.includes('aify') || t.includes('cloud operations') || t.includes('get started'));
      })
      .map(el => ({ tag: el.tagName, id: el.id, text: (el.textContent || '').trim().substring(0, 80), className: el.className.substring(0, 60) }))
      .slice(0, 25);
  });
  cards.forEach((c, i) => console.log(`[${i}] <${c.tag}> id="${c.id}" text="${c.text}"`));

  console.log('\n=== BUTTONS ===');
  const buttons = await page.evaluate(() => {
    const els = document.querySelectorAll('button, .MuiButton-root, a.ui-button');
    return Array.from(els)
      .filter(el => el.offsetWidth > 0 && el.offsetHeight > 0)
      .map(el => ({ tag: el.tagName, id: el.id, text: (el.textContent || '').trim().substring(0, 40) }))
      .filter(el => el.text.length > 0);
  });
  buttons.forEach((b, i) => console.log(`[${i}] <${b.tag}> id="${b.id}" text="${b.text}"`));

  await page.screenshot({ path: 'reports/screenshots/flow-selection.png', fullPage: true });
  console.log('\nScreenshot saved');
  await page.waitForTimeout(12000);
  await browser.close();
}

main();
