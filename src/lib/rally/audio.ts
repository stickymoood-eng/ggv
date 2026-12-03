/** Rally sound made in Web Audio: four-cylinder turbo engine, turbo whistle, surface noise and impacts */
import type { RallyCar } from "./physics";

export class RallyAudio {
  private context: AudioContext | null = null;
  private engine: OscillatorNode[] = [];
  private engineGain!: GainNode;
  private engineTone!: BiquadFilterNode;
  private turbo!: OscillatorNode;
  private turboGain!: GainNode;
  private surfaceGain!: GainNode;
  private surfaceTone!: BiquadFilterNode;
  private squealGain!: GainNode;
  private noise!: AudioBuffer;
  private boost = 0;

  /** Call from a key or click: browsers only start sound after one */
  start(): void {
    if (this.context) {
      void this.context.resume();
      return;
    }
    const ctx = new AudioContext();
    this.context = ctx;
    const gain = (to: AudioNode = ctx.destination) => {
      const g = ctx.createGain();
      g.gain.value = 0;
      g.connect(to);
      return g;
    };
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const noiseSource = () => {
      const source = ctx.createBufferSource();
      source.buffer = this.noise;
      source.loop = true;
      source.start();
      return source;
    };

    this.engineGain = gain();
    this.engineTone = ctx.createBiquadFilter();
    this.engineTone.type = "lowpass";
    this.engineTone.connect(this.engineGain);
    // Firing frequency, its half (the uneven burble) and its octave
    this.engine = ([["sawtooth", 0.5], ["square", 0.3], ["sawtooth", 0.18]] as const).map(([type, level]) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      const g = ctx.createGain();
      g.gain.value = level;
      osc.connect(g).connect(this.engineTone);
      osc.start();
      return osc;
    });
    this.turboGain = gain();
    this.turbo = ctx.createOscillator();
    this.turbo.connect(this.turboGain);
    this.turbo.start();

    this.surfaceGain = gain();
    this.surfaceTone = ctx.createBiquadFilter();
    this.surfaceTone.type = "bandpass";
    this.surfaceTone.Q.value = 0.7;
    noiseSource().connect(this.surfaceTone).connect(this.surfaceGain);

    this.squealGain = gain();
    const squeal = ctx.createBiquadFilter();
    squeal.type = "bandpass";
    squeal.frequency.value = 950;
    squeal.Q.value = 12;
    noiseSource().connect(squeal).connect(this.squealGain);
  }

  update(car: RallyCar, volume: number): void {
    const ctx = this.context;
    if (!ctx) return;
    const set = (p: AudioParam, v: number, t = 0.03) => p.setTargetAtTime(v, ctx.currentTime, t);
    const firing = (car.rpm / 60) * 2;
    set(this.engine[0].frequency, firing);
    set(this.engine[1].frequency, firing / 2);
    set(this.engine[2].frequency, firing * 2.01);
    set(this.engineTone.frequency, 500 + car.throttle * 2200 + car.rpm * 0.25);
    set(this.engineGain.gain, volume * (0.1 + car.throttle * 0.14));
    this.boost += (car.throttle * Math.min(1, car.rpm / 5000) - this.boost) * 0.06;
    set(this.turbo.frequency, 1800 + this.boost * 4200);
    set(this.turboGain.gain, volume * this.boost * 0.018);

    const speed = car.velocity.length();
    const contact = car.wheels.filter((w) => w.contact);
    const surface = contact[0]?.surface ?? "asphalt";
    const sliding = contact.reduce((s, w) => s + w.sliding, 0) / 4;
    const loose = surface !== "asphalt";
    set(this.surfaceTone.frequency, { asphalt: 500, gravel: 2200, dirt: 1100, mud: 350, grass: 800, sand: 1500, water: 2800 }[surface]);
    set(this.surfaceGain.gain, volume * (contact.length / 4) * Math.min(0.35, speed * (loose ? 0.006 : 0.0015) + (loose ? sliding * 0.2 : 0)));
    set(this.squealGain.gain, volume * (loose ? 0 : Math.min(0.25, sliding * 0.35)));

    if (car.impact > 2) this.thud(Math.min(1, car.impact / 12) * volume);
    car.impact = 0;
  }

  private thud(level: number): void {
    const ctx = this.context!;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    const tone = ctx.createBiquadFilter();
    tone.type = "lowpass";
    tone.frequency.value = 220;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(level, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    source.connect(tone).connect(gain).connect(ctx.destination);
    source.start();
    source.stop(ctx.currentTime + 0.3);
  }

  suspend(): void {
    void this.context?.suspend();
  }

  dispose(): void {
    void this.context?.close();
    this.context = null;
  }
}
