import { expect, it } from 'bun:test';
import { createSoundscape } from '../src/interaction/soundscape';

it('holds the current gain with standard automation and mutes after a rejected resume', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'AudioContext');
  const calls: unknown[][] = [];
  let rejectResume = false;
  const parameter = () => ({
    value: 0,
    cancelScheduledValues(time: number) { calls.push(['cancel', time]); },
    setValueAtTime(value: number, time: number) { calls.push(['hold', value, time]); },
    linearRampToValueAtTime(value: number, time: number) { calls.push(['ramp', value, time]); },
  });
  const master = parameter();
  class TestAudioContext {
    currentTime = 3;
    sampleRate = 10;
    state = 'suspended';
    destination = {};
    gains = 0;
    createGain() {
      return { gain: this.gains++ === 0 ? master : parameter(), connect() {}, disconnect() {} };
    }
    createBiquadFilter() {
      return { frequency: parameter(), Q: parameter(), connect() {}, disconnect() {} };
    }
    createBuffer() { return { getChannelData: () => new Float32Array(40) }; }
    createBufferSource() { return { connect() {}, disconnect() {}, start() {}, stop() {} }; }
    async resume() {
      if (rejectResume) throw new Error('Audio unavailable');
      this.state = 'running';
    }
    async close() { this.state = 'closed'; }
  }
  Object.defineProperty(globalThis, 'AudioContext', { configurable: true, value: TestAudioContext });
  const sound = createSoundscape();
  try {
    await sound.setEnabled(true);
    expect(calls.slice(0, 3)).toEqual([['cancel', 3], ['hold', 0, 3], ['ramp', 0.82, 3.24]]);
    master.value = 0.37;
    calls.length = 0;
    await sound.setEnabled(false);
    expect(calls.slice(0, 3)).toEqual([['cancel', 3], ['hold', 0.37, 3], ['ramp', 0, 3.24]]);
    sound.dispose();

    rejectResume = true;
    const unavailable = createSoundscape();
    try {
      await expect(unavailable.setEnabled(true)).rejects.toThrow('Audio unavailable');
      expect(calls.at(-1)).toEqual(['ramp', 0, 3.24]);
      unavailable.playLandmark('train');
      unavailable.update(20);
      expect(unavailable.getTelemetry().audioNodeCount).toBe(4);
    } finally { unavailable.dispose(); }
  } finally {
    sound.dispose();
    if (descriptor) Object.defineProperty(globalThis, 'AudioContext', descriptor);
    else Reflect.deleteProperty(globalThis, 'AudioContext');
  }
});
