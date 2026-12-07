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

  // Click "Create Profile"
  console.log('Clicking Create Profile...');
  const createProfileBtn = page.locator('button:has-text("Create Profile")').first();
  await createProfileBtn.scrollIntoViewIfNeeded();
  await createProfileBtn.click();
  await page.waitForTimeout(5000);
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});

  // Inspect the profile creation form/sidebar
  console.log('\n=== CREATE PROFILE FORM — VISIBLE TEXT ===');
  const text = await page.evaluate(() => document.body.innerText.substring(0, 3000));
  console.log(text.substring(0, 2500));

  console.log('\n=== VISIBLE INPUTS ===');
  const inputs = await page.evaluate(() => {
    const els = document.querySelectorAll('input, textarea, select');
    return Array.from(els)
      .filter(el => el.offsetWidth > 0 && el.offsetHeight > 0)
      .map(el => ({ tag: el.tagName, type: (el as HTMLInputElement).type || '', id: el.id, name: (el as HTMLInputElement).name || '', placeholder: (el as HTMLInputElement).placeholder || '' }));
  });
  inputs.forEach((inp, i) => console.log(`[${i}] <${inp.tag}> type="${inp.type}" id="${inp.id}" name="${inp.name}" placeholder="${inp.placeholder}"`));

  console.log('\n=== LABELS ===');
  const labels = await page.evaluate(() => {
    const els = document.querySelectorAll('label, .MuiFormLabel-root, .ui-outputlabel');
    return Array.from(els)
      .filter(el => el.offsetWidth > 0 && el.offsetHeight > 0)
      .map(el => ({ text: (el.textContent || '').trim(), htmlFor: (el as HTMLLabelElement).htmlFor || '' }))
      .filter(l => l.text.length > 0 && l.text.length < 60);
  });
  labels.forEach((l, i) => console.log(`[${i}] "${l.text}" for="${l.htmlFor}"`));

  console.log('\n=== BUTTONS ===');
  const buttons = await page.evaluate(() => {
    const els = document.querySelectorAll('button, .MuiButton-root, a.ui-button');
    return Array.from(els)
      .filter(el => el.offsetWidth > 0 && el.offsetHeight > 0)
      .map(el => ({ tag: el.tagName, id: el.id, text: (el.textContent || '').trim().substring(0, 40) }))
      .filter(el => el.text.length > 0);
  });
  buttons.forEach((b, i) => console.log(`[${i}] <${b.tag}> id="${b.id}" text="${b.text}"`));

  await page.screenshot({ path: 'reports/screenshots/create-profile-form.png', fullPage: true });
  console.log('\nScreenshot saved');
  await page.waitForTimeout(12000);
  await browser.close();
}

main();
