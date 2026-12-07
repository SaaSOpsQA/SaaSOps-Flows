import { chromium } from 'playwright';

async function main() {
  const browser = await chromium.launch({ headless: false, args: ['--start-maximized'] });
  const context = await browser.newContext({ viewport: null });
  const page = await context.newPage();

  // Login
  await page.goto('https://chutki.surpaassaas.com/surpaas/', { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(3000);
  await page.locator('#loginForm\\:username').waitFor({ state: 'visible', timeout: 30000 });
  await page.locator('#loginForm\\:username').fill('dinesh@corenttech.com');
  await page.locator('#loginForm\\:password').fill('Corent@123$#');
  await page.locator('#loginForm\\:loginButton').click();
  await page.waitForLoadState('networkidle', { timeout: 60000 });
  await page.waitForTimeout(10000);

  console.log('URL after login:', page.url());

  // Get all menu items / nav links
  console.log('\n=== ALL LINKS WITH IDs (menu items) ===');
  const links = await page.evaluate(() => {
    const els = document.querySelectorAll('a[id], span[id]');
    return Array.from(els)
      .filter(el => {
        const text = (el.textContent || '').trim();
        return el.offsetWidth > 0 && el.offsetHeight > 0 && text.length > 0 && text.length < 50;
      })
      .map(el => ({ tag: el.tagName, id: el.id, text: (el.textContent || '').trim() }))
      .slice(0, 50);
  });
  links.forEach((l, i) => console.log(`[${i}] <${l.tag}> id="${l.id}" text="${l.text}"`));

  // Specifically look for Marketizer
  console.log('\n=== MARKETIZER ELEMENTS ===');
  const marketizer = await page.evaluate(() => {
    const body = document.body.innerHTML;
    const hasMarketizer = body.toLowerCase().includes('marketizer');
    const els = document.querySelectorAll('[id*="Marketizer"], [id*="marketizer"], a:has(span)');
    return {
      found: hasMarketizer,
      elements: Array.from(els).slice(0, 10).map(el => ({ id: el.id, text: (el.textContent || '').trim().substring(0, 50) }))
    };
  });
  console.log('Marketizer in page:', marketizer.found);
  marketizer.elements.forEach(el => console.log(`  id="${el.id}" text="${el.text}"`));

  // Visible text
  console.log('\n=== VISIBLE TEXT (first 1500) ===');
  const text = await page.evaluate(() => document.body.innerText.substring(0, 1500));
  console.log(text);

  await page.screenshot({ path: 'reports/screenshots/chutki-menu.png', fullPage: true });
  await page.waitForTimeout(5000);
  await browser.close();
}

main();
