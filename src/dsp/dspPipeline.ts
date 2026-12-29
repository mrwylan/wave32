import {
  CYCLES_PER_TABLE,
  MAX_NAME_LENGTH,
  NormalizationMode,
  SAMPLES_PER_CYCLE,
  TOTAL_SAMPLES,
  TableMetrics,
} from '../types/wavetable';
import { fft2048, ifft2048 } from './fft';

/**
 * Strictly enforces MicroFreak 21-character hardware display naming limit.
 */
export function sanitizeName(raw: string, fallback = 'Untitled'): string {
  const cleaned = raw
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/[<>:"/\\|?*]/g, '')
    .slice(0, MAX_NAME_LENGTH);
  return cleaned.length > 0 ? cleaned : fallback.slice(0, MAX_NAME_LENGTH);
}

/**
 * Removes DC offset so the cycle average is strictly 0.
 */
export function removeDcOffset(samples: Float32Array): Float32Array {
  const out = new Float32Array(SAMPLES_PER_CYCLE);
  let sum = 0;
  for (let i = 0; i < SAMPLES_PER_CYCLE; i++) {
    sum += samples[i] ?? 0;
  }
  const mean = sum / SAMPLES_PER_CYCLE;
  for (let i = 0; i < SAMPLES_PER_CYCLE; i++) {
    out[i] = (samples[i] ?? 0) - mean;
  }
  return out;
}

/**
 * Phase-locks a single cycle to its fundamental harmonic's positive-going zero crossing
 * (sin(0) = 0, i.e., cosine phase = -pi/2) via sub-sample circular phase shift in frequency domain.
 * Falls back to the strongest harmonic or cleanest upward zero-crossing if fundamental is silent.
 * Guarantees seamless loop continuity and prevents phase cancellation during Timbre morphs.
 */
export function alignZeroCrossingPhase(samples: Float32Array): Float32Array {
  const dcFree = removeDcOffset(samples);
  const real = new Float64Array(SAMPLES_PER_CYCLE);
  const imag = new Float64Array(SAMPLES_PER_CYCLE);
  for (let i = 0; i < SAMPLES_PER_CYCLE; i++) {
    real[i] = dcFree[i];
  }
  fft2048(real, imag);

  // Zero out DC bin strictly
  real[0] = 0;
  imag[0] = 0;

  // Determine fundamental magnitude & phase
  const fundMag = Math.hypot(real[1], imag[1]);
  let maxMag = fundMag;
  let refBin = 1;
  for (let k = 2; k <= 32; k++) {
    const m = Math.hypot(real[k], imag[k]);
    if (m > maxMag) {
      maxMag = m;
      refBin = k;
    }
  }

  if (maxMag < 1e-7) {
    return dcFree;
  }

  // Prefer fundamental if it has meaningful energy (> 12% of peak harmonic)
  const useFundamental = fundMag >= maxMag * 0.12;
  const bin = useFundamental ? 1 : refBin;
  const refPhase = Math.atan2(imag[bin], real[bin]);
  // Target phase for +sin(2*pi*n/N) is -PI/2
  const targetPhase = -Math.PI / 2;
  const deltaPerHarmonic = (targetPhase - refPhase) / bin;

  // Apply linear phase rotation across all bins (exact fractional circular shift)
  for (let k = 1; k < SAMPLES_PER_CYCLE / 2; k++) {
    const shift = k * deltaPerHarmonic;
    const cosS = Math.cos(shift);
    const sinS = Math.sin(shift);
    const r = real[k];
    const im = imag[k];
    const nr = r * cosS - im * sinS;
    const ni = r * sinS + im * cosS;
    real[k] = nr;
    imag[k] = ni;
    real[SAMPLES_PER_CYCLE - k] = nr;
    imag[SAMPLES_PER_CYCLE - k] = -ni;
  }
  real[SAMPLES_PER_CYCLE / 2] = 0;
  imag[SAMPLES_PER_CYCLE / 2] = 0;

  ifft2048(real, imag);

  const out = new Float32Array(SAMPLES_PER_CYCLE);
  for (let i = 0; i < SAMPLES_PER_CYCLE; i++) {
    out[i] = real[i];
  }
  return out;
}

export function computePeak(samples: Float32Array): number {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    if (a > peak) peak = a;
  }
  return peak;
}

export function computeRms(samples: Float32Array): number {
  let sq = 0;
  for (let i = 0; i < samples.length; i++) {
    sq += samples[i] * samples[i];
  }
  return Math.sqrt(sq / samples.length);
}

/**
 * Normalizes a single cycle to a target peak (default 0.94 for headroom).
 */
export function normalizeCyclePeak(
  samples: Float32Array,
  targetPeak = 0.94
): Float32Array {
  const clean = alignZeroCrossingPhase(samples);
  const peak = computePeak(clean);
  if (peak < 1e-6) return clean;
  const gain = targetPeak / peak;
  const out = new Float32Array(SAMPLES_PER_CYCLE);
  for (let i = 0; i < SAMPLES_PER_CYCLE; i++) {
    out[i] = clean[i] * gain;
  }
  return out;
}

/**
 * Runs the full MicroFreak phase-normalized DSP pipeline on all 32 cycles:
 * 1. DC-offset removal + fundamental phase-locked zero-crossing alignment
 * 2. Either RMS-balanced loudness across the full table (preventing Timbre volume drops)
 *    or per-frame Peak normalization, while guaranteeing zero clipping (< 0.98 peak).
 */
export function processWavetableFrames(
  rawFrames: Float32Array[],
  mode: NormalizationMode
): Float32Array[] {
  const aligned = new Array<Float32Array>(CYCLES_PER_TABLE);
  for (let f = 0; f < CYCLES_PER_TABLE; f++) {
    const src = rawFrames[f] ?? new Float32Array(SAMPLES_PER_CYCLE);
    aligned[f] = alignZeroCrossingPhase(src);
  }

  if (mode === 'peak') {
    return aligned.map((frame) => {
      const peak = computePeak(frame);
      if (peak < 1e-6) return frame;
      const gain = 0.94 / peak;
      const out = new Float32Array(SAMPLES_PER_CYCLE);
      for (let i = 0; i < SAMPLES_PER_CYCLE; i++) {
        out[i] = frame[i] * gain;
      }
      return out;
    });
  }

  // RMS-balanced mode: equal perceived loudness across all 32 cycles without clipping
  // First normalize each frame to unit RMS, then find maximum crest factor across the table
  // so every frame shares the exact same RMS while the spikiest frame stays safely at 0.95 peak.
  const unitRmsFrames = new Array<Float32Array>(CYCLES_PER_TABLE);
  let maxCrestFactor = 1.0;

  for (let f = 0; f < CYCLES_PER_TABLE; f++) {
    const frame = aligned[f];
    const rms = computeRms(frame);
    if (rms < 1e-6) {
      unitRmsFrames[f] = new Float32Array(SAMPLES_PER_CYCLE);
      continue;
    }
    const peak = computePeak(frame);
    const crest = peak / rms;
    if (crest > maxCrestFactor) maxCrestFactor = crest;

    const invRms = 1 / rms;
    const scaled = new Float32Array(SAMPLES_PER_CYCLE);
    for (let i = 0; i < SAMPLES_PER_CYCLE; i++) {
      scaled[i] = frame[i] * invRms;
    }
    unitRmsFrames[f] = scaled;
  }

  // Target RMS capped by headroom (0.95 / maxCrestFactor), aiming around 0.45 RMS
  const safeRms = Math.min(0.48, 0.95 / maxCrestFactor);

  return unitRmsFrames.map((frame) => {
    const out = new Float32Array(SAMPLES_PER_CYCLE);
    for (let i = 0; i < SAMPLES_PER_CYCLE; i++) {
      out[i] = Math.max(-0.98, Math.min(0.98, frame[i] * safeRms));
    }
    return out;
  });
}

/**
 * Flattens 32 x 2048 frames into a contiguous 65,536-sample MicroFreak buffer.
 */
export function flattenWavetable(frames: Float32Array[]): Float32Array {
  const buffer = new Float32Array(TOTAL_SAMPLES);
  for (let f = 0; f < CYCLES_PER_TABLE; f++) {
    const frame = frames[f];
    if (frame) {
      buffer.set(frame.subarray(0, SAMPLES_PER_CYCLE), f * SAMPLES_PER_CYCLE);
    }
  }
  return buffer;
}

/**
 * Computes hardware compliance & DSP quality telemetry for the active wavetable.
 */
export function analyzeTableMetrics(frames: Float32Array[]): TableMetrics {
  let maxDcOffset = 0;
  let minRms = Infinity;
  let maxRms = 0;
  let peakAmplitude = 0;
  let maxAdjacentDelta = 0;

  for (let f = 0; f < frames.length; f++) {
    const frame = frames[f];
    let sum = 0;
    let sq = 0;
    for (let i = 0; i < frame.length; i++) {
      const v = frame[i];
      sum += v;
      sq += v * v;
      const a = Math.abs(v);
      if (a > peakAmplitude) peakAmplitude = a;
    }
    const dc = Math.abs(sum / frame.length);
    if (dc > maxDcOffset) maxDcOffset = dc;
    const rms = Math.sqrt(sq / frame.length);
    if (rms < minRms) minRms = rms;
    if (rms > maxRms) maxRms = rms;

    if (f > 0) {
      const prev = frames[f - 1];
      let diffSq = 0;
      for (let i = 0; i < frame.length; i++) {
        const d = frame[i] - prev[i];
        diffSq += d * d;
      }
      const delta = Math.sqrt(diffSq / frame.length);
      if (delta > maxAdjacentDelta) maxAdjacentDelta = delta;
    }
  }

  const totalSamples = frames.reduce((acc, fr) => acc + fr.length, 0);
  const rmsVarianceDb =
    minRms > 1e-6 && maxRms > 1e-6 ? 20 * Math.log10(maxRms / minRms) : 0;

  const mccCompliant =
    frames.length === CYCLES_PER_TABLE &&
    totalSamples === TOTAL_SAMPLES &&
    maxDcOffset < 0.005 &&
    peakAmplitude <= 1.0;

  return {
    totalSamples,
    maxDcOffset,
    minRms: Number.isFinite(minRms) ? minRms : 0,
    maxRms,
    rmsVarianceDb,
    peakAmplitude,
    maxAdjacentDelta,
    mccCompliant,
  };
}

/**
 * Resamples an arbitrary Float32Array (e.g., from an imported WAV) into 32 x 2048 frames.
 */
export function resampleAudioToMicroFreak(audio: Float32Array): Float32Array[] {
  const frames: Float32Array[] = [];
  if (audio.length === TOTAL_SAMPLES) {
    for (let f = 0; f < CYCLES_PER_TABLE; f++) {
      frames.push(audio.slice(f * SAMPLES_PER_CYCLE, (f + 1) * SAMPLES_PER_CYCLE));
    }
    return frames;
  }

  // Linearly resample entire clip to 65,536 samples and slice into 32 cycles
  const resampled = new Float32Array(TOTAL_SAMPLES);
  const ratio = (audio.length - 1) / (TOTAL_SAMPLES - 1);
  for (let i = 0; i < TOTAL_SAMPLES; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const a = audio[idx] ?? 0;
    const b = audio[Math.min(audio.length - 1, idx + 1)] ?? a;
    resampled[i] = a + (b - a) * frac;
  }

  for (let f = 0; f < CYCLES_PER_TABLE; f++) {
    frames.push(
      resampled.slice(f * SAMPLES_PER_CYCLE, (f + 1) * SAMPLES_PER_CYCLE)
    );
  }
  return frames;
}
