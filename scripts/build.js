#!/usr/bin/env node
// Combines src/ into the single, dependency-free waterfall.html.
//
// src/index.html is the page template. A line holding only `<!-- @include path -->` is replaced by the
// contents of that file (path relative to the file containing the directive; included files may include
// others). All JS files land in one <script>, so they share one scope and run in the order listed.
//
//   node scripts/build.js           write waterfall.html
//   node scripts/build.js --check   exit 1 if waterfall.html is not up to date with src/
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ENTRY = path.join(ROOT, 'src', 'index.html');
const OUT = path.join(ROOT, 'waterfall.html');
const INCLUDE = /^[ \t]*<!--[ \t]*@include[ \t]+(\S+)[ \t]*-->[ \t]*$/;

function expand(file, stack = []) {
  if (stack.includes(file)) throw new Error(`Include cycle: ${[...stack, file].map(f => path.relative(ROOT, f)).join(' → ')}`);
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) {
    const from = stack.length ? ` (included from ${path.relative(ROOT, stack[stack.length - 1])})` : '';
    throw new Error(`Cannot read ${path.relative(ROOT, file)}${from}`);
  }
  const lines = text.split('\n');
  const out = lines.map(line => {
    const m = INCLUDE.exec(line);
    if (!m) return line;
    // Included content replaces the directive line; drop its final newline so the line count stays exact.
    return expand(path.resolve(path.dirname(file), m[1]), [...stack, file]).replace(/\n$/, '');
  });
  return out.join('\n');
}

const html = expand(ENTRY);
const rel = path.relative(process.cwd(), OUT) || OUT;
if (process.argv.includes('--check')) {
  const current = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
  if (current !== html) {
    console.error(`${rel} is out of date with src/. Run: npm run build`);
    process.exit(1);
  }
  console.log(`${rel} is up to date.`);
} else {
  fs.writeFileSync(OUT, html);
  console.log(`Wrote ${rel} (${(Buffer.byteLength(html) / 1024).toFixed(1)} KiB)`);
}
