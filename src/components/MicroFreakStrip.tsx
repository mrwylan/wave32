import React, { useRef } from 'react';
import { Play, Square, Sparkles, Volume2, ChevronDown, ChevronUp } from 'lucide-react';
import { SynthParams } from '../types/wavetable';
import { RotaryKnob } from './RotaryKnob';

interface MicroFreakStripProps {
  activeSlotIndex: number;
  activeSlotName: string;
  params: SynthParams;
  effectiveTimbre: number;
  peakLevel: number;
  droneActive: boolean;
  arpActive: boolean;
  pressedNotes: Set<number>;
  onSelectSlot: (slotIdx: number) => void;
  onChangeParams: (partial: Partial<SynthParams>) => void;
  onToggleDrone: () => void;
  onToggleArp: () => void;
  onPanic: () => void;
  onNoteOn: (midiNote: number) => void;
  onNoteOff: (midiNote: number) => void;
}

const WHITE_KEYS = [
  { semi: 0, note: 'C', key: 'A' },
  { semi: 2, note: 'D', key: 'S' },
  { semi: 4, note: 'E', key: 'D' },
  { semi: 5, note: 'F', key: 'F' },
  { semi: 7, note: 'G', key: 'G' },
  { semi: 9, note: 'A', key: 'H' },
  { semi: 11, note: 'B', key: 'J' },
  { semi: 12, note: 'C', key: 'K' },
  { semi: 14, note: 'D', key: 'L' },
  { semi: 16, note: 'E', key: ';' },
  { semi: 17, note: 'F', key: "'" },
];

// Position as percentage across 11 white keys
const BLACK_KEYS = [
  { semi: 1, key: 'W', leftPct: (1 / 11) * 100 },
  { semi: 3, key: 'E', leftPct: (2 / 11) * 100 },
  { semi: 6, key: 'T', leftPct: (4 / 11) * 100 },
  { semi: 8, key: 'Y', leftPct: (5 / 11) * 100 },
  { semi: 10, key: 'U', leftPct: (6 / 11) * 100 },
  { semi: 13, key: 'O', leftPct: (8 / 11) * 100 },
  { semi: 15, key: 'P', leftPct: (9 / 11) * 100 },
];

export const MicroFreakStrip: React.FC<MicroFreakStripProps> = ({
  activeSlotIndex,
  activeSlotName,
  params,
  effectiveTimbre,
  peakLevel,
  droneActive,
  arpActive,
  pressedNotes,
  onSelectSlot,
  onChangeParams,
  onToggleDrone,
  onToggleArp,
  onPanic,
  onNoteOn,
  onNoteOff,
}) => {
  const glissNoteRef = useRef<number | null>(null);
  const pointerDownRef = useRef(false);
  const baseMidi = 48 + params.octave * 12; // C3 default (48 is warm bass/mid C3 on MicroFreak)

  const handleKeyDownPointer = (midi: number, e: React.PointerEvent) => {
    e.stopPropagation();
    pointerDownRef.current = true;
    if (glissNoteRef.current !== null && glissNoteRef.current !== midi) {
      onNoteOff(glissNoteRef.current);
    }
    glissNoteRef.current = midi;
    onNoteOn(midi);
  };

  const handleKeyEnterPointer = (midi: number) => {
    if (!pointerDownRef.current) return;
    if (glissNoteRef.current !== null && glissNoteRef.current !== midi) {
      onNoteOff(glissNoteRef.current);
    }
    glissNoteRef.current = midi;
    onNoteOn(midi);
  };

  const handleReleasePointer = () => {
    pointerDownRef.current = false;
    if (glissNoteRef.current !== null) {
      onNoteOff(glissNoteRef.current);
      glissNoteRef.current = null;
    }
  };

  return (
    <div
      className="hw-panel mf-strip"
      onPointerUp={handleReleasePointer}
      onPointerLeave={handleReleasePointer}
    >
      {/* Hardware Rotary Encoder Strip */}
      <div className="mf-knobs-row">
        {/* DIGITAL OSC (WAVE / TIMBRE / SHAPE) */}
        <div className="mf-section">
          <span className="mf-section-label">OSC</span>
          <RotaryKnob
            label="WAVE"
            value={activeSlotIndex + 1}
            min={1}
            max={16}
            step={1}
            defaultValue={1}
            size={48}
            accent="orange"
            formatValue={(v) => `S${String(Math.round(v)).padStart(2, '0')}`}
            onChange={(v) => onSelectSlot(Math.round(v) - 1)}
          />
          <RotaryKnob
            label="TIMBRE"
            value={params.timbre}
            min={0}
            max={1}
            defaultValue={0.25}
            size={52}
            accent="orange"
            modulatedValue={effectiveTimbre}
            formatValue={(v) => `F${String(Math.round(v * 31) + 1).padStart(2, '0')}`}
            onChange={(v) => onChangeParams({ timbre: v })}
          />
          <RotaryKnob
            label="SHAPE"
            value={params.shape}
            min={0}
            max={1}
            defaultValue={0}
            size={44}
            accent="copper"
            onChange={(v) => onChangeParams({ shape: v })}
          />
        </div>

        {/* ANALOG SEM FILTER */}
        <div className="mf-section">
          <span className="mf-section-label">FILTER</span>
          <RotaryKnob
            label="CUTOFF"
            value={params.cutoff}
            min={0}
            max={1}
            defaultValue={0.88}
            size={44}
            accent="cyan"
            formatValue={(v) => {
              const hz = Math.round(45 * Math.pow(360, v));
              return hz >= 1000 ? `${(hz / 1000).toFixed(1)}k` : `${hz}Hz`;
            }}
            onChange={(v) => onChangeParams({ cutoff: v })}
          />
          <RotaryKnob
            label="RESO"
            value={params.resonance}
            min={0}
            max={0.92}
            defaultValue={0.18}
            size={44}
            accent="cyan"
            onChange={(v) => onChangeParams({ resonance: v })}
          />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            {(['lp', 'bp', 'hp'] as const).map((ft) => (
              <button
                key={ft}
                className={`btn btn-sm btn-toggle ${
                  params.filterType === ft ? 'active-cyan' : ''
                }`}
                style={{ padding: '2px 6px', fontSize: 9.5 }}
                onClick={() => onChangeParams({ filterType: ft })}
              >
                {ft.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        {/* LFO + ENV MODULATOR */}
        <div className="mf-section">
          <span className="mf-section-label">MOD</span>
          <RotaryKnob
            label="LFO HZ"
            value={params.lfoRate}
            min={0.05}
            max={10}
            defaultValue={0.45}
            size={42}
            accent="cyan"
            formatValue={(v) => `${v.toFixed(1)}Hz`}
            onChange={(v) => onChangeParams({ lfoRate: v })}
          />
          <RotaryKnob
            label="LFO→TMB"
            value={params.lfoDepth}
            min={-1}
            max={1}
            defaultValue={0.35}
            bipolar
            size={42}
            accent="orange"
            formatValue={(v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}`}
            onChange={(v) => onChangeParams({ lfoDepth: v })}
          />
          <RotaryKnob
            label="ENV→TMB"
            value={params.envTimbreDepth}
            min={-1}
            max={1}
            defaultValue={0.12}
            bipolar
            size={42}
            accent="copper"
            formatValue={(v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}`}
            onChange={(v) => onChangeParams({ envTimbreDepth: v })}
          />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 2 }}>
            {(
              [
                ['sine', 'SIN'],
                ['tri', 'TRI'],
                ['saw', 'SAW'],
                ['random', 'S&H'],
              ] as const
            ).map(([shape, lbl]) => (
              <button
                key={shape}
                className={`btn btn-sm btn-toggle ${
                  params.lfoShape === shape ? 'active' : ''
                }`}
                style={{ padding: '2px 5px', fontSize: 9 }}
                onClick={() => onChangeParams({ lfoShape: shape })}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        {/* MASTER LEVEL + METER */}
        <div className="mf-section" style={{ gap: 8 }}>
          <RotaryKnob
            label="LEVEL"
            value={params.masterGain}
            min={0}
            max={1}
            defaultValue={0.68}
            size={42}
            accent="cyan"
            onChange={(v) => onChangeParams({ masterGain: v })}
          />
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 4,
            }}
          >
            <div
              style={{
                width: 8,
                height: 46,
                background: '#080c12',
                border: '1px solid #242c3c',
                borderRadius: 3,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'flex-end',
                overflow: 'hidden',
              }}
              title="Output Peak VU Meter"
            >
              <div
                style={{
                  width: '100%',
                  height: `${Math.min(100, Math.round(peakLevel * 100))}%`,
                  background:
                    peakLevel > 0.88
                      ? '#ff4040'
                      : peakLevel > 0.65
                      ? '#ff9f2e'
                      : '#00e5ff',
                  transition: 'height 60ms linear',
                }}
              />
            </div>
            <Volume2 size={11} color="#6b7790" />
          </div>
        </div>
      </div>

      {/* Transport + Copper Capacitive PCB Keyboard */}
      <div className="pcb-keyboard-bar">
        <div className="transport-cluster">
          <div style={{ display: 'flex', gap: 4 }}>
            <button
              className={`btn btn-sm btn-toggle ${droneActive ? 'active' : ''}`}
              style={{ flex: 1 }}
              onClick={onToggleDrone}
              title="Hold a rich C-fifth drone so you can sculpt Timbre & keyframes hands-free"
            >
              {droneActive ? <Square size={10} /> : <Play size={10} />}
              HOLD
            </button>
            <button
              className={`btn btn-sm btn-toggle ${arpActive ? 'active-cyan' : ''}`}
              style={{ flex: 1 }}
              onClick={onToggleArp}
              title="Play built-in 8-step synth arpeggio"
            >
              <Sparkles size={10} />
              ARP
            </button>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 4,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
              <button
                className="btn btn-sm"
                style={{ padding: '2px 5px' }}
                disabled={params.octave <= -2}
                onClick={() =>
                  onChangeParams({ octave: Math.max(-2, params.octave - 1) })
                }
                title="Octave Down (Z)"
              >
                <ChevronDown size={11} />
              </button>
              <span
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: 10,
                  color: 'var(--pcb-copper-bright)',
                  minWidth: 34,
                  textAlign: 'center',
                }}
              >
                OCT {params.octave >= 0 ? `+${params.octave}` : params.octave}
              </span>
              <button
                className="btn btn-sm"
                style={{ padding: '2px 5px' }}
                disabled={params.octave >= 2}
                onClick={() =>
                  onChangeParams({ octave: Math.min(2, params.octave + 1) })
                }
                title="Octave Up (X)"
              >
                <ChevronUp size={11} />
              </button>
            </div>

            <button
              className="btn btn-sm"
              style={{ padding: '2px 6px', fontSize: 9.5 }}
              onClick={onPanic}
              title="All Notes Off (Escape)"
            >
              STOP
            </button>
          </div>

          <div
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: 9,
              color: 'var(--text-muted)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
            title={`Active Slot: ${activeSlotName}`}
          >
            SLOT {String(activeSlotIndex + 1).padStart(2, '0')} · {activeSlotName}
          </div>
        </div>

        {/* Iconic MicroFreak Copper Capacitive PCB Touchplate Keyboard */}
        <div className="pcb-keys">
          {WHITE_KEYS.map((wk) => {
            const midi = baseMidi + wk.semi;
            const pressed = pressedNotes.has(midi);
            return (
              <div
                key={wk.semi}
                className={`pcb-white-key ${pressed ? 'pressed' : ''}`}
                onPointerDown={(e) => handleKeyDownPointer(midi, e)}
                onPointerEnter={() => handleKeyEnterPointer(midi)}
              >
                <span>{wk.key}</span>
              </div>
            );
          })}
          {BLACK_KEYS.map((bk) => {
            const midi = baseMidi + bk.semi;
            const pressed = pressedNotes.has(midi);
            return (
              <div
                key={bk.semi}
                className={`pcb-black-key ${pressed ? 'pressed' : ''}`}
                style={{ left: `${bk.leftPct}%` }}
                onPointerDown={(e) => handleKeyDownPointer(midi, e)}
                onPointerEnter={() => handleKeyEnterPointer(midi)}
              >
                <span>{bk.key}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
