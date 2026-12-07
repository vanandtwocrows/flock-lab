const explanations = {
  separation: 'Turn this up and birds steer away from close flockmates more strongly, giving each other more room.',
  separationDistance: 'A larger distance makes birds start giving their own flockmates space sooner. Use Separation strength to change how hard they steer away.',
  alignment: 'Turn this up and birds match their flockmates’ speed and direction more strongly.',
  cohesion: 'Turn this up and birds steer more strongly toward the middle of their nearby flockmates.',
  speed: 'Turn this up and birds try to fly faster. It also raises how fast they can go.',
  radius: 'A larger radius lets birds notice flockmates farther away when matching speed and staying together. Collision avoidance has its own range.',
  drain: 'Turn this up and birds lose energy faster in the air, so they look for a place to land sooner.',
  recovery: 'Turn this up and resting birds regain energy faster, so they can take off sooner.',
  tired: 'Raise this value and birds look for a place to land earlier, while they still have more energy left.',
  recovered: 'Raise this value and birds wait until they’ve recovered more energy before taking off on their own.',
  disturbance: 'A larger radius lets you startle resting or landing birds from farther away on the screen.',
};

export function createSliderHelp() {
  const panel = document.createElement('div');
  panel.className = 'slider-help';
  panel.id = 'slider-help';
  panel.setAttribute('role', 'tooltip');
  panel.hidden = true;
  const title = document.createElement('strong');
  const description = document.createElement('p');
  panel.append(title, description);
  document.body.append(panel);

  let active = null;
  let pinned = false;
  let hideTimer;

  function close() {
    clearTimeout(hideTimer);
    if (!active) return;
    active.button.removeAttribute('aria-describedby');
    active.button.setAttribute('aria-expanded', 'false');
    panel.hidden = true;
    active = null;
    pinned = false;
  }

  function position() {
    if (!active) return;
    const anchor = active.button.getBoundingClientRect();
    const width = document.documentElement.clientWidth;
    const height = window.innerHeight;
    const rail = active.button.closest('.is-inspecting .field-rail');
    const railBounds = rail?.getBoundingClientRect();
    if (!anchor.width || anchor.bottom < 0 || anchor.top > height
      || (railBounds && (anchor.top < railBounds.top || anchor.bottom > railBounds.bottom))) {
      close();
      return;
    }
    const left = Math.max(8, Math.min(anchor.left, width - panel.offsetWidth - 8));
    const below = anchor.bottom + 7;
    const above = anchor.top - panel.offsetHeight - 7;
    const top = below + panel.offsetHeight <= height - 8 ? below
      : Math.max(8, Math.min(above, height - panel.offsetHeight - 8));
    panel.style.left = left + 'px';
    panel.style.top = top + 'px';
  }

  function show(entry) {
    clearTimeout(hideTimer);
    if (active === entry) return;
    close();
    active = entry;
    panel.hidden = false;
    entry.button.setAttribute('aria-describedby', panel.id);
    entry.button.setAttribute('aria-expanded', 'true');
    title.textContent = entry.name;
    description.textContent = entry.description;
    position();
  }

  function scheduleClose() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (active && !pinned && document.activeElement !== active.button && !panel.matches(':hover')) close();
    }, 130);
  }

  panel.addEventListener('pointerenter', () => clearTimeout(hideTimer));
  panel.addEventListener('pointerleave', scheduleClose);
  document.addEventListener('pointerdown', (event) => {
    if (active && !active.button.contains(event.target) && !panel.contains(event.target)) close();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && active) {
      close();
      event.preventDefault();
    }
  });
  window.addEventListener('resize', position);
  window.addEventListener('scroll', position, { capture: true, passive: true });

  function buttonFor(key, name) {
    const copy = explanations[key];
    if (!copy) return null;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'slider-info';
    button.textContent = 'i';
    button.setAttribute('aria-label', 'About ' + name);
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-controls', panel.id);
    const entry = { name, button, description: copy };
    button.addEventListener('pointerenter', (event) => { if (event.pointerType !== 'touch') show(entry); });
    button.addEventListener('pointerleave', scheduleClose);
    button.addEventListener('focus', () => show(entry));
    button.addEventListener('blur', () => { if (active === entry) scheduleClose(); });
    button.addEventListener('click', () => {
      if (active === entry && pinned) close();
      else {
        show(entry);
        pinned = true;
      }
    });
    return button;
  }

  return { buttonFor, close };
}
