import { MathUtils, Vector3, type PerspectiveCamera } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const HERO_POSITION = new Vector3(25, 21, 33);
const HERO_TARGET = new Vector3(0, -0.5, 0);
const HERO_DIRECTION = HERO_POSITION.clone().sub(HERO_TARGET).normalize();
const HERO_DISTANCE = HERO_POSITION.distanceTo(HERO_TARGET);

const PLINTH_RADIUS = 18.77;
const PLINTH_BOTTOM = -2.6;
const PLINTH_TOP = 3;
const FIT_MARGIN = 1.15;
const RIM_STEPS = 128;
const WORLD_UP = new Vector3(0, 1, 0);

const rimPoints = Array.from({ length: RIM_STEPS }, (_, index) => {
  const angle = (index / RIM_STEPS) * Math.PI * 2;
  return {
    x: Math.cos(angle) * PLINTH_RADIUS,
    z: Math.sin(angle) * PLINTH_RADIUS,
  };
});

function projectedPlinthExtent(
  cameraPosition: Vector3,
  orbitDirection: Vector3,
  verticalFov: number,
  horizontalFov: number,
): { horizontal: number; vertical: number } {
  const forward = orbitDirection.clone().negate();
  const right = new Vector3().crossVectors(forward, WORLD_UP).normalize();
  const up = new Vector3().crossVectors(right, forward);
  const tanVertical = Math.tan(verticalFov / 2);
  const tanHorizontal = Math.tan(horizontalFov / 2);
  let horizontal = 0;
  let vertical = 0;

  for (const y of [PLINTH_BOTTOM, PLINTH_TOP]) {
    for (const point of rimPoints) {
      const x = point.x - cameraPosition.x;
      const pointY = y - cameraPosition.y;
      const z = point.z - cameraPosition.z;
      const depth = x * forward.x + pointY * forward.y + z * forward.z;

      if (depth <= 0) {
        return { horizontal: Infinity, vertical: Infinity };
      }

      const screenX = x * right.x + pointY * right.y + z * right.z;
      const screenY = x * up.x + pointY * up.y + z * up.z;
      horizontal = Math.max(horizontal, Math.abs(screenX / (depth * tanHorizontal)));
      vertical = Math.max(vertical, Math.abs(screenY / (depth * tanVertical)));
    }
  }

  return { horizontal, vertical };
}

function plinthFits(
  distance: number,
  target: Vector3,
  orbitDirection: Vector3,
  aspect: number,
  fovDegrees: number,
  zoom: number,
): boolean {
  const verticalFov = 2 * Math.atan(Math.tan(MathUtils.degToRad(fovDegrees) / 2) / zoom);
  const horizontalFov = 2 * Math.atan(Math.tan(verticalFov / 2) * aspect);
  const cameraPosition = target.clone().addScaledVector(orbitDirection, distance);
  const extent = projectedPlinthExtent(cameraPosition, orbitDirection, verticalFov, horizontalFov);
  const limit = 1 / FIT_MARGIN;

  return extent.horizontal <= limit && extent.vertical <= limit;
}

function fittedDistance(
  target: Vector3,
  orbitDirection: Vector3,
  aspect: number,
  fovDegrees: number,
  zoom: number,
): number {
  let low = 1;
  let high = HERO_DISTANCE;

  while (!plinthFits(high, target, orbitDirection, aspect, fovDegrees, zoom)) {
    low = high;
    high *= 2;
  }

  for (let iteration = 0; iteration < 28; iteration += 1) {
    const middle = (low + high) / 2;
    if (plinthFits(middle, target, orbitDirection, aspect, fovDegrees, zoom)) {
      high = middle;
    } else {
      low = middle;
    }
  }

  return high;
}

export function createCameraDirector(camera: PerspectiveCamera, canvas: HTMLCanvasElement) {
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.065;
  controls.minDistance = 25;
  controls.maxDistance = 110;
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.minPolarAngle = 0.15;
  controls.target.copy(HERO_TARGET);

  function minimumFitDistance(direction: Vector3): number {
    return fittedDistance(controls.target, direction, camera.aspect, camera.fov, camera.zoom);
  }

  function moveCamera(direction: Vector3, distance: number): void {
    camera.position.copy(controls.target).addScaledVector(direction, distance);
  }

  function keepPlinthInFrame(): void {
    const offset = camera.position.clone().sub(controls.target);
    const distance = offset.length();
    if (distance === 0) return;

    const direction = offset.normalize();
    const requiredDistance = minimumFitDistance(direction);
    if (distance < requiredDistance) {
      moveCamera(direction, requiredDistance);
    }
    controls.maxDistance = Math.max(110, requiredDistance * 1.25);
    if (camera.far < requiredDistance + 150) {
      camera.far = requiredDistance + 150;
      camera.updateProjectionMatrix();
    }
  }

  camera.position.copy(HERO_POSITION);
  keepPlinthInFrame();
  camera.lookAt(controls.target);
  controls.update();

  return {
    controls,

    update(dt: number): void {
      controls.update(dt);
    },

    resize(width: number, height: number): void {
      if (width <= 0 || height <= 0) return;

      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      keepPlinthInFrame();
    },

    reset(): void {
      controls.target.copy(HERO_TARGET);
      const requiredDistance = minimumFitDistance(HERO_DIRECTION);
      moveCamera(HERO_DIRECTION, Math.max(HERO_DISTANCE, requiredDistance));
      controls.maxDistance = Math.max(110, requiredDistance * 1.25);
      if (camera.far < requiredDistance + 150) {
        camera.far = requiredDistance + 150;
        camera.updateProjectionMatrix();
      }
      camera.lookAt(controls.target);
      controls.update();
    },

    dispose(): void {
      controls.dispose();
    },
  };
}
