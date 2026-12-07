# Flock Lab

A local Three.js simulation of two flocks sharing a wetland. Each bird steers using Craig Reynolds's Boids rules and manages its own energy and resting behavior.

## Run locally

Use Node.js 20.19+ or 22.12+ and npm.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. The habitat requires a WebGL 2-capable browser.

- Disable both features to observe one flock using only the Boids rules. Enable **Energy & resting** to add fatigue and landing. Enable **Second flock** to watch the two groups cross paths while holding their own formations.
- Move the pointer near a bird as it lands or rests to startle it. On a touchscreen, tap near the bird.
- Use **ⓘ** beside a flight or energy setting to see what it does. Change **Separation distance** to choose how close flockmates can get before steering away. Select **Inspect bird** to follow its trail, turn on **Neighbor velocities** to compare nearby contributors, or open **Math details** to see the live equation with column vectors.
- **Reset** restarts the current seed with your current controls. Enter another **Simulation seed** and select **Apply** for a different starting arrangement.

## Checks

```sh
npm test
npm run build
npm run preview
```

The simulation runs at 60 updates per simulated second. Bird state and steering live in `src/simulation.js`, shared terrain and perch positions in `src/habitat.js`, and Three.js rendering in `src/view.js` and `src/landscape.js`.
