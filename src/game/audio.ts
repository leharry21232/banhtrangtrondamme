export type BgmMode = 'NONE' | 'CHILL_LOFI' | 'CHAOTIC_RAID';

export interface AudioSettings {
  muted: boolean;
  master: number; // 0..1
  bgm: number; // 0..1
  sfx: number; // 0..1
}

const STORAGE_KEY = 'gamehaha2_audio_settings';
const DEFAULT_SETTINGS: AudioSettings = {
  muted: false,
  master: 0.85,
  bgm: 0.55,
  sfx: 0.85,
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

  private settings: AudioSettings = this.loadSettings();
  private cooldowns = new Map<string, number>();
  private lastSirenStep = -1;
  private lastBgmDuckTarget = -1;
  private visibilityBound = false;

  private bgmMode: BgmMode = 'NONE';
  private bgmStep = 0;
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

  public setMuted(muted: boolean): void {
    this.setVolumes({ muted });
  }

  public toggleMute(): boolean {
    const next = !this.settings.muted;
    this.setVolumes({ muted: next });
    return next;
  }

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    this.ensureGraph();
    this.bindVisibilityLifecycle();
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
      this.compressor.threshold.value = -12;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 6;
      this.compressor.attack.value = 0.003;
      this.compressor.release.value = 0.14;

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
      this.bgmNextTime = now + 0.03;
    }

    const baseVol = mode === 'CHAOTIC_RAID' ? 0.34 : 0.32;
    this.setBgmDuckTarget(ducked ? baseVol * 0.45 : baseVol);

    if (this.bgmNextTime < now - 0.15) {
      this.bgmNextTime = now + 0.02;
    }

    const lookahead = 0.14;
    while (this.bgmNextTime < now + lookahead) {
      if (this.bgmMode === 'CHILL_LOFI') {
        this.scheduleChillLofiStep(this.ctx, bus, this.bgmStep, this.bgmNextTime);
        const baseStep = 60 / 76 / 4;
        const swingOffset = this.bgmStep % 2 === 0 ? 0.02 : -0.02;
        this.bgmNextTime += baseStep + swingOffset;
        this.bgmStep = (this.bgmStep + 1) % 64;
      } else {
        this.scheduleChaoticRaidStep(this.ctx, bus, this.bgmStep, this.bgmNextTime);
        this.bgmNextTime += 60 / 164 / 4;
        this.bgmStep = (this.bgmStep + 1) % 32;
      }
    }
  }

  private scheduleChillLofiStep(ctx: AudioContext, bus: GainNode, step: number, time: number): void {
    const bar = Math.floor(step / 16);
    const stepInBar = step % 16;
    const chords: number[][] = [
      [146.83, 261.63, 329.63, 349.23, 440.0],
      [196.0, 293.66, 329.63, 349.23, 440.0],
      [130.81, 246.94, 293.66, 329.63, 392.0],
      [110.0, 261.63, 311.13, 392.0, 466.16],
    ];

    if (stepInBar === 0 || stepInBar === 14) {
      const chord = stepInBar === 14 ? chords[(bar + 1) % 4] : chords[bar];
      const dur = stepInBar === 0 ? 2.35 : 0.42;
      const amp = stepInBar === 0 ? 0.062 : 0.03;
      chord.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const g = ctx.createGain();
        osc.type = i === 0 ? 'sine' : 'triangle';
        osc.detune.setValueAtTime(Math.sin(step + i) * 5, time);
        osc.frequency.setValueAtTime(freq, time);
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(1050, time);
        filter.frequency.exponentialRampToValueAtTime(480, time + dur);
        this.applyEnvelope(g.gain, time, i === 0 ? amp * 1.25 : amp, dur, 0.035);
        osc.connect(filter);
        filter.connect(g);
        g.connect(bus);
        osc.start(time);
        osc.stop(time + dur + 0.03);
      });
    }

    const melodyMap: Record<number, number> = {
      2: 587.33, 6: 659.25, 10: 523.25, 18: 659.25, 22: 783.99, 27: 659.25,
      34: 587.33, 38: 523.25, 42: 440.0, 50: 523.25, 54: 587.33, 59: 440.0,
    };
    const melFreq = melodyMap[step];
    if (melFreq) {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(melFreq, time);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1800, time);
      this.applyEnvelope(g.gain, time, 0.052, 0.4, 0.015);
      osc.connect(filter);
      filter.connect(g);
      g.connect(bus);
      osc.start(time);
      osc.stop(time + 0.43);
    }

    if (stepInBar === 0 || stepInBar === 7 || stepInBar === 10) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(108, time);
      osc.frequency.exponentialRampToValueAtTime(44, time + 0.13);
      this.applyEnvelope(g.gain, time, stepInBar === 0 ? 0.22 : 0.14, 0.17, 0.004);
      osc.connect(g);
      g.connect(bus);
      osc.start(time);
      osc.stop(time + 0.19);
    }

    if (stepInBar === 4 || stepInBar === 12) {
      this.playFilteredNoise(ctx, bus, time, 0.1, 0.08, 'bandpass', 1550, 1.1, 0.003);
    }
    if (stepInBar % 2 === 0) {
      const vel = stepInBar % 4 === 0 ? 0.032 : 0.018;
      this.playFilteredNoise(ctx, bus, time, 0.032, vel, 'highpass', 6400, 0.7, 0.002);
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
