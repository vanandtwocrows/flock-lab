import { FLIGHT_RULES, FLOCKS, STATE } from './simulation.js';

export const TRAIL_SECONDS = 12;
const TRAIL_SAMPLE_INTERVAL = 0.1;

export class FlightTrail {
  points = [];

  reset(position, time) {
    this.points = position ? [{ position: position.clone(), time }] : [];
  }

  sample(position, time) {
    while (this.points.length && this.points[0].time <= time - TRAIL_SECONDS) this.points.shift();
    const last = this.points.at(-1);
    if (!last || time - last.time >= TRAIL_SAMPLE_INTERVAL - 1e-9) {
      this.points.push({ position: position.clone(), time });
    }
  }
}

export function trailOpacity(sampleTime, time) {
  return Math.max(0, Math.min(1, 1 - (time - sampleTime) / TRAIL_SECONDS));
}

export function birdLabel(bird) {
  return FLOCKS[bird.flock].birdName + ' #' + (bird.id + 1);
}

const states = {
  [STATE.FLYING]: 'Flying',
  [STATE.SEEKING]: 'Seeking a landing spot',
  [STATE.LANDING]: 'Landing',
  [STATE.RESTING]: 'Resting',
  [STATE.TAKEOFF]: 'Taking off',
};
const number = (value) => (Math.abs(value) < 0.005 ? 0 : value).toFixed(2);
const vector = (value) => '(' + [value.x, value.y, value.z].map(number).join(', ') + ')';
const energyPercent = (value) => number(value * 100) + '%';
const limit = FLIGHT_RULES.accelerationLimit;
const cap = 'cap' + String(limit).replace(/\d/g, (digit) => '₀₁₂₃₄₅₆₇₈₉'[digit]);
const baseLabels = {
  [STATE.SEEKING]: 'Approach steering',
  [STATE.LANDING]: 'Landing steering',
  [STATE.TAKEOFF]: 'Climb steering',
};
const termKeys = ['base', 'separation', 'alignment', 'cohesion', 'other'];

export function steeringEquation(tick) {
  if (tick.state === STATE.RESTING) return null;
  const { weights, ruleVectors } = tick;
  const flying = tick.state === STATE.FLYING;
  const separationScale = FLIGHT_RULES.separationScale;
  const terms = [];
  const other = tick.terms.cross.clone().add(tick.terms.boundary);
  if (flying) {
    other.add(tick.terms.base).add(tick.terms.clearance);
  } else {
    const { gain, targetVelocity } = tick.base;
    terms.push({
      key: 'base', label: baseLabels[tick.state], coefficient: gain, factor: String(gain),
      value: targetVelocity.clone().sub(tick.velocityBefore),
    });
  }
  terms.push({
    key: 'separation', label: 'Separation', coefficient: separationScale * weights.separation,
    factor: '(' + separationScale + ' × ' + number(weights.separation) + ')', value: ruleVectors.separation,
  });
  if (flying) {
    terms.push(
      { key: 'alignment', label: 'Alignment', coefficient: weights.alignment, factor: number(weights.alignment), value: ruleVectors.alignment },
      { key: 'cohesion', label: 'Cohesion', coefficient: weights.cohesion, factor: number(weights.cohesion), value: ruleVectors.cohesion },
    );
  }
  terms.push({ key: 'other', label: 'Other steering', coefficient: 1, value: other });
  const separation = '(' + separationScale + ' × wₛ) S(rₛ)';
  const body = flying ? separation + ' + wₐ A(rₙ) + w꜀ C(rₙ)' : 'k(vₜ − v₀) + ' + separation;
  return {
    symbolic: 'a = ' + cap + '(' + body + ' + O)',
    terms,
    result: tick.acceleration,
    uncappedMagnitude: tick.uncappedAcceleration.length(),
  };
}

function element(tag, className) {
  const node = document.createElement(tag);
  node.className = className;
  return node;
}

function setText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

function createColumn(parent) {
  const column = element('span', 'column-vector');
  column.setAttribute('role', 'math');
  const axes = ['x', 'y', 'z'];
  const components = axes.map(() => element('span', 'vector-component'));
  column.append(...components);
  parent.append(column);
  return (value) => {
    const labels = axes.map((axis, index) => {
      const text = number(value[axis]).replace('-', '−');
      setText(components[index], text);
      return axis + ' ' + text;
    });
    const label = labels.join(', ');
    if (column.getAttribute('aria-label') !== label) column.setAttribute('aria-label', label);
  };
}

function createTerm(parent, key) {
  const node = element('div', 'equation-term');
  node.dataset.equationTerm = key;
  const label = element('span', 'equation-term-label');
  const values = element('div', 'equation-term-values');
  const operator = element('span', 'equation-operator');
  const factor = element('span', 'equation-factor');
  const setColumn = createColumn(values);
  values.prepend(operator, factor);
  node.append(label, values);
  parent.append(node);
  return { node, label, operator, factor, setColumn };
}

export class InspectionReadout {
  constructor(panel) {
    this.panel = panel;
    this.fields = Object.fromEntries([...panel.querySelectorAll('[data-inspect]')].map((node) => [
      node.dataset.inspect, node,
    ]));
    this.equationTerms = Object.fromEntries(termKeys.map((key) => [key, createTerm(this.fields.equationTerms, key)]));
    this.setResult = createColumn(this.fields.result);
    this.zoneRows = Object.fromEntries([...panel.querySelectorAll('[data-zone]')].map((row) => [
      row.dataset.zone, { row, value: row.querySelector('dd') },
    ]));
    this.fields.math.addEventListener('toggle', () => {
      if (this.fields.math.open && this.tick) this.updateMath(this.tick, this.paused);
    });
  }

  set(name, value) {
    setText(this.fields[name], value);
  }

  show(bird) {
    this.panel.hidden = false;
    this.set('name', birdLabel(bird));
    this.set('state', states[bird.state]);
    this.set('speed', number(bird.velocity.length()));
    this.fields.math.open = false;
    this.fields.content.hidden = true;
  }

  hide() {
    this.panel.hidden = true;
    this.tick = null;
  }

  update(tick, paused) {
    if (!tick) return;
    this.tick = tick;
    this.paused = paused;
    this.fields.content.hidden = false;
    this.set('state', states[tick.stateAfter]);
    this.set('speed', number(tick.velocity.length()));
    const landing = tick.target && tick.stateAfter !== STATE.RESTING;
    this.fields.target.hidden = !landing;
    if (landing) this.set('target', (tick.stateAfter === STATE.SEEKING ? 'Approaching ' : 'Landing on ')
      + (tick.target.kind === 'branch' ? 'a branch' : 'the ground'));

    for (const [key, { row, value }] of Object.entries(this.zoneRows)) {
      const radius = tick.radii[key];
      row.hidden = !radius;
      if (radius) {
        const count = tick.contributors[key].length;
        const text = radius + ' m · ' + count + (count === 1 ? ' bird' : ' birds');
        if (value.textContent !== text) value.textContent = text;
      }
    }

    if (this.fields.math.open) this.updateMath(tick, paused);
  }

  updateMath(tick, paused) {
    this.set('status', (paused ? 'Last applied tick' : 'Live tick') + ' · ' + number(tick.time) + ' s');
    this.fields.paused.hidden = !paused;
    const equation = steeringEquation(tick);
    const recovery = !equation && tick.energy?.recovery !== undefined;
    this.fields.numeric.hidden = !equation;
    this.fields.recovery.hidden = !recovery;
    this.fields.definitions.hidden = !equation;
    this.fields.radii.hidden = !equation;
    this.fields.more.hidden = !equation;
    this.setResult(equation?.result ?? tick.acceleration);
    const capped = equation && equation.uncappedMagnitude > limit;
    this.fields.capStatus.hidden = !capped;
    if (capped) this.set('capStatus', 'Acceleration limited from ' + number(equation.uncappedMagnitude) + ' to ' + limit + ' m/s².');
    if (!equation) {
      this.set('equation', recovery ? 'E₁ = min(100%, E₀ + R × Δt)' : 'a = zero vector');
      if (recovery) {
        const { before, after, recovery: rate, threshold } = tick.energy;
        this.set('recoveryEquation', 'E₁ = min(100%, ' + energyPercent(before) + ' + ' + number(rate * 100)
          + ' pp/s × 1/60 s) ≈ ' + energyPercent(after));
        this.set('recoveryDefinition', 'R is the bird’s recovery rate in percentage points per second. Δt is one tick.'
          + ' Natural takeoff at ' + energyPercent(threshold) + '.');
      }
      return;
    }

    this.set('equation', equation.symbolic);
    this.set('numericLead', 'a = ' + cap + '(');
    const activeTerms = new Set(equation.terms.map(({ key }) => key));
    for (const key of termKeys) this.equationTerms[key].node.hidden = !activeTerms.has(key);
    for (const [index, term] of equation.terms.entries()) {
      const nodes = this.equationTerms[term.key];
      setText(nodes.label, term.label);
      setText(nodes.operator, index === 0 ? '' : '+');
      setText(nodes.factor, term.factor ? term.factor + ' ×' : '');
      nodes.factor.hidden = !term.factor;
      nodes.setColumn(term.value);
    }

    const flying = tick.state === STATE.FLYING;
    this.fields.baseDefinition.hidden = flying;
    this.fields.alignmentDefinition.hidden = !flying;
    this.fields.cohesionDefinition.hidden = !flying;
    this.set('otherDefinition', flying ? 'Base flight, other-flock avoidance, boundaries, and terrain clearance.'
      : 'Other-flock avoidance and boundary steering.');
    const radii = 'rₛ = ' + tick.distances.separation.toFixed(1) + ' m';
    this.set('radii', radii + (flying ? ' · rₙ = ' + tick.distances.flockmates.toFixed(1) + ' m for nearby flying flockmates.' : '.')
      + ' ' + cap + ' limits acceleration length to ' + limit + ' m/s².');
    this.updateAdditionalMath(tick);
  }

  updateAdditionalMath(tick) {
    const { gain, targetVelocity } = tick.base;
    const extras = tick.state === STATE.FLYING ? ' + drift + altitude steering' : '';
    this.set('baseEquation', 'Base = ' + gain + ' × (target velocity − v₀)' + extras
      + '\nTarget velocity = ' + vector(targetVelocity) + ' m/s');
    this.fields.targetMath.hidden = !tick.target;
    if (tick.target) this.set('targetMath', 'Approach target = ' + vector(tick.target.position) + ' m');
    this.set('motion', 'u = limit(v₀ + a / 60, ' + number(tick.speedLimit) + ' m/s)'
      + '\nq = p₀ + u / 60');
    this.set('before', 'v₀ ' + vector(tick.velocityBefore) + ' m/s\np₀ ' + vector(tick.positionBefore) + ' m');
    this.set('integrated', 'u ' + vector(tick.integratedVelocity) + ' m/s\nq ' + vector(tick.integratedPosition) + ' m');
    this.fields.after.hidden = tick.corrections.length === 0;
    if (tick.corrections.length) {
      this.set('after', 'Corrected v ' + vector(tick.velocity) + ' m/s\nCorrected p ' + vector(tick.position) + ' m');
    }
    const corrections = [...(tick.speedCapped ? ['Speed cap'] : []), ...tick.corrections];
    this.set('corrections', corrections.length ? 'Applied · ' + corrections.join(', ') : 'No limits or position corrections applied.');
  }
}
