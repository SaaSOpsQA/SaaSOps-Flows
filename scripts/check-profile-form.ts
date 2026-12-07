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

  await page.locator('a:has-text("SaaS Operation"), span:has-text("SaaS Operation")').first().click({ force: true });
  await page.waitForTimeout(6000);
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});

  // Click Create Profile
  console.log('Clicking Create Profile...');
  await page.locator('button:has-text("Create Profile")').first().click();
  await page.waitForTimeout(4000);

  // Inspect — is there a flow selection first, or direct form?
  console.log('\n=== AFTER CREATE PROFILE — VISIBLE TEXT ===');
  const text = await page.evaluate(() => document.body.innerText.substring(0, 2000));
  console.log(text.substring(0, 1500));

  console.log('\n=== BUTTONS ===');
  const btns = await page.evaluate(() => {
    const els = document.querySelectorAll('button, a[role="button"], .MuiButton-root');
    return Array.from(els).filter(el => el.offsetWidth > 0).map(el => ({ id: el.id, text: (el.textContent || '').trim().substring(0, 40) })).filter(b => b.text.length > 0).slice(0, 25);
  });
  btns.forEach((b, i) => console.log(`[${i}] id="${b.id}" text="${b.text}"`));

  console.log('\n=== INPUTS ===');
  const inputs = await page.evaluate(() => {
    const els = document.querySelectorAll('input, textarea');
    return Array.from(els).filter(el => el.offsetWidth > 0).map(el => ({ id: el.id, name: (el as HTMLInputElement).name, placeholder: (el as HTMLInputElement).placeholder, type: (el as HTMLInputElement).type }));
  });
  inputs.forEach((inp, i) => console.log(`[${i}] id="${inp.id}" name="${inp.name}" type="${inp.type}" placeholder="${inp.placeholder}"`));

  await page.screenshot({ path: 'reports/screenshots/profile-form-newzone.png', fullPage: true });
  await page.waitForTimeout(12000);
  await browser.close();
}

main();
