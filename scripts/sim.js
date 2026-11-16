'use strict';

const assert = require('assert');
const R = require('../shared/race');

function approx(a, b, eps) {
  assert.ok(Math.abs(a - b) <= eps, a + ' !~ ' + b);
}

const prompts = [
  ['A black Lamborghini-style supercar with a V12 engine and lime underglow', 'supercar', 'V12 Twin Turbo'],
  ['Futuristic electric motorcycle with glowing cyan wheels', 'motorcycle', 'Dual Motor Electric'],
  ['1990s Japanese drift car, turbo inline-4, sunset orange, big wing', 'drift', 'Turbo Inline-4'],
  ['Matte midnight monster truck with a diesel engine', 'truck', 'Twin Turbo Diesel'],
  ['Chrome hypercar with cyan neon', 'hypercar', 'V8 Twin Turbo'],
  ['Classic cream coupe with a V8', 'classic', 'V8 Twin Turbo'],
];

for (const [text, type, engine] of prompts) {
  const spec = R.designFromPrompt(text, 0);
  assert.strictEqual(spec.type, type, text);
  assert.strictEqual(spec.engine, engine, text);
  assert.ok(spec.display.topKmh > 180 && spec.display.topKmh < 400, spec.display.topKmh);
  assert.ok(spec.stats.top > 50 && spec.stats.top < 110);
  const again = R.designFromPrompt(text, 0);
  assert.strictEqual(again.name, spec.name);
  assert.strictEqual(again.display.hp, spec.display.hp);
  const tuned = R.designFromPrompt(text, 3);
  assert.strictEqual(tuned.name, spec.name);
}

const named = R.designFromPrompt('a red van called Night Bus', 0);
assert.strictEqual(named.name, 'Night Bus');
assert.strictEqual(named.type, 'van');

const trackA = R.createTrack(42, 2600);
const trackB = R.createTrack(42, 2600);
assert.strictEqual(trackA.pts.length, trackB.pts.length);
assert.strictEqual(trackA.pts[10].x, trackB.pts[10].x);
const end = R.poseAt(trackA, 2600, 0);
const last = trackA.pts[trackA.pts.length - 1];
approx(end.x, last.x, 0.001);
approx(end.z, last.z, 0.001);
const beyond = R.poseAt(trackA, 2700, 2);
assert.ok(Number.isFinite(beyond.x) && Number.isFinite(beyond.z));

function makePlayer(id, prompt, slot) {
  const spec = R.designFromPrompt(prompt, 0);
  const g = R.gridSlot(slot);
  return {
    id: id,
    name: id,
    spec: spec,
    connected: true,
    s: g.s,
    lateral: g.lateral,
    speed: 0,
    nitro: 1,
    nitroOn: false,
    damage: 0,
    drift: 0,
    finished: false,
    finishTime: null,
    wrecked: false,
    wreckedAt: 0,
    ghost: false,
    rank: 1,
    hitSeq: 0,
    draft: false,
    topRecord: 0,
    dnf: false,
    steerVisual: 0,
    scrape: 0,
    cooldowns: {},
    input: { steer: 0, brake: 0, nitro: false },
    len: spec.stats.len,
    wid: spec.stats.wid,
  };
}

const room = {
  code: 'TEST',
  hostId: 'fast',
  mode: 'street',
  phase: 'racing',
  seed: 42,
  length: R.MODES.street.length,
  players: [
    makePlayer('fast', 'chrome hypercar V12', 0),
    makePlayer('slow', 'matte monster truck diesel', 1),
  ],
  traffic: [],
  startedAt: Date.now(),
  firstFinishAt: 0,
  difficulty: 0,
};
R.placeGrid(room.players);
room.traffic = R.createTraffic(room);
assert.ok(room.traffic.length === R.MODES.street.traffic);
assert.ok(room.traffic.every((t) => t.s > 100));

let guard = 0;
while (!room.players.some((p) => p.finished) && guard < 4000) {
  room.players[0].input = { steer: Math.sin(guard / 12) * 0.7, brake: 0, nitro: guard % 80 < 15 };
  room.players[1].input = { steer: Math.sin(guard / 18) * 0.4, brake: 0, nitro: false };
  R.stepRoom(room, 0.05, Date.now());
  guard++;
  for (const p of room.players) {
    assert.ok(Number.isFinite(p.s), 's');
    assert.ok(Number.isFinite(p.speed), 'speed');
    assert.ok(p.damage >= 0 && p.damage <= 1, 'damage');
    assert.ok(Math.abs(p.lateral) <= R.ROAD_LIMIT + 0.01, 'lateral ' + p.lateral);
  }
}
assert.ok(room.players[0].s > 500, 'fast car moved ' + room.players[0].s);
const snap = R.snapshot(room, Date.now());
JSON.stringify(snap);
assert.strictEqual(snap.players.length, 2);

const hitRoom = {
  mode: 'street',
  phase: 'racing',
  seed: 7,
  length: 2600,
  players: [makePlayer('h', 'black supercar V8', 0)],
  traffic: [],
  startedAt: Date.now(),
  firstFinishAt: 0,
  difficulty: 0,
};
const driver = hitRoom.players[0];
driver.s = 200;
driver.speed = 40;
driver.lateral = 0;
hitRoom.traffic = [{
  id: 't0',
  kind: 'sedan',
  s: 202,
  lateral: 0,
  speed: 20,
  len: 4.5,
  wid: 1.85,
  seed: 1,
  parked: false,
}];
const before = driver.damage;
R.stepRoom(hitRoom, 0.05, Date.now());
assert.ok(driver.damage > before, 'expected a traffic hit');
assert.ok(driver.hitSeq > 0);

const truck = makePlayer('t', 'monster truck diesel', 0);
const bike = makePlayer('b', 'electric motorcycle', 0);
truck.s = 200;
truck.speed = 30;
truck.lateral = 0;
bike.s = 200;
bike.speed = 30;
bike.lateral = 0;
const wall = { id: 'wall', kind: 'truck', s: 203, lateral: 0, speed: 10, len: 8, wid: 2.45, seed: 2, parked: false };
R.resolveTraffic(truck, [Object.assign({}, wall)], false);
const truckDamage = truck.damage;
bike.cooldowns = {};
R.resolveTraffic(bike, [Object.assign({}, wall, { id: 'wall2' })], false);
assert.ok(bike.damage > truckDamage, 'motorcycle should be more fragile');

const ranks = {
  mode: 'street',
  players: [
    Object.assign(makePlayer('a', 'supercar', 0), { s: 100, finished: false }),
    Object.assign(makePlayer('b', 'supercar', 1), { s: 400, finished: true, finishTime: 12000 }),
  ],
};
R.assignRanks(ranks);
assert.strictEqual(ranks.players.find((p) => p.id === 'b').rank, 1);

console.log('sim ok', {
  steps: guard,
  fastS: Math.round(room.players[0].s),
  slowS: Math.round(room.players[1].s),
  fastDamage: room.players[0].damage.toFixed(2),
  names: prompts.map((p) => R.designFromPrompt(p[0], 0).name),
});
