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

  // Dump the profiles table content
  console.log('\n=== PROFILES TABLE / LIST TEXT ===');
  const text = await page.evaluate(() => {
    const el = document.querySelector('#reactCompaas') as HTMLElement;
    return el ? el.innerText : document.body.innerText;
  });
  // find "PROFILE" table section
  const idx = text.indexOf('PROFILE');
  console.log(text.substring(idx, idx + 1500));

  // List clickable profile rows / links
  console.log('\n=== PROFILE ROW LINKS / ACTIONS ===');
  const rows = await page.evaluate(() => {
    const els = document.querySelectorAll('tr, [class*="row"], a, [role="row"]');
    return Array.from(els)
      .filter(el => {
        const t = (el.textContent || '').trim();
        return el.offsetWidth > 0 && t.length > 3 && t.length < 100 &&
          (t.includes('XMT') || t.includes('Multi') || t.includes('Application'));
      })
      .map(el => ({ tag: el.tagName, id: el.id, className: el.className.toString().substring(0, 50), text: (el.textContent || '').trim().substring(0, 70) }))
      .slice(0, 15);
  });
  rows.forEach((r, i) => console.log(`[${i}] <${r.tag}> id="${r.id}" text="${r.text}"`));

  await page.screenshot({ path: 'reports/screenshots/profiles-list.png', fullPage: true });
  console.log('\nScreenshot: reports/screenshots/profiles-list.png');
  await page.waitForTimeout(15000);
  await browser.close();
}

main();
