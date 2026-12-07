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

  // Click Setup on node-1
  const node = page.locator('[data-id="node-1"]').first();
  await node.scrollIntoViewIfNeeded().catch(() => {});
  const setupBtn = node.locator(':text-is("Setup")').first();
  if (await setupBtn.isVisible().catch(() => false)) await setupBtn.click({ force: true });
  else await node.click({ force: true });
  await page.waitForTimeout(6000);
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});

  // Dump EVERY input with full detail including surrounding label
  console.log('\n=== ALL INPUTS WITH CONTEXT ===');
  const inputs = await page.evaluate(() => {
    const els = document.querySelectorAll('input, textarea');
    return Array.from(els).filter(el => el.offsetWidth > 0 && el.offsetHeight > 0).map(el => {
      // Find nearby label text
      let labelText = '';
      let container: HTMLElement | null = el.parentElement;
      for (let i = 0; i < 3 && container; i++) {
        const lbl = container.querySelector('label, .MuiFormLabel-root, .MuiInputLabel-root, p');
        if (lbl && (lbl.textContent || '').trim().length > 0 && (lbl.textContent || '').trim().length < 40) {
          labelText = (lbl.textContent || '').trim();
          break;
        }
        container = container.parentElement;
      }
      return {
        id: el.id,
        name: (el as HTMLInputElement).name || '',
        type: (el as HTMLInputElement).type,
        placeholder: (el as HTMLInputElement).placeholder || '',
        nearLabel: labelText,
      };
    });
  });
  inputs.forEach((inp, i) => console.log(`[${i}] id="${inp.id}" name="${inp.name}" type="${inp.type}" placeholder="${inp.placeholder}" label="${inp.nearLabel}"`));

  console.log('\n=== FULL BODY TEXT AFTER NODE SETUP ===');
  const bodyText = await page.evaluate(() => document.body.innerText);
  console.log(bodyText.substring(0, 2500));

  console.log('\n=== ALL VISIBLE BUTTONS ===');
  const btns = await page.evaluate(() => {
    const els = document.querySelectorAll('button, a[role="button"], .MuiButton-root, [role="button"]');
    return Array.from(els).filter(el => el.offsetWidth > 0 && el.offsetHeight > 0).map(el => ({ id: el.id, text: (el.textContent || '').trim().substring(0, 40) })).filter(b => b.text.length > 0).slice(0, 30);
  });
  btns.forEach((b, i) => console.log(`[${i}] id="${b.id}" text="${b.text}"`));

  await page.screenshot({ path: 'reports/screenshots/azure-fields.png', fullPage: true });
  await page.waitForTimeout(15000);
  await browser.close();
}

main();
