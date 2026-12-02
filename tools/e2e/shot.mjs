// Screenshot a route for visual review: node tools/e2e/shot.mjs <url> <out.png> [clickButtonName] [width]
import { chromium } from 'playwright-core';

const [url, out, click, width = '1100'] = process.argv.slice(2);
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: Number(width), height: 900 } });
await page.goto(url, { waitUntil: 'networkidle' });
await page.waitForTimeout(500);
if (click) {
  await page.getByRole('button', { name: click }).first().click();
  await page.waitForTimeout(Number(process.env.WAIT ?? 1500));
}
await page.screenshot({ path: out, fullPage: true });
await browser.close();
