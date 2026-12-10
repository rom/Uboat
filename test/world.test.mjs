import { test } from 'node:test';
import assert from 'node:assert/strict';
import { World, rng, FIRE_MAX } from '../web/js/world.js';
import { LEVELS, DIFFICULTIES, difficulty, SHIPS, levelQuota } from '../web/js/levels.js';

test('there are at least 20 levels and 6 difficulties', () => {
  assert.ok(LEVELS.length >= 20);
  assert.deepEqual(DIFFICULTIES.map((d) => d.id), ['supereasy', 'easy', 'normal', 'hard', 'superhard', 'insane']);
});

test('every level is consistent', () => {
  for (const lv of LEVELS) {
    for (const w of lv.waves) {
      for (const s of [...w.ships, ...(w.escorts || [])]) assert.ok(SHIPS[s], lv.name + ': ' + s);
    }
    assert.ok(levelQuota(lv) > 0);
    assert.ok(lv.seabed > 150 && lv.width >= 3000);
  }
});

test('rng is deterministic', () => {
  const a = rng(42), b = rng(42);
  for (let i = 0; i < 10; i++) assert.equal(a(), b());
});

function run(level, diff, steps, input = () => ({})) {
  const w = new World({ level, diff: difficulty(diff), lives: 3, seed: 7 });
  for (let i = 0; i < steps && w.state !== 'gameover'; i++) {
    w.step(1 / 60, input(w, i));
    w.events.length = 0;
  }
  return w;
}

test('every level simulates for two minutes without errors', () => {
  for (let i = 0; i < LEVELS.length; i++) {
    const w = run(i, 'normal', 60 * 120, (w, k) => ({ down: k % 400 < 100, right: k % 900 < 300 }));
    assert.ok(Number.isFinite(w.sub.x) && Number.isFinite(w.sub.y), LEVELS[i].name);
    assert.ok(w.waveIndex >= 2, LEVELS[i].name + ' spawned waves');
  }
});

test('a torpedo at the right depth sinks a coaster', () => {
  const w = new World({ level: 0, diff: difficulty('normal'), lives: 3, seed: 1 });
  w.ships = [];
  w.sub.y = 20;
  w.sub.facing = 1;
  const sh = w.makeShip('coaster', w.sub.x + 400, -1);
  sh.speed = 0;
  w.ships.push(sh);
  w.diff = { ...w.diff, dud: 0 };
  const sol = w.solution(sh);
  assert.ok(sol.hit, 'solution says hit');
  w.fireTorpedo();
  for (let i = 0; i < 60 * 5; i++) w.step(1 / 60, {});
  assert.equal(w.stats.ships, 1);
  assert.ok(w.score >= SHIPS.coaster.tons);
});

test('torpedoes set deep for an identified merchant pass under an escort', () => {
  const w = new World({ level: 0, diff: difficulty('normal'), lives: 3, seed: 1 });
  w.ships = [];
  w.sub.y = 10;
  w.diff = { ...w.diff, detect: 0, dud: 0 };
  const tr = w.makeShip('trawler', w.sub.x + 250, -1);
  tr.speed = 0; tr.ai.pingT = 1e9;
  const fr = w.makeShip('freighter', w.sub.x + 520, -1);
  fr.speed = 0; fr.known = true;
  w.ships.push(tr, fr);
  w.target = fr;
  const sol = w.solution(fr);
  assert.ok(sol.hit, 'solution: hit the freighter');
  assert.equal(sol.blocked, null);
  w.fireTorpedo();
  for (let i = 0; i < 60 * 5; i++) { w.target = fr; w.step(1 / 60, {}); }
  assert.equal(w.stats.escorts, 0, 'trawler untouched');
  assert.equal(fr.hp, SHIPS.freighter.hp - 1, 'freighter hit');
});

test('an unidentified target gets the shallow default and the escort is in the way', () => {
  const w = new World({ level: 0, diff: difficulty('normal'), lives: 3, seed: 1 });
  w.ships = [];
  w.sub.y = 10;
  const tr = w.makeShip('trawler', w.sub.x + 250, -1);
  tr.speed = 0;
  const fr = w.makeShip('freighter', w.sub.x + 520, -1);
  fr.speed = 0;
  w.ships.push(tr, fr);
  w.target = fr;
  assert.equal(w.solution(fr).blocked, tr);
});

test('a deep shot at close range passes under the target', () => {
  const w = new World({ level: 0, diff: difficulty('normal'), lives: 3, seed: 1 });
  w.ships = [];
  w.sub.y = 38;
  const co = w.makeShip('coaster', w.sub.x + 60, -1);
  co.speed = 0;
  w.ships.push(co);
  w.target = co;
  assert.equal(w.solution(co).hit, false);
});

test('cannot fire below firing depth', () => {
  const w = new World({ level: 0, diff: difficulty('normal'), lives: 3, seed: 1 });
  w.sub.y = FIRE_MAX + 20;
  const n = w.sub.torps;
  w.fireTorpedo();
  assert.equal(w.sub.torps, n);
});

test('depth charges damage the boat', () => {
  const w = new World({ level: 4, diff: difficulty('normal'), lives: 3, seed: 3 });
  w.sub.invuln = 0;
  w.charges.push({ id: 1, kind: 'dc', x: w.sub.x, y: w.sub.y - 30, vx: 0, vy: 30, setDepth: w.sub.y, r: 78, dmg: 55, spin: 0 });
  const h = w.sub.hull;
  for (let i = 0; i < 120; i++) w.step(1 / 60, {});
  assert.ok(w.sub.hull < h);
});

test('meeting the quota completes the level with a bonus', () => {
  const w = new World({ level: 0, diff: difficulty('easy'), lives: 3, seed: 1 });
  w.stats.tonnage = w.quota;
  w.step(1 / 60, {});
  assert.equal(w.state, 'complete');
  assert.ok(w.bonus.total > 0);
});

test('losing the last boat ends the game', () => {
  const w = new World({ level: 0, diff: difficulty('insane'), lives: 1, seed: 1 });
  w.sub.invuln = 0;
  w.damageSub(1000, 'mine');
  assert.equal(w.state, 'dying');
  for (let i = 0; i < 60 * 4; i++) w.step(1 / 60, {});
  assert.equal(w.state, 'gameover');
});
