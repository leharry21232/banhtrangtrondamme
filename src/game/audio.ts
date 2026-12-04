export type BgmMode =
  | 'NONE'
  | 'CHILL_LOFI'
  | 'CHAOTIC_RAID'
  | 'RUSH_HOUR'
  | 'MYSTIC_TAROT'
  | 'BOSS_DUEL';

export interface AudioSettings {
  muted: boolean;
  master: number; // 0..1
  bgm: number; // 0..1
  sfx: number; // 0..1
}

const STORAGE_KEY = 'gamehaha2_audio_settings_v2';
const LEGACY_STORAGE_KEY = 'gamehaha2_audio_settings';
const DEFAULT_SETTINGS: AudioSettings = {
  muted: false,
  master: 1.0,
  bgm: 0.95,
  sfx: 0.9,
};

function clamp01(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
}

function toPerceptualGain(linear01: number): number {
  const c = clamp01(linear01);
  return c * c;
}

/**
 * Drop-in replacement for src/game/audio.ts in leharry21232/gamehaha2.
 * - Master / BGM / SFX gain buses + DynamicsCompressorNode (chống rè/clipping)
 * - 1 shared noise AudioBuffer dùng chung (không cấp phát bộ nhớ khi spam SFX)
 * - Attack/Release envelope chống click/pop cho mọi âm thanh
 * - Cooldown throttling + biến thiên cao độ tự nhiên
 * - Khắc phục lỗi gọi syncBgmGain() 60Hz trong updateBgm()
 * - Tự động suspend khi ẩn tab & lưu cấu hình âm lượng vào localStorage
 */
export class GameAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private bgmDuckGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private sharedNoiseBuffer: AudioBuffer | null = null;
  private lofiDryBus: BiquadFilterNode | null = null;
  private lofiSendBus: GainNode | null = null;

  private settings: AudioSettings = this.loadSettings();
  private cooldowns = new Map<string, number>();
  private lastSirenStep = -1;
  private lastBgmDuckTarget = -1;
  private visibilityBound = false;

  private bgmMode: BgmMode = 'NONE';
  private bgmStep = 0;
  private lofiCycle = 0;
  private bgmNextTime = 0;

  private loadSettings(): AudioSettings {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<AudioSettings>;
        return {
          muted: typeof parsed.muted === 'boolean' ? parsed.muted : DEFAULT_SETTINGS.muted,
          master: typeof parsed.master === 'number' ? clamp01(parsed.master) : DEFAULT_SETTINGS.master,
          bgm: typeof parsed.bgm === 'number' ? clamp01(parsed.bgm) : DEFAULT_SETTINGS.bgm,
          sfx: typeof parsed.sfx === 'number' ? clamp01(parsed.sfx) : DEFAULT_SETTINGS.sfx,
        };
      }
      const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacy) {
        const parsed = JSON.parse(legacy) as Partial<AudioSettings>;
        if (typeof parsed.muted === 'boolean') {
          return { ...DEFAULT_SETTINGS, muted: parsed.muted };
        }
      }
    } catch {
      // Ignore storage errors
    }
    return { ...DEFAULT_SETTINGS };
  }

  private saveSettings(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
    } catch {
      // Ignore storage errors
    }
  }

  public getSettings(): AudioSettings {
    return { ...this.settings };
  }

  public setVolumes(partial: Partial<AudioSettings>): AudioSettings {
    this.settings = {
      muted: typeof partial.muted === 'boolean' ? partial.muted : this.settings.muted,
      master: typeof partial.master === 'number' ? clamp01(partial.master) : this.settings.master,
      bgm: typeof partial.bgm === 'number' ? clamp01(partial.bgm) : this.settings.bgm,
      sfx: typeof partial.sfx === 'number' ? clamp01(partial.sfx) : this.settings.sfx,
    };
    this.saveSettings();
    this.applyVolumeGains();
    return { ...this.settings };
  }

  public isMuted(): boolean {
    return this.settings.muted;
  }

  private onStateChange: (() => void) | null = null;
  private unlockedAtMs = 0;

  public setOnStateChange(cb: (() => void) | null): void {
    this.onStateChange = cb;
  }

  public isUnlocked(): boolean {
    return Boolean(this.ctx && this.ctx.state === 'running');
  }

  public setMuted(muted: boolean): void {
    this.setVolumes({ muted });
    if (!muted) {
      this.unlock();
    }
  }

  public toggleMute(): boolean {
    // If browser autoplay is still holding AudioContext suspended (or just unlocked
    // on pointerdown of this exact same click), keep audio unmuted instead of muting.
    if (!this.settings.muted && (!this.isUnlocked() || performance.now() - this.unlockedAtMs < 400)) {
      this.unlock();
      return false;
    }
    const next = !this.settings.muted;
    this.setVolumes({ muted: next });
    if (!next) {
      this.unlock();
    }
    return next;
  }

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
        this.ctx.onstatechange = () => {
          if (this.ctx?.state === 'running') {
            this.unlockedAtMs = performance.now();
          }
          this.onStateChange?.();
        };
      }
    }
    this.ensureGraph();
    this.bindVisibilityLifecycle();
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().then(() => {
        this.unlockedAtMs = performance.now();
        this.applyVolumeGains();
        this.onStateChange?.();
      }).catch(() => {
        // Autoplay policy will unlock on the next user gesture.
      });
    } else if (this.ctx && this.ctx.state === 'running') {
      this.applyVolumeGains();
    }
  }

  private bindVisibilityLifecycle(): void {
    if (this.visibilityBound || typeof document === 'undefined') return;
    this.visibilityBound = true;
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) {
        if (this.ctx.state === 'running') void this.ctx.suspend();
      } else if (!this.settings.muted && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
    });
  }

  private ensureGraph(): void {
    if (!this.ctx) return;
    if (!this.masterGain) {
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -9;
      this.compressor.knee.value = 16;
      this.compressor.ratio.value = 4.5;
      this.compressor.attack.value = 0.004;
      this.compressor.release.value = 0.16;

      this.masterGain = this.ctx.createGain();
      this.bgmGain = this.ctx.createGain();
      this.bgmDuckGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();
      this.bgmDuckGain.gain.value = 0;

      this.bgmDuckGain.connect(this.bgmGain);
      this.bgmGain.connect(this.masterGain);
      this.sfxGain.connect(this.masterGain);
      this.masterGain.connect(this.compressor);
      this.compressor.connect(this.ctx.destination);

      // Warm musical bus for CHILL_LOFI / MYSTIC_TAROT (bright enough for laptop & phone speakers)
      this.lofiDryBus = this.ctx.createBiquadFilter();
      this.lofiDryBus.type = 'lowpass';
      this.lofiDryBus.frequency.value = 5600;
      this.lofiDryBus.Q.value = 0.5;
      this.lofiDryBus.connect(this.bgmDuckGain);

      this.lofiSendBus = this.ctx.createGain();
      this.lofiSendBus.gain.value = 1;

      // 1) Lush warm stereo room reverb
      const reverb = this.ctx.createConvolver();
      reverb.buffer = this.createWarmReverbBuffer(this.ctx, 1.75, 2.5);
      const reverbFilter = this.ctx.createBiquadFilter();
      reverbFilter.type = 'lowpass';
      reverbFilter.frequency.value = 2600;
      const reverbWet = this.ctx.createGain();
      reverbWet.gain.value = 0.45;
      this.lofiSendBus.connect(reverb);
      reverb.connect(reverbFilter);
      reverbFilter.connect(reverbWet);
      reverbWet.connect(this.bgmDuckGain);

      // 2) Dotted-eighth tape echo synced to 78 BPM (~0.577s)
      const delay = this.ctx.createDelay(1.2);
      delay.delayTime.value = (60 / 78) * 0.75;
      const delayFilter = this.ctx.createBiquadFilter();
      delayFilter.type = 'lowpass';
      delayFilter.frequency.value = 1850;
      const delayFeedback = this.ctx.createGain();
      delayFeedback.gain.value = 0.3;
      const delayWet = this.ctx.createGain();
      delayWet.gain.value = 0.28;
      this.lofiSendBus.connect(delay);
      delay.connect(delayFilter);
      delayFilter.connect(delayFeedback);
      delayFeedback.connect(delay);
      delayFilter.connect(delayWet);
      delayWet.connect(this.bgmDuckGain);

      this.applyVolumeGains();
    }

    if (!this.sharedNoiseBuffer) {
      const len = Math.floor(this.ctx.sampleRate * 0.5);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.sharedNoiseBuffer = buf;
    }
  }

  private createWarmReverbBuffer(ctx: AudioContext, durationSec: number, decay: number): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      let prev = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const env = Math.pow(1 - t, decay);
        // One-pole lowpass smoothing for dark, cozy room tail
        const white = (Math.random() * 2 - 1) * env;
        prev = prev * 0.78 + white * 0.22;
        data[i] = prev;
      }
    }
    return impulse;
  }

  private applyVolumeGains(): void {
    if (!this.ctx || !this.masterGain || !this.bgmGain || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(
      this.settings.muted ? 0 : toPerceptualGain(this.settings.master),
      now,
      0.02
    );
    this.bgmGain.gain.cancelScheduledValues(now);
    this.bgmGain.gain.setTargetAtTime(toPerceptualGain(this.settings.bgm), now, 0.03);
    this.sfxGain.gain.cancelScheduledValues(now);
    this.sfxGain.gain.setTargetAtTime(toPerceptualGain(this.settings.sfx), now, 0.02);
  }

  private setBgmDuckTarget(target: number): void {
    if (!this.ctx || !this.bgmDuckGain) return;
    const effective = this.settings.muted ? 0 : target;
    if (Math.abs(effective - this.lastBgmDuckTarget) < 0.001) return;
    this.lastBgmDuckTarget = effective;
    const now = this.ctx.currentTime;
    this.bgmDuckGain.gain.cancelScheduledValues(now);
    this.bgmDuckGain.gain.setTargetAtTime(effective, now, 0.08);
  }

  private getReadySfxBus(): { ctx: AudioContext; bus: GainNode } | null {
    if (this.settings.muted || this.settings.master <= 0 || this.settings.sfx <= 0) return null;
    if (!this.ctx) this.unlock();
    if (!this.ctx || this.ctx.state === 'suspended') return null;
    this.ensureGraph();
    if (!this.sfxGain) return null;
    return { ctx: this.ctx, bus: this.sfxGain };
  }

  private canPlay(key: string, minIntervalMs: number): boolean {
    const now = performance.now();
    const prev = this.cooldowns.get(key) ?? 0;
    if (now - prev < minIntervalMs) return false;
    this.cooldowns.set(key, now);
    return true;
  }

  private applyEnvelope(
    gainParam: AudioParam,
    startTime: number,
    peak: number,
    duration: number,
    attack = 0.005
  ): void {
    const safeDur = Math.max(attack + 0.012, duration);
    gainParam.setValueAtTime(0.0001, startTime);
    gainParam.linearRampToValueAtTime(peak, startTime + attack);
    gainParam.exponentialRampToValueAtTime(0.0001, startTime + safeDur);
  }

  private playFilteredNoise(
    ctx: AudioContext,
    bus: AudioNode,
    startTime: number,
    duration: number,
    peak: number,
    filterType: BiquadFilterType,
    freq: number,
    q = 1.0,
    attack = 0.004
  ): void {
    if (!this.sharedNoiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = this.sharedNoiseBuffer;
    const offset = Math.random() * Math.max(0.01, this.sharedNoiseBuffer.duration - duration - 0.02);

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, startTime);
    filter.Q.setValueAtTime(q, startTime);

    const g = ctx.createGain();
    this.applyEnvelope(g.gain, startTime, peak, duration, attack);

    src.connect(filter);
    filter.connect(g);
    g.connect(bus);
    src.start(startTime, offset, duration + 0.015);
  }

  public stopBgm(): void {
    this.bgmMode = 'NONE';
    this.setBgmDuckTarget(0);
  }

  public updateBgm(mode: BgmMode, ducked = false): void {
    if (this.settings.muted || mode === 'NONE') {
      if (this.bgmMode !== 'NONE') this.bgmMode = 'NONE';
      this.setBgmDuckTarget(0);
      return;
    }
    if (!this.ctx || this.ctx.state === 'suspended') return;
    this.ensureGraph();
    const bus = this.bgmDuckGain;
    if (!bus) return;

    const now = this.ctx.currentTime;
    if (mode !== this.bgmMode) {
      this.bgmMode = mode;
      this.bgmStep = 0;
      this.lofiCycle = 0;
      this.bgmNextTime = now + 0.03;
    }

    const baseVolMap: Record<Exclude<BgmMode, 'NONE'>, number> = {
      CHILL_LOFI: 1.85,
      CHAOTIC_RAID: 1.45,
      RUSH_HOUR: 1.55,
      MYSTIC_TAROT: 1.75,
      BOSS_DUEL: 1.5,
    };
    const baseVol = baseVolMap[mode];
    this.setBgmDuckTarget(ducked ? baseVol * 0.45 : baseVol);

    if (this.bgmNextTime < now - 0.15) {
      this.bgmNextTime = now + 0.02;
    }

    const lookahead = 0.14;
    while (this.bgmNextTime < now + lookahead) {
      switch (this.bgmMode) {
        case 'CHILL_LOFI': {
          this.scheduleChillLofiStep(this.ctx, bus, this.bgmStep, this.bgmNextTime);
          const baseStep = 60 / 78 / 4;
          const swingOffset = this.bgmStep % 2 === 0 ? 0.018 : -0.018;
          this.bgmNextTime += baseStep + swingOffset;
          this.bgmStep = (this.bgmStep + 1) % 128;
          if (this.bgmStep === 0) {
            this.lofiCycle = (this.lofiCycle + 1) % 2;
          }
          break;
        }
        case 'CHAOTIC_RAID':
          this.scheduleChaoticRaidStep(this.ctx, bus, this.bgmStep, this.bgmNextTime);
          this.bgmNextTime += 60 / 164 / 4;
          this.bgmStep = (this.bgmStep + 1) % 32;
          break;
        case 'RUSH_HOUR':
          this.scheduleRushHourStep(this.ctx, bus, this.bgmStep, this.bgmNextTime);
          this.bgmNextTime += 60 / 118 / 4;
          this.bgmStep = (this.bgmStep + 1) % 64;
          break;
        case 'MYSTIC_TAROT':
          this.scheduleMysticTarotStep(this.ctx, bus, this.bgmStep, this.bgmNextTime);
          this.bgmNextTime += 60 / 62 / 4;
          this.bgmStep = (this.bgmStep + 1) % 64;
          break;
        case 'BOSS_DUEL':
          this.scheduleBossDuelStep(this.ctx, bus, this.bgmStep, this.bgmNextTime);
          this.bgmNextTime += 60 / 148 / 4;
          this.bgmStep = (this.bgmStep + 1) % 64;
          break;
      }
    }
  }

  private playWarmPad(
    ctx: AudioContext,
    dryBus: AudioNode,
    sendBus: AudioNode | null,
    freqs: number[],
    time: number,
    duration: number,
    velocity: number
  ): void {
    freqs.slice(0, 4).forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, time);
      osc.detune.setValueAtTime((i - 1.5) * 7, time);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(680, time);
      filter.frequency.linearRampToValueAtTime(920, time + duration * 0.45);
      filter.frequency.exponentialRampToValueAtTime(480, time + duration);
      this.applyEnvelope(g.gain, time, velocity, duration, 0.32);
      osc.connect(filter);
      filter.connect(g);
      g.connect(dryBus);
      if (sendBus) g.connect(sendBus);
      osc.start(time);
      osc.stop(time + duration + 0.05);
    });
  }

  private playRhodesChord(
    ctx: AudioContext,
    dryBus: AudioNode,
    sendBus: AudioNode | null,
    freqs: number[],
    time: number,
    duration: number,
    velocity: number,
    step: number
  ): void {
    freqs.forEach((freq, i) => {
      const t = time + i * 0.016;
      const tapeDrift = Math.sin((step + i * 1.7) * 0.35) * 4;

      const bodyOsc = ctx.createOscillator();
      const bodyFilter = ctx.createBiquadFilter();
      const bodyGain = ctx.createGain();
      bodyOsc.type = i === 0 ? 'sine' : 'triangle';
      bodyOsc.frequency.setValueAtTime(freq, t);
      bodyOsc.detune.setValueAtTime(tapeDrift, t);

      bodyFilter.type = 'lowpass';
      bodyFilter.frequency.setValueAtTime(i === 0 ? 900 : 1950, t);
      bodyFilter.frequency.exponentialRampToValueAtTime(620, t + duration);

      const noteAmp = i === 0 ? velocity * 1.15 : velocity * (1 - i * 0.06);
      this.applyEnvelope(bodyGain.gain, t, noteAmp, duration, 0.02);

      bodyOsc.connect(bodyFilter);
      bodyFilter.connect(bodyGain);
      bodyGain.connect(dryBus);
      if (sendBus && i > 0) bodyGain.connect(sendBus);
      bodyOsc.start(t);
      bodyOsc.stop(t + duration + 0.04);

      if (i > 0) {
        const tineOsc = ctx.createOscillator();
        const tineGain = ctx.createGain();
        tineOsc.type = 'sine';
        tineOsc.frequency.setValueAtTime(freq * 2, t);
        tineOsc.detune.setValueAtTime(tapeDrift + 2, t);
        const tineDur = Math.min(0.32, duration * 0.35);
        this.applyEnvelope(tineGain.gain, t, noteAmp * 0.28, tineDur, 0.006);
        tineOsc.connect(tineGain);
        tineGain.connect(dryBus);
        if (sendBus) tineGain.connect(sendBus);
        tineOsc.start(t);
        tineOsc.stop(t + tineDur + 0.03);
      }
    });
  }

  private playGuitarPluck(
    ctx: AudioContext,
    dryBus: AudioNode,
    sendBus: AudioNode | null,
    freq: number,
    time: number,
    duration: number,
    velocity: number
  ): void {
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, time);
    osc.detune.setValueAtTime((Math.random() - 0.5) * 3, time);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2400, time);
    filter.frequency.exponentialRampToValueAtTime(780, time + duration);
    this.applyEnvelope(g.gain, time, velocity, duration, 0.006);
    osc.connect(filter);
    filter.connect(g);
    g.connect(dryBus);
    if (sendBus) g.connect(sendBus);
    osc.start(time);
    osc.stop(time + duration + 0.03);
  }

  private playLofiBass(
    ctx: AudioContext,
    dryBus: AudioNode,
    freq: number,
    time: number,
    duration: number,
    velocity: number
  ): void {
    const osc = ctx.createOscillator();
    const sub = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, time);
    sub.type = 'sine';
    sub.frequency.setValueAtTime(freq, time);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, time);
    filter.frequency.exponentialRampToValueAtTime(180, time + duration);
    this.applyEnvelope(g.gain, time, velocity, duration, 0.012);
    osc.connect(filter);
    sub.connect(g);
    filter.connect(g);
    g.connect(dryBus);
    osc.start(time);
    sub.start(time);
    osc.stop(time + duration + 0.03);
    sub.stop(time + duration + 0.03);
  }

  private playLofiMelodyNote(
    ctx: AudioContext,
    dryBus: AudioNode,
    sendBus: AudioNode | null,
    freq: number,
    time: number,
    duration: number,
    velocity: number
  ): void {
    const t = time + 0.004;
    const osc = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc2.type = 'sine';
    osc.frequency.setValueAtTime(freq, t);
    osc2.frequency.setValueAtTime(freq, t);
    osc2.detune.setValueAtTime(5, t);

    // Gentle singing vibrato on longer notes
    if (duration >= 0.45) {
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(5.2, t);
      lfoGain.gain.setValueAtTime(0, t);
      lfoGain.gain.linearRampToValueAtTime(6, t + Math.min(0.25, duration * 0.45));
      lfo.connect(lfoGain);
      lfoGain.connect(osc.detune);
      lfoGain.connect(osc2.detune);
      lfo.start(t);
      lfo.stop(t + duration + 0.05);
    }

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2600, t);
    filter.frequency.exponentialRampToValueAtTime(1400, t + duration);
    this.applyEnvelope(g.gain, t, velocity, duration, 0.015);
    osc.connect(filter);
    osc2.connect(filter);
    filter.connect(g);
    g.connect(dryBus);
    if (sendBus) g.connect(sendBus);
    osc.start(t);
    osc2.start(t);
    osc.stop(t + duration + 0.05);
    osc2.stop(t + duration + 0.05);
  }

  private scheduleChillLofiStep(ctx: AudioContext, bus: GainNode, step: number, time: number): void {
    const dryBus: AudioNode = this.lofiDryBus ?? bus;
    const sendBus: AudioNode | null = this.lofiSendBus;
    const bar = Math.floor(step / 16); // 0..7 (8-bar progression)
    const stepInBar = step % 16;

    // 8-bar cozy Saigon acoustic/lofi song progression:
    // Fmaj9 -> Em7(11) -> Dm9 -> Cmaj9 -> Fmaj9 -> G13 -> Em7 / A7 -> Dm9 / G9sus4
    const barChords: number[][] = [
      [174.61, 261.63, 329.63, 392.0, 440.0], // 0: Fmaj9
      [164.81, 246.94, 293.66, 329.63, 392.0], // 1: Em7(11)
      [146.83, 261.63, 329.63, 349.23, 440.0], // 2: Dm9
      [130.81, 246.94, 293.66, 329.63, 392.0], // 3: Cmaj9
      [174.61, 261.63, 329.63, 392.0, 440.0], // 4: Fmaj9
      [196.0, 293.66, 329.63, 349.23, 440.0], // 5: G13
      [164.81, 246.94, 293.66, 329.63, 392.0], // 6a: Em7
      [146.83, 261.63, 329.63, 349.23, 440.0], // 7a: Dm9
    ];
    const barHalfChords: Record<number, number[]> = {
      6: [110.0, 220.0, 277.18, 329.63, 392.0], // 6b: A7
      7: [196.0, 261.63, 293.66, 349.23, 440.0], // 7b: G9sus4
    };
    const activeChord = stepInBar >= 8 && barHalfChords[bar] ? barHalfChords[bar] : barChords[bar];

    // 1) Continuous warm string/pad bed + Rhodes chords
    if (stepInBar === 0) {
      const hasSplit = Boolean(barHalfChords[bar]);
      const dur = hasSplit ? 1.55 : 3.05;
      this.playWarmPad(ctx, dryBus, sendBus, barChords[bar], time, dur, 0.042);
      this.playRhodesChord(ctx, dryBus, sendBus, barChords[bar], time, dur, 0.1, step);
    } else if (stepInBar === 8 && barHalfChords[bar]) {
      this.playWarmPad(ctx, dryBus, sendBus, barHalfChords[bar], time, 1.55, 0.038);
      this.playRhodesChord(ctx, dryBus, sendBus, barHalfChords[bar], time, 1.55, 0.095, step);
    } else if (stepInBar === 14 && (bar === 1 || bar === 3 || bar === 5)) {
      const nextChord = barChords[(bar + 1) % 8];
      this.playRhodesChord(ctx, dryBus, sendBus, nextChord.slice(1), time, 0.48, 0.055, step);
    }

    // 2) Flowing acoustic guitar / electric piano fingerpicking arpeggio (keeps the song alive!)
    const arpMap: Record<number, number> = {
      2: 1,
      4: 2,
      6: 3,
      8: 4,
      10: 3,
      12: 2,
      14: 1,
    };
    const arpIdx = arpMap[stepInBar];
    if (arpIdx !== undefined && activeChord[arpIdx]) {
      const arpVel = stepInBar === 8 ? 0.068 : 0.052;
      this.playGuitarPluck(ctx, dryBus, sendBus, activeChord[arpIdx], time, 0.42, arpVel);
    }

    // 3) Melodic warm bassline (dry bus only for tight low-end)
    const bassRoots = [87.31, 82.41, 73.42, 65.41, 87.31, 98.0, 82.41, 73.42];
    const bassSplitRoots: Record<number, number> = { 6: 55.0, 7: 98.0 };
    if (stepInBar === 0) {
      this.playLofiBass(ctx, dryBus, bassRoots[bar], time, 0.95, 0.24);
    } else if (stepInBar === 6 && !bassSplitRoots[bar]) {
      this.playLofiBass(ctx, dryBus, bassRoots[bar] * 1.5, time, 0.45, 0.16);
    } else if (stepInBar === 8 && bassSplitRoots[bar]) {
      this.playLofiBass(ctx, dryBus, bassSplitRoots[bar], time, 0.95, 0.23);
    } else if (stepInBar === 10 && !bassSplitRoots[bar]) {
      this.playLofiBass(ctx, dryBus, bassRoots[bar], time, 0.55, 0.2);
    } else if (stepInBar === 14) {
      const passing = bassSplitRoots[bar] ? bassSplitRoots[bar] * 1.5 : bassRoots[bar] * 1.5;
      this.playLofiBass(ctx, dryBus, passing, time, 0.36, 0.17);
    }

    // 4) Expressive singing 16-bar melody (connected musical phrases, A = Verse, B = Chorus)
    const melodyVerse: Record<number, [number, number]> = {
      // Bar 0 (Fmaj9): E5 - G5 - A5 - G5 - E5
      0: [659.25, 0.38], 2: [783.99, 0.38], 4: [880.0, 0.72], 10: [783.99, 0.42], 12: [659.25, 0.55],
      // Bar 1 (Em7): D5 - E5 - G5 - E5
      16: [587.33, 0.42], 18: [659.25, 0.42], 20: [783.99, 0.85], 28: [659.25, 0.48],
      // Bar 2 (Dm9): C5 - D5 - E5 - F5 - E5 - D5
      32: [523.25, 0.38], 34: [587.33, 0.38], 36: [659.25, 0.52], 40: [698.46, 0.42], 42: [659.25, 0.42], 44: [587.33, 0.62],
      // Bar 3 (Cmaj9): E5 - D5 - C5 (long singing rest)
      48: [659.25, 0.45], 50: [587.33, 0.45], 52: [523.25, 1.15],
      // Bar 4 (Fmaj9): A5 - G5 - E5 - D5 - E5
      64: [880.0, 0.52], 68: [783.99, 0.42], 70: [659.25, 0.42], 72: [587.33, 0.45], 76: [659.25, 0.6],
      // Bar 5 (G13): G5 - A5 - B5 - A5 - G5
      80: [783.99, 0.38], 82: [880.0, 0.42], 84: [987.77, 0.72], 90: [880.0, 0.42], 92: [783.99, 0.55],
      // Bar 6 (Em7 -> A7): G5 - E5 - D5 -> C#5 - E5
      96: [783.99, 0.45], 98: [659.25, 0.45], 100: [587.33, 0.52], 104: [554.37, 0.55], 108: [659.25, 0.55],
      // Bar 7 (Dm9 -> G9sus4): F5 - E5 - D5 - C5 - D5
      112: [698.46, 0.42], 114: [659.25, 0.42], 116: [587.33, 0.58], 122: [523.25, 0.38], 124: [587.33, 0.68],
    };
    const melodyChorus: Record<number, [number, number]> = {
      // Bar 0 (Fmaj9): C6 - B5 - A5 - G5 - A5
      0: [1046.5, 0.48], 4: [987.77, 0.38], 6: [880.0, 0.48], 10: [783.99, 0.38], 12: [880.0, 0.65],
      // Bar 1 (Em7): G5 - E5 - D5 - E5 - G5
      16: [783.99, 0.48], 20: [659.25, 0.42], 22: [587.33, 0.42], 24: [659.25, 0.52], 28: [783.99, 0.52],
      // Bar 2 (Dm9): A5 - G5 - F5 - E5 - D5
      32: [880.0, 0.48], 36: [783.99, 0.4], 38: [698.46, 0.42], 40: [659.25, 0.52], 44: [587.33, 0.65],
      // Bar 3 (Cmaj9): E5 - G5 - C6 (soaring hold)
      48: [659.25, 0.42], 50: [783.99, 0.42], 52: [1046.5, 1.1],
      // Bar 4 (Fmaj9): A5 - C6 - B5 - A5 - G5
      64: [880.0, 0.42], 66: [1046.5, 0.48], 70: [987.77, 0.42], 72: [880.0, 0.48], 76: [783.99, 0.58],
      // Bar 5 (G13): G5 - A5 - G5 - F5 - E5
      80: [783.99, 0.42], 82: [880.0, 0.48], 86: [783.99, 0.42], 88: [698.46, 0.48], 92: [659.25, 0.58],
      // Bar 6 (Em7 -> A7): E5 - G5 - B5 -> A5 - G5
      96: [659.25, 0.42], 98: [783.99, 0.42], 100: [987.77, 0.58], 104: [880.0, 0.52], 108: [783.99, 0.55],
      // Bar 7 (Dm9 -> G9sus4): F5 - E5 - D5 - E5 - C5
      112: [698.46, 0.45], 116: [659.25, 0.42], 118: [587.33, 0.45], 122: [659.25, 0.42], 124: [523.25, 0.78],
    };
    const melEntry = (this.lofiCycle === 0 ? melodyVerse : melodyChorus)[step];
    if (melEntry) {
      const [melFreq, melDur] = melEntry;
      this.playLofiMelodyNote(ctx, dryBus, sendBus, melFreq, time, melDur, 0.13);
    }

    // 5) Full, punchy chill lofi groove drums
    const isKick =
      stepInBar === 0 ||
      stepInBar === 7 ||
      stepInBar === 10 ||
      ((bar === 3 || bar === 7) && stepInBar === 15);
    if (isKick) {
      const kickOsc = ctx.createOscillator();
      const kickGain = ctx.createGain();
      kickOsc.type = 'sine';
      kickOsc.frequency.setValueAtTime(132, time);
      kickOsc.frequency.exponentialRampToValueAtTime(44, time + 0.13);
      const kickVel = stepInBar === 0 ? 0.36 : stepInBar === 15 ? 0.18 : 0.25;
      this.applyEnvelope(kickGain.gain, time, kickVel, 0.19, 0.004);
      kickOsc.connect(kickGain);
      kickGain.connect(dryBus);
      kickOsc.start(time);
      kickOsc.stop(time + 0.21);
    }

    if (stepInBar === 4 || stepInBar === 12) {
      const snareTime = time + 0.007;
      const body = ctx.createOscillator();
      const bg = ctx.createGain();
      body.type = 'triangle';
      body.frequency.setValueAtTime(195, snareTime);
      body.frequency.exponentialRampToValueAtTime(125, snareTime + 0.065);
      this.applyEnvelope(bg.gain, snareTime, 0.11, 0.08, 0.003);
      body.connect(bg);
      bg.connect(dryBus);
      body.start(snareTime);
      body.stop(snareTime + 0.09);

      this.playFilteredNoise(ctx, dryBus, snareTime, 0.12, 0.14, 'bandpass', 1750, 1.05, 0.003);
      if (sendBus) {
        this.playFilteredNoise(ctx, sendBus, snareTime, 0.1, 0.055, 'bandpass', 1900, 1.1, 0.003);
      }
    } else if (stepInBar === 15 && bar % 2 === 0) {
      this.playFilteredNoise(ctx, dryBus, time + 0.005, 0.055, 0.048, 'bandpass', 1850, 1.2, 0.004);
    }

    // Soft steady shaker + swung hi-hats
    if (stepInBar === 14 && (bar === 3 || bar === 7)) {
      this.playFilteredNoise(ctx, dryBus, time, 0.16, 0.055, 'highpass', 5400, 0.7, 0.005);
    } else if (stepInBar % 2 === 0) {
      const hatVel = stepInBar % 4 === 0 ? 0.055 : 0.032;
      this.playFilteredNoise(ctx, dryBus, time, 0.034, hatVel, 'highpass', 5800, 0.75, 0.002);
    } else {
      this.playFilteredNoise(ctx, dryBus, time, 0.025, 0.018, 'bandpass', 5200, 1.2, 0.003);
    }

    // 6) Subtle vinyl warmth
    if (Math.random() < 0.18) {
      const popOffset = Math.random() * 0.1;
      this.playFilteredNoise(
        ctx,
        dryBus,
        time + popOffset,
        0.012,
        0.014,
        'bandpass',
        4400 + Math.random() * 2200,
        2.4,
        0.001
      );
    }
  }

  private scheduleChaoticRaidStep(ctx: AudioContext, bus: GainNode, step: number, time: number): void {
    const stepInBar = step % 16;
    const bassPattern = [
      73.42, 0, 73.42, 87.31, 73.42, 0, 98.0, 103.83,
      73.42, 0, 73.42, 77.78, 87.31, 98.0, 103.83, 110.0,
    ];
    const bassFreq = bassPattern[stepInBar];
    if (bassFreq > 0) {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(bassFreq, time);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(560, time);
      filter.frequency.exponentialRampToValueAtTime(210, time + 0.085);
      this.applyEnvelope(g.gain, time, 0.14, 0.088, 0.004);
      osc.connect(filter);
      filter.connect(g);
      g.connect(bus);
      osc.start(time);
      osc.stop(time + 0.095);
    }

    const stabSteps: Record<number, number[]> = {
      0: [293.66, 440.0, 587.33], 6: [311.13, 466.16, 622.25],
      10: [293.66, 415.3, 587.33], 14: [349.23, 523.25, 698.46],
      18: [293.66, 440.0], 22: [311.13, 466.16],
      26: [349.23, 523.25], 30: [415.3, 622.25],
    };
    const stab = stabSteps[step];
    if (stab) {
      stab.forEach((freq) => {
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, time);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.97, time + 0.075);
        filter.type = 'bandpass';
        filter.frequency.value = 1150;
        filter.Q.value = 1.2;
        this.applyEnvelope(g.gain, time, 0.055, 0.078, 0.005);
        osc.connect(filter);
        filter.connect(g);
        g.connect(bus);
        osc.start(time);
        osc.stop(time + 0.088);
      });
    }

    if (stepInBar === 0 || stepInBar === 3 || stepInBar === 8 || stepInBar === 10 || (step >= 16 && stepInBar === 14)) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(140, time);
      osc.frequency.exponentialRampToValueAtTime(44, time + 0.085);
      this.applyEnvelope(g.gain, time, 0.24, 0.095, 0.003);
      osc.connect(g);
      g.connect(bus);
      osc.start(time);
      osc.stop(time + 0.105);
    }

    const isSnare = stepInBar === 4 || stepInBar === 12 || (step >= 28 && step % 2 === 0);
    if (isSnare) {
      this.playFilteredNoise(ctx, bus, time, 0.08, 0.12, 'bandpass', 1950, 0.9, 0.002);
    }
    this.playFilteredNoise(ctx, bus, time, 0.026, step % 2 === 0 ? 0.042 : 0.022, 'highpass', 7400, 0.7, 0.002);
  }

  private scheduleRushHourStep(ctx: AudioContext, bus: GainNode, step: number, time: number): void {
    const bar = Math.floor(step / 16); // 0..3
    const stepInBar = step % 16;

    // 1) Funky bouncy bass (C -> Am -> F -> G)
    const bassRoots = [130.81, 110.0, 87.31, 98.0];
    const root = bassRoots[bar];
    const bassPattern: Record<number, number> = {
      0: root,
      3: root * 1.5,
      6: root,
      8: root * 2,
      10: root * 1.5,
      12: root * 1.25,
      14: root * 1.5,
    };
    const bassFreq = bassPattern[stepInBar];
    if (bassFreq) {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(bassFreq, time);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(920, time);
      filter.frequency.exponentialRampToValueAtTime(280, time + 0.11);
      this.applyEnvelope(g.gain, time, 0.14, 0.12, 0.004);
      osc.connect(filter);
      filter.connect(g);
      g.connect(bus);
      osc.start(time);
      osc.stop(time + 0.13);
    }

    // 2) Bright funky synth stabs
    const chords: number[][] = [
      [261.63, 329.63, 392.0], // C
      [220.0, 261.63, 329.63], // Am
      [174.61, 220.0, 261.63], // F
      [196.0, 246.94, 293.66], // G
    ];
    if (stepInBar === 2 || stepInBar === 6 || stepInBar === 11 || stepInBar === 14) {
      chords[bar].forEach((freq) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq * 2, time);
        this.applyEnvelope(g.gain, time, 0.045, 0.09, 0.004);
        osc.connect(g);
        g.connect(bus);
        osc.start(time);
        osc.stop(time + 0.1);
      });
    }

    // 3) Upbeat arcade lead melody
    const lead: Record<number, number> = {
      0: 523.25, 2: 659.25, 4: 783.99, 7: 659.25, 10: 587.33, 12: 523.25,
      16: 659.25, 18: 783.99, 20: 880.0, 24: 783.99, 28: 659.25,
      32: 698.46, 34: 880.0, 36: 1046.5, 40: 880.0, 44: 783.99,
      48: 783.99, 50: 880.0, 52: 987.77, 56: 783.99, 60: 659.25,
    };
    const leadFreq = lead[step];
    if (leadFreq) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'square';
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1800;
      osc.frequency.setValueAtTime(leadFreq, time);
      this.applyEnvelope(g.gain, time, 0.048, 0.16, 0.005);
      osc.connect(filter);
      filter.connect(g);
      g.connect(bus);
      osc.start(time);
      osc.stop(time + 0.18);
    }

    // 4) Four-on-the-floor disco/funk drums
    if (stepInBar % 4 === 0) {
      const kick = ctx.createOscillator();
      const kg = ctx.createGain();
      kick.type = 'sine';
      kick.frequency.setValueAtTime(125, time);
      kick.frequency.exponentialRampToValueAtTime(45, time + 0.11);
      this.applyEnvelope(kg.gain, time, 0.22, 0.13, 0.003);
      kick.connect(kg);
      kg.connect(bus);
      kick.start(time);
      kick.stop(time + 0.14);
    }
    if (stepInBar === 4 || stepInBar === 12) {
      this.playFilteredNoise(ctx, bus, time, 0.09, 0.11, 'bandpass', 1800, 1.0, 0.002);
    }
    if (stepInBar % 2 === 1) {
      this.playFilteredNoise(ctx, bus, time, 0.045, 0.045, 'highpass', 6800, 0.8, 0.002);
    }
  }

  private scheduleMysticTarotStep(ctx: AudioContext, bus: GainNode, step: number, time: number): void {
    const dryBus: AudioNode = this.lofiDryBus ?? bus;
    const sendBus: AudioNode | null = this.lofiSendBus;
    const bar = Math.floor(step / 16); // 0..3
    const stepInBar = step % 16;

    // 1) Ethereal minor/suspended pad (Dm9 -> Bbmaj7 -> Gm9 -> Asus4)
    const pads: number[][] = [
      [146.83, 220.0, 261.63, 329.63],
      [116.54, 174.61, 220.0, 293.66],
      [98.0, 174.61, 233.08, 293.66],
      [110.0, 164.81, 220.0, 293.66],
    ];
    if (stepInBar === 0) {
      pads[bar].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = i === 0 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(freq, time);
        osc.detune.setValueAtTime((i - 1.5) * 6, time); // Subtle chorus width
        this.applyEnvelope(g.gain, time, i === 0 ? 0.09 : 0.042, 3.6, 0.45);
        osc.connect(g);
        g.connect(dryBus);
        if (sendBus) g.connect(sendBus);
        osc.start(time);
        osc.stop(time + 3.7);
      });
    }

    // 2) Crystal harp / mystic chime arpeggio
    const chimes: Record<number, number> = {
      2: 587.33, 6: 659.25, 10: 880.0, 14: 698.46,
      18: 587.33, 24: 698.46, 28: 880.0,
      34: 587.33, 38: 783.99, 44: 698.46,
      50: 659.25, 54: 587.33, 58: 440.0, 62: 523.25,
    };
    const chimeFreq = chimes[step];
    if (chimeFreq) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(chimeFreq, time);
      this.applyEnvelope(g.gain, time, 0.065, 0.85, 0.012);
      osc.connect(g);
      g.connect(dryBus);
      if (sendBus) g.connect(sendBus);
      osc.start(time);
      osc.stop(time + 0.9);
    }

    // 3) Soft deep pulse on beat 1
    if (stepInBar === 0 || stepInBar === 10) {
      const sub = ctx.createOscillator();
      const sg = ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(73.42, time);
      sub.frequency.exponentialRampToValueAtTime(42, time + 0.25);
      this.applyEnvelope(sg.gain, time, 0.12, 0.3, 0.02);
      sub.connect(sg);
      sg.connect(dryBus);
      sub.start(time);
      sub.stop(time + 0.32);
    }
  }

  private scheduleBossDuelStep(ctx: AudioContext, bus: GainNode, step: number, time: number): void {
    const stepInBar = step % 16;

    // 1) Driving galloping bass (E minor / Phrygian)
    const bassSeq = [
      82.41, 82.41, 0, 82.41, 87.31, 0, 82.41, 98.0,
      82.41, 82.41, 0, 110.0, 98.0, 0, 87.31, 82.41,
    ];
    const bassFreq = bassSeq[stepInBar];
    if (bassFreq > 0) {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(bassFreq, time);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(720, time);
      filter.frequency.exponentialRampToValueAtTime(220, time + 0.09);
      this.applyEnvelope(g.gain, time, 0.15, 0.095, 0.003);
      osc.connect(filter);
      filter.connect(g);
      g.connect(bus);
      osc.start(time);
      osc.stop(time + 0.105);
    }

    // 2) Sharp Hirajoshi-scale shamisen/synth lead (E, F#, G, B, C)
    const melody: Record<number, number> = {
      0: 659.25, 3: 739.99, 6: 783.99, 8: 987.77, 12: 783.99, 14: 739.99,
      16: 659.25, 20: 523.25, 22: 493.88, 24: 659.25, 28: 739.99,
      32: 987.77, 35: 1046.5, 38: 987.77, 40: 783.99, 44: 739.99, 46: 659.25,
      48: 783.99, 52: 739.99, 56: 659.25, 60: 493.88, 62: 523.25,
    };
    const melFreq = melody[step];
    if (melFreq) {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(melFreq, time);
      filter.type = 'bandpass';
      filter.frequency.value = 1600;
      filter.Q.value = 1.4;
      this.applyEnvelope(g.gain, time, 0.09, 0.14, 0.003);
      osc.connect(filter);
      filter.connect(g);
      g.connect(bus);
      osc.start(time);
      osc.stop(time + 0.16);
    }

    // 3) Taiko-style punchy percussion
    if (stepInBar === 0 || stepInBar === 6 || stepInBar === 8 || stepInBar === 14) {
      const taiko = ctx.createOscillator();
      const tg = ctx.createGain();
      taiko.type = 'sine';
      taiko.frequency.setValueAtTime(155, time);
      taiko.frequency.exponentialRampToValueAtTime(48, time + 0.11);
      this.applyEnvelope(tg.gain, time, 0.24, 0.12, 0.003);
      taiko.connect(tg);
      tg.connect(bus);
      taiko.start(time);
      taiko.stop(time + 0.13);
    }
    if (stepInBar === 4 || stepInBar === 12) {
      this.playFilteredNoise(ctx, bus, time, 0.085, 0.13, 'bandpass', 2200, 1.1, 0.002);
    }
    this.playFilteredNoise(ctx, bus, time, 0.022, step % 2 === 0 ? 0.038 : 0.018, 'highpass', 7800, 0.8, 0.002);
  }

  public playSlice(): void {
    this.playScissorSnip(false);
  }

  public playScissorSnip(accent = false): void {
    if (!this.canPlay('snip', 45)) return;
    const ready = this.getReadySfxBus();
    if (!ready) return;
    const { ctx, bus } = ready;
    const now = ctx.currentTime;
    const jitter = 0.96 + Math.random() * 0.08;

    this.playFilteredNoise(ctx, bus, now, accent ? 0.036 : 0.028, accent ? 0.16 : 0.11, 'bandpass', (accent ? 3600 : 3100) * jitter, 2.2, 0.002);

    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime((accent ? 1950 : 1580) * jitter, now);
    osc.frequency.exponentialRampToValueAtTime((accent ? 920 : 760) * jitter, now + 0.042);
    filter.type = 'highpass';
    filter.frequency.value = 700;
    this.applyEnvelope(g.gain, now, accent ? 0.1 : 0.068, 0.045, 0.003);
    osc.connect(filter);
    filter.connect(g);
    g.connect(bus);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  public playRollTick(progress: number): void {
    if (!this.canPlay('roll', 55)) return;
    const ready = this.getReadySfxBus();
    if (!ready) return;
    const { ctx, bus } = ready;
    const now = ctx.currentTime;
    const clamped = Math.max(0, Math.min(100, progress));
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(250 + clamped * 2.4, now);
    osc.frequency.exponentialRampToValueAtTime(190 + clamped * 2.0, now + 0.04);
    this.applyEnvelope(g.gain, now, 0.075, 0.042, 0.004);
    osc.connect(g);
    g.connect(bus);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  public playDropTopping(): void {
    if (!this.canPlay('drop', 45)) return;
    const ready = this.getReadySfxBus();
    if (!ready) return;
    const { ctx, bus } = ready;
    const now = ctx.currentTime;
    const pitch = 0.94 + Math.random() * 0.12;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(320 * pitch, now);
    osc.frequency.exponentialRampToValueAtTime(540 * pitch, now + 0.065);
    this.applyEnvelope(g.gain, now, 0.13, 0.085, 0.005);
    osc.connect(g);
    g.connect(bus);
    osc.start(now);
    osc.stop(now + 0.095);
  }

  public playSqueezeTick(percent: number): void {
    if (!this.canPlay('squeeze', 60)) return;
    const ready = this.getReadySfxBus();
    if (!ready) return;
    const { ctx, bus } = ready;
    const now = ctx.currentTime;
    const clamped = Math.max(0, Math.min(100, percent));
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(280 + clamped * 3.8, now);
    osc.frequency.exponentialRampToValueAtTime(320 + clamped * 4.1, now + 0.042);
    this.applyEnvelope(g.gain, now, 0.065, 0.045, 0.004);
    osc.connect(g);
    g.connect(bus);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  public playShake(): void {
    if (!this.canPlay('shake', 65)) return;
    const ready = this.getReadySfxBus();
    if (!ready) return;
    const { ctx, bus } = ready;
    const now = ctx.currentTime;
    const centerFreq = 1950 + Math.random() * 550;
    this.playFilteredNoise(ctx, bus, now, 0.062, 0.15, 'bandpass', centerFreq, 1.5, 0.006);
    this.playFilteredNoise(ctx, bus, now + 0.014, 0.048, 0.06, 'highpass', 4200, 0.8, 0.004);
  }

  public playSeasonResult(isGood: boolean): void {
    const ready = this.getReadySfxBus();
    if (!ready) return;
    const { ctx, bus } = ready;
    const now = ctx.currentTime;
    if (isGood) {
      [523.25, 659.25, 783.99].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        const t = now + idx * 0.055;
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t);
        this.applyEnvelope(g.gain, t, 0.12, 0.16, 0.006);
        osc.connect(g);
        g.connect(bus);
        osc.start(t);
        osc.stop(t + 0.175);
      });
    } else {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.exponentialRampToValueAtTime(145, now + 0.16);
      filter.type = 'lowpass';
      filter.frequency.value = 650;
      this.applyEnvelope(g.gain, now, 0.13, 0.18, 0.008);
      osc.connect(filter);
      filter.connect(g);
      g.connect(bus);
      osc.start(now);
      osc.stop(now + 0.195);
    }
  }

  public playServeSuccess(accuracy: number): void {
    const ready = this.getReadySfxBus();
    if (!ready) return;
    const { ctx, bus } = ready;
    const now = ctx.currentTime;
    const notes = accuracy >= 0.8 ? [523.25, 659.25, 783.99, 1046.5] : [440, 554.37, 659.25];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      const t = now + idx * 0.055;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      this.applyEnvelope(g.gain, t, 0.13, 0.17, 0.006);
      osc.connect(g);
      g.connect(bus);
      osc.start(t);
      osc.stop(t + 0.185);
    });
  }

  public playServeFail(): void {
    if (!this.canPlay('serveFail', 140)) return;
    const ready = this.getReadySfxBus();
    if (!ready) return;
    const { ctx, bus } = ready;
    const now = ctx.currentTime;
    [311.13, 277.18, 233.08].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const g = ctx.createGain();
      const t = now + idx * 0.085;
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, t);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(720, t);
      filter.frequency.exponentialRampToValueAtTime(320, t + 0.14);
      this.applyEnvelope(g.gain, t, 0.095, 0.14, 0.008);
      osc.connect(filter);
      filter.connect(g);
      g.connect(bus);
      osc.start(t);
      osc.stop(t + 0.16);
    });
  }

  public playUiDeny(): void {
    if (!this.canPlay('uiDeny', 90)) return;
    const ready = this.getReadySfxBus();
    if (!ready) return;
    const { ctx, bus } = ready;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(210, now);
    osc.frequency.exponentialRampToValueAtTime(148, now + 0.09);
    this.applyEnvelope(g.gain, now, 0.11, 0.1, 0.006);
    osc.connect(g);
    g.connect(bus);
    osc.start(now);
    osc.stop(now + 0.115);
  }

  public playUiConfirm(): void {
    if (!this.canPlay('uiConfirm', 70)) return;
    const ready = this.getReadySfxBus();
    if (!ready) return;
    const { ctx, bus } = ready;
    const now = ctx.currentTime;
    [587.33, 880].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      const t = now + idx * 0.048;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      this.applyEnvelope(g.gain, t, 0.1, 0.12, 0.005);
      osc.connect(g);
      g.connect(bus);
      osc.start(t);
      osc.stop(t + 0.135);
    });
  }

  public playPickup(): void {
    if (!this.canPlay('pickup', 50)) return;
    const ready = this.getReadySfxBus();
    if (!ready) return;
    const { ctx, bus } = ready;
    const now = ctx.currentTime;
    const pitch = 0.95 + Math.random() * 0.1;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(560 * pitch, now);
    osc.frequency.setValueAtTime(840 * pitch, now + 0.055);
    this.applyEnvelope(g.gain, now, 0.12, 0.14, 0.005);
    osc.connect(g);
    g.connect(bus);
    osc.start(now);
    osc.stop(now + 0.155);
  }

  public playBillSnap(): void {
    if (!this.canPlay('bill', 50)) return;
    const ready = this.getReadySfxBus();
    if (!ready) return;
    const { ctx, bus } = ready;
    const now = ctx.currentTime;
    this.playFilteredNoise(ctx, bus, now, 0.036, 0.13, 'highpass', 1500, 0.8, 0.002);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(640, now);
    osc.frequency.exponentialRampToValueAtTime(920, now + 0.042);
    this.applyEnvelope(g.gain, now, 0.065, 0.048, 0.003);
    osc.connect(g);
    g.connect(bus);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  public playCashChing(): void {
    if (!this.canPlay('cash', 90)) return;
    const ready = this.getReadySfxBus();
    if (!ready) return;
    const { ctx, bus } = ready;
    const now = ctx.currentTime;

    const drawerOsc = ctx.createOscillator();
    const drawerGain = ctx.createGain();
    drawerOsc.type = 'triangle';
    drawerOsc.frequency.setValueAtTime(200, now);
    drawerOsc.frequency.exponentialRampToValueAtTime(82, now + 0.062);
    this.applyEnvelope(drawerGain.gain, now, 0.16, 0.072, 0.004);
    drawerOsc.connect(drawerGain);
    drawerGain.connect(bus);
    drawerOsc.start(now);
    drawerOsc.stop(now + 0.082);

    const bellNotes = [
      { freq: 1567.98, delay: 0.038, dur: 0.24, vol: 0.12 },
      { freq: 2093.0, delay: 0.082, dur: 0.44, vol: 0.16 },
      { freq: 3135.96, delay: 0.082, dur: 0.36, vol: 0.08 },
      { freq: 4186.01, delay: 0.088, dur: 0.28, vol: 0.04 },
    ];
    bellNotes.forEach(({ freq, delay, dur, vol }) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      const t = now + delay;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      this.applyEnvelope(g.gain, t, vol, dur, 0.004);
      osc.connect(g);
      g.connect(bus);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    });
  }

  public playSirenPulse(elapsed: number): void {
    const step = Math.floor(elapsed * 3.5);
    if (step === this.lastSirenStep) return;
    if (!this.canPlay('siren', 240)) return;
    this.lastSirenStep = step;

    const ready = this.getReadySfxBus();
    if (!ready) return;
    const { ctx, bus } = ready;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const g = ctx.createGain();
    const high = step % 2 === 0;
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(high ? 640 : 510, now);
    osc.frequency.linearRampToValueAtTime(high ? 760 : 470, now + 0.22);
    filter.type = 'bandpass';
    filter.frequency.value = 900;
    filter.Q.value = 1.4;
    this.applyEnvelope(g.gain, now, 0.09, 0.24, 0.02);
    osc.connect(filter);
    filter.connect(g);
    g.connect(bus);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  public playChairBreak(): void {
    if (!this.canPlay('chair', 120)) return;
    const ready = this.getReadySfxBus();
    if (!ready) return;
    const { ctx, bus } = ready;
    const now = ctx.currentTime;
    this.playFilteredNoise(ctx, bus, now, 0.075, 0.24, 'bandpass', 1250, 1.3, 0.002);
    this.playFilteredNoise(ctx, bus, now + 0.022, 0.055, 0.14, 'highpass', 2400, 1.0, 0.002);

    const thud = ctx.createOscillator();
    const g = ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(145, now);
    thud.frequency.exponentialRampToValueAtTime(48, now + 0.14);
    this.applyEnvelope(g.gain, now, 0.2, 0.15, 0.003);
    thud.connect(g);
    g.connect(bus);
    thud.start(now);
    thud.stop(now + 0.165);
  }

  public playRaidWin(): void {
    if (!this.canPlay('raidWin', 200)) return;
    const ready = this.getReadySfxBus();
    if (!ready) return;
    const { ctx, bus } = ready;
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      const t = now + idx * 0.062;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      this.applyEnvelope(g.gain, t, 0.12, 0.22, 0.006);
      osc.connect(g);
      g.connect(bus);
      osc.start(t);
      osc.stop(t + 0.24);
    });
  }

  public playRhythmHit(perfect: boolean): void {
    const ready = this.getReadySfxBus();
    if (!ready) return;
    const { ctx, bus } = ready;
    const now = ctx.currentTime;
    (perfect ? [880, 1318.5] : [659.25]).forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      const t = now + idx * 0.03;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      this.applyEnvelope(g.gain, t, perfect ? 0.12 : 0.09, 0.14, 0.004);
      osc.connect(g);
      g.connect(bus);
      osc.start(t);
      osc.stop(t + 0.155);
    });
  }

  public playMetalClash(bright = false): void {
    if (!this.canPlay('clash', 65)) return;
    const ready = this.getReadySfxBus();
    if (!ready) return;
    const { ctx, bus } = ready;
    const now = ctx.currentTime;
    (bright ? [1046.5, 1567.98, 2093] : [987.77, 1480, 2217.46]).forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const g = ctx.createGain();
      const t = now + idx * 0.014;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(bright ? freq * 1.14 : freq * 0.94, t + 0.18);
      filter.type = 'lowpass';
      filter.frequency.value = 3400;
      this.applyEnvelope(g.gain, t, idx === 0 ? 0.1 : 0.11, 0.21, 0.004);
      osc.connect(filter);
      filter.connect(g);
      g.connect(bus);
      osc.start(t);
      osc.stop(t + 0.23);
    });
  }

  public playWhoosh(highPitch = false): void {
    if (!this.canPlay('whoosh', 55)) return;
    const ready = this.getReadySfxBus();
    if (!ready) return;
    const { ctx, bus } = ready;
    const now = ctx.currentTime;
    this.playFilteredNoise(ctx, bus, now, 0.095, 0.1, 'bandpass', highPitch ? 1900 : 880, 1.8, 0.012);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(highPitch ? 980 : 340, now);
    osc.frequency.exponentialRampToValueAtTime(highPitch ? 420 : 155, now + 0.095);
    this.applyEnvelope(g.gain, now, 0.09, 0.1, 0.008);
    osc.connect(g);
    g.connect(bus);
    osc.start(now);
    osc.stop(now + 0.115);
  }

  public playParryClash(): void { this.playMetalClash(true); }
  public playBlockClang(): void { this.playMetalClash(false); }
  public playShurikenThrow(): void { this.playWhoosh(true); }
  public playDodgeWhoosh(): void { this.playWhoosh(false); }

  public playSwordSlash(): void {
    if (!this.canPlay('slash', 65)) return;
    const ready = this.getReadySfxBus();
    if (!ready) return;
    const { ctx, bus } = ready;
    const now = ctx.currentTime;
    this.playFilteredNoise(ctx, bus, now, 0.09, 0.16, 'bandpass', 2100, 1.3, 0.004);
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(480, now);
    osc.frequency.exponentialRampToValueAtTime(165, now + 0.12);
    filter.type = 'lowpass';
    filter.frequency.value = 1200;
    this.applyEnvelope(g.gain, now, 0.1, 0.13, 0.005);
    osc.connect(filter);
    filter.connect(g);
    g.connect(bus);
    osc.start(now);
    osc.stop(now + 0.145);
  }

  public playWireZap(ok: boolean): void {
    const ready = this.getReadySfxBus();
    if (!ready) return;
    const { ctx, bus } = ready;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = ok ? 'sine' : 'sawtooth';
    osc.frequency.setValueAtTime(ok ? 720 : 185, now);
    osc.frequency.exponentialRampToValueAtTime(ok ? 1120 : 105, now + 0.11);
    filter.type = 'lowpass';
    filter.frequency.value = ok ? 3000 : 700;
    this.applyEnvelope(g.gain, now, 0.11, 0.12, 0.005);
    osc.connect(filter);
    filter.connect(g);
    g.connect(bus);
    osc.start(now);
    osc.stop(now + 0.135);
  }

  public playMysticBell(): void {
    const ready = this.getReadySfxBus();
    if (!ready) return;
    const { ctx, bus } = ready;
    const now = ctx.currentTime;
    [587.33, 880.0, 1174.66, 1760.0].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      const t = now + idx * 0.065;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      this.applyEnvelope(g.gain, t, 0.09, 0.48, 0.008);
      osc.connect(g);
      g.connect(bus);
      osc.start(t);
      osc.stop(t + 0.51);
    });
  }

  public playTarotFlip(): void {
    const ready = this.getReadySfxBus();
    if (!ready) return;
    const { ctx, bus } = ready;
    const now = ctx.currentTime;
    this.playFilteredNoise(ctx, bus, now, 0.045, 0.08, 'highpass', 2200, 0.8, 0.004);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.12);
    this.applyEnvelope(g.gain, now, 0.1, 0.15, 0.006);
    osc.connect(g);
    g.connect(bus);
    osc.start(now);
    osc.stop(now + 0.17);
  }
}
