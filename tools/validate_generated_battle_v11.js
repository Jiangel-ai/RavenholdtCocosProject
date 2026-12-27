#!/usr/bin/env node
/** Validate a generated content pack with the game's actual V11 TypeScript parser.
 * Use the project-local compiler through Node, so Windows does not require tsc on PATH.
 * No emitted JavaScript is written into Cocos assets.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const cp = require('node:child_process');

const root = path.resolve(__dirname, '..');
const input = process.argv[2];
const entry = path.join(root, 'assets', 'scripts', 'Battle', 'Engine', 'V11', 'ContentValidator.ts');
if (!input || !fs.existsSync(entry)) {
  console.error('Usage: node tools/validate_generated_battle_v11.js <generated-pack.json>');
  console.error('Run from a Ravenholdt project containing ContentValidator.ts.');
  process.exit(2);
}
let compiler;
try {
  compiler = require.resolve('typescript/bin/tsc', { paths: [root] });
} catch (_) {
  console.error('[V11 ContentValidator] Cannot find project-local TypeScript.');
  console.error('From the project root run `npm ci` (or `npm install` without a valid lockfile).');
  process.exit(2);
}
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'ravenholdt-v11-validate-'));
try {
  cp.execFileSync(process.execPath, [compiler, entry, '--outDir', temp,
    '--target', 'ES2020', '--module', 'commonjs', '--moduleResolution', 'node',
    '--skipLibCheck', '--strict', '--pretty', 'false'], {
    cwd: root, encoding: 'utf8', stdio: 'pipe', maxBuffer: 16 * 1024 * 1024,
  });
  const compiled = path.join(temp, 'ContentValidator.js');
  if (!fs.existsSync(compiled)) throw new Error('Compiled ContentValidator.js was not emitted');
  const { parseBattleContentPackV11 } = require(compiled);
  if (typeof parseBattleContentPackV11 !== 'function') {
    throw new Error('Compiled V11 ContentValidator does not export parseBattleContentPackV11');
  }
  const pack = JSON.parse(fs.readFileSync(path.resolve(input), 'utf8'));
  parseBattleContentPackV11(pack);
  console.log('[V11 ContentValidator] PASS ' + path.resolve(input));
} catch (err) {
  console.error('[V11 ContentValidator] FAIL');
  if (err.stdout) console.error(String(err.stdout).trim());
  if (err.stderr) console.error(String(err.stderr).trim());
  console.error(err.message);
  process.exitCode = 1;
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
