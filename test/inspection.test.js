import assert from 'node:assert/strict';
import test from 'node:test';
import { Matrix4, PerspectiveCamera, Quaternion, Scene, Vector3 } from 'three';
import { FlightTrail, TRAIL_SECONDS, steeringEquation, trailOpacity } from '../src/inspection.js';
import { InspectionView } from '../src/inspection-view.js';
import { FLIGHT_RULES, Simulation, STATE, STEP } from '../src/simulation.js';

function checkEquation(tick) {
  const equation = steeringEquation(tick);
  const total = equation.terms.reduce((sum, { value, coefficient }) => sum.addScaledVector(value, coefficient), new Vector3());
  assert.ok(total.distanceTo(tick.uncappedAcceleration) < 1e-12);
  assert.ok(total.clampLength(0, FLIGHT_RULES.accelerationLimit).distanceTo(equation.result) < 1e-12);
  return equation;
}

test('inspection records the exact forces, contributors and motion constraints of one tick', () => {
  const simulation = new Simulation({
    settings: { count0: 4, count1: 2, energy: false, alignment: 2, radius: 8 },
  });
  const [selected, close, far, resting, other, outside] = simulation.birds;
  selected.position.set(0, 15, 0);
  selected.velocity.set(20, 0, 0);
  close.position.set(1, 15, 0);
  far.position.set(5, 15, 0);
  close.velocity.set(50, 0, 0);
  far.velocity.set(50, 0, 0);
  resting.position.set(-2, 15, 0);
  resting.state = STATE.RESTING;
  other.position.set(1.4, 15, 0);
  outside.position.set(2.06, 15, 0);
  const tick = simulation.step(selected.id);

  assert.deepEqual(tick.contributors.flockmates.sort(), [close.id, far.id]);
  assert.deepEqual(tick.contributors.separation.sort(), [close.id, resting.id]);
  assert.deepEqual(tick.contributors.cross, [other.id]);
  assert.deepEqual(tick.radii, { flockmates: 8, separation: 3.5, cross: 2.05 });
  assert.ok(tick.terms.alignment.equals(new Vector3(60, 0, 0)));
  const sum = Object.values(tick.terms).reduce((total, term) => total.add(term), new Vector3());
  assert.ok(sum.distanceTo(tick.uncappedAcceleration) < 1e-12);
  assert.ok(sum.length() > FLIGHT_RULES.accelerationLimit);
  assert.ok(sum.clampLength(0, FLIGHT_RULES.accelerationLimit).distanceTo(tick.acceleration) < 1e-12);
  assert.ok(tick.acceleration.equals(selected.acceleration));
  assert.equal(tick.speedCapped, true);
  assert.deepEqual(tick.corrections, []);
  assert.ok(tick.velocity.equals(selected.velocity));
  assert.ok(tick.positionBefore.clone().addScaledVector(tick.velocity, STEP).equals(tick.position));
  const equation = checkEquation(tick);
  assert.deepEqual(equation.terms.map(({ key }) => key), ['separation', 'alignment', 'cohesion', 'other']);
  assert.ok(equation.terms.find(({ key }) => key === 'alignment').value.equals(new Vector3(30, 0, 0)));
  assert.ok(equation.uncappedMagnitude > FLIGHT_RULES.accelerationLimit);

  simulation.configure('alignment', 0);
  simulation.configure('cohesion', 0);
  simulation.configure('separation', 0);
  const isolatedTick = simulation.step(selected.id);
  assert.equal(isolatedTick.radii.flockmates, 0);
  assert.equal(isolatedTick.contributors.flockmates, null);
  assert.equal(isolatedTick.contributors.separation, null);
  assert.equal(isolatedTick.radii.cross, 2.05);
  const disabledTerms = checkEquation(isolatedTick).terms;
  assert.equal(disabledTerms[0].coefficient, 0);
  assert.ok(disabledTerms[0].value.lengthSq() > 0);
});

test('resting birds report recovery with no active steering and ground corrections are recorded', () => {
  const simulation = new Simulation({ settings: { count0: 1, count1: 0, energy: true } });
  const [bird] = simulation.birds;
  bird.state = STATE.RESTING;
  bird.velocity.setScalar(0);
  bird.energy = .25;
  const resting = simulation.step(bird.id);
  assert.deepEqual(resting.terms, {});
  assert.deepEqual(resting.radii, { flockmates: 0, separation: 0, cross: 0 });
  assert.equal(resting.velocity.lengthSq(), 0);
  assert.equal(resting.energy.threshold, .8);
  assert.equal(resting.energy.before, .25);
  assert.equal(resting.energy.after, bird.energy);
  assert.ok(resting.energy.recovery > 0);
  assert.equal(steeringEquation(resting), null);

  bird.state = STATE.FLYING;
  bird.energy = 1;
  bird.position.y = -1;
  const corrected = simulation.step(bird.id);
  assert.deepEqual(corrected.corrections, ['Surface clearance']);
  assert.ok(corrected.integratedPosition.y < corrected.position.y);
});

test('approach inspection shows the actual landing target and active avoidance rules', () => {
  const simulation = new Simulation({
    settings: { count0: 1, count1: 0, energy: true },
    spots: [{ kind: 'branch', position: [0, 7, 0] }],
  });
  const [bird] = simulation.birds;
  bird.energy = .1;
  const tick = simulation.step(bird.id);
  assert.equal(tick.state, STATE.SEEKING);
  assert.equal(tick.radii.flockmates, 0);
  assert.equal(tick.terms.alignment, undefined);
  assert.equal(tick.terms.cohesion, undefined);
  assert.deepEqual(tick.target.position.toArray(), [0, 11, 0]);
  assert.equal(tick.target.kind, 'branch');
  assert.equal(checkEquation(tick).terms[0].label, 'Approach steering');

  bird.state = STATE.LANDING;
  const landing = checkEquation(simulation.step(bird.id));
  assert.equal(landing.terms[0].coefficient, 4.9);
  assert.equal(landing.terms[0].label, 'Landing steering');
  assert.equal(simulation.disturb(bird), true);
  const takeoff = checkEquation(simulation.step(bird.id));
  assert.deepEqual(takeoff.terms.map(({ label }) => label), ['Climb steering', 'Separation', 'Other steering']);
  assert.equal(takeoff.terms[0].coefficient, 2);
});

test('separation distance changes the same-flock force beyond the neighbor radius without changing blue-arrow eligibility', () => {
  function tickAtDistance(distance) {
    const simulation = new Simulation({ settings: { count0: 3, count1: 2, energy: false, radius: 3 } });
    simulation.configure('separationDistance', distance);
    const [bird, close, far, otherClose, otherFar] = simulation.birds;
    bird.position.set(-.125, 15, 0);
    close.position.set(.875, 15, 0);
    far.position.set(6.875, 15, 0);
    otherClose.position.set(1.625, 15, 0);
    otherFar.position.set(2.125, 15, 0);
    return simulation.step(bird.id);
  }

  const standard = tickAtDistance(3.5);
  const wide = tickAtDistance(8);
  const narrow = tickAtDistance(1);
  assert.deepEqual(wide.distances, { separation: 8, flockmates: 3 });
  assert.equal(wide.radii.separation, 8);
  assert.deepEqual(standard.contributors.separation, [1]);
  assert.deepEqual(wide.contributors.separation, [1, 2]);
  assert.deepEqual(narrow.contributors.separation, []);
  assert.equal(wide.ruleVectors.separation.x, -1);
  assert.ok(standard.ruleVectors.separation.x > wide.ruleVectors.separation.x);
  assert.equal(narrow.ruleVectors.separation.lengthSq(), 0);
  for (const tick of [standard, wide, narrow]) {
    assert.deepEqual(tick.contributors.cross, [3]);
    assert.deepEqual(tick.contributors.flockmates, [1]);
    assert.deepEqual(tick.velocityNeighbors.map(({ id }) => id), [1, 3]);
    assert.ok(tick.terms.cross.equals(standard.terms.cross));
    checkEquation(tick);
  }
});

test('neighbor velocity snapshots include only contributors inside the adjustable radius', () => {
  const simulation = new Simulation({ settings: { count0: 4, count1: 2, energy: false, radius: 3 } });
  const [bird, boundary, outside, resting, cross, unrelated] = simulation.birds;
  bird.position.set(0, 15, 0);
  boundary.position.set(3, 15, 0);
  outside.position.set(3.25, 15, 0);
  resting.position.set(-2, 15, 0);
  resting.state = STATE.RESTING;
  resting.velocity.setScalar(0);
  cross.position.set(1, 15, 0);
  unrelated.position.set(-2.5, 15, 0);
  const tick = simulation.step(bird.id);
  assert.ok(tick.contributors.separation.includes(outside.id));
  const expected = [boundary, resting, cross];
  assert.deepEqual(tick.velocityNeighbors.map(({ id }) => id).sort(), expected.map(({ id }) => id));
  for (const neighbor of expected) {
    const snapshot = tick.velocityNeighbors.find(({ id }) => id === neighbor.id);
    assert.ok(snapshot.position.equals(neighbor.position));
    assert.ok(snapshot.velocity.equals(neighbor.velocity));
    assert.notEqual(snapshot.velocity, neighbor.velocity);
  }
});

test('dense flocks draw all moving contributors on the selected bird’s velocity scale', () => {
  const simulation = new Simulation({ settings: { count0: 150, count1: 150, energy: false } });
  const [bird, stationary] = simulation.birds;
  bird.position.set(0, 15, 0);
  for (const other of simulation.birds.slice(1)) {
    other.position.set(1 + other.id / 400, 15, 0);
  }
  stationary.state = STATE.RESTING;
  stationary.velocity.setScalar(0);
  const tick = simulation.step(bird.id);
  assert.equal(tick.velocityNeighbors.length, 299);
  const view = new InspectionView(new Scene(), new PerspectiveCamera());
  const inspection = { bird, tick, trail: [], showNeighborVelocities: true };
  view.draw(simulation.birds, tick.time, inspection);
  const { shafts, heads } = view.neighborArrows;
  assert.equal(view.neighbors.count, 299);
  assert.equal(heads.count, 298);
  assert.equal(shafts.geometry.drawRange.count, 298 * 2);

  const sample = tick.velocityNeighbors.find(({ velocity }) => velocity.lengthSq() > 0);
  const matrix = new Matrix4();
  const end = new Vector3();
  const rotation = new Quaternion();
  heads.getMatrixAt(0, matrix);
  matrix.decompose(end, rotation, new Vector3());
  const expectedTip = sample.position.clone().addScaledVector(sample.velocity, .75);
  assert.ok(end.distanceTo(expectedTip) < 1e-5);
  assert.ok(new Vector3(0, 1, 0).applyQuaternion(rotation).distanceTo(sample.velocity.clone().normalize()) < 1e-5);
  assert.ok(new Vector3().fromBufferAttribute(shafts.geometry.attributes.position, 0).distanceTo(sample.position) < 1e-5);

  const previous = matrix.clone();
  simulation.birds.find(({ id }) => id === sample.id).velocity.setScalar(0);
  view.draw(simulation.birds, tick.time, inspection);
  heads.getMatrixAt(0, matrix);
  assert.ok(matrix.equals(previous));

  view.draw(simulation.birds, tick.time, { ...inspection, showNeighborVelocities: false });
  assert.equal(heads.visible, false);
  assert.equal(view.neighbors.count, 299);
  view.draw(simulation.birds, tick.time);
  assert.equal(view.group.visible, false);
  assert.equal(heads.count, 0);
});

test('recording inspection is observational over a seeded run', () => {
  const normal = new Simulation({ settings: { energy: true } });
  const inspected = new Simulation({ settings: { energy: true } });
  for (let i = 0; i < 60 * 28; i++) {
    normal.step();
    inspected.step(i % inspected.birds.length);
  }
  assert.deepEqual(inspected.birds, normal.birds);
  assert.deepEqual(inspected.spots, normal.spots);
});

test('the rendered trail starts at selection and only shows the latest 12 simulated seconds', () => {
  const trail = new FlightTrail();
  const position = new Vector3(2, 4, 6);
  const startedAt = 25;
  trail.reset(position, startedAt);
  assert.deepEqual(trail.points[0].position.toArray(), [2, 4, 6]);
  assert.equal(trail.points[0].time, startedAt);
  for (let tick = 1; tick <= 60 * 16; tick++) {
    position.x += 0.1;
    trail.sample(position, startedAt + tick / 60);
  }
  const time = startedAt + 16;
  const oldest = trail.points[0];
  const newest = trail.points.at(-1);
  assert.ok(oldest.time > time - TRAIL_SECONDS);
  assert.ok(trail.points.length <= 121);
  assert.equal(trailOpacity(startedAt, time), 0);
  assert.ok(trailOpacity(oldest.time, time) < trailOpacity(newest.time, time));

  const inspectionView = new InspectionView(new Scene(), new PerspectiveCamera());
  inspectionView.drawTrail(trail.points, position, time);
  const geometry = inspectionView.trail.geometry;
  const opacities = Array.from(geometry.attributes.pointAlpha.array);
  assert.equal(geometry.drawRange.count, trail.points.length + 1);
  assert.equal(opacities[trail.points.length], 1);
  inspectionView.drawTrail(trail.points, position, time);
  assert.deepEqual(Array.from(geometry.attributes.pointAlpha.array), opacities);
  trail.reset();
  inspectionView.drawTrail(trail.points, position, time);
  assert.equal(inspectionView.trail.visible, false);
});
