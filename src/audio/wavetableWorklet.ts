/**
 * Inline AudioWorklet processor source for zero-latency 4-voice paraphonic
 * MicroFreak wavetable synthesis (32 frames x 2048 samples) with bilinear
 * morphing, wavefold audition, 2x oversampled SEM-style SVF, ADSR, and LFO.
 */
export const WAVETABLE_WORKLET_CODE = `
class MicroFreakWavetableProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.CYCLES = 32;
    this.CYCLE_LEN = 2048;
    this.table = new Float32Array(this.CYCLES * this.CYCLE_LEN);
    // Initialize with clean sine so audio is immediately musical
    for (let f = 0; f < this.CYCLES; f++) {
      const base = f * this.CYCLE_LEN;
      for (let i = 0; i < this.CYCLE_LEN; i++) {
        this.table[base + i] = Math.sin((2 * Math.PI * i) / this.CYCLE_LEN);
      }
    }

    this.params = {
      timbre: 0.25,
      shape: 0.0,
      cutoff: 0.85,
      resonance: 0.15,
      filterType: 'lp',
      lfoRate: 0.65,
      lfoDepth: 0.25,
      lfoCutoffDepth: 0.0,
      lfoShape: 'sine',
      attack: 0.015,
      decay: 0.28,
      sustain: 0.72,
      release: 0.35,
      envTimbreDepth: 0.15,
      masterGain: 0.65,
      pitchBend: 0,
    };

    // Smoothed controls to prevent zipper noise
    this.sTimbre = this.params.timbre;
    this.sCutoff = this.params.cutoff;
    this.sShape = this.params.shape;
    this.sRes = this.params.resonance;
    this.sGain = this.params.masterGain;

    // 4-voice paraphonic pool
    this.voices = Array.from({ length: 4 }, () => ({
      active: false,
      note: -1,
      freq: 220,
      phase: 0,
      velocity: 1,
      gate: false,
      env: 0,
      stage: 'idle', // attack | decay | sustain | release | idle
      age: 0,
    }));
    this.voiceCounter = 0;

    // Shared SVF filter state (paraphonic analog filter style like MicroFreak!)
    this.svfLow = 0;
    this.svfBand = 0;

    // LFO state
    this.lfoPhase = 0;
    this.lfoRandomVal = 0;
    this.lastLfoCycle = 0;

    this.telemetryCounter = 0;
    this.peakMeter = 0;

    this.port.onmessage = (e) => {
      const msg = e.data;
      if (!msg) return;
      if (msg.type === 'setTable' && msg.buffer instanceof Float32Array) {
        if (msg.buffer.length === this.CYCLES * this.CYCLE_LEN) {
          this.table.set(msg.buffer);
        }
      } else if (msg.type === 'setParams') {
        Object.assign(this.params, msg.params);
      } else if (msg.type === 'noteOn') {
        this.noteOn(msg.note, msg.velocity ?? 0.85);
      } else if (msg.type === 'noteOff') {
        this.noteOff(msg.note);
      } else if (msg.type === 'allNotesOff') {
        for (const v of this.voices) {
          v.gate = false;
          if (v.active) v.stage = 'release';
        }
      }
    };
  }

  midiToFreq(note) {
    return 440 * Math.pow(2, (note - 69) / 12);
  }

  noteOn(note, velocity) {
    // Reuse voice if same note already playing
    let v = this.voices.find((x) => x.active && x.note === note);
    if (!v) {
      v = this.voices.find((x) => !x.active);
    }
    if (!v) {
      // Steal oldest voice
      v = this.voices.reduce((oldest, cur) => (cur.age < oldest.age ? cur : oldest), this.voices[0]);
    }
    v.active = true;
    v.note = note;
    v.freq = this.midiToFreq(note);
    v.velocity = velocity;
    v.gate = true;
    v.stage = 'attack';
    v.age = ++this.voiceCounter;
  }

  noteOff(note) {
    for (const v of this.voices) {
      if (v.active && v.note === note && v.gate) {
        v.gate = false;
        v.stage = 'release';
      }
    }
  }

  sampleTable(phase01, framePos) {
    const f0 = Math.floor(framePos);
    const f1 = f0 < 31 ? f0 + 1 : 31;
    const fFrac = framePos - f0;

    const sPos = phase01 * this.CYCLE_LEN;
    const i0 = Math.floor(sPos) & 2047;
    const i1 = (i0 + 1) & 2047;
    const sFrac = sPos - Math.floor(sPos);

    const b0 = f0 * this.CYCLE_LEN;
    const b1 = f1 * this.CYCLE_LEN;

    const v00 = this.table[b0 + i0];
    const v01 = this.table[b0 + i1];
    const sample0 = v00 + (v01 - v00) * sFrac;

    if (f0 === f1 || fFrac < 1e-6) {
      return sample0;
    }

    const v10 = this.table[b1 + i0];
    const v11 = this.table[b1 + i1];
    const sample1 = v10 + (v11 - v10) * sFrac;
    return sample0 + (sample1 - sample0) * fFrac;
  }

  process(_inputs, outputs) {
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const outL = output[0];
    const outR = output[1];
    const blockSize = outL.length;
    const sr = sampleRate;
    const smooth = 0.004;

    const attackStep = 1 / Math.max(0.002 * sr, this.params.attack * sr);
    const decayStep = 1 / Math.max(0.005 * sr, this.params.decay * sr);
    const releaseStep = 1 / Math.max(0.005 * sr, this.params.release * sr);
    const sustain = this.params.sustain;
    const pitchRatio = Math.pow(2, (this.params.pitchBend * 2) / 12);

    let lastEffectiveTimbre = this.sTimbre;

    for (let i = 0; i < blockSize; i++) {
      this.sTimbre += (this.params.timbre - this.sTimbre) * smooth;
      this.sCutoff += (this.params.cutoff - this.sCutoff) * smooth;
      this.sShape += (this.params.shape - this.sShape) * smooth;
      this.sRes += (this.params.resonance - this.sRes) * smooth;
      this.sGain += (this.params.masterGain - this.sGain) * smooth;

      // Advance LFO
      this.lfoPhase += this.params.lfoRate / sr;
      if (this.lfoPhase >= 1) {
        this.lfoPhase -= 1;
        this.lfoRandomVal = Math.random() * 2 - 1;
      }

      let lfoVal = 0;
      const lp = this.lfoPhase;
      if (this.params.lfoShape === 'sine') {
        lfoVal = Math.sin(lp * 2 * Math.PI);
      } else if (this.params.lfoShape === 'tri') {
        lfoVal = lp < 0.25 ? lp * 4 : lp < 0.75 ? 2 - lp * 4 : lp * 4 - 4;
      } else if (this.params.lfoShape === 'saw') {
        lfoVal = 1 - 2 * lp;
      } else {
        lfoVal = this.lfoRandomVal;
      }

      // Sum voices
      let mix = 0;
      let maxVoiceEnv = 0;
      for (let vIdx = 0; vIdx < 4; vIdx++) {
        const v = this.voices[vIdx];
        if (!v.active) continue;

        // ADSR step
        if (v.stage === 'attack') {
          v.env += attackStep;
          if (v.env >= 1) {
            v.env = 1;
            v.stage = 'decay';
          }
        } else if (v.stage === 'decay') {
          v.env -= decayStep * (1 - sustain);
          if (v.env <= sustain) {
            v.env = sustain;
            v.stage = 'sustain';
          }
        } else if (v.stage === 'sustain') {
          v.env += (sustain - v.env) * 0.002;
        } else if (v.stage === 'release') {
          v.env -= releaseStep * Math.max(0.15, v.env + 0.05);
          if (v.env <= 0.0005) {
            v.env = 0;
            v.active = false;
            v.stage = 'idle';
            continue;
          }
        }

        if (v.env > maxVoiceEnv) maxVoiceEnv = v.env;

        const modTimbre = Math.max(
          0,
          Math.min(
            1,
            this.sTimbre +
              lfoVal * this.params.lfoDepth * 0.5 +
              v.env * this.params.envTimbreDepth * 0.5
          )
        );
        lastEffectiveTimbre = modTimbre;

        let osc = this.sampleTable(v.phase, modTimbre * 31);

        // Optional Shape wavefolder / saturation audition stage
        if (this.sShape > 0.005) {
          const foldGain = 1 + this.sShape * 2.8;
          const folded = Math.sin(osc * foldGain * Math.PI * 0.5);
          osc = osc * (1 - this.sShape * 0.65) + folded * (this.sShape * 0.85);
        }

        mix += osc * v.env * v.velocity * 0.42;

        v.phase += (v.freq * pitchRatio) / sr;
        if (v.phase >= 1) v.phase -= 1;
      }

      // If no voices active, still compute LFO-modulated visual Timbre cursor
      if (maxVoiceEnv === 0) {
        lastEffectiveTimbre = Math.max(
          0,
          Math.min(1, this.sTimbre + lfoVal * this.params.lfoDepth * 0.5)
        );
      }

      // 2x oversampled Chamberlin SVF (SEM 12dB/oct character)
      const modCut = Math.max(
        0.02,
        Math.min(1, this.sCutoff + lfoVal * this.params.lfoCutoffDepth * 0.35)
      );
      const cutHz = 45 * Math.pow(360, modCut); // 45 Hz .. 16.2 kHz
      const f = Math.min(0.82, 2 * Math.sin((Math.PI * cutHz) / (sr * 2)));
      const q = Math.max(0.08, 1 - this.sRes * 0.92);

      let filtered = 0;
      for (let os = 0; os < 2; os++) {
        const high = mix - this.svfLow - q * this.svfBand;
        this.svfBand += f * high;
        this.svfLow += f * this.svfBand;
        // Soft analog saturation inside filter core
        this.svfBand = Math.tanh(this.svfBand * 1.15) / 1.15;

        if (this.params.filterType === 'bp') {
          filtered = this.svfBand;
        } else if (this.params.filterType === 'hp') {
          filtered = high;
        } else {
          filtered = this.svfLow;
        }
      }

      const outSample = Math.tanh(filtered * this.sGain * 1.35);
      outL[i] = outSample;
      if (outR) outR[i] = outSample;

      const absOut = Math.abs(outSample);
      if (absOut > this.peakMeter) this.peakMeter = absOut;
    }

    this.telemetryCounter += blockSize;
    if (this.telemetryCounter >= 768) {
      this.telemetryCounter = 0;
      this.port.postMessage({
        type: 'telemetry',
        effectiveTimbre: lastEffectiveTimbre,
        peak: this.peakMeter,
      });
      this.peakMeter *= 0.65;
    }

    return true;
  }
}

registerProcessor('microfreak-wavetable-processor', MicroFreakWavetableProcessor);
`;
