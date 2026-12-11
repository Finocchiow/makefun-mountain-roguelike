/* Headless tests for game.js — run: node test.js */
'use strict';
const { Game, W, H } = require('./game.js');

let pass = 0, fail = 0;
function ok(cond, label) {
  if (cond) { pass++; }
  else { fail++; console.log('FAIL: ' + label); }
}

// BFS on a region's tile grid. walkable(t, gear) mirrors Game._walkable.
function bfs(region, sx, sy, tx, ty, gear) {
  const has = (g) => gear.includes(g);
  const seen = new Set([sx + ',' + sy]);
  const q = [[sx, sy]];
  const walk = (x, y) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return false;
    const t = region.tiles[y][x];
    if (t === '#' || t === '&') return false;
    if (t === '~' && !has('Climbing Rope')) return false;
    if (t === '=' && !has('Crampons')) return false;
    if (t === 'D' && !has('Storm Lantern')) return false;
    if (region.keeper && region.keeper.x === x && region.keeper.y === y) return false;
    return true;
  };
  while (q.length) {
    const [x, y] = q.shift();
    if (x === tx && y === ty) return true;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, k = nx + ',' + ny;
      if (!seen.has(k) && walk(nx, ny)) { seen.add(k); q.push([nx, ny]); }
    }
  }
  return false;
}

// Next-step BFS path within a region (returns first step dx,dy or null).
function bfsStep(region, sx, sy, tx, ty, gear, blocked) {
  const has = (g) => gear.includes(g);
  const walk = (x, y) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return false;
    const t = region.tiles[y][x];
    if (t === '#' || t === '&') return false;
    if (t === '~' && !has('Climbing Rope')) return false;
    if (t === '=' && !has('Crampons')) return false;
    if (t === 'D' && !has('Storm Lantern')) return false;
    if (region.keeper && region.keeper.x === x && region.keeper.y === y) return false;
    if (blocked && blocked.has(x + ',' + y)) return false;
    return true;
  };
  const prev = new Map([[sx + ',' + sy, null]]);
  const q = [[sx, sy]];
  while (q.length) {
    const [x, y] = q.shift();
    if (x === tx && y === ty) {
      let cur = tx + ',' + ty, step = null;
      while (prev.get(cur)) { step = cur; cur = prev.get(cur); }
      if (!step) return null;
      const [px, py] = step.split(',').map(Number);
      return [px - sx, py - sy];
    }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, k = nx + ',' + ny;
      if (!prev.has(k) && walk(nx, ny)) { prev.set(k, x + ',' + y); q.push([nx, ny]); }
    }
  }
  return null;
}

// Region-graph BFS: next region name on the way from a to b.
function regionNext(game, from, to) {
  if (from === to) return null;
  const byName = {};
  for (const r of game.regions) byName[r.def.name] = r;
  const prev = new Map([[from, null]]);
  const q = [from];
  while (q.length) {
    const cur = q.shift();
    if (cur === to) break;
    for (const g of Object.values(byName[cur].gates)) {
      if (!prev.has(g.to)) { prev.set(g.to, cur); q.push(g.to); }
    }
  }
  if (!prev.has(to)) return null;
  let cur = to;
  while (prev.get(cur) !== from) cur = prev.get(cur);
  return cur;
}

// Drive the player to a tile (crossing regions as needed). Returns true on arrival.
function walkTo(game, regionName, x, y, maxSteps) {
  game.player.hp = 999; // test harness: survive the walk
  let steps = 0;
  while (steps < (maxSteps || 3000)) {
    steps++;
    if (game.over) return false;
    if (game.current.def.name === regionName &&
        game.player.x === x && game.player.y === y) return true;
    let tx, ty;
    if (game.current.def.name !== regionName) {
      const next = regionNext(game, game.current.def.name, regionName);
      if (!next) return false;
      const gate = Object.values(game.current.gates).find((g) => g.to === next);
      tx = gate.x; ty = gate.y;
    } else { tx = x; ty = y; }
    // Route without treating enemies as walls: move() bump-attacks a foe in
    // the way, which is the correct roguelike behaviour. (Routing around
    // enemies instead makes the walker shuffle forever beside a foe that
    // keeps pace on a 1-wide path.)
    const step = bfsStep(game.current, game.player.x, game.player.y, tx, ty, game.player.gear, new Set());
    if (!step) {
      // No route at all (should not happen after the connectivity repair):
      // attack an adjacent foe, else wait for the field to change.
      const foe = game.current.enemies.find((e) => Math.abs(e.x - game.player.x) + Math.abs(e.y - game.player.y) === 1);
      if (foe) { game.move(foe.x - game.player.x, foe.y - game.player.y); continue; }
      game.wait();
      continue;
    }
    game.move(step[0], step[1]);
  }
  return false;
}

const seeds = ['alpha', 'beta', 'gamma', 'delta', 'epsilon'];
for (const seed of seeds) {
  for (let qi = 0; qi < 3; qi++) {
    const g = new Game(seed, { questIndex: qi });
    ok(g.regions.length === 9, `${seed}/q${qi}: nine regions`);
    // Region graph connected from Base Camp.
    const seen = new Set(['Base Camp']);
    const q = ['Base Camp'];
    while (q.length) {
      const cur = q.shift();
      const r = g._regionByName(cur);
      for (const gate of Object.values(r.gates)) {
        if (!seen.has(gate.to)) { seen.add(gate.to); q.push(gate.to); }
      }
    }
    ok(seen.size === 9, `${seed}/q${qi}: region graph connected (${seen.size}/9)`);
    // Gates traverse: every gate's inside tile reaches every other gate's inside tile.
    for (const r of g.regions) {
      const gates = Object.values(r.gates);
      for (let i = 0; i < gates.length; i++)
        for (let j = 0; j < gates.length; j++)
          ok(bfs(r, gates[i].inside.x, gates[i].inside.y, gates[j].inside.x, gates[j].inside.y, []),
            `${seed}/q${qi}: ${r.def.name} gate ${i}->${j} connected`);
    }
    // Quest target reachable with the required gear.
    const target = g._regionByName(g.quest.targetRegion);
    const entry = Object.values(target.gates)[0];
    if (g.quest.id === 'relic') {
      ok(bfs(target, entry.inside.x, entry.inside.y, target.questTile.x, target.questTile.y, ['Storm Lantern']),
        `${seed}/q${qi}: relic reachable with lantern`);
      ok(!bfs(target, entry.inside.x, entry.inside.y, target.questTile.x, target.questTile.y, []),
        `${seed}/q${qi}: relic NOT reachable without lantern (hard gear gate)`);
    }
    if (g.quest.id === 'curse') {
      ok(target.altar && bfs(target, entry.inside.x, entry.inside.y, target.altar.x + 1, target.altar.y, []),
        `${seed}/q${qi}: summit altar adjacent tile reachable`);
    }
    // Gear placement: lantern/rope/crampons/horn on plain floor (reachable w/o gear).
    for (const r of g.regions) {
      for (const it of r.items) {
        const t = r.tiles[it.y][it.x];
        if (['Storm Lantern', 'Climbing Rope', 'Crampons', 'Hunting Horn'].includes(it.name)) {
          ok(t === '.', `${seed}/q${qi}: ${it.name} on plain floor in ${r.def.name} (tile ${t})`);
        }
      }
    }
    // Ward Charm sits inside the dark tunnel (needs lantern).
    const mine = g._regionByName('Old Mine');
    const charm = mine.items.find((i) => i.name === 'Ward Charm');
    ok(charm && mine.tiles[charm.y][charm.x] === 'D', `${seed}/q${qi}: Ward Charm inside dark tunnel`);
  }
}

// Combat unit tests.
{
  const g = new Game('combat-test', { questIndex: 2 });
  const den = g._regionByName('Wolf Den');
  g._enterRegion('Wolf Den', 'W');
  g.player.hp = 999;
  const wolf = den.enemies.find((e) => e.kind === 'wolf');
  ok(!!wolf, 'combat: wolf present in den');
  const px = wolf.x, py = wolf.y;
  // Stand adjacent and attack.
  g.player.x = px + 1; g.player.y = py;
  if (g._tile(px + 1, py) === '#') { g.player.x = px - 1; }
  const hp0 = wolf.hp;
  const st0 = g.player.stamina;
  g.move(wolf.x - g.player.x, wolf.y - g.player.y);
  ok(wolf.hp < hp0, 'combat: attack reduces enemy HP');
  ok(g.player.stamina === st0 - 2, 'combat: attack costs 2 stamina');
  // Defend halves the next hit.
  const wraith = den.enemies.find((e) => e.kind === 'wraith');
  if (wraith) {
    g.player.x = wraith.x + 1; g.player.y = wraith.y;
    g.player.hp = 100;
    g.defend();
    ok(g.player.hp >= 100 - 2, 'combat: defend halves wraith hit (hp ' + g.player.hp + ')');
  }
  // Stamina gate: at 0 stamina the strike is weak (1 damage), never refused.
  g.player.stamina = 0;
  const foe = den.enemies[0];
  g.player.x = foe.x + 1; g.player.y = foe.y;
  const fhp = foe.hp;
  g.move(foe.x - g.player.x, foe.y - g.player.y);
  ok(foe.hp === fhp - 1, 'combat: 0 stamina strikes weakly for 1 (hp ' + foe.hp + ' was ' + fhp + ')');
}

// Spitter: ranged shot in a straight clear line at distance 2.
{
  const g = new Game('spitter-test', { questIndex: 0 });
  const region = g._regionByName('Windy Col');
  g._enterRegion('Windy Col', 'W');
  region.enemies = [];
  g.player.hp = 100;
  g.player.stamina = 10;
  // Find a horizontal run of 3 open floor tiles.
  let spot = null;
  outer:
  for (let y = 2; y < H - 2; y++) {
    for (let x = 2; x < W - 4; x++) {
      if (region.tiles[y][x] === '.' && region.tiles[y][x + 1] === '.' && region.tiles[y][x + 2] === '.') {
        spot = { x, y };
        break outer;
      }
    }
  }
  ok(!!spot, 'spitter: open 3-tile run exists in Windy Col');
  const sp = g._makeEnemy('spitter', spot.x + 2, spot.y);
  region.enemies.push(sp);
  g.player.x = spot.x; g.player.y = spot.y;
  g.wait(); // enemy turn: spitter shoots
  ok(g.player.hp === 98, 'spitter: shoots at distance 2 in a clear line (hp ' + g.player.hp + ')');
  // A wall between blocks the shot.
  region.tiles[spot.y][spot.x + 1] = '#';
  g.player.hp = 100;
  g.wait();
  ok(g.player.hp === 100, 'spitter: wall blocks the shot');
  region.tiles[spot.y][spot.x + 1] = '.';
  // Adjacent: normal melee hit.
  g.player.x = spot.x + 1; g.player.y = spot.y;
  g.player.hp = 100;
  g.wait();
  ok(g.player.hp === 98, 'spitter: melee hit at distance 1 (hp ' + g.player.hp + ')');
  // Guard halves the ranged shot.
  g.player.x = spot.x; g.player.y = spot.y;
  g.player.hp = 100;
  g.defend();
  ok(g.player.hp === 99, 'spitter: guard halves the ranged shot (hp ' + g.player.hp + ')');
  // Diagonal distance 2: no shot (straight lines only).
  let diag = null;
  for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const nx = sp.x + dx, ny = sp.y + dy;
    if (region.tiles[ny] && region.tiles[ny][nx] === '.') { diag = [nx, ny]; break; }
  }
  if (diag) {
    g.player.x = diag[0]; g.player.y = diag[1];
    g.player.hp = 100;
    g.wait();
    ok(g.player.hp === 100, 'spitter: no shot on the diagonal');
  } else {
    ok(true, 'spitter: diagonal case skipped (no open diagonal tile)');
  }
}

// Rockfall on re-entry.
{
  const g = new Game('rockfall-test', { questIndex: 0 });
  const pine = g._regionByName('Pinewood Trail');
  const countWalls = (r) => r.tiles.flat().filter((t) => t === '#').length;
  g._enterRegion('Pinewood Trail', 'E');
  const w0 = countWalls(pine);
  const gatesBefore = Object.values(pine.gates).map((gt) => pine.tiles[gt.y][gt.x]);
  g._enterRegion('Base Camp', 'W');
  g._enterRegion('Pinewood Trail', 'E');
  ok(countWalls(pine) > w0, 'rockfall: re-entry adds rubble walls');
  ok(Object.values(pine.gates).every((gt) => pine.tiles[gt.y][gt.x] === '+'),
    'rockfall: gates never blocked');
  ok(gatesBefore.every((t) => t === '+'), 'rockfall: gates were + before');
}

// Full win paths, one per quest, scripted end-to-end.
for (let qi = 0; qi < 3; qi++) {
  const g = new Game('winpath-' + qi, { questIndex: qi });
  const quest = g.quest.id;
  if (quest === 'relic') {
    ok(walkTo(g, 'Frozen Tarn', g._regionByName('Frozen Tarn').items.find((i) => i.name === 'Storm Lantern').x,
      g._regionByName('Frozen Tarn').items.find((i) => i.name === 'Storm Lantern').y), 'relic: reach lantern');
    ok(g._hasGear('Storm Lantern'), 'relic: lantern picked up');
    const mine = g._regionByName('Old Mine');
    ok(walkTo(g, 'Old Mine', mine.questTile.x, mine.questTile.y), 'relic: reach relic tile');
    ok(g.relicCarried, 'relic: relic carried');
    walkTo(g, 'Base Camp', 5, 5); // stepping into Base Camp with the relic wins at once
    ok(g.won && g.over, 'relic: WIN on return to Base Camp');
  }
  if (quest === 'curse') {
    const tarn = g._regionByName('Frozen Tarn');
    const lan = tarn.items.find((i) => i.name === 'Storm Lantern');
    ok(walkTo(g, 'Frozen Tarn', lan.x, lan.y), 'curse: reach lantern');
    const mine = g._regionByName('Old Mine');
    const charm = mine.items.find((i) => i.name === 'Ward Charm');
    ok(walkTo(g, 'Old Mine', charm.x, charm.y), 'curse: reach charm in dark tunnel');
    ok(g._hasGear('Ward Charm'), 'curse: charm picked up');
    const summit = g._regionByName('The Summit');
    ok(walkTo(g, 'The Summit', summit.altar.x + 1, summit.altar.y), 'curse: reach summit altar');
    g.useAltar();
    ok(g.won && g.over && g.curseBroken, 'curse: WIN at altar');
  }
  if (quest === 'beast') {
    const pine = g._regionByName('Pinewood Trail');
    const horn = pine.items.find((i) => i.name === 'Hunting Horn');
    ok(walkTo(g, 'Pinewood Trail', horn.x, horn.y), 'beast: reach horn');
    ok(g._hasGear('Hunting Horn'), 'beast: horn picked up');
    const den = g._regionByName('Wolf Den');
    const beast = den.enemies.find((e) => e.kind === 'beast');
    ok(!!beast, 'beast: Grey Beast present');
    ok(walkTo(g, 'Wolf Den', den.rooms[0].x + (den.rooms[0].w >> 1), den.rooms[0].y + (den.rooms[0].h >> 1)), 'beast: reach Wolf Den');
    g.blowHorn();
    // blowHorn sets flee=3, then the same turn's enemy phase spends one.
    ok(beast.flee === 2, 'beast: horn makes beast flee (flee=' + beast.flee + ')');
    // Fight it down: walk adjacent and attack until driven out.
    let guard = 0;
    while (!g.over && guard++ < 500) {
      const b = den.enemies.find((e) => e.kind === 'beast');
      if (!b) break;
      const d = Math.abs(b.x - g.player.x) + Math.abs(b.y - g.player.y);
      if (d === 1) { g.move(b.x - g.player.x, b.y - g.player.y); }
      else {
        const step = bfsStep(g.current, g.player.x, g.player.y, b.x, b.y, g.player.gear, new Set());
        if (!step) { g.wait(); continue; }
        // Step onto beast tile if adjacent in path: move handles bump-attack.
        g.move(step[0], step[1]);
      }
      if (g.player.stamina < 2) g.wait();
    }
    ok(g.won && g.over && g.beastDriven, 'beast: WIN by driving out the Beast');
  }
}

// Keeper true clue + false note.
{
  const g = new Game('clue-test', { questIndex: 1 });
  const shrine = g._regionByName('Shrine of the Cairn');
  ok(walkTo(g, 'Shrine of the Cairn', shrine.keeper.x + 1, shrine.keeper.y), 'clue: reach keeper');
  g.move(shrine.keeper.x - g.player.x, shrine.keeper.y - g.player.y);
  ok(g.clueTrue === g.quest.targetRegion, 'clue: keeper gives TRUE quest region');
  const pine = g._regionByName('Pinewood Trail');
  const note = pine.items.find((i) => i.name === 'Wind-Torn Note');
  ok(walkTo(g, 'Pinewood Trail', note.x, note.y), 'clue: reach wind-torn note');
  ok(g.clueFalse && g.clueFalse !== g.quest.targetRegion, 'clue: note gives a FALSE region');
}

// Fuzz: random keys never throw; render always contains @ and region name.
for (const seed of ['fuzz1', 'fuzz2', 'fuzz3']) {
  const g = new Game(seed);
  const keys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'w', 'a', 's', 'd', 'h', 'j', 'k', 'l', '.', ' ', '1', '2', '3', 'H', 'u', 'g'];
  for (let i = 0; i < 300; i++) {
    g.handleKey(keys[Math.floor(Math.random() * keys.length)]);
    const txt = g.renderText();
    ok(txt.includes('@'), 'fuzz ' + seed + ': render contains @');
    ok(txt.includes(g.current.def.name), 'fuzz ' + seed + ': render names region');
    if (g.over) break;
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
