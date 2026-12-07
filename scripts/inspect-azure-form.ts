import { chromium } from 'playwright';

async function main() {
  const browser = await chromium.launch({ headless: false, args: ['--start-maximized', '--window-position=0,0', '--window-size=1920,1080'] });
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

  await page.locator('#menuCLinkForm\\:appsaascCmdLink').click({ force: true });
  await page.waitForTimeout(8000);
  await page.locator('#mainPanel_blocker').waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(4000);

  await page.locator('text="Default_Profile"').first().click({ force: true });
  await page.waitForTimeout(8000);
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});

  // Click Setup on node-1 (Register Cloud Account)
  const node = page.locator('[data-id="node-1"]').first();
  await node.scrollIntoViewIfNeeded().catch(() => {});
  const setupBtn = node.locator(':text-is("Setup")').first();
  if (await setupBtn.isVisible().catch(() => false)) {
    await setupBtn.click({ force: true });
  } else {
    await node.click({ force: true });
  }
  await page.waitForTimeout(5000);
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});

  // The Register Cloud Account panel — look for "Add Cloud Account" or provider selection
  console.log('\n=== AFTER SETUP CLICK — VISIBLE TEXT ===');
  const text = await page.evaluate(() => document.body.innerText);
  const idx = text.indexOf('Cloud Account') !== -1 ? text.indexOf('Cloud Account') - 50 : 0;
  console.log(text.substring(idx, idx + 1200));

  // Look for "Add Cloud Account" / "Register" button that opens the Azure form
  console.log('\n=== ADD CLOUD ACCOUNT BUTTONS ===');
  const btns = await page.evaluate(() => {
    const els = document.querySelectorAll('button, a, [role="button"]');
    return Array.from(els).filter(el => el.offsetWidth > 0).map(el => ({ id: el.id, text: (el.textContent || '').trim().substring(0, 40) })).filter(b => b.text.length > 0 && (b.text.toLowerCase().includes('add') || b.text.toLowerCase().includes('cloud') || b.text.toLowerCase().includes('register') || b.text.toLowerCase().includes('account'))).slice(0, 15);
  });
  btns.forEach((b, i) => console.log(`[${i}] id="${b.id}" text="${b.text}"`));

  // If there's an "Add Cloud Account" button, click it to open the Azure form
  const addBtn = page.locator('button:has-text("Add Cloud Account"), button:has-text("Add New"), a:has-text("Add Cloud Account")').first();
  if (await addBtn.isVisible().catch(() => false)) {
    console.log('\nClicking Add Cloud Account...');
    await addBtn.click();
    await page.waitForTimeout(4000);
  }

  // Now inspect the Azure form fields
  console.log('\n=== AZURE FORM INPUTS ===');
  const inputs = await page.evaluate(() => {
    const els = document.querySelectorAll('input, textarea');
    return Array.from(els).filter(el => el.offsetWidth > 0).map(el => ({
      id: el.id,
      name: (el as HTMLInputElement).name || '',
      type: (el as HTMLInputElement).type,
      placeholder: (el as HTMLInputElement).placeholder || '',
    }));
  });
  inputs.forEach((inp, i) => console.log(`[${i}] id="${inp.id}" type="${inp.type}" placeholder="${inp.placeholder}"`));

  console.log('\n=== FORM LABELS ===');
  const labels = await page.evaluate(() => {
    const els = document.querySelectorAll('label, .MuiFormLabel-root, .MuiInputLabel-root');
    return Array.from(els).filter(el => el.offsetWidth > 0).map(el => (el.textContent || '').trim()).filter(t => t.length > 0 && t.length < 40);
  });
  labels.forEach((l, i) => console.log(`[${i}] "${l}"`));

  await page.screenshot({ path: 'reports/screenshots/azure-form.png', fullPage: true });
  await page.waitForTimeout(15000);
  await browser.close();
}

main();
