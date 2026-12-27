/* Migration checks that run without the Cocos Editor. Compile tests/tsconfig.unified-ui.json first. */
const assert = require('node:assert/strict');
const Module = require('node:module');

class UITransform {
  constructor() { this.anchorX = 0.5; this.anchorY = 0.5; }
}
class Node {
  constructor(name) {
    this.name = name; this.layer = 0; this.isValid = true;
    this.children = []; this._parent = null; this.components = [];
    this.position = { x: 0, y: 0 }; this.scale = { x: 1, y: 1 };
  }
  set parent(p) {
    if (this._parent) this._parent.children = this._parent.children.filter(c => c !== this);
    this._parent = p;
    if (p) p.children.push(this);
  }
  get parent() { return this._parent; }
  addComponent(Type) { const component = new Type(); component.node = this; this.components.push(component); return component; }
  setPosition(x, y) { this.position = { x, y }; }
  setScale(x, y) { this.scale = { x, y }; }
  setSiblingIndex(index) {
    const p = this.parent;
    if (!p) return;
    p.children = p.children.filter(c => c !== this);
    p.children.splice(index, 0, this);
  }
  destroy() {
    this.isValid = false;
    for (const c of [...this.children]) c.destroy();
    this.parent = null;
  }
}
class TiledMapAsset {}
class TiledMap {
  getMapSize() { return { width: this.tmxAsset.width, height: this.tmxAsset.height }; }
  getTileSize() { return { width: 32, height: 32 }; }
}
const requests = [];
const cc = {
  Layers: { Enum: { UI_2D: 1 } }, Node, UITransform, TiledMapAsset, TiledMap,
  resources: { load: (path, Type, cb) => requests.push({ path, Type, cb }) },
};
const originalLoad = Module._load;
Module._load = function(name, ...args) {
  return name === 'cc' ? cc : originalLoad.call(this, name, ...args);
};
const { TacticalTileMapBackdrop, placementForTacticalTmx } = require('./.build-ui/assets/scripts/BattleView/map/TacticalTileMapBackdrop.js');
const { tacticalGridCenter } = require('./.build-ui/assets/scripts/BattleView/map/TacticalMapProjection.js');
const projection = { cx: 150, cy: -42, cell: 80, width: 6, height: 4 };
const root = new Node('V11TacticalMap');
let changes = 0;
const backdrop = new TacticalTileMapBackdrop(root, () => changes++);
backdrop.setProjection(projection);
backdrop.ensureScenario('scenario.v11-lab', 6, 4);
assert.equal(requests.length, 1, 'load map once per scenario');
assert.equal(requests[0].path, 'battle-maps/v11-lab/v11-lab');
backdrop.ensureScenario('scenario.v11-lab', 6, 4);
assert.equal(requests.length, 1, 'no repeat load during battle redraw');
assert.equal(backdrop.ready, false, 'legacy grid used until map is ready');
requests.shift().cb(null, Object.assign(new TiledMapAsset(), { width: 6, height: 4 }));
assert.equal(backdrop.ready, true);
assert.equal(changes, 1, 'switch from fallback to TMX signals redraw once');
assert.deepEqual(backdrop.node.position, { x: 150, y: -42 });
assert.deepEqual(backdrop.node.scale, { x: 2.5, y: 2.5 });
assert.equal(backdrop.node.components.find(x => x instanceof TiledMap).enableCulling, false);
assert.equal(backdrop.node.components.find(x => x instanceof UITransform).anchorX, 0.5);
const tile = tacticalGridCenter({ x: 4, y: 1 }, projection);
const artOrigin = placementForTacticalTmx(projection, 32, 32);
assert.equal(tile.x, artOrigin.x + (4 - 2.5) * 32 * artOrigin.scaleX);
assert.equal(tile.y, artOrigin.y + (1.5 - 1) * 32 * artOrigin.scaleY);
const firstNode = backdrop.node;
backdrop.setPan(25, -17);
assert.deepEqual(firstNode.position, { x: 175, y: -59 }, 'TMX pans with overlays');
const zoomed = { ...projection, cell: 48 };
backdrop.setProjection(zoomed);
assert.deepEqual(firstNode.scale, { x: 1.5, y: 1.5 }, 'TMX scales with interaction tiles');
const background = new Node('battle-backdrop'); background.parent = root;
backdrop.placeAboveBackdrop();
assert.deepEqual(root.children.map(c => c.name), ['battle-backdrop', 'V11TiledMapBackdrop']);
backdrop.ensureScenario('scenario.future-no-map', 6, 4);
assert.equal(backdrop.ready, false, 'missing TMX mapping reverts to JSON grid');
assert.equal(firstNode.isValid, false, 'old TMX destroyed on scenario switch');
backdrop.ensureScenario('scenario.v11-lab', 7, 4);
assert.equal(requests.length, 1);
requests.shift().cb(null, Object.assign(new TiledMapAsset(), { width: 6, height: 4 }));
assert.equal(backdrop.ready, false, 'TMX/JSON dimension mismatch must fall back');
backdrop.ensureScenario('scenario.v11-lab', 6, 4);
const late = requests.shift();
backdrop.dispose();
late.cb(null, Object.assign(new TiledMapAsset(), { width: 6, height: 4 }));
assert.equal(backdrop.ready, false, 'late async completion cannot resurrect destroyed scene');
assert.equal(changes, 1, 'no redraw after dispose');
console.log('TACTICAL_TILEMAP_MIGRATION_MOCK_OK');
