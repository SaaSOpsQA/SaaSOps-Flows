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

  // Select With Cloud radio
  const withCloudCard = page.locator('div.MuiBox-root').filter({ hasText: 'with Cloud Operations Management' }).filter({ hasNotText: 'without Cloud Operations Management' }).last();
  const radio = withCloudCard.locator('input[type="radio"], [role="radio"], .MuiRadio-root').last();
  if (await radio.isVisible().catch(() => false)) {
    await radio.click({ force: true });
  }
  await page.waitForTimeout(2000);

  // Click Get Started / Choose a Model
  await page.locator('button:has-text("Get Started"), button:has-text("Choose a Model")').last().click({ force: true });
  await page.waitForTimeout(5000);
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});

  // NOW inspect the profile form
  console.log('\n=== PROFILE FORM — ALL VISIBLE INPUTS ===');
  const inputs = await page.evaluate(() => {
    const els = document.querySelectorAll('input, textarea');
    return Array.from(els)
      .filter(el => el.offsetWidth > 0 && el.offsetHeight > 0)
      .map(el => ({
        tag: el.tagName,
        type: (el as HTMLInputElement).type || '',
        id: el.id,
        name: (el as HTMLInputElement).name || '',
        placeholder: (el as HTMLInputElement).placeholder || '',
        value: (el as HTMLInputElement).value?.substring(0, 40) || '',
        className: el.className.substring(0, 60),
      }));
  });
  inputs.forEach((inp, i) => console.log(`[${i}] <${inp.tag}> type="${inp.type}" id="${inp.id}" placeholder="${inp.placeholder}" value="${inp.value}"`));

  console.log('\n=== LABELS ===');
  const labels = await page.evaluate(() => {
    const els = document.querySelectorAll('label, .MuiFormLabel-root, .ui-outputlabel, p');
    return Array.from(els)
      .filter(el => el.offsetWidth > 0 && el.offsetHeight > 0)
      .map(el => (el.textContent || '').trim())
      .filter(t => t.length > 0 && t.length < 40 && (t.toLowerCase().includes('group') || t.toLowerCase().includes('application') || t.toLowerCase().includes('name') || t.toLowerCase().includes('profile')));
  });
  labels.forEach((l, i) => console.log(`[${i}] "${l}"`));

  console.log('\n=== BUTTONS ===');
  const btns = await page.evaluate(() => {
    const els = document.querySelectorAll('button, .MuiButton-root, a.ui-button');
    return Array.from(els).filter(el => el.offsetWidth > 0).map(el => ({ id: el.id, text: (el.textContent || '').trim().substring(0, 35) })).filter(b => b.text.length > 0);
  });
  btns.forEach((b, i) => console.log(`[${i}] id="${b.id}" text="${b.text}"`));

  await page.screenshot({ path: 'reports/screenshots/profile-form-detail.png', fullPage: true });
  await page.waitForTimeout(15000);
  await browser.close();
}

main();
