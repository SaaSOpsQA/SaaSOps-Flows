import { chromium } from 'playwright';

async function main() {
  const browser = await chromium.launch({ headless: false, args: ['--start-maximized', '--window-position=0,0', '--window-size=1920,1080'] });
  const context = await browser.newContext({ viewport: null });
  const page = await context.newPage();

  await page.goto('https://automationzone.surpaassaas.com/surpaas/', { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(5000);
  await page.locator('input[name="username"]').first().fill('dinesh@corenttech.com');
  await page.locator('input[name="password"]').first().fill('Corent@123$#');
  await page.locator('button:has-text("Sign In")').first().click();
  await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(12000);

  console.log('Logged in. Clicking SaaS Operation...');
  const saasOps = page.locator('a:has-text("SaaS Operation"), span:has-text("SaaS Operation"), li:has-text("SaaS Operation")').first();
  await saasOps.click({ force: true });
  await page.waitForTimeout(6000);
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});

  console.log('URL:', page.url());

  console.log('\n=== VISIBLE TEXT AFTER SAAS OPERATION ===');
  const text = await page.evaluate(() => document.body.innerText.substring(0, 2500));
  console.log(text.substring(0, 2000));

  console.log('\n=== BUTTONS ===');
  const btns = await page.evaluate(() => {
    const els = document.querySelectorAll('button, a[role="button"], .MuiButton-root');
    return Array.from(els).filter(el => el.offsetWidth > 0).map(el => ({ id: el.id, text: (el.textContent || '').trim().substring(0, 40) })).filter(b => b.text.length > 0).slice(0, 25);
  });
  btns.forEach((b, i) => console.log(`[${i}] id="${b.id}" text="${b.text}"`));

  console.log('\n=== TABS / SECTIONS ===');
  const tabs = await page.evaluate(() => {
    const els = document.querySelectorAll('[role="tab"], .ui-tabmenuitem, a[class*="tab"], [class*="Tab"]');
    return Array.from(els).filter(el => el.offsetWidth > 0).map(el => (el.textContent || '').trim().substring(0, 40)).filter(t => t.length > 0).slice(0, 15);
  });
  tabs.forEach((t, i) => console.log(`[${i}] "${t}"`));

  await page.screenshot({ path: 'reports/screenshots/saasops-content.png', fullPage: true });
  await page.waitForTimeout(10000);
  await browser.close();
}

main();
