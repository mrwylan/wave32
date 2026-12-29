import { describe, expect, it } from 'vitest';
import {
  analyzeTableMetrics,
  sanitizeName,
} from './dspPipeline';
import { buildWavetableFrames } from './interpolator';
import {
  createFactoryBank,
  generateCohesiveBank,
  generateMusicalRandomTable,
} from './musicalRandom';
import { getWavePreset, WAVE_LIBRARY } from './waveLibrary';
import { decodeWavBuffer, encodeMicroFreakWav } from '../io/wavCodec';
import {
  CYCLES_PER_TABLE,
  EvolutionStyle,
  MAX_NAME_LENGTH,
  SAMPLES_PER_CYCLE,
  SLOTS_PER_BANK,
  TOTAL_SAMPLES,
} from '../types/wavetable';

describe('MicroFreak Hardware Guardrails & DSP Pipeline', () => {
  it('enforces exact 21-character hardware display limit', () => {
    const longName = 'Super Long Synth Wavetable Name 12345';
    const clean = sanitizeName(longName);
    expect(clean.length).toBeLessThanOrEqual(MAX_NAME_LENGTH);
    expect(clean).toBe('Super Long Synth Wave');
    expect(sanitizeName('   <>?*', 'Fallback')).toBe('   ');
    expect(sanitizeName('', 'Fallback')).toBe('Fallback');
  });

  it('generates every curated wave preset at exact 2048 samples with zero DC', () => {
    for (const preset of WAVE_LIBRARY) {
      const wave = preset.generate();
      expect(wave.length).toBe(SAMPLES_PER_CYCLE);
      let sum = 0;
      let peak = 0;
      for (let i = 0; i < wave.length; i++) {
        expect(Number.isFinite(wave[i])).toBe(true);
        sum += wave[i];
        peak = Math.max(peak, Math.abs(wave[i]));
      }
      expect(Math.abs(sum / wave.length)).toBeLessThan(1e-4);
      expect(peak).toBeGreaterThan(0.5);
      expect(peak).toBeLessThanOrEqual(1.0);
    }
  });

  it('builds 32x2048 MCC-compliant tables with consistent RMS across Spectral, Ease, and Linear modes', () => {
    const kfs = [
      { frameIndex: 0, samples: getWavePreset('sine').generate(), label: 'Sine' },
      { frameIndex: 15, samples: getWavePreset('vowel-a').generate(), label: 'Vowel A' },
      { frameIndex: 31, samples: getWavePreset('saw').generate(), label: 'Saw' },
    ];

    for (const mode of ['spectral', 'ease', 'linear'] as const) {
      const frames = buildWavetableFrames(kfs, mode, 'rms');
      expect(frames.length).toBe(CYCLES_PER_TABLE);
      const metrics = analyzeTableMetrics(frames);
      expect(metrics.totalSamples).toBe(TOTAL_SAMPLES);
      expect(metrics.mccCompliant).toBe(true);
      expect(metrics.maxDcOffset).toBeLessThan(1e-4);
      expect(metrics.rmsVarianceDb).toBeLessThan(0.25);
      expect(metrics.peakAmplitude).toBeLessThanOrEqual(0.985);
    }
  });

  it('generates anti-disruption Musical Random tables for all 4 evolution styles', () => {
    const styles: EvolutionStyle[] = [
      'subtle-warmth',
      'harmonic-bloom',
      'vocal-morph',
      'metallic-shimmer',
    ];
    for (const style of styles) {
      const res = generateMusicalRandomTable(style, 424242, 'rms');
      expect(res.name.length).toBeLessThanOrEqual(MAX_NAME_LENGTH);
      expect(res.frames.length).toBe(CYCLES_PER_TABLE);
      const metrics = analyzeTableMetrics(res.frames);
      expect(metrics.mccCompliant).toBe(true);
      expect(metrics.maxDcOffset).toBeLessThan(1e-4);
      expect(metrics.rmsVarianceDb).toBeLessThan(0.3);
      // Smooth adjacent frame transitions (anti-disruption rule)
      expect(metrics.maxAdjacentDelta).toBeLessThan(0.45);
    }
  });

  it('creates 16-slot factory and cohesive banks with all slots MCC compliant', () => {
    const factory = createFactoryBank();
    expect(factory.slots.length).toBe(SLOTS_PER_BANK);
    expect(factory.name.length).toBeLessThanOrEqual(MAX_NAME_LENGTH);
    for (const slot of factory.slots) {
      expect(slot.name.length).toBeLessThanOrEqual(MAX_NAME_LENGTH);
      expect(analyzeTableMetrics(slot.frames).mccCompliant).toBe(true);
    }

    const generated = generateCohesiveBank('Generated Cohesive Bank Extra Long');
    expect(generated.slots.length).toBe(SLOTS_PER_BANK);
    expect(generated.name.length).toBeLessThanOrEqual(MAX_NAME_LENGTH);
  });

  it('encodes exact 65,536-sample mono PCM WAVs in 16-bit and 24-bit at 44.1kHz and 48kHz', () => {
    const table = generateMusicalRandomTable('harmonic-bloom', 12345).frames;

    // 16-bit / 44.1 kHz
    const wav16 = encodeMicroFreakWav(table, { bitDepth: 16, sampleRate: 44100 });
    expect(wav16.byteLength).toBe(44 + TOTAL_SAMPLES * 2);
    const decoded16 = decodeWavBuffer(wav16);
    expect(decoded16.length).toBe(TOTAL_SAMPLES);
    expect(Math.abs(decoded16[512] - table[0][512])).toBeLessThan(0.001);

    // 24-bit / 48 kHz
    const wav24 = encodeMicroFreakWav(table, { bitDepth: 24, sampleRate: 48000 });
    expect(wav24.byteLength).toBe(44 + TOTAL_SAMPLES * 3);
    const view24 = new DataView(wav24);
    expect(view24.getUint16(20, true)).toBe(1); // PCM
    expect(view24.getUint16(22, true)).toBe(1); // Mono
    expect(view24.getUint32(24, true)).toBe(48000);
    expect(view24.getUint16(34, true)).toBe(24);
    const decoded24 = decodeWavBuffer(wav24);
    expect(decoded24.length).toBe(TOTAL_SAMPLES);
    expect(Math.abs(decoded24[512] - table[0][512])).toBeLessThan(0.0001);
  });
});
