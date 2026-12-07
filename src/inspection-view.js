import * as THREE from 'three';
import { trailOpacity } from './inspection.js';
import { MAX_FLOCK_SIZE } from './simulation.js';

const colors = { flockmates: '#78f1c7', separation: '#ff9d73', cross: '#d0afff' };
const selectedColor = '#ffe197';
const targetColor = '#fff0b5';
const neighborVelocityColor = '#87c7ff';
const VELOCITY_SECONDS = .75;
const MAX_CONTRIBUTORS = MAX_FLOCK_SIZE * 2 - 1;
const TRAIL_CAPACITY = 126;
const up = new THREE.Vector3(0, 1, 0);

function arrowHeadLength(length) {
  return Math.min(.95, length * .31);
}

function createNeighborArrows() {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_CONTRIBUTORS * 6), 3)
    .setUsage(THREE.DynamicDrawUsage));
  const shafts = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({
    color: neighborVelocityColor, toneMapped: false,
  }));
  // Shift the cone so its tip lands at the end of the velocity vector.
  const cone = new THREE.ConeGeometry(.5, 1, 6).translate(0, -.5, 0);
  const heads = new THREE.InstancedMesh(cone, new THREE.MeshBasicMaterial({
    color: neighborVelocityColor, toneMapped: false,
  }), MAX_CONTRIBUTORS);
  heads.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  shafts.frustumCulled = heads.frustumCulled = false;
  shafts.visible = heads.visible = false;
  return { shafts, heads };
}

function outline(radius, color, opacity = 1) {
  const points = Array.from({ length: 48 }, (_, step) => {
    const angle = step * Math.PI / 24;
    return new THREE.Vector3(radius * Math.cos(angle), radius * Math.sin(angle), 0);
  });
  return new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints(points),
    new THREE.LineBasicMaterial({ color, opacity, transparent: opacity < 1, depthWrite: false, toneMapped: false }),
  );
}

function zone(color) {
  const group = new THREE.Group();
  const equator = outline(1, color, .69);
  equator.rotation.x = Math.PI / 2;
  const meridian = outline(1, color, .49);
  const otherMeridian = outline(1, color, .49);
  otherMeridian.rotation.y = Math.PI / 2;
  group.add(equator, meridian, otherMeridian);
  return group;
}

function flightLine() {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL_CAPACITY * 3), 3)
    .setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('pointAlpha', new THREE.BufferAttribute(new Float32Array(TRAIL_CAPACITY), 1)
    .setUsage(THREE.DynamicDrawUsage));
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { tint: { value: new THREE.Color(selectedColor) } },
    vertexShader: `
      attribute float pointAlpha;
      varying float alpha;
      void main() {
        alpha = pointAlpha;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 tint;
      varying float alpha;
      void main() {
        gl_FragColor = vec4(tint, alpha);
        #include <colorspace_fragment>
      }
    `,
  });
  const line = new THREE.Line(geometry, material);
  line.frustumCulled = false;
  return line;
}

export class InspectionView {
  constructor(scene, camera) {
    this.camera = camera;
    this.group = new THREE.Group();
    this.zones = Object.fromEntries(Object.entries(colors).map(([key, color]) => [key, zone(color)]));
    this.marker = outline(1.62, selectedColor);
    this.target = outline(.65, targetColor);
    this.targetPath = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      new THREE.LineDashedMaterial({ color: targetColor, dashSize: .40, gapSize: .28, depthWrite: false, toneMapped: false }),
    );
    this.targetPath.frustumCulled = false;
    this.direction = new THREE.Vector3();
    this.arrow = new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), new THREE.Vector3(), 1, 0xffe197);
    this.arrow.line.material.toneMapped = false;
    this.arrow.cone.material.toneMapped = false;
    this.neighborArrows = createNeighborArrows();
    this.arrowPoint = new THREE.Vector3();
    this.arrowRotation = new THREE.Quaternion();
    this.arrowScale = new THREE.Vector3();
    this.arrowMatrix = new THREE.Matrix4();
    this.neighbors = new THREE.InstancedMesh(
      new THREE.TorusGeometry(1.16, .064, 5, 22),
      new THREE.MeshBasicMaterial({ depthWrite: false, toneMapped: false }),
      MAX_FLOCK_SIZE * 2,
    );
    this.neighbors.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.neighbors.frustumCulled = false;
    this.neighborMatrix = new THREE.Matrix4();
    this.neighborColor = new THREE.Color();
    this.unitScale = new THREE.Vector3(1, 1, 1);
    this.trail = flightLine();
    this.group.add(...Object.values(this.zones), this.trail, this.marker, this.arrow, this.targetPath, this.target,
      this.neighbors, this.neighborArrows.shafts, this.neighborArrows.heads);
    this.group.visible = false;
    scene.add(this.group);
  }

  draw(birds, time, inspection) {
    const bird = inspection?.bird ?? inspection?.preview;
    this.group.visible = Boolean(bird);
    this.drawNeighborVelocities(bird && inspection.showNeighborVelocities ? inspection.tick?.velocityNeighbors : null, birds);
    if (!bird) return;
    this.marker.position.copy(bird.position);
    this.marker.quaternion.copy(this.camera.quaternion);
    this.marker.translateZ(.48);
    this.marker.scale.setScalar(inspection.preview ? 1.16 : 1);
    const tick = inspection.tick;
    for (const [key, volume] of Object.entries(this.zones)) {
      const radius = tick?.radii[key];
      volume.visible = Boolean(radius);
      if (!radius) continue;
      volume.position.copy(tick.positionBefore);
      volume.scale.setScalar(radius);
    }
    this.drawContributors(birds, tick);
    this.drawTrail(inspection.trail, bird.position, time);

    const velocity = tick?.velocity ?? bird.velocity;
    const arrowLength = inspection.bird ? velocity.length() * VELOCITY_SECONDS : 0;
    this.arrow.visible = arrowLength > .02;
    if (this.arrow.visible) {
      this.arrow.position.copy(bird.position);
      this.arrow.setDirection(this.direction.copy(velocity).normalize());
      const head = arrowHeadLength(arrowLength);
      this.arrow.setLength(arrowLength, head, head * .60);
    }

    this.target.visible = this.targetPath.visible = Boolean(tick?.target);
    if (tick?.target) {
      this.target.position.copy(tick.target.position);
      this.target.quaternion.copy(this.camera.quaternion);
      const points = this.targetPath.geometry.attributes.position;
      points.setXYZ(0, bird.position.x, bird.position.y, bird.position.z);
      points.setXYZ(1, this.target.position.x, this.target.position.y, this.target.position.z);
      points.needsUpdate = true;
      this.targetPath.computeLineDistances();
    }
  }

  drawContributors(birds, tick) {
    const contributorKinds = new Map();
    if (tick) {
      // A closer-range role takes precedence when a bird belongs to two zones.
      for (const [key, ids] of Object.entries(tick.contributors)) {
        for (const id of ids ?? []) contributorKinds.set(id, key);
      }
    }
    let index = 0;
    if (contributorKinds.size) {
      for (const bird of birds) {
        const kind = contributorKinds.get(bird.id);
        if (!kind) continue;
        this.neighborMatrix.compose(bird.position, this.camera.quaternion, this.unitScale);
        this.neighbors.setMatrixAt(index, this.neighborMatrix);
        this.neighbors.setColorAt(index, this.neighborColor.set(colors[kind]));
        index++;
      }
    }
    this.neighbors.count = index;
    this.neighbors.visible = index > 0;
    if (index) {
      this.neighbors.instanceMatrix.needsUpdate = true;
      this.neighbors.instanceColor.needsUpdate = true;
    }
  }

  drawNeighborVelocities(neighbors, birds) {
    const { shafts, heads } = this.neighborArrows;
    let count = 0;
    if (neighbors?.length) {
      const present = new Set(birds.map(({ id }) => id));
      const positions = shafts.geometry.attributes.position;
      for (const { id, position, velocity } of neighbors) {
        if (!present.has(id)) continue;
        const speed = velocity.length();
        if (speed === 0) continue;
        const length = speed * VELOCITY_SECONDS;
        const headLength = arrowHeadLength(length);
        const direction = this.direction.copy(velocity).divideScalar(speed);
        const point = this.arrowPoint.copy(position).addScaledVector(direction, length - headLength);
        positions.setXYZ(count * 2, position.x, position.y, position.z);
        positions.setXYZ(count * 2 + 1, point.x, point.y, point.z);
        point.addScaledVector(direction, headLength);
        const rotation = this.arrowRotation.setFromUnitVectors(up, direction);
        const scale = this.arrowScale.set(headLength * .60, headLength, headLength * .60);
        heads.setMatrixAt(count, this.arrowMatrix.compose(point, rotation, scale));
        count++;
      }
      positions.needsUpdate = true;
      heads.instanceMatrix.needsUpdate = true;
    }
    shafts.geometry.setDrawRange(0, count * 2);
    heads.count = count;
    shafts.visible = heads.visible = count > 0;
  }

  drawTrail(samples, birdPosition, time) {
    this.trail.visible = Boolean(samples?.length);
    if (!samples?.length) return;
    const { geometry } = this.trail;
    const { position, pointAlpha } = geometry.attributes;
    for (let i = 0; i < samples.length; i++) {
      const point = samples[i];
      position.setXYZ(i, point.position.x, point.position.y, point.position.z);
      pointAlpha.setX(i, trailOpacity(point.time, time));
    }
    position.setXYZ(samples.length, birdPosition.x, birdPosition.y, birdPosition.z);
    pointAlpha.setX(samples.length, 1);
    position.needsUpdate = true;
    pointAlpha.needsUpdate = true;
    geometry.setDrawRange(0, samples.length + 1);
  }
}
