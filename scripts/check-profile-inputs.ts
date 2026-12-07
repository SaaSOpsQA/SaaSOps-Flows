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

  await page.locator('button:has-text("Create Profile")').first().click();
  await page.waitForTimeout(4000);

  // Get Started on Multi-Tenant card
  await page.locator('button:has-text("Get Started")').first().click();
  await page.waitForTimeout(4000);

  // Select With Cloud card by description
  await page.locator('text="Select this if your existing SaaS application is multi-tenant and you want our platform to actively manage your cloud infrastructure."').first().click({ force: true }).catch(() => console.log('desc click failed'));
  await page.waitForTimeout(2000);

  // Click bottom Get Started
  await page.locator('button:has-text("Get Started"), button:has-text("Choose a Model")').last().click({ force: true });
  await page.waitForTimeout(5000);
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});

  // Now inspect the profile form (group / application inputs)
  console.log('\n=== PROFILE FORM INPUTS ===');
  const inputs = await page.evaluate(() => {
    const els = document.querySelectorAll('input, textarea');
    return Array.from(els).filter(el => el.offsetWidth > 0).map(el => ({ id: el.id, name: (el as HTMLInputElement).name, placeholder: (el as HTMLInputElement).placeholder, type: (el as HTMLInputElement).type }));
  });
  inputs.forEach((inp, i) => console.log(`[${i}] id="${inp.id}" name="${inp.name}" type="${inp.type}" placeholder="${inp.placeholder}"`));

  console.log('\n=== LABELS ===');
  const labels = await page.evaluate(() => {
    const els = document.querySelectorAll('label, p, .MuiFormLabel-root, .MuiInputLabel-root');
    return Array.from(els).filter(el => el.offsetWidth > 0).map(el => (el.textContent || '').trim()).filter(t => t.length > 0 && t.length < 40 && (t.toLowerCase().includes('group') || t.toLowerCase().includes('application') || t.toLowerCase().includes('name') || t.toLowerCase().includes('profile')));
  });
  labels.forEach((l, i) => console.log(`[${i}] "${l}"`));

  console.log('\n=== BUTTONS ===');
  const btns = await page.evaluate(() => {
    const els = document.querySelectorAll('button, .MuiButton-root');
    return Array.from(els).filter(el => el.offsetWidth > 0).map(el => ({ id: el.id, text: (el.textContent || '').trim().substring(0, 40) })).filter(b => b.text.length > 0).slice(0, 20);
  });
  btns.forEach((b, i) => console.log(`[${i}] id="${b.id}" text="${b.text}"`));

  await page.screenshot({ path: 'reports/screenshots/profile-inputs-newzone.png', fullPage: true });
  await page.waitForTimeout(12000);
  await browser.close();
}

main();
