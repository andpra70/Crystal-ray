/**
 * Authentic Atari 1983 Crystal Castles Web Audio synthesizer.
 * Zero external audio assets — pure crisp procedural chiptune & crystal chimes!
 */
export class CastleAudio {
  private ctx: AudioContext | null = null;
  private muted = false;
  private gemCombo = 0;
  private lastGemTime = 0;
  private hatTimer: number | null = null;
  private hatStep = 0;
  private lastBuzz = 0;

  public unlock() {
    if (this.muted) return;
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.muted) {
      this.stopHatMelody();
    } else {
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
    osc.frequency.setValueAtTime(Math.max(24, freq), t);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(24, endFreq), t + duration);
    }
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(volume, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  public playGem() {
    const now = performance.now();
    if (now - this.lastGemTime < 520) {
      this.gemCombo = Math.min(10, this.gemCombo + 1);
    } else {
      this.gemCombo = 0;
    }
    this.lastGemTime = now;
    const scale = [523, 587, 659, 784, 880, 987, 1046, 1175, 1318, 1568, 1760];
    const base = scale[this.gemCombo];
    this.tone(base, base * 1.12, 0.09, 'sine', 0.11);
    this.tone(base * 1.5, base * 1.5, 0.08, 'triangle', 0.06, 0.025);
  }

  public playJump() {
    this.tone(240, 620, 0.15, 'triangle', 0.11);
    this.tone(360, 780, 0.11, 'sine', 0.05, 0.02);
  }

  public playStun() {
    this.tone(420, 180, 0.12, 'square', 0.06);
    this.tone(680, 260, 0.09, 'triangle', 0.08, 0.03);
  }

  public playTunnel() {
    this.tone(300, 980, 0.18, 'sine', 0.09);
    this.tone(920, 280, 0.20, 'triangle', 0.08, 0.08);
  }

  public playHoney() {
    const notes = [587, 740, 880, 1175];
    notes.forEach((n, i) => {
      this.tone(n, n, 0.11, 'triangle', 0.10, i * 0.055);
    });
  }

  public playEnemyDefeat() {
    this.tone(520, 1180, 0.10, 'square', 0.07);
    this.tone(780, 1560, 0.16, 'sine', 0.09, 0.05);
  }

  public playHatPickup() {
    const notes = [523, 659, 784, 1046, 1318];
    notes.forEach((n, i) => {
      this.tone(n, n * 1.02, 0.10, 'triangle', 0.10, i * 0.045);
    });
    this.startHatMelody();
  }

  public startHatMelody() {
    this.stopHatMelody();
    if (this.muted) return;
    const riff = [523, 659, 784, 659, 587, 740, 880, 740];
    this.hatTimer = window.setInterval(() => {
      if (this.muted) return;
      const f = riff[this.hatStep % riff.length];
      this.tone(f, f * 1.02, 0.09, 'triangle', 0.055);
      this.hatStep++;
    }, 135);
  }

  public stopHatMelody() {
    if (this.hatTimer !== null) {
      clearInterval(this.hatTimer);
      this.hatTimer = null;
    }
  }

  public playWitchCackle() {
    const cackle = [660, 587, 698, 554, 740, 493];
    cackle.forEach((f, i) => {
      this.tone(f, f * 0.85, 0.11, 'sawtooth', 0.045, i * 0.09);
    });
  }

  public playBeeBuzz() {
    const now = performance.now();
    if (now - this.lastBuzz < 180) return;
    this.lastBuzz = now;
    this.tone(190, 225, 0.09, 'sawtooth', 0.032);
  }

  public playWarp() {
    const sweep = [330, 440, 554, 659, 880, 1108, 1318, 1760];
    sweep.forEach((f, i) => {
      this.tone(f, f * 1.15, 0.18, 'triangle', 0.10, i * 0.055);
    });
  }

  public playLoseLife() {
    this.stopHatMelody();
    this.tone(392, 330, 0.18, 'sawtooth', 0.09);
    this.tone(294, 220, 0.22, 'sawtooth', 0.09, 0.14);
    this.tone(196, 105, 0.36, 'triangle', 0.11, 0.32);
  }

  public playStageStart() {
    const notes = [392, 523, 659, 784];
    notes.forEach((n, i) => {
      this.tone(n, n, i === 3 ? 0.28 : 0.11, 'triangle', 0.10, i * 0.07);
    });
  }

  public playStageClear() {
    this.stopHatMelody();
    const notes = [523, 659, 784, 1046, 987, 1046, 1318];
    notes.forEach((n, i) => {
      this.tone(n, n, i === 6 ? 0.42 : 0.12, 'triangle', 0.11, i * 0.085);
    });
  }

  public playVictory() {
    this.stopHatMelody();
    const notes = [523, 659, 784, 1046, 1318, 1046, 1318, 1568];
    notes.forEach((n, i) => {
      this.tone(n, n, i === 7 ? 0.6 : 0.15, 'triangle', 0.12, i * 0.10);
    });
  }

  public playGameOver() {
    this.stopHatMelody();
    const notes = [392, 370, 349, 294, 262];
    notes.forEach((n, i) => {
      this.tone(n, n * 0.96, i === 4 ? 0.55 : 0.2, 'triangle', 0.11, i * 0.18);
    });
  }

  public destroy() {
    this.stopHatMelody();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
