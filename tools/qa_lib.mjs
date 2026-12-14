// Shared helpers for the headless checks. Nothing visible opens: every browser is headless.
// Uses Playwright from a sibling project (set PW_PLAYWRIGHT to another copy if needed).
// If nothing answers on the base URL it starts server.mjs hidden and stops that same process at the end.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SHOTS = path.join(ROOT, 'qa', 'shots');
export const BASE = (process.env.NV_BASE || 'http://localhost:5920').replace(/\/+$/, '');
const PWPATH = process.env.PW_PLAYWRIGHT || path.resolve(ROOT, '..', 'world-of-hoodcraft', 'node_modules', 'playwright', 'index.mjs');
export const { chromium } = await import(pathToFileURL(PWPATH).href);
fs.mkdirSync(SHOTS, { recursive: true });
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const VIEWS = { phone: { viewport: { width: 430, height: 932 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }, desktop: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 } };

const up = async () => { try { const r = await fetch(BASE + '/api/status', { signal: AbortSignal.timeout(5000) }); return r.ok; } catch { return false; } };
let child = null;
export async function ensureServer(env = {}) {
  if (await up()) { if (Object.keys(env).length) throw new Error('A server is already running on ' + BASE + ': another test is probably using it. Stop it (by its PID) first, so the two tests do not share a database.'); return; }
  child = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, windowsHide: true, stdio: 'ignore', env: { ...process.env, ...env } });
  for (let i = 0; i < 60 && !(await up()); i++) await sleep(200);
  if (!(await up())) throw new Error('server did not start');
}
export function stopServer() { if (child) { try { process.kill(child.pid); } catch { /* gone */ } child = null; } }

export const results = [];
export function check(name, ok, extra) {
  results.push({ name, ok: !!ok, extra });
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? '  ' + JSON.stringify(extra) : ''));
}
export function summary(file) {
  const failed = results.filter(r => !r.ok);
  fs.writeFileSync(path.join(ROOT, 'qa', file), JSON.stringify({ at: new Date().toISOString(), passed: results.length - failed.length, failed: failed.length, results }, null, 1));
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  return failed.length;
}

export async function launch(gpu = false) {
  const args = gpu ? ['--use-angle=d3d11', '--use-gl=angle', '--ignore-gpu-blocklist', '--enable-gpu-rasterization']
    : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
  return chromium.launch({ headless: true, args });
}

export async function openPage(browser, view, url = BASE + '/') {
  const ctx = await browser.newContext({ ...VIEWS[view], reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('console', m => { if (m.type() === 'error') page.errors.push(m.text()); });
  page.on('pageerror', e => page.errors.push(String(e)));
  await page.goto(url, { waitUntil: 'load' });
  return page;
}

export const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, name + '.png') });
export const st = page => page.evaluate(() => window.__NV && window.__NV.state());
export async function waitFor(page, fn, arg, timeout = 15000) { return page.waitForFunction(fn, arg, { timeout, polling: 100 }); }
export async function overflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
}

// Real touch drag through Chrome DevTools, so the page sees pointerType "touch".
export async function touchDrag(page, from, to, holdMs = 1000) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from[0], y: from[1] }] });
  const steps = 6;
  for (let i = 1; i <= steps; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from[0] + (to[0] - from[0]) * i / steps, y: from[1] + (to[1] - from[1]) * i / steps }] });
    await sleep(16);
  }
  await sleep(holdMs);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}
export async function tap(page, x, y) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await sleep(40);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}
