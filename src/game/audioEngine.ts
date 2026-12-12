// 100% Web Audio API Procedural Sound Synthesizer for Origami Drift

class OrigamiAudioEngine {
  private ctx: AudioContext | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windSubGain: GainNode | null = null;
  private windSubOsc: OscillatorNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private isMuted = false;
  private isRunning = false;

  public init(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    // Generate 3-second seamless white/pink-ish noise buffer
    const bufferSize = ctx.sampleRate * 3;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const output = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.96300 * b1 + white * 0.2965164;
      b2 = 0.57000 * b2 + white * 1.0526913;
      output[i] = (b0 + b1 + b2 + white * 0.1848) * 0.15;
    }
    this.noiseBuffer = buffer;

    // Continuous Wind-Rush Loop
    const windSource = ctx.createBufferSource();
    windSource.buffer = buffer;
    windSource.loop = true;

    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 320;
    windFilter.Q.value = 2.8;

    const windGain = ctx.createGain();
    windGain.gain.value = 0.0;

    windSource.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(ctx.destination);
    windSource.start(0);

    // Subtle warm air hum oscillator
    const subOsc = ctx.createOscillator();
    subOsc.type = 'sine';
    subOsc.frequency.value = 110;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.0;
    subOsc.connect(subGain);
    subGain.connect(ctx.destination);
    subOsc.start(0);

    this.windFilter = windFilter;
    this.windGain = windGain;
    this.windSubOsc = subOsc;
    this.windSubGain = subGain;
    this.isRunning = true;
  }

  public setMuted(muted: boolean): void {
    this.isMuted = muted;
    if (this.ctx && this.windGain && this.windSubGain) {
      const now = this.ctx.currentTime;
      if (muted) {
        this.windGain.gain.setTargetAtTime(0, now, 0.05);
        this.windSubGain.gain.setTargetAtTime(0, now, 0.05);
      }
    }
  }

  public getMuted(): boolean {
    return this.isMuted;
  }

  /**
   * Updates continuous wind rush pitch and volume based on plane airspeed (12..55)
   */
  public updateWind(airspeed: number, inThermal: boolean, active: boolean): void {
    if (!this.ctx || !this.windFilter || !this.windGain || !this.windSubGain || !this.windSubOsc) {
      return;
    }

    const now = this.ctx.currentTime;
    if (!active || this.isMuted || !this.isRunning) {
      this.windGain.gain.setTargetAtTime(0, now, 0.08);
      this.windSubGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }

    const norm = Math.max(0, Math.min(1, (airspeed - 12) / 40));
    const targetFreq = 240 + norm * 720 + (inThermal ? 180 : 0);
    const targetGain = 0.04 + norm * 0.16 + (inThermal ? 0.05 : 0);

    this.windFilter.frequency.setTargetAtTime(targetFreq, now, 0.06);
    this.windFilter.Q.setTargetAtTime(inThermal ? 1.8 : 2.6 - norm * 0.8, now, 0.08);
    this.windGain.gain.setTargetAtTime(targetGain, now, 0.06);

    this.windSubOsc.frequency.setTargetAtTime(85 + norm * 75, now, 0.08);
    this.windSubGain.gain.setTargetAtTime(0.008 + norm * 0.02, now, 0.08);
  }

  /**
   * Pleasant wooden marimba + bell chime when passing through a target ring.
   * Pitch rises harmoniously with combo streak.
   */
  public playRingChime(combo: number, isGold: boolean): void {
    if (this.isMuted) return;
    this.init();
    if (!this.ctx) return;

    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Pentatonic major frequencies (C5, D5, E5, G5, A5, C6, D6, E6, G6, A6)
    const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51, 1567.98, 1760.0];
    const idx = Math.min(scale.length - 1, Math.max(0, combo - 1));
    const baseFreq = scale[idx] * (isGold ? 1.12246 : 1.0); // Gold rings sound a major second brighter

    // 1. Primary Marimba Fundamental (Sine)
    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(baseFreq, now);

    gain1.gain.setValueAtTime(0.001, now);
    gain1.gain.linearRampToValueAtTime(0.24, now + 0.012);
    gain1.gain.exponentialRampToValueAtTime(0.0008, now + 0.65);

    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.68);

    // 2. Marimba 4th harmonic overtone (gives warm hollow wooden mallet timbre)
    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(baseFreq * 2.0, now);

    gain2.gain.setValueAtTime(0.001, now);
    gain2.gain.linearRampToValueAtTime(0.09, now + 0.008);
    gain2.gain.exponentialRampToValueAtTime(0.0005, now + 0.28);

    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.start(now);
    osc2.stop(now + 0.3);

    // 3. Delayed sparkling fifth chime arpeggio
    const osc3 = ctx.createOscillator();
    const gain3 = ctx.createGain();
    osc3.type = 'sine';
    osc3.frequency.setValueAtTime(baseFreq * 1.498, now + 0.075);

    gain3.gain.setValueAtTime(0.0001, now);
    gain3.gain.setValueAtTime(0.001, now + 0.075);
    gain3.gain.linearRampToValueAtTime(0.14, now + 0.09);
    gain3.gain.exponentialRampToValueAtTime(0.0006, now + 0.72);

    osc3.connect(gain3);
    gain3.connect(ctx.destination);
    osc3.start(now + 0.075);
    osc3.stop(now + 0.75);
  }

  /**
   * Crisp paper-flutter sound when pressing Spacebar for a wing-flutter boost.
   */
  public playFlutterBoost(): void {
    if (this.isMuted) return;
    this.init();
    if (!this.ctx || !this.noiseBuffer) return;

    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Two quick paper wing snaps
    for (let i = 0; i < 2; i++) {
      const offset = i * 0.075;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(900 + i * 350, now + offset);
      filter.frequency.exponentialRampToValueAtTime(420, now + offset + 0.11);
      filter.Q.value = 2.2;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now + offset);
      gain.gain.linearRampToValueAtTime(0.28, now + offset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.13);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      src.start(now + offset, Math.random() * 1.5, 0.15);
    }

    // Gentle airy lift tone
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(540, now + 0.25);

    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.08, now + 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.3);
  }

  /**
   * Soft tactile paper-crumple sound when the plane clips a floating island.
   */
  public playPaperCrumple(): void {
    if (this.isMuted) return;
    this.init();
    if (!this.ctx || !this.noiseBuffer) return;

    const ctx = this.ctx;
    const now = ctx.currentTime;

    // 4 staggered crinkle bursts at high-mid cardstock frequencies
    const delays = [0, 0.045, 0.105, 0.17];
    const freqs = [1450, 1950, 1180, 1650];

    delays.forEach((d, idx) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(freqs[idx], now + d);
      filter.Q.value = 3.5;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now + d);
      gain.gain.linearRampToValueAtTime(0.32 - idx * 0.05, now + d + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.002, now + d + 0.075);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(now + d, Math.random() * 2, 0.09);
    });

    // Low cardboard thud
    const thud = ctx.createOscillator();
    const thudGain = ctx.createGain();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(145, now);
    thud.frequency.exponentialRampToValueAtTime(52, now + 0.18);

    thudGain.gain.setValueAtTime(0.22, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);

    thud.connect(thudGain);
    thudGain.connect(ctx.destination);
    thud.start(now);
    thud.stop(now + 0.22);
  }

  /**
   * Gentle rising harmonic breeze sound when entering a thermal updraft.
   */
  public playThermalEnter(): void {
    if (this.isMuted) return;
    this.init();
    if (!this.ctx) return;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const freqs = [392.0, 493.88, 587.33]; // G4, B4, D5 warm chord

    freqs.forEach((f, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + i * 0.06);
      osc.frequency.exponentialRampToValueAtTime(f * 1.06, now + 0.55 + i * 0.06);

      gain.gain.setValueAtTime(0.001, now + i * 0.06);
      gain.gain.linearRampToValueAtTime(0.06, now + i * 0.06 + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.6 + i * 0.06);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.06);
      osc.stop(now + 0.65 + i * 0.06);
    });
  }

  /**
   * Soft paper-on-cardstock slide and gentle chime when touching down smoothly on the runway.
   */
  public playTouchdown(): void {
    if (this.isMuted) return;
    this.init();
    if (!this.ctx || !this.noiseBuffer) return;

    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Soft paper slide swoosh
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(620, now);
    filter.frequency.exponentialRampToValueAtTime(240, now + 0.34);
    filter.Q.value = 1.9;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.2, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now, Math.random() * 1.5, 0.4);

    // Warm two-note landing confirmation chord
    [440, 554.37].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.07);
      g.gain.setValueAtTime(0.001, now + idx * 0.07);
      g.gain.linearRampToValueAtTime(0.11, now + idx * 0.07 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0008, now + idx * 0.07 + 0.45);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now + idx * 0.07);
      osc.stop(now + idx * 0.07 + 0.48);
    });
  }

  /**
   * Crisp upward breeze tone when lifting off the origami runway.
   */
  public playTakeoff(): void {
    if (this.isMuted) return;
    this.init();
    if (!this.ctx) return;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const notes = [392.0, 523.25, 659.25];

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.065);
      g.gain.setValueAtTime(0.001, now + idx * 0.065);
      g.gain.linearRampToValueAtTime(0.09, now + idx * 0.065 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0008, now + idx * 0.065 + 0.38);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now + idx * 0.065);
      osc.stop(now + idx * 0.065 + 0.4);
    });
  }
}

export const audioEngine = new OrigamiAudioEngine();
