import { MathUtils, Vector3, type PerspectiveCamera } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { LandmarkId } from '../state/villageState';

const HERO_POSITION = new Vector3(25, 21, 33);
const HERO_TARGET = new Vector3(0, -0.5, 0);
const HERO_DIRECTION = HERO_POSITION.clone().sub(HERO_TARGET).normalize();
const HERO_DISTANCE = HERO_POSITION.distanceTo(HERO_TARGET);
const HERO_ANGLE = Math.atan2(HERO_DIRECTION.x, HERO_DIRECTION.z);

const PLINTH_RADIUS = 18.77;
const PLINTH_BOTTOM = -2.6;
const PLINTH_TOP = 3;
const FIT_MARGIN = 1.15;
const RIM_STEPS = 128;
const WORLD_UP = new Vector3(0, 1, 0);
const GLIDE_SECONDS = 2;
const TAU = Math.PI * 2;
const TOUR_RADIANS_PER_SECOND = TAU / 32;

const LANDMARK_POSES: Record<Exclude<LandmarkId, 'overview'>, { target: Vector3; position: Vector3 }> = {
  bakery: {
    target: new Vector3(0, 5, -3.2),
    position: new Vector3(15, 14, 20),
  },
  pond: {
    target: new Vector3(0.4, 1, 4.2),
    position: new Vector3(13, 13, 23),
  },
  square: {
    target: new Vector3(-7, 2, 1),
    position: new Vector3(-23, 15, 23),
  },
  train: {
    target: new Vector3(9, 3, 7),
    position: new Vector3(30, 18, 29),
  },
};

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

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2;
}

type Pose = {
  target: Vector3;
  position: Vector3;
};

type Glide = Pose & {
  landmark: LandmarkId;
  elapsed: number;
  startTarget: Vector3;
  startPosition: Vector3;
};

function vectorTelemetry(vector: Vector3): { x: number; y: number; z: number } {
  return { x: vector.x, y: vector.y, z: vector.z };
}

export function createCameraDirector(
  camera: PerspectiveCamera,
  canvas: HTMLCanvasElement,
  onManualControl?: () => void,
) {
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.065;
  controls.minDistance = 25;
  controls.maxDistance = 110;
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.minPolarAngle = 0.15;
  controls.target.copy(HERO_TARGET);

  let activeLandmark: LandmarkId = 'overview';
  let glide: Glide | null = null;
  let tourActive = false;
  let tourAngle = HERO_ANGLE;
  let tourBlend = 1;
  const tourStartTarget = new Vector3();
  const tourStartPosition = new Vector3();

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

  function prepareOverviewFraming(requiredDistance: number): void {
    controls.maxDistance = Math.max(110, requiredDistance * 1.25);
    if (camera.far < requiredDistance + 150) {
      camera.far = requiredDistance + 150;
      camera.updateProjectionMatrix();
    }
  }

  function heroDistance(direction: Vector3): number {
    return fittedDistance(HERO_TARGET, direction, camera.aspect, camera.fov, camera.zoom);
  }

  function heroPose(direction: Vector3): Pose {
    const distance = heroDistance(direction);
    prepareOverviewFraming(distance);
    return {
      target: HERO_TARGET.clone(),
      position: HERO_TARGET.clone().addScaledVector(direction, distance),
    };
  }

  function closeupPose(id: Exclude<LandmarkId, 'overview'>): Pose {
    const base = LANDMARK_POSES[id];
    const target = base.target.clone();
    const offset = base.position.clone().sub(target);
    if (camera.aspect < 1) {
      offset.multiplyScalar(Math.min(1.65, 1 + (1 / camera.aspect - 1) * 0.35));
    }
    return { target, position: target.clone().add(offset) };
  }

  function poseFor(id: LandmarkId): Pose {
    return id === 'overview' ? heroPose(HERO_DIRECTION) : closeupPose(id);
  }

  function beginGlide(id: LandmarkId): void {
    const pose = poseFor(id);
    glide = {
      landmark: id,
      elapsed: 0,
      startTarget: controls.target.clone(),
      startPosition: camera.position.clone(),
      target: pose.target,
      position: pose.position,
    };
  }

  function tourDirection(angle: number): Vector3 {
    const horizontal = Math.sqrt(1 - HERO_DIRECTION.y * HERO_DIRECTION.y);
    return new Vector3(
      Math.sin(angle) * horizontal,
      HERO_DIRECTION.y,
      Math.cos(angle) * horizontal,
    );
  }

  function focus(id: LandmarkId): void {
    activeLandmark = id;
    tourActive = false;
    beginGlide(id);
  }

  function onControlsStart(): void {
    const hadMotion = glide !== null || tourActive;
    glide = null;
    tourActive = false;
    if (hadMotion) onManualControl?.();
  }
  controls.addEventListener('start', onControlsStart);

  camera.position.copy(HERO_POSITION);
  keepPlinthInFrame();
  camera.lookAt(controls.target);
  controls.update();

  return {
    controls,

    focus,

    setTour(active: boolean): void {
      if (active === tourActive) return;
      tourActive = active;
      if (!active) return;

      glide = null;
      activeLandmark = 'overview';
      const offset = camera.position.clone().sub(HERO_TARGET);
      tourAngle = Math.atan2(offset.x, offset.z);
      if (!Number.isFinite(tourAngle)) tourAngle = HERO_ANGLE;
      tourStartTarget.copy(controls.target);
      tourStartPosition.copy(camera.position);
      tourBlend = 0;
      prepareOverviewFraming(heroDistance(HERO_DIRECTION));
    },

    update(dt: number): void {
      const step = Number.isFinite(dt) ? Math.max(0, dt) : 0;
      controls.update(step);

      if (glide) {
        glide.elapsed = Math.min(GLIDE_SECONDS, glide.elapsed + step);
        const t = easeInOutCubic(glide.elapsed / GLIDE_SECONDS);
        controls.target.lerpVectors(glide.startTarget, glide.target, t);
        camera.position.lerpVectors(glide.startPosition, glide.position, t);
        if (glide.elapsed >= GLIDE_SECONDS) {
          controls.target.copy(glide.target);
          camera.position.copy(glide.position);
          glide = null;
        }
        camera.lookAt(controls.target);
        return;
      }

      if (!tourActive) return;

      tourAngle = (tourAngle + step * TOUR_RADIANS_PER_SECOND) % TAU;
      const pose = heroPose(tourDirection(tourAngle));
      if (tourBlend < 1) {
        tourBlend = Math.min(1, tourBlend + step / GLIDE_SECONDS);
        const t = easeInOutCubic(tourBlend);
        controls.target.lerpVectors(tourStartTarget, pose.target, t);
        camera.position.lerpVectors(tourStartPosition, pose.position, t);
      } else {
        controls.target.copy(pose.target);
        camera.position.copy(pose.position);
      }
      camera.lookAt(controls.target);
    },

    resize(width: number, height: number): void {
      if (width <= 0 || height <= 0) return;

      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      if (glide) {
        const pose = poseFor(glide.landmark);
        glide.target.copy(pose.target);
        glide.position.copy(pose.position);
      } else if (activeLandmark === 'overview') {
        keepPlinthInFrame();
      }
    },

    reset(): void {
      focus('overview');
    },

    getTelemetry(): {
      cameraPosition: { x: number; y: number; z: number };
      cameraTarget: { x: number; y: number; z: number };
      tourAngle: number;
    } {
      return {
        cameraPosition: vectorTelemetry(camera.position),
        cameraTarget: vectorTelemetry(controls.target),
        tourAngle,
      };
    },

    dispose(): void {
      controls.removeEventListener('start', onControlsStart);
      controls.dispose();
    },
  };
}
