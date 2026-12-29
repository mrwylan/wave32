import { SAMPLES_PER_CYCLE, WavePreset } from '../types/wavetable';
import { normalizeCyclePeak } from './dspPipeline';
import { synthesizeFromHarmonics } from './fft';

const N = SAMPLES_PER_CYCLE;

function makeAdditive(
  maxHarmonic: number,
  ampFn: (k: number) => number,
  phaseFn: (k: number) => number = () => -Math.PI / 2
): Float32Array {
  const mags = new Float32Array(maxHarmonic + 1);
  const phases = new Float32Array(maxHarmonic + 1);
  for (let k = 1; k <= maxHarmonic; k++) {
    const a = ampFn(k);
    // Gentle Gibbs smoothing window at the top to prevent harsh ringing
    const gibbs =
      maxHarmonic > 8
        ? Math.cos(((k - 1) / maxHarmonic) * (Math.PI * 0.48)) ** 0.35
        : 1;
    mags[k] = Math.abs(a) * gibbs;
    phases[k] = a < 0 ? phaseFn(k) + Math.PI : phaseFn(k);
  }
  return normalizeCyclePeak(synthesizeFromHarmonics(mags, phases));
}

function makeTimeDomain(fn: (phase01: number) => number): Float32Array {
  const raw = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    raw[i] = fn(i / N);
  }
  return normalizeCyclePeak(raw);
}

function makeFormantVowel(formants: Array<[number, number, number]>): Float32Array {
  // formants: [centerHarmonic, bandwidthHarmonics, gain]
  return makeAdditive(64, (k) => {
    let amp = k === 1 ? 0.65 : 0.08 / Math.pow(k, 0.7);
    for (const [center, bw, gain] of formants) {
      const dist = (k - center) / bw;
      amp += gain * Math.exp(-0.5 * dist * dist);
    }
    return amp / Math.pow(k, 0.25);
  });
}

function makePulse(duty: number): Float32Array {
  // Exact Fourier series of a pulse high on [0, duty) and low on [duty, 1):
  // sum_{k=1}^M (2 / (pi*k)) * sin(pi*k*duty) * cos(2*pi*k*(t - duty/2))
  // In cosine phase form, phase(k) = -pi * k * duty
  return makeAdditive(
    48,
    (k) => (2 / (Math.PI * k)) * Math.sin(Math.PI * k * duty),
    (k) => -Math.PI * k * duty
  );
}

export const WAVE_LIBRARY: WavePreset[] = [
  // === ANALOG BASICS ===
  {
    id: 'sine',
    name: 'Pure Sine',
    category: 'analog',
    description: 'Clean fundamental sine wave with zero overtones.',
    generate: () => makeAdditive(1, () => 1),
  },
  {
    id: 'triangle',
    name: 'Triangle',
    category: 'analog',
    description: 'Soft odd harmonics rolling off at 1/k².',
    generate: () =>
      makeAdditive(45, (k) =>
        k % 2 === 1 ? (k % 4 === 1 ? 1 : -1) / (k * k) : 0
      ),
  },
  {
    id: 'saw',
    name: 'Analog Saw',
    category: 'analog',
    description: 'Full band-limited sawtooth with rich even & odd partials.',
    generate: () =>
      makeAdditive(56, (k) => (k % 2 === 1 ? 1 / k : -1 / k)),
  },
  {
    id: 'square',
    name: 'Square 50%',
    category: 'analog',
    description: 'Hollow classic 50% duty cycle square wave.',
    generate: () => makePulse(0.5),
  },
  {
    id: 'pulse-25',
    name: 'Pulse 25%',
    category: 'analog',
    description: 'Nasal 25% pulse wave with rich mid-harmonic presence.',
    generate: () => makePulse(0.25),
  },
  {
    id: 'pulse-10',
    name: 'Narrow 10%',
    category: 'analog',
    description: 'Reedy narrow pulse ideal for brassy sweeps.',
    generate: () => makePulse(0.1),
  },
  {
    id: 'sub-saw',
    name: 'Sub-Oct Saw',
    category: 'analog',
    description: 'Heavy fundamental paired with an octave-up saw layer.',
    generate: () =>
      makeAdditive(48, (k) => (k === 1 ? 1.1 : k % 2 === 0 ? 0.7 / (k / 2) : 0.15 / k)),
  },
  {
    id: 'super-tri',
    name: 'Saturated Tri',
    category: 'analog',
    description: 'Warmly overdriven triangle with subtle 3rd & 5th harmonics.',
    generate: () =>
      makeTimeDomain((t) => {
        const tri = 1 - 4 * Math.abs(Math.round(t - 0.25) - (t - 0.25));
        return Math.tanh(tri * 2.2);
      }),
  },

  // === DIGITAL / VOCAL ===
  {
    id: 'vowel-a',
    name: 'Vowel A (Ah)',
    category: 'digital',
    description: 'Open vocal "Ah" formant spectrum (F1~5, F2~11).',
    generate: () =>
      makeFormantVowel([
        [5, 1.8, 1.0],
        [11, 2.5, 0.75],
        [24, 3.5, 0.3],
      ]),
  },
  {
    id: 'vowel-e',
    name: 'Vowel E (Eh)',
    category: 'digital',
    description: 'Bright vocal "Eh" formant spectrum (F1~4, F2~18).',
    generate: () =>
      makeFormantVowel([
        [4, 1.5, 0.9],
        [18, 2.8, 0.85],
        [26, 3.2, 0.35],
      ]),
  },
  {
    id: 'vowel-i',
    name: 'Vowel I (Ee)',
    category: 'digital',
    description: 'Crystalline "Ee" vowel with high second formant.',
    generate: () =>
      makeFormantVowel([
        [2.5, 1.2, 0.95],
        [22, 3.0, 0.8],
        [31, 3.5, 0.45],
      ]),
  },
  {
    id: 'vowel-o',
    name: 'Vowel O (Oh)',
    category: 'digital',
    description: 'Warm round "Oh" vocal formant.',
    generate: () =>
      makeFormantVowel([
        [3.8, 1.5, 1.05],
        [8.2, 2.0, 0.65],
        [22, 3.0, 0.2],
      ]),
  },
  {
    id: 'vowel-u',
    name: 'Vowel U (Oo)',
    category: 'digital',
    description: 'Deep dark "Oo" formant focused in low harmonics.',
    generate: () =>
      makeFormantVowel([
        [2.4, 1.2, 1.1],
        [6.5, 1.8, 0.45],
        [19, 3.0, 0.12],
      ]),
  },
  {
    id: 'harmonic-stack',
    name: 'Harmonic Stack',
    category: 'digital',
    description: 'Octave + fifth + major third additive chord cluster.',
    generate: () =>
      makeAdditive(32, (k) => {
        const weights: Record<number, number> = {
          1: 1.0,
          2: 0.7,
          3: 0.65,
          4: 0.55,
          5: 0.5,
          6: 0.42,
          8: 0.35,
          10: 0.25,
          12: 0.22,
          16: 0.15,
        };
        return weights[k] ?? 0;
      }),
  },
  {
    id: 'fm-bell',
    name: 'FM Bell',
    category: 'digital',
    description: '2-operator FM glassy bell spectrum (1:3.5 inspired ratios).',
    generate: () =>
      makeTimeDomain((t) => {
        const p = 2 * Math.PI * t;
        return Math.sin(p + 1.85 * Math.sin(3 * p) + 0.65 * Math.sin(7 * p));
      }),
  },
  {
    id: 'drawbar-organ',
    name: 'Drawbar Organ',
    category: 'digital',
    description: 'Classic tonewheel organ drawbar registration.',
    generate: () =>
      makeAdditive(16, (k) => {
        const map: Record<number, number> = {
          1: 1.0,
          2: 0.85,
          3: 0.7,
          4: 0.6,
          6: 0.45,
          8: 0.5,
          10: 0.25,
          12: 0.2,
          16: 0.18,
        };
        return map[k] ?? 0;
      }),
  },
  {
    id: 'bit-step',
    name: '4-Bit Staircase',
    category: 'digital',
    description: 'Band-limited quantized retro DAC staircase waveform.',
    generate: () =>
      makeTimeDomain((t) => {
        const s = Math.sin(2 * Math.PI * t);
        return Math.round(s * 5) / 5;
      }),
  },
  {
    id: 'hard-sync',
    name: 'Hard Sync',
    category: 'digital',
    description: 'Windowed oscillator sync sweep harmonic bite.',
    generate: () =>
      makeTimeDomain((t) => {
        const window = Math.sin(Math.PI * t);
        return Math.sin(2 * Math.PI * t * 3.5) * window;
      }),
  },

  // === ORGANIC ===
  {
    id: 'asym-fold',
    name: 'Asymmetric Fold',
    category: 'organic',
    description: 'West-coast Buchla-inspired asymmetric wavefolder curve.',
    generate: () =>
      makeTimeDomain((t) => {
        const x = 2.6 * Math.sin(2 * Math.PI * t) + 0.35 * Math.sin(4 * Math.PI * t);
        return Math.sin(x) + 0.3 * Math.sin(2 * x);
      }),
  },
  {
    id: 'tube-sat',
    name: 'Warm Tube Sat',
    category: 'organic',
    description: 'Asymmetric triode-style soft clipping rich in 2nd & 3rd partials.',
    generate: () =>
      makeTimeDomain((t) => {
        const x = Math.sin(2 * Math.PI * t) * 2.4 + 0.25;
        return Math.tanh(x) - Math.tanh(0.25);
      }),
  },
  {
    id: 'cheby-warm',
    name: 'Chebyshev Warm',
    category: 'organic',
    description: 'Weighted Chebyshev polynomial waveshaper with silky sheen.',
    generate: () =>
      makeAdditive(12, (k) => {
        const w = [0, 1.0, 0.45, 0.38, 0.22, 0.18, 0.12, 0.08, 0.05, 0.03, 0.02, 0.015, 0.01];
        return w[k] ?? 0;
      }),
  },
  {
    id: 'bowed-string',
    name: 'Bowed String',
    category: 'organic',
    description: 'Helmholtz-inspired bowed cello/violin overtone decay.',
    generate: () =>
      makeAdditive(40, (k) => {
        const dip = 1 - 0.55 * Math.exp(-Math.pow((k - 7) / 2.2, 2));
        return (dip * (1 / Math.pow(k, 1.15))) * (k % 2 === 1 ? 1 : 0.72);
      }),
  },
  {
    id: 'glass-shimmer',
    name: 'Glassy Shimmer',
    category: 'organic',
    description: 'Silky fundamental anchored beneath airy crystalline upper partials.',
    generate: () =>
      makeAdditive(48, (k) => {
        if (k === 1) return 1.0;
        if (k === 2) return 0.22;
        if (k >= 9 && k <= 24 && (k % 3 === 0 || k % 5 === 0)) {
          return 0.28 * Math.exp(-Math.pow((k - 15) / 6, 2));
        }
        return 0;
      }),
  },
  {
    id: 'liquid-fold',
    name: 'Liquid Fold',
    category: 'organic',
    description: 'Deep harmonic wavefold with smooth spectral roll-off.',
    generate: () =>
      makeTimeDomain((t) => {
        const s = Math.sin(2 * Math.PI * t);
        const fold = Math.sin(s * Math.PI * 1.85);
        return 0.65 * fold + 0.35 * s;
      }),
  },
];

export function getWavePreset(id: string): WavePreset {
  return WAVE_LIBRARY.find((w) => w.id === id) ?? WAVE_LIBRARY[0];
}
