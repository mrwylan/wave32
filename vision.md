Vision: MicroFreak Wavetable Studio


1. Purpose & Concept

A clean, browser-based wavetable synthesizer lab and bank manager built specifically around the Arturia MicroFreak hardware specifications. Rather than acting as a complex, general-purpose audio editor, the app focuses on musical, continuous timbre evolution—allowing musicians and sound designers to assemble, morph, audition, and organize 16-slot wavetable banks that drop straight into Arturia MIDI Control Center without slicing errors or harsh digital artifacts.

2. Target Hardware Constraints (The Guardrails)

Every table created or exported is strictly locked to the MicroFreak's native geometry so users never have to guess sample counts or worry about import resampling issues:
• Resolution: 32 cycles (frames) per wavetable.
• Cycle Length: 2,048 samples per cycle (65,536 total samples per table).
• Bank Architecture: 16 wavetable slots per project/bank.
• Naming: Enforced 21-character limit per wavetable and bank name to match hardware display limits.
• Export Format: Standard uncompressed .wav (16-bit or 24-bit PCM, mono, 44.1 kHz / 48 kHz) structured as a contiguous 65,536-sample file, plus batch .zip export for a full 16-table bank.

3. Core User Experience & Features


A. Keyframe-Based Wavetable Builder

Instead of editing all 32 frames manually, users design a wavetable by placing Keyframes along a 32-step timeline (e.g., Frame 1, Frame 8, Frame 20, Frame 32):
• Basic & Curated Wave Library: Pick starting shapes from a categorized drawer (Analog Basics: sine, triangle, saw, variable pulse; Digital/Vocal: formant vowels, harmonic stacks, FM bells, bit-reduced steps; Organic: asymmetric folds and warm saturated curves).
• Smooth Transition Engine: Automatically generates all intermediate cycles between keyframes. Users can switch between Linear, Spectral (Harmonic/Phase-aligned), and Ease-In/Out interpolation so timbral sweeps sound fluid and free of phase cancellation dips when turning the MicroFreak's Timbre knob.

B. "Musical Random" Generator

A dedicated generator designed to create playable, organic, and non-disruptive wavetables with one click:
• Constrained Harmonic Evolution: Randomizes additive harmonics, wavefolding depth, or low-pass spectral tilt across the 32 frames while keeping the fundamental frequency strong and phase-locked.
• Anti-Disruption Rules: Prevents sudden DC offsets, extreme amplitude jumps between adjacent frames, or harsh aliasing spikes—ensuring every generated table produces smooth, musical sweeps rather than random noise bursts.
• Evolution Style Presets: Toggle between Subtle Warmth, Harmonic Bloom, Vocal Morph, and Metallic Shimmer.

C. Real-Time Browser Auditioning

Before exporting to hardware, users can play and test tables directly in the browser using Web Audio:
• Virtual MicroFreak Strip: Interactive Wave (slot selector) and Timbre (32-frame scan) controls, plus a built-in LFO/envelope modulator to hear automated sweeps.
• Visualizers: Dual view showing the active 2D single-cycle waveform alongside a 3D waterfall/surface plot of all 32 cycles.
• MIDI Support: Optional WebMIDI input to play the wavetable live from the MicroFreak keyboard or any MIDI controller.

D. 16-Slot Bank Administration

• Bank Matrix: A clean 16-slot grid representing the MicroFreak's internal user bank.
• Drag-and-Drop Management: Reorder slots, duplicate tables for subtle variations, rename inline (with live 21-character counter), and save multiple banks locally in browser storage (IndexedDB) or as shareable JSON project files.

4. Technical Principles

• Zero-Backend / Client-Side First: All DSP, spectral interpolation, Web Audio synthesis, and WAV encoding run locally in the browser for instant responsiveness and offline usability.
• Phase-Normalized DSP: Every single-cycle frame is automatically DC-offset corrected, peak-normalized (or RMS-balanced across the table for consistent perceived loudness), and zero-crossing aligned.

5. Success Criteria

1. Zero-Friction Import: Dragging an exported .wav file into Arturia MIDI Control Center results in an exact 32-cycle wavetable with zero clicks, pops, or volume drops across the Timbre knob's full rotation.
2. Speed to Sound: A user can generate a cohesive, musical 16-table bank in under five minutes.