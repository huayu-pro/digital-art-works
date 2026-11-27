#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const IS_ULTIMATE = process.argv.includes('--ultimate');
const IS_FINAL = process.argv.includes('--final') || IS_ULTIMATE;

const EXPECTED_SCRIPTS = [
  './src/dream-core.js',
  './src/temporal-schism.js',
  './src/somatic-drowning.js',
  './src/reality-bleed.js',
  './src/psyche-erosion.js',
  './src/tactile-abyss.js',
  './src/diegetic-guidance.js',
  './src/glyph-sculptor.js',
  './src/shaders-fluid.js',
  './src/shaders-world.js',
  './src/webgl-engine.js',
  './src/overlay-canvas.js',
  './src/interactions.js',
  './src/audio-engine.js',
  './src/dream-archive.js',
  './src/meta-paranoia.js'
];

const violations = [];
const infoNotes = [];

function addViolation(file, line, rule, message) {
  violations.push({
    file: file || '.',
    line: line || 1,
    rule,
    message
  });
}

function readUtf8(relPath) {
  const absPath = path.join(ROOT, relPath);
  return fs.readFileSync(absPath, 'utf8');
}

function lineNumberAt(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i++) {
    if (text.charCodeAt(i) === 10) {
      line += 1;
    }
  }
  return line;
}

function maskKeepNewlines(str) {
  return str.replace(/[^\n]/g, ' ');
}

function listRuntimeFiles() {
  const files = ['index.html'];
  const srcDir = path.join(ROOT, 'src');
  if (fs.existsSync(srcDir)) {
    const entries = fs.readdirSync(srcDir).sort();
    for (const entry of entries) {
      if (entry.endsWith('.js')) {
        files.push(path.posix.join('src', entry));
      }
    }
  }
  return files;
}

// 1. Constitution & Structure Check
function checkConstitutionAndStructure() {
  const agentPath = path.join(ROOT, 'Agent.md');
  const agentsUpperPath = path.join(ROOT, 'AGENTS.md');

  if (!fs.existsSync(agentPath)) {
    addViolation('Agent.md', 1, 'CONSTITUTION', 'Missing Agent.md at workspace root.');
  }
  if (!fs.existsSync(agentsUpperPath)) {
    addViolation('AGENTS.md', 1, 'CONSTITUTION', 'Missing AGENTS.md at workspace root.');
  }
  if (fs.existsSync(agentPath) && fs.existsSync(agentsUpperPath)) {
    const bufA = fs.readFileSync(agentPath);
    const bufB = fs.readFileSync(agentsUpperPath);
    if (Buffer.compare(bufA, bufB) !== 0) {
      addViolation('AGENTS.md', 1, 'CONSTITUTION', 'AGENTS.md is not byte-identical to Agent.md.');
    }
  }

  const indexPath = path.join(ROOT, 'index.html');
  if (!fs.existsSync(indexPath)) {
    addViolation('index.html', 1, 'STRUCTURE', 'Missing index.html.');
    return;
  }

  const html = readUtf8('index.html');
  if (!/<title>\s*溺眠\s*<\/title>/.test(html)) {
    addViolation('index.html', 1, 'STRUCTURE', 'Missing exact <title>溺眠</title>.');
  }
  if (!/<canvas[^>]*\bid\s*=\s*["']gl-dream["'][^>]*>/i.test(html)) {
    addViolation('index.html', 1, 'STRUCTURE', 'Missing <canvas id="gl-dream">.');
  }
  if (!/<canvas[^>]*\bid\s*=\s*["']overlay-canvas["'][^>]*>/i.test(html)) {
    addViolation('index.html', 1, 'STRUCTURE', 'Missing <canvas id="overlay-canvas">.');
  }

  const scriptRegex = /<script\b([^>]*?)\bsrc\s*=\s*["']([^"']+)["']([^>]*)>/gi;
  const foundScripts = [];
  let match;
  while ((match = scriptRegex.exec(html)) !== null) {
    const attrs = (match[1] + ' ' + match[3]).toLowerCase();
    const src = match[2];
    const line = lineNumberAt(html, match.index);
    if (!/\bdefer\b/.test(attrs)) {
      addViolation('index.html', line, 'STRUCTURE', `Script "${src}" must include the defer attribute.`);
    }
    foundScripts.push({ src, line });

    const resolved = path.join(ROOT, src);
    if (!fs.existsSync(resolved)) {
      addViolation('index.html', line, 'STRUCTURE', `Missing script target "${src}" (404 risk).`);
    }
  }

  if (foundScripts.length !== EXPECTED_SCRIPTS.length) {
    addViolation(
      'index.html',
      1,
      'STRUCTURE',
      `Expected ${EXPECTED_SCRIPTS.length} <script defer> modules, found ${foundScripts.length}.`
    );
  } else {
    for (let i = 0; i < EXPECTED_SCRIPTS.length; i++) {
      if (foundScripts[i].src !== EXPECTED_SCRIPTS[i]) {
        addViolation(
          'index.html',
          foundScripts[i].line,
          'STRUCTURE',
          `Script order mismatch at slot ${i + 1}: expected "${EXPECTED_SCRIPTS[i]}", got "${foundScripts[i].src}".`
        );
      }
    }
  }
}

// 2. Pattern-based redlines (Zero-Font, Zero-External/CORS, Anti-Placeholder, Pure Black/White)
function checkLineRedlines(files) {
  const rules = [
    { rule: 'ZERO_FONT', regex: /\bfillText\b/, msg: 'Forbidden Canvas fillText() usage.' },
    { rule: 'ZERO_FONT', regex: /\bstrokeText\b/, msg: 'Forbidden Canvas strokeText() usage.' },
    { rule: 'ZERO_FONT', regex: /font-family/i, msg: 'Forbidden CSS font-family declaration.' },
    { rule: 'ZERO_FONT', regex: /@font-face/i, msg: 'Forbidden @font-face declaration.' },
    { rule: 'ZERO_FONT', regex: /fonts\.googleapis/i, msg: 'Forbidden Google Fonts reference.' },
    { rule: 'ZERO_FONT', regex: /fonts\.gstatic/i, msg: 'Forbidden Google Fonts static reference.' },

    { rule: 'ZERO_EXTERNAL', regex: /http:\/\//i, msg: 'Forbidden external http:// URL.' },
    { rule: 'ZERO_EXTERNAL', regex: /https:\/\//i, msg: 'Forbidden external https:// URL.' },
    { rule: 'ZERO_CORS', regex: /type\s*=\s*["']?module["']?/i, msg: 'Forbidden ES module script type="module".' },
    { rule: 'ZERO_CORS', regex: /(?:^|[^\w$])import(?:\s+|\s*\()/, msg: 'Forbidden ES module import syntax.' },
    { rule: 'ZERO_CORS', regex: /(?:^|[^\w$])export\s+/, msg: 'Forbidden ES module export syntax.' },
    { rule: 'ZERO_CORS', regex: /\b(?:AudioWorklet|audioWorklet|AudioWorkletNode)\b/, msg: 'Forbidden AudioWorklet usage (breaks file:// CORS).' },
    { rule: 'ZERO_CORS_AUDIO', regex: /\b(?:ScriptProcessorNode|createScriptProcessor)\b/, msg: 'Forbidden deprecated ScriptProcessorNode usage.' },

    { rule: 'NO_PLACEHOLDER', regex: /\/\/\s*\.{2,}\s*省略/, msg: 'Forbidden lazy omission placeholder.' },
    { rule: 'NO_PLACEHOLDER', regex: /\/\/.*前略/, msg: 'Forbidden lazy omission placeholder.' },
    { rule: 'NO_PLACEHOLDER', regex: /\bTODO\s*:/i, msg: 'Forbidden TODO: placeholder.' },

    { rule: 'ZERO_PERMISSION_POPUP', regex: /\bgetUserMedia\b/, msg: 'Forbidden getUserMedia permission prompt.' },
    { rule: 'ZERO_PERMISSION_POPUP', regex: /\brequestPermission\b/, msg: 'Forbidden requestPermission browser prompt.' },
    { rule: 'ZERO_PERMISSION_POPUP', regex: /\b(?:alert|confirm|prompt)\s*\(/, msg: 'Forbidden browser alert()/confirm()/prompt() popup.' },
    { rule: 'SYNC_CAPTURE_PERF', regex: /preserveDrawingBuffer\s*:\s*true/, msg: 'Forbidden preserveDrawingBuffer: true (must use end-of-frame sync capture).' },

    { rule: 'OPTICAL_PALETTE', regex: /(?:#000000|#ffffff)\b/i, msg: 'Forbidden pure #000000 or #FFFFFF color.' }
  ];

  const stubRegex = /\/\*\s*STAGE_STUB:(\d+)\s*\*\//g;
  const stubs = [];

  for (const relPath of files) {
    const content = readUtf8(relPath);
    const lines = content.split(/\r?\n/);

    for (let idx = 0; idx < lines.length; idx++) {
      const lineText = lines[idx];
      const lineNo = idx + 1;

      for (const r of rules) {
        if (r.regex.test(lineText)) {
          addViolation(relPath, lineNo, r.rule, r.msg);
        }
      }

      stubRegex.lastIndex = 0;
      let stubMatch;
      while ((stubMatch = stubRegex.exec(lineText)) !== null) {
        stubs.push({
          file: relPath,
          line: lineNo,
          stage: Number(stubMatch[1])
        });
        if (IS_FINAL) {
          addViolation(
            relPath,
            lineNo,
            'FINAL_NO_STUBS',
            `Residual STAGE_STUB:${stubMatch[1]} is forbidden in --final mode.`
          );
        }
      }
    }
  }

  if (stubs.length > 0 && !IS_FINAL) {
    const summary = stubs.map((s) => `${s.file}:${s.line}(S${s.stage})`).join(', ');
    infoNotes.push(`[INFO] Active Stage Stubs (${stubs.length}): ${summary}`);
  } else if (stubs.length === 0) {
    infoNotes.push('[INFO] Active Stage Stubs: 0 (All modules de-stubbed).');
  }
}

// 3. Zero Visible HTML Text inside <body>
function checkZeroBodyText() {
  const indexPath = path.join(ROOT, 'index.html');
  if (!fs.existsSync(indexPath)) {
    return;
  }
  const html = readUtf8('index.html');
  const bodyMatch = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(html);
  if (!bodyMatch) {
    addViolation('index.html', 1, 'ZERO_HTML_TEXT', 'Missing <body>...</body> section.');
    return;
  }

  const bodyStartLine = lineNumberAt(html, bodyMatch.index + bodyMatch[0].indexOf('>') + 1);
  let bodyInner = bodyMatch[1];

  bodyInner = bodyInner
    .replace(/<aside\b[^>]*\bid\s*=\s*["']somnus-guide-root["'][^>]*>[\s\S]*?<\/aside>/gi, maskKeepNewlines)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, maskKeepNewlines)
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, maskKeepNewlines)
    .replace(/<!--[\s\S]*?-->/g, maskKeepNewlines)
    .replace(/<[^>]+>/g, maskKeepNewlines);

  const bodyLines = bodyInner.split(/\r?\n/);
  for (let i = 0; i < bodyLines.length; i++) {
    if (/\S/.test(bodyLines[i])) {
      addViolation(
        'index.html',
        bodyStartLine + i,
        'ZERO_HTML_TEXT',
        `Visible text node inside <body>: "${bodyLines[i].trim()}"`
      );
    }
  }
}

// 4. Full JS Syntax Static Compilation Check
function checkJsSyntax(files) {
  for (const relPath of files) {
    if (!relPath.endsWith('.js')) {
      continue;
    }
    const code = readUtf8(relPath);
    try {
      new vm.Script(code, { filename: relPath });
    } catch (err) {
      let line = 1;
      if (err && typeof err.stack === 'string') {
        const escaped = relPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const m = new RegExp(escaped + ':(\\d+)').exec(err.stack);
        if (m) {
          line = Number(m[1]);
        }
      }
      addViolation(relPath, line, 'JS_SYNTAX', err ? err.message : 'SyntaxError');
    }
  }
}

// 5. Original Glyph Matrix 19x17 Validation (activates once glyph-sculptor.js is de-stubbed)
function checkGlyphSculptorMatrix() {
  const relPath = 'src/glyph-sculptor.js';
  const absPath = path.join(ROOT, relPath);
  if (!fs.existsSync(absPath)) {
    return;
  }
  const code = readUtf8(relPath);
  if (/\/\*\s*STAGE_STUB:\d+\s*\*\//.test(code)) {
    infoNotes.push(`[SKIP] ${relPath} is a Stage stub; 19x17 glyph matrix check activates on de-stub.`);
    return;
  }

  const glyphs = [];
  const arrayRegex = /['"]?([\u4e00-\u9fff])['"]?\s*:\s*\[([\s\S]*?)\]/g;
  let m;
  while ((m = arrayRegex.exec(code)) !== null) {
    const ch = m[1];
    const body = m[2];
    const startLine = lineNumberAt(code, m.index);
    const rows = [];
    const rowRegex = /['"]([.:+#\s\S]*?)['"]/g;
    let rm;
    while ((rm = rowRegex.exec(body)) !== null) {
      rows.push({
        text: rm[1],
        line: lineNumberAt(code, m.index + m[0].indexOf('[') + 1 + rm.index)
      });
    }
    glyphs.push({ ch, startLine, rows });
  }

  const tplRegex = /['"]?([\u4e00-\u9fff])['"]?\s*:\s*`([\s\S]*?)`/g;
  while ((m = tplRegex.exec(code)) !== null) {
    const ch = m[1];
    const raw = m[2].replace(/^\r?\n/, '').replace(/\r?\n[ \t]*$/, '');
    const startLine = lineNumberAt(code, m.index);
    const rawLines = raw.split(/\r?\n/);
    const rows = rawLines.map((lineText, idx) => ({
      text: lineText.trim(),
      line: startLine + idx + 1
    }));
    glyphs.push({ ch, startLine, rows });
  }

  if (glyphs.length === 0) {
    addViolation(relPath, 1, 'GLYPH_MATRIX', 'De-stubbed glyph-sculptor.js contains 0 sculpted 19x17 glyphs.');
    return;
  }

  for (const g of glyphs) {
    if (g.rows.length !== 19) {
      addViolation(
        relPath,
        g.startLine,
        'GLYPH_MATRIX',
        `Glyph "${g.ch}" has ${g.rows.length} rows; expected exactly 19 rows.`
      );
      continue;
    }
    for (let r = 0; r < g.rows.length; r++) {
      const row = g.rows[r];
      if (row.text.length !== 17) {
        addViolation(
          relPath,
          row.line,
          'GLYPH_MATRIX',
          `Glyph "${g.ch}" row ${r + 1} has length ${row.text.length}; expected 17 columns.`
        );
      } else if (!/^[.:+#]{17}$/.test(row.text)) {
        addViolation(
          relPath,
          row.line,
          'GLYPH_MATRIX',
          `Glyph "${g.ch}" row ${r + 1} contains invalid characters (allowed: . : + #): "${row.text}".`
        );
      }
    }
  }

  infoNotes.push(`[INFO] Validated ${glyphs.length} sculpted 19x17 glyph matrices.`);

  // Verify exact 64-glyph count and zero duplicate definitions
  const seenGlyphs = new Set();
  for (const g of glyphs) {
    if (seenGlyphs.has(g.ch)) {
      addViolation(relPath, g.startLine, 'GLYPH_DUPLICATE', `Duplicate glyph definition "${g.ch}".`);
    }
    seenGlyphs.add(g.ch);
  }
  if (seenGlyphs.size !== 64) {
    addViolation(relPath, 1, 'GLYPH_COUNT', `Expected exactly 64 unique glyphs, found ${seenGlyphs.size}.`);
  }
  const requiredNew12 = ['冷', '温', '余', '渐', '远', '已', '仍', '空', '孤', '旧', '深', '尽'];
  for (const reqCh of requiredNew12) {
    if (!seenGlyphs.has(reqCh)) {
      addViolation(relPath, 1, 'GLYPH_MISSING_STAGE15', `Missing required Stage 15 glyph "${reqCh}" from 64-glyph dictionary.`);
    }
  }

  // Verify 100% verse & whisper dictionary closure across all runtime modules (excluding meta-paranoia browser title strings)
  function stripJsCommentsKeepNewlines(src) {
    return src
      .replace(/\/\*[\s\S]*?\*\//g, maskKeepNewlines)
      .replace(/(^|[^:\\])\/\/[^\n]*/g, function (m, prefix) {
        return prefix + ' '.repeat(m.length - prefix.length);
      });
  }

  const closureTargets = [
    { file: 'src/glyph-sculptor.js', regex: /(?:text|upperText|lowerText|leftText|rightText)\s*:\s*['"]([^'"]+)['"]/g },
    { file: 'src/glyph-sculptor.js', regex: /(?:chars|upperChars|lowerChars|leftChars|rightChars)\s*:\s*\[([^\]]+)\]/g },
    { file: 'src/glyph-sculptor.js', regex: /activeText\s*=\s*['"]([^'"]+)['"]/g },
    { file: 'src/dream-core.js', regex: /activeText\s*:\s*['"]([^'"]+)['"]/g },
    { file: 'src/psyche-erosion.js', regex: /WARMTH_WHISPER\s*=\s*\[([\s\S]*?)\];/g },
    { file: 'src/tactile-abyss.js', regex: /(?:SLIP_WHISPERS|ECHO_WHISPERS|WATERLOG_WHISPER|EXHAUSTED_WHISPER|LANTERN_DROWN_WHISPER|PENDULUM_STALL_WHISPER|LETTER_TEAR_WHISPER)\s*=\s*\[([\s\S]*?)\];/g },
    { file: 'src/somatic-drowning.js', regex: /HYPOXIA_WHISPERS\s*=\s*\[([\s\S]*?)\];/g },
    { file: 'src/interactions.js', regex: /(?:APHASIA_POOL|APHASIA_SCHISM_POOL)\s*=\s*\[([^\]]+)\]/g },
    { file: 'src/interactions.js', regex: /ESCAPE_WHISPERS\s*=\s*\[([\s\S]*?)\];/g },
    { file: 'src/diegetic-guidance.js', regex: /char\s*:\s*['"]([\u4e00-\u9fff])['"]/g },
    { file: 'src/diegetic-guidance.js', regex: /setLocalizedCue\(\s*['"]([\u4e00-\u9fff])['"]/g },
    { file: 'src/reality-bleed.js', regex: /FOSSIL_WHISPERS\s*=\s*\[([\s\S]*?)\];/g },
    { file: 'src/audio-engine.js', regex: /DISINTEGRATION_WHISPERS\s*=\s*\[([\s\S]*?)\];/g },
    { file: 'src/dream-archive.js', regex: /ARCHIVE_WHISPERS\s*=\s*\[([\s\S]*?)\];/g },
    { file: 'src/dream-archive.js', regex: /PLATE_INSCRIPTIONS\s*=\s*\{([\s\S]*?)\};/g }
  ];

  for (const target of closureTargets) {
    const absTarget = path.join(ROOT, target.file);
    if (!fs.existsSync(absTarget)) {
      continue;
    }
    const srcText = stripJsCommentsKeepNewlines(readUtf8(target.file));
    let cm;
    while ((cm = target.regex.exec(srcText)) !== null) {
      const segment = cm[1] || cm[0];
      const lineNo = lineNumberAt(srcText, cm.index);
      const hanMatches = segment.match(/[\u4e00-\u9fff]/g) || [];
      for (const ch of hanMatches) {
        if (!seenGlyphs.has(ch)) {
          addViolation(
            target.file,
            lineNo,
            'GLYPH_CLOSURE',
            `Character "${ch}" used in verse/cue is missing from 64-glyph dictionary.`
          );
        }
      }
    }
  }
  infoNotes.push('[INFO] Verified 100% verse & cue dictionary closure against 64-glyph table.');
}

// 6. Zero file:// CORS Audio Trap Check
function checkZeroAudioCorsTraps() {
  const relPath = 'src/audio-engine.js';
  const absPath = path.join(ROOT, relPath);
  if (!fs.existsSync(absPath)) {
    addViolation(relPath, 1, 'AUDIO_CORS', 'Missing src/audio-engine.js.');
    return;
  }
  const code = readUtf8(relPath);
  const traps = [
    { regex: /audioWorklet\s*\.\s*addModule/i, msg: 'Forbidden audioWorklet.addModule() call (breaks file:// CORS).' },
    { regex: /\bAudioWorkletNode\b/, msg: 'Forbidden AudioWorkletNode usage.' },
    { regex: /\b(?:ScriptProcessorNode|createScriptProcessor)\b/, msg: 'Forbidden ScriptProcessorNode usage.' },
    { regex: /\bfetch\s*\(/, msg: 'Forbidden external fetch() inside audio-engine.js.' },
    { regex: /\bnew\s+Audio\s*\(/, msg: 'Forbidden new Audio() external media loader.' },
    { regex: /\.(?:mp3|wav|ogg|flac|m4a|aac|webm)(?:['"`?]|$)/i, msg: 'Forbidden external audio asset path.' }
  ];

  const lines = code.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const lineText = lines[i];
    for (const trap of traps) {
      if (trap.regex.test(lineText)) {
        addViolation(relPath, i + 1, 'AUDIO_CORS', trap.msg);
      }
    }
  }
  infoNotes.push('[INFO] Verified 0 file:// CORS audio traps in src/audio-engine.js.');
}

// 7. 3D SDF Anti-Clipping Guard Check
function checkSdfAntiClippingGuards() {
  const relPath = 'src/shaders-world.js';
  const absPath = path.join(ROOT, relPath);
  if (!fs.existsSync(absPath)) {
    addViolation(relPath, 1, 'SDF_GUARD', 'Missing src/shaders-world.js.');
    return;
  }
  const code = readUtf8(relPath);
  const checks = [
    {
      regex: /\bconst\s+float\s+eyeClearance\s*=\s*EYE_MAX_RING_RADIUS\s*\+\s*([0-9.]+)/,
      msg: 'Missing eyeClearance safety backoff constant (>= EYE_MAX_RING_RADIUS + 3.0) in shaders-world.js.',
      validateNum: (m) => Number(m[1]) >= 3.0
    },
    {
      regex: /\bconst\s+float\s+CAM_MIN_EYE_DIST\s*=\s*EYE_MAX_RING_RADIUS\s*\+\s*([0-9.]+)/,
      msg: 'Missing CAM_MIN_EYE_DIST camera anti-clipping guard.',
      validateNum: (m) => Number(m[1]) >= 2.0
    },
    {
      regex: /float\s+repulse\s*=\s*smoothstep\(\s*EYE_CLEARANCE/,
      msg: 'Missing spherical architectural repulsion field (repulse) around blind moon.'
    },
    {
      regex: /dTemple\s*=\s*max\(\s*dTemple\s*,\s*-\(\s*distEye\s*-\s*EYE_CLEARANCE\s*\)\s*\)/,
      msg: 'Missing hard spherical clearance boolean cutout around blind moon.'
    },
    {
      regex: /float\s+stepScale\s*=\s*isRefl\s*>\s*0\.5\s*\?\s*([0-9.]+)\s*:\s*([0-9.]+)/,
      msg: 'Missing safe raymarch stepScale (< 1.0) guard.',
      validateNum: (m) => Number(m[1]) < 1.0 && Number(m[2]) < 1.0
    },
    {
      regex: /float\s+localScale\s*=\s*\(\s*sunDist\s*<\s*EYE_CLEARANCE\b[^)]*\)\s*\?\s*([0-9.]+)\s*:\s*stepScale/,
      msg: 'Missing near-eye localScale (< 0.65) raymarch safety guard.',
      validateNum: (m) => Number(m[1]) < 0.65
    }
  ];

  for (const chk of checks) {
    const m = chk.regex.exec(code);
    if (!m || (chk.validateNum && !chk.validateNum(m))) {
      addViolation(relPath, m ? lineNumberAt(code, m.index) : 1, 'SDF_GUARD', chk.msg);
    }
  }
  infoNotes.push('[INFO] Verified 3D SDF anti-clipping guards (eyeClearance, repulsion field, safe stepScale).');
}

// 8. Stage 12 Volumetric God Rays, Tank Gravity Coupling & Zero-Font Archival Plate Check
function checkStage12ArchivalAndVolumetrics() {
  const worldPath = 'src/shaders-world.js';
  const fluidPath = 'src/shaders-fluid.js';
  const archivePath = 'src/dream-archive.js';

  if (fs.existsSync(path.join(ROOT, worldPath))) {
    const wCode = readUtf8(worldPath);
    if (!/52\.9829189/.test(wCode) || !/for\s*\(\s*int\s+i\s*=\s*0\s*;\s*i\s*<\s*12\s*;/.test(wCode)) {
      addViolation(worldPath, 1, 'STAGE12_VOLUMETRIC', 'Missing 12-step IGN volumetric God Rays raymarch in shaders-world.js.');
    }
    if (!/mapArchitecture\s*\(\s*p\s*\+\s*lDir/.test(wCode)) {
      addViolation(worldPath, 1, 'STAGE12_VOLUMETRIC', 'Volumetric God Rays must query mapArchitecture colonnade occlusion.');
    }
    if (!/u_realMoonPhase/.test(wCode) || !/u_tankTilt/.test(wCode)) {
      addViolation(worldPath, 1, 'STAGE12_VOLUMETRIC', 'Missing u_realMoonPhase or u_tankTilt uniforms in shaders-world.js.');
    }
  }

  if (fs.existsSync(path.join(ROOT, fluidPath))) {
    const fCode = readUtf8(fluidPath);
    if (!/normalize\s*\(\s*vec2\s*\(\s*u_tankTilt\s*\*\s*0\.65\s*,\s*-1\.0\s*\)\s*\)/.test(fCode)) {
      addViolation(fluidPath, 1, 'STAGE12_TANK_FOG', 'Missing tilted droplet gravity vector normalize(vec2(u_tankTilt * 0.65, -1.0)) in shaders-fluid.js.');
    }
  }

  if (!fs.existsSync(path.join(ROOT, archivePath))) {
    addViolation(archivePath, 1, 'STAGE12_ARCHIVE', 'Missing src/dream-archive.js.');
  } else {
    const aCode = readUtf8(archivePath);
    if (/\bfillText\b|\bstrokeText\b|font-family|@font-face/i.test(aCode)) {
      addViolation(archivePath, 1, 'ZERO_FONT', 'Forbidden font or Canvas text API inside src/dream-archive.js.');
    }
    if (!/getGlyph\s*\(/.test(aCode) || !/executeSyncCapture/.test(aCode) || !/\.toBlob\b/.test(aCode)) {
      addViolation(archivePath, 1, 'STAGE12_ARCHIVE', 'src/dream-archive.js must implement glyphSculptor.getGlyph rubbing, executeSyncCapture, and toBlob export.');
    }
  }

  infoNotes.push('[INFO] Verified Stage 12 12-Step IGN Volumetric God Rays, tilted fog gravity, zero-permission popups, and zero-font archival plate.');
}

// 9. Stage 15 Spatial Poetics, Semantic Erosion, Palimpsest & Apnea Vacuum Silence Check
function checkStage15SpatialPoeticsAndApnea() {
  const glyphPath = 'src/glyph-sculptor.js';
  const audioPath = 'src/audio-engine.js';
  const archivePath = 'src/dream-archive.js';

  if (fs.existsSync(path.join(ROOT, glyphPath))) {
    const gCode = readUtf8(glyphPath);
    if (!/COUPLET_PAUSE_SEC\s*=\s*2\.3\b/.test(gCode) || !/BROKEN_COUPLETS\s*=\s*\[/.test(gCode)) {
      addViolation(glyphPath, 1, 'STAGE15_POETICS', 'Missing 2.3s antiphonal broken couplets scheduler in src/glyph-sculptor.js.');
    }
    if (!/POETIC_EYE_EXTRA_SEC\s*=\s*2\.4\b/.test(gCode) || !/POETIC_EYE_SOLO/.test(gCode)) {
      addViolation(glyphPath, 1, 'STAGE15_EROSION', 'Missing 2.4s poetic-eye final glyph linger or POETIC_EYE_SOLO event in src/glyph-sculptor.js.');
    }
    if (!/PALIMPSEST_DURATION\s*=\s*6\.0\b/.test(gCode) || !/PALIMPSEST_PEAK\s*=\s*0\.16\b/.test(gCode)) {
      addViolation(glyphPath, 1, 'STAGE15_PALIMPSEST', 'Missing 16% / 6.0s palimpsest ghosting engine in src/glyph-sculptor.js.');
    }
  }

  if (fs.existsSync(path.join(ROOT, audioPath))) {
    const aCode = readUtf8(audioPath);
    if (!/APNEA_VACUUM_SEC\s*=\s*2\.4\b/.test(aCode) || !/APNEA_COOLDOWN_SEC\s*=\s*28\.0\b/.test(aCode) || !/APNEA_PRESSURE_HZ\s*=\s*36\.0\b/.test(aCode)) {
      addViolation(audioPath, 1, 'STAGE15_APNEA', 'Missing 2.4s / 28s cooldown / 36Hz apnea vacuum window constants in src/audio-engine.js.');
    }
    if (!/APNEA_DUCK_GAIN\s*=\s*0\.00794\b/.test(aCode)) {
      addViolation(audioPath, 1, 'STAGE15_APNEA', 'Missing -42dB (0.00794) dry/wet ducking gain in src/audio-engine.js.');
    }
  }

  if (fs.existsSync(path.join(ROOT, archivePath))) {
    const arCode = readUtf8(archivePath);
    if (!/stampBrokenCoupletInscription/.test(arCode)) {
      addViolation(archivePath, 1, 'STAGE15_ARCHIVE', 'Missing zero-font two-line couplet rubbing support in src/dream-archive.js.');
    }
  }

  infoNotes.push('[INFO] Verified Stage 15 64-glyph poetics, 2.3s broken couplets, +2.4s poetic-eye erosion, 16%/6s palimpsest, and 2.4s/-42dB/36Hz apnea vacuum.');
}

// 10. Stage 16 Ultimate Museum Seal Technical Guards (DoF, Purkinje, Adaptive 60fps, Dual-Pass, Visual Governor, Ergonomics)
function checkStage16UltimateGuards() {
  const worldPath = 'src/shaders-world.js';
  const enginePath = 'src/webgl-engine.js';
  const corePath = 'src/dream-core.js';
  const interPath = 'src/interactions.js';
  const archivePath = 'src/dream-archive.js';
  const metaPath = 'src/meta-paranoia.js';
  const audioPath = 'src/audio-engine.js';
  const tactilePath = 'src/tactile-abyss.js';

  if (fs.existsSync(path.join(ROOT, worldPath))) {
    const wCode = readUtf8(worldPath);
    if (!/\bu_focusDepth\b/.test(wCode) || !/\bsampleGoldenPoissonBokeh\b/.test(wCode)) {
      addViolation(worldPath, 1, 'STAGE16_OPTICS', 'Missing optical DoF u_focusDepth or 9-Tap Poisson bokeh sampler in src/shaders-world.js.');
    }
    if (!/\bu_purkinjeFactor\b/.test(wCode) || !/\bC_LID_BRUISE\b/.test(wCode)) {
      addViolation(worldPath, 1, 'STAGE16_PURKINJE', 'Missing Purkinje cold-shift u_purkinjeFactor or C_LID_BRUISE in src/shaders-world.js.');
    }
    if (!/\bu_volumetricSteps\b/.test(wCode) || !/\bu_visualWeights\b/.test(wCode)) {
      addViolation(worldPath, 1, 'STAGE16_GOVERNOR', 'Missing u_volumetricSteps or u_visualWeights uniforms in src/shaders-world.js.');
    }
  }

  if (fs.existsSync(path.join(ROOT, enginePath))) {
    const eCode = readUtf8(enginePath);
    if (!/\bAdaptiveQualityGovernor\b/.test(eCode) || !/\bavgFrameMs\b/.test(eCode) || !/0\.82/.test(eCode) || !/0\.68/.test(eCode)) {
      addViolation(enginePath, 1, 'STAGE16_ADAPTIVE_FPS', 'Missing AdaptiveQualityGovernor (EMA avgFrameMs, 0.82x/0.68x scaling) in src/webgl-engine.js.');
    }
    if (!/\bworldProgram\b/.test(eCode) || !/\bdarkroomProgram\b/.test(eCode)) {
      addViolation(enginePath, 1, 'STAGE16_DUAL_PASS', 'Missing dual-pass HDR worldProgram + darkroomProgram pipeline in src/webgl-engine.js.');
    }
    if (/\bpostProgram\b/.test(eCode)) {
      addViolation(enginePath, 1, 'STAGE16_DUAL_PASS', 'Residual undefined postProgram reference found in src/webgl-engine.js.');
    }
    if (!/\bexecuteSyncCapture\b/.test(eCode) || !/\bu_volumetricSteps\b/.test(eCode)) {
      addViolation(enginePath, 1, 'STAGE16_ENGINE', 'Missing executeSyncCapture or u_volumetricSteps sync in src/webgl-engine.js.');
    }
  }

  if (fs.existsSync(path.join(ROOT, corePath))) {
    const cCode = readUtf8(corePath);
    if (!/\bvisualWeights\b/.test(cCode) || !/\bupdateVisualPriorityGovernor\b/.test(cCode) || !/\bESCAPE_SIGH\b/.test(cCode)) {
      addViolation(corePath, 1, 'STAGE16_CORE', 'Missing visualWeights priority governor or ESCAPE_SIGH event in src/dream-core.js.');
    }
    const mathBlockMatch = /var\s+MATH\s*=\s*\{([\s\S]*?)\};/.exec(cCode);
    if (mathBlockMatch && /\b(?:spring|bounce|elastic)\b/i.test(mathBlockMatch[1])) {
      addViolation(corePath, lineNumberAt(cCode, mathBlockMatch.index), 'ANTI_SPRING', 'Forbidden Spring/Bounce/Elastic easing inside SOMNUS.MATH.');
    }
  }

  if (fs.existsSync(path.join(ROOT, interPath))) {
    const iCode = readUtf8(interPath);
    if (!/\bdeltaMode\b/.test(iCode) || !/\btouchBreathActive\b/.test(iCode) || !/\bESCAPE_WHISPERS\b/.test(iCode)) {
      addViolation(interPath, 1, 'STAGE16_ERGONOMICS', 'Missing deltaMode wheel normalization, two-finger touchBreathActive, or ESCAPE_WHISPERS in src/interactions.js.');
    }
  }

  if (fs.existsSync(path.join(ROOT, archivePath))) {
    const arCode = readUtf8(archivePath);
    if (!/\bdrawHypothermiaCurve\b/.test(arCode) || !/\bdrawArchivalMatTexture\b/.test(arCode)) {
      addViolation(archivePath, 1, 'STAGE16_ARCHIVE', 'Missing drawHypothermiaCurve or drawArchivalMatTexture in src/dream-archive.js.');
    }
  }

  if (fs.existsSync(path.join(ROOT, metaPath))) {
    const mCode = readUtf8(metaPath);
    if (!/\bpurkinjeFactor\b/.test(mCode) || !/\bLID_BRUISE_RGB\b/.test(mCode)) {
      addViolation(metaPath, 1, 'STAGE16_FAVICON', 'Missing Purkinje cold-shift Favicon alignment in src/meta-paranoia.js.');
    }
  }

  if (fs.existsSync(path.join(ROOT, audioPath))) {
    const auCode = readUtf8(audioPath);
    if (!/\btriggerEscapeDeepSigh\b/.test(auCode) || !/\bESCAPE_SIGH\b/.test(auCode)) {
      addViolation(audioPath, 1, 'STAGE16_AUDIO', 'Missing triggerEscapeDeepSigh or ESCAPE_SIGH binding in src/audio-engine.js.');
    }
  }

  if (fs.existsSync(path.join(ROOT, tactilePath))) {
    const tCode = readUtf8(tactilePath);
    const shredRenderLoops = (tCode.match(/if\s*\(\s*pShredLife\[/g) || []).length;
    if (shredRenderLoops > 2) {
      addViolation(tactilePath, 1, 'STAGE16_INTEGRITY', `Detected ${shredRenderLoops} pShredLife loops in src/tactile-abyss.js (expected <= 2: update + single render).`);
    }
  }

  infoNotes.push('[INFO] Verified Stage 16 Ultimate Museum Seal guards (optical DoF, Purkinje, Adaptive 60fps, dual-pass darkroom, visual governor, cross-device ergonomics, Escape sigh, archival plate).');
}

function main() {
  const runtimeFiles = listRuntimeFiles();

  checkConstitutionAndStructure();
  checkLineRedlines(runtimeFiles);
  checkZeroBodyText();
  checkJsSyntax(runtimeFiles);
  checkGlyphSculptorMatrix();
  checkZeroAudioCorsTraps();
  checkSdfAntiClippingGuards();
  checkStage12ArchivalAndVolumetrics();
  checkStage15SpatialPoeticsAndApnea();
  checkStage16UltimateGuards();

  console.log('=== SOMNUS REDLINE AUDIT SENTINEL ===');
  const modeLabel = IS_ULTIMATE
    ? 'ULTIMATE (Museum Seal — 0 stubs + Stage 16 full constitutional guards)'
    : (IS_FINAL ? 'FINAL (0 stubs allowed)' : 'STAGE (stubs permitted)');
  console.log(`Mode: ${modeLabel}`);
  console.log(`Scanned: ${runtimeFiles.length} runtime files`);

  for (const note of infoNotes) {
    console.log(note);
  }

  if (violations.length === 0) {
    console.log('Result: 100% PASS (0 violations)');
    process.exit(0);
  }

  console.error(`Result: FAIL (${violations.length} violation${violations.length > 1 ? 's' : ''})`);
  for (const v of violations) {
    console.error(`  [FAIL] ${v.file}:${v.line} [${v.rule}] ${v.message}`);
  }
  process.exit(1);
}

main();
