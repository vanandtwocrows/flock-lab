import { Vector3 } from 'three';
import { BOUNDS, WATER, createLandingSpots, seededRandom, terrainHeight } from './habitat.js';

export const STEP = 1 / 60;
export const DEFAULT_SEED = 2411;
export const MAX_FLOCK_SIZE = 150;
export const FLOCKS = [
  { name: 'Swallows', birdName: 'Swallow', color: '#ffab77', speed: 13.0, flap: 9.2, perchBias: 11, size: 0.96 },
  { name: 'Starlings', birdName: 'Starling', color: '#bce6df', speed: 10.3, flap: 6.9, perchBias: 3, size: 1.06 },
];
export const DEFAULT_SETTINGS = {
  count0: 80,
  count1: 50,
  energy: false,
  secondFlock: true,
  separation: 1.55,
  separationDistance: 3.5,
  alignment: 0.52,
  cohesion: 0.58,
  speed: 1,
  radius: 9.5,
  drain: 0.026,
  recovery: 0.12,
  tired: 0.25,
  recovered: 0.8,
  disturbance: 40,
};
export const STATE = {
  FLYING: 'flying',
  SEEKING: 'seekingLanding',
  LANDING: 'landing',
  RESTING: 'resting',
  TAKEOFF: 'takingOff',
};

export const FLIGHT_RULES = {
  crossRadius: 2.05,
  separationScale: 4.6,
  crossWeight: 9,
  separationLimit: 2.5,
  crossLimit: 2,
  accelerationLimit: 32,
  speedLimitScale: 1.25,
  cruiseSpeedScale: 0.8,
};
export const ENERGY_RULES = { minEffort: 0.35, maxEffort: 1.5, baseCost: 0.7, effortCost: 0.3 };
const { crossRadius } = FLIGHT_RULES;
const EPSILON = 1e-6;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

class SpatialGrid {
  cells = new Map();
  size = 1;

  rebuild(birds, size) {
    this.size = size;
    this.cells.clear();
    for (const bird of birds) {
      const key = this.keyFor(bird.position);
      let cell = this.cells.get(key);
      if (!cell) {
        cell = [];
        this.cells.set(key, cell);
      }
      cell.push(bird);
    }
  }

  keyFor(position) {
    const x = Math.floor(position.x / this.size);
    const y = Math.floor(position.y / this.size);
    const z = Math.floor(position.z / this.size);
    return x + 256 * y + 65536 * z;
  }

  neighbors(position, result) {
    result.length = 0;
    const key = this.keyFor(position);
    for (let z = -1; z <= 1; z++) {
      for (let y = -1; y <= 1; y++) {
        for (let x = -1; x <= 1; x++) {
          const cell = this.cells.get(key + x + 256 * y + 65536 * z);
          if (cell) result.push(...cell);
        }
      }
    }
  }
}

export function createForces() {
  return {
    separation: new Vector3(),
    crossSeparation: new Vector3(),
    alignment: new Vector3(),
    cohesion: new Vector3(),
  };
}

// Reads only positions and velocities from the current tick.
export function measureForces(bird, neighbors, radius, result, inspection, separationDistance = DEFAULT_SETTINGS.separationDistance) {
  const { separation, crossSeparation, alignment, cohesion } = result;
  const contributors = inspection?.contributors;
  separation.setScalar(0);
  crossSeparation.setScalar(0);
  alignment.setScalar(0);
  cohesion.setScalar(0);
  let flockmates = 0;
  const origin = bird.position;
  const radiusSquared = radius * radius;
  for (const neighbor of neighbors) {
    if (bird === neighbor) continue;
    const sameFlock = bird.flock === neighbor.flock;
    const differenceX = origin.x - neighbor.position.x;
    const differenceY = origin.y - neighbor.position.y;
    const differenceZ = origin.z - neighbor.position.z;
    const distanceSquared = differenceX ** 2 + differenceY ** 2 + differenceZ ** 2;
    const avoidanceRadius = sameFlock ? separationDistance : crossRadius;
    const avoidanceGroup = sameFlock ? 'separation' : 'cross';
    const avoidsNeighbor = distanceSquared < avoidanceRadius ** 2;
    const inNeighborRadius = distanceSquared <= radiusSquared;
    const followsNeighbor = sameFlock && inNeighborRadius && neighbor.state === STATE.FLYING;
    if (avoidsNeighbor) {
      contributors?.[avoidanceGroup]?.push(neighbor.id);
      const force = sameFlock ? separation : crossSeparation;
      if (distanceSquared < EPSILON) {
        force.x += bird.id < neighbor.id ? -1 : 1;
      } else {
        const distance = Math.sqrt(distanceSquared);
        const factor = (1 - distance / avoidanceRadius) / distance;
        force.x += differenceX * factor;
        force.y += differenceY * factor;
        force.z += differenceZ * factor;
      }
    }
    if (followsNeighbor) {
      contributors?.flockmates?.push(neighbor.id);
      alignment.add(neighbor.velocity);
      cohesion.add(neighbor.position);
      flockmates++;
    }
    if (contributors && inNeighborRadius
      && ((avoidsNeighbor && contributors[avoidanceGroup]) || (followsNeighbor && contributors.flockmates))) {
      inspection.velocityNeighbors.push(neighbor);
    }
  }
  if (flockmates > 0) {
    alignment.divideScalar(flockmates).sub(bird.velocity);
    cohesion.divideScalar(flockmates).sub(origin);
  }
  separation.clampLength(0, FLIGHT_RULES.separationLimit);
  crossSeparation.clampLength(0, FLIGHT_RULES.crossLimit);
  return result;
}

function makeBird(id, flock, random, time) {
  const side = flock === 0 ? -1 : 1;
  const angle = (random() - 0.5) * 1.2;
  const speed = FLOCKS[flock].speed * (0.7 + random() * 0.29);
  const heading = new Vector3(-side * Math.cos(angle), 0, Math.sin(angle));
  return {
    id,
    flock,
    position: new Vector3(side * (12 + random() * 19), 9 + random() * 13, side * (2 + random() * 4) + (random() - 0.5) * 14),
    velocity: heading.clone().multiplyScalar(speed),
    acceleration: new Vector3(),
    heading: heading.clone(),
    phase: random() * Math.PI * 2,
    energy: 0.39 + random() * 0.61,
    fatigue: 0.63 + random() * 0.77,
    recovery: 0.8 + random() * 0.44,
    state: STATE.FLYING,
    stateTime: time,
    retryAt: time,
    landingSpot: null,
  };
}

export class Simulation {
  constructor({ seed = DEFAULT_SEED, settings = {}, spots = createLandingSpots() } = {}) {
    this.settings = { ...DEFAULT_SETTINGS, ...settings };
    this.tidyThresholds();
    this.spots = spots.map(({ kind, position }) => ({
      kind,
      position: new Vector3(...position),
      owner: null,
    }));
    this.grid = new SpatialGrid();
    this.neighbors = [];
    this.forces = createForces();
    this.desired = new Vector3();
    this.reset(seed);
  }

  reset(seed = this.seed) {
    this.seed = seed >>> 0;
    this.birds = [];
    this.time = 0;
    this.nextId = 0;
    this.random = [seededRandom(this.seed), seededRandom(this.seed ^ 0x9e3779b9)];
    for (const spot of this.spots) spot.owner = null;
    this.syncPopulation();
  }

  tidyThresholds(changed = 'tired') {
    const settings = this.settings;
    settings.tired = clamp(settings.tired, 0.05, 0.85);
    settings.recovered = clamp(settings.recovered, 0.1, 1);
    if (changed === 'recovered') settings.tired = Math.min(settings.tired, settings.recovered - 0.05);
    else settings.recovered = Math.max(settings.recovered, settings.tired + 0.05);
    settings.tired = Math.round(settings.tired * 100) / 100;
    settings.recovered = Math.round(settings.recovered * 100) / 100;
  }

  configure(name, value) {
    this.settings[name] = value;
    if (name === 'tired' || name === 'recovered') this.tidyThresholds(name);
    if (name === 'count0' || name === 'count1' || name === 'secondFlock') this.syncPopulation();
    if (name === 'energy' && !value) {
      for (const bird of this.birds) {
        if (bird.state === STATE.SEEKING || bird.state === STATE.LANDING || bird.state === STATE.RESTING) {
          this.takeOff(bird);
        }
      }
    }
  }

  syncPopulation() {
    for (let flock = 0; flock < FLOCKS.length; flock++) {
      const desired = flock === 1 && !this.settings.secondFlock ? 0 : this.settings['count' + flock];
      const existing = this.birds.filter((bird) => bird.flock === flock);
      const removed = new Set(existing.slice(desired));
      for (const bird of removed) this.releaseSpot(bird);
      if (removed.size) this.birds = this.birds.filter((bird) => !removed.has(bird));
      for (let i = existing.length; i < desired; i++) {
        this.birds.push(makeBird(this.nextId++, flock, this.random[flock], this.time));
      }
    }
  }

  changeState(bird, state) {
    bird.state = state;
    bird.stateTime = this.time;
  }

  releaseSpot(bird) {
    if (bird.landingSpot?.owner === bird.id) bird.landingSpot.owner = null;
    bird.landingSpot = null;
  }

  findSpot(bird) {
    let best = null;
    let bestScore = Infinity;
    for (const spot of this.spots) {
      if (spot.owner !== null) continue;
      const score = bird.position.distanceTo(spot.position) - (spot.kind === 'branch' ? FLOCKS[bird.flock].perchBias : 0);
      if (score < bestScore) {
        bestScore = score;
        best = spot;
      }
    }
    return best;
  }

  takeOff(bird, startled = false) {
    this.releaseSpot(bird);
    this.changeState(bird, STATE.TAKEOFF);
    bird.retryAt = this.time + (startled ? 4.6 : 2.5);
    bird.velocity.copy(bird.heading).multiplyScalar(startled ? 5.7 : 3.8);
    bird.velocity.y = startled ? 7.3 : 4.5;
  }

  disturb(bird) {
    if (!this.settings.energy || (bird.state !== STATE.LANDING && bird.state !== STATE.RESTING)) return false;
    this.takeOff(bird, true);
    return true;
  }

  updateState(bird, inspection) {
    const { state, energy } = bird;
    const age = this.time - bird.stateTime;
    if (state === STATE.TAKEOFF && age >= 1.28) this.changeState(bird, STATE.FLYING);
    if (!this.settings.energy) return;
    if (state === STATE.RESTING) {
      const change = this.settings.recovery * bird.recovery * STEP;
      bird.energy = Math.min(1, energy + change);
      if (inspection) inspection.energy = {
        before: energy, after: bird.energy, recovery: change / STEP, threshold: this.settings.recovered,
      };
      if (bird.energy >= this.settings.recovered) this.takeOff(bird);
      return;
    }
    const effort = clamp(bird.velocity.length() / FLOCKS[bird.flock].speed, ENERGY_RULES.minEffort, ENERGY_RULES.maxEffort);
    const change = this.settings.drain * bird.fatigue * (ENERGY_RULES.baseCost + ENERGY_RULES.effortCost * effort) * STEP;
    bird.energy = Math.max(0, energy - change);
    if (inspection) inspection.energy = { before: energy, after: bird.energy, drain: change / STEP };
    if (state === STATE.FLYING && bird.energy <= this.settings.tired && this.time >= bird.retryAt) {
      const spot = this.findSpot(bird);
      if (spot) {
        spot.owner = bird.id;
        bird.landingSpot = spot;
        this.changeState(bird, STATE.SEEKING);
      } else {
        bird.retryAt = this.time + 0.65;
      }
    }
    if ((state === STATE.SEEKING && age > 15) || (state === STATE.LANDING && age > 9)) {
      this.takeOff(bird);
    }
  }

  steer(bird, inspection) {
    const { position, velocity, state, acceleration } = bird;
    const { separationDistance, radius } = this.settings;
    acceleration.setScalar(0);
    const flying = state === STATE.FLYING;
    if (inspection) {
      const { separation, alignment, cohesion } = this.settings;
      inspection.state = state;
      inspection.positionBefore = position.clone();
      inspection.velocityBefore = velocity.clone();
      inspection.weights = { separation, alignment, cohesion };
      inspection.distances = { separation: separationDistance, flockmates: radius };
      inspection.radii = {
        flockmates: flying && (alignment !== 0 || cohesion !== 0) ? radius : 0,
        separation: state !== STATE.RESTING && separation !== 0 ? separationDistance : 0,
        cross: state !== STATE.RESTING ? crossRadius : 0,
      };
      inspection.contributors = Object.fromEntries(Object.keys(inspection.radii).map((key) => [
        key, inspection.radii[key] > 0 ? [] : null,
      ]));
      inspection.terms = {};
    }
    if (state === STATE.RESTING) return;
    this.grid.neighbors(position, this.neighbors);
    const { separation, crossSeparation, alignment, cohesion } = measureForces(
      bird, this.neighbors, radius, this.forces, inspection, separationDistance,
    );
    const speed = FLOCKS[bird.flock].speed * this.settings.speed;
    const desired = this.desired;
    let gain;
    if (flying) {
      const drift = bird.phase + this.time * 0.32;
      desired.copy(bird.heading).multiplyScalar(speed * FLIGHT_RULES.cruiseSpeedScale);
      desired.y = Math.cos(drift) * 1.4;
      gain = 0.85;
      acceleration.copy(desired).sub(velocity).multiplyScalar(gain);
      acceleration.x += Math.cos(drift * 0.71) * 1.1;
      acceleration.z += Math.sin(drift * 0.84) * 1.1;
      acceleration.y += ((bird.flock === 0 ? 15 : 18) - position.y) * 0.27;
    } else if (state === STATE.TAKEOFF) {
      desired.copy(bird.heading).multiplyScalar(speed * 0.65);
      desired.y = 4.3;
      gain = 2;
      acceleration.copy(desired).sub(velocity).multiplyScalar(gain);
    } else {
      const spot = bird.landingSpot.position;
      desired.copy(spot);
      if (state === STATE.SEEKING) desired.y += 4;
      if (inspection) inspection.target = { position: desired.clone(), kind: bird.landingSpot.kind };
      desired.sub(position);
      const landing = state === STATE.LANDING;
      desired.multiplyScalar(landing ? 1.28 : 1.12).clampLength(0, landing ? 4.4 : speed * 0.85);
      gain = landing ? 4.9 : 3.0;
      acceleration.copy(desired).sub(velocity).multiplyScalar(gain);
    }
    if (inspection) {
      inspection.terms.base = acceleration.clone();
      inspection.base = { gain, targetVelocity: desired.clone() };
    }
    if (flying) {
      acceleration.addScaledVector(alignment, this.settings.alignment);
      acceleration.addScaledVector(cohesion, this.settings.cohesion);
    }
    const separationWeight = this.settings.separation * FLIGHT_RULES.separationScale;
    acceleration.addScaledVector(separation, separationWeight);
    acceleration.addScaledVector(crossSeparation, FLIGHT_RULES.crossWeight);
    const edge = (value, limit) => Math.sign(value) * Math.max(0, Math.abs(value) - limit) * 1.45;
    const boundaryX = edge(position.x, BOUNDS.x - 14);
    const boundaryZ = edge(position.z, BOUNDS.z - 12);
    const boundaryY = Math.max(0, position.y - (BOUNDS.ceiling - 8)) * 1.55;
    acceleration.x -= boundaryX;
    acceleration.z -= boundaryZ;
    acceleration.y -= boundaryY;
    let clearance = 0;
    if (flying) {
      const lookAhead = this.surfaceAt(position.x + velocity.x * 0.6, position.z + velocity.z * 0.6);
      clearance = Math.max(0, lookAhead + 5 - position.y) * 3;
      acceleration.y += clearance;
    }
    if (inspection) {
      inspection.ruleVectors = { separation: separation.clone() };
      if (flying) {
        inspection.ruleVectors.alignment = alignment.clone();
        inspection.ruleVectors.cohesion = cohesion.clone();
        inspection.terms.alignment = alignment.clone().multiplyScalar(this.settings.alignment);
        inspection.terms.cohesion = cohesion.clone().multiplyScalar(this.settings.cohesion);
      }
      inspection.terms.separation = separation.clone().multiplyScalar(separationWeight);
      inspection.terms.cross = crossSeparation.clone().multiplyScalar(FLIGHT_RULES.crossWeight);
      inspection.terms.boundary = new Vector3(-boundaryX, -boundaryY, -boundaryZ);
      if (flying) inspection.terms.clearance = new Vector3(0, clearance, 0);
      inspection.uncappedAcceleration = acceleration.clone();
    }
    acceleration.clampLength(0, FLIGHT_RULES.accelerationLimit);
  }

  surfaceAt(x, z) {
    return Math.max(WATER, terrainHeight(x, z));
  }

  move(bird, inspection) {
    const { position, velocity, state } = bird;
    if (state === STATE.RESTING) return;
    const speedLimit = FLOCKS[bird.flock].speed * this.settings.speed * FLIGHT_RULES.speedLimitScale;
    velocity.addScaledVector(bird.acceleration, STEP);
    if (inspection) {
      inspection.speedLimit = speedLimit;
      inspection.speedCapped = velocity.lengthSq() > speedLimit ** 2;
    }
    velocity.clampLength(0, speedLimit);
    position.addScaledVector(velocity, STEP);
    if (inspection) {
      inspection.integratedVelocity = velocity.clone();
      inspection.integratedPosition = position.clone();
    }
    const floor = this.surfaceAt(position.x, position.z) + (state === STATE.FLYING ? 1.8 : 0.25);
    if (position.y < floor) {
      inspection?.corrections.push('Surface clearance');
      position.y = floor;
      velocity.y = Math.max(0, velocity.y);
    }
    if (position.y > BOUNDS.ceiling) {
      inspection?.corrections.push('Ceiling');
      position.y = BOUNDS.ceiling;
      velocity.y = Math.min(0, velocity.y);
    }
    for (const axis of ['x', 'z']) {
      if (Math.abs(position[axis]) > BOUNDS[axis]) {
        inspection?.corrections.push(axis.toUpperCase() + ' boundary');
        position[axis] = Math.sign(position[axis]) * BOUNDS[axis];
        velocity[axis] *= -0.5;
      }
    }
    const horizontalSpeed = Math.hypot(velocity.x, velocity.z);
    if (horizontalSpeed > 0.65) {
      bird.heading.x += (velocity.x / horizontalSpeed - bird.heading.x) * 0.19;
      bird.heading.z += (velocity.z / horizontalSpeed - bird.heading.z) * 0.19;
      bird.heading.normalize();
    }
    if (state === STATE.SEEKING) {
      const target = bird.landingSpot.position;
      if (Math.hypot(position.x - target.x, position.y - target.y - 4, position.z - target.z) < 0.8) {
        this.changeState(bird, STATE.LANDING);
      }
    } else if (state === STATE.LANDING && position.distanceTo(bird.landingSpot.position) < 0.32 && velocity.length() < 1.4) {
      inspection?.corrections.push('Settled onto landing spot');
      position.copy(bird.landingSpot.position);
      velocity.setScalar(0);
      this.changeState(bird, STATE.RESTING);
    }
  }

  step(inspectedBirdId) {
    this.time += STEP;
    const selected = inspectedBirdId == null ? null : this.birds.find((bird) => bird.id === inspectedBirdId);
    const inspection = selected ? { time: this.time, corrections: [], velocityNeighbors: [] } : null;
    for (const bird of this.birds) this.updateState(bird, bird === selected ? inspection : null);
    this.grid.rebuild(this.birds, Math.max(this.settings.radius, this.settings.separationDistance, crossRadius));
    for (const bird of this.birds) this.steer(bird, bird === selected ? inspection : null);
    for (const bird of this.birds) this.move(bird, bird === selected ? inspection : null);
    if (!inspection) return null;
    inspection.acceleration = selected.acceleration.clone();
    inspection.velocity = selected.velocity.clone();
    inspection.position = selected.position.clone();
    inspection.stateAfter = selected.state;
    inspection.velocityNeighbors = inspection.velocityNeighbors.map(({ id, position, velocity }) => ({
      id, position: position.clone(), velocity: velocity.clone(),
    }));
    return inspection;
  }

  counts() {
    const counts = FLOCKS.map(() => ({ flying: 0, landing: 0, resting: 0 }));
    for (const bird of this.birds) {
      const count = counts[bird.flock];
      if (bird.state === STATE.RESTING) count.resting++;
      else if (bird.state === STATE.SEEKING || bird.state === STATE.LANDING) count.landing++;
      else count.flying++;
    }
    return counts;
  }
}
