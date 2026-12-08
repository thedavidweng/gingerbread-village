import type { LandmarkId } from '../state/villageState';

export type Soundscape = {
  setEnabled(enabled: boolean): Promise<void>;
  playLandmark(id: LandmarkId): void;
  update(dt: number): void;
  getTelemetry(): { audioContextState: string; audioNodeCount: number };
  dispose(): void;
};

type OwnedSource = AudioScheduledSourceNode;

type Voice = {
  nodes: AudioNode[];
  sources: OwnedSource[];
  endAt: number;
  finished: boolean;
};

const MASTER_LEVEL = 0.82;
const HEARTH_LEVEL = 0.028;
const FADE_SECONDS = 0.24;
const MAX_VOICES = 8;
const CHIME_NOTES = [523.25, 587.33, 659.25, 783.99];
const LANDMARK_CHIMES: Partial<Record<LandmarkId, number>> = {
  bakery: 659.25,
  pond: 523.25,
  square: 783.99,
};

function disconnect(node: AudioNode): void {
  node.disconnect();
}

function stopSource(source: OwnedSource): void {
  source.stop();
}

function createHearthBuffer(context: AudioContext): AudioBuffer {
  const seconds = 4;
  const length = Math.floor(context.sampleRate * seconds);
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const data = buffer.getChannelData(0);
  let seed = 0x2f6e2b1;
  let brown = 0;
  let crackle = 0;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };

  for (let i = 0; i < length; i++) {
    const white = random() * 2 - 1;
    brown = (brown + 0.018 * white) / 1.018;
    if (random() < 0.00042) crackle = 0.35 + random() * 0.65;
    crackle *= 0.992;
    const sample = brown * 2.45 + (random() * 2 - 1) * crackle * 0.42;
    data[i] = Math.max(-1, Math.min(1, sample));
  }
  return buffer;
}

export function createSoundscape(): Soundscape {
  let context: AudioContext | null = null;
  let masterGain: GainNode | null = null;
  let hearthSource: AudioBufferSourceNode | null = null;
  let disposed = false;
  let desiredEnabled = false;
  let requestVersion = 0;
  let chimeClock = 0;
  let nextChimeAt = 3;
  let chimeIndex = 0;
  const ownedNodes = new Set<AudioNode>();
  const voices: Voice[] = [];

  function own<T extends AudioNode>(node: T): T {
    ownedNodes.add(node);
    return node;
  }

  function releaseNodes(nodes: AudioNode[]): void {
    for (const node of nodes) {
      disconnect(node);
      ownedNodes.delete(node);
    }
  }

  function finishVoice(voice: Voice): void {
    if (voice.finished) return;
    voice.finished = true;
    const index = voices.indexOf(voice);
    if (index >= 0) voices.splice(index, 1);
    releaseNodes(voice.nodes);
  }

  function forceVoice(voice: Voice): void {
    if (voice.finished) return;
    for (const source of voice.sources) stopSource(source);
    finishVoice(voice);
  }

  function addVoice(nodes: AudioNode[], sources: OwnedSource[], endAt: number): void {
    const voice: Voice = { nodes, sources, endAt, finished: false };
    sources[0].onended = () => finishVoice(voice);
    voices.push(voice);
    while (voices.length > MAX_VOICES) forceVoice(voices[0]);
  }

  function createContext(): void {
    context = new AudioContext();
    masterGain = own(context.createGain());
    masterGain.gain.value = 0;
    masterGain.connect(context.destination);

    const filter = own(context.createBiquadFilter());
    filter.type = 'lowpass';
    filter.frequency.value = 620;
    filter.Q.value = 0.45;
    const hearthGain = own(context.createGain());
    hearthGain.gain.value = HEARTH_LEVEL;
    hearthSource = own(context.createBufferSource());
    hearthSource.buffer = createHearthBuffer(context);
    hearthSource.loop = true;
    hearthSource.connect(filter);
    filter.connect(hearthGain);
    hearthGain.connect(masterGain);
    hearthSource.start();
  }

  function rampMaster(enabled: boolean): void {
    if (!context || !masterGain) return;
    const now = context.currentTime;
    const gain = masterGain.gain;
    const target = enabled ? MASTER_LEVEL : 0;
    const currentValue = gain.value;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(currentValue, now);
    gain.linearRampToValueAtTime(target, now + FADE_SECONDS);
  }

  function playCelesta(frequency: number): void {
    if (!context || !masterGain) return;
    const now = context.currentTime + 0.015;
    const duration = 1.65;
    const carrier = own(context.createOscillator());
    carrier.type = 'sine';
    carrier.frequency.value = frequency;
    const harmonic = own(context.createOscillator());
    harmonic.type = 'sine';
    harmonic.frequency.value = frequency * 2.01;
    const harmonicGain = own(context.createGain());
    harmonicGain.gain.value = 0.28;
    const envelope = own(context.createGain());
    envelope.gain.setValueAtTime(0.0001, now);
    envelope.gain.linearRampToValueAtTime(0.07, now + 0.018);
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    carrier.connect(envelope);
    harmonic.connect(harmonicGain);
    harmonicGain.connect(envelope);
    envelope.connect(masterGain);
    carrier.start(now);
    harmonic.start(now);
    carrier.stop(now + duration);
    harmonic.stop(now + duration);
    addVoice([carrier, harmonic, harmonicGain, envelope], [carrier, harmonic], now + duration);
  }

  function playSteamWhistle(): void {
    if (!context || !masterGain) return;
    const now = context.currentTime + 0.015;
    const duration = 1.7;
    const low = own(context.createOscillator());
    low.type = 'triangle';
    low.frequency.setValueAtTime(392, now);
    low.frequency.setValueAtTime(466.16, now + 0.56);
    const high = own(context.createOscillator());
    high.type = 'triangle';
    high.frequency.setValueAtTime(523.25, now);
    high.frequency.setValueAtTime(622.25, now + 0.56);
    const envelope = own(context.createGain());
    envelope.gain.setValueAtTime(0.0001, now);
    envelope.gain.linearRampToValueAtTime(0.055, now + 0.045);
    envelope.gain.setValueAtTime(0.055, now + 1.05);
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    low.connect(envelope);
    high.connect(envelope);
    envelope.connect(masterGain);
    low.start(now);
    high.start(now);
    low.stop(now + duration);
    high.stop(now + duration);
    addVoice([low, high, envelope], [low, high], now + duration);
  }

  function pruneVoices(): void {
    if (!context) return;
    const now = context.currentTime;
    for (const voice of [...voices]) {
      if (now > voice.endAt + 0.15) forceVoice(voice);
    }
  }

  function canPlay(): boolean {
    return !disposed && desiredEnabled && context !== null && masterGain !== null;
  }

  return {
    async setEnabled(enabled: boolean): Promise<void> {
      if (disposed) return;
      desiredEnabled = enabled;
      const version = ++requestVersion;
      try {
        if (enabled && !context) createContext();
        rampMaster(enabled);
        if (enabled && context?.state === 'suspended') await context.resume();
        if (!disposed && version === requestVersion) rampMaster(desiredEnabled);
      } catch (error) {
        if (disposed || version !== requestVersion) return;
        desiredEnabled = false;
        rampMaster(false);
        throw error;
      }
    },

    playLandmark(id: LandmarkId): void {
      if (!canPlay()) return;
      if (id === 'train') {
        playSteamWhistle();
        return;
      }
      const frequency = LANDMARK_CHIMES[id];
      if (frequency) playCelesta(frequency);
    },

    update(dt: number): void {
      if (disposed || !Number.isFinite(dt) || dt <= 0) return;
      pruneVoices();
      if (!canPlay()) return;
      chimeClock += dt;
      if (chimeClock < nextChimeAt) return;
      playCelesta(CHIME_NOTES[chimeIndex % CHIME_NOTES.length]);
      chimeIndex++;
      do {
        nextChimeAt += 7.4 + (chimeIndex % 3) * 0.65;
      } while (nextChimeAt <= chimeClock);
    },

    getTelemetry() {
      return {
        audioContextState: disposed ? 'closed' : context?.state ?? 'uninitialized',
        audioNodeCount: ownedNodes.size,
      };
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      desiredEnabled = false;
      requestVersion++;
      for (const voice of [...voices]) forceVoice(voice);
      if (hearthSource) stopSource(hearthSource);
      for (const node of [...ownedNodes]) disconnect(node);
      ownedNodes.clear();
      const closingContext = context;
      context = null;
      masterGain = null;
      hearthSource = null;
      if (closingContext) void closingContext.close();
    },
  };
}
