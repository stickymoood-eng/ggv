/** Drone sound, synthesised: one voice per motor at its blade-pass frequency, plus prop wash noise */

const BLADES = 3;

export class DroneAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private voices: { osc: OscillatorNode; harmonic: OscillatorNode; gain: GainNode }[] = [];
  private washGain: GainNode | null = null;
  private washFilter: BiquadFilterNode | null = null;

  start(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    try {
      const ctx = new AudioContext();
      const master = ctx.createGain();
      master.gain.value = 0;
      const compressor = ctx.createDynamicsCompressor();
      master.connect(compressor).connect(ctx.destination);
      for (let i = 0; i < 4; i++) {
        const gain = ctx.createGain();
        gain.gain.value = 0;
        const filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = 5200;
        const osc = ctx.createOscillator();
        osc.type = "sawtooth";
        const harmonic = ctx.createOscillator();
        harmonic.type = "triangle";
        osc.connect(filter);
        harmonic.connect(filter);
        filter.connect(gain).connect(master);
        osc.start();
        harmonic.start();
        this.voices.push({ osc, harmonic, gain });
      }
      const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource();
      src.buffer = noise;
      src.loop = true;
      const washFilter = ctx.createBiquadFilter();
      washFilter.type = "bandpass";
      washFilter.Q.value = 0.7;
      const washGain = ctx.createGain();
      washGain.gain.value = 0;
      src.connect(washFilter).connect(washGain).connect(master);
      src.start();
      this.ctx = ctx;
      this.master = master;
      this.washFilter = washFilter;
      this.washGain = washGain;
      void ctx.resume();
    } catch (err) {
      console.warn("Drone audio could not start", err);
    }
  }

  /** `volume` 0..1; 0 silences (paused, muted) */
  update(motors: readonly number[], maxRpm: number, airSpeedMs: number, volume: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const now = ctx.currentTime;
    this.master.gain.setTargetAtTime(volume * 0.5, now, 0.03);
    let sum = 0;
    this.voices.forEach((v, i) => {
      const m = motors[i];
      sum += m;
      // Slightly detuned, so the four beat against each other
      const hz = Math.max(20, ((m * maxRpm) / 60) * BLADES * (1 + (i - 1.5) * 0.006));
      v.osc.frequency.setTargetAtTime(hz, now, 0.015);
      v.harmonic.frequency.setTargetAtTime(hz * 2, now, 0.015);
      v.gain.gain.setTargetAtTime(m > 0.01 ? 0.04 + 0.16 * m : 0, now, 0.02);
    });
    this.washFilter!.frequency.setTargetAtTime(500 + sum * 500 + airSpeedMs * 30, now, 0.05);
    this.washGain!.gain.setTargetAtTime(0.03 * sum + Math.min(0.25, airSpeedMs * 0.006), now, 0.05);
  }

  stop(): void {
    this.master?.gain.setTargetAtTime(0, this.ctx!.currentTime, 0.02);
  }

  dispose(): void {
    void this.ctx?.close();
    this.ctx = null;
    this.voices = [];
  }
}
