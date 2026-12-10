// Erzeugt die App-Icons (PNG) mit dem installierten Chrome: Himmel + Sterne + Wolken aus dem
// Leducminhtcg-Banner, Blob in der Mitte. Vorlage: scripts/icon/icon.html (Bilder daneben).
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 512, height: 512 } });
await page.goto('file:///' + path.resolve('scripts/icon/icon.html').replace(/\\/g, '/'));
await page.waitForTimeout(300);
await page.screenshot({ path: 'app/icon-512.png' });
await browser.close();
for (const s of [180, 192]) {
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', 'app/icon-512.png', '-vf', `scale=${s}:${s}:flags=lanczos`, `app/icon-${s}.png`]);
}
console.log('Icons: 512, 192, 180');
