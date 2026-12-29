import React, { useEffect, useMemo, useRef, useState } from 'react';
import { normalizeCyclePeak } from '../dsp/dspPipeline';
import { extractHarmonics, synthesizeFromHarmonics } from '../dsp/fft';
import { SAMPLES_PER_CYCLE } from '../types/wavetable';

type ScopeMode = 'scope' | 'harmonics' | 'draw';

interface Oscilloscope2DProps {
  frameIndex: number;
  samples: Float32Array;
  isKeyframe: boolean;
  keyframeLabel?: string;
  auditionFrameFloat: number; // 0..31 live modulated scan frame
  allFrames: Float32Array[];
  onEditSamples: (newSamples: Float32Array, label: string) => void;
}

const HARMONIC_BARS = 32;

export const Oscilloscope2D: React.FC<Oscilloscope2DProps> = ({
  frameIndex,
  samples,
  isKeyframe,
  keyframeLabel,
  auditionFrameFloat,
  allFrames,
  onEditSamples,
}) => {
  const [mode, setMode] = useState<ScopeMode>('scope');
  const [showLiveMorph, setShowLiveMorph] = useState(true);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const drawingRef = useRef<{
    active: boolean;
    buffer: Float32Array;
    lastIdx: number;
    lastVal: number;
  } | null>(null);
  const harmonicDragRef = useRef<boolean>(false);

  const spectrum = useMemo(
    () => extractHarmonics(samples, HARMONIC_BARS),
    [samples]
  );

  // Render crisp OLED canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = wrap.getBoundingClientRect();
    const w = Math.max(200, Math.floor(rect.width));
    const h = Math.max(140, Math.floor(rect.height));

    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // OLED deep void background
    ctx.fillStyle = '#05090e';
    ctx.fillRect(0, 0, w, h);

    // Subtle oscilloscope reticle grid
    const padX = 16;
    const padY = 14;
    const plotW = w - padX * 2;
    const plotH = h - padY * 2;
    const midY = padY + plotH / 2;

    ctx.strokeStyle = 'rgba(0, 229, 255, 0.08)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 8; i++) {
      const x = padX + (plotW * i) / 8;
      ctx.beginPath();
      ctx.moveTo(x, padY);
      ctx.lineTo(x, padY + plotH);
      ctx.stroke();
    }
    for (let j = 0; j <= 4; j++) {
      const y = padY + (plotH * j) / 4;
      ctx.beginPath();
      ctx.moveTo(padX, y);
      ctx.lineTo(padX + plotW, y);
      ctx.stroke();
    }

    if (mode === 'harmonics') {
      // Interactive 32-harmonic additive bar chart
      const barGap = 3;
      const barW = Math.max(3, (plotW - barGap * (HARMONIC_BARS - 1)) / HARMONIC_BARS);
      let maxMag = 0.01;
      for (let k = 1; k <= HARMONIC_BARS; k++) {
        if (spectrum.magnitudes[k] > maxMag) maxMag = spectrum.magnitudes[k];
      }
      const normScale = Math.max(1.0, maxMag);

      for (let k = 1; k <= HARMONIC_BARS; k++) {
        const mag = Math.min(1, spectrum.magnitudes[k] / normScale);
        const x = padX + (k - 1) * (barW + barGap);
        const barH = mag * (plotH - 14);
        const y = padY + plotH - 12 - barH;

        ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
        ctx.fillRect(x, padY, barW, plotH - 12);

        const grad = ctx.createLinearGradient(0, padY, 0, padY + plotH);
        if (k === 1) {
          grad.addColorStop(0, '#ff9852');
          grad.addColorStop(1, '#ff5b1f');
        } else {
          grad.addColorStop(0, '#72f6ff');
          grad.addColorStop(1, '#0088aa');
        }
        ctx.fillStyle = grad;
        ctx.fillRect(x, y, barW, barH);

        if (k === 1 || k % 4 === 0) {
          ctx.fillStyle = '#5f6f8a';
          ctx.font = '9px "IBM Plex Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillText(String(k), x + barW / 2, padY + plotH - 1);
        }
      }
      return;
    }

    // Center zero axis
    ctx.strokeStyle = 'rgba(0, 229, 255, 0.22)';
    ctx.beginPath();
    ctx.moveTo(padX, midY);
    ctx.lineTo(padX + plotW, midY);
    ctx.stroke();

    // Optional live Timbre morphed ghost trace when auditioning another frame
    if (showLiveMorph && mode === 'scope' && allFrames.length === 32) {
      const f0 = Math.floor(auditionFrameFloat);
      const f1 = Math.min(31, f0 + 1);
      const frac = auditionFrameFloat - f0;
      const a = allFrames[f0];
      const b = allFrames[f1];

      ctx.save();
      ctx.beginPath();
      const step = 4;
      for (let i = 0; i < SAMPLES_PER_CYCLE; i += step) {
        const v = a[i] * (1 - frac) + b[i] * frac;
        const x = padX + (i / (SAMPLES_PER_CYCLE - 1)) * plotW;
        const y = midY - v * (plotH * 0.44);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = 'rgba(0, 229, 255, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }

    // Active frame waveform trace with OLED phosphor glow
    const activeData = drawingRef.current?.active
      ? drawingRef.current.buffer
      : samples;

    ctx.save();
    ctx.beginPath();
    const stride = 2;
    for (let i = 0; i < SAMPLES_PER_CYCLE; i += stride) {
      const x = padX + (i / (SAMPLES_PER_CYCLE - 1)) * plotW;
      const y = midY - activeData[i] * (plotH * 0.44);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }

    const traceColor =
      mode === 'draw' ? '#ff7d40' : isKeyframe ? '#ff6a2b' : '#00e5ff';

    ctx.shadowColor = traceColor;
    ctx.shadowBlur = 10;
    ctx.strokeStyle = traceColor;
    ctx.lineWidth = 2.1;
    ctx.stroke();

    // Subtle fill underneath wave
    ctx.shadowBlur = 0;
    ctx.lineTo(padX + plotW, midY);
    ctx.lineTo(padX, midY);
    ctx.closePath();
    ctx.fillStyle =
      mode === 'draw' || isKeyframe
        ? 'rgba(255, 91, 31, 0.09)'
        : 'rgba(0, 229, 255, 0.08)';
    ctx.fill();
    ctx.restore();

    // Zero-crossing lock indicators at start & end
    ctx.fillStyle = '#22e58b';
    ctx.beginPath();
    ctx.arc(padX, midY, 2.8, 0, Math.PI * 2);
    ctx.arc(padX + plotW, midY, 2.8, 0, Math.PI * 2);
    ctx.fill();
  }, [samples, mode, isKeyframe, showLiveMorph, auditionFrameFloat, allFrames, spectrum]);

  // Interactive Harmonic Dragging
  const applyHarmonicPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const padX = 16;
    const padY = 14;
    const plotW = rect.width - padX * 2;
    const plotH = rect.height - padY * 2 - 12;
    const x = e.clientX - rect.left - padX;
    const y = e.clientY - rect.top - padY;

    const k = Math.max(
      1,
      Math.min(HARMONIC_BARS, Math.floor((x / plotW) * HARMONIC_BARS) + 1)
    );
    const val = Math.max(0, Math.min(1, 1 - y / plotH));

    const newMags = new Float32Array(spectrum.magnitudes);
    const newPhases = new Float32Array(spectrum.phases);
    newMags[k] = val;
    if (newMags[k] > 0.01 && Math.abs(newPhases[k]) < 1e-4) {
      newPhases[k] = -Math.PI / 2;
    }
    const synth = normalizeCyclePeak(synthesizeFromHarmonics(newMags, newPhases));
    onEditSamples(synth, 'Harmonic Sculpt');
  };

  // Interactive Freehand Wave Drawing
  const sampleFromPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { idx: 0, val: 0 };
    const rect = canvas.getBoundingClientRect();
    const padX = 16;
    const padY = 14;
    const plotW = rect.width - padX * 2;
    const plotH = rect.height - padY * 2;
    const xNorm = Math.max(0, Math.min(1, (e.clientX - rect.left - padX) / plotW));
    const yNorm = ((rect.top + padY + plotH / 2) - e.clientY) / (plotH * 0.44);
    return {
      idx: Math.round(xNorm * (SAMPLES_PER_CYCLE - 1)),
      val: Math.max(-1, Math.min(1, yNorm)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (mode === 'harmonics') {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      harmonicDragRef.current = true;
      applyHarmonicPointer(e);
    } else if (mode === 'draw') {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      const { idx, val } = sampleFromPointer(e);
      const buf = new Float32Array(samples);
      buf[idx] = val;
      drawingRef.current = { active: true, buffer: buf, lastIdx: idx, lastVal: val };
      onEditSamples(buf, 'Hand Drawn');
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (mode === 'harmonics' && harmonicDragRef.current) {
      applyHarmonicPointer(e);
    } else if (mode === 'draw' && drawingRef.current?.active) {
      const { idx, val } = sampleFromPointer(e);
      const d = drawingRef.current;
      const start = Math.min(d.lastIdx, idx);
      const end = Math.max(d.lastIdx, idx);
      const span = Math.max(1, end - start);
      for (let i = start; i <= end; i++) {
        const t = d.lastIdx <= idx ? (i - start) / span : (end - i) / span;
        d.buffer[i] = d.lastVal + (val - d.lastVal) * t;
      }
      d.lastIdx = idx;
      d.lastVal = val;
      onEditSamples(new Float32Array(d.buffer), 'Hand Drawn');
    }
  };

  const handlePointerUp = () => {
    if (harmonicDragRef.current) {
      harmonicDragRef.current = false;
    }
    if (drawingRef.current?.active) {
      // Band-limit & phase-normalize drawn wave smoothly so it never aliases on hardware
      const spec = extractHarmonics(drawingRef.current.buffer, 48);
      const smoothed = normalizeCyclePeak(
        synthesizeFromHarmonics(spec.magnitudes, spec.phases)
      );
      drawingRef.current = null;
      onEditSamples(smoothed, 'Hand Drawn');
    }
  };

  return (
    <div className="oled-frame">
      <div className="oled-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ color: isKeyframe ? '#ff7c44' : '#00e5ff', fontWeight: 700 }}>
            F{String(frameIndex + 1).padStart(2, '0')}/32
          </span>
          <span style={{ color: '#6b7790' }}>
            {isKeyframe ? `◆ ${keyframeLabel || 'Keyframe'}` : 'INTERPOLATED'}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {mode === 'scope' && (
            <button
              className={`btn btn-sm btn-toggle ${showLiveMorph ? 'active-cyan' : ''}`}
              onClick={() => setShowLiveMorph((v) => !v)}
              title="Overlay real-time Timbre/LFO playback waveform"
            >
              LIVE
            </button>
          )}
          <div className="segmented">
            <button
              className={mode === 'scope' ? 'active' : ''}
              onClick={() => setMode('scope')}
            >
              2D SCOPE
            </button>
            <button
              className={mode === 'harmonics' ? 'active-orange' : ''}
              onClick={() => setMode('harmonics')}
              title="Drag bars to sculpt additive harmonics 1-32"
            >
              HARMONICS
            </button>
            <button
              className={mode === 'draw' ? 'active-orange' : ''}
              onClick={() => setMode('draw')}
              title="Draw waveform freehand (auto band-limited & phase-locked)"
            >
              DRAW
            </button>
          </div>
        </div>
      </div>

      <div className="oled-canvas-wrap" ref={wrapRef}>
        <canvas
          ref={canvasRef}
          style={{
            cursor: mode === 'scope' ? 'default' : 'crosshair',
          }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
        />
      </div>
    </div>
  );
};
