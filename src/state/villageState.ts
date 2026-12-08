export const MOOD_IDS = Object.freeze(['twilight', 'morning', 'aurora', 'midnight'] as const);
export type MoodId = (typeof MOOD_IDS)[number];

export const LANDMARK_IDS = Object.freeze(['overview', 'bakery', 'train', 'pond', 'square'] as const);
export type LandmarkId = (typeof LANDMARK_IDS)[number];

type VillageState = {
  readonly mood: MoodId;
  readonly activeLandmark: LandmarkId;
  readonly tourActive: boolean;
  readonly photoMode: boolean;
  readonly audioEnabled: boolean;
  readonly blizzardEnergy: number;
};

type Listener = (state: VillageState) => void;

const isMoodId = (value: unknown): value is MoodId =>
  typeof value === 'string' && (MOOD_IDS as readonly string[]).includes(value);

const isLandmarkId = (value: unknown): value is LandmarkId =>
  typeof value === 'string' && (LANDMARK_IDS as readonly string[]).includes(value);

export function createVillageState() {
  let state: VillageState = Object.freeze({
    mood: 'twilight',
    activeLandmark: 'overview',
    tourActive: false,
    photoMode: false,
    audioEnabled: false,
    blizzardEnergy: 0,
  });
  const listeners = new Set<Listener>();

  const getState = (): VillageState => Object.freeze({ ...state });

  const notify = () => {
    const snapshot = getState();
    for (const listener of listeners) {
      listener(snapshot);
    }
  };

  const commit = (nextState: VillageState) => {
    state = Object.freeze(nextState);
    notify();
  };

  return {
    getState,

    subscribe(listener: Listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    setMood(id: MoodId) {
      if (!isMoodId(id) || id === state.mood) return;
      commit({ ...state, mood: id });
    },

    cycleMood() {
      const index = MOOD_IDS.indexOf(state.mood);
      commit({ ...state, mood: MOOD_IDS[(index + 1) % MOOD_IDS.length] });
    },

    focusLandmark(id: LandmarkId) {
      if (!isLandmarkId(id) || id === state.activeLandmark) return;
      commit({ ...state, activeLandmark: id });
    },

    toggleTour() {
      commit({ ...state, tourActive: !state.tourActive });
    },

    togglePhotoMode() {
      commit({ ...state, photoMode: !state.photoMode });
    },

    toggleAudio() {
      commit({ ...state, audioEnabled: !state.audioEnabled });
    },

    triggerBlizzard() {
      if (state.blizzardEnergy === 1) return;
      commit({ ...state, blizzardEnergy: 1 });
    },

    update(dt: number) {
      if (!Number.isFinite(dt) || dt < 0 || state.blizzardEnergy === 0) return;
      const blizzardEnergy = Math.max(0, state.blizzardEnergy - dt);
      if (blizzardEnergy === state.blizzardEnergy) return;
      commit({ ...state, blizzardEnergy });
    },
  };
}
