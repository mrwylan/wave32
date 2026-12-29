import { flattenWavetable } from '../dsp/dspPipeline';
import { SynthParams } from '../types/wavetable';
import { WAVETABLE_WORKLET_CODE } from './wavetableWorklet';

export interface SynthTelemetry {
  effectiveTimbre: number;
  peak: number;
}

export const DEFAULT_SYNTH_PARAMS: SynthParams = {
  timbre: 0.25,
  shape: 0.0,
  cutoff: 0.88,
  resonance: 0.18,
  filterType: 'lp',
  lfoRate: 0.45,
  lfoDepth: 0.35,
  lfoCutoffDepth: 0.0,
  lfoShape: 'sine',
  attack: 0.015,
  decay: 0.25,
  sustain: 0.78,
  release: 0.38,
  envTimbreDepth: 0.12,
  masterGain: 0.68,
  octave: 0,
};

export class MicroFreakSynthEngine {
  private ctx: AudioContext | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private analyser: AnalyserNode | null = null;
  private ready = false;
  private initializing: Promise<void> | null = null;
  private pendingTable: Float32Array | null = null;
  private params: SynthParams = { ...DEFAULT_SYNTH_PARAMS };
  private pitchBend = 0;
  private telemetryListener: ((t: SynthTelemetry) => void) | null = null;

  // Hold / Drone & Arp state
  private heldNotes = new Set<number>();
  private arpTimer: number | null = null;
  private arpStep = 0;
  private arpLastNote: number | null = null;
  private arpPattern = [48, 55, 60, 63, 67, 63, 60, 55]; // C minor 9th synthwave arp
  private arpBpm = 114;

  public setTelemetryListener(cb: ((t: SynthTelemetry) => void) | null): void {
    this.telemetryListener = cb;
  }

  public isReady(): boolean {
    return this.ready && this.ctx?.state === 'running';
  }

  public getAnalyser(): AnalyserNode | null {
    return this.analyser;
  }

  public async ensureStarted(): Promise<void> {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }
      return;
    }
    if (this.initializing) {
      await this.initializing;
      return;
    }

    this.initializing = (async () => {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx({ latencyHint: 'interactive' });
      this.ctx = ctx;

      const blob = new Blob([WAVETABLE_WORKLET_CODE], {
        type: 'application/javascript',
      });
      const url = URL.createObjectURL(blob);
      try {
        await ctx.audioWorklet.addModule(url);
      } finally {
        URL.revokeObjectURL(url);
      }

      const node = new AudioWorkletNode(ctx, 'microfreak-wavetable-processor', {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2],
      });

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.72;

      node.connect(analyser);
      analyser.connect(ctx.destination);

      node.port.onmessage = (e) => {
        if (e.data?.type === 'telemetry' && this.telemetryListener) {
          this.telemetryListener({
            effectiveTimbre: e.data.effectiveTimbre,
            peak: e.data.peak,
          });
        }
      };

      this.workletNode = node;
      this.analyser = analyser;
      this.ready = true;

      node.port.postMessage({
        type: 'setParams',
        params: { ...this.params, pitchBend: this.pitchBend },
      });

      if (this.pendingTable) {
        node.port.postMessage({ type: 'setTable', buffer: this.pendingTable });
      }
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
    })();

    await this.initializing;
  }

  public loadWavetable(frames: Float32Array[]): void {
    const flat = flattenWavetable(frames);
    this.pendingTable = flat;
    if (this.workletNode) {
      // Send a copy so we keep pendingTable intact
      this.workletNode.port.postMessage({
        type: 'setTable',
        buffer: new Float32Array(flat),
      });
    }
  }

  public updateParams(partial: Partial<SynthParams>): void {
    this.params = { ...this.params, ...partial };
    if (this.workletNode) {
      this.workletNode.port.postMessage({
        type: 'setParams',
        params: { ...this.params, pitchBend: this.pitchBend },
      });
    }
  }

  public setPitchBend(bendMinus1To1: number): void {
    this.pitchBend = Math.max(-1, Math.min(1, bendMinus1To1));
    if (this.workletNode) {
      this.workletNode.port.postMessage({
        type: 'setParams',
        params: { pitchBend: this.pitchBend },
      });
    }
  }

  public async noteOn(midiNote: number, velocity = 0.85): Promise<void> {
    await this.ensureStarted();
    this.workletNode?.port.postMessage({
      type: 'noteOn',
      note: midiNote,
      velocity,
    });
  }

  public noteOff(midiNote: number): void {
    if (this.heldNotes.has(midiNote)) return;
    this.workletNode?.port.postMessage({
      type: 'noteOff',
      note: midiNote,
    });
  }

  public allNotesOff(): void {
    this.heldNotes.clear();
    this.stopArp();
    this.workletNode?.port.postMessage({ type: 'allNotesOff' });
  }

  public async toggleDrone(active: boolean, baseNote = 48): Promise<void> {
    if (active) {
      await this.ensureStarted();
      this.stopArp();
      const root = baseNote + this.params.octave * 12;
      const chord = [root, root + 7, root + 12]; // rich open fifth + octave drone
      this.heldNotes.clear();
      for (const n of chord) {
        this.heldNotes.add(n);
        this.workletNode?.port.postMessage({
          type: 'noteOn',
          note: n,
          velocity: 0.72,
        });
      }
    } else {
      for (const n of this.heldNotes) {
        this.workletNode?.port.postMessage({ type: 'noteOff', note: n });
      }
      this.heldNotes.clear();
    }
  }

  public async toggleArp(active: boolean, bpm = 114): Promise<void> {
    this.arpBpm = bpm;
    if (!active) {
      this.stopArp();
      return;
    }
    await this.ensureStarted();
    await this.toggleDrone(false);
    this.stopArp();

    const stepMs = (60 / this.arpBpm / 2) * 1000; // 8th notes
    this.arpStep = 0;

    const triggerStep = () => {
      if (this.arpLastNote !== null) {
        this.workletNode?.port.postMessage({
          type: 'noteOff',
          note: this.arpLastNote,
        });
      }
      const note =
        this.arpPattern[this.arpStep % this.arpPattern.length] +
        this.params.octave * 12;
      this.arpStep++;
      this.arpLastNote = note;
      this.workletNode?.port.postMessage({
        type: 'noteOn',
        note,
        velocity: 0.78,
      });
    };

    triggerStep();
    this.arpTimer = window.setInterval(triggerStep, stepMs);
  }

  public stopArp(): void {
    if (this.arpTimer !== null) {
      window.clearInterval(this.arpTimer);
      this.arpTimer = null;
    }
    if (this.arpLastNote !== null) {
      this.workletNode?.port.postMessage({
        type: 'noteOff',
        note: this.arpLastNote,
      });
      this.arpLastNote = null;
    }
  }

  public dispose(): void {
    this.allNotesOff();
    this.workletNode?.disconnect();
    this.analyser?.disconnect();
    this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.workletNode = null;
    this.ready = false;
  }
}
