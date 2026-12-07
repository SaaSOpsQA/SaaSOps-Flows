import { chromium } from 'playwright';

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await page.goto('https://automationtest.surpaassaas.com/surpaas/', { waitUntil: 'networkidle', timeout: 30000 });
  
  const inputs = await page.evaluate(() => {
    const elements = document.querySelectorAll('input[type="text"], input[type="password"], input[type="email"]');
    return Array.from(elements).map(el => ({
      id: el.id,
      name: el.name,
      type: el.type,
      placeholder: el.placeholder,
      className: el.className.substring(0, 80),
    }));
  });
  
  console.log('=== TEXT/PASSWORD/EMAIL INPUTS ===');
  console.log(JSON.stringify(inputs, null, 2));
  await browser.close();
}

main();
