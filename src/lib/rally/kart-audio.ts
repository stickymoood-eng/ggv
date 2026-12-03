/** Kart sound made in Web Audio: high-pitched 125cc 2-stroke, no turbo, buzzy exhaust */
import type { KartCar } from "./kart-physics";

export class KartAudio {
  private context: AudioContext | null = null;
  private engine: OscillatorNode[] = [];
  private engineGain!: GainNode;
  private engineTone!: BiquadFilterNode;
  private exhaustBuzz!: OscillatorNode;
  private exhaustGain!: GainNode;
  private surfaceGain!: GainNode;
  private surfaceTone!: BiquadFilterNode;
  private squealGain!: GainNode;
  private noise!: AudioBuffer;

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
    // 2-stroke: single-cylinder firing once per revolution — buzzy, high-pitched
    // Square wave for the harsh 2-stroke sound + sawtooth harmonic
    this.engine = ([["square", 0.4], ["sawtooth", 0.25], ["square", 0.12]] as const).map(([type, level]) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      const g = ctx.createGain();
      g.gain.value = level;
      osc.connect(g).connect(this.engineTone);
      osc.start();
      return osc;
    });

    // Exhaust buzz: characteristic 2-stroke exhaust resonance
    this.exhaustGain = gain();
    this.exhaustBuzz = ctx.createOscillator();
    this.exhaustBuzz.type = "sawtooth";
    const exhaustFilter = ctx.createBiquadFilter();
    exhaustFilter.type = "bandpass";
    exhaustFilter.frequency.value = 3200;
    exhaustFilter.Q.value = 2;
    this.exhaustBuzz.connect(exhaustFilter).connect(this.exhaustGain);
    this.exhaustBuzz.start();

    this.surfaceGain = gain();
    this.surfaceTone = ctx.createBiquadFilter();
    this.surfaceTone.type = "bandpass";
    this.surfaceTone.Q.value = 0.6;
    noiseSource().connect(this.surfaceTone).connect(this.surfaceGain);

    this.squealGain = gain();
    const squeal = ctx.createBiquadFilter();
    squeal.type = "bandpass";
    squeal.frequency.value = 1200; // higher squeal for kart tyres
    squeal.Q.value = 10;
    noiseSource().connect(squeal).connect(this.squealGain);
  }

  update(car: KartCar, volume: number): void {
    const ctx = this.context;
    if (!ctx) return;
    const set = (p: AudioParam, v: number, t = 0.025) => p.setTargetAtTime(v, ctx.currentTime, t);
    // 2-stroke: fires once per revolution (single cylinder)
    const firing = car.rpm / 60;
    set(this.engine[0].frequency, firing);
    set(this.engine[1].frequency, firing * 2.01); // first harmonic
    set(this.engine[2].frequency, firing * 3.02); // second harmonic for buzziness
    set(this.engineTone.frequency, 800 + car.throttle * 3500 + car.rpm * 0.3);
    set(this.engineGain.gain, volume * (0.08 + car.throttle * 0.12));

    // Exhaust buzz follows RPM
    set(this.exhaustBuzz.frequency, firing * 1.5);
    set(this.exhaustGain.gain, volume * car.throttle * 0.04);

    const speed = car.velocity.length();
    const contact = car.wheels.filter((w) => w.contact);
    const sliding = contact.reduce((s, w) => s + w.sliding, 0) / 4;
    set(this.surfaceTone.frequency, 600 + speed * 50);
    set(this.surfaceGain.gain, volume * (contact.length / 4) * Math.min(0.2, speed * 0.002));
    set(this.squealGain.gain, volume * Math.min(0.3, sliding * 0.45));

    if (car.impact > 1.5) this.thud(Math.min(1, car.impact / 8) * volume);
    car.impact = 0;
  }

  private thud(level: number): void {
    const ctx = this.context!;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    const tone = ctx.createBiquadFilter();
    tone.type = "lowpass";
    tone.frequency.value = 180;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(level, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.2);
    source.connect(tone).connect(gain).connect(ctx.destination);
    source.start();
    source.stop(ctx.currentTime + 0.25);
  }

  suspend(): void {
    void this.context?.suspend();
  }

  dispose(): void {
    void this.context?.close();
    this.context = null;
  }
}
