import { chromium } from 'playwright';

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  // Login
  await page.goto('https://automationtest.surpaassaas.com/surpaas/', { waitUntil: 'networkidle', timeout: 30000 });
  await page.locator('#loginForm\\:username').fill('dinesh@corenttech.com');
  await page.locator('#loginForm\\:password').fill('Corent@123$#');
  await page.locator('#loginForm\\:loginButton').click();
  await page.waitForLoadState('networkidle', { timeout: 30000 });
  await page.waitForTimeout(5000);

  // Get visible text
  const visibleText = await page.evaluate(() => {
    return document.body.innerText.substring(0, 4000);
  });
  console.log('\n=== VISIBLE TEXT ===');
  console.log(visibleText);

  // Sidebar panels
  console.log('\n=== SIDEBAR ELEMENTS ===');
  const panels = await page.evaluate(() => {
    const selectors = ['[class*="sidebar"]', '[class*="sidemenu"]', '[class*="leftpanel"]', '.ui-sidebar'];
    const results: string[] = [];
    for (const sel of selectors) {
      const elements = document.querySelectorAll(sel);
      elements.forEach(el => {
        const style = window.getComputedStyle(el);
        results.push(`${sel} | id="${el.id}" visible=${style.display !== 'none'} children=${el.children.length}`);
      });
    }
    return results;
  });
  panels.forEach(p => console.log(p));

  // Get all links with IDs and visible text
  console.log('\n=== CLICKABLE LINKS/SPANS WITH TEXT ===');
  const links = await page.evaluate(() => {
    const allEls = document.querySelectorAll('a[id], span[id], div[id]');
    return Array.from(allEls)
      .map(el => {
        const text = (el.textContent || '').trim();
        const style = window.getComputedStyle(el);
        return { id: el.id, text: text.substring(0, 60), visible: style.display !== 'none', tag: el.tagName };
      })
      .filter(el => el.text.length > 1 && el.text.length < 60 && el.visible)
      .slice(0, 60);
  });
  links.forEach((l, i) => console.log(`[${i}] <${l.tag}> id="${l.id}" text="${l.text}"`));

  await page.screenshot({ path: 'reports/screenshots/post-login-full.png', fullPage: true });
  console.log('\nScreenshot saved');
  await browser.close();
}

main();
