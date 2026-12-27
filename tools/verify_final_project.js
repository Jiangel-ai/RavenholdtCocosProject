/** Final project structural gate. Run with: npm run verify:final */
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
// Strict default unchanged; --root audits an explicitly prepared source-only staging tree.
const args = process.argv.slice(2);
const rootIndex = args.indexOf('--root');
if (rootIndex >= 0 && (!args[rootIndex + 1] || args[rootIndex + 1].startsWith('--'))) throw Error('--root requires a directory');
const root = rootIndex < 0 ? path.resolve(__dirname, '..') : path.resolve(args[rootIndex + 1]);
const assets = path.join(root, 'assets');
const expected = ['Battle.scene', 'BattlePreparation.scene', 'Fortress.scene', 'StoryDialogue.scene', 'StorySelect.scene'];
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
  const full = path.join(dir, e.name);
  return e.isDirectory() ? walk(full) : [full];
});
const all = walk(assets);
const rel = f => path.relative(root, f).replace(/\\/g, '/');
const scenes = all.filter(f => f.endsWith('.scene'));
// Official scenes must exist exactly as before; the only extra scenes allowed are the explicit
// developmentOnly allowlist in tools/engineering/release-scenes.json (e.g. Boot.scene preview harness).
const scenePolicy = JSON.parse(fs.readFileSync(path.join(__dirname, 'engineering/release-scenes.json'), 'utf8'));
const officialScenes = Object.keys(scenePolicy.official);
const developmentOnlyScenes = Object.keys(scenePolicy.developmentOnly);
assert.deepStrictEqual(officialScenes.map(f => path.posix.basename(f)).sort(), expected, 'scene policy official list matches the five runtime scenes');
const scenePaths = scenes.map(rel);
assert.deepStrictEqual(scenePaths.filter(f => !officialScenes.includes(f) && !developmentOnlyScenes.includes(f)), [], 'unknown scene outside release-scenes policy');
assert.deepStrictEqual(officialScenes.filter(f => !scenePaths.includes(f)), [], 'missing official runtime scene');
for (const f of developmentOnlyScenes.filter(f => scenePaths.includes(f))) {
  const scene = JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
  const meta = JSON.parse(fs.readFileSync(path.join(root, f + '.meta'), 'utf8'));
  assert.strictEqual(meta.uuid, scenePolicy.developmentOnly[f], 'developmentOnly scene uuid: ' + f);
  assert.strictEqual(scene[1]._id, meta.uuid, 'developmentOnly scene identity: ' + f);
  assert.strictEqual(scene[0]._name, path.posix.basename(f, '.scene'), 'developmentOnly scene name: ' + f);
  assert.strictEqual(scene[1]._name, path.posix.basename(f, '.scene'), 'developmentOnly scene name: ' + f);
}
const launcher = JSON.parse(fs.readFileSync(path.join(assets, 'scripts/Entry/GameLauncher.ts.meta'), 'utf8'));
const scriptType = 'eeb56PDAxhN1oIKbGPhSaWL';
assert.strictEqual(launcher.uuid, 'eeb563c3-0318-4dd6-820a-6c63e149a58b');
const ids = new Set();
for (const [name, role] of [['Fortress', 'fortress'], ['BattlePreparation', 'preparation'], ['Battle', 'battle'],
                           ['StorySelect','story-select'],['StoryDialogue','story-dialogue']]) {
  const filename = path.join(assets, 'scenes', `${name}.scene`);
  const scene = JSON.parse(fs.readFileSync(filename, 'utf8'));
  const meta = JSON.parse(fs.readFileSync(filename + '.meta', 'utf8'));
  assert.strictEqual(scene[0]._name, name);
  assert.strictEqual(scene[1]._name, name);
  assert.strictEqual(scene[1]._id, meta.uuid);
  assert(!ids.has(meta.uuid), 'unique scene UUID'); ids.add(meta.uuid);
  const components = scene.filter(x => x.__type__ === scriptType);
  assert.strictEqual(components.length, 1, 'exactly one GameLauncher per scene');
  assert.strictEqual(components[0].sceneRole, role);
  assert.strictEqual(components[0].entryRoute, ['fortress','story-select','story-dialogue'].includes(role) ? 'fortress' : 'battle');
}
const metaByUuid = new Map();
for (const file of all.filter(f => f.endsWith('.meta'))) {
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (data.uuid) {
    assert(!metaByUuid.has(data.uuid), 'duplicate UUID: ' + data.uuid);
    metaByUuid.set(data.uuid, file);
  }
  for (const child of Object.values(data.subMetas || {})) {
    if (child.uuid) metaByUuid.set(child.uuid, file);
  }
}
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const compressUuid = uuid => {
  const hex = uuid.replace(/-/g, '');
  let out = hex.slice(0, 5);
  for (let i = 5; i < 32; i += 3) {
    const n = parseInt(hex.slice(i, i + 3), 16);
    out += alphabet[n >> 6] + alphabet[n & 63];
  }
  return out;
};
const scriptTypes = new Set(all.filter(f => f.endsWith('.ts.meta')).map(f =>
  compressUuid(JSON.parse(fs.readFileSync(f, 'utf8')).uuid)));
// Explicit source-only audit; strict default remains the release gate.
const allowPending = process.argv.includes('--allow-pending-spine');
const pendingAllowed = new Set(['lorn','elia','kai','veil'].flatMap(h =>
  ['json','atlas','png'].map(ext => `assets/resources/ravenholdt/battle-spine-${h === 'lorn' ? 'dev1163' : 'dev1164'}/${h}/${h}.${ext}`)));
const pending = [];
let imports = 0, referenced = 0, components = 0;
for (const file of all) {
  if (file.endsWith('.meta')) continue;
  if (!fs.existsSync(file + '.meta')) {
    assert(allowPending && pendingAllowed.has(rel(file)), 'missing Cocos .meta: ' + rel(file));
    pending.push(rel(file));
  }
  if (file.endsWith('.ts')) {
    const source = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    for (const match of source.matchAll(/(?:\bfrom\s*|\bimport\s*)['"](\.[^'"]+)['"]/g)) {
      const base = path.resolve(path.dirname(file), match[1]);
      assert([base + '.ts', base + '.tsx', path.join(base, 'index.ts')].some(f => fs.existsSync(f)),
        `unresolved TypeScript import: ${rel(file)} -> ${match[1]}`);
      imports++;
    }
  }
  if (file.endsWith('.scene') || file.endsWith('.prefab')) {
    const serialized = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const item of serialized) {
      if (item && typeof item.__type__ === 'string' && !item.__type__.startsWith('cc.')) {
        assert(scriptTypes.has(item.__type__), `missing script for component ${item.__type__} in ${rel(file)}`);
        components++;
      }
    }
    const scan = v => {
      if (!v || typeof v !== 'object') return;
      if (typeof v.__uuid__ === 'string') {
        // @b47c0 denotes a built-in Cocos engine material; engine assets
        // intentionally have no project-local .meta file.
        if (!v.__uuid__.endsWith('@b47c0')) {
          assert(metaByUuid.has(v.__uuid__), `unresolved asset UUID in ${rel(file)}: ${v.__uuid__}`);
        }
        referenced++;
      }
      for (const child of Object.values(v)) scan(child);
    };
    scan(serialized);
  }
}
const requireResource = (name, ext) => {
  const f = path.join(assets, 'resources', name + ext);
  assert(fs.existsSync(f), 'missing dynamic runtime resource: ' + name + ext);
};
for (const name of ['fortress/fortress_content', 'fortress/hotspots', 'fortress/fortress_art_layout',
                    'v11packs/playtest-tactical']) requireResource(name, '.json');
for (const name of ['FortressHomeStageB', 'FortressHUD', 'FortressLeftRail', 'FortressDock',
                    'FortressToast', 'FortressRegionList', 'FortressRegionRow', 'FortressBuildingDetail',
                    'FortressTechWorkspace', 'FortressTechGroupCard', 'FortressTechDetail',
                    'FortressTechResearchSlot']) requireResource('fortress/prefabs/' + name, '.prefab');
requireResource('battle-maps/v11-lab/v11-lab', '.tmx');
const art = JSON.parse(fs.readFileSync(path.join(assets, 'resources/fortress/fortress_art_layout.json'), 'utf8'));
for (const layer of art.layers) {
  requireResource('fortress/art/' + layer.path, '.png');
  if (layer.lockedPath) requireResource('fortress/art/' + layer.lockedPath, '.png');
}
for (const effect of art.effects) {
  for (let i = 1; i <= effect.frameCount; i++)
    requireResource('fortress/art/' + effect.framePrefix + String(i).padStart(2, '0'), '.png');
}
for (const f of all.filter(f => f.endsWith('.tmx') || f.endsWith('.tsx'))) {
  const xml = fs.readFileSync(f, 'utf8');
  for (const m of xml.matchAll(/\bsource="([^"]+)"/g)) {
    assert(fs.existsSync(path.resolve(path.dirname(f), m[1])), `TMX/TSX dependency missing: ${rel(f)} -> ${m[1]}`);
  }
}
const forbidden = ['assets/TileMapPreview.scene', 'assets/fortress-visual'];
for (const f of forbidden) assert(!fs.existsSync(path.join(root, f)), 'legacy artifact remains: ' + f);
if (pending.length) console.log('SOURCE_STRUCTURE_ONLY: native import pending (' + pending.length + ')\n' + pending.join('\n'));
console.log(`${pending.length ? 'SOURCE_STRUCTURE_OK' : 'FINAL_PROJECT_OK'} scenes=${scenes.length} imports=${imports} prefab_asset_refs=${referenced} script_components=${components} files=${all.length}`);
