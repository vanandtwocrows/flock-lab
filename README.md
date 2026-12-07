# Flock Lab

A local Three.js simulation of two flocks sharing a wetland. Each bird steers using Craig Reynolds's Boids rules and manages its own energy and resting behavior.

## Run locally

Use Node.js 20.19+ or 22.12+ and npm.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. The habitat requires a WebGL 2-capable browser.

- Both flocks start in the air. Turn off **Second flock** to watch swallows on their own, or turn on **Energy & resting** to add fatigue and landing.
- Move the pointer near a bird as it lands or rests to startle it. On a touchscreen, tap near the bird.
- Use **ⓘ** beside a flight or energy setting to see what it does. Change **Separation distance** to choose how close flockmates can get before steering away. Select **Inspect bird** to follow its trail, turn on **Neighbor velocities** to compare nearby contributors, or open **Math details** to see the live equation with column vectors.
- **Reset** restarts the current seed with your current controls. Enter another **Simulation seed** and select **Apply** for a different starting arrangement.

## Vercel Web Analytics

Production builds include standard Vercel Web Analytics. To collect page views and visitor metrics, enable **Analytics** in the Flock Lab project on Vercel and deploy the app. See [Vercel's setup guide](https://vercel.com/docs/analytics/quickstart).

## Checks

```sh
npm test
npm run build
npm run preview
```

The simulation runs at 60 updates per simulated second. Bird state and steering live in `src/simulation.js`, shared terrain and perch positions in `src/habitat.js`, and Three.js rendering in `src/view.js` and `src/landscape.js`.
