import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createLandscape } from './landscape.js';
import { InspectionView } from './inspection-view.js';
import { FLOCKS, MAX_FLOCK_SIZE, STATE } from './simulation.js';

const bodyMaterial = () => new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, flatShading: true });
const plumage = [
  { back: '#943e2b', breast: '#f5b07b', head: '#703c34', tip: '#462f37', wing: '#a75b45', flash: '#eab283' },
  { back: '#2f575b', breast: '#b6dfcb', head: '#29434b', tip: '#243637', wing: '#567e73', flash: '#98c1ac' },
];

function ellipsoid(color, scale, position, detail = 0) {
  const geometry = new THREE.IcosahedronGeometry(1, detail);
  geometry.deleteAttribute('uv');
  geometry.scale(...scale);
  geometry.translate(...position);
  const tint = new THREE.Color(color);
  const count = geometry.attributes.position.count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) tint.toArray(colors, i * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

function facets(triangles) {
  const positions = [];
  const colors = [];
  for (const [a, b, c, color] of triangles) {
    const tint = new THREE.Color(color);
    positions.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) colors.push(tint.r, tint.g, tint.b);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function birdBody(species) {
  const colors = plumage[species];
  const swallow = species === 0;
  const tail = swallow
    ? facets([
      [[0, .03, -.30], [-.25, -.05, -1.11], [-.06, .02, -.65], colors.tip],
      [[0, .03, -.30], [.06, .02, -.65], [.25, -.05, -1.11], colors.tip],
      [[0, .03, -.30], [-.06, .02, -.65], [.06, .02, -.65], colors.wing],
    ])
    : facets([
      [[0, .04, -.26], [-.36, -.025, -.88], [0, .045, -.97], colors.wing],
      [[0, .04, -.26], [0, .045, -.97], [.36, -.025, -.88], colors.tip],
    ]);
  const pieces = [
    ellipsoid(colors.back, [swallow ? .23 : .28, .234, .63], [0, .01, -.03], 1),
    ellipsoid(colors.breast, [.20, .18, .44], [0, -.095, .11]),
    ellipsoid(colors.head, [.17, .172, .22], [0, .128, .46]),
    ellipsoid(swallow ? '#e4a77a' : '#d3a267', [.06, .05, .145], [0, .11, .663]),
    tail,
  ];
  const geometry = mergeGeometries(pieces);
  for (const piece of pieces) piece.dispose();
  return geometry;
}

function wing(species, side) {
  const colors = plumage[species];
  const root = [0, 0, .31];
  const heel = [0, 0, -.28];
  const knuckle = species === 0 ? [.69, .055, .17] : [.74, .08, .24];
  const mid = species === 0 ? [.83, .04, -.34] : [.89, -.015, -.44];
  const tip = species === 0 ? [1.47, -.02, -.57] : [1.32, -.18, -.16];
  const outer = species === 0 ? [1.09, -.005, -.48] : [1.13, -.09, -.40];
  const triangles = [[root, heel, knuckle, colors.flash], [knuckle, heel, mid, colors.wing],
    [knuckle, mid, outer, colors.wing], [knuckle, outer, tip, colors.tip]]
    .map(([a, b, c, tint]) => [...[a, b, c].map(([x, y, z]) => [x * side, y, z]), tint]);
  return facets(triangles);
}

function makeBirdBatches(scene) {
  return FLOCKS.map((_, flock) => {
    const material = bodyMaterial();
    return [birdBody(flock), wing(flock, -1), wing(flock, 1)].map((geometry) => {
      const mesh = new THREE.InstancedMesh(geometry, material, MAX_FLOCK_SIZE);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.count = 0;
      scene.add(mesh);
      return mesh;
    });
  });
}

export class HabitatView {
  constructor(canvas) {
    this.canvas = canvas;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(39, 1, 0.5, 580);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setClearColor('#a6beb1');
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.landscape = createLandscape(this.scene);
    this.batches = makeBirdBatches(this.scene);
    this.inspectionView = new InspectionView(this.scene, this.camera);
    this.body = new THREE.Object3D();
    this.wing = new THREE.Object3D();
    this.wingMatrix = new THREE.Matrix4();
    this.projected = new THREE.Vector3();
    this.rayDirection = new THREE.Vector3();
    this.raycaster = new THREE.Raycaster();
    this.intersections = [];
    this.width = 1;
    this.height = 1;
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
    this.camera.aspect = width / height;
    const mobile = THREE.MathUtils.clamp((1.42 - this.camera.aspect) / .7, 0, 1);
    this.camera.position.set(23 - mobile * 8, 44 - mobile * 3, 127 - mobile * 15);
    this.camera.fov = 38 + mobile * 4;
    this.camera.lookAt(-2, 12, -4);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile > .5 ? 1.5 : 1.7));
    this.renderer.setSize(width, height, false);
  }

  draw(birds, time, inspection) {
    const count = [0, 0];
    for (const bird of birds) {
      const index = count[bird.flock]++;
      const batches = this.batches[bird.flock];
      const species = FLOCKS[bird.flock];
      const { state, position, velocity, heading, acceleration } = bird;
      const resting = state === STATE.RESTING;
      const speed = Math.hypot(velocity.x, velocity.z);
      const pitch = resting ? -.13 : -Math.atan2(velocity.y, Math.max(4.7, speed)) * .68;
      const sideForce = acceleration.x * heading.z - acceleration.z * heading.x;
      const bank = resting ? 0 : THREE.MathUtils.clamp(-sideForce * .031, -.49, .49);
      this.body.position.copy(position);
      this.body.rotation.set(pitch, Math.atan2(heading.x, heading.z), bank, 'YXZ');
      this.body.scale.setScalar(species.size);
      this.body.updateMatrix();
      batches[0].setMatrixAt(index, this.body.matrix);
      const approach = state === STATE.LANDING ? .44 : 0;
      const strong = state === STATE.TAKEOFF ? .87 : .53;
      const rhythm = Math.sin(time * species.flap * 2.42 + bird.phase);
      const glide = .38 + .62 * Math.max(0, Math.sin(time * .83 + bird.phase));
      const flap = resting ? -.30 : rhythm * (state === STATE.TAKEOFF ? 1 : glide) * strong + approach;
      for (const [part, side] of [[1, -1], [2, 1]]) {
        this.wing.position.set(side * .15, .07, -.02);
        this.wing.rotation.set(0, side * (resting ? .7 : approach * .46), side * flap, 'YXZ');
        this.wing.scale.set(resting ? .49 : 1, 1, resting ? .83 : 1);
        this.wing.updateMatrix();
        this.wingMatrix.multiplyMatrices(this.body.matrix, this.wing.matrix);
        batches[part].setMatrixAt(index, this.wingMatrix);
      }
    }
    for (let flock = 0; flock < this.batches.length; flock++) {
      for (const mesh of this.batches[flock]) {
        mesh.count = count[flock];
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
    this.landscape.water.uniforms.time.value = time;
    this.inspectionView.draw(birds, time, inspection);
    this.renderer.render(this.scene, this.camera);
  }

  screenPosition(position) {
    const projected = this.projected.copy(position).project(this.camera);
    if (Math.abs(projected.x) > 1 || Math.abs(projected.y) > 1 || Math.abs(projected.z) > 1) return null;
    return { x: (projected.x + 1) * .5 * this.width, y: (1 - projected.y) * .5 * this.height, depth: projected.z };
  }

  isVisible(position) {
    const direction = this.rayDirection.copy(position).sub(this.camera.position);
    this.raycaster.far = direction.length() - .18;
    this.raycaster.set(this.camera.position, direction.normalize());
    this.intersections.length = 0;
    this.raycaster.intersectObjects(this.landscape.occluders, false, this.intersections);
    return this.intersections.length === 0;
  }
}
