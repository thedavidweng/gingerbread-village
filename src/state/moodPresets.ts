import type { MoodId } from './villageState';

type LinearRgb = readonly [number, number, number];

export type MoodPreset = {
  name: string;
  skyTop: LinearRgb;
  skyBottom: LinearRgb;
  keyColor: LinearRgb;
  rimColor: LinearRgb;
  keyIntensity: number;
  rimIntensity: number;
  hemisphereIntensity: number;
  bloomStrength: number;
  bloomRadius: number;
  bloomThreshold: number;
  exposure: number;
  envIntensity: number;
  auroraOpacity: number;
};

function srgbChannelToLinear(value: number): number {
  const channel = value / 255;
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function hexToLinear(hex: string): LinearRgb {
  return [
    srgbChannelToLinear(Number.parseInt(hex.slice(1, 3), 16)),
    srgbChannelToLinear(Number.parseInt(hex.slice(3, 5), 16)),
    srgbChannelToLinear(Number.parseInt(hex.slice(5, 7), 16)),
  ];
}

export const MOOD_PRESETS: Record<MoodId, MoodPreset> = {
  twilight: {
    name: 'Cozy Twilight',
    skyTop: hexToLinear('#0c1428'),
    skyBottom: hexToLinear('#1d2d50'),
    keyColor: hexToLinear('#ffd29a'),
    rimColor: hexToLinear('#719dff'),
    keyIntensity: 2.1,
    rimIntensity: 0.9,
    hemisphereIntensity: 0.55,
    bloomStrength: 0.45,
    bloomRadius: 0.5,
    bloomThreshold: 1.05,
    exposure: 0.85,
    envIntensity: 0.06,
    auroraOpacity: 0,
  },
  morning: {
    name: 'Golden Morning',
    skyTop: hexToLinear('#6b9ac4'),
    skyBottom: hexToLinear('#f9c5b4'),
    keyColor: hexToLinear('#ffd166'),
    rimColor: hexToLinear('#9fc7ff'),
    keyIntensity: 2.5,
    rimIntensity: 0.6,
    hemisphereIntensity: 0.7,
    bloomStrength: 0.25,
    bloomRadius: 0.5,
    bloomThreshold: 1.05,
    exposure: 0.85,
    envIntensity: 0.06,
    auroraOpacity: 0,
  },
  aurora: {
    name: 'Northern Lights',
    skyTop: hexToLinear('#050a18'),
    skyBottom: hexToLinear('#142843'),
    keyColor: hexToLinear('#9fffd6'),
    rimColor: hexToLinear('#a78bfa'),
    keyIntensity: 1.2,
    rimIntensity: 1.1,
    hemisphereIntensity: 0.4,
    bloomStrength: 0.65,
    bloomRadius: 0.5,
    bloomThreshold: 1.05,
    exposure: 0.85,
    envIntensity: 0.06,
    auroraOpacity: 1,
  },
  midnight: {
    name: 'Oven-Fresh Midnight',
    skyTop: hexToLinear('#060712'),
    skyBottom: hexToLinear('#20152a'),
    keyColor: hexToLinear('#ff9f5a'),
    rimColor: hexToLinear('#6f7fd0'),
    keyIntensity: 0.8,
    rimIntensity: 0.5,
    hemisphereIntensity: 0.25,
    bloomStrength: 0.85,
    bloomRadius: 0.5,
    bloomThreshold: 1.05,
    exposure: 0.85,
    envIntensity: 0.05,
    auroraOpacity: 0,
  },
};

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const lerp = (from: number, to: number, t: number) => (t === 0 ? from : t === 1 ? to : from + (to - from) * t);
const lerpRgb = (from: LinearRgb, to: LinearRgb, t: number): LinearRgb => [
  lerp(from[0], to[0], t),
  lerp(from[1], to[1], t),
  lerp(from[2], to[2], t),
];

export function interpolateMood(from: MoodPreset, to: MoodPreset, t: number): MoodPreset {
  const amount = clamp01(t);

  return {
    name: to.name,
    skyTop: lerpRgb(from.skyTop, to.skyTop, amount),
    skyBottom: lerpRgb(from.skyBottom, to.skyBottom, amount),
    keyColor: lerpRgb(from.keyColor, to.keyColor, amount),
    rimColor: lerpRgb(from.rimColor, to.rimColor, amount),
    keyIntensity: lerp(from.keyIntensity, to.keyIntensity, amount),
    rimIntensity: lerp(from.rimIntensity, to.rimIntensity, amount),
    hemisphereIntensity: lerp(from.hemisphereIntensity, to.hemisphereIntensity, amount),
    bloomStrength: lerp(from.bloomStrength, to.bloomStrength, amount),
    bloomRadius: lerp(from.bloomRadius, to.bloomRadius, amount),
    bloomThreshold: lerp(from.bloomThreshold, to.bloomThreshold, amount),
    exposure: lerp(from.exposure, to.exposure, amount),
    envIntensity: lerp(from.envIntensity, to.envIntensity, amount),
    auroraOpacity: lerp(from.auroraOpacity, to.auroraOpacity, amount),
  };
}
