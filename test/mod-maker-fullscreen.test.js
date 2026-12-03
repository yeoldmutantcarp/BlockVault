import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

test('the embedded Maker iframe is explicitly allowed to enter fullscreen', () => {
  const html = read('public/index.html');
  assert.match(html, /id="makerFullscreenButton"/);
  assert.match(html, /id="modMakerFrame"[^>]*allow="fullscreen"[^>]*allowfullscreen/);
});

test('the parent fullscreen fallback moves the iframe into a body-level portal', () => {
  const app = read('public/app.js');
  const css = read('public/visual-refresh.css');
  assert.match(app, /function setMakerFullscreenFallback\(active\)/);
  assert.match(app, /document\.body\.append\(makerFullscreenPortal\)/);
  assert.match(app, /makerFullscreenPlaceholder\.parentNode\.insertBefore\(frame, makerFullscreenPlaceholder\)/);
  assert.match(app, /frame\.requestFullscreen\(\{ navigationUI: 'hide' \}\)/);
  assert.match(css, /\.maker-fullscreen-portal\s*\{[^}]*position:\s*fixed/s);
  assert.match(css, /\.maker-fullscreen-portal\s*>\s*\.mod-maker-frame/);
});

test('Forge Studio requests fullscreen from its own document in the click handler', () => {
  const maker = read('public/mod-maker.html');
  assert.match(maker, /document\.documentElement\.requestFullscreen/);
  assert.match(maker, /blockvault:fullscreen-state/);
  assert.match(maker, /window\.parent\.BlockVaultMaker\?\.enterFallback/);
  assert.match(maker, /event\.key !== 'Escape'/);
});

test('parent and child synchronize state with strict source and origin checks', () => {
  const app = read('public/app.js');
  const maker = read('public/mod-maker.html');
  assert.match(app, /childDocument\.addEventListener\('fullscreenchange', syncMakerFullscreen\)/);
  assert.match(app, /event\.origin !== window\.location\.origin/);
  assert.match(app, /event\.source !== frame\.contentWindow/);
  assert.match(app, /makerFullscreenPortal\) exitMakerFullscreen\(\)/);
  assert.match(maker, /document\.addEventListener\('fullscreenchange', announceFullscreenState\)/);
});

test('the visual refresh stylesheets are loaded after the originals', () => {
  const index = read('public/index.html');
  const maker = read('public/mod-maker.html');
  assert.match(index, /visual-refresh\.css/);
  assert.match(maker, /forge-refresh\.css/);
  assert.match(read('public/forge-refresh.css'), /\.code-layout/);
});
