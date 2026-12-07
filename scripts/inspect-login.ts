import { chromium } from 'playwright';

/**
 * Reconnaissance script — inspects the login page and outputs element info.
 * Run with: npx ts-node scripts/inspect-login.ts
 */
async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  try {
    await page.goto('https://automationtest.surpaassaas.com/surpaas/', {
      waitUntil: 'networkidle',
      timeout: 30000,
    });

    console.log('\n=== PAGE INFO ===');
    console.log('URL:', page.url());
    console.log('Title:', await page.title());

    // Capture all input elements
    const inputs = await page.evaluate(() => {
      const elements = document.querySelectorAll('input');
      return Array.from(elements).map((el) => ({
        tag: el.tagName,
        type: el.type,
        id: el.id,
        name: el.name,
        placeholder: el.placeholder,
        className: el.className.substring(0, 100),
        testId: el.getAttribute('data-testid'),
        ariaLabel: el.getAttribute('aria-label'),
      }));
    });

    console.log('\n=== INPUT ELEMENTS ===');
    inputs.forEach((input, i) => {
      console.log(`[${i}]`, JSON.stringify(input, null, 2));
    });

    // Capture all buttons
    const buttons = await page.evaluate(() => {
      const elements = document.querySelectorAll('button, input[type="submit"], a.btn, [role="button"]');
      return Array.from(elements).map((el) => ({
        tag: el.tagName,
        type: (el as HTMLButtonElement).type,
        id: el.id,
        text: el.textContent?.trim().substring(0, 50),
        className: el.className.substring(0, 100),
        testId: el.getAttribute('data-testid'),
      }));
    });

    console.log('\n=== BUTTONS ===');
    buttons.forEach((btn, i) => {
      console.log(`[${i}]`, JSON.stringify(btn, null, 2));
    });

    // Capture links with "forgot" or "password"
    const links = await page.evaluate(() => {
      const elements = document.querySelectorAll('a');
      return Array.from(elements)
        .filter((el) => {
          const text = el.textContent?.toLowerCase() || '';
          const href = el.href?.toLowerCase() || '';
          return text.includes('forgot') || text.includes('password') || href.includes('forgot');
        })
        .map((el) => ({
          text: el.textContent?.trim(),
          href: el.href,
          id: el.id,
          className: el.className.substring(0, 80),
        }));
    });

    console.log('\n=== FORGOT PASSWORD LINKS ===');
    links.forEach((link, i) => {
      console.log(`[${i}]`, JSON.stringify(link, null, 2));
    });

    // Capture page HTML structure around form
    const formHtml = await page.evaluate(() => {
      const form = document.querySelector('form');
      if (form) return form.outerHTML.substring(0, 2000);
      // If no form, look for login-related containers
      const container = document.querySelector('.login, #login, [class*="login"], [class*="auth"]');
      if (container) return container.outerHTML.substring(0, 2000);
      return 'No form or login container found';
    });

    console.log('\n=== FORM HTML (first 2000 chars) ===');
    console.log(formHtml);

  } catch (error) {
    console.error('Error:', error);
  } finally {
    await browser.close();
  }
}

main();
