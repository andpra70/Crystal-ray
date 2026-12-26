// Procedural Web Audio API synthesizer for classic Pac-Man arcade sound effects

export class ArcadeAudio {
  private ctx: AudioContext | null = null;
  private muted = false;
  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private sirenMode: 'off' | 'normal' | 'fright' | 'eyes' = 'off';
  private sirenPhase = 0;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(mute: boolean) {
    this.muted = mute;
    if (mute) {
      this.stopSiren();
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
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
      } catch {
        return;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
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
        Math.max(40, freqEnd),
        now + duration
      );
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public playStartJingle() {
    this.unlock();
    if (this.muted) return;
    // Classic-inspired arcade opening melody
    const notes: Array<[number, number, number]> = [
      [493.88, 0.0, 0.11],
      [987.77, 0.12, 0.11],
      [739.99, 0.24, 0.11],
      [622.25, 0.36, 0.11],
      [987.77, 0.48, 0.08],
      [739.99, 0.58, 0.16],
      [622.25, 0.78, 0.14],

      [523.25, 0.96, 0.11],
      [1046.5, 1.08, 0.11],
      [783.99, 1.2, 0.11],
      [659.25, 1.32, 0.11],
      [1046.5, 1.44, 0.08],
      [783.99, 1.54, 0.16],
      [659.25, 1.72, 0.16],
    ];
    for (const [freq, delay, dur] of notes) {
      this.playTone(freq, freq * 1.01, dur, 'square', 0.055, delay);
    }
  }

  public playWaka(toggle: number) {
    this.unlock();
    if (toggle === 0) {
      this.playTone(260, 520, 0.075, 'triangle', 0.11);
    } else {
      this.playTone(520, 260, 0.075, 'triangle', 0.11);
    }
  }

  public playPowerPellet() {
    this.unlock();
    this.playTone(300, 900, 0.14, 'square', 0.07);
    this.playTone(450, 1200, 0.18, 'triangle', 0.08, 0.06);
  }

  public playEatGhost() {
    this.unlock();
    this.playTone(220, 1320, 0.24, 'sawtooth', 0.085);
    this.playTone(440, 1760, 0.22, 'square', 0.045, 0.04);
  }

  public playEatFruit() {
    this.unlock();
    this.playTone(587.33, 880, 0.09, 'square', 0.06);
    this.playTone(880, 1174.66, 0.1, 'square', 0.06, 0.08);
    this.playTone(1174.66, 1567.98, 0.15, 'triangle', 0.08, 0.16);
  }

  public playDeath() {
    this.unlock();
    this.stopSiren();
    const steps = 10;
    for (let i = 0; i < steps; i++) {
      const f = 880 * Math.pow(0.84, i);
      this.playTone(f, f * 0.72, 0.11, 'sawtooth', 0.07, i * 0.1);
    }
    this.playTone(160, 80, 0.26, 'square', 0.06, 1.05);
  }

  public playLevelClear() {
    this.unlock();
    this.stopSiren();
    const notes = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5, 1318.51];
    notes.forEach((f, idx) => {
      this.playTone(f, f, 0.14, 'square', 0.055, idx * 0.11);
    });
  }

  public updateSiren(
    mode: 'off' | 'normal' | 'fright' | 'eyes',
    dt: number,
    intensity = 0
  ) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running' || mode === 'off') {
      this.stopSiren();
      return;
    }

    if (!this.sirenOsc || !this.sirenGain) {
      this.sirenOsc = this.ctx.createOscillator();
      this.sirenGain = this.ctx.createGain();
      this.sirenOsc.type = 'triangle';
      this.sirenGain.gain.setValueAtTime(0.0001, this.ctx.currentTime);
      this.sirenOsc.connect(this.sirenGain);
      this.sirenGain.connect(this.ctx.destination);
      this.sirenOsc.start();
    }

    this.sirenMode = mode;
    const rate =
      mode === 'eyes' ? 18 : mode === 'fright' ? 9.5 : 3.2 + intensity * 2.8;
    this.sirenPhase += dt * rate;

    const now = this.ctx.currentTime;
    let freq = 220;
    let vol = 0.032;

    if (mode === 'normal') {
      const base = 175 + intensity * 95;
      freq = base + Math.sin(this.sirenPhase) * (42 + intensity * 24);
      this.sirenOsc.type = 'sine';
      vol = 0.032;
    } else if (mode === 'fright') {
      freq = 280 + Math.abs(Math.sin(this.sirenPhase)) * 180;
      this.sirenOsc.type = 'triangle';
      vol = 0.042;
    } else if (mode === 'eyes') {
      freq = 640 + Math.sin(this.sirenPhase) * 320;
      this.sirenOsc.type = 'sine';
      vol = 0.028;
    }

    this.sirenOsc.frequency.setTargetAtTime(freq, now, 0.025);
    this.sirenGain.gain.setTargetAtTime(vol, now, 0.05);
  }

  public stopSiren() {
    this.sirenMode = 'off';
    if (this.sirenOsc) {
      try {
        this.sirenOsc.stop();
        this.sirenOsc.disconnect();
      } catch {
        // Ignore already-stopped oscillator
      }
      this.sirenOsc = null;
    }
    if (this.sirenGain) {
      try {
        this.sirenGain.disconnect();
      } catch {
        // Ignore
      }
      this.sirenGain = null;
    }
  }

  public getSirenMode() {
    return this.sirenMode;
  }

  public destroy() {
    this.stopSiren();
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
