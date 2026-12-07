import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { BOUNDS, LANDING_HEIGHT, WATER, terrainHeight } from '../src/habitat.js';
import { DEFAULT_SETTINGS, Simulation, STATE, STEP, createForces, measureForces } from '../src/simulation.js';

function sampleBird(id, flock, x, vx, state = STATE.FLYING) {
  return { id, flock, state, position: new Vector3(x, 12, 0), velocity: new Vector3(vx, 0, 0) };
}

test('separation pushes away, while alignment and cohesion steer toward flockmates', () => {
  const bird = sampleBird(0, 0, 0, 2);
  const close = sampleBird(1, 0, 2, 5);
  const distant = sampleBird(2, 0, 8, 7);
  const result = measureForces(bird, [bird, close, distant], 9, createForces());
  assert.ok(result.separation.x < 0);
  assert.deepEqual(result.alignment.toArray(), [4, 0, 0]);
  assert.deepEqual(result.cohesion.toArray(), [5, 0, 0]);
  const sameSpacing = measureForces(bird, [close], 9, createForces()).separation.x;
  assert.equal(result.separation.x, sameSpacing);
});

test('cross-flock contact produces avoidance only, including against landing birds', () => {
  const bird = sampleBird(0, 0, 0, 2);
  const neighbor = sampleBird(1, 1, 1.3, -4, STATE.LANDING);
  const farther = sampleBird(2, 1, 4, 8);
  const result = measureForces(bird, [neighbor, farther], 9, createForces());
  assert.ok(result.crossSeparation.x < 0);
  for (const name of ['separation', 'alignment', 'cohesion']) assert.equal(result[name].lengthSq(), 0);
  assert.equal(measureForces(bird, [farther], 9, createForces()).crossSeparation.lengthSq(), 0);
  neighbor.position.copy(bird.position);
  const one = measureForces(bird, [neighbor], 9, createForces()).crossSeparation;
  const two = measureForces(neighbor, [bird], 9, createForces()).crossSeparation;
  assert.equal(one.x, -two.x);
  assert.notEqual(one.x, 0);
});

function runUntil(simulation, predicate, seconds = 12) {
  for (let i = 0; i < seconds / STEP; i++) {
    simulation.step();
    if (predicate()) return;
  }
  assert.fail('Condition did not occur within ' + seconds + ' seconds of simulation time');
}

function setupLanding(kind = 'branch', count = 1) {
  const y = kind === 'branch' ? 6 : terrainHeight(0, 10) + LANDING_HEIGHT;
  const simulation = new Simulation({
    settings: { count0: count, count1: 0, energy: true },
    spots: [{ kind, position: [0, y, 10] }],
  });
  for (const bird of simulation.birds) {
    bird.position.set(bird.id * 10 + 2, 13, 7);
    bird.energy = .2;
    bird.velocity.set(0, 0, 0);
  }
  return simulation;
}

for (const kind of ['branch', 'ground']) {
  test('tired birds settle on ' + kind + ' spots and naturally depart after recovering', () => {
    const simulation = setupLanding(kind);
    const [bird] = simulation.birds;
    const [spot] = simulation.spots;
    runUntil(simulation, () => bird.state === STATE.LANDING);
    assert.equal(spot.owner, bird.id);
    runUntil(simulation, () => bird.state === STATE.RESTING);
    assert.equal(bird.velocity.length(), 0);
    assert.ok(bird.position.equals(spot.position));
    const energyOnLanding = bird.energy;
    simulation.step();
    assert.ok(bird.energy > energyOnLanding);
    runUntil(simulation, () => bird.state === STATE.TAKEOFF);
    assert.ok(bird.energy >= simulation.settings.recovered);
    assert.equal(spot.owner, null);
  });
}

test('startle breaks a landing or rest without replenishing energy and delays the next attempt', () => {
  for (const state of [STATE.LANDING, STATE.RESTING]) {
    const simulation = setupLanding();
    const [bird] = simulation.birds;
    assert.equal(simulation.disturb(bird), false);
    runUntil(simulation, () => bird.state === state);
    const oldEnergy = bird.energy;
    const oldHeight = bird.position.y;
    assert.equal(simulation.disturb(bird), true);
    assert.equal(bird.state, STATE.TAKEOFF);
    assert.equal(bird.energy, oldEnergy);
    assert.equal(simulation.spots[0].owner, null);
    runUntil(simulation, () => bird.state === STATE.FLYING);
    assert.ok(bird.position.y > oldHeight + 2);
    assert.ok(bird.retryAt > simulation.time);
    simulation.step();
    assert.equal(bird.state, STATE.FLYING);
  }
});

test('contested spots have only one owner and the unassigned bird retries', () => {
  const simulation = setupLanding('branch', 2);
  const [first, second] = simulation.birds;
  simulation.step();
  assert.equal(first.state, STATE.SEEKING);
  assert.equal(second.state, STATE.FLYING);
  assert.ok(second.retryAt > simulation.time);
  assert.equal(simulation.spots[0].owner, first.id);
  simulation.takeOff(first, true);
  runUntil(simulation, () => second.state === STATE.SEEKING, 2);
  assert.equal(simulation.spots[0].owner, second.id);
});

test('tuning preserves birds in place and clears reservations for cancelled or removed birds', () => {
  const simulation = setupLanding('ground', 2);
  const [first] = simulation.birds;
  simulation.step();
  simulation.configure('energy', false);
  assert.equal(first.state, STATE.TAKEOFF);
  assert.equal(simulation.spots[0].owner, null);
  simulation.configure('count0', 1);
  assert.deepEqual(simulation.birds, [first]);
  simulation.configure('count1', 1);
  const secondFlock = simulation.birds[1];
  secondFlock.landingSpot = simulation.spots[0];
  secondFlock.landingSpot.owner = secondFlock.id;
  simulation.configure('secondFlock', false);
  assert.deepEqual(simulation.birds, [first]);
  assert.equal(simulation.spots[0].owner, null);
  simulation.configure('tired', .85);
  assert.equal(simulation.settings.recovered, .9);
  simulation.configure('recovered', .1);
  assert.equal(simulation.settings.tired, .05);
});

test('reset clears reservations and replays the same starting state with current settings', () => {
  const simulation = setupLanding();
  const snapshot = () => simulation.birds.map(({ position, velocity, energy, state }) => ({
    position: position.toArray(), velocity: velocity.toArray(), energy, state,
  }));
  const run = () => { for (let i = 0; i < 180; i++) simulation.step(); };
  simulation.step();
  assert.notEqual(simulation.spots[0].owner, null);
  simulation.configure('speed', 1.15);
  simulation.reset(1234);
  assert.equal(simulation.time, 0);
  assert.equal(simulation.spots[0].owner, null);
  assert.equal(simulation.settings.speed, 1.15);
  run();
  const after = snapshot();
  simulation.reset();
  run();
  assert.deepEqual(snapshot(), after);
  simulation.reset(1235);
  run();
  assert.notDeepEqual(snapshot(), after);
});

test('energy starts off and enabling it allows both surface landings, natural takeoff, and cross-flock encounters', () => {
  const simulation = new Simulation();
  assert.equal(simulation.settings.energy, false);
  assert.equal(simulation.settings.secondFlock, true);
  const [bird] = simulation.birds;
  bird.energy = .1;
  simulation.step();
  assert.equal(bird.energy, .1);
  assert.equal(bird.state, STATE.FLYING);
  simulation.reset();
  simulation.configure('energy', true);
  const surfaces = new Set();
  let firstRest = Infinity;
  let naturalTakeoff = false;
  let flocksIntersect = false;
  for (let tick = 0; tick < 60 * 75; tick++) {
    const resting = new Set(simulation.birds.filter((bird) => bird.state === STATE.RESTING));
    simulation.step();
    for (const bird of simulation.birds) {
      const { x, y, z } = bird.position;
      assert.ok(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z));
      assert.ok(Math.abs(x) <= BOUNDS.x && Math.abs(z) <= BOUNDS.z && y <= BOUNDS.ceiling);
      assert.ok(y >= Math.max(WATER, terrainHeight(x, z)));
      assert.ok(bird.energy >= 0 && bird.energy <= 1);
      if (bird.state === STATE.RESTING) {
        firstRest = Math.min(firstRest, simulation.time);
        assert.equal(bird.landingSpot.owner, bird.id);
        surfaces.add(bird.landingSpot.kind);
      }
      if (bird.state === STATE.TAKEOFF && resting.has(bird)) naturalTakeoff = true;
    }
    if (!flocksIntersect && tick % 10 === 0) {
      const airborne = simulation.birds.filter((bird) => bird.state === STATE.FLYING);
      flocksIntersect = airborne.some((bird) =>
        airborne.some((other) => bird.flock !== other.flock && bird.position.distanceToSquared(other.position) < 16));
    }
  }
  assert.deepEqual(surfaces, new Set(['branch', 'ground']));
  assert.ok(firstRest < 30, 'first bird rests within the first 30 simulated seconds');
  assert.equal(naturalTakeoff, true);
  assert.equal(flocksIntersect, true);
  assert.equal(simulation.birds.length, DEFAULT_SETTINGS.count0 + DEFAULT_SETTINGS.count1);
});
