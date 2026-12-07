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
  await page.locator('button:has-text("Get Started")').first().click();
  await page.waitForTimeout(4000);

  // Inspect STEP 2 buttons/setup elements BEFORE clicking
  console.log('\n=== STEP 2 — ALL BUTTONS ===');
  const step2btns = await page.evaluate(() => {
    const els = document.querySelectorAll('button, a, [role="button"], .MuiButton-root');
    return Array.from(els)
      .filter(el => el.offsetWidth > 0 && el.offsetHeight > 0)
      .map(el => ({ tag: el.tagName, id: el.id, text: (el.textContent || '').trim().substring(0, 40), className: el.className.substring(0, 60) }))
      .filter(b => b.text.length > 0);
  });
  step2btns.forEach((b, i) => console.log(`[${i}] <${b.tag}> id="${b.id}" text="${b.text}" class="${b.className.substring(0,45)}"`));

  // Click the Setup button (whichever comes first for "With Cloud")
  const setupBtn = page.locator('button:has-text("Setup")').first();
  if (await setupBtn.isVisible().catch(() => false)) {
    console.log('Clicking Setup button...');
    await setupBtn.click();
  } else {
    console.log('No Setup button — clicking "With Cloud" card...');
    await page.locator('text="With Cloud"').first().click();
  }
  await page.waitForTimeout(4000);

  console.log('\n=== AFTER SETUP — VISIBLE TEXT ===');
  const text = await page.evaluate(() => document.body.innerText);
  const idx = text.indexOf('STEP 3') !== -1 ? text.indexOf('STEP 3') : text.indexOf('Proceed') !== -1 ? text.indexOf('Proceed') - 200 : 0;
  console.log(text.substring(idx, idx + 1500));

  console.log('\n=== ALL BUTTONS (after setup) ===');
  const btns = await page.evaluate(() => {
    const els = document.querySelectorAll('button, .MuiButton-root, a.ui-button, [role="button"]');
    return Array.from(els)
      .filter(el => el.offsetWidth > 0 && el.offsetHeight > 0)
      .map(el => ({ tag: el.tagName, id: el.id, text: (el.textContent || '').trim().substring(0, 40), className: el.className.substring(0, 60) }))
      .filter(b => b.text.length > 0);
  });
  btns.forEach((b, i) => console.log(`[${i}] <${b.tag}> id="${b.id}" text="${b.text}" class="${b.className.substring(0,45)}"`));

  // Check if profile form (group/app) is now visible
  console.log('\n=== PROFILE FORM INPUTS VISIBLE? ===');
  const groupVisible = await page.locator('#profilecreationForm\\:existingClustername_input').isVisible().catch(() => false);
  const appVisible = await page.locator('#profilecreationForm\\:existingAppusername_input').isVisible().catch(() => false);
  console.log('Group input visible:', groupVisible);
  console.log('App input visible:', appVisible);

  await page.screenshot({ path: 'reports/screenshots/after-setup.png', fullPage: true });
  await page.waitForTimeout(15000);
  await browser.close();
}

main();
