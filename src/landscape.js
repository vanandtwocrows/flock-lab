import * as THREE from 'three';
import { SNAGS, WATER, branchesFor, createLandingSpots, seededRandom, terrainHeight } from './habitat.js';

function sky(scene) {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: `
      varying vec3 skyPosition;
      void main() {
        skyPosition = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 skyPosition;
      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x),
          mix(hash(i + vec2(0., 1.)), hash(i + vec2(1.)), f.x), f.y);
      }
      void main() {
        vec3 direction = normalize(skyPosition);
        float y = max(direction.y + 0.05, 0.0);
        vec3 color = mix(vec3(.85, .69, .52), vec3(.27, .51, .57), smoothstep(0., .35, y));
        vec3 sun = normalize(vec3(-.48, .095, -.88));
        float facing = max(dot(direction, sun), 0.0);
        color = mix(color, vec3(.99, .78, .53), pow(facing, 17.) * .57);
        color += vec3(.86, .55, .28) * smoothstep(.99942, .99952, facing);
        vec2 uv = vec2(atan(direction.z, direction.x) * 4., direction.y * 42.);
        float wisps = noise(uv) * .53 + noise(uv * 2.1) * .29 + noise(uv * 4.3) * .18;
        float cloud = smoothstep(.54, .77, wisps) * smoothstep(.03, .12, y) * (1. - smoothstep(.28, .51, y));
        color = mix(color, vec3(.93, .86, .75), cloud * .49);
        gl_FragColor = vec4(color, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(430, 32, 20), material);
  mesh.renderOrder = -10;
  scene.add(mesh);
}

function land(scene) {
  const random = seededRandom(143);
  const plane = new THREE.PlaneGeometry(410, 310, 156, 126);
  plane.rotateX(-Math.PI / 2);
  plane.translate(0, 0, -38);
  const points = plane.attributes.position;
  for (let index = 0; index < points.count; index++) {
    points.setY(index, terrainHeight(points.getX(index), points.getZ(index)));
  }
  const geometry = plane.toNonIndexed();
  plane.dispose();
  geometry.computeVertexNormals();
  const position = geometry.attributes.position;
  const colors = new Float32Array(position.count * 3);
  const sand = new THREE.Color('#a79c76');
  const grass = new THREE.Color('#78885a');
  const darkGrass = new THREE.Color('#536e50');
  const moss = new THREE.Color('#a6a46b');
  const color = new THREE.Color();
  for (let i = 0; i < position.count; i += 3) {
    const x = (position.getX(i) + position.getX(i + 1) + position.getX(i + 2)) / 3;
    const z = (position.getZ(i) + position.getZ(i + 1) + position.getZ(i + 2)) / 3;
    const height = terrainHeight(x, z);
    const blend = 0.5 + 0.3 * Math.sin(x * 0.18 + z * 0.12) + (random() - 0.5) * 0.35;
    color.copy(darkGrass).lerp(grass, blend).lerp(moss, Math.max(0, height) * 0.27);
    if (height < WATER + 0.5) color.lerp(sand, THREE.MathUtils.clamp((WATER + 0.5 - height) * 1.4, 0, 1));
    color.multiplyScalar(0.91 + random() * 0.15);
    for (let j = i; j < i + 3; j++) color.toArray(colors, j * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const ground = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true }));
  ground.receiveShadow = true;
  scene.add(ground);
  return ground;
}

function lake(scene) {
  const material = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 } },
    vertexShader: `
      varying vec3 surface;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.);
        surface = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: `
      uniform float time;
      varying vec3 surface;
      void main() {
        vec2 p = surface.xz;
        float pattern = sin(p.y * 2.7 + sin(p.x * .23 + p.y * .57) * 1.8 + time * 1.08)
          + .53 * sin(p.y * 7.3 + p.x * .45 - time * 1.52);
        float glint = smoothstep(.8, 1.47, pattern);
        float distanceToEye = length(cameraPosition - surface);
        vec3 color = mix(vec3(.058, .24, .22), vec3(.23, .41, .36),
          smoothstep(88., 180., distanceToEye));
        float reflection = exp(-pow((p.x + 31. + (p.y + 23.) * .41) / 16., 2.));
        color = mix(color, vec3(.62, .55, .35), reflection * (.13 + .24 * glint));
        color += vec3(.063, .111, .092) * glint;
        gl_FragColor = vec4(color, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const water = new THREE.Mesh(new THREE.PlaneGeometry(215, 170), material);
  water.rotation.x = -Math.PI / 2;
  water.position.set(0, WATER, -37);
  scene.add(water);
  return material;
}

function ridges(scene) {
  const random = seededRandom(11);
  for (const ridge of [
    { z: -171, height: 30, color: '#718b8f', base: 4, step: 17 },
    { z: -135, height: 24, color: '#567a79', base: 1, step: 14 },
    { z: -102, height: 18, color: '#567a6e', base: -3, step: 12 },
  ]) {
    const coordinates = [];
    const colors = [];
    const main = new THREE.Color(ridge.color);
    const profile = [];
    for (let x = -212; x <= 210; x += ridge.step) {
      const valley = Math.min(1, Math.abs(x + 12) / 86);
      const y = ridge.base + (0.52 + 0.48 * valley) * ridge.height
        * (0.53 + 0.28 * Math.sin(x * 0.059 + ridge.z) + random() * 0.48);
      profile.push([x, y, ridge.z + (random() - 0.5) * 12]);
    }
    for (let i = 0; i < profile.length - 1; i++) {
      const a = profile[i];
      const b = profile[i + 1];
      const baseA = [a[0] - 4, -2, ridge.z + 27];
      const baseB = [b[0] - 4, -2, ridge.z + 27];
      const fold = [(a[0] + b[0]) * 0.5 + 1.2, (a[1] + b[1]) * 0.29, ridge.z + 15];
      for (const triangle of [[a, fold, b], [a, baseA, fold], [fold, baseB, b], [fold, baseA, baseB]]) {
        const color = main.clone().multiplyScalar(0.91 + random() * 0.2);
        for (const vertex of triangle) {
          coordinates.push(...vertex);
          colors.push(color.r, color.g, color.b);
        }
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(coordinates, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    scene.add(mesh);
  }
}

function makeInstances(scene, geometry, placements, castShadow = false) {
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshLambertMaterial({ flatShading: true }), placements.length);
  const cursor = new THREE.Object3D();
  for (let i = 0; i < placements.length; i++) {
    const { position, scale, turn, color } = placements[i];
    cursor.position.set(...position);
    cursor.rotation.set(0, turn, 0);
    cursor.scale.set(...scale);
    cursor.updateMatrix();
    mesh.setMatrixAt(i, cursor.matrix);
    mesh.setColorAt(i, new THREE.Color(color));
  }
  mesh.castShadow = castShadow;
  mesh.receiveShadow = castShadow;
  scene.add(mesh);
  return mesh;
}

function vegetation(scene) {
  const random = seededRandom(6842);
  const trunks = [];
  const crowns = [];
  const rocks = [];
  const tufts = [];
  const drySpots = createLandingSpots().filter((spot) => spot.kind === 'ground');
  const nearLanding = (x, z, clearance) => drySpots.some(({ position }) =>
    Math.hypot(x - position[0], z - position[2]) < clearance);
  const groves = [[-49, 16, 10, 13], [-42, 28, 11, 16], [47, 12, 13, 15], [51, 28, 11, 17],
    [33, -27, 19, 23], [-61, -29, 16, 22], [-24, -56, 34, 35], [60, -53, 23, 30], [4, -73, 45, 29]];
  for (const [cx, cz, radius, count] of groves) {
    for (let i = 0; i < count; i++) {
      const angle = random() * 6.283;
      const spread = Math.sqrt(random()) * radius;
      const x = cx + Math.cos(angle) * spread;
      const z = cz + Math.sin(angle) * spread * 0.7;
      const y = terrainHeight(x, z);
      if (y < WATER + 0.25 || SNAGS.some((tree) => Math.hypot(tree.x - x, tree.z - z) < 6.5)) continue;
      const height = 3.6 + random() * 6.6;
      const width = height * (0.19 + random() * 0.09);
      const turn = random() * 6.283;
      if (nearLanding(x, z, width + .65)) continue;
      trunks.push({ position: [x, y + height * 0.31, z], scale: [height * 0.032, height * 0.66, height * 0.032], turn, color: '#624b37' });
      for (let tier = 0; tier < 3; tier++) {
        const span = width * (1 - tier * 0.22);
        crowns.push({ position: [x, y + height * (0.45 + tier * 0.19), z], scale: [span, height * 0.49, span],
          turn: turn + tier * 0.21, color: ['#405f4a', '#4b7053', '#648260'][(i + tier) % 3] });
      }
    }
  }
  for (let i = 0; i < 195; i++) {
    const x = (random() - 0.5) * 148;
    const z = random() * 78 - 37;
    const y = terrainHeight(x, z);
    if (y < WATER + 0.08) continue;
    const scale = random();
    if (i % 5 === 0) {
      const width = 0.36 + scale * (z > 25 ? 2.7 : 1.5);
      if (nearLanding(x, z, width + .35)) continue;
      rocks.push({ position: [x, y + width * 0.17, z], scale: [width, width * 0.48, width * 0.80],
        turn: random() * 6.283, color: i % 3 ? '#737869' : '#928a73' });
    } else {
      tufts.push({ position: [x, y + .08, z], scale: [.18 + scale * .47, .45 + scale * .65, .3 + scale * .37],
        turn: random() * 6.283, color: ['#8a8d55', '#5e7551', '#a9a06a'][i % 3] });
    }
  }
  const occluders = [
    makeInstances(scene, new THREE.CylinderGeometry(.72, 1, 1, 5), trunks, true),
    makeInstances(scene, new THREE.ConeGeometry(1, 1, 6), crowns, true),
    makeInstances(scene, new THREE.DodecahedronGeometry(1, 0), rocks, true),
  ];
  makeInstances(scene, new THREE.ConeGeometry(1, 1, 3), tufts);
  return occluders;
}

function branches(scene) {
  const geometry = new THREE.CylinderGeometry(.48, 1, 1, 6);
  const material = new THREE.MeshLambertMaterial({ color: '#725642', flatShading: true });
  const up = new THREE.Vector3(0, 1, 0);
  const pieces = [];
  function limb(from, to, width) {
    const base = new THREE.Vector3(...from);
    const end = new THREE.Vector3(...to);
    const delta = end.clone().sub(base);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.copy(base).lerp(end, 0.5);
    mesh.scale.set(width, delta.length(), width);
    mesh.quaternion.setFromUnitVectors(up, delta.normalize());
    mesh.castShadow = true;
    scene.add(mesh);
    pieces.push(mesh);
  }
  for (const tree of SNAGS) {
    const floor = terrainHeight(tree.x, tree.z);
    limb([tree.x, floor - .15, tree.z], [tree.x, floor + tree.height, tree.z], 0.48);
    for (const { from, elbow, tip } of branchesFor(tree)) {
      limb(from, elbow, .22);
      limb(elbow, tip, .14);
      limb(elbow, [elbow[0] + .2, elbow[1] + 1.05, elbow[2] - .47], .09);
    }
  }
  return pieces;
}

export function createLandscape(scene) {
  scene.fog = new THREE.FogExp2('#becac1', 0.0031);
  const hemisphere = new THREE.HemisphereLight('#f8eddb', '#73917c', 2.15);
  scene.add(hemisphere);
  const sun = new THREE.DirectionalLight('#ffdbad', 2.25);
  sun.position.set(-59, 64, -31);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 53, bottom: -53, near: 1, far: 185 });
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.normalBias = 0.12;
  scene.add(sun);
  sky(scene);
  ridges(scene);
  const ground = land(scene);
  const water = lake(scene);
  const occluders = [ground, ...vegetation(scene), ...branches(scene)];
  return { water, occluders };
}
