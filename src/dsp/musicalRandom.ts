import {
  EvolutionStyle,
  InterpolationMode,
  Keyframe,
  NormalizationMode,
  SAMPLES_PER_CYCLE,
  SLOTS_PER_BANK,
  WavetableBank,
  WavetableSlot,
} from '../types/wavetable';
import { normalizeCyclePeak, sanitizeName } from './dspPipeline';
import { synthesizeFromHarmonics } from './fft';
import { buildWavetableFrames } from './interpolator';
import { getWavePreset } from './waveLibrary';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const STYLE_ADJECTIVES: Record<EvolutionStyle, string[]> = {
  'subtle-warmth': ['Velvet', 'Amber', 'Tape', 'Honey', 'Silk', 'Warm', 'Dusk', 'Satin'],
  'harmonic-bloom': ['Solar', 'Bloom', 'Prism', 'Lotus', 'Chroma', 'Radiant', 'Nova', 'Apex'],
  'vocal-morph': ['Choir', 'Formant', 'Vox', 'Siren', 'Aether', 'Throat', 'Chant', 'Vocal'],
  'metallic-shimmer': ['Cobalt', 'Chrome', 'Alloy', 'Crystal', 'Bell', 'Shard', 'Titanium', 'Frost'],
};

const STYLE_NOUNS: Record<EvolutionStyle, string[]> = {
  'subtle-warmth': ['Drift', 'Pad', 'Tube', 'Glow', 'Pulse', 'Sine', 'Swell'],
  'harmonic-bloom': ['Morph', 'Sweep', 'Tide', 'Flare', 'Rise', 'Arc', 'Wave'],
  'vocal-morph': ['Shift', 'Glide', 'Echo', 'Hymn', 'Breath', 'Talk', 'Sing'],
  'metallic-shimmer': ['Spark', 'Ring', 'Clang', 'Glass', 'Mist', 'Edge', 'Chime'],
};

export function generateMusicalName(style: EvolutionStyle, rng: () => number): string {
  const adj = STYLE_ADJECTIVES[style][Math.floor(rng() * STYLE_ADJECTIVES[style].length)];
  const noun = STYLE_NOUNS[style][Math.floor(rng() * STYLE_NOUNS[style].length)];
  const num = Math.floor(rng() * 89) + 10;
  return sanitizeName(`${adj} ${noun} ${num}`);
}

/**
 * Generates a musical, phase-locked, anti-disruption wavetable according to an Evolution Style.
 * - Fundamental is always strong and phase-locked (-pi/2)
 * - Harmonics are band-limited with smooth spectral rolloff (zero aliasing spikes)
 * - Uses 4-5 organically spaced keyframes morphed with ease-in/out spectral interpolation
 */
export function generateMusicalRandomTable(
  style: EvolutionStyle,
  seed = Date.now() ^ Math.floor(Math.random() * 0x7fffffff),
  normalization: NormalizationMode = 'rms'
): {
  name: string;
  keyframes: Keyframe[];
  interpolation: InterpolationMode;
  frames: Float32Array[];
} {
  const rng = mulberry32(seed);
  const framePositions = [0, 8, 16, 24, 31];
  const keyframes: Keyframe[] = [];

  if (style === 'subtle-warmth') {
    const baseTilt = 1.6 + rng() * 0.9;
    const oddBias = 0.55 + rng() * 0.4;
    const foldPeak = 1.1 + rng() * 1.4;

    for (let idx = 0; idx < framePositions.length; idx++) {
      const progress = idx / (framePositions.length - 1);
      const mags = new Float32Array(40);
      const phases = new Float32Array(40);
      const tilt = baseTilt - progress * (0.45 + rng() * 0.25);
      const maxH = Math.round(6 + progress * 16);

      mags[1] = 1.0; // strong fundamental anchor
      phases[1] = -Math.PI / 2;

      for (let k = 2; k <= maxH; k++) {
        const parity = k % 2 === 1 ? oddBias : 1.0 - oddBias * 0.35;
        const jitter = 0.78 + rng() * 0.42;
        mags[k] = (parity * jitter) / Math.pow(k, tilt);
        phases[k] = -Math.PI / 2 + (rng() - 0.5) * 0.18;
      }

      const harmonicWave = synthesizeFromHarmonics(mags, phases);
      // Apply gentle warm saturation / micro-fold evolution
      const drive = 1.0 + progress * foldPeak;
      const warm = new Float32Array(SAMPLES_PER_CYCLE);
      for (let i = 0; i < SAMPLES_PER_CYCLE; i++) {
        const x = harmonicWave[i] * drive;
        warm[i] = Math.tanh(x) + 0.08 * progress * Math.sin(x * 1.6);
      }

      keyframes.push({
        frameIndex: framePositions[idx],
        samples: normalizeCyclePeak(warm),
        label: idx === 0 ? 'Warm Root' : `Warmth ${idx + 1}`,
      });
    }
  } else if (style === 'harmonic-bloom') {
    const peakCenterStart = 2 + rng() * 2;
    const peakCenterEnd = 10 + rng() * 14;
    const parityMode = rng(); // favors odd, even, or full

    for (let idx = 0; idx < framePositions.length; idx++) {
      const progress = idx / (framePositions.length - 1);
      const mags = new Float32Array(56);
      const phases = new Float32Array(56);
      const center = peakCenterStart + (peakCenterEnd - peakCenterStart) * Math.pow(progress, 1.15);
      const bw = 1.8 + progress * 4.5;

      mags[1] = 1.0;
      phases[1] = -Math.PI / 2;

      for (let k = 2; k <= 52; k++) {
        const baseDecay = (0.25 + 0.65 * progress) / Math.pow(k, 1.35 - 0.35 * progress);
        const resonantBump =
          progress * 0.55 * Math.exp(-0.5 * Math.pow((k - center) / bw, 2));
        const parityWeight =
          parityMode < 0.33
            ? k % 2 === 1
              ? 1.0
              : 0.35
            : parityMode < 0.66
            ? k % 2 === 0
              ? 1.0
              : 0.55
            : 0.85;
        const rolloff = k > 36 ? Math.max(0, 1 - (k - 36) / 18) : 1;
        mags[k] = (baseDecay + resonantBump) * parityWeight * rolloff * (0.85 + rng() * 0.3);
        phases[k] = -Math.PI / 2;
      }

      keyframes.push({
        frameIndex: framePositions[idx],
        samples: normalizeCyclePeak(synthesizeFromHarmonics(mags, phases)),
        label: idx === 0 ? 'Seed' : idx === framePositions.length - 1 ? 'Full Bloom' : `Bloom ${idx}`,
      });
    }
  } else if (style === 'vocal-morph') {
    // Pick a smooth trajectory of 5 vocal formant constellations
    const vowelBank: Array<{ name: string; f1: number; f2: number; f3: number }> = [
      { name: 'Oo', f1: 2.5, f2: 6.5, f3: 18 },
      { name: 'Oh', f1: 3.8, f2: 8.5, f3: 21 },
      { name: 'Ah', f1: 5.2, f2: 11.5, f3: 24 },
      { name: 'Eh', f1: 4.2, f2: 17.5, f3: 26 },
      { name: 'Ee', f1: 2.6, f2: 22.0, f3: 30 },
    ];
    // Shuffle-select starting order smoothly
    const startIdx = Math.floor(rng() * vowelBank.length);
    const dir = rng() > 0.5 ? 1 : -1;

    for (let idx = 0; idx < framePositions.length; idx++) {
      const v = vowelBank[(startIdx + idx * dir + vowelBank.length * 4) % vowelBank.length];
      const f1 = v.f1 * (0.9 + rng() * 0.2);
      const f2 = v.f2 * (0.9 + rng() * 0.2);
      const f3 = v.f3 * (0.92 + rng() * 0.16);

      const mags = new Float32Array(56);
      const phases = new Float32Array(56);
      mags[1] = 0.85; // strong glottal fundamental
      phases[1] = -Math.PI / 2;

      for (let k = 2; k <= 52; k++) {
        const g1 = 0.95 * Math.exp(-0.5 * Math.pow((k - f1) / 1.6, 2));
        const g2 = 0.72 * Math.exp(-0.5 * Math.pow((k - f2) / 2.6, 2));
        const g3 = 0.32 * Math.exp(-0.5 * Math.pow((k - f3) / 3.4, 2));
        const rolloff = k > 38 ? Math.max(0, 1 - (k - 38) / 16) : 1;
        mags[k] = (0.06 / Math.pow(k, 0.8) + (g1 + g2 + g3) / Math.pow(k, 0.25)) * rolloff;
        phases[k] = -Math.PI / 2;
      }

      keyframes.push({
        frameIndex: framePositions[idx],
        samples: normalizeCyclePeak(synthesizeFromHarmonics(mags, phases)),
        label: `Vox ${v.name}`,
      });
    }
  } else {
    // metallic-shimmer: phase-locked fundamental + evolving bell/FM partial clusters
    const ratioA = [3, 4, 5, 7][Math.floor(rng() * 4)];
    const ratioB = [7, 9, 11, 13][Math.floor(rng() * 4)];

    for (let idx = 0; idx < framePositions.length; idx++) {
      const progress = idx / (framePositions.length - 1);
      const mags = new Float32Array(60);
      const phases = new Float32Array(60);
      mags[1] = 1.0; // anchor fundamental so it stays playable across keyboard!
      phases[1] = -Math.PI / 2;

      const clusterShift = Math.round(progress * 8);
      for (let k = 2; k <= 54; k++) {
        let amp = 0;
        if (k % ratioA === 0) amp += (0.48 * (1 - 0.3 * progress)) / Math.pow(k / ratioA, 0.65);
        if (k % ratioB === 0 || Math.abs(k - (ratioB + clusterShift)) <= 1) {
          amp += 0.34 * (0.3 + 0.7 * progress);
        }
        // High crystalline shimmer partials
        if (k >= 12 + clusterShift && k <= 26 + clusterShift && k % 3 === 1) {
          amp += 0.22 * progress * (0.7 + rng() * 0.5);
        }
        const rolloff = k > 40 ? Math.max(0, 1 - (k - 40) / 16) : 1;
        mags[k] = amp * rolloff;
        phases[k] = -Math.PI / 2 + ((k % 2 === 0 ? 1 : -1) * 0.25 * progress);
      }

      keyframes.push({
        frameIndex: framePositions[idx],
        samples: normalizeCyclePeak(synthesizeFromHarmonics(mags, phases)),
        label: idx === 0 ? 'Bell Core' : `Shimmer ${idx + 1}`,
      });
    }
  }

  const interpolation: InterpolationMode = 'ease';
  const frames = buildWavetableFrames(keyframes, interpolation, normalization);
  return {
    name: generateMusicalName(style, rng),
    keyframes,
    interpolation,
    frames,
  };
}

function makePresetSlot(
  slotIdx: number,
  name: string,
  specs: Array<[number, string]>,
  interpolation: InterpolationMode = 'spectral',
  normalization: NormalizationMode = 'rms',
  evolutionStyle?: EvolutionStyle
): WavetableSlot {
  const keyframes: Keyframe[] = specs.map(([frameIndex, waveId]) => {
    const preset = getWavePreset(waveId);
    return {
      frameIndex,
      samples: preset.generate(),
      label: preset.name,
      waveId: preset.id,
    };
  });
  return {
    id: `slot-${slotIdx + 1}-${Math.random().toString(36).slice(2, 7)}`,
    name: sanitizeName(name),
    keyframes,
    interpolation,
    normalization,
    frames: buildWavetableFrames(keyframes, interpolation, normalization),
    evolutionStyle,
  };
}

/**
 * Builds an immediately inspiring 16-slot starter MicroFreak factory bank.
 */
export function createFactoryBank(): WavetableBank {
  const curated: WavetableSlot[] = [
    makePresetSlot(0, 'Classic Analog Morph', [[0, 'sine'], [10, 'triangle'], [21, 'saw'], [31, 'pulse-25']], 'spectral'),
    makePresetSlot(1, 'Choir Vowel Sweep', [[0, 'vowel-u'], [8, 'vowel-o'], [16, 'vowel-a'], [24, 'vowel-e'], [31, 'vowel-i']], 'ease', 'rms', 'vocal-morph'),
    makePresetSlot(2, 'West Coast Fold', [[0, 'sine'], [11, 'tube-sat'], [22, 'asym-fold'], [31, 'liquid-fold']], 'spectral', 'rms', 'subtle-warmth'),
    makePresetSlot(3, 'FM Crystal Bell', [[0, 'sine'], [10, 'glass-shimmer'], [21, 'fm-bell'], [31, 'harmonic-stack']], 'ease', 'rms', 'metallic-shimmer'),
    makePresetSlot(4, 'PWM Reedy Bass', [[0, 'square'], [15, 'pulse-25'], [31, 'pulse-10']], 'spectral'),
    makePresetSlot(5, 'Tonewheel Swell', [[0, 'sine'], [14, 'drawbar-organ'], [31, 'harmonic-stack']], 'ease', 'rms', 'harmonic-bloom'),
    makePresetSlot(6, 'Retro 4-Bit Crunch', [[0, 'triangle'], [15, 'bit-step'], [31, 'hard-sync']], 'linear'),
    makePresetSlot(7, 'Bowed Cello Morph', [[0, 'cheby-warm'], [15, 'bowed-string'], [31, 'saw']], 'spectral', 'rms', 'subtle-warmth'),
  ];

  const styles: EvolutionStyle[] = [
    'subtle-warmth',
    'harmonic-bloom',
    'vocal-morph',
    'metallic-shimmer',
  ];

  for (let i = curated.length; i < SLOTS_PER_BANK; i++) {
    const style = styles[i % styles.length];
    const generated = generateMusicalRandomTable(style, 10042 + i * 7919);
    curated.push({
      id: `slot-${i + 1}-${Math.random().toString(36).slice(2, 7)}`,
      name: generated.name,
      keyframes: generated.keyframes,
      interpolation: generated.interpolation,
      normalization: 'rms',
      frames: generated.frames,
      evolutionStyle: style,
    });
  }

  const now = Date.now();
  return {
    id: `bank-factory-${now}`,
    name: sanitizeName('Wave32 Lab Bank 01'),
    createdAt: now,
    updatedAt: now,
    slots: curated,
  };
}

/**
 * Generates an entire cohesive 16-slot bank in a single click (under 1 second!).
 */
export function generateCohesiveBank(
  bankName: string,
  primaryStyle?: EvolutionStyle
): WavetableBank {
  const styles: EvolutionStyle[] = primaryStyle
    ? [primaryStyle]
    : ['subtle-warmth', 'harmonic-bloom', 'vocal-morph', 'metallic-shimmer'];
  const baseSeed = Date.now();
  const slots: WavetableSlot[] = [];

  for (let i = 0; i < SLOTS_PER_BANK; i++) {
    const style = styles[i % styles.length];
    const gen = generateMusicalRandomTable(style, baseSeed + i * 1337);
    slots.push({
      id: `slot-${i + 1}-${Math.random().toString(36).slice(2, 7)}`,
      name: gen.name,
      keyframes: gen.keyframes,
      interpolation: gen.interpolation,
      normalization: 'rms',
      frames: gen.frames,
      evolutionStyle: style,
    });
  }

  const now = Date.now();
  return {
    id: `bank-${now}-${Math.random().toString(36).slice(2, 6)}`,
    name: sanitizeName(bankName),
    createdAt: now,
    updatedAt: now,
    slots,
  };
}
