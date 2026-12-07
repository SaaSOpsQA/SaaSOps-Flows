import { chromium } from 'playwright';

async function main() {
  const browser = await chromium.launch({ headless: false, args: ['--start-maximized'] });
  const context = await browser.newContext({ viewport: null });
  const page = await context.newPage();

  // Login
  await page.goto('https://automationzone.surpaassaas.com/surpaas/', { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(3000);
  await page.locator('#loginForm\\:username').waitFor({ state: 'visible', timeout: 30000 });
  await page.locator('#loginForm\\:username').fill('dinesh@corenttech.com');
  await page.locator('#loginForm\\:password').fill('Corent@123$#');
  await page.locator('#loginForm\\:loginButton').click();
  await page.waitForLoadState('networkidle', { timeout: 60000 });
  await page.waitForTimeout(10000);

  // Navigate to Marketizer
  await page.locator('#menuCLinkForm\\:appMarketizercCmdLink').scrollIntoViewIfNeeded();
  await page.locator('#menuCLinkForm\\:appMarketizercCmdLink').click({ force: true });
  await page.waitForTimeout(5000);
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});

  // Check if Marketizer loaded, retry if needed
  const tabVisible = await page.locator('#saasopsmenuform\\:marketplacesetup').isVisible().catch(() => false);
  if (!tabVisible) {
    await page.locator('#menuCLinkForm\\:appMarketizercCmdLink').click({ force: true });
    await page.waitForTimeout(5000);
  }

  // Click on existing publishement (Resume/View) or create one
  const resumeBtn = page.locator('button:has-text("Resume"), a:has-text("Resume")').first();
  const viewBtn = page.locator('button:has-text("View"), a:has-text("View")').first();
  
  if (await resumeBtn.isVisible().catch(() => false)) {
    await resumeBtn.click();
  } else if (await viewBtn.isVisible().catch(() => false)) {
    await viewBtn.click();
  } else {
    // Create new
    await page.locator('#appandoffersetupHomeListForm button:has-text("Create New Marketplace Offer")').first().click({ force: true });
    await page.waitForTimeout(3000);
    const input = page.locator('#appcreatestatusdialog\\:existingAppName_input, #appcreatestatusdialog\\:existingAppName').first();
    await input.waitFor({ state: 'visible', timeout: 10000 });
    await input.click();
    await input.pressSequentially('AtlasIQ', { delay: 100 });
    await page.waitForTimeout(1500);
    await page.locator('label:has-text("SaaSOps")').click();
    await page.waitForTimeout(500);
    await page.locator('#appcreatestatusdialog button:has-text("OK")').first().click();
  }

  await page.waitForTimeout(8000);
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});

  // Now scroll down and click the + button
  await page.evaluate(() => window.scrollBy(0, 500));
  await page.waitForTimeout(2000);
  const plusBtn = page.locator('.MuiIconButton-sizeSmall').last();
  await plusBtn.scrollIntoViewIfNeeded();
  await plusBtn.click();
  await page.waitForTimeout(5000);
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});

  // NOW INSPECT THE PLAN FORM
  console.log('\n=== PLAN CREATION FORM — ALL VISIBLE INPUTS ===');
  const inputs = await page.evaluate(() => {
    const allInputs = document.querySelectorAll('input, textarea, select');
    return Array.from(allInputs)
      .filter(el => el.offsetWidth > 0 && el.offsetHeight > 0)
      .map(el => ({
        tag: el.tagName,
        type: (el as HTMLInputElement).type || '',
        id: el.id,
        name: (el as HTMLInputElement).name || '',
        placeholder: (el as HTMLInputElement).placeholder || '',
        className: el.className.substring(0, 80),
      }));
  });
  inputs.forEach((inp, i) => console.log(`[${i}] <${inp.tag}> type="${inp.type}" id="${inp.id}" name="${inp.name}" placeholder="${inp.placeholder}"`));

  // Labels
  console.log('\n=== VISIBLE LABELS ===');
  const labels = await page.evaluate(() => {
    const els = document.querySelectorAll('label, .MuiFormLabel-root, .MuiInputLabel-root');
    return Array.from(els)
      .filter(el => el.offsetWidth > 0 && el.offsetHeight > 0)
      .map(el => ({ text: (el.textContent || '').trim(), htmlFor: (el as HTMLLabelElement).htmlFor || '', id: el.id, className: el.className.substring(0, 60) }))
      .filter(l => l.text.length > 0 && l.text.length < 60);
  });
  labels.forEach((l, i) => console.log(`[${i}] "${l.text}" for="${l.htmlFor}" id="${l.id}"`));

  // Dropdowns
  console.log('\n=== DROPDOWNS / SELECTS ===');
  const selects = await page.evaluate(() => {
    const els = document.querySelectorAll('select, .MuiSelect-root, [role="combobox"], .ui-selectonemenu');
    return Array.from(els)
      .filter(el => el.offsetWidth > 0 && el.offsetHeight > 0)
      .map(el => ({ tag: el.tagName, id: el.id, className: el.className.substring(0, 80), text: (el.textContent || '').trim().substring(0, 60) }));
  });
  selects.forEach((s, i) => console.log(`[${i}] <${s.tag}> id="${s.id}" class="${s.className}" text="${s.text}"`));

  // Buttons
  console.log('\n=== BUTTONS IN PLAN FORM ===');
  const buttons = await page.evaluate(() => {
    const els = document.querySelectorAll('button, .MuiButton-root');
    return Array.from(els)
      .filter(el => el.offsetWidth > 0 && el.offsetHeight > 0)
      .map(el => ({ tag: el.tagName, id: el.id, text: (el.textContent || '').trim().substring(0, 40), className: el.className.substring(0, 60) }))
      .filter(el => el.text.length > 0);
  });
  buttons.forEach((b, i) => console.log(`[${i}] <${b.tag}> id="${b.id}" text="${b.text}"`));

  await page.screenshot({ path: 'reports/screenshots/plan-creation-form.png', fullPage: true });
  console.log('\nScreenshot saved');
  await page.waitForTimeout(10000);
  await browser.close();
}

main();
