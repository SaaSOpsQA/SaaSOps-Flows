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

  // Open existing Default_Profile
  await page.locator('text="Default_Profile"').first().click();
  await page.waitForTimeout(6000);
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});

  // Click "Register Cloud Account" node in the flow diagram
  console.log('Clicking Register Cloud Account node...');
  const regNode = page.locator('text="Register Cloud Account"').first();
  await regNode.scrollIntoViewIfNeeded().catch(() => {});
  await regNode.click();
  await page.waitForTimeout(6000);
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});

  console.log('\n=== REGISTER CLOUD ACCOUNT — VISIBLE TEXT ===');
  const text = await page.evaluate(() => document.body.innerText);
  const idx = text.indexOf('Cloud Account') !== -1 ? text.indexOf('Cloud Account') - 100 : 0;
  console.log(text.substring(idx, idx + 1800));

  console.log('\n=== CLOUD PROVIDER OPTIONS / BUTTONS ===');
  const els = await page.evaluate(() => {
    const items = document.querySelectorAll('button, a, [role="button"], img, [class*="provider"], [class*="Azure"], [class*="aws"]');
    return Array.from(items)
      .filter(el => el.offsetWidth > 0 && el.offsetHeight > 0)
      .map(el => ({ tag: el.tagName, id: el.id, text: (el.textContent || '').trim().substring(0, 40), alt: el.getAttribute('alt') || '', title: el.getAttribute('title') || '' }))
      .filter(e => e.text.length > 0 || e.alt.length > 0 || e.title.length > 0)
      .slice(0, 35);
  });
  els.forEach((e, i) => console.log(`[${i}] <${e.tag}> id="${e.id}" text="${e.text}" alt="${e.alt}" title="${e.title}"`));

  console.log('\n=== INPUTS ===');
  const inputs = await page.evaluate(() => {
    const items = document.querySelectorAll('input, textarea, select');
    return Array.from(items).filter(el => el.offsetWidth > 0).map(el => ({ id: el.id, placeholder: (el as HTMLInputElement).placeholder || '', type: (el as HTMLInputElement).type })).slice(0, 20);
  });
  inputs.forEach((inp, i) => console.log(`[${i}] id="${inp.id}" type="${inp.type}" placeholder="${inp.placeholder}"`));

  await page.screenshot({ path: 'reports/screenshots/register-cloud-step.png', fullPage: true });
  console.log('\nScreenshot saved');
  await page.waitForTimeout(15000);
  await browser.close();
}

main();
