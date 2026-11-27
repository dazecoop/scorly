#!/usr/bin/env node
/**
 * Build a drag/drop-ready, zipped extension package for Chrome or Firefox.
 *
 * Usage:
 *   node scripts/build.js chrome
 *   node scripts/build.js firefox
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const BROWSER = process.argv[2];
if (BROWSER !== 'chrome' && BROWSER !== 'firefox') {
  console.error('Usage: node scripts/build.js <chrome|firefox>');
  process.exit(1);
}

const ROOT = path.join(__dirname, '..');
const DIST_ROOT = path.join(ROOT, 'dist');
const OUT_DIR = path.join(DIST_ROOT, BROWSER);
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
const ZIP_NAME = `scorly-${BROWSER}-v${manifest.version}.zip`;
const ZIP_PATH = path.join(DIST_ROOT, ZIP_NAME);

// Files/dirs copied verbatim into the package root.
const INCLUDE = ['manifest.json', 'icons', 'popup', 'compare', 'background', 'settings'];

function copyRecursive(src, dest) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      if (entry === '.DS_Store') continue;
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
  } else {
    fs.copyFileSync(src, dest);
  }
}

// Clean previous output for this browser.
fs.rmSync(OUT_DIR, { recursive: true, force: true });
fs.rmSync(ZIP_PATH, { force: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

for (const item of INCLUDE) {
  copyRecursive(path.join(ROOT, item), path.join(OUT_DIR, item));
}

// The root manifest.json carries both browsers' sidebar keys so the repo
// loads unpacked in either. Each package keeps only its own: Chrome's side
// panel (side_panel + the sidePanel permission) or Firefox's sidebar_action,
// so neither store's validator warns about the other's keys. Chrome ignores
// browser_specific_settings, which Firefox needs for its stable add-on id.
const outManifest = JSON.parse(JSON.stringify(manifest));
if (BROWSER === 'chrome') {
  delete outManifest.sidebar_action;
} else {
  delete outManifest.side_panel;
  delete outManifest.minimum_chrome_version;
  outManifest.permissions = outManifest.permissions.filter((p) => p !== 'sidePanel');
}
fs.writeFileSync(path.join(OUT_DIR, 'manifest.json'), JSON.stringify(outManifest, null, 2) + '\n');

execSync(`zip -r -X "${ZIP_PATH}" . -x '.DS_Store' -x '__MACOSX/*'`, {
  cwd: OUT_DIR,
  stdio: 'inherit',
});

console.log(`\n[build:${BROWSER}] ready → ${path.relative(ROOT, ZIP_PATH)}`);
console.log(`[build:${BROWSER}] unpacked copy → ${path.relative(ROOT, OUT_DIR)}/`);
