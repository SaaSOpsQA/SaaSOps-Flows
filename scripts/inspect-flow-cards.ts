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
  await page.locator('#mainPanel_blocker').waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(3000);

  // Click Create Profile
  await page.locator('button:has-text("Create Profile")').first().click();
  await page.waitForTimeout(4000);

  // Full visible text of the flow selection dialog
  console.log('\n=== FLOW SELECTION FULL TEXT ===');
  const text = await page.evaluate(() => {
    const react = document.querySelector('#reactCompaas') || document.body;
    return (react as HTMLElement).innerText;
  });
  // Print the "Choose Your" section onward
  const idx = text.indexOf('Choose Your');
  console.log(text.substring(idx, idx + 2000));

  // All radio buttons and their labels
  console.log('\n=== RADIO BUTTONS ===');
  const radios = await page.evaluate(() => {
    const els = document.querySelectorAll('input[type="radio"], [role="radio"], .MuiRadio-root');
    return Array.from(els)
      .filter(el => el.offsetWidth > 0 && el.offsetHeight > 0)
      .map(el => {
        // Find associated label text
        const parent = el.closest('label') || el.parentElement?.parentElement;
        return {
          tag: el.tagName,
          id: el.id,
          name: (el as HTMLInputElement).name || '',
          value: (el as HTMLInputElement).value || '',
          checked: (el as HTMLInputElement).checked,
          labelText: (parent?.textContent || '').trim().substring(0, 80),
          className: el.className.substring(0, 60),
        };
      });
  });
  radios.forEach((r, i) => console.log(`[${i}] <${r.tag}> id="${r.id}" checked=${r.checked} label="${r.labelText}"`));

  // Cards with "Cloud Operations" text
  console.log('\n=== CLOUD OPERATIONS OPTIONS ===');
  const options = await page.evaluate(() => {
    const els = document.querySelectorAll('*');
    return Array.from(els)
      .filter(el => {
        const t = (el.textContent || '').trim();
        return el.offsetWidth > 0 && el.children.length <= 3 &&
          (t.includes('with Cloud Operations') || t.includes('without Cloud Operations') || t.includes('Cloud Operations Management')) && t.length < 120;
      })
      .map(el => ({ tag: el.tagName, id: el.id, className: el.className.substring(0, 60), text: (el.textContent || '').trim().substring(0, 100) }))
      .slice(0, 15);
  });
  options.forEach((o, i) => console.log(`[${i}] <${o.tag}> id="${o.id}" class="${o.className}" text="${o.text}"`));

  // Get Started buttons with their surrounding card text
  console.log('\n=== GET STARTED BUTTONS + CONTEXT ===');
  const gsButtons = await page.evaluate(() => {
    const els = document.querySelectorAll('button');
    return Array.from(els)
      .filter(el => (el.textContent || '').includes('Get Started') && el.offsetWidth > 0)
      .map(el => {
        const card = el.closest('div[class*="card"]') || el.parentElement?.parentElement?.parentElement;
        return { text: (card?.textContent || '').trim().substring(0, 150) };
      });
  });
  gsButtons.forEach((b, i) => console.log(`[${i}] card: "${b.text}"`));

  await page.waitForTimeout(15000);
  await browser.close();
}

main();
