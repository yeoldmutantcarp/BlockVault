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

test('the outer BlockVault fullscreen control handles native fullscreen and fallback mode', () => {
  const app = read('public/app.js');
  assert.match(app, /function toggleMakerFullscreen\(\)/);
  assert.match(app, /frame\.requestFullscreen/);
  assert.match(app, /maker-fullscreen-fallback/);
  assert.match(app, /window\.BlockVaultMaker/);
  assert.match(app, /fullscreenchange/);
});

test('the Forge toolbar has its own fullscreen control and receives fullscreen state', () => {
  const maker = read('public/mod-maker.html');
  assert.match(maker, /data-action="maker-fullscreen"/);
  assert.match(maker, /window\.parent[^\n]*BlockVaultMaker/);
  assert.match(maker, /blockvault:fullscreen-state/);
  assert.ok(maker.includes("event.key !== 'Escape'"));
});

test('fullscreen and mobile styling work across the full embedded Maker', () => {
  const css = read('public/styles.css');
  const maker = read('public/mod-maker.html');
  assert.match(css, /\.mod-maker-frame:fullscreen/);
  assert.match(css, /\.maker-fullscreen-fallback/);
  assert.match(css, /body\.maker-fullscreen-active/);
  assert.match(maker, /forge-mobile-code-layout-fix/);
  assert.match(maker, /code-toolbar > div:last-child/);
});
