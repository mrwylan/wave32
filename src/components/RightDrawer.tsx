import React, { useMemo, useState } from 'react';
import { Dices, Layers, ShieldCheck } from 'lucide-react';
import { WAVE_LIBRARY } from '../dsp/waveLibrary';
import { EvolutionStyle, WaveCategory, WavePreset } from '../types/wavetable';
import { MiniWaveSvg } from './MiniWaveSvg';

interface RightDrawerProps {
  selectedStyle: EvolutionStyle;
  selectedFrameIndex: number;
  onSelectStyle: (style: EvolutionStyle) => void;
  onGenerateRandomTable: (style: EvolutionStyle) => void;
  onGenerateFullBank: (style?: EvolutionStyle) => void;
  onApplyWavePreset: (preset: WavePreset) => void;
}

const EVOLUTION_PRESETS: Array<{
  id: EvolutionStyle;
  label: string;
  desc: string;
}> = [
  {
    id: 'subtle-warmth',
    label: 'Subtle Warmth',
    desc: 'Warm low harmonics & soft tube fold',
  },
  {
    id: 'harmonic-bloom',
    label: 'Harmonic Bloom',
    desc: 'Swelling overtone sweep from dark to bright',
  },
  {
    id: 'vocal-morph',
    label: 'Vocal Morph',
    desc: 'Phase-locked choir & formant vowel glide',
  },
  {
    id: 'metallic-shimmer',
    label: 'Metallic Shimmer',
    desc: 'FM bell partials anchored to fundamental',
  },
];

export const RightDrawer: React.FC<RightDrawerProps> = ({
  selectedStyle,
  selectedFrameIndex,
  onSelectStyle,
  onGenerateRandomTable,
  onGenerateFullBank,
  onApplyWavePreset,
}) => {
  const [category, setCategory] = useState<WaveCategory>('analog');

  // Pre-compute waveform previews once for instant rendering
  const wavePreviews = useMemo(() => {
    const map = new Map<string, Float32Array>();
    for (const w of WAVE_LIBRARY) {
      map.set(w.id, w.generate());
    }
    return map;
  }, []);

  const filteredWaves = useMemo(
    () => WAVE_LIBRARY.filter((w) => w.category === category),
    [category]
  );

  return (
    <div className="right-drawer">
      {/* MUSICAL RANDOM GENERATOR */}
      <div className="hw-panel">
        <div className="hw-panel-header">
          <div className="hw-panel-title">
            <span className="accent-bar" />
            MUSICAL RANDOM LAB
          </div>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 3,
              fontFamily: 'var(--font-mono)',
              fontSize: 9,
              color: 'var(--oled-green)',
            }}
            title="Anti-Disruption Rules Active: Phase-locked fundamental, DC-free, band-limited, RMS-balanced"
          >
            <ShieldCheck size={11} /> ANTI-GLITCH
          </span>
        </div>

        <div className="random-grid">
          {EVOLUTION_PRESETS.map((preset) => (
            <button
              key={preset.id}
              className={`style-pad ${
                selectedStyle === preset.id ? 'active' : ''
              }`}
              onClick={() => onSelectStyle(preset.id)}
            >
              <strong>{preset.label}</strong>
              <span>{preset.desc}</span>
            </button>
          ))}
        </div>

        <div
          style={{
            display: 'flex',
            gap: 6,
            padding: '0 8px 8px',
          }}
        >
          <button
            className="btn btn-primary"
            style={{ flex: 1 }}
            onClick={() => onGenerateRandomTable(selectedStyle)}
            title="Generate a fresh musical 32-cycle wavetable into the active slot"
          >
            <Dices size={13} /> Roll Slot
          </button>
          <button
            className="btn btn-cyan"
            onClick={() => onGenerateFullBank(undefined)}
            title="Generate a cohesive 16-slot bank across all 4 musical styles in one click"
          >
            <Layers size={13} /> 16x Bank
          </button>
        </div>
      </div>

      {/* CATEGORIZED CURATED WAVE LIBRARY */}
      <div className="hw-panel">
        <div className="hw-panel-header">
          <div className="hw-panel-title">
            <span className="accent-bar cyan" />
            WAVE LIBRARY
          </div>
          <span
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: 9.5,
              color: 'var(--oled-cyan)',
            }}
          >
            → F{String(selectedFrameIndex + 1).padStart(2, '0')}
          </span>
        </div>

        <div style={{ padding: '7px 8px 2px' }}>
          <div className="segmented" style={{ width: '100%' }}>
            <button
              style={{ flex: 1 }}
              className={category === 'analog' ? 'active' : ''}
              onClick={() => setCategory('analog')}
            >
              Analog
            </button>
            <button
              style={{ flex: 1 }}
              className={category === 'digital' ? 'active' : ''}
              onClick={() => setCategory('digital')}
            >
              Digital/Vox
            </button>
            <button
              style={{ flex: 1 }}
              className={category === 'organic' ? 'active' : ''}
              onClick={() => setCategory('organic')}
            >
              Organic
            </button>
          </div>
        </div>

        <div className="wave-lib-list">
          {filteredWaves.map((preset) => {
            const wave = wavePreviews.get(preset.id)!;
            return (
              <button
                key={preset.id}
                className="wave-card"
                title={`${preset.name}: ${preset.description} (Click to place at Frame ${selectedFrameIndex + 1})`}
                onClick={() => onApplyWavePreset(preset)}
              >
                <MiniWaveSvg samples={wave} color="#00e5ff" height={26} />
                <span className="wave-card-name">{preset.name}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
