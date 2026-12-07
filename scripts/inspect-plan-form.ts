import { chromium } from 'playwright';

async function main() {
  const browser = await chromium.launch({ headless: false, args: ['--start-maximized'] });
  const context = await browser.newContext({ viewport: null });
  const page = await context.newPage();

  // Login
  await page.goto('https://chutki.surpaassaas.com/surpaas/', { waitUntil: 'networkidle', timeout: 30000 });
  await page.locator('#loginForm\\:username').fill('dinesh@corenttech.com');
  await page.locator('#loginForm\\:password').fill('Corent@123$#');
  await page.locator('#loginForm\\:loginButton').click();
  await page.waitForLoadState('networkidle', { timeout: 30000 });
  await page.waitForTimeout(8000);

  // Navigate to Marketizer
  console.log('Navigating to Marketizer...');
  await page.locator('#mainPanel_blocker').waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
  await page.locator('#menuCLinkForm\\:appMarketizercCmdLink').click({ force: true });
  await page.waitForTimeout(3000);
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
  await page.locator('#mainPanel_blocker').waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(3000);

  // Click Create Publishement
  console.log('Clicking Create Publishement...');
  const createBtn = page.locator('#appandoffersetupHomeListForm button:has-text("Create Publishement"), #appandoffersetupHomeListForm button:has-text("Create")').first();
  await createBtn.scrollIntoViewIfNeeded();
  await createBtn.click({ force: true });
  await page.waitForTimeout(3000);

  // Enter name and select SaaSOps and OK
  console.log('Filling dialog...');
  const appInput = page.locator('#appcreatestatusdialog\\:existingAppName_input');
  await appInput.waitFor({ state: 'visible', timeout: 10000 });
  await appInput.fill('TestInspect');
  await page.waitForTimeout(1000);
  await page.locator('label:has-text("SaaSOps")').click();
  await page.waitForTimeout(500);

  // Click OK
  const okBtn = page.locator('#appcreatestatusdialog button:has-text("OK"), #appcreatestatusdialog .ui-button:has-text("OK")').first();
  await okBtn.click();
  await page.waitForTimeout(5000);
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(3000);

  // Now click the Create Subscription Plan (+) button
  console.log('Looking for Create Subscription Plan button...');
  const plusBtn = page.locator('.MuiIconButton-sizeSmall').first();
  const plusVisible = await plusBtn.isVisible().catch(() => false);
  console.log('+ button visible:', plusVisible);
  
  if (plusVisible) {
    await plusBtn.click();
    await page.waitForTimeout(5000);
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  } else {
    // Try alternative
    const altBtn = page.locator('button:has-text("Create"), [class*="MuiIconButton"]').first();
    console.log('Trying alt button...');
    await altBtn.click().catch(() => console.log('Alt button also not found'));
    await page.waitForTimeout(5000);
  }

  // NOW INSPECT THE PLAN CREATION FORM
  console.log('\n=== ALL VISIBLE INPUTS ON PLAN CREATION FORM ===');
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
        className: el.className.substring(0, 100),
        value: (el as HTMLInputElement).value?.substring(0, 30) || '',
      }));
  });
  inputs.forEach((inp, i) => console.log(`[${i}] <${inp.tag}> type="${inp.type}" id="${inp.id}" name="${inp.name}" placeholder="${inp.placeholder}" value="${inp.value}"`));

  // Look for dropdowns (PrimeFaces select)
  console.log('\n=== VISIBLE DROPDOWNS ===');
  const dropdowns = await page.evaluate(() => {
    const els = document.querySelectorAll('.ui-selectonemenu, select, [role="listbox"], [class*="Dropdown"], [class*="Select"]');
    return Array.from(els)
      .filter(el => el.offsetWidth > 0 && el.offsetHeight > 0)
      .map(el => ({
        tag: el.tagName,
        id: el.id,
        className: el.className.substring(0, 100),
        text: (el.textContent || '').trim().substring(0, 80),
      }));
  });
  dropdowns.forEach((d, i) => console.log(`[${i}] <${d.tag}> id="${d.id}" class="${d.className}" text="${d.text}"`));

  // Look for checkboxes/toggles
  console.log('\n=== VISIBLE CHECKBOXES/TOGGLES ===');
  const toggles = await page.evaluate(() => {
    const els = document.querySelectorAll('input[type="checkbox"], .ui-chkbox, .ui-toggleswitch, [class*="switch"], [class*="toggle"], [role="switch"]');
    return Array.from(els)
      .filter(el => el.offsetWidth > 0 && el.offsetHeight > 0)
      .map(el => ({
        tag: el.tagName,
        id: el.id,
        className: el.className.substring(0, 80),
        checked: (el as HTMLInputElement).checked || false,
      }));
  });
  toggles.forEach((t, i) => console.log(`[${i}] <${t.tag}> id="${t.id}" class="${t.className}" checked=${t.checked}`));

  // Look for radio buttons
  console.log('\n=== VISIBLE RADIO BUTTONS ===');
  const radios = await page.evaluate(() => {
    const els = document.querySelectorAll('input[type="radio"], .ui-radiobutton');
    return Array.from(els)
      .filter(el => el.offsetWidth > 0 && el.offsetHeight > 0)
      .map(el => ({
        tag: el.tagName,
        id: el.id,
        name: (el as HTMLInputElement).name || '',
        value: (el as HTMLInputElement).value || '',
        className: el.className.substring(0, 80),
      }));
  });
  radios.forEach((r, i) => console.log(`[${i}] <${r.tag}> id="${r.id}" name="${r.name}" value="${r.value}"`));

  // Look for buttons
  console.log('\n=== VISIBLE BUTTONS ===');
  const buttons = await page.evaluate(() => {
    const els = document.querySelectorAll('button, .ui-button, [role="button"]');
    return Array.from(els)
      .filter(el => el.offsetWidth > 0 && el.offsetHeight > 0)
      .map(el => ({
        tag: el.tagName,
        id: el.id,
        text: (el.textContent || '').trim().substring(0, 50),
        className: el.className.substring(0, 80),
      }))
      .filter(el => el.text.length > 0 && el.text.length < 50);
  });
  buttons.forEach((b, i) => console.log(`[${i}] <${b.tag}> id="${b.id}" text="${b.text}" class="${b.className}"`));

  // Look for labels near inputs
  console.log('\n=== VISIBLE LABELS ===');
  const labels = await page.evaluate(() => {
    const els = document.querySelectorAll('label, .ui-outputlabel, [class*="label"], span[class*="Label"]');
    return Array.from(els)
      .filter(el => el.offsetWidth > 0 && el.offsetHeight > 0)
      .map(el => ({ text: (el.textContent || '').trim(), htmlFor: (el as HTMLLabelElement).htmlFor || '', id: el.id }))
      .filter(l => l.text.length > 0 && l.text.length < 60);
  });
  labels.forEach((l, i) => console.log(`[${i}] "${l.text}" for="${l.htmlFor}" id="${l.id}"`));

  await page.screenshot({ path: 'reports/screenshots/plan-form.png', fullPage: true });
  console.log('\nScreenshot saved: reports/screenshots/plan-form.png');

  await page.waitForTimeout(15000);
  await browser.close();
}

main();
