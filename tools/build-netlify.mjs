// Build the public site for Netlify into dist/: the same files the game server serves (its allow-list),
// the pages at their short addresses, and the relay function that reaches the live city on the owner's machine.
//   node tools/build-netlify.mjs            then  node tools/dist-serve.mjs  (local copy)  or the publish step in README
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const VERSION = fs.readFileSync(path.join(ROOT, 'VERSION'), 'utf8').trim();

// the server's allow-list (server/http.mjs), minus test fixtures
const ALLOW = [
  /^client\/[\w.-]+\.(js|mjs|css|html)$/, /^lib\/[\w.-]+\.mjs$/, /^vendor\/(phaser\.min\.js|colyseus\.js|[\w-]+LICENSE[\w.-]*)$/,
  /^assets\/kenney\/[\w-]+\/[\w.-]+\.(png|txt|ogg)$/, /^assets\/(?!fixtures\/)[\w-]+\/[\w.-]+\.(png|webp|jpg|ogg|mp3|wav)$/,
  /^maps\/[\w-]+\.tmj$/, /^fonts\/[\w.-]+\.(ttf|woff2|txt)$/, /^data\/col-[\w-]+\.json$/,
  /^(VERSION|LICENSE|CREDITS\.md|LICENCES\.md)$/,
];
const PAGES = { '/board': 'client/board.html', '/gallery': 'client/gallery.html', '/prizes': 'client/prizes.html', '/admin': 'client/admin.html' };

fs.rmSync(DIST, { recursive: true, force: true });
let files = 0, bytes = 0;
function walk(rel) {
  for (const e of fs.readdirSync(path.join(ROOT, rel), { withFileTypes: true })) {
    const r = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) { if (!['node_modules', '.git', '.data', '.data-live', '.run', 'dist', 'qa', 'tools', 'server', 'design-refs', 'learnings', 'docs', 'deploy', 'art'].includes(r)) walk(r); continue; }
    if (!ALLOW.some(re => re.test(r))) continue;
    const to = path.join(DIST, r); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(path.join(ROOT, r), to);
    files++; bytes += fs.statSync(to).size;
  }
}
walk('');
fs.copyFileSync(path.join(ROOT, 'client', 'index.html'), path.join(DIST, 'index.html'));

const toml = [
  '# NFTVERSE public site. Built by tools/build-netlify.mjs; do not edit by hand.',
  '[build]', '  publish = "."', '  functions = "netlify/functions"', '',
  ...Object.entries(PAGES).flatMap(([from, file]) => ['[[redirects]]', `  from = "${from}"`, `  to = "/${file}"`, '  status = 200', '']),
  '[[headers]]', '  for = "/assets/*"', '  [headers.values]', '    Cache-Control = "public, max-age=3600"', '',
  '[[headers]]', '  for = "/*"', '  [headers.values]', '    X-Content-Type-Options = "nosniff"', '    Referrer-Policy = "same-origin"', '',
].join('\n');
fs.writeFileSync(path.join(DIST, 'netlify.toml'), toml);
fs.mkdirSync(path.join(DIST, 'netlify', 'functions'), { recursive: true });
fs.writeFileSync(path.join(DIST, 'netlify', 'functions', 'relay.mjs'), fs.readFileSync(path.join(ROOT, 'deploy', 'relay.mjs'), 'utf8').replace("/*VERSION*/'dev'", JSON.stringify(VERSION)));
fs.writeFileSync(path.join(DIST, 'package.json'), JSON.stringify({ name: 'nftverse-site', private: true, version: VERSION, type: 'module', dependencies: { '@netlify/blobs': '^10.0.0' } }, null, 2));
if (!process.argv.includes('--no-install')) execSync('npm install --omit=dev --no-audit --no-fund --loglevel=error', { cwd: DIST, stdio: 'inherit', windowsHide: true });
console.log(`dist/ ready: v${VERSION}, ${files} files, ${(bytes / 1e6).toFixed(1)} MB, relay function + netlify.toml`);
