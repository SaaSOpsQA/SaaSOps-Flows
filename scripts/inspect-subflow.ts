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

  // Click the FIRST Get Started (Multi-Tenant card)
  console.log('Clicking Get Started on Multi-Tenant card...');
  await page.locator('button:has-text("Get Started")').first().click();
  await page.waitForTimeout(4000);

  // Now inspect the sub-flow selection screen
  console.log('\n=== AFTER GET STARTED — VISIBLE TEXT ===');
  const text = await page.evaluate(() => document.body.innerText);
  // Find relevant section
  const keywords = ['Cloud Operations', 'Service Node', 'Choose', 'Proceed', 'Next', 'Continue'];
  for (const kw of keywords) {
    const idx = text.indexOf(kw);
    if (idx !== -1) {
      console.log(`\n--- Around "${kw}" ---`);
      console.log(text.substring(Math.max(0, idx - 100), idx + 300));
      break;
    }
  }

  // Radio buttons
  console.log('\n=== RADIO BUTTONS ===');
  const radios = await page.evaluate(() => {
    const els = document.querySelectorAll('input[type="radio"], [role="radio"], .MuiRadio-root, .ui-radiobutton');
    return Array.from(els)
      .filter(el => el.offsetWidth > 0 && el.offsetHeight > 0)
      .map(el => {
        const parent = el.closest('label') || el.parentElement?.parentElement || el.parentElement;
        return { tag: el.tagName, id: el.id, name: (el as HTMLInputElement).name || '', checked: (el as HTMLInputElement).checked, label: (parent?.textContent || '').trim().substring(0, 90) };
      });
  });
  radios.forEach((r, i) => console.log(`[${i}] <${r.tag}> id="${r.id}" name="${r.name}" checked=${r.checked} label="${r.label}"`));

  // Elements with Cloud Operations text
  console.log('\n=== CLOUD OPERATIONS ELEMENTS ===');
  const opts = await page.evaluate(() => {
    const els = document.querySelectorAll('*');
    return Array.from(els)
      .filter(el => {
        const t = (el.textContent || '').trim();
        return el.offsetWidth > 0 && el.children.length <= 4 &&
          (t.includes('with Cloud Operations') || t.includes('without Cloud Operations') || t.includes('Service Node')) && t.length < 120;
      })
      .map(el => ({ tag: el.tagName, id: el.id, className: el.className.substring(0, 70), text: (el.textContent || '').trim().substring(0, 90) }))
      .slice(0, 15);
  });
  opts.forEach((o, i) => console.log(`[${i}] <${o.tag}> id="${o.id}" class="${o.className}" text="${o.text}"`));

  // Buttons
  console.log('\n=== BUTTONS ===');
  const btns = await page.evaluate(() => {
    const els = document.querySelectorAll('button, .MuiButton-root, a.ui-button');
    return Array.from(els).filter(el => el.offsetWidth > 0).map(el => ({ id: el.id, text: (el.textContent || '').trim().substring(0, 35) })).filter(b => b.text.length > 0);
  });
  btns.forEach((b, i) => console.log(`[${i}] id="${b.id}" text="${b.text}"`));

  await page.screenshot({ path: 'reports/screenshots/subflow-selection.png', fullPage: true });
  await page.waitForTimeout(15000);
  await browser.close();
}

main();
