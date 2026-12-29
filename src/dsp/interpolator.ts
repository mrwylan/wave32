import {
  CYCLES_PER_TABLE,
  InterpolationMode,
  Keyframe,
  NormalizationMode,
  SAMPLES_PER_CYCLE,
} from '../types/wavetable';
import { processWavetableFrames } from './dspPipeline';
import { extractHarmonics, synthesizeFromHarmonics } from './fft';

const MAX_INTERP_HARMONICS = 128;

function wrapPhaseDiff(from: number, to: number): number {
  let diff = to - from;
  while (diff > Math.PI) diff -= 2 * Math.PI;
  while (diff < -Math.PI) diff += 2 * Math.PI;
  return diff;
}

function easeInOutCurve(t: number): number {
  // Smooth S-curve (quintic/cosine hybrid for musical Timbre feel)
  return 0.5 - 0.5 * Math.cos(Math.PI * t);
}

/**
 * Generates all 32 intermediate cycles between user keyframes using the chosen
 * interpolation mode, then runs the MicroFreak phase-normalized DSP pipeline.
 */
export function buildWavetableFrames(
  keyframes: Keyframe[],
  mode: InterpolationMode,
  normalization: NormalizationMode
): Float32Array[] {
  if (keyframes.length === 0) {
    const empty = new Array<Float32Array>(CYCLES_PER_TABLE);
    for (let f = 0; f < CYCLES_PER_TABLE; f++) {
      empty[f] = new Float32Array(SAMPLES_PER_CYCLE);
    }
    return empty;
  }

  const sorted = [...keyframes].sort((a, b) => a.frameIndex - b.frameIndex);

  // Pre-analyze spectra if spectral or ease-in/out spectral mode is active
  const spectra =
    mode === 'linear'
      ? null
      : sorted.map((kf) => extractHarmonics(kf.samples, MAX_INTERP_HARMONICS));

  const rawFrames = new Array<Float32Array>(CYCLES_PER_TABLE);

  for (let f = 0; f < CYCLES_PER_TABLE; f++) {
    // Before or at first keyframe
    if (f <= sorted[0].frameIndex) {
      rawFrames[f] = new Float32Array(sorted[0].samples);
      continue;
    }
    // At or after last keyframe
    const lastIdx = sorted.length - 1;
    if (f >= sorted[lastIdx].frameIndex) {
      rawFrames[f] = new Float32Array(sorted[lastIdx].samples);
      continue;
    }

    // Find bracketing keyframes [left, right]
    let leftIdx = 0;
    for (let i = 0; i < sorted.length - 1; i++) {
      if (f >= sorted[i].frameIndex && f <= sorted[i + 1].frameIndex) {
        leftIdx = i;
        break;
      }
    }

    const leftKf = sorted[leftIdx];
    const rightKf = sorted[leftIdx + 1];

    if (f === leftKf.frameIndex) {
      rawFrames[f] = new Float32Array(leftKf.samples);
      continue;
    }
    if (f === rightKf.frameIndex) {
      rawFrames[f] = new Float32Array(rightKf.samples);
      continue;
    }

    const span = rightKf.frameIndex - leftKf.frameIndex;
    const linearT = (f - leftKf.frameIndex) / span;
    const t = mode === 'ease' ? easeInOutCurve(linearT) : linearT;

    if (mode === 'linear') {
      const frame = new Float32Array(SAMPLES_PER_CYCLE);
      const a = leftKf.samples;
      const b = rightKf.samples;
      const invT = 1 - t;
      for (let i = 0; i < SAMPLES_PER_CYCLE; i++) {
        frame[i] = a[i] * invT + b[i] * t;
      }
      rawFrames[f] = frame;
    } else if (spectra) {
      const specA = spectra[leftIdx];
      const specB = spectra[leftIdx + 1];
      const mags = new Float32Array(MAX_INTERP_HARMONICS + 1);
      const phases = new Float32Array(MAX_INTERP_HARMONICS + 1);

      for (let k = 1; k <= MAX_INTERP_HARMONICS; k++) {
        const mA = specA.magnitudes[k];
        const mB = specB.magnitudes[k];
        mags[k] = mA * (1 - t) + mB * t;

        // Smart phase continuity: if one endpoint has negligible energy,
        // adopt the active endpoint's phase so harmonics bloom cleanly without phase spin.
        if (mA < 1e-4 && mB >= 1e-4) {
          phases[k] = specB.phases[k];
        } else if (mB < 1e-4 && mA >= 1e-4) {
          phases[k] = specA.phases[k];
        } else {
          phases[k] = specA.phases[k] + wrapPhaseDiff(specA.phases[k], specB.phases[k]) * t;
        }
      }
      rawFrames[f] = synthesizeFromHarmonics(mags, phases);
    }
  }

  return processWavetableFrames(rawFrames, normalization);
}
