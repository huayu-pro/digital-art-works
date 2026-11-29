#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SRC_DIR = path.join(ROOT, 'src');
const INDEX_HTML = path.join(ROOT, 'index.html');

const BANNED_CSS_FONTS = /\b(sans-serif|serif|system-ui|PingFang|Microsoft YaHei|Arial|Helvetica|Inter|Roboto|Geist)\b/i;
const PLACEHOLDER_COMMENT = /\/\/\s*(TODO|FIXME|简化实现|此处省略)/i;
const VISIBLE_TEXT_ASSIGN = /\.textContent\s*=\s*(['"`])([^'"`]+)\1/g;

const violations = [];

function walkFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, out);
    } else if (/\.(ts|css|glsl|html)$/.test(entry.name) && !entry.name.endsWith('.test.ts')) {
      out.push(full);
    }
  }
  return out;
}

const files = [INDEX_HTML, ...walkFiles(SRC_DIR)];

for (const file of files) {
  const rel = path.relative(ROOT, file);
  const content = fs.readFileSync(file, 'utf8');

  if (PLACEHOLDER_COMMENT.test(content)) {
    violations.push(`[Placeholder] Found TODO/FIXME comment in ${rel}`);
  }

  if (file.endsWith('.css')) {
    const lines = content.split('\n');
    lines.forEach((line, idx) => {
      if (BANNED_CSS_FONTS.test(line)) {
        violations.push(`[ModernFont] ${rel}:${idx + 1} -> ${line.trim()}`);
      }
    });
  }

  if (file.endsWith('.ts')) {
    let match;
    while ((match = VISIBLE_TEXT_ASSIGN.exec(content)) !== null) {
      const literal = match[2];
      // Ignore template placeholders like ${...}
      const cleaned = literal.replace(/\$\{[^}]+\}/g, '');
      if (/[0-9A-Za-z]/.test(cleaned)) {
        violations.push(`[VisibleASCII] ${rel} assigns ASCII/digit textContent: "${literal}"`);
      }
    }
  }
}

if (violations.length > 0) {
  console.error('Calligraphy Purity Audit FAILED:');
  for (const v of violations) console.error('  -', v);
  process.exit(1);
}

console.log(`Calligraphy Purity Audit PASSED (${files.length} files verified: 0 modern fonts, 0 visible ASCII/digits, 0 placeholders).`);
