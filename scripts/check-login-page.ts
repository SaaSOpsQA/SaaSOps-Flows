import { chromium } from 'playwright';

async function main() {
  const browser = await chromium.launch({ headless: false, args: ['--start-maximized', '--window-position=0,0', '--window-size=1920,1080'] });
  const context = await browser.newContext({ viewport: null });
  const page = await context.newPage();

  console.log('Navigating to login page...');
  await page.goto('https://automationzone.surpaassaas.com/surpaas/', { waitUntil: 'networkidle', timeout: 60000 }).catch(e => console.log('goto error:', e.message));
  await page.waitForTimeout(5000);

  console.log('URL:', page.url());
  console.log('Title:', await page.title());

  // Check for the username field
  const userById = await page.locator('#loginForm\\:username').isVisible().catch(() => false);
  console.log('#loginForm:username visible:', userById);

  // Dump all visible inputs
  console.log('\n=== ALL VISIBLE INPUTS ===');
  const inputs = await page.evaluate(() => {
    const els = document.querySelectorAll('input');
    return Array.from(els).filter(el => el.offsetWidth > 0).map(el => ({ id: el.id, name: el.name, type: el.type, placeholder: el.placeholder }));
  });
  inputs.forEach((inp, i) => console.log(`[${i}] id="${inp.id}" name="${inp.name}" type="${inp.type}" placeholder="${inp.placeholder}"`));

  console.log('\n=== BUTTONS ===');
  const btns = await page.evaluate(() => {
    const els = document.querySelectorAll('button, a.ui-button, input[type="submit"]');
    return Array.from(els).filter(el => el.offsetWidth > 0).map(el => ({ id: el.id, text: (el.textContent || '').trim().substring(0, 30) }));
  });
  btns.forEach((b, i) => console.log(`[${i}] id="${b.id}" text="${b.text}"`));

  await page.screenshot({ path: 'reports/screenshots/login-page-check.png', fullPage: true });
  await page.waitForTimeout(10000);
  await browser.close();
}

main();
