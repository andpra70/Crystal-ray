// Procedural Web Audio API synthesizer for Yie Ar Kung-Fu martial arts combat

export class KungFuAudio {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(mute: boolean) {
    this.muted = mute;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    return this.muted;
  }

  public unlock() {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;
      try {
        this.ctx = new AudioCtx();
        this.createNoiseBuffer();
      } catch {
        return;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  private createNoiseBuffer() {
    if (!this.ctx) return;
    const sampleRate = this.ctx.sampleRate;
    const length = Math.floor(sampleRate * 0.5);
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay = 0
  ) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(30, freqEnd),
        now + duration
      );
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.025);
  }

  private playNoise(
    filterFreqStart: number,
    filterFreqEnd: number,
    duration: number,
    volume: number,
    q = 1.6,
    delay = 0
  ) {
    if (
      this.muted ||
      !this.ctx ||
      !this.noiseBuffer ||
      this.ctx.state !== 'running'
    ) {
      return;
    }
    const now = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(filterFreqStart, now);
    if (filterFreqEnd !== filterFreqStart) {
      filter.frequency.exponentialRampToValueAtTime(
        Math.max(80, filterFreqEnd),
        now + duration
      );
    }
    filter.Q.setValueAtTime(q, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now);
    src.stop(now + duration + 0.02);
  }

  public playWhoosh(heavy = false) {
    this.unlock();
    if (heavy) {
      this.playNoise(1100, 280, 0.16, 0.14, 1.3);
      this.playTone(190, 95, 0.12, 'triangle', 0.05);
    } else {
      this.playNoise(1700, 520, 0.10, 0.10, 1.8);
    }
  }

  public playJump() {
    this.unlock();
    this.playTone(180, 420, 0.12, 'triangle', 0.06);
    this.playNoise(900, 1800, 0.09, 0.05, 1.4);
  }

  public playHit(heavy = false) {
    this.unlock();
    if (heavy) {
      // Deep martial arts body thud + crisp slap impact
      this.playTone(175, 42, 0.19, 'sine', 0.24);
      this.playTone(280, 75, 0.11, 'sawtooth', 0.09);
      this.playNoise(1400, 260, 0.14, 0.22, 0.9);
    } else {
      this.playTone(220, 68, 0.11, 'sine', 0.16);
      this.playNoise(1900, 480, 0.085, 0.15, 1.2);
    }
  }

  public playBlock() {
    this.unlock();
    // Crisp metallic forearm/bracer clash
    this.playTone(980, 540, 0.11, 'square', 0.06);
    this.playTone(1480, 880, 0.09, 'triangle', 0.08);
    this.playNoise(3200, 1400, 0.06, 0.11, 2.6);
  }

  public playShuriken() {
    this.unlock();
    this.playTone(1650, 820, 0.13, 'sawtooth', 0.035);
    this.playNoise(3800, 1900, 0.11, 0.08, 3.2);
  }

  public playGong() {
    this.unlock();
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    // Resonant bronze temple gong using inharmonic partials
    const partials: Array<[number, number, number]> = [
      [110, 0.20, 1.45],
      [164, 0.12, 1.25],
      [233, 0.08, 1.05],
      [311, 0.05, 0.85],
      [415, 0.035, 0.65],
    ];
    for (const [freq, vol, dur] of partials) {
      this.playTone(freq * 1.015, freq * 0.985, dur, 'sine', vol);
    }
    this.playNoise(650, 180, 0.22, 0.08, 1.1);
  }

  public playStageClear() {
    this.unlock();
    // Classic Eastern pentatonic victory motif
    const notes: Array<[number, number, number]> = [
      [392.0, 0.0, 0.13],
      [440.0, 0.13, 0.13],
      [523.25, 0.26, 0.14],
      [659.25, 0.40, 0.16],
      [783.99, 0.56, 0.34],
    ];
    for (const [f, delay, dur] of notes) {
      this.playTone(f, f * 1.006, dur, 'triangle', 0.09, delay);
    }
  }

  public playGameOver() {
    this.unlock();
    const notes: Array<[number, number, number]> = [
      [392.0, 0.0, 0.18],
      [329.63, 0.18, 0.18],
      [293.66, 0.36, 0.20],
      [220.0, 0.56, 0.48],
    ];
    for (const [f, delay, dur] of notes) {
      this.playTone(f, f * 0.96, dur, 'sawtooth', 0.06, delay);
    }
  }

  public destroy() {
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.noiseBuffer = null;
  }
}
