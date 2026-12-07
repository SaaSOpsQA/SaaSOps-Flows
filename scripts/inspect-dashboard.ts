import { chromium } from 'playwright';

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  // Login
  await page.goto('https://automationtest.surpaassaas.com/surpaas/', { waitUntil: 'networkidle', timeout: 60000 });
  await page.locator('#loginForm\\:username').fill('dinesh@corenttech.com');
  await page.locator('#loginForm\\:password').fill('Corent@123$#');
  await page.locator('#loginForm\\:loginButton').click();
  
  // Wait for auth to complete — look for sign the main app loaded
  console.log('Waiting for post-login content...');
  await page.waitForTimeout(10000);
  await page.waitForLoadState('networkidle', { timeout: 60000 });
  await page.waitForTimeout(3000);

  console.log('URL:', page.url());
  
  // Get all visible text
  const visibleText = await page.evaluate(() => {
    return document.body.innerText.substring(0, 5000);
  });
  console.log('\n=== VISIBLE TEXT (first 5000 chars) ===');
  console.log(visibleText);

  // Specifically look for subscription/plan related menus
  console.log('\n=== ELEMENTS CONTAINING "subscription" or "plan" ===');
  const subElements = await page.evaluate(() => {
    const results: string[] = [];
    const allElements = document.querySelectorAll('*');
    allElements.forEach(el => {
      if (el.children.length > 3) return; // skip containers
      const text = (el.textContent || '').trim().toLowerCase();
      if ((text.includes('subscription') || text.includes('plan') || text.includes('saas')) && text.length < 80) {
        const style = window.getComputedStyle(el);
        if (style.display !== 'none') {
          results.push(`<${el.tagName}> id="${el.id}" class="${el.className.substring(0, 50)}" text="${el.textContent?.trim().substring(0, 60)}"`);
        }
      }
    });
    return results.slice(0, 40);
  });
  subElements.forEach((s, i) => console.log(`[${i}] ${s}`));

  // Look for menu items / navigation after full load
  console.log('\n=== MENU-LIKE ELEMENTS (li > a, menuitem) ===');
  const menuItems = await page.evaluate(() => {
    const items = document.querySelectorAll('.ui-menuitem a, .ui-panelmenu-header a, li a, [role="menuitem"]');
    return Array.from(items)
      .map(el => ({ text: (el.textContent || '').trim(), id: el.id, href: (el as HTMLAnchorElement).href || '' }))
      .filter(el => el.text.length > 0 && el.text.length < 50)
      .slice(0, 50);
  });
  menuItems.forEach((m, i) => console.log(`[${i}] "${m.text}" id="${m.id}"`));

  await page.screenshot({ path: 'reports/screenshots/dashboard-full.png', fullPage: true });
  console.log('\nScreenshot saved: reports/screenshots/dashboard-full.png');
  await browser.close();
}

main();
