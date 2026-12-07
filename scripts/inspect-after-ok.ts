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

  // Navigate to Marketizer
  console.log('Navigating to Marketizer...');
  await page.locator('#mainPanel_blocker').waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
  await page.locator('#menuCLinkForm\\:appMarketizercCmdLink').click({ force: true });
  await page.waitForTimeout(5000);
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
  await page.locator('#mainPanel_blocker').waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});

  // Click Create Publishement
  console.log('Clicking Create Publishement...');
  const createBtn = page.locator('#appandoffersetupHomeListForm button:has-text("Create Publishement"), #appandoffersetupHomeListForm button:has-text("Create")').first();
  await createBtn.scrollIntoViewIfNeeded();
  await createBtn.click({ force: true });
  await page.waitForTimeout(3000);

  // Fill dialog with existing name to select from dropdown
  console.log('Filling name...');
  const appInput = page.locator('#appcreatestatusdialog\\:existingAppName_input');
  await appInput.waitFor({ state: 'visible', timeout: 10000 });
  await appInput.fill('AtlasIQ');
  await page.waitForTimeout(2000);

  // Check if dropdown appeared
  const dropdownItems = await page.evaluate(() => {
    const items = document.querySelectorAll('.ui-autocomplete-panel li, .ui-autocomplete-items li');
    return Array.from(items)
      .filter(el => el.offsetWidth > 0 && el.offsetHeight > 0)
      .map(el => (el.textContent || '').trim())
      .slice(0, 10);
  });
  console.log('Dropdown items:', dropdownItems);

  // Select SaaSOps and click OK
  await page.locator('label:has-text("SaaSOps")').click();
  await page.waitForTimeout(500);
  const okBtn = page.locator('#appcreatestatusdialog button:has-text("OK")').first();
  await okBtn.click();
  console.log('Clicked OK...');
  await page.waitForTimeout(8000);
  await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(3000);

  // NOW inspect what page we're on
  console.log('\n=== PAGE STATE AFTER OK ===');
  console.log('URL:', page.url());
  
  const visibleText = await page.evaluate(() => document.body.innerText.substring(0, 3000));
  console.log('\nVisible text (first 3000 chars):');
  console.log(visibleText.substring(0, 2000));

  // Look for plan-related elements
  console.log('\n=== MUI ELEMENTS (plan creation area) ===');
  const muiElements = await page.evaluate(() => {
    const els = document.querySelectorAll('[class*="Mui"], [class*="mui"]');
    return Array.from(els)
      .filter(el => el.offsetWidth > 0 && el.offsetHeight > 0)
      .map(el => ({
        tag: el.tagName,
        id: el.id,
        className: el.className.substring(0, 100),
        text: (el.textContent || '').trim().substring(0, 60),
      }))
      .filter(el => el.text.length > 0 && el.text.length < 60)
      .slice(0, 30);
  });
  muiElements.forEach((el, i) => console.log(`[${i}] <${el.tag}> id="${el.id}" class="${el.className.substring(0, 60)}" text="${el.text}"`));

  // Look for any "plan" or "subscription" elements
  console.log('\n=== PLAN/SUBSCRIPTION ELEMENTS ===');
  const planEls = await page.evaluate(() => {
    const allEls = document.querySelectorAll('*');
    return Array.from(allEls)
      .filter(el => {
        const text = (el.textContent || '').toLowerCase();
        return el.offsetWidth > 0 && el.children.length < 3 && 
          (text.includes('plan') || text.includes('subscription')) && text.length < 80;
      })
      .map(el => ({ tag: el.tagName, id: el.id, text: (el.textContent || '').trim().substring(0, 60), className: el.className.substring(0, 60) }))
      .slice(0, 20);
  });
  planEls.forEach((el, i) => console.log(`[${i}] <${el.tag}> id="${el.id}" text="${el.text}"`));

  // Look for + buttons or create buttons
  console.log('\n=== ICON BUTTONS / ADD BUTTONS ===');
  const iconBtns = await page.evaluate(() => {
    const els = document.querySelectorAll('button[class*="Icon"], button[class*="icon"], button svg, [class*="add"], [class*="create"], [aria-label*="add"], [aria-label*="create"]');
    return Array.from(els)
      .filter(el => el.offsetWidth > 0 && el.offsetHeight > 0)
      .map(el => ({ tag: el.tagName, id: el.id, className: el.className.substring(0, 80), ariaLabel: el.getAttribute('aria-label') || '', title: el.getAttribute('title') || '' }))
      .slice(0, 20);
  });
  iconBtns.forEach((el, i) => console.log(`[${i}] <${el.tag}> id="${el.id}" aria="${el.ariaLabel}" title="${el.title}" class="${el.className.substring(0, 50)}"`));

  await page.screenshot({ path: 'reports/screenshots/after-ok.png', fullPage: true });
  console.log('\nScreenshot saved');
  
  await page.waitForTimeout(10000);
  await browser.close();
}

main();
