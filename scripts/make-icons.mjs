// Erzeugt die App-Icons (PNG) mit dem installierten Chrome.
import { chromium } from 'playwright';

const html = (s) => `<html><body style="margin:0"><div style="width:${s}px;height:${s}px;background:#14161b;display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:Segoe UI,Arial,sans-serif">
<div style="font-size:${s * 0.36}px;font-weight:900;color:#f2b33d;line-height:1">OP</div>
<div style="font-size:${s * 0.15}px;font-weight:700;color:#eef0f4;margin-top:${s * 0.04}px">ANKAUF</div></div></body></html>`;

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
for (const s of [180, 192, 512]) {
  await page.setViewportSize({ width: s, height: s });
  await page.setContent(html(s));
  await page.screenshot({ path: `app/icon-${s}.png` });
}
await browser.close();
console.log('Icons erstellt');
