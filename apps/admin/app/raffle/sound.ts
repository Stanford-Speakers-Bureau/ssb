/**
 * Zero-dependency Web Audio API sound effects for the live raffle stage.
 * Synthesizes playful, warm ticks, vortex shimmer, and winner fanfare without
 * requiring external audio assets (fully offline & CSP-safe).
 */
export class RaffleSoundEngine {
  private ctx: AudioContext | null = null;
  private enabled = true;

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  private getContext(): AudioContext | null {
    if (!this.enabled || typeof window === "undefined") return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  /** Soft marimba pop when a pill spawns or pile shakes. */
  playPop(pitchOffset = 0): void {
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = "sine";
    const baseFreq = 320 + pitchOffset * 28;
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.45, now + 0.055);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.05, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.095);
  }

  /** Rising energetic whoosh as pills lift into the vortex. */
  playVortexStart(): void {
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = "triangle";
    osc.frequency.setValueAtTime(180, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.55);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.09, now + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.6);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.62);
  }

  /**
   * Classic game-show / wheel click during hype roulette.
   * Pitch subtly rises with progress (0..1) to build anticipation.
   */
  playTick(progress: number): void {
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    // Climb smoothly from ~420Hz to ~880Hz as the reveal nears
    const freq = 420 + Math.min(1, Math.max(0, progress)) * 460;
    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.62, now + 0.045);

    const volume = 0.075 + progress * 0.055;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  /** Crisp golden detent chime right as the slot reel locks onto the winning name. */
  playLockIn(): void {
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const tones = [
      { freq: 659.25, delay: 0, dur: 0.28, vol: 0.11 },
      { freq: 987.77, delay: 0.045, dur: 0.38, vol: 0.12 },
    ];

    for (const tone of tones) {
      const start = now + tone.delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(tone.freq, start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(tone.vol, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + tone.dur);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + tone.dur + 0.02);
    }
  }

  /** Bright, warm celebratory fanfare arpeggio when the winner lands! */
  playFanfare(): void {
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    // Celebratory Cmaj9 arpeggio: C5 -> E5 -> G5 -> B5 -> D6 -> C6 chord
    const notes = [
      { freq: 523.25, delay: 0.0, dur: 0.42, vol: 0.13 },
      { freq: 659.25, delay: 0.07, dur: 0.42, vol: 0.12 },
      { freq: 783.99, delay: 0.14, dur: 0.48, vol: 0.12 },
      { freq: 987.77, delay: 0.21, dur: 0.55, vol: 0.11 },
      { freq: 1046.5, delay: 0.28, dur: 0.95, vol: 0.15 },
      { freq: 523.25, delay: 0.28, dur: 0.95, vol: 0.10 },
      { freq: 783.99, delay: 0.28, dur: 0.95, vol: 0.10 },
    ];

    for (const note of notes) {
      const start = now + note.delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = "triangle";
      osc.frequency.setValueAtTime(note.freq, start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(note.vol, start + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + note.dur);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + note.dur + 0.02);
    }
  }

  dispose(): void {
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
