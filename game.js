/* When the Mountain Calls — an original ASCII roguelike.
 *
 * One adventurer (@) crosses a seeded mountain pass of nine connected
 * regions, one keyboard turn at a time. Each seed sets a single quest:
 * recover the Sun Relic, break the Frost Curse, or drive out the Grey
 * Beast. A true clue (the Shrine Keeper) points the way; the gear you
 * carry gets you past the danger; the pass changes when you turn back
 * through it (rockfall). Death ends the run.
 *
 * No dependencies. Pure logic lives in the Game class (no DOM access),
 * so it can be driven headlessly; the browser driver at the bottom only
 * renders state and forwards keys.
 */
'use strict';

const W = 46, H = 20;

function hashSeed(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const REGIONS = [
  // row 0 (high, near the summit)
  { name: 'Old Mine',        terrain: 'mine',   row: 0, col: 0 },
  { name: 'Windy Col',       terrain: 'col',    row: 0, col: 1 },
  { name: 'The Summit',      terrain: 'summit', row: 0, col: 2 },
  // row 1 (mid)
  { name: 'Frozen Tarn',     terrain: 'tarn',   row: 1, col: 0 },
  { name: 'Shrine of the Cairn', terrain: 'shrine', row: 1, col: 1 },
  { name: 'Wolf Den',        terrain: 'den',    row: 1, col: 2 },
  // row 2 (low, the foot of the pass)
  { name: 'Base Camp',       terrain: 'camp',   row: 2, col: 0 },
  { name: 'Pinewood Trail',  terrain: 'pine',   row: 2, col: 1 },
  { name: 'Scree Slope',     terrain: 'scree',  row: 2, col: 2 },
];

const QUESTS = [
  { id: 'relic',
    title: 'Recover the Sun Relic',
    targetRegion: 'Old Mine',
    needGear: 'Storm Lantern',
    brief: 'The Sun Relic sleeps in the Old Mine, past the dark tunnel. Bring it back to Base Camp.' },
  { id: 'curse',
    title: 'Break the Frost Curse',
    targetRegion: 'The Summit',
    needGear: 'Ward Charm',
    brief: 'The Frost Curse holds the Summit altar. Carry the Ward Charm there and break it.' },
  { id: 'beast',
    title: 'Drive Out the Grey Beast',
    targetRegion: 'Wolf Den',
    needGear: 'Hunting Horn',
    brief: 'The Grey Beast dens in Wolf Den. Wound it hard, or sound the Hunting Horn, and drive it out.' },
];

const GEAR = {
  'Storm Lantern': { desc: 'Light for the dark tunnel of the Old Mine.' },
  'Climbing Rope': { desc: 'Cross the crevasse at the Frozen Tarn.' },
  'Crampons':      { desc: 'Grip the ice slope of the Windy Col.' },
  'Ward Charm':    { desc: 'Breaks the Frost Curse at the Summit altar.' },
  'Hunting Horn':  { desc: 'The Grey Beast and the wolves flee its sound.' },
  'Bandage':       { desc: 'Press 1: mend 6 HP.', use: 'bandage' },
  'Ration':        { desc: 'Press 2: restore 4 stamina.', use: 'ration' },
  'Flare':         { desc: 'Press 3: wolves and bats flee for 2 turns.', use: 'flare' },
};

const ENEMIES = {
  wolf:   { glyph: 'w', name: 'mountain wolf', hp: 6, atk: 2, range: 6 },
  wraith: { glyph: 'W', name: 'rock wraith',   hp: 9, atk: 3, range: 5 },
  bat:    { glyph: 'b', name: 'cave bat',      hp: 3, atk: 1, range: 7 },
  beast:  { glyph: 'B', name: 'the Grey Beast', hp: 14, atk: 4, range: 7 },
  // The spitter is the one ranged foe: it shoots in a straight line at
  // distance 2 (clear row/column only), so standing two tiles off in the
  // open is unsafe — close in, break line of sight, or guard.
  spitter: { glyph: 's', name: 'stone spitter', hp: 4, atk: 2, range: 5 },
};

function regionAt(row, col) {
  return REGIONS.find((r) => r.row === row && r.col === col) || null;
}

class Game {
  constructor(seed, opts) {
    this.seed = String(seed || 'mountain');
    this.rng = mulberry32(hashSeed(this.seed));
    this.turns = 0;
    this.kills = 0;
    this.visited = new Set();
    this.over = false;
    this.won = false;
    this.endText = '';
    this.log = [];
    this.quest = QUESTS[(opts && opts.questIndex != null)
      ? opts.questIndex
      : hashSeed(this.seed) % QUESTS.length];
    this.player = {
      x: 0, y: 0, hp: 20, maxHp: 20, stamina: 10, maxStamina: 10,
      gear: [], defending: false,
    };
    this.relicCarried = false;
    this.curseBroken = false;
    this.beastDriven = false;
    this.clueTrue = null;
    this.clueFalse = null;
    this.regions = REGIONS.map((def) => this._genRegion(def));
    this.current = this._regionByName('Base Camp');
    this._placePlayerAtGate(this.current, null);
    this.visited.add(this.current.name);
    this._say('You stand at Base Camp. The mountain calls. Find the Shrine Keeper in the Shrine of the Cairn — they know the true way.');
    this._say('Quest: ' + this.quest.title + '. ' + this.quest.brief);
  }

  // ---------- generation ----------
  _genRegion(def) {
    const rng = this.rng;
    const tiles = [];
    for (let y = 0; y < H; y++) {
      tiles.push(new Array(W).fill('#'));
    }
    // 3 rooms + L corridors between room centres. Rooms never overlap
    // (with a 1-tile margin), so no later dressing can seal a room shut.
    const rooms = [];
    for (let i = 0; i < 3; i++) {
      let placed = null;
      for (let tries = 0; tries < 80 && !placed; tries++) {
        const rw = 7 + Math.floor(rng() * 7);
        const rh = 4 + Math.floor(rng() * 3);
        const rx = 2 + Math.floor(rng() * (W - rw - 4));
        const ry = 2 + Math.floor(rng() * (H - rh - 4));
        const clash = rooms.some((o) =>
          rx < o.x + o.w + 1 && rx + rw + 1 > o.x &&
          ry < o.y + o.h + 1 && ry + rh + 1 > o.y);
        if (!clash) placed = { x: rx, y: ry, w: rw, h: rh };
      }
      if (!placed) placed = { x: 2 + i * 14, y: 2 + (i % 2) * 8, w: 8, h: 5 };
      rooms.push(placed);
      for (let y = placed.y; y < placed.y + placed.h; y++)
        for (let x = placed.x; x < placed.x + placed.w; x++) tiles[y][x] = '.';
    }
    const centre = (r) => ({ x: r.x + (r.w >> 1), y: r.y + (r.h >> 1) });
    for (let i = 0; i < rooms.length - 1; i++) {
      let a = centre(rooms[i]), b = centre(rooms[i + 1]);
      let x = a.x, y = a.y;
      while (x !== b.x) { tiles[y][x] = '.'; x += Math.sign(b.x - x); }
      while (y !== b.y) { tiles[y][x] = '.'; y += Math.sign(b.y - y); }
      tiles[b.y][b.x] = '.';
    }
    const region = {
      def, tiles, rooms, visits: 0,
      items: [], enemies: [], keeper: null, questTile: null, altar: null,
      gates: {},
    };
    // Gates on the borders where a neighbour region exists.
    const midX = W >> 1, midY = H >> 1;
    const gateSpots = {
      N: { x: midX, y: 0 }, S: { x: midX, y: H - 1 },
      W: { x: 0, y: midY }, E: { x: W - 1, y: midY },
    };
    const dirs = { N: [-1, 0], S: [1, 0], W: [0, -1], E: [0, 1] };
    for (const [d, spot] of Object.entries(gateSpots)) {
      const [dr, dc] = dirs[d];
      const nb = regionAt(def.row + dr, def.col + dc);
      if (!nb) continue;
      // Carve the gate tile and the tile just inside it.
      tiles[spot.y][spot.x] = '+';
      const ix = spot.x === 0 ? 1 : spot.x === W - 1 ? W - 2 : spot.x;
      const iy = spot.y === 0 ? 1 : spot.y === H - 1 ? H - 2 : spot.y;
      tiles[iy][ix] = '.';
      region.gates[d] = { x: spot.x, y: spot.y, to: nb.name, inside: { x: ix, y: iy } };
    }
    // Terrain dressing.
    const openFloor = () => {
      for (let tries = 0; tries < 200; tries++) {
        const x = 2 + Math.floor(rng() * (W - 4));
        const y = 2 + Math.floor(rng() * (H - 4));
        if (tiles[y][x] === '.') return { x, y };
      }
      return centre(rooms[0]);
    };
    if (def.terrain === 'scree') {
      for (let i = 0; i < 26; i++) { const p = openFloor(); tiles[p.y][p.x] = ','; }
    }
    if (def.terrain === 'tarn') {
      // A crevasse band across the middle room: crossable only with rope.
      const cy = centre(rooms[1]).y;
      for (let x = 3; x < W - 3; x++) if (tiles[cy][x] === '.') tiles[cy][x] = '~';
      tiles[cy][2] = '.'; tiles[cy][W - 3] = '.'; // narrow safe edges
    }
    if (def.terrain === 'summit') {
      const p = centre(rooms[2]);
      tiles[p.y][p.x] = '&';
      region.altar = p;
    }
    if (def.terrain === 'col' || def.terrain === 'summit') {
      for (let i = 0; i < 14; i++) {
        const p = openFloor();
        // Never ice over the altar's approach: the curse must be breakable.
        if (region.altar && Math.abs(p.x - region.altar.x) <= 1 && Math.abs(p.y - region.altar.y) <= 1) continue;
        tiles[p.y][p.x] = '=';
      }
    }
    if (def.terrain === 'mine') {
      // Dark tunnel: a pocket inset inside the far room, entered through
      // one mouth tile. The room's outer ring stays open floor, so the
      // region never seals shut for a traveller without a lantern.
      const r = rooms[2];
      const px = r.x + 1, py = r.y + 1, pw = r.w - 2, ph = r.h - 2;
      for (let y = py; y < py + ph; y++)
        for (let x = px; x < px + pw; x++) tiles[y][x] = 'D';
      tiles[py + (ph >> 1)][px - 1] = 'D'; // mouth of the tunnel
    }
    // High ground: a few ^ tiles for tactical attacks.
    for (let i = 0; i < 6; i++) { const p = openFloor(); tiles[p.y][p.x] = '^'; }
    // Items and gear, seeded by terrain.
    const putItem = (name, at) => {
      const p = at || openFloor();
      region.items.push({ name, x: p.x, y: p.y });
    };
    if (def.terrain === 'tarn') putItem('Climbing Rope');
    if (def.terrain === 'pine') { putItem('Hunting Horn'); putItem('Ration'); }
    if (def.terrain === 'scree') putItem('Crampons');
    if (def.terrain === 'camp') { putItem('Bandage'); putItem('Flare'); putItem('Bandage'); }
    if (def.terrain === 'tarn') putItem('Storm Lantern');
    if (def.terrain === 'mine') {
      // Ward Charm deep in the dark tunnel; Sun Relic at its far end.
      const r = rooms[2];
      const charm = { x: r.x + 2, y: r.y + 2 };
      const relic = { x: r.x + r.w - 3, y: r.y + r.h - 3 };
      region.items.push({ name: 'Ward Charm', x: charm.x, y: charm.y });
      region.questTile = relic;
    }
    if (def.terrain === 'den') putItem('Ration');
    if (def.terrain === 'col') putItem('Bandage');
    // The wind-torn note (false clue) hides in one random non-shrine region.
    if (def.terrain === 'pine') putItem('Wind-Torn Note');
    // Enemies (none in camp or shrine).
    if (def.terrain !== 'camp' && def.terrain !== 'shrine') {
      const count = 2 + Math.floor(rng() * 2);
      const kinds = def.terrain === 'den' ? ['wolf', 'wolf', 'bat']
        : def.terrain === 'mine' ? ['bat', 'wraith', 'bat', 'spitter']
        : def.terrain === 'summit' ? ['wraith', 'bat', 'spitter']
        : ['wolf', 'bat', 'wraith', 'spitter'];
      for (let i = 0; i < count; i++) {
        const p = openFloor();
        const kind = kinds[Math.floor(rng() * kinds.length)];
        region.enemies.push(this._makeEnemy(kind, p.x, p.y));
      }
    }
    if (def.terrain === 'den') {
      const p = centre(rooms[1]);
      region.enemies.push(this._makeEnemy('beast', p.x, p.y));
    }
    if (def.terrain === 'shrine') {
      const p = centre(rooms[1]);
      region.keeper = p;
    }
    this._ensureConnected(region);
    return region;
  }

  // Guarantee every gate and every piece of key gear is reachable on foot
  // without any gear: random room placement can leave a gate's inside tile
  // walled off. Carves a tunnel from the reached area to anything cut off,
  // routing around the dark tunnel (D) and the altar (&), never through them.
  _ensureConnected(region) {
    const c0 = { x: region.rooms[0].x + (region.rooms[0].w >> 1),
                 y: region.rooms[0].y + (region.rooms[0].h >> 1) };
    const gearFree = (x, y) => {
      if (x < 0 || y < 0 || x >= W || y >= H) return false;
      const t = region.tiles[y][x];
      return t !== '#' && t !== '&' && t !== '~' && t !== '=' && t !== 'D';
    };
    const reached = new Set([c0.x + ',' + c0.y]);
    const q0 = [[c0.x, c0.y]];
    while (q0.length) {
      const [x, y] = q0.shift();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy, k = nx + ',' + ny;
        if (!reached.has(k) && gearFree(nx, ny)) { reached.add(k); q0.push([nx, ny]); }
      }
    }
    const targets = [];
    for (const g of Object.values(region.gates)) targets.push([g.inside.x, g.inside.y]);
    for (const it of region.items) {
      if (['Storm Lantern', 'Climbing Rope', 'Crampons', 'Hunting Horn'].includes(it.name)) {
        targets.push([it.x, it.y]);
      }
    }
    // The curse must stay breakable: keep an approach tile by the altar.
    if (region.altar) {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        targets.push([region.altar.x + dx, region.altar.y + dy]);
      }
    }
    for (const [tx, ty] of targets) {
      if (reached.has(tx + ',' + ty)) continue;
      const prev = new Map();
      const q = [];
      for (const k of reached) {
        const [x, y] = k.split(',').map(Number);
        prev.set(k, null);
        q.push([x, y]);
      }
      let found = false;
      while (q.length && !found) {
        const [x, y] = q.shift();
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const k = nx + ',' + ny;
          if (prev.has(k)) continue;
          const t = region.tiles[ny][nx];
          if (t === 'D' || t === '&') continue;
          prev.set(k, x + ',' + y);
          if (nx === tx && ny === ty) { found = true; break; }
          q.push([nx, ny]);
        }
      }
      if (!found) continue;
      let cur = tx + ',' + ty;
      while (prev.get(cur)) {
        const [x, y] = cur.split(',').map(Number);
        const t = region.tiles[y][x];
        if (t !== '+' && t !== 'D' && t !== '&') region.tiles[y][x] = '.';
        reached.add(cur);
        cur = prev.get(cur);
      }
    }
  }

  _makeEnemy(kind, x, y) {
    const base = ENEMIES[kind];
    return { kind, glyph: base.glyph, name: base.name, hp: base.hp, maxHp: base.hp,
             atk: base.atk, range: base.range, x, y, flee: 0, skip: false };
  }

  _regionByName(name) {
    return this.regions.find((r) => r.def.name === name);
  }

  // ---------- helpers ----------
  _say(msg) {
    this.log.unshift(msg);
    if (this.log.length > 6) this.log.length = 6;
  }

  _tile(x, y) {
    if (x < 0 || y < 0 || x >= W || y >= H) return '#';
    return this.current.tiles[y][x];
  }

  _enemyAt(x, y) {
    return this.current.enemies.find((e) => e.x === x && e.y === y) || null;
  }

  _hasGear(name) {
    return this.player.gear.includes(name);
  }

  _giveGear(name) {
    if (!this._hasGear(name)) this.player.gear.push(name);
  }

  _walkable(x, y, forEnemy) {
    const t = this._tile(x, y);
    if (t === '#' || t === '&') return false;
    if (t === '~' && !forEnemy && !this._hasGear('Climbing Rope')) return false;
    if (t === '=' && !forEnemy && !this._hasGear('Crampons')) return false;
    if (t === 'D' && !forEnemy && !this._hasGear('Storm Lantern')) return false;
    if (this._enemyAt(x, y)) return false;
    if (this.player.x === x && this.player.y === y) return false;
    if (this.current.keeper && this.current.keeper.x === x && this.current.keeper.y === y) return false;
    return true;
  }

  _placePlayerAtGate(region, fromDir) {
    // Arrive through the opposite gate of the direction we came from.
    const opposite = { N: 'S', S: 'N', W: 'E', E: 'W' };
    if (fromDir && region.gates[opposite[fromDir]]) {
      const g = region.gates[opposite[fromDir]];
      this.player.x = g.inside.x;
      this.player.y = g.inside.y;
    } else {
      // Fresh start: middle of the first room.
      const c = { x: region.rooms[0].x + (region.rooms[0].w >> 1),
                  y: region.rooms[0].y + (region.rooms[0].h >> 1) };
      this.player.x = c.x;
      this.player.y = c.y;
    }
  }

  _enterRegion(name, fromDir) {
    const region = this._regionByName(name);
    this.current = region;
    region.visits += 1;
    this.visited.add(name);
    if (region.visits > 1) this._rockfall(region);
    this._placePlayerAtGate(region, fromDir);
    this._say('You enter ' + name + '.');
    if (region.visits > 1) this._say('The pass has changed behind you — rockfall!');
  }

  _rockfall(region) {
    // The pass changes when you turn back through it: some floors collapse
    // into rubble and something stirs in the dark. Never block gates, the
    // quest tile, the altar, the keeper, or the player's feet — and never
    // block a tile whose loss would seal the region shut (checked by
    // re-testing gate connectivity after each tentative collapse).
    const rng = this.rng;
    let blocked = 0, tries = 0;
    const protectedTiles = new Set();
    for (const g of Object.values(region.gates)) {
      protectedTiles.add(g.x + ',' + g.y);
      protectedTiles.add(g.inside.x + ',' + g.inside.y);
    }
    if (region.questTile) protectedTiles.add(region.questTile.x + ',' + region.questTile.y);
    if (region.altar) protectedTiles.add(region.altar.x + ',' + region.altar.y);
    if (region.keeper) protectedTiles.add(region.keeper.x + ',' + region.keeper.y);
    protectedTiles.add(this.player.x + ',' + this.player.y);
    const stillConnected = () => {
      // Gear-free BFS from the first room's centre must still reach every
      // gate inside tile (and the altar's neighbours, when there is one).
      const c0 = { x: region.rooms[0].x + (region.rooms[0].w >> 1),
                   y: region.rooms[0].y + (region.rooms[0].h >> 1) };
      const seen = new Set([c0.x + ',' + c0.y]);
      const q = [[c0.x, c0.y]];
      const free = (x, y) => {
        if (x < 0 || y < 0 || x >= W || y >= H) return false;
        const t = region.tiles[y][x];
        return t !== '#' && t !== '&' && t !== '~' && t !== '=' && t !== 'D';
      };
      while (q.length) {
        const [x, y] = q.shift();
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx, ny = y + dy, k = nx + ',' + ny;
          if (!seen.has(k) && free(nx, ny)) { seen.add(k); q.push([nx, ny]); }
        }
      }
      for (const g of Object.values(region.gates)) {
        if (!seen.has(g.inside.x + ',' + g.inside.y)) return false;
      }
      if (region.altar) {
        const near = [[1, 0], [-1, 0], [0, 1], [0, -1]]
          .some(([dx, dy]) => seen.has((region.altar.x + dx) + ',' + (region.altar.y + dy)));
        if (!near) return false;
      }
      return true;
    };
    while (blocked < 8 && tries < 120) {
      tries++;
      const x = 1 + Math.floor(rng() * (W - 2));
      const y = 1 + Math.floor(rng() * (H - 2));
      const t = region.tiles[y][x];
      if ((t === '.' || t === ',' || t === '^') && !protectedTiles.has(x + ',' + y)) {
        region.tiles[y][x] = '#';
        if (!stillConnected()) { region.tiles[y][x] = t; continue; }
        blocked++;
      }
    }
    // Something stirs: one new enemy near a random open floor.
    for (let i = 0; i < 40; i++) {
      const x = 2 + Math.floor(rng() * (W - 4));
      const y = 2 + Math.floor(rng() * (H - 4));
      if (region.tiles[y][x] === '.' && !this._enemyAt(x, y) &&
          Math.abs(x - this.player.x) + Math.abs(y - this.player.y) > 5) {
        const kind = region.def.terrain === 'mine' ? 'bat' : region.def.terrain === 'summit' ? 'wraith' : 'wolf';
        region.enemies.push(this._makeEnemy(kind, x, y));
        break;
      }
    }
  }

  // ---------- player actions ----------
  move(dx, dy) {
    if (this.over) return;
    const nx = this.player.x + dx, ny = this.player.y + dy;
    const t = this._tile(nx, ny);
    // Gate: cross into the neighbouring region.
    if (t === '+') {
      for (const [d, g] of Object.entries(this.current.gates)) {
        if (g.x === nx && g.y === ny) {
          this.turns++;
          this._enterRegion(g.to, d);
          this._enemyTurn();
          this._checkWin();
          return;
        }
      }
    }
    // Keeper: talking gives the true clue.
    if (this.current.keeper && this.current.keeper.x === nx && this.current.keeper.y === ny) {
      this._talkToKeeper();
      this.turns++;
      this._enemyTurn();
      return;
    }
    // Bump attack.
    const foe = this._enemyAt(nx, ny);
    if (foe) {
      this._attack(foe);
      this.turns++;
      this._enemyTurn();
      this._checkWin();
      return;
    }
    // Hazard messages for blocked tiles.
    if (t === '~' && !this._hasGear('Climbing Rope')) {
      this._say('A crevasse gapes here. You need a Climbing Rope to cross.');
      return;
    }
    if (t === '=' && !this._hasGear('Crampons')) {
      this._say('The ice slope is glass-smooth. You need Crampons.');
      return;
    }
    if (t === 'D' && !this._hasGear('Storm Lantern')) {
      this._say('Darkness swallows the tunnel mouth. You need a Storm Lantern.');
      return;
    }
    if (!this._walkable(nx, ny, false)) return;
    this.player.x = nx;
    this.player.y = ny;
    this.player.defending = false;
    if (t === ',') {
      this.player.stamina = Math.max(0, this.player.stamina - 1);
      if (this.player.stamina === 0) this._say('The scree drags at your boots. You are winded — wait (.) to catch your breath.');
    }
    this.turns++;
    this._pickup();
    this._enemyTurn();
    this._checkWin();
  }

  wait() {
    if (this.over) return;
    this.player.stamina = Math.min(this.player.maxStamina, this.player.stamina + 2);
    this.player.defending = false;
    this.turns++;
    this._say('You catch your breath. (+2 stamina)');
    this._enemyTurn();
    this._checkWin();
  }

  defend() {
    if (this.over) return;
    this.player.stamina = Math.min(this.player.maxStamina, this.player.stamina + 3);
    this.player.defending = true;
    this.turns++;
    this._say('You set your feet and guard. (Next hit halved, +3 stamina)');
    this._enemyTurn();
    this._checkWin();
  }

  _attack(foe) {
    // A winded strike still lands, just weakly — the player is never
    // hard-stuck at 0 stamina beside a foe. Full strikes cost 2 stamina.
    this.player.defending = false;
    let dmg;
    if (this.player.stamina < 2) {
      dmg = 1;
      this._say('Winded — your strike lands weakly (1 damage). Wait (.) to catch your breath.');
    } else {
      this.player.stamina -= 2;
      dmg = 3;
      if (this._tile(this.player.x, this.player.y) === '^') {
        dmg += 1;
        this._say('High ground! Your strike lands harder (+1).');
      }
      if (this._hasGear('Hunting Horn') && foe.kind === 'beast') dmg += 1;
    }
    foe.hp -= dmg;
    this._say('You strike the ' + foe.name + ' for ' + dmg + '. (' + Math.max(0, foe.hp) + '/' + foe.maxHp + ')');
    if (foe.hp <= 0) {
      this.kills++;
      this.current.enemies = this.current.enemies.filter((e) => e !== foe);
      this._say('The ' + foe.name + ' falls.');
      if (foe.kind === 'beast') {
        this.beastDriven = true;
        this._say('The Grey Beast is driven out of Wolf Den!');
      }
    }
  }

  _clearShot(e) {
    // A spitter shoots only in a straight line (same row or column) with
    // no wall between it and the player.
    const dx = this.player.x - e.x, dy = this.player.y - e.y;
    if (dx !== 0 && dy !== 0) return false;
    const steps = Math.max(Math.abs(dx), Math.abs(dy));
    const sx = Math.sign(dx), sy = Math.sign(dy);
    for (let i = 1; i < steps; i++) {
      if (this._tile(e.x + sx * i, e.y + sy * i) === '#') return false;
    }
    return true;
  }

  _enemyTurn() {
    if (this.over) return;
    for (const e of [...this.current.enemies]) {
      if (e.flee > 0) {
        e.flee--;
        this._stepAway(e);
        continue;
      }
      const dist = Math.abs(e.x - this.player.x) + Math.abs(e.y - this.player.y);
      if (e.kind === 'spitter' && dist === 2 && this._clearShot(e)) {
        let dmg = e.atk;
        if (this.player.defending) { dmg = Math.max(1, Math.floor(dmg / 2)); }
        this.player.hp -= dmg;
        this._say('The ' + e.name + ' spits a stone shard at you for ' + dmg + '. (' + Math.max(0, this.player.hp) + '/' + this.player.maxHp + ')');
        if (this.player.hp <= 0) {
          this._end(false, 'Brought down by a ' + e.name + ' in ' + this.current.def.name + '. The mountain keeps its dead.');
          return;
        }
        continue;
      }
      if (dist === 1) {
        let dmg = e.atk;
        if (this.player.defending) { dmg = Math.max(1, Math.floor(dmg / 2)); }
        this.player.hp -= dmg;
        this._say('The ' + e.name + ' hits you for ' + dmg + '. (' + Math.max(0, this.player.hp) + '/' + this.player.maxHp + ')');
        if (this.player.hp <= 0) {
          this._end(false, 'Slain by the ' + e.name + ' in ' + this.current.def.name + '. The mountain keeps its dead.');
          return;
        }
        continue;
      }
      if (e.kind === 'bat' && this.rng() < 0.4) {
        // Bats flit erratically.
        const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        const [dx, dy] = dirs[Math.floor(this.rng() * 4)];
        if (this._walkable(e.x + dx, e.y + dy, true)) { e.x += dx; e.y += dy; }
        continue;
      }
      if (dist <= e.range) {
        // Step toward the player (greedy, axis by axis).
        const dx = Math.sign(this.player.x - e.x);
        const dy = Math.sign(this.player.y - e.y);
        const tryStep = (sx, sy) => {
          if (this._walkable(e.x + sx, e.y + sy, true)) { e.x += sx; e.y += sy; return true; }
          return false;
        };
        if (Math.abs(this.player.x - e.x) >= Math.abs(this.player.y - e.y)) {
          if (!tryStep(dx, 0)) tryStep(0, dy);
        } else {
          if (!tryStep(0, dy)) tryStep(dx, 0);
        }
      }
    }
    this.player.defending = false;
  }

  _stepAway(e) {
    const dx = Math.sign(e.x - this.player.x);
    const dy = Math.sign(e.y - this.player.y);
    const opts = [[dx, 0], [0, dy], [dx, dy], [-dy, dx]];
    for (const [sx, sy] of opts) {
      if (this._walkable(e.x + sx, e.y + sy, true)) { e.x += sx; e.y += sy; return; }
    }
  }

  _pickup() {
    const idx = this.current.items.findIndex((it) => it.x === this.player.x && it.y === this.player.y);
    if (idx < 0) {
      // Quest relic tile.
      if (this.current.questTile &&
          this.current.questTile.x === this.player.x &&
          this.current.questTile.y === this.player.y &&
          this.quest.id === 'relic' && !this.relicCarried) {
        this.relicCarried = true;
        this._say('You lift the Sun Relic. It is warm as a coal. Carry it back to Base Camp!');
      }
      return;
    }
    const it = this.current.items.splice(idx, 1)[0];
    if (it.name === 'Wind-Torn Note') {
      // A false clue: names some other region than the true one.
      const others = REGIONS.map((r) => r.name)
        .filter((n) => n !== this.quest.targetRegion && n !== 'Base Camp');
      const lie = others[Math.floor(this.rng() * others.length)];
      this.clueFalse = lie;
      this._say('A wind-torn note claims the quest lies in ' + lie + '. Paper lies easily. The Keeper in the Shrine speaks plainer.');
      return;
    }
    this._giveGear(it.name);
    this._say('Picked up: ' + it.name + ' — ' + GEAR[it.name].desc);
  }

  _talkToKeeper() {
    if (!this.clueTrue) {
      this.clueTrue = this.quest.targetRegion;
      this._say('The Keeper of the Cairn speaks plainly: "' + this.quest.title +
        ' — seek ' + this.quest.targetRegion + '. Take ' + this.quest.needGear +
        ' with you; the way there will demand it. This rings true."');
    } else {
      this._say('The Keeper nods: "' + this.quest.targetRegion + ', with ' +
        this.quest.needGear + '. Go, and come back alive."');
    }
  }

  useSlot(n) {
    if (this.over) return;
    const consumables = ['Bandage', 'Ration', 'Flare'];
    const name = consumables[n - 1];
    if (!name || !this._hasGear(name)) {
      this._say('Nothing to use in that slot.');
      return;
    }
    this.player.gear = this.player.gear.filter((g) => g !== name);
    if (name === 'Bandage') {
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + 6);
      this._say('You bind your wounds. (+6 HP)');
    } else if (name === 'Ration') {
      this.player.stamina = Math.min(this.player.maxStamina, this.player.stamina + 4);
      this._say('You eat. (+4 stamina)');
    } else if (name === 'Flare') {
      for (const e of this.current.enemies) {
        if ((e.kind === 'wolf' || e.kind === 'bat') &&
            Math.abs(e.x - this.player.x) + Math.abs(e.y - this.player.y) <= 4) e.flee = 2;
      }
      this._say('The flare hisses white — wolves and bats scatter!');
    }
    this.turns++;
    this._enemyTurn();
    this._checkWin();
  }

  useAltar() {
    if (this.over) return;
    const a = this.current.altar;
    if (!a || Math.abs(a.x - this.player.x) + Math.abs(a.y - this.player.y) > 1) {
      this._say('No altar within reach. (Stand beside the & and press u.)');
      return;
    }
    if (this.quest.id !== 'curse') {
      this._say('The altar is cold stone. Nothing here answers your quest.');
      return;
    }
    if (!this._hasGear('Ward Charm')) {
      this._say('The altar hums with frost. You need the Ward Charm to break the curse.');
      return;
    }
    this.curseBroken = true;
    this._say('You press the Ward Charm to the altar. The frost cracks, the curse breaks, and the Summit breathes again.');
    this.turns++;
    this._checkWin();
  }

  blowHorn() {
    if (this.over) return;
    if (!this._hasGear('Hunting Horn')) {
      this._say('You have no horn to sound.');
      return;
    }
    for (const e of this.current.enemies) {
      if (e.kind === 'wolf' || e.kind === 'beast') e.flee = 3;
    }
    this._say('The horn sounds down the pass — wolves and the Beast give ground!');
    this.turns++;
    this._enemyTurn();
    this._checkWin();
  }

  _checkWin() {
    if (this.over) return;
    if (this.quest.id === 'relic' && this.relicCarried && this.current.def.name === 'Base Camp') {
      this._end(true, 'The Sun Relic is home. The pass is safe, and the mountain lets you go.');
    } else if (this.quest.id === 'curse' && this.curseBroken) {
      this._end(true, 'The Frost Curse is broken. Spring will come to the Summit again.');
    } else if (this.quest.id === 'beast' && this.beastDriven) {
      this._end(true, 'The Grey Beast is gone from Wolf Den. The pass belongs to travellers again.');
    }
  }

  _end(won, text) {
    this.over = true;
    this.won = won;
    this.endText = text;
  }

  // ---------- rendering ----------
  renderText() {
    const lines = [];
    lines.push('WHEN THE MOUNTAIN CALLS  ·  seed ' + this.seed + '  ·  turn ' + this.turns);
    lines.push('Quest: ' + this.quest.title + '  →  ' + this.quest.targetRegion +
      ' (bring ' + this.quest.needGear + ')');
    if (this.clueTrue) lines.push('True clue (Keeper): ' + this.quest.targetRegion + '.');
    if (this.clueFalse) lines.push('Wind-torn note claimed: ' + this.clueFalse + ' (untrusted).');
    lines.push('HP ' + this.player.hp + '/' + this.player.maxHp +
      '   Stamina ' + this.player.stamina + '/' + this.player.maxStamina +
      '   Kills ' + this.kills + '   Regions ' + this.visited.size + '/9');
    lines.push('Gear: ' + (this.player.gear.join(', ') || '—') +
      (this.relicCarried ? '  ·  carrying the Sun Relic' : ''));
    lines.push('Region: ' + this.current.def.name + '  (visits: ' + Math.max(1, this.current.visits) + ')');
    lines.push('');
    for (let y = 0; y < H; y++) {
      let row = '';
      for (let x = 0; x < W; x++) {
        if (this.player.x === x && this.player.y === y) { row += '@'; continue; }
        const foe = this._enemyAt(x, y);
        if (foe) { row += foe.glyph; continue; }
        if (this.current.keeper && this.current.keeper.x === x && this.current.keeper.y === y) { row += 'K'; continue; }
        if (this.current.altar && this.current.altar.x === x && this.current.altar.y === y) { row += '&'; continue; }
        if (this.current.questTile && this.current.questTile.x === x && this.current.questTile.y === y &&
            this.quest.id === 'relic' && !this.relicCarried) { row += '*'; continue; }
        const it = this.current.items.find((i) => i.x === x && i.y === y);
        if (it) { row += '!'; continue; }
        row += this.current.tiles[y][x];
      }
      lines.push(row);
    }
    lines.push('');
    lines.push('Move: arrows / WASD / hjkl · wait . · guard Space · use 1 bandage 2 ration 3 flare · H horn · u altar · n new game');
    lines.push('Legend: @ you · K Keeper · & altar · * relic · ! item · + gate · # wall · , scree · ^ high ground · ~ crevasse · = ice · D dark tunnel · foes: w wolf W wraith b bat s spitter B Beast');
    for (const m of this.log) lines.push('> ' + m);
    if (this.over) {
      lines.push('');
      lines.push(this.won ? '*** YOU WIN ***' : '*** YOU DIED ***');
      lines.push(this.endText);
      lines.push('Turns: ' + this.turns + ' · Kills: ' + this.kills +
        ' · Regions visited: ' + this.visited.size + '/9 · Seed: ' + this.seed);
      lines.push('Press n for a new mountain.');
    }
    return lines.join('\n');
  }

  handleKey(key) {
    if (this.over) {
      if (key === 'n' || key === 'N') return 'new';
      return null;
    }
    const moves = {
      ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
      w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0],
      k: [0, -1], j: [0, 1], h: [-1, 0], l: [1, 0],
    };
    if (key in moves) { const [dx, dy] = moves[key]; this.move(dx, dy); return null; }
    if (key === '.') { this.wait(); return null; }
    if (key === 'g' || key === 'G') { this._pickup(); return null; }
    if (key === 'u' || key === 'U') { this.useAltar(); return null; }
    if (key === ' ') { this.defend(); return null; }
    if (key >= '1' && key <= '3') { this.useSlot(parseInt(key, 10)); return null; }
    if (key === 'H') { this.blowHorn(); return null; }
    return null;
  }
}

// Key handling note: plain 'h' moves left (vi keys) and 'H' (shift) blows the
// horn; guard is Space, so WASD 'd' stays "move right" and never guards.

// ---------- browser driver (no-ops under node) ----------
if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  const params = new URLSearchParams(window.location.search);
  let seed = params.get('seed');
  if (!seed) {
    seed = Math.random().toString(36).slice(2, 8);
    const url = new URL(window.location.href);
    url.searchParams.set('seed', seed);
    window.history.replaceState(null, '', url);
  }
  let game = new Game(seed);
  const pre = document.getElementById('map');
  const draw = () => { pre.textContent = game.renderText(); };
  draw();
  window.addEventListener('keydown', (ev) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(ev.key)) ev.preventDefault();
    const action = game.handleKey(ev.key.length === 1 ? ev.key : ev.key);
    if (action === 'new') {
      const ns = Math.random().toString(36).slice(2, 8);
      const url = new URL(window.location.href);
      url.searchParams.set('seed', ns);
      window.location.href = url.toString();
      return;
    }
    draw();
  });
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { Game, REGIONS, QUESTS, W, H };
}
