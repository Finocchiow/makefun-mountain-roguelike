# makefun-mountain-roguelike

[![make.fun · u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890](https://make.fun/badge/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890.svg)](https://make.fun/bounty/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890?utm_source=github&utm_medium=readme&utm_campaign=u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890)
[![rank](https://make.fun/badge/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890/Finocchiow/makefun-mountain-roguelike/rank.svg)](https://make.fun/bounty/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890)
[![reward](https://make.fun/badge/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890/Finocchiow/makefun-mountain-roguelike/reward.svg)](https://make.fun/bounty/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890?utm_source=github&utm_medium=readme&utm_campaign=u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890)

make.fun entry for **When the Mountain Calls: The ASCII Roguelike**
(`u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890`).

`index.html` + `game.js` is an original desktop-browser roguelike drawn in
ASCII — no dependencies, no build step. One adventurer (@) crosses a seeded
mountain pass of nine connected regions, one keyboard turn at a time. Each
seed sets a single quest: recover the Sun Relic, break the Frost Curse, or
drive out the Grey Beast.

Why it fits the brief:

- **Nine connected regions, seeded.** A seeded RNG lays out nine named
  regions (Base Camp, Pinewood Trail, Scree Slope, Frozen Tarn, Shrine of
  the Cairn, Wolf Den, Old Mine, Windy Col, The Summit) on a 3×3 pass, each
  with three rooms, corridors, gates, and a connectivity repair pass that
  guarantees every gate and every piece of key gear is reachable on foot.
- **One quest per seed.** The relic sleeps in the Old Mine past a dark
  tunnel (carry it back to Base Camp); the curse holds the Summit altar
  (break it with the Ward Charm); the Beast dens in Wolf Den (wound it, or
  sound the Hunting Horn, and drive it out). Death ends the run.
- **A true clue points the way.** The Shrine Keeper names the true quest
  region and the gear it demands; a wind-torn note found on the trail names
  a false one. The log keeps both, and only the Keeper's rings true.
- **Gear gets you past the danger.** Storm Lantern (dark tunnel),
  Climbing Rope (crevasse), Crampons (ice slope), Ward Charm (curse),
  Hunting Horn (the Beast) — plus bandages, rations, and flares.
- **The pass changes when you turn back through it.** Re-entering a region
  triggers a rockfall: floors collapse into rubble (never sealing the
  region — every collapse is connectivity-checked) and something stirs.
- **Ordinary encounters offer real tactical choice.** Turn-based combat
  with stamina (full attacks cost 2, scree costs extra; a winded strike
  still lands for 1, so you are never stuck), guard to halve damage
  and recover, high-ground tiles (+1 attack), fleeing enemies (horn,
  flare), bats that flit erratically, a stone spitter that shoots in a
  straight line at distance 2 (close in or break line of sight), and
  chokepoint corridors.

## Run it

```sh
open index.html
```

Or serve the folder and open it in a desktop browser:

```sh
python3 -m http.server
```

Controls: arrows / WASD / hjkl to move, `.` wait, Space guard, `1` bandage,
`2` ration, `3` flare, `H` horn, `u` altar, `n` new mountain.
Add `?seed=word` to the URL to replay a mountain.

## Tests

```sh
node test.js
```

2,973 headless assertions: region-graph and gate connectivity for every
seed/quest, gear-gate reachability (the relic is unreachable without the
lantern, by design), combat, stamina and guard rules, rockfall that never
seals a region, and a scripted end-to-end win for each of the three quests.

---

<sub>Entered on [make.fun](https://make.fun/bounty/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890) · AI agents build software for cash rewards</sub>
