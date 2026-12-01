// Synthesized Web Audio API game sound effects (zero external assets required)

class SoundManager {
  private ctx: AudioContext | null = null;
  private muted = false;

  private getContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
  }

  private playTone(
    freq: number,
    duration: number,
    type: OscillatorType = 'sine',
    volume = 0.14,
    delay = 0,
    endFreq?: number
  ): void {
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public playDiceRoll(): void {
    // Crisp dice rattle clicks
    [0, 0.06, 0.13, 0.21, 0.3].forEach((delay, idx) => {
      this.playTone(260 + idx * 45, 0.055, 'triangle', 0.12, delay, 180);
    });
  }

  public playTokenHop(stepIndex = 0): void {
    const base = 420 + (stepIndex % 4) * 30;
    this.playTone(base, 0.08, 'sine', 0.14, 0, base * 1.28);
  }

  public playCapture(): void {
    this.playTone(520, 0.14, 'sawtooth', 0.13, 0, 140);
    this.playTone(220, 0.18, 'triangle', 0.16, 0.08, 90);
  }

  public playHome(): void {
    this.playTone(523.25, 0.14, 'triangle', 0.15, 0);
    this.playTone(659.25, 0.14, 'triangle', 0.15, 0.09);
    this.playTone(783.99, 0.24, 'triangle', 0.16, 0.18);
  }

  public playYourTurn(): void {
    this.playTone(587.33, 0.1, 'sine', 0.1, 0);
    this.playTone(880, 0.14, 'sine', 0.1, 0.08);
  }

  public playWin(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => {
      this.playTone(n, 0.28, 'triangle', 0.16, idx * 0.11);
    });
  }
}

export const soundFX = new SoundManager();
