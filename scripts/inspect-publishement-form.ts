import { chromium } from 'playwright';

async function main() {
  const browser = await chromium.launch({ headless: false, args: ['--start-maximized'] });
  const context = await browser.newContext({ viewport: null });
  const page = await context.newPage();

  // Login
  await page.goto('https://automationtest.surpaassaas.com/surpaas/', { waitUntil: 'networkidle', timeout: 30000 });
  await page.locator('#loginForm\\:username').fill('dinesh@corenttech.com');
  await page.locator('#loginForm\\:password').fill('Corent@123$#');
  await page.locator('#loginForm\\:loginButton').click();
  await page.waitForLoadState('networkidle', { timeout: 30000 });
  await page.waitForTimeout(8000);

  // Navigate to Marketizer
  console.log('Clicking Marketizer...');
  await page.waitForTimeout(10000);
  await page.locator('#mainPanel_blocker').waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
  await page.locator('#menuCLinkForm\\:appMarketizercCmdLink').click({ force: true });
  await page.waitForTimeout(3000);
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
  await page.locator('#mainPanel_blocker').waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});

  // Click Create Publishement
  console.log('Clicking Create Publishement...');
  const createBtn = page.locator('#appandoffersetupHomeListForm button:has-text("Create Publishement"), #appandoffersetupHomeListForm button:has-text("Create")').first();
  await createBtn.scrollIntoViewIfNeeded();
  await createBtn.click({ force: true });
  await page.waitForTimeout(5000);
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});

  // Now inspect what appeared
  console.log('\n=== VISIBLE INPUTS AFTER CREATE PUBLISHEMENT ===');
  const inputs = await page.evaluate(() => {
    const allInputs = document.querySelectorAll('input, textarea');
    return Array.from(allInputs)
      .filter(el => {
        const style = window.getComputedStyle(el);
        return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0'
          && el.offsetWidth > 0 && el.offsetHeight > 0;
      })
      .map(el => ({
        tag: el.tagName,
        type: (el as HTMLInputElement).type,
        id: el.id,
        name: (el as HTMLInputElement).name,
        placeholder: (el as HTMLInputElement).placeholder,
        className: el.className.substring(0, 80),
        value: (el as HTMLInputElement).value?.substring(0, 30),
      }));
  });
  inputs.forEach((inp, i) => console.log(`[${i}] <${inp.tag}> type="${inp.type}" id="${inp.id}" name="${inp.name}" placeholder="${inp.placeholder}" class="${inp.className}"`));

  // Also look for labels
  console.log('\n=== VISIBLE LABELS ===');
  const labels = await page.evaluate(() => {
    const allLabels = document.querySelectorAll('label');
    return Array.from(allLabels)
      .filter(el => el.offsetWidth > 0 && el.offsetHeight > 0)
      .map(el => ({ text: (el.textContent || '').trim(), htmlFor: el.htmlFor, id: el.id }))
      .filter(l => l.text.length > 0 && l.text.length < 50)
      .slice(0, 30);
  });
  labels.forEach((l, i) => console.log(`[${i}] "${l.text}" for="${l.htmlFor}"`));

  // Check for sidebars/dialogs that opened
  console.log('\n=== NEWLY VISIBLE SIDEBARS/DIALOGS ===');
  const dialogs = await page.evaluate(() => {
    const els = document.querySelectorAll('.ui-sidebar, .ui-dialog, [class*="sidebar"], [class*="dialog"]');
    return Array.from(els)
      .filter(el => {
        const style = window.getComputedStyle(el);
        return style.display !== 'none' && style.visibility !== 'hidden' && el.offsetHeight > 50;
      })
      .map(el => ({
        tag: el.tagName,
        id: el.id,
        className: el.className.substring(0, 80),
        text: (el.textContent || '').trim().substring(0, 200),
      }));
  });
  dialogs.forEach((d, i) => console.log(`[${i}] id="${d.id}" class="${d.className}" text="${d.text.substring(0, 100)}"`));

  await page.screenshot({ path: 'reports/screenshots/publishement-form.png', fullPage: true });
  console.log('\nScreenshot saved');

  // Keep browser open for 10 seconds so you can see
  await page.waitForTimeout(10000);
  await browser.close();
}

main();
