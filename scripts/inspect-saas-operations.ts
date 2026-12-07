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

  console.log('Logged in. Navigating to SaaS Operations...');

  // Click SaaS Operations
  await page.locator('#mainPanel_blocker').waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
  await page.locator('#menuCLinkForm\\:appsaascCmdLink').scrollIntoViewIfNeeded();
  await page.locator('#menuCLinkForm\\:appsaascCmdLink').click({ force: true });
  await page.waitForTimeout(5000);
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
  await page.locator('#mainPanel_blocker').waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(3000);

  console.log('\n=== SAAS OPERATIONS — VISIBLE TEXT ===');
  const text = await page.evaluate(() => document.body.innerText.substring(0, 3000));
  console.log(text.substring(0, 2500));

  // All buttons and links
  console.log('\n=== BUTTONS / LINKS ===');
  const clickables = await page.evaluate(() => {
    const els = document.querySelectorAll('button, a, [role="button"], .MuiButtonBase-root');
    return Array.from(els)
      .filter(el => el.offsetWidth > 0 && el.offsetHeight > 0)
      .map(el => ({ tag: el.tagName, id: el.id, text: (el.textContent || '').trim().substring(0, 50), className: el.className.substring(0, 60) }))
      .filter(el => el.text.length > 0)
      .slice(0, 40);
  });
  clickables.forEach((c, i) => console.log(`[${i}] <${c.tag}> id="${c.id}" text="${c.text}"`));

  // Look for "Create Profile" / "Setup" / "Application Profile" buttons
  console.log('\n=== PROFILE/SETUP RELATED ===');
  const profileEls = await page.evaluate(() => {
    const els = document.querySelectorAll('*');
    return Array.from(els)
      .filter(el => {
        const t = (el.textContent || '').toLowerCase();
        return el.offsetWidth > 0 && el.children.length < 3 &&
          (t.includes('profile') || t.includes('setup') || t.includes('create')) && t.length < 60;
      })
      .map(el => ({ tag: el.tagName, id: el.id, text: (el.textContent || '').trim().substring(0, 55), className: el.className.substring(0, 50) }))
      .slice(0, 25);
  });
  profileEls.forEach((e, i) => console.log(`[${i}] <${e.tag}> id="${e.id}" text="${e.text}"`));

  await page.screenshot({ path: 'reports/screenshots/saas-operations-page.png', fullPage: true });
  console.log('\nScreenshot saved');
  await page.waitForTimeout(10000);
  await browser.close();
}

main();
