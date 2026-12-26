export class MarbleAudio {
  private ctx: AudioContext | null = null;
  private muted = false;
  private rollGain: GainNode | null = null;
  private rollOsc: OscillatorNode | null = null;
  private rollFilter: BiquadFilterNode | null = null;
  private lastClack = 0;

  public unlock() {
    if (this.muted) return;
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.setupRollingSynth();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  private setupRollingSynth() {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = 52;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 180;

    const gain = this.ctx.createGain();
    gain.gain.value = 0.0;

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start();

    this.rollOsc = osc;
    this.rollFilter = filter;
    this.rollGain = gain;
  }

  public updateRoll(speed: number, grounded: boolean, onIce: boolean) {
    if (!this.ctx || !this.rollGain || !this.rollOsc || !this.rollFilter) return;
    const now = this.ctx.currentTime;
    if (this.muted || !grounded || speed < 0.25) {
      this.rollGain.gain.setTargetAtTime(0, now, 0.05);
      return;
    }
    const norm = Math.min(1, speed / 12.0);
    const vol = norm * (onIce ? 0.025 : 0.048);
    this.rollGain.gain.setTargetAtTime(vol, now, 0.04);
    this.rollOsc.frequency.setTargetAtTime(46 + norm * (onIce ? 95 : 58), now, 0.05);
    this.rollFilter.frequency.setTargetAtTime(onIce ? 420 : 160 + norm * 220, now, 0.05);
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.muted && this.ctx && this.rollGain) {
      this.rollGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.03);
    } else if (!this.muted) {
      this.unlock();
    }
    return this.muted;
  }

  private tone(
    freq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay = 0
  ) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), t);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + duration);
    }
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(volume, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  public playClack(intensity = 0.6) {
    const now = performance.now();
    if (now - this.lastClack < 65) return;
    this.lastClack = now;
    const v = Math.min(0.18, Math.max(0.03, intensity * 0.14));
    this.tone(420 + intensity * 260, 140, 0.075, 'triangle', v);
  }

  public playBumper() {
    this.tone(320, 680, 0.12, 'sine', 0.16);
    this.tone(640, 960, 0.14, 'triangle', 0.09, 0.03);
  }

  public playBoost() {
    this.tone(210, 880, 0.28, 'sawtooth', 0.07);
    this.tone(320, 1240, 0.24, 'sine', 0.08, 0.02);
  }

  public playGem() {
    this.tone(784, 784, 0.12, 'sine', 0.11);
    this.tone(1046, 1046, 0.14, 'sine', 0.11, 0.055);
    this.tone(1318, 1318, 0.20, 'triangle', 0.09, 0.11);
  }

  public playCheckpoint() {
    this.tone(523, 523, 0.16, 'triangle', 0.11);
    this.tone(659, 659, 0.22, 'triangle', 0.10, 0.07);
    this.tone(784, 784, 0.26, 'sine', 0.09, 0.14);
  }

  public playJump() {
    this.tone(200, 520, 0.14, 'sine', 0.10);
  }

  public playFall() {
    this.tone(540, 110, 0.52, 'sine', 0.13);
  }

  public playAcid() {
    this.tone(260, 95, 0.34, 'sawtooth', 0.10);
    this.tone(920, 320, 0.28, 'square', 0.04, 0.04);
  }

  public playTick() {
    this.tone(880, 820, 0.06, 'sine', 0.07);
  }

  public playLevelStart() {
    this.tone(392, 392, 0.16, 'triangle', 0.11);
    this.tone(523, 523, 0.20, 'triangle', 0.11, 0.09);
    this.tone(659, 659, 0.30, 'sine', 0.12, 0.18);
  }

  public playStageClear() {
    const notes = [523, 659, 784, 1046];
    notes.forEach((n, i) => {
      this.tone(n, n, i === 3 ? 0.45 : 0.16, 'triangle', 0.12, i * 0.095);
    });
  }

  public playGameOver() {
    this.tone(392, 349, 0.24, 'triangle', 0.12);
    this.tone(330, 294, 0.26, 'triangle', 0.11, 0.2);
    this.tone(262, 185, 0.5, 'sine', 0.12, 0.42);
  }

  public destroy() {
    if (this.rollOsc) {
      try {
        this.rollOsc.stop();
      } catch {}
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.rollOsc = null;
    this.rollFilter = null;
    this.rollGain = null;
  }
}
