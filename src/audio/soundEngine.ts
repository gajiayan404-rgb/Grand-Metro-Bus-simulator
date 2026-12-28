import type { BusState } from '../types/game';

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private hornOsc1: OscillatorNode | null = null;
  private hornOsc2: OscillatorNode | null = null;
  private hornGain: GainNode | null = null;

  private volume = 0.72;
  private muted = false;
  private initialized = false;
  private lastBlinkBeep = -1;
  private prevBrakeHigh = false;

  public unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;
      this.masterGain.connect(this.ctx.destination);

      // Engine harmonic synthesizer (warm diesel rumble + turbo / EV hum)
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0.08;
      const engineFilter = this.ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 260;

      this.engineOsc1 = this.ctx.createOscillator();
      this.engineOsc1.type = 'sawtooth';
      this.engineOsc1.frequency.value = 46;

      this.engineOsc2 = this.ctx.createOscillator();
      this.engineOsc2.type = 'triangle';
      this.engineOsc2.frequency.value = 92;

      this.engineOsc1.connect(engineFilter);
      this.engineOsc2.connect(engineFilter);
      engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.masterGain);
      this.engineOsc1.start();
      this.engineOsc2.start();

      // Rain white-noise filtered loop
      const bufSize = this.ctx.sampleRate * 2;
      const noiseBuf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      const rainSrc = this.ctx.createBufferSource();
      rainSrc.buffer = noiseBuf;
      rainSrc.loop = true;

      const rainFilter = this.ctx.createBiquadFilter();
      rainFilter.type = 'bandpass';
      rainFilter.frequency.value = 1600;
      rainFilter.Q.value = 0.7;

      this.rainGain = this.ctx.createGain();
      this.rainGain.gain.value = 0;
      rainSrc.connect(rainFilter);
      rainFilter.connect(this.rainGain);
      this.rainGain.connect(this.masterGain);
      rainSrc.start();

      // Dual-tone Air Horn
      this.hornGain = this.ctx.createGain();
      this.hornGain.gain.value = 0;
      this.hornOsc1 = this.ctx.createOscillator();
      this.hornOsc1.type = 'sawtooth';
      this.hornOsc1.frequency.value = 290;
      this.hornOsc2 = this.ctx.createOscillator();
      this.hornOsc2.type = 'sawtooth';
      this.hornOsc2.frequency.value = 365;
      const hornFilter = this.ctx.createBiquadFilter();
      hornFilter.type = 'lowpass';
      hornFilter.frequency.value = 1400;
      this.hornOsc1.connect(hornFilter);
      this.hornOsc2.connect(hornFilter);
      hornFilter.connect(this.hornGain);
      this.hornGain.connect(this.masterGain);
      this.hornOsc1.start();
      this.hornOsc2.start();

      this.initialized = true;
    } catch {
      // Audio unavailable
    }
  }

  public setVolume(volume: number, muted: boolean): void {
    this.volume = volume;
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : volume, this.ctx.currentTime, 0.05);
    }
  }

  public update(
    state: BusState,
    isElectric: boolean,
    isRaining: boolean,
    elapsedSec: number,
    isRunning: boolean
  ): void {
    if (!this.initialized || !this.ctx) return;
    const now = this.ctx.currentTime;

    if (!isRunning) {
      this.engineGain?.gain.setTargetAtTime(0, now, 0.1);
      this.hornGain?.gain.setTargetAtTime(0, now, 0.05);
      this.rainGain?.gain.setTargetAtTime(0, now, 0.1);
      return;
    }

    // Engine frequency & volume
    if (this.engineOsc1 && this.engineOsc2 && this.engineGain) {
      if (!state.engineRunning) {
        this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      } else if (isElectric) {
        const base = 110 + state.speedKmh * 3.8;
        this.engineOsc1.type = 'sine';
        this.engineOsc2.type = 'triangle';
        this.engineOsc1.frequency.setTargetAtTime(base, now, 0.05);
        this.engineOsc2.frequency.setTargetAtTime(base * 2.01, now, 0.05);
        this.engineGain.gain.setTargetAtTime(0.02 + state.rpm * 0.055, now, 0.06);
      } else {
        const base = 42 + state.rpm * 78;
        this.engineOsc1.type = 'sawtooth';
        this.engineOsc2.type = 'triangle';
        this.engineOsc1.frequency.setTargetAtTime(base, now, 0.06);
        this.engineOsc2.frequency.setTargetAtTime(base * 1.98, now, 0.06);
        this.engineGain.gain.setTargetAtTime(0.06 + state.throttle * 0.075 + state.rpm * 0.04, now, 0.06);
      }
    }

    // Air horn
    if (this.hornGain) {
      this.hornGain.gain.setTargetAtTime(state.hornActive ? 0.16 : 0, now, 0.02);
    }

    // Rain ambience
    if (this.rainGain) {
      this.rainGain.gain.setTargetAtTime(isRaining ? 0.085 : 0, now, 0.25);
    }

    // Turn signal relay click-tock
    const blinkStep = Math.floor(elapsedSec * 2.5);
    if ((state.leftBlinker || state.rightBlinker || state.hazards) && blinkStep !== this.lastBlinkBeep) {
      this.lastBlinkBeep = blinkStep;
      this.playTick(blinkStep % 2 === 0 ? 780 : 620, 0.022, 0.055);
    }

    // Air brake hiss on hard stop
    const brakingHard = (state.brake > 0.65 || state.handbrake) && state.speedKmh > 6;
    if (brakingHard && !this.prevBrakeHigh) {
      this.playAirHiss(0.08);
    }
    this.prevBrakeHigh = brakingHard;
  }

  public playDoorSound(open: boolean): void {
    this.playAirHiss(0.11);
    if (open) {
      this.playTone(880, 0.09, 0.12, 'sine');
      setTimeout(() => this.playTone(660, 0.14, 0.1, 'sine'), 110);
    } else {
      this.playTone(520, 0.08, 0.09, 'sine');
    }
  }

  public playStopChime(): void {
    this.playTone(784, 0.12, 0.14, 'triangle');
    setTimeout(() => this.playTone(1046.5, 0.24, 0.14, 'triangle'), 120);
  }

  public playCollision(intensity: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.22);
    g.gain.setValueAtTime(Math.min(0.32, 0.08 + intensity * 0.025), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  public playSuccessFanfare(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      setTimeout(() => this.playTone(freq, 0.22, 0.12, 'triangle'), idx * 110);
    });
  }

  private playTick(freq: number, dur: number, vol: number): void {
    this.playTone(freq, dur, vol, 'square');
  }

  private playTone(freq: number, dur: number, vol: number, type: OscillatorType): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  private playAirHiss(vol: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const len = Math.floor(this.ctx.sampleRate * 0.28);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'highpass';
    filt.frequency.value = 1800;
    const g = this.ctx.createGain();
    g.gain.value = vol;
    src.connect(filt);
    filt.connect(g);
    g.connect(this.masterGain);
    src.start(now);
  }
}
