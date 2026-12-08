import { describe, expect, it } from 'bun:test';
import {
  createVillageState,
  LANDMARK_IDS,
  MOOD_IDS,
  type LandmarkId,
  type MoodId,
} from '../src/state/villageState';

describe('village state', () => {
  it('exposes the required mood and landmark ids in order', () => {
    expect([...MOOD_IDS]).toEqual(['twilight', 'morning', 'aurora', 'midnight']);
    expect([...LANDMARK_IDS]).toEqual(['overview', 'bakery', 'train', 'pond', 'square']);
  });

  it('starts with the documented defaults', () => {
    const village = createVillageState();

    expect(village.getState()).toEqual({
      mood: 'twilight',
      activeLandmark: 'overview',
      tourActive: false,
      photoMode: false,
      audioEnabled: false,
      blizzardEnergy: 0,
    });
  });

  it('returns protected snapshots rather than mutable internal state', () => {
    const village = createVillageState();
    const snapshot = village.getState();

    expect(snapshot).not.toBe(village.getState());
    expect(Object.isFrozen(snapshot)).toBe(true);

    try {
      (snapshot as { mood: string }).mood = 'midnight';
    } catch {
      // Frozen objects throw in module strict mode; either way the store must not change.
    }

    expect(village.getState().mood).toBe('twilight');
  });

  it('sets a valid mood once and ignores repeated or invalid moods', () => {
    const village = createVillageState();
    const seen: string[] = [];
    village.subscribe((state) => seen.push(state.mood));

    village.setMood('morning');
    village.setMood('morning');
    village.setMood('not-a-mood' as MoodId);

    expect(village.getState().mood).toBe('morning');
    expect(seen).toEqual(['morning']);
  });

  it('cycles through every mood in order and wraps', () => {
    const village = createVillageState();
    const moods: string[] = [];
    village.subscribe((state) => moods.push(state.mood));

    village.cycleMood();
    village.cycleMood();
    village.cycleMood();
    village.cycleMood();

    expect(moods).toEqual(['morning', 'aurora', 'midnight', 'twilight']);
    expect(village.getState().mood).toBe('twilight');
  });

  it('focuses every landmark and ignores repeats or invalid landmarks', () => {
    const village = createVillageState();
    const seen: string[] = [];
    village.subscribe((state) => seen.push(state.activeLandmark));

    village.focusLandmark('overview');
    village.focusLandmark('bakery');
    village.focusLandmark('train');
    village.focusLandmark('pond');
    village.focusLandmark('square');
    village.focusLandmark('not-a-landmark' as LandmarkId);

    expect(village.getState().activeLandmark).toBe('square');
    expect(seen).toEqual(['bakery', 'train', 'pond', 'square']);
  });

  it('toggles tour, photo mode, and audio independently', () => {
    const village = createVillageState();

    village.toggleTour();
    village.togglePhotoMode();
    village.toggleAudio();
    expect(village.getState()).toMatchObject({
      tourActive: true,
      photoMode: true,
      audioEnabled: true,
    });

    village.toggleTour();
    village.togglePhotoMode();
    village.toggleAudio();
    expect(village.getState()).toMatchObject({
      tourActive: false,
      photoMode: false,
      audioEnabled: false,
    });
  });

  it('notifies subscribers only for actual snapshot changes', () => {
    const village = createVillageState();
    let calls = 0;
    village.subscribe(() => {
      calls += 1;
    });

    expect(calls).toBe(0);
    village.update(0);
    village.setMood('twilight');
    village.focusLandmark('overview');
    expect(calls).toBe(0);

    village.toggleTour();
    expect(calls).toBe(1);
  });

  it('unsubscribes listeners and tolerates a repeated unsubscribe', () => {
    const village = createVillageState();
    let calls = 0;
    const unsubscribe = village.subscribe(() => {
      calls += 1;
    });

    village.toggleAudio();
    expect(calls).toBe(1);

    unsubscribe();
    unsubscribe();
    village.togglePhotoMode();
    expect(calls).toBe(1);
  });

  it('decays blizzard energy linearly to zero and repeated bursts reset it', () => {
    const village = createVillageState();

    village.triggerBlizzard();
    expect(village.getState().blizzardEnergy).toBe(1);

    village.update(0.25);
    expect(village.getState().blizzardEnergy).toBeCloseTo(0.75);

    village.triggerBlizzard();
    expect(village.getState().blizzardEnergy).toBe(1);

    village.update(0.4);
    expect(village.getState().blizzardEnergy).toBeCloseTo(0.6);
    village.update(1);
    expect(village.getState().blizzardEnergy).toBe(0);

    village.update(1);
    expect(village.getState().blizzardEnergy).toBe(0);
  });

  it('rejects negative and non-finite time deltas without changing state', () => {
    const village = createVillageState();
    village.triggerBlizzard();

    let calls = 0;
    village.subscribe(() => {
      calls += 1;
    });

    for (const delta of [-0.1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      village.update(delta);
    }

    expect(village.getState().blizzardEnergy).toBe(1);
    expect(calls).toBe(0);
  });
});
