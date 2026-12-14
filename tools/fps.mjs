// Frame-rate reading on the real graphics card (headless, nothing visible opens).
//   node tools/fps.mjs
// The page tests run on a software renderer, which says nothing about speed; this one asks Chrome for the GPU.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PWPATH = process.env.PW_PLAYWRIGHT || path.resolve(ROOT, '..', 'world-of-hoodcraft', 'node_modules', 'playwright', 'index.mjs');
const { chromium } = await import(pathToFileURL(PWPATH).href);
const browser = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-frame-rate-limit', '--disable-gpu-vsync'] });
const sizes = [
  { name: 'phone 430x932 at 3x', viewport: { width: 430, height: 932 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true },
  { name: 'desktop 1280x800', viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 },
];
for (const { name, ...opts } of sizes) {
  const ctx = await browser.newContext(opts), page = await ctx.newPage();
  await page.goto('http://127.0.0.1:5870/play.html');
  await page.waitForFunction(() => window.__PW && window.__PW.state().ready, null, { timeout: 30000 });
  await page.evaluate(() => window.__PW.start(1234));
  await page.waitForTimeout(2500);
  const r = await page.evaluate(() => new Promise(res => {
    const gl = document.createElement('canvas').getContext('webgl'), ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
    const card = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown';
    const t = []; let last = performance.now(), t0 = last;
    function f(now) { t.push(now - last); last = now; if (now - t0 < 4000) requestAnimationFrame(f); else { t.sort((a, b) => a - b); res({ card, gfx: window.__PW.state().gfx, frames: t.length, fps: Math.round(t.length / ((now - t0) / 1000)), worstMs: Math.round(t[Math.floor(t.length * 0.99)] * 10) / 10 }); } }
    requestAnimationFrame(f);
  }));
  console.log(name + ': ' + JSON.stringify(r));
  await ctx.close();
}
await browser.close();
