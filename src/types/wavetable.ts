export const CYCLES_PER_TABLE = 32;
export const SAMPLES_PER_CYCLE = 2048;
export const TOTAL_SAMPLES = CYCLES_PER_TABLE * SAMPLES_PER_CYCLE; // 65,536
export const SLOTS_PER_BANK = 16;
export const MAX_NAME_LENGTH = 21;

export type InterpolationMode = 'spectral' | 'linear' | 'ease';
export type NormalizationMode = 'rms' | 'peak';
export type EvolutionStyle =
  | 'subtle-warmth'
  | 'harmonic-bloom'
  | 'vocal-morph'
  | 'metallic-shimmer';
export type WaveCategory = 'analog' | 'digital' | 'organic';

export interface WavePreset {
  id: string;
  name: string;
  category: WaveCategory;
  description: string;
  generate: () => Float32Array;
}

export interface Keyframe {
  frameIndex: number; // 0..31
  samples: Float32Array; // length 2048
  label: string;
  waveId?: string;
}

export interface WavetableSlot {
  id: string;
  name: string; // max 21 chars
  keyframes: Keyframe[];
  interpolation: InterpolationMode;
  normalization: NormalizationMode;
  frames: Float32Array[]; // 32 x 2048
  evolutionStyle?: EvolutionStyle;
}

export interface WavetableBank {
  id: string;
  name: string; // max 21 chars
  createdAt: number;
  updatedAt: number;
  slots: WavetableSlot[]; // length 16
}

export interface SerializedKeyframe {
  frameIndex: number;
  samples: number[];
  label: string;
  waveId?: string;
}

export interface SerializedSlot {
  id: string;
  name: string;
  keyframes: SerializedKeyframe[];
  interpolation: InterpolationMode;
  normalization: NormalizationMode;
  evolutionStyle?: EvolutionStyle;
}

export interface SerializedBank {
  version: 1;
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  slots: SerializedSlot[];
}

export interface ExportSettings {
  bitDepth: 16 | 24;
  sampleRate: 44100 | 48000;
}

export interface SynthParams {
  timbre: number; // 0..1 (scans 32 cycles)
  shape: number; // 0..1 (wavefold / drive audition)
  cutoff: number; // 0..1 (SVF cutoff, log mapped)
  resonance: number; // 0..0.95
  filterType: 'lp' | 'bp' | 'hp';
  lfoRate: number; // Hz 0.05..12
  lfoDepth: number; // -1..1 routed to Timbre
  lfoCutoffDepth: number; // -1..1 routed to Cutoff
  lfoShape: 'sine' | 'tri' | 'saw' | 'random';
  attack: number; // seconds
  decay: number;
  sustain: number;
  release: number;
  envTimbreDepth: number; // -1..1 routed to Timbre
  masterGain: number; // 0..1
  octave: number; // -2..2
}

export interface TableMetrics {
  totalSamples: number;
  maxDcOffset: number;
  minRms: number;
  maxRms: number;
  rmsVarianceDb: number;
  peakAmplitude: number;
  maxAdjacentDelta: number;
  mccCompliant: boolean;
}
