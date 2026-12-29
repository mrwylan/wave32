# Wave32 — Unofficial Wavetable Editor for MicroFreak

A zero-backend, browser-based wavetable synthesizer lab and 16-slot bank manager engineered around the **32-cycle × 2,048-sample** hardware wavetable format compatible with the Arturia MicroFreak and Arturia MIDI Control Center (MCC).

Focus on musical, continuous timbre evolution—assemble keyframes, morph spectrally without phase-cancellation dips, audition live in the browser via a custom 4-voice AudioWorklet engine or WebMIDI, and export click-free 65,536-sample `.wav` files or complete 16-slot `.zip` banks.

---

## Hardware Guardrails

Every wavetable is locked to the exact hardware geometry so imports never suffer from slicing errors, resampling artifacts, or volume drops:

| Specification | Value |
| --- | --- |
| **Resolution** | `32` cycles (frames) per wavetable |
| **Cycle Length** | `2,048` samples per cycle |
| **Total Length** | `65,536` contiguous samples per `.wav` |
| **Bank Architecture** | `16` user wavetable slots per bank |
| **Naming Limit** | Strictly enforced `21`-character hardware display limit (slot & bank names) |
| **Export Format** | Uncompressed mono PCM `.wav` (`16-bit` or `24-bit`, `44.1 kHz` or `48 kHz`) + batch 16-slot `.zip` |
| **Phase-Normalized DSP** | Automatic DC-offset removal, fundamental phase-locked zero-crossing alignment, and RMS-balanced or peak normalization |

---

## Features

### Keyframe-Based Wavetable Builder
- **32-Step Interactive Timeline**: Click any step to inspect, double-click to pin or remove keyframes, drag orange keyframe diamonds horizontally to re-time transitions, copy/paste cycles, or reverse the entire table.
- **Smooth Transition Engine**: Switch instantaneously between **Spectral** (2048-point FFT magnitude + wrapped phase interpolation), **Ease-In/Out** (cosine S-curve spectral morph), and **Linear** crossfade.
- **Categorized Curated Wave Library**: 24 band-limited starting waves organized into **Analog Basics** (Sine, Triangle, Saw, Square, Pulse 25%/10%, Sub-Oct Saw, Saturated Tri), **Digital / Vocal** (Vowels A/E/I/O/U, Harmonic Stack, FM Bell, Drawbar Organ, 4-Bit Staircase, Hard Sync), and **Organic** (Asymmetric Fold, Warm Tube Sat, Chebyshev Warm, Bowed String, Glassy Shimmer, Liquid Fold).
- **Direct Wave Sculpting**: Switch the 2D OLED display between **2D Scope**, **Harmonics** (interactive 32-partial additive bar editor), and **Draw** (freehand single-cycle pen with automatic band-limiting & phase lock).

### "Musical Random" Generator
- One-click generation of playable, phase-locked wavetables with strict **Anti-Disruption Rules** (strong fundamental anchor, band-limited upper rolloff, zero DC offset, and smooth RMS loudness across all 32 cycles).
- Four **Evolution Style Presets**: `Subtle Warmth`, `Harmonic Bloom`, `Vocal Morph`, and `Metallic Shimmer`.
- **Roll Slot** for a single table or **16x Bank** to generate a full cohesive 16-table bank in under a second.

### Real-Time Browser Auditioning & Dual Visualizers
- **Custom 4-Voice Paraphonic AudioWorklet Synth**: Bilinear phase & frame interpolation across all 32 cycles, wavefold `SHAPE` audition stage, 2× oversampled SEM-style `LP/BP/HP` filter (`CUTOFF`, `RESO`), `LFO` (`SIN`/`TRI`/`SAW`/`S&H`) and `ENV` modulation routed to Timbre, plus `HOLD` drone and 8-step `ARP`.
- **Dual OLED Visualizers**: High-DPI 2D single-cycle oscilloscope alongside an interactive orbitable **3D Waterfall Surface Plot** showing all 32 cycles, orange keyframes, and the live LFO-modulated Timbre scan cursor.
- **Touch PCB Keyboard, QWERTY & WebMIDI**: Play with mouse glissando on the copper capacitive keyboard, computer keys, or any USB MIDI controller.

### 16-Slot Bank Administration & I/O
- **16-Slot Bank Matrix**: Live mini-waveform previews, drag-and-drop slot reordering, inline renaming with live `XX/21` character counter, one-click duplicate, per-slot randomize, and single-slot `.wav` export.
- **Drag-and-Drop `.WAV` Import**: Drop any standard 16/24/32-bit `.wav` onto a bank slot to automatically resample, phase-align, and normalize it to 32×2048.
- **Client-Side Persistence**: Auto-saves multiple named banks locally in **IndexedDB**, with shareable `.wave32.json` project export/import.

---

## Quick Start

Requires **Node.js 26 LTS** (or Node.js 20+).

```bash
# Install dependencies
npm install

# Start development server (http://localhost:5173)
npm run dev

# Run DSP, hardware guardrail & WAV codec tests
npm test

# Type-check and build production bundle
npm run build
```

### Run via Docker (`linux/amd64` & `linux/arm64`)

Prebuilt multi-architecture images are published automatically to GitHub Container Registry on `main` and SemVer release tags (`v*.*.*`):

```bash
docker run --rm -p 8080:8080 ghcr.io/mrwylan/wave32:latest
```

Then open **http://localhost:8080** in your browser. To trigger a tagged release and multi-arch image build:

```bash
git tag v1.0.0
git push origin v1.0.0
```

---

## Studio Controls & Shortcuts

| Control / Input | Action |
| --- | --- |
| **Rotary Knobs** | Drag vertically to adjust · `Shift` + Drag for 10× fine precision · Mouse wheel supported · Double-click to reset |
| **3D Waterfall** | Drag to orbit camera angle · Double-click to reset view |
| **QWERTY Keyboard** | `A W S E D F T G Y H U J K O L P ; '` plays chromatic notes |
| **`Z` / `X`** | Shift keyboard octave down / up |
| **`Space`** | Toggle `HOLD` chord drone |
| **`Escape`** | All Notes Off (Panic) |
| **WebMIDI** | Supports Note On/Off, Velocity, Pitch Bend, `CC 1 / 10 / 12` → Timbre, `CC 23 / 74` → Filter Cutoff |

---

## Loading Exported Tables into Hardware

1. Choose your preferred PCM format in the header (`16b` or `24b`, `44.1k` or `48k`).
2. Click **`.WAV`** to export the active slot or **`16-Bank .ZIP`** to export the entire 16-slot bank (includes numbered `.wav` files, a `README_MCC_IMPORT.txt` slot map, and a `.wave32.json` backup).
3. Open **Arturia MIDI Control Center**, connect your hardware via USB, navigate to the **Wavetables** tab, and drag the `.wav` files directly into user slots `1–16`.

---

## Project Structure

```text
src/
├── audio/
│   ├── wavetableWorklet.ts   # 4-voice paraphonic AudioWorklet DSP processor
│   ├── synthEngine.ts        # Web Audio engine wrapper, Drone/Arp & telemetry
│   └── midiManager.ts        # WebMIDI device management & CC mapping
├── dsp/
│   ├── fft.ts                # 2048-point Radix-2 Cooley-Tukey FFT/IFFT
│   ├── dspPipeline.ts        # DC removal, phase-locked zero-crossing, RMS/Peak norm
│   ├── interpolator.ts       # Spectral, Ease-In/Out & Linear 32-frame morpher
│   ├── waveLibrary.ts        # 24 categorized band-limited curated wave presets
│   ├── musicalRandom.ts      # Anti-disruption Musical Random & factory bank generator
│   └── dsp.test.ts           # Vitest suite for DSP invariants & WAV round-trips
├── io/
│   ├── wavCodec.ts           # 16/24-bit mono PCM WAV encoder/decoder & ZIP packager
│   └── bankStorage.ts        # IndexedDB multi-bank storage & JSON serialization
├── components/               # Tactile synth studio UI (Knobs, 2D/3D OLEDs, Timeline, Matrix)
└── styles/studio.css         # Hardware-inspired dark OLED & copper PCB theme
```

---

## Disclaimer

This is an independent, unofficial open-source project and is not affiliated with, endorsed by, or sponsored by Arturia.

**Arturia** and **MicroFreak** are trademarks or registered trademarks of Arturia SA. All product names, trademarks, and registered trademarks are the property of their respective owners and are used here strictly for identification and compatibility purposes.
