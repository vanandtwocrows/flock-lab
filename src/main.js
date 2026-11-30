import './style.css';
import { DEFAULT_SEED, FLOCKS, MAX_FLOCK_SIZE, Simulation, STATE, STEP } from './simulation.js';
import { HabitatView } from './view.js';

const byId = (id) => document.getElementById(id);
const habitat = byId('habitat');
const canvas = byId('scene');
const compact = matchMedia('(max-width: 740px)');
const touch = matchMedia('(pointer: coarse)');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const simulation = new Simulation({
  settings: compact.matches ? { count0: 46, count1: 29 } : {},
});
const settings = simulation.settings;
const clock = byId('clock');
const ring = byId('disturbance-ring');
const countElements = FLOCKS.map((flock, index) => {
  const card = byId('flock-' + index);
  card.querySelector('.swatch').style.backgroundColor = flock.color;
  return card.querySelectorAll('[data-count]');
});

let view;
let paused = false;
let dirty = true;
let previousFrame = null;
let accumulator = 0;
let lastReadout = -1;
let pointer = null;
let touchDown = null;
let pendingDisturbance = null;
let pulse = null;

const fixed = (places) => (value) => value.toFixed(places);
const percent = (value) => Math.round(value * 100) + '%';
const percentPerSecond = (value) => (value * 100).toFixed(1) + '%/s';
const groups = {
  populations: [
    ['count0', FLOCKS[0].name, 1, MAX_FLOCK_SIZE, 1, String],
    ['count1', FLOCKS[1].name, 1, MAX_FLOCK_SIZE, 1, String],
  ],
  steering: [
    ['separation', 'Separation', 0, 3, .05, fixed(2)],
    ['alignment', 'Alignment', 0, 2, .01, fixed(2)],
    ['cohesion', 'Cohesion', 0, 2, .01, fixed(2)],
    ['speed', 'Flight speed', .65, 1.65, .05, (value) => value.toFixed(2) + '×'],
    ['radius', 'Neighbor radius', 3, 17, .5, (value) => value.toFixed(1) + ' m'],
  ],
  fatigue: [
    ['drain', 'Energy drain', .005, .09, .001, percentPerSecond],
    ['recovery', 'Recovery rate', .03, .27, .001, percentPerSecond],
    ['tired', 'Land below', .05, .85, .01, percent],
    ['recovered', 'Take off at', .1, 1, .01, percent],
  ],
  interaction: [
    ['disturbance', 'Disturbance radius', 15, 100, 1, (value) => value + ' px'],
  ],
};
const sliders = new Map();

for (const [group, definitions] of Object.entries(groups)) {
  for (const [key, name, min, max, step, format] of definitions) {
    const label = document.createElement('label');
    label.className = 'slider';
    label.htmlFor = key;
    const title = document.createElement('span');
    title.className = 'slider-title';
    const caption = document.createElement('span');
    caption.id = key + '-label';
    caption.textContent = name;
    const output = document.createElement('output');
    output.htmlFor = key;
    output.setAttribute('aria-hidden', 'true');
    title.append(caption, output);
    const input = document.createElement('input');
    input.type = 'range';
    input.id = key;
    input.min = min;
    input.max = max;
    input.step = step;
    input.setAttribute('aria-labelledby', caption.id);
    input.addEventListener('input', () => {
      simulation.configure(key, input.valueAsNumber);
      if (key === 'tired' || key === 'recovered') {
        syncSlider('tired');
        syncSlider('recovered');
      } else {
        syncSlider(key);
      }
      refresh();
    });
    label.append(title, input);
    byId(group).append(label);
    sliders.set(key, { input, output, format, min, max });
    syncSlider(key);
  }
}

function syncSlider(key) {
  const { input, output, format, min, max } = sliders.get(key);
  const value = settings[key];
  input.value = value;
  input.style.setProperty('--progress', (100 * (value - min) / (max - min)) + '%');
  output.value = format(value);
  input.setAttribute('aria-valuetext', output.value);
}

const tabs = [byId('flocking-tab'), byId('energy-tab')];
function selectTab(target, focus = false) {
  for (const tab of tabs) {
    const selected = tab === target;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    byId(tab.getAttribute('aria-controls')).hidden = !selected;
  }
  if (focus) target.focus();
}
for (const tab of tabs) {
  tab.addEventListener('click', () => selectTab(tab));
  tab.addEventListener('keydown', (event) => {
    let target;
    if (event.key === 'Home') target = tabs[0];
    if (event.key === 'End') target = tabs.at(-1);
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') target = tabs.find((other) => other !== tab);
    if (!target) return;
    event.preventDefault();
    selectTab(target, true);
  });
}

function renderReadout() {
  const counts = simulation.counts();
  for (let flock = 0; flock < countElements.length; flock++) {
    for (const node of countElements[flock]) {
      const value = String(counts[flock][node.dataset.count]);
      if (node.textContent !== value) node.textContent = value;
    }
  }
  const seconds = Math.floor(simulation.time + .00001);
  const minutes = Math.floor(seconds / 60);
  const display = [minutes, seconds % 60].map((value) => String(value).padStart(2, '0')).join(':');
  if (clock.textContent !== display) {
    clock.textContent = display;
    clock.dateTime = 'PT' + seconds + 'S';
  }
  lastReadout = simulation.time;
}

function refresh() {
  dirty = true;
  renderReadout();
}

function updateFeatureControls() {
  byId('flock-off').hidden = settings.secondFlock;
  sliders.get('count1').input.disabled = !settings.secondFlock;
  const action = touch.matches ? 'Tap a resting bird' : 'Move near a resting bird';
  byId('disturbance-tip').textContent = settings.energy
    ? action + ' to startle it.'
    : 'Enable energy & resting to see birds land.';
}
for (const key of ['energy', 'secondFlock']) {
  byId(key).addEventListener('change', (event) => {
    simulation.configure(key, event.target.checked);
    updateFeatureControls();
    refresh();
  });
}
touch.addEventListener('change', updateFeatureControls);
updateFeatureControls();

function clearDisturbance() {
  pointer = null;
  touchDown = null;
  pendingDisturbance = null;
  pulse?.cancel();
  ring.hidden = true;
}

function togglePause() {
  if (!view) return;
  paused = !paused;
  accumulator = 0;
  previousFrame = null;
  clearDisturbance();
  byId('pause').classList.toggle('is-paused', paused);
  byId('pause-label').textContent = paused ? 'Resume' : 'Pause';
  byId('run-state').classList.toggle('is-paused', paused);
  byId('run-label').textContent = paused ? 'Paused' : 'Running';
}
byId('pause').addEventListener('click', togglePause);

function reset(seed = simulation.seed) {
  simulation.reset(seed);
  byId('seed').value = seed;
  byId('seed').setCustomValidity('');
  accumulator = 0;
  previousFrame = null;
  clearDisturbance();
  refresh();
}
byId('reset').addEventListener('click', () => reset());
byId('seed').value = DEFAULT_SEED;
byId('seed').addEventListener('input', (event) => event.target.setCustomValidity(''));
byId('seed-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const input = byId('seed');
  const seed = Number(input.value);
  if (!Number.isInteger(seed) || seed < 0 || seed > 4294967295) {
    input.setCustomValidity('Enter a whole number between 0 and 4,294,967,295.');
    input.reportValidity();
    return;
  }
  reset(seed);
});

function localPoint(event) {
  const rectangle = canvas.getBoundingClientRect();
  return { x: event.clientX - rectangle.left, y: event.clientY - rectangle.top };
}

canvas.addEventListener('pointermove', (event) => {
  if (paused || event.pointerType === 'touch' || !settings.energy) return;
  const next = localPoint(event);
  if (pointer && next.x === pointer.x && next.y === pointer.y) return;
  // Retain the segment start if several events arrive before the animation frame.
  pendingDisturbance = { from: pendingDisturbance?.from ?? pointer ?? next, to: next };
  pointer = next;
});
canvas.addEventListener('pointerleave', () => { pointer = null; });
canvas.addEventListener('pointerdown', (event) => {
  if (paused || event.pointerType !== 'touch') return;
  touchDown = { id: event.pointerId, ...localPoint(event) };
});
canvas.addEventListener('pointercancel', () => { touchDown = null; });
canvas.addEventListener('pointerup', (event) => {
  if (paused || event.pointerType !== 'touch' || touchDown?.id !== event.pointerId) return;
  const next = localPoint(event);
  if (Math.hypot(next.x - touchDown.x, next.y - touchDown.y) < 14) {
    pendingDisturbance = { from: next, to: next };
  }
  touchDown = null;
});

function flashDisturbance(point) {
  const radius = settings.disturbance;
  ring.style.width = ring.style.height = 2 * radius + 'px';
  ring.style.left = point.x - radius + 'px';
  ring.style.top = point.y - radius + 'px';
  ring.hidden = false;
  pulse?.cancel();
  const frames = reducedMotion.matches
    ? [{ opacity: .75 }, { opacity: 0 }]
    : [{ transform: 'scale(.42)', opacity: .88 }, { transform: 'scale(1)', opacity: 0 }];
  pulse = ring.animate(frames, { duration: 360, easing: 'ease-out' });
  pulse.onfinish = () => { ring.hidden = true; };
}

function applyDisturbance() {
  const event = pendingDisturbance;
  pendingDisturbance = null;
  if (!event || !settings.energy) return;
  const { from, to } = event;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const lengthSquared = dx * dx + dy * dy;
  const radiusSquared = settings.disturbance ** 2;
  let flashPoint = null;
  for (const bird of simulation.birds) {
    if (bird.state !== STATE.LANDING && bird.state !== STATE.RESTING) continue;
    const point = view.screenPosition(bird.position);
    if (!point) continue;
    const along = lengthSquared === 0 ? 0
      : Math.max(0, Math.min(1, ((point.x - from.x) * dx + (point.y - from.y) * dy) / lengthSquared));
    const closest = { x: from.x + along * dx, y: from.y + along * dy };
    if ((point.x - closest.x) ** 2 + (point.y - closest.y) ** 2 > radiusSquared) continue;
    if (view.isVisible(bird.position) && simulation.disturb(bird)) flashPoint = closest;
  }
  if (flashPoint) {
    flashDisturbance(flashPoint);
    refresh();
  }
}

function resize() {
  const width = Math.max(1, canvas.clientWidth);
  const height = Math.max(1, canvas.clientHeight);
  view.resize(width, height);
  dirty = true;
}

function animate(now) {
  if (previousFrame === null) previousFrame = now;
  const elapsed = (now - previousFrame) / 1000;
  previousFrame = now;
  if (!paused) {
    applyDisturbance();
    accumulator = Math.min(accumulator + elapsed, STEP * 5);
    while (accumulator + 1e-9 >= STEP) {
      simulation.step();
      accumulator -= STEP;
      dirty = true;
    }
    if (simulation.time - lastReadout > 0.18) renderReadout();
  }
  if (dirty) {
    view.draw(simulation.birds, simulation.time);
    dirty = false;
  }
  requestAnimationFrame(animate);
}

refresh();
try {
  view = new HabitatView(canvas);
  resize();
  view.draw(simulation.birds, simulation.time);
  new ResizeObserver(resize).observe(habitat);
  requestAnimationFrame(animate);
} catch (error) {
  console.error(error);
  byId('scene-error').hidden = false;
  byId('pause').disabled = true;
  byId('run-label').textContent = 'Unavailable';
}
