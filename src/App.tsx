import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Cable,
  Download,
  FileJson,
  FolderOpen,
  Plus,
  Trash2,
} from 'lucide-react';
import { MidiDeviceInfo, WebMidiController } from './audio/midiManager';
import { DEFAULT_SYNTH_PARAMS, MicroFreakSynthEngine } from './audio/synthEngine';
import { BankMatrix } from './components/BankMatrix';
import { KeyframeTimeline } from './components/KeyframeTimeline';
import { MicroFreakStrip } from './components/MicroFreakStrip';
import { Oscilloscope2D } from './components/Oscilloscope2D';
import { RightDrawer } from './components/RightDrawer';
import { Waterfall3D } from './components/Waterfall3D';
import {
  analyzeTableMetrics,
  normalizeCyclePeak,
  resampleAudioToMicroFreak,
  sanitizeName,
} from './dsp/dspPipeline';
import { buildWavetableFrames } from './dsp/interpolator';
import {
  createFactoryBank,
  generateCohesiveBank,
  generateMusicalRandomTable,
} from './dsp/musicalRandom';
import {
  deleteBankFromDb,
  deserializeBank,
  loadAllBanksFromDb,
  saveBankToDb,
} from './io/bankStorage';
import {
  decodeWavBuffer,
  downloadBankJson,
  downloadBankZip,
  downloadSlotWav,
} from './io/wavCodec';
import {
  EvolutionStyle,
  ExportSettings,
  InterpolationMode,
  Keyframe,
  MAX_NAME_LENGTH,
  NormalizationMode,
  SerializedBank,
  SynthParams,
  WavePreset,
  WavetableBank,
  WavetableSlot,
} from './types/wavetable';

const QWERTY_TO_SEMI: Record<string, number> = {
  a: 0,
  w: 1,
  s: 2,
  e: 3,
  d: 4,
  f: 5,
  t: 6,
  g: 7,
  y: 8,
  h: 9,
  u: 10,
  j: 11,
  k: 12,
  o: 13,
  l: 14,
  p: 15,
  ';': 16,
  "'": 17,
};

export const App: React.FC = () => {
  // Banks & active selection
  const [banks, setBanks] = useState<WavetableBank[]>(() => [createFactoryBank()]);
  const [activeBankId, setActiveBankId] = useState<string>('');
  const [activeSlotIndex, setActiveSlotIndex] = useState<number>(0);
  const [selectedFrame, setSelectedFrame] = useState<number>(0);
  const [selectedStyle, setSelectedStyle] = useState<EvolutionStyle>('harmonic-bloom');

  // Clipboard for keyframe copy/paste
  const [clipboardFrame, setClipboardFrame] = useState<{
    samples: Float32Array;
    label: string;
  } | null>(null);

  // Synth & Audition state
  const synthRef = useRef<MicroFreakSynthEngine | null>(null);
  const [synthParams, setSynthParams] = useState<SynthParams>(DEFAULT_SYNTH_PARAMS);
  const [effectiveTimbre, setEffectiveTimbre] = useState<number>(
    DEFAULT_SYNTH_PARAMS.timbre
  );
  const [peakLevel, setPeakLevel] = useState<number>(0);
  const [droneActive, setDroneActive] = useState<boolean>(false);
  const [arpActive, setArpActive] = useState<boolean>(false);
  const [pressedNotes, setPressedNotes] = useState<Set<number>>(() => new Set());

  // Export settings
  const [exportSettings, setExportSettings] = useState<ExportSettings>({
    bitDepth: 16,
    sampleRate: 44100,
  });

  // WebMIDI state
  const midiRef = useRef<WebMidiController | null>(null);
  const [midiConnected, setMidiConnected] = useState<boolean>(false);
  const [midiDevices, setMidiDevices] = useState<MidiDeviceInfo[]>([]);
  const [selectedMidiId, setSelectedMidiId] = useState<string>('all');
  const [midiPulse, setMidiPulse] = useState<string | null>(null);

  // Toast feedback
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  // Resolve active bank & active slot
  const activeBank = useMemo(() => {
    return banks.find((b) => b.id === activeBankId) ?? banks[0];
  }, [banks, activeBankId]);

  const activeSlot = activeBank.slots[activeSlotIndex] ?? activeBank.slots[0];

  // Hardware compliance & DSP telemetry
  const metrics = useMemo(
    () => analyzeTableMetrics(activeSlot.frames),
    [activeSlot.frames]
  );

  // Initialize IndexedDB banks on startup
  useEffect(() => {
    let mounted = true;
    loadAllBanksFromDb()
      .then((stored) => {
        if (!mounted) return;
        if (stored.length > 0) {
          setBanks(stored);
          setActiveBankId(stored[0].id);
        } else {
          // Persist initial factory bank
          setBanks((current) => {
            if (current[0]) {
              saveBankToDb(current[0]).catch(() => {});
              setActiveBankId(current[0].id);
            }
            return current;
          });
        }
      })
      .catch(() => {
        // Fallback to in-memory factory bank if IndexedDB unavailable
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Debounced persist active bank to IndexedDB
  useEffect(() => {
    if (!activeBank) return;
    const t = window.setTimeout(() => {
      saveBankToDb(activeBank).catch(() => {});
    }, 350);
    return () => window.clearTimeout(t);
  }, [activeBank]);

  // Initialize Synth Engine
  useEffect(() => {
    const engine = new MicroFreakSynthEngine();
    engine.setTelemetryListener((t) => {
      setEffectiveTimbre(t.effectiveTimbre);
      setPeakLevel(t.peak);
    });
    synthRef.current = engine;
    return () => {
      engine.dispose();
      synthRef.current = null;
    };
  }, []);

  // Sync active slot wavetable frames to synth engine instantaneously
  useEffect(() => {
    synthRef.current?.loadWavetable(activeSlot.frames);
  }, [activeSlot.frames]);

  // Sync synth params to AudioWorklet
  useEffect(() => {
    synthRef.current?.updateParams(synthParams);
  }, [synthParams]);

  // Helper to update the active bank immutably
  const updateActiveBank = useCallback(
    (updater: (bank: WavetableBank) => WavetableBank) => {
      setBanks((prev) =>
        prev.map((b) =>
          b.id === activeBank.id
            ? { ...updater(b), updatedAt: Date.now() }
            : b
        )
      );
    },
    [activeBank.id]
  );

  const updateActiveSlot = useCallback(
    (updater: (slot: WavetableSlot) => WavetableSlot) => {
      updateActiveBank((bank) => {
        const nextSlots = [...bank.slots];
        nextSlots[activeSlotIndex] = updater(nextSlots[activeSlotIndex]);
        return { ...bank, slots: nextSlots };
      });
    },
    [updateActiveBank, activeSlotIndex]
  );

  // === KEYFRAME & WAVE EDITING HANDLERS ===

  const handleApplyWavePreset = useCallback(
    (preset: WavePreset) => {
      const generated = preset.generate();
      updateActiveSlot((slot) => {
        const filtered = slot.keyframes.filter(
          (kf) => kf.frameIndex !== selectedFrame
        );
        const nextKfs: Keyframe[] = [
          ...filtered,
          {
            frameIndex: selectedFrame,
            samples: generated,
            label: preset.name,
            waveId: preset.id,
          },
        ].sort((a, b) => a.frameIndex - b.frameIndex);

        return {
          ...slot,
          keyframes: nextKfs,
          frames: buildWavetableFrames(
            nextKfs,
            slot.interpolation,
            slot.normalization
          ),
        };
      });
      showToast(`Placed "${preset.name}" at Frame ${selectedFrame + 1}`);
    },
    [selectedFrame, updateActiveSlot, showToast]
  );

  const handleEditFrameSamples = useCallback(
    (newSamples: Float32Array, label: string) => {
      updateActiveSlot((slot) => {
        const filtered = slot.keyframes.filter(
          (kf) => kf.frameIndex !== selectedFrame
        );
        const nextKfs: Keyframe[] = [
          ...filtered,
          {
            frameIndex: selectedFrame,
            samples: newSamples,
            label,
          },
        ].sort((a, b) => a.frameIndex - b.frameIndex);

        return {
          ...slot,
          keyframes: nextKfs,
          frames: buildWavetableFrames(
            nextKfs,
            slot.interpolation,
            slot.normalization
          ),
        };
      });
    },
    [selectedFrame, updateActiveSlot]
  );

  const handleAddOrPromoteKeyframe = useCallback(
    (frameIdx: number) => {
      updateActiveSlot((slot) => {
        if (slot.keyframes.some((k) => k.frameIndex === frameIdx)) return slot;
        const currentSamples = new Float32Array(slot.frames[frameIdx]);
        const nextKfs = [
          ...slot.keyframes,
          {
            frameIndex: frameIdx,
            samples: normalizeCyclePeak(currentSamples),
            label: `Pin F${frameIdx + 1}`,
          },
        ].sort((a, b) => a.frameIndex - b.frameIndex);
        return {
          ...slot,
          keyframes: nextKfs,
          frames: buildWavetableFrames(
            nextKfs,
            slot.interpolation,
            slot.normalization
          ),
        };
      });
      setSelectedFrame(frameIdx);
    },
    [updateActiveSlot]
  );

  const handleRemoveKeyframe = useCallback(
    (frameIdx: number) => {
      updateActiveSlot((slot) => {
        if (slot.keyframes.length <= 1) return slot;
        const nextKfs = slot.keyframes.filter((k) => k.frameIndex !== frameIdx);
        return {
          ...slot,
          keyframes: nextKfs,
          frames: buildWavetableFrames(
            nextKfs,
            slot.interpolation,
            slot.normalization
          ),
        };
      });
    },
    [updateActiveSlot]
  );

  const handleMoveKeyframe = useCallback(
    (fromIdx: number, toIdx: number) => {
      updateActiveSlot((slot) => {
        const moving = slot.keyframes.find((k) => k.frameIndex === fromIdx);
        if (!moving) return slot;
        const rest = slot.keyframes.filter(
          (k) => k.frameIndex !== fromIdx && k.frameIndex !== toIdx
        );
        const nextKfs = [...rest, { ...moving, frameIndex: toIdx }].sort(
          (a, b) => a.frameIndex - b.frameIndex
        );
        return {
          ...slot,
          keyframes: nextKfs,
          frames: buildWavetableFrames(
            nextKfs,
            slot.interpolation,
            slot.normalization
          ),
        };
      });
      setSelectedFrame(toIdx);
    },
    [updateActiveSlot]
  );

  const handleChangeInterpolation = useCallback(
    (mode: InterpolationMode) => {
      updateActiveSlot((slot) => ({
        ...slot,
        interpolation: mode,
        frames: buildWavetableFrames(slot.keyframes, mode, slot.normalization),
      }));
    },
    [updateActiveSlot]
  );

  const handleChangeNormalization = useCallback(
    (mode: NormalizationMode) => {
      updateActiveSlot((slot) => ({
        ...slot,
        normalization: mode,
        frames: buildWavetableFrames(slot.keyframes, slot.interpolation, mode),
      }));
    },
    [updateActiveSlot]
  );

  const handleCopyFrame = useCallback(() => {
    const kf = activeSlot.keyframes.find((k) => k.frameIndex === selectedFrame);
    setClipboardFrame({
      samples: new Float32Array(activeSlot.frames[selectedFrame]),
      label: kf ? kf.label : `Copy F${selectedFrame + 1}`,
    });
    showToast(`Copied Frame ${selectedFrame + 1}`);
  }, [activeSlot, selectedFrame, showToast]);

  const handlePasteFrame = useCallback(() => {
    if (!clipboardFrame) return;
    handleEditFrameSamples(
      new Float32Array(clipboardFrame.samples),
      clipboardFrame.label
    );
    showToast(`Pasted into Frame ${selectedFrame + 1}`);
  }, [clipboardFrame, handleEditFrameSamples, selectedFrame, showToast]);

  const handleReverseTable = useCallback(() => {
    updateActiveSlot((slot) => {
      const nextKfs = slot.keyframes
        .map((k) => ({ ...k, frameIndex: 31 - k.frameIndex }))
        .sort((a, b) => a.frameIndex - b.frameIndex);
      return {
        ...slot,
        keyframes: nextKfs,
        frames: buildWavetableFrames(
          nextKfs,
          slot.interpolation,
          slot.normalization
        ),
      };
    });
    showToast('Reversed 32-step wavetable trajectory');
  }, [updateActiveSlot, showToast]);

  // === MUSICAL RANDOM GENERATOR ===

  const handleGenerateRandomTable = useCallback(
    (style: EvolutionStyle, targetIdx = activeSlotIndex) => {
      const gen = generateMusicalRandomTable(
        style,
        Date.now() ^ Math.floor(Math.random() * 0x7fffffff),
        activeBank.slots[targetIdx]?.normalization ?? 'rms'
      );
      updateActiveBank((bank) => {
        const nextSlots = [...bank.slots];
        const prev = nextSlots[targetIdx];
        nextSlots[targetIdx] = {
          ...prev,
          name: gen.name,
          keyframes: gen.keyframes,
          interpolation: gen.interpolation,
          frames: gen.frames,
          evolutionStyle: style,
        };
        return { ...bank, slots: nextSlots };
      });
      showToast(`Generated "${gen.name}" (${style.replace('-', ' ')})`);
    },
    [activeSlotIndex, activeBank.slots, updateActiveBank, showToast]
  );

  const handleGenerateFullBank = useCallback(
    (style?: EvolutionStyle) => {
      const bankNum = banks.length + 1;
      const newBank = generateCohesiveBank(
        `Wave32 Bank ${String(bankNum).padStart(2, '0')}`,
        style
      );
      setBanks((prev) => [newBank, ...prev]);
      setActiveBankId(newBank.id);
      setActiveSlotIndex(0);
      setSelectedFrame(0);
      saveBankToDb(newBank).catch(() => {});
      showToast(`Generated 16-slot musical bank "${newBank.name}"`);
    },
    [banks.length, showToast]
  );

  // === 16-SLOT BANK MANAGEMENT ===

  const handleRenameSlot = useCallback(
    (idx: number, rawName: string) => {
      const clean = sanitizeName(rawName, `Slot ${idx + 1}`);
      updateActiveBank((bank) => {
        const next = [...bank.slots];
        next[idx] = { ...next[idx], name: clean };
        return { ...bank, slots: next };
      });
    },
    [updateActiveBank]
  );

  const handleReorderSlots = useCallback(
    (fromIdx: number, toIdx: number) => {
      updateActiveBank((bank) => {
        const next = [...bank.slots];
        const [moved] = next.splice(fromIdx, 1);
        next.splice(toIdx, 0, moved);
        return { ...bank, slots: next };
      });
      setActiveSlotIndex(toIdx);
      showToast(`Moved Slot ${fromIdx + 1} → Slot ${toIdx + 1}`);
    },
    [updateActiveBank, showToast]
  );

  const handleDuplicateSlot = useCallback(
    (idx: number) => {
      const destIdx = (idx + 1) % activeBank.slots.length;
      updateActiveBank((bank) => {
        const src = bank.slots[idx];
        const copy: WavetableSlot = {
          ...src,
          id: `slot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: sanitizeName(`${src.name.slice(0, 18)} V2`),
          keyframes: src.keyframes.map((k) => ({
            ...k,
            samples: new Float32Array(k.samples),
          })),
          frames: src.frames.map((f) => new Float32Array(f)),
        };
        const next = [...bank.slots];
        next[destIdx] = copy;
        return { ...bank, slots: next };
      });
      setActiveSlotIndex(destIdx);
      showToast(`Duplicated Slot ${idx + 1} → Slot ${destIdx + 1}`);
    },
    [activeBank.slots.length, updateActiveBank, showToast]
  );

  const handleImportWavToSlot = useCallback(
    async (idx: number, file: File) => {
      try {
        const buf = await file.arrayBuffer();
        const audio = decodeWavBuffer(buf);
        const rawFrames = resampleAudioToMicroFreak(audio);
        // Sample 5 evenly spaced keyframes (0, 8, 16, 24, 31) or keep all 32 if exact 65536
        const samplePositions =
          audio.length === 65536 ? [0, 4, 8, 12, 16, 20, 24, 28, 31] : [0, 8, 16, 24, 31];
        const keyframes: Keyframe[] = samplePositions.map((fIdx) => ({
          frameIndex: fIdx,
          samples: normalizeCyclePeak(rawFrames[fIdx]),
          label: `WAV F${fIdx + 1}`,
        }));
        const baseName = file.name.replace(/\.wav$/i, '').replace(/^\d+_/, '');
        const cleanName = sanitizeName(baseName, `Import ${idx + 1}`);

        updateActiveBank((bank) => {
          const next = [...bank.slots];
          const norm = next[idx].normalization;
          next[idx] = {
            ...next[idx],
            name: cleanName,
            keyframes,
            interpolation: 'spectral',
            frames: buildWavetableFrames(keyframes, 'spectral', norm),
          };
          return { ...bank, slots: next };
        });
        setActiveSlotIndex(idx);
        showToast(`Imported & phase-locked "${cleanName}" into Slot ${idx + 1}`);
      } catch (err) {
        showToast(
          `WAV Import Error: ${err instanceof Error ? err.message : 'Invalid file'}`
        );
      }
    },
    [updateActiveBank, showToast]
  );

  const handleImportBankJson = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const parsed = JSON.parse(text) as SerializedBank;
        const imported = deserializeBank(parsed);
        imported.id = `bank-${Date.now()}`;
        setBanks((prev) => [imported, ...prev]);
        setActiveBankId(imported.id);
        setActiveSlotIndex(0);
        setSelectedFrame(0);
        await saveBankToDb(imported);
        showToast(`Loaded bank "${imported.name}"`);
      } catch {
        showToast('Invalid .wave32.json bank file');
      }
    },
    [showToast]
  );

  const handleDeleteCurrentBank = useCallback(() => {
    if (banks.length <= 1) return;
    const toDelete = activeBank.id;
    const remaining = banks.filter((b) => b.id !== toDelete);
    setBanks(remaining);
    setActiveBankId(remaining[0].id);
    setActiveSlotIndex(0);
    deleteBankFromDb(toDelete).catch(() => {});
    showToast(`Deleted bank "${activeBank.name}"`);
  }, [banks, activeBank, showToast]);

  // === AUDIO NOTE / TRANSPORT CONTROLS ===

  const handleNoteOn = useCallback((midiNote: number, velocity = 0.85) => {
    setPressedNotes((prev) => {
      const next = new Set(prev);
      next.add(midiNote);
      return next;
    });
    synthRef.current?.noteOn(midiNote, velocity);
  }, []);

  const handleNoteOff = useCallback((midiNote: number) => {
    setPressedNotes((prev) => {
      if (!prev.has(midiNote)) return prev;
      const next = new Set(prev);
      next.delete(midiNote);
      return next;
    });
    synthRef.current?.noteOff(midiNote);
  }, []);

  const handleToggleDrone = useCallback(async () => {
    const next = !droneActive;
    setDroneActive(next);
    if (next) setArpActive(false);
    await synthRef.current?.toggleDrone(next, 48);
  }, [droneActive]);

  const handleToggleArp = useCallback(async () => {
    const next = !arpActive;
    setArpActive(next);
    if (next) setDroneActive(false);
    await synthRef.current?.toggleArp(next, 114);
  }, [arpActive]);

  const handlePanic = useCallback(() => {
    setDroneActive(false);
    setArpActive(false);
    setPressedNotes(new Set());
    synthRef.current?.allNotesOff();
  }, []);

  // === WEBMIDI SETUP ===

  const handleConnectMidi = useCallback(async () => {
    if (!WebMidiController.isSupported()) {
      showToast('WebMIDI is not supported in this browser (try Chrome/Edge)');
      return;
    }
    try {
      if (!midiRef.current) {
        midiRef.current = new WebMidiController({
          onNoteOn: (n, vel) => handleNoteOn(n, vel),
          onNoteOff: (n) => handleNoteOff(n),
          onTimbreCC: (val) =>
            setSynthParams((p) => ({ ...p, timbre: val })),
          onCutoffCC: (val) =>
            setSynthParams((p) => ({ ...p, cutoff: val })),
          onPitchBend: (bend) => synthRef.current?.setPitchBend(bend),
          onActivity: (lbl) => {
            setMidiPulse(lbl);
            window.setTimeout(() => setMidiPulse(null), 260);
          },
          onDevicesChange: (devs) => setMidiDevices(devs),
        });
      }
      const devs = await midiRef.current.connect();
      setMidiConnected(true);
      setMidiDevices(devs);
      showToast(
        devs.length > 0
          ? `MIDI Connected (${devs.length} input${devs.length > 1 ? 's' : ''})`
          : 'WebMIDI ready — connect MicroFreak via USB'
      );
    } catch {
      showToast('MIDI permission denied or unavailable');
    }
  }, [handleNoteOn, handleNoteOff, showToast]);

  useEffect(() => {
    return () => {
      midiRef.current?.disconnect();
    };
  }, []);

  // === QWERTY KEYBOARD AUDITION ===

  useEffect(() => {
    const downKeys = new Set<string>();

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const k = e.key.toLowerCase();
      if (k === 'escape') {
        handlePanic();
        return;
      }
      if (k === ' ') {
        e.preventDefault();
        handleToggleDrone();
        return;
      }
      if (k === 'z') {
        setSynthParams((p) => ({ ...p, octave: Math.max(-2, p.octave - 1) }));
        return;
      }
      if (k === 'x') {
        setSynthParams((p) => ({ ...p, octave: Math.min(2, p.octave + 1) }));
        return;
      }

      if (k in QWERTY_TO_SEMI && !downKeys.has(k)) {
        downKeys.add(k);
        const midi = 48 + synthParams.octave * 12 + QWERTY_TO_SEMI[k];
        handleNoteOn(midi, 0.85);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k in QWERTY_TO_SEMI && downKeys.has(k)) {
        downKeys.delete(k);
        const midi = 48 + synthParams.octave * 12 + QWERTY_TO_SEMI[k];
        handleNoteOff(midi);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [synthParams.octave, handleNoteOn, handleNoteOff, handleToggleDrone, handlePanic]);

  // Derived keyframe lookups
  const keyframeIndices = useMemo(
    () => new Set(activeSlot.keyframes.map((k) => k.frameIndex)),
    [activeSlot.keyframes]
  );
  const selectedKeyframe = activeSlot.keyframes.find(
    (k) => k.frameIndex === selectedFrame
  );
  const auditionFrameFloat = effectiveTimbre * 31;

  return (
    <div className="studio-shell">
      {/* TOP HARDWARE HEADER */}
      <header className="studio-header">
        <div className="brand-group">
          <div className="brand-badge" title="Wave32 — Unofficial Wavetable Editor for MicroFreak">
            <img
              src="/favicon.svg"
              alt="Wave32"
              className="brand-mark-img"
              width={30}
              height={30}
            />
            <div className="brand-title">
              <strong>Wave32</strong>
              <span>32×2048 WAVETABLE EDITOR</span>
            </div>
          </div>

          <div className="bank-controls">
            <select
              className="oled-select"
              value={activeBank.id}
              onChange={(e) => {
                setActiveBankId(e.target.value);
                setActiveSlotIndex(0);
                setSelectedFrame(0);
              }}
              title="Switch locally saved bank (IndexedDB)"
            >
              {banks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>

            <input
              className="oled-input"
              style={{ width: 158 }}
              value={activeBank.name}
              maxLength={MAX_NAME_LENGTH}
              onChange={(e) => {
                const raw = e.target.value.slice(0, MAX_NAME_LENGTH);
                updateActiveBank((b) => ({
                  ...b,
                  name: raw.replace(/[^\x20-\x7E]/g, ''),
                }));
              }}
              onBlur={() => {
                updateActiveBank((b) => ({
                  ...b,
                  name: sanitizeName(b.name, 'Wave32 Bank'),
                }));
              }}
              title="Bank Name (21-char hardware display limit)"
            />
            <span
              className={`char-pill ${
                activeBank.name.length >= MAX_NAME_LENGTH ? 'warn' : ''
              }`}
              title="21-character hardware display limit"
            >
              {activeBank.name.length}/{MAX_NAME_LENGTH}
            </span>

            <button
              className="btn btn-icon"
              title="Create new 16-slot bank"
              onClick={() => handleGenerateFullBank(undefined)}
            >
              <Plus size={14} />
            </button>

            {banks.length > 1 && (
              <button
                className="btn btn-icon"
                title="Delete current bank from IndexedDB"
                onClick={handleDeleteCurrentBank}
              >
                <Trash2 size={13} />
              </button>
            )}

            <button
              className="btn btn-icon"
              title="Export bank as shareable .wave32.json"
              onClick={() => {
                downloadBankJson(activeBank);
                showToast('Saved bank project (.wave32.json)');
              }}
            >
              <FileJson size={13} />
            </button>

            <label
              className="btn btn-icon"
              style={{ cursor: 'pointer' }}
              title="Import .wave32.json bank file"
            >
              <FolderOpen size={13} />
              <input
                type="file"
                accept=".json"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    handleImportBankJson(f);
                    e.target.value = '';
                  }
                }}
              />
            </label>
          </div>
        </div>

        {/* CENTER OLED COMPLIANCE TELEMETRY */}
        <div
          className="telemetry-strip"
          title="Arturia MIDI Control Center wavetable geometry & phase-normalized DSP verification"
        >
          <div className="telemetry-item">
            <span className={`status-dot ${metrics.mccCompliant ? '' : 'off'}`} />
            <strong>MCC READY</strong>
          </div>
          <div className="telemetry-item">
            <span>SMP</span>
            <strong>{metrics.totalSamples.toLocaleString()}</strong>
          </div>
          <div className="telemetry-item">
            <span>DC</span>
            <strong>{metrics.maxDcOffset.toFixed(4)}</strong>
          </div>
          <div className="telemetry-item">
            <span>RMS Δ</span>
            <strong>{metrics.rmsVarianceDb.toFixed(1)}dB</strong>
          </div>
        </div>

        {/* RIGHT MIDI & EXPORT ACTIONS */}
        <div className="header-actions">
          {midiConnected ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <span
                className={`status-dot ${midiPulse ? 'active-pulse' : ''}`}
                title={midiPulse || 'MIDI Active'}
              />
              <select
                className="oled-select"
                style={{ maxWidth: 120, padding: '4px 6px', fontSize: 10.5 }}
                value={selectedMidiId}
                onChange={(e) => {
                  setSelectedMidiId(e.target.value);
                  midiRef.current?.selectInput(e.target.value);
                }}
              >
                <option value="all">
                  MIDI: All ({midiDevices.length})
                </option>
                {midiDevices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <button
              className="btn"
              onClick={handleConnectMidi}
              title="Connect WebMIDI controller or Arturia MicroFreak hardware keyboard"
            >
              <Cable size={13} /> MIDI
            </button>
          )}

          <div className="segmented" title="Export WAV bit depth">
            <button
              className={exportSettings.bitDepth === 16 ? 'active' : ''}
              onClick={() =>
                setExportSettings((s) => ({ ...s, bitDepth: 16 }))
              }
            >
              16b
            </button>
            <button
              className={exportSettings.bitDepth === 24 ? 'active' : ''}
              onClick={() =>
                setExportSettings((s) => ({ ...s, bitDepth: 24 }))
              }
            >
              24b
            </button>
          </div>

          <div className="segmented" title="Export WAV sample rate">
            <button
              className={exportSettings.sampleRate === 44100 ? 'active' : ''}
              onClick={() =>
                setExportSettings((s) => ({ ...s, sampleRate: 44100 }))
              }
            >
              44.1k
            </button>
            <button
              className={exportSettings.sampleRate === 48000 ? 'active' : ''}
              onClick={() =>
                setExportSettings((s) => ({ ...s, sampleRate: 48000 }))
              }
            >
              48k
            </button>
          </div>

          <button
            className="btn btn-cyan"
            onClick={() => {
              downloadSlotWav(activeSlot, activeSlotIndex, exportSettings);
              showToast(
                `Exported ${activeSlot.name}.wav (${exportSettings.bitDepth}-bit / ${exportSettings.sampleRate / 1000}kHz)`
              );
            }}
            title="Export active slot as contiguous 65,536-sample MicroFreak .WAV"
          >
            <Download size={13} /> .WAV
          </button>

          <button
            className="btn btn-primary"
            onClick={async () => {
              await downloadBankZip(activeBank, exportSettings);
              showToast(`Exported 16-slot MCC bank archive (.ZIP)`);
            }}
            title="Batch export all 16 slots as MCC-ready .WAV files in one .ZIP"
          >
            <Archive size={13} /> 16-Bank .ZIP
          </button>
        </div>
      </header>

      {/* MAIN 3-COLUMN STUDIO WORKSPACE */}
      <main className="studio-workspace">
        {/* LEFT COLUMN: 16-SLOT BANK MATRIX */}
        <BankMatrix
          slots={activeBank.slots}
          activeSlotIndex={activeSlotIndex}
          onSelectSlot={(idx) => setActiveSlotIndex(idx)}
          onRenameSlot={handleRenameSlot}
          onReorderSlots={handleReorderSlots}
          onDuplicateSlot={handleDuplicateSlot}
          onRandomizeSlot={(idx) => handleGenerateRandomTable(selectedStyle, idx)}
          onExportSlotWav={(idx) => {
            downloadSlotWav(activeBank.slots[idx], idx, exportSettings);
            showToast(`Exported Slot ${idx + 1} (${activeBank.slots[idx].name}.wav)`);
          }}
          onImportWavToSlot={handleImportWavToSlot}
        />

        {/* CENTER HERO STAGE: DUAL OLED VISUALIZERS + 32-STEP TIMELINE + MICROFREAK STRIP */}
        <section className="center-stage">
          <div className="visualizers-grid">
            <Oscilloscope2D
              frameIndex={selectedFrame}
              samples={activeSlot.frames[selectedFrame]}
              isKeyframe={Boolean(selectedKeyframe)}
              keyframeLabel={selectedKeyframe?.label}
              auditionFrameFloat={auditionFrameFloat}
              allFrames={activeSlot.frames}
              onEditSamples={handleEditFrameSamples}
            />
            <Waterfall3D
              frames={activeSlot.frames}
              keyframeIndices={keyframeIndices}
              selectedFrame={selectedFrame}
              auditionFrameFloat={auditionFrameFloat}
              onSelectFrame={(f) => {
                setSelectedFrame(f);
                setSynthParams((p) => ({ ...p, timbre: f / 31 }));
              }}
            />
          </div>

          <KeyframeTimeline
            keyframes={activeSlot.keyframes}
            selectedFrame={selectedFrame}
            auditionFrame={auditionFrameFloat}
            interpolation={activeSlot.interpolation}
            normalization={activeSlot.normalization}
            hasClipboard={Boolean(clipboardFrame)}
            onSelectFrame={(f) => {
              setSelectedFrame(f);
              // Previewing a step also nudges Timbre if LFO depth is low so audition matches inspection
              setSynthParams((p) => ({ ...p, timbre: f / 31 }));
            }}
            onAddOrPromoteKeyframe={handleAddOrPromoteKeyframe}
            onRemoveKeyframe={handleRemoveKeyframe}
            onMoveKeyframe={handleMoveKeyframe}
            onChangeInterpolation={handleChangeInterpolation}
            onChangeNormalization={handleChangeNormalization}
            onCopyFrame={handleCopyFrame}
            onPasteFrame={handlePasteFrame}
            onReverseTable={handleReverseTable}
          />

          <MicroFreakStrip
            activeSlotIndex={activeSlotIndex}
            activeSlotName={activeSlot.name}
            params={synthParams}
            effectiveTimbre={effectiveTimbre}
            peakLevel={peakLevel}
            droneActive={droneActive}
            arpActive={arpActive}
            pressedNotes={pressedNotes}
            onSelectSlot={(idx) => setActiveSlotIndex(idx)}
            onChangeParams={(partial) =>
              setSynthParams((p) => ({ ...p, ...partial }))
            }
            onToggleDrone={handleToggleDrone}
            onToggleArp={handleToggleArp}
            onPanic={handlePanic}
            onNoteOn={(n) => handleNoteOn(n, 0.85)}
            onNoteOff={handleNoteOff}
          />
        </section>

        {/* RIGHT DRAWER: MUSICAL RANDOM LAB + CURATED WAVE LIBRARY */}
        <RightDrawer
          selectedStyle={selectedStyle}
          selectedFrameIndex={selectedFrame}
          onSelectStyle={setSelectedStyle}
          onGenerateRandomTable={(style) =>
            handleGenerateRandomTable(style, activeSlotIndex)
          }
          onGenerateFullBank={handleGenerateFullBank}
          onApplyWavePreset={handleApplyWavePreset}
        />
      </main>

      {toast && <div className="studio-toast">{toast}</div>}
    </div>
  );
};
