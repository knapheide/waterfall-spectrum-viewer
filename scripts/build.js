#!/usr/bin/env node
// Combines src/ into single, dependency-free pages: dist/waterfall.html and dist/vna.html.
//
// Each page has a template (see PAGES). A line holding only `<!-- @include path -->` is replaced by the
// contents of that file (path relative to the file containing the directive; included files may include
// others). All JS files land in one <script>, so they share one scope and run in the order listed.
//
//   node scripts/build.js   write all pages to dist/
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PAGES = {   // template → built page
  'src/index.html': 'dist/waterfall.html',
  'src/vna/index.html': 'dist/vna.html',
};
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

for (const [entry, target] of Object.entries(PAGES)) {
  const html = expand(path.join(ROOT, entry)), out = path.join(ROOT, target);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, html);
  console.log(`Wrote ${path.relative(process.cwd(), out) || out} (${(Buffer.byteLength(html) / 1024).toFixed(1)} KiB)`);
}
