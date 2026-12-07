import { chromium } from 'playwright';

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  // Login
  await page.goto('https://automationtest.surpaassaas.com/surpaas/', { waitUntil: 'networkidle', timeout: 60000 });
  await page.locator('#loginForm\\:username').fill('dinesh@corenttech.com');
  await page.locator('#loginForm\\:password').fill('Corent@123$#');
  await page.locator('#loginForm\\:loginButton').click();
  await page.waitForLoadState('networkidle', { timeout: 60000 });
  await page.waitForTimeout(8000);

  // Click on the "Your SaaS Landscape" tab
  console.log('Clicking "Your SaaS Landscape" tab...');
  const landscapeTab = page.locator('text="Your SaaS Landscape"').first();
  if (await landscapeTab.isVisible()) {
    await landscapeTab.click();
    await page.waitForTimeout(5000);
    await page.waitForLoadState('networkidle', { timeout: 30000 });
  }

  // Get visible text
  const text1 = await page.evaluate(() => document.body.innerText.substring(0, 4000));
  console.log('\n=== AFTER LANDSCAPE TAB ===');
  console.log(text1.substring(0, 2000));

  // Look for app cards or links that go to subscription plan
  console.log('\n=== ELEMENTS WITH "subscription" or "plan" text ===');
  const subEls = await page.evaluate(() => {
    const elements = document.querySelectorAll('a, button, span, div');
    return Array.from(elements)
      .map(el => ({ tag: el.tagName, id: el.id, text: (el.textContent || '').trim().substring(0, 80) }))
      .filter(el => {
        const t = el.text.toLowerCase();
        return (t.includes('subscription plan') || t.includes('create plan') || t.includes('add plan') || 
                t.includes('new plan') || (t.includes('plan') && t.length < 40)) && el.text.length < 80;
      })
      .slice(0, 20);
  });
  subEls.forEach((el, i) => console.log(`[${i}] <${el.tag}> id="${el.id}" text="${el.text}"`));

  // Try clicking on a visible application card or the SaaS Operations to look for subscriptions
  console.log('\n\n=== Trying SaaS Operations submenu ===');
  // Look for subscription plan creation in the SaaS operations context
  const allLinks = await page.evaluate(() => {
    const els = document.querySelectorAll('a[id*="subscription"], a[id*="plan"], button[id*="subscription"], button[id*="plan"], [id*="Subscription"], [id*="Plan"]');
    return Array.from(els)
      .map(el => ({ tag: el.tagName, id: el.id, text: (el.textContent || '').trim().substring(0, 60), visible: window.getComputedStyle(el).display !== 'none' }))
      .slice(0, 20);
  });
  allLinks.forEach((el, i) => console.log(`[${i}] <${el.tag}> id="${el.id}" text="${el.text}" visible=${el.visible}`));

  // Now let's try to find if there's an application listed that we can click on
  console.log('\n\n=== TABLE ROWS OR APPLICATION CARDS ===');
  const tableRows = await page.evaluate(() => {
    const rows = document.querySelectorAll('table tbody tr, .ui-datatable-data tr, [class*="card"], [class*="application"]');
    return Array.from(rows)
      .map(el => ({ 
        tag: el.tagName, 
        id: el.id, 
        text: (el.textContent || '').trim().substring(0, 120),
        className: el.className.substring(0, 60), 
      }))
      .filter(el => el.text.length > 0)
      .slice(0, 15);
  });
  tableRows.forEach((el, i) => console.log(`[${i}] <${el.tag}> id="${el.id}" class="${el.className}" text="${el.text.substring(0, 80)}"`));

  await page.screenshot({ path: 'reports/screenshots/landscape-tab.png', fullPage: true });
  console.log('\nScreenshot saved');
  await browser.close();
}

main();
