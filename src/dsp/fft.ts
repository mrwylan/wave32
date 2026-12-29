import { SAMPLES_PER_CYCLE } from '../types/wavetable';

// Precomputed Radix-2 FFT tables for N = 2048
const N = SAMPLES_PER_CYCLE;
const BITS = Math.round(Math.log2(N));
const BIT_REV = new Uint32Array(N);
const COS_TABLE = new Float64Array(N / 2);
const SIN_TABLE = new Float64Array(N / 2);

for (let i = 0; i < N; i++) {
  let x = i;
  let r = 0;
  for (let b = 0; b < BITS; b++) {
    r = (r << 1) | (x & 1);
    x >>= 1;
  }
  BIT_REV[i] = r;
}

for (let i = 0; i < N / 2; i++) {
  const angle = (-2 * Math.PI * i) / N;
  COS_TABLE[i] = Math.cos(angle);
  SIN_TABLE[i] = Math.sin(angle);
}

/**
 * In-place Radix-2 Cooley-Tukey FFT for length 2048.
 */
export function fft2048(real: Float64Array, imag: Float64Array): void {
  for (let i = 0; i < N; i++) {
    const j = BIT_REV[i];
    if (j > i) {
      const tr = real[i];
      real[i] = real[j];
      real[j] = tr;
      const ti = imag[i];
      imag[i] = imag[j];
      imag[j] = ti;
    }
  }

  for (let size = 2; size <= N; size <<= 1) {
    const half = size >> 1;
    const step = N / size;
    for (let i = 0; i < N; i += size) {
      for (let j = 0; j < half; j++) {
        const twiddleIdx = j * step;
        const wr = COS_TABLE[twiddleIdx];
        const wi = SIN_TABLE[twiddleIdx];
        const k = i + j + half;
        const tReal = wr * real[k] - wi * imag[k];
        const tImag = wr * imag[k] + wi * real[k];
        real[k] = real[i + j] - tReal;
        imag[k] = imag[i + j] - tImag;
        real[i + j] += tReal;
        imag[i + j] += tImag;
      }
    }
  }
}

/**
 * In-place Radix-2 Inverse FFT for length 2048.
 */
export function ifft2048(real: Float64Array, imag: Float64Array): void {
  for (let i = 0; i < N; i++) {
    imag[i] = -imag[i];
  }
  fft2048(real, imag);
  const invN = 1 / N;
  for (let i = 0; i < N; i++) {
    real[i] *= invN;
    imag[i] = -imag[i] * invN;
  }
}

export interface HarmonicSpectrum {
  magnitudes: Float32Array; // index k = harmonic k (1..count)
  phases: Float32Array; // radians
}

/**
 * Extracts harmonic magnitudes and phases (bins 1..maxHarmonic) from a 2048-sample cycle.
 */
export function extractHarmonics(
  cycle: Float32Array,
  maxHarmonic = 128
): HarmonicSpectrum {
  const real = new Float64Array(N);
  const imag = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    real[i] = cycle[i] ?? 0;
  }
  fft2048(real, imag);

  const count = Math.min(maxHarmonic, N / 2 - 1);
  const magnitudes = new Float32Array(count + 1);
  const phases = new Float32Array(count + 1);
  const scale = 2 / N;

  for (let k = 1; k <= count; k++) {
    const r = real[k];
    const im = imag[k];
    magnitudes[k] = Math.hypot(r, im) * scale;
    phases[k] = Math.atan2(im, r);
  }
  return { magnitudes, phases };
}

/**
 * Synthesizes a 2048-sample single cycle from harmonic magnitudes & phases via IFFT.
 */
export function synthesizeFromHarmonics(
  magnitudes: Float32Array,
  phases: Float32Array
): Float32Array {
  const real = new Float64Array(N);
  const imag = new Float64Array(N);
  const maxK = Math.min(magnitudes.length - 1, N / 2 - 1);
  const scale = N / 2;

  for (let k = 1; k <= maxK; k++) {
    const mag = magnitudes[k];
    if (mag <= 1e-8) continue;
    const ph = phases[k];
    const r = mag * Math.cos(ph) * scale;
    const im = mag * Math.sin(ph) * scale;
    real[k] = r;
    imag[k] = im;
    real[N - k] = r;
    imag[N - k] = -im;
  }

  ifft2048(real, imag);
  const out = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    out[i] = real[i];
  }
  return out;
}
