import { describe, expect, it } from 'bun:test';
import { MOOD_IDS } from '../src/state/villageState';
import { interpolateMood, MOOD_PRESETS, type MoodPreset } from '../src/state/moodPresets';

type Tuple = readonly [number, number, number];

const TUPLE_KEYS = ['skyTop', 'skyBottom', 'keyColor', 'rimColor'] as const;
const SCALAR_KEYS = [
  'keyIntensity',
  'rimIntensity',
  'hemisphereIntensity',
  'bloomStrength',
  'bloomRadius',
  'bloomThreshold',
  'exposure',
  'envIntensity',
  'auroraOpacity',
] as const;

function srgbChannelToLinear(value: number): number {
  const channel = value / 255;
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function hexToLinear(hex: string): Tuple {
  return [
    srgbChannelToLinear(Number.parseInt(hex.slice(1, 3), 16)),
    srgbChannelToLinear(Number.parseInt(hex.slice(3, 5), 16)),
    srgbChannelToLinear(Number.parseInt(hex.slice(5, 7), 16)),
  ];
}

function expectTupleClose(actual: Tuple, expected: Tuple) {
  expect(actual).toHaveLength(3);
  for (let index = 0; index < 3; index += 1) {
    expect(actual[index]).toBeCloseTo(expected[index], 10);
  }
}

function expectNumericPresetClose(actual: MoodPreset, expected: MoodPreset) {
  for (const key of TUPLE_KEYS) {
    expectTupleClose(actual[key], expected[key]);
  }
  for (const key of SCALAR_KEYS) {
    expect(actual[key]).toBeCloseTo(expected[key], 10);
  }
}

describe('mood presets', () => {
  it('provides a complete finite preset for every mood', () => {
    expect(Object.keys(MOOD_PRESETS).sort()).toEqual([...MOOD_IDS].sort());

    for (const id of MOOD_IDS) {
      const preset = MOOD_PRESETS[id];
      expect(preset.name.length).toBeGreaterThan(0);
      for (const key of TUPLE_KEYS) {
        expect(preset[key]).toHaveLength(3);
        for (const channel of preset[key]) {
          expect(Number.isFinite(channel)).toBe(true);
          expect(channel).toBeGreaterThanOrEqual(0);
          expect(channel).toBeLessThanOrEqual(1);
        }
      }
      for (const key of SCALAR_KEYS) {
        expect(Number.isFinite(preset[key])).toBe(true);
      }
    }
  });

  it('converts the authored sRGB skies to normalized linear RGB', () => {
    expectTupleClose(MOOD_PRESETS.twilight.skyTop, hexToLinear('#0c1428'));
    expectTupleClose(MOOD_PRESETS.twilight.skyBottom, hexToLinear('#1d2d50'));
    expectTupleClose(MOOD_PRESETS.morning.skyTop, hexToLinear('#6b9ac4'));
    expectTupleClose(MOOD_PRESETS.morning.skyBottom, hexToLinear('#f9c5b4'));
    expectTupleClose(MOOD_PRESETS.aurora.skyTop, hexToLinear('#050a18'));
    expectTupleClose(MOOD_PRESETS.aurora.skyBottom, hexToLinear('#142843'));
    expectTupleClose(MOOD_PRESETS.midnight.skyTop, hexToLinear('#060712'));
    expectTupleClose(MOOD_PRESETS.midnight.skyBottom, hexToLinear('#20152a'));
  });

  it('uses the documented lighting, bloom, exposure, environment, and aurora values', () => {
    expect(MOOD_PRESETS.twilight).toMatchObject({
      keyIntensity: 2.1,
      rimIntensity: 0.9,
      hemisphereIntensity: 0.55,
      bloomStrength: 0.45,
      bloomRadius: 0.5,
      bloomThreshold: 1.05,
      exposure: 0.85,
      envIntensity: 0.06,
      auroraOpacity: 0,
    });
    expect(MOOD_PRESETS.morning).toMatchObject({
      keyIntensity: 2.5,
      rimIntensity: 0.6,
      hemisphereIntensity: 0.7,
      bloomStrength: 0.25,
      exposure: 0.85,
      envIntensity: 0.06,
      auroraOpacity: 0,
    });
    expect(MOOD_PRESETS.aurora).toMatchObject({
      keyIntensity: 1.2,
      rimIntensity: 1.1,
      hemisphereIntensity: 0.4,
      bloomStrength: 0.65,
      exposure: 0.85,
      envIntensity: 0.06,
      auroraOpacity: 1,
    });
    expect(MOOD_PRESETS.midnight).toMatchObject({
      keyIntensity: 0.8,
      rimIntensity: 0.5,
      hemisphereIntensity: 0.25,
      bloomStrength: 0.85,
      exposure: 0.85,
      envIntensity: 0.05,
      auroraOpacity: 0,
    });
  });

  it('keeps bloom threshold at least 1.05 across presets and transitions', () => {
    for (const id of MOOD_IDS) {
      expect(MOOD_PRESETS[id].bloomThreshold).toBeGreaterThanOrEqual(1.05);
    }

    for (const fromId of MOOD_IDS) {
      for (const toId of MOOD_IDS) {
        for (const t of [0, 0.25, 0.5, 0.75, 1]) {
          expect(interpolateMood(MOOD_PRESETS[fromId], MOOD_PRESETS[toId], t).bloomThreshold).toBeGreaterThanOrEqual(1.05);
        }
      }
    }
  });

  it('keeps exposure and environment intensity inside snow-safe bounds', () => {
    for (const id of MOOD_IDS) {
      expect(MOOD_PRESETS[id].exposure).toBeGreaterThanOrEqual(0.75);
      expect(MOOD_PRESETS[id].exposure).toBeLessThanOrEqual(1.05);
      expect(MOOD_PRESETS[id].envIntensity).toBeGreaterThanOrEqual(0.05);
      expect(MOOD_PRESETS[id].envIntensity).toBeLessThanOrEqual(0.15);
    }
  });

  it('gives every mood a distinct palette and bloom strength', () => {
    const bloomStrengths = new Set(MOOD_IDS.map((id) => MOOD_PRESETS[id].bloomStrength));
    expect(bloomStrengths.size).toBe(MOOD_IDS.length);

    for (let i = 0; i < MOOD_IDS.length; i += 1) {
      for (let j = i + 1; j < MOOD_IDS.length; j += 1) {
        const a = MOOD_PRESETS[MOOD_IDS[i]];
        const b = MOOD_PRESETS[MOOD_IDS[j]];
        const sharesPalette = TUPLE_KEYS.every((key) =>
          a[key].every((channel, index) => Math.abs(channel - b[key][index]) < 1e-10),
        );
        expect(sharesPalette).toBe(false);
      }
    }
  });
});

describe('interpolateMood', () => {
  it('hits both numeric endpoints while always taking the target name', () => {
    const from = MOOD_PRESETS.twilight;
    const to = MOOD_PRESETS.aurora;

    const start = interpolateMood(from, to, 0);
    expectNumericPresetClose(start, from);
    expect(start.name).toBe(to.name);

    const end = interpolateMood(from, to, 1);
    expect(end).toEqual(to);
    expect(end.name).toBe(to.name);
  });

  it('interpolates tuples and scalar fields at the midpoint', () => {
    const from = MOOD_PRESETS.twilight;
    const to = MOOD_PRESETS.morning;
    const midpoint = interpolateMood(from, to, 0.5);

    expect(midpoint.name).toBe(to.name);
    for (const key of TUPLE_KEYS) {
      for (let index = 0; index < 3; index += 1) {
        expect(midpoint[key][index]).toBeCloseTo((from[key][index] + to[key][index]) / 2, 10);
      }
    }
    for (const key of SCALAR_KEYS) {
      expect(midpoint[key]).toBeCloseTo((from[key] + to[key]) / 2, 10);
    }
  });

  it('keeps every interpolated pair bounded and clamps out-of-range t', () => {
    for (const fromId of MOOD_IDS) {
      for (const toId of MOOD_IDS) {
        const from = MOOD_PRESETS[fromId];
        const to = MOOD_PRESETS[toId];
        const middle = interpolateMood(from, to, 0.5);

        for (const key of TUPLE_KEYS) {
          for (let index = 0; index < 3; index += 1) {
            const min = Math.min(from[key][index], to[key][index]);
            const max = Math.max(from[key][index], to[key][index]);
            expect(middle[key][index]).toBeGreaterThanOrEqual(min - 1e-10);
            expect(middle[key][index]).toBeLessThanOrEqual(max + 1e-10);
          }
        }
        for (const key of SCALAR_KEYS) {
          const min = Math.min(from[key], to[key]);
          const max = Math.max(from[key], to[key]);
          expect(middle[key]).toBeGreaterThanOrEqual(min - 1e-10);
          expect(middle[key]).toBeLessThanOrEqual(max + 1e-10);
        }

        expectNumericPresetClose(interpolateMood(from, to, -1), from);
        expectNumericPresetClose(interpolateMood(from, to, 2), to);
      }
    }
  });
});
