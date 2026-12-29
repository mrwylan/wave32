import React, { useEffect, useRef, useState } from 'react';
import { CYCLES_PER_TABLE, SAMPLES_PER_CYCLE } from '../types/wavetable';

interface Waterfall3DProps {
  frames: Float32Array[];
  keyframeIndices: Set<number>;
  selectedFrame: number;
  auditionFrameFloat: number; // 0..31 live modulated playback scan
  onSelectFrame: (frameIndex: number) => void;
}

export const Waterfall3D: React.FC<Waterfall3DProps> = ({
  frames,
  keyframeIndices,
  selectedFrame,
  auditionFrameFloat,
  onSelectFrame,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [orbit, setOrbit] = useState({ yaw: -0.54, pitch: 0.64 });
  const dragRef = useRef<{ x: number; y: number; yaw: number; pitch: number } | null>(
    null
  );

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

    // Void OLED background
    ctx.fillStyle = '#05090e';
    ctx.fillRect(0, 0, w, h);

    // 3D projection helpers
    const cosY = Math.cos(orbit.yaw);
    const sinY = Math.sin(orbit.yaw);
    const cosP = Math.cos(orbit.pitch);
    const sinP = Math.sin(orbit.pitch);

    const scale = Math.min(w * 0.44, h * 0.68);
    const cx = w * 0.50;
    const cy = h * 0.56;
    const camDist = 4.2;

    const project = (x: number, y: number, z: number) => {
      // Rotate around Y (yaw)
      const x1 = x * cosY - z * sinY;
      const z1 = x * sinY + z * cosY;
      // Rotate around X (pitch: camera looking DOWN from above so rear slices rise behind front slices)
      const y2 = y * cosP + z1 * sinP;
      const z2 = -y * sinP + z1 * cosP;
      const persp = camDist / (camDist + z2 + 1.2);
      return {
        sx: cx + x1 * scale * persp,
        sy: cy - y2 * scale * persp,
        depth: z2,
      };
    };

    // Draw subtle 3D base floor grid
    ctx.strokeStyle = 'rgba(0, 229, 255, 0.08)';
    ctx.lineWidth = 1;
    for (let g = -1; g <= 1; g += 0.5) {
      const p1 = project(g * 1.1, -0.34, -1.05);
      const p2 = project(g * 1.1, -0.34, 1.05);
      ctx.beginPath();
      ctx.moveTo(p1.sx, p1.sy);
      ctx.lineTo(p2.sx, p2.sy);
      ctx.stroke();

      const q1 = project(-1.1, -0.34, g * 1.05);
      const q2 = project(1.1, -0.34, g * 1.05);
      ctx.beginPath();
      ctx.moveTo(q1.sx, q1.sy);
      ctx.lineTo(q2.sx, q2.sy);
      ctx.stroke();
    }

    // Painter's algorithm: sort 32 cycles back-to-front based on camera view
    const indices = Array.from({ length: CYCLES_PER_TABLE }, (_, i) => i);
    indices.sort((a, b) => {
      const za = (a / 31) * 2 - 1;
      const zb = (b / 31) * 2 - 1;
      return project(0, 0, zb).depth - project(0, 0, za).depth;
    });

    const samplePoints = 72;
    const stride = Math.floor(SAMPLES_PER_CYCLE / samplePoints);

    for (const f of indices) {
      const frame = frames[f];
      if (!frame) continue;
      const z = (f / 31) * 2.2 - 1.1; // -1.1 (Frame 1) .. +1.1 (Frame 32)
      const isKf = keyframeIndices.has(f);
      const isSel = f === selectedFrame;

      // Subtle translucent occlusion curtain so depth reads clearly without hiding rear waves
      ctx.beginPath();
      const firstBase = project(-1.05, -0.34, z);
      ctx.moveTo(firstBase.sx, firstBase.sy);

      const pts: Array<{ sx: number; sy: number }> = [];
      for (let s = 0; s <= samplePoints; s++) {
        const idx = Math.min(SAMPLES_PER_CYCLE - 1, s * stride);
        const x = (s / samplePoints) * 2.1 - 1.05;
        const y = frame[idx] * 0.36;
        const p = project(x, y, z);
        pts.push(p);
        ctx.lineTo(p.sx, p.sy);
      }
      const lastBase = project(1.05, -0.34, z);
      ctx.lineTo(lastBase.sx, lastBase.sy);
      ctx.closePath();

      ctx.fillStyle = isSel
        ? 'rgba(0, 229, 255, 0.16)'
        : isKf
        ? 'rgba(255, 91, 31, 0.14)'
        : 'rgba(5, 11, 18, 0.52)';
      ctx.fill();

      // Stroke waveform ribbon
      ctx.beginPath();
      for (let s = 0; s < pts.length; s++) {
        if (s === 0) ctx.moveTo(pts[s].sx, pts[s].sy);
        else ctx.lineTo(pts[s].sx, pts[s].sy);
      }

      if (isSel) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.0;
      } else if (isKf) {
        ctx.strokeStyle = '#ff6a2b';
        ctx.lineWidth = 1.75;
      } else {
        const depthAlpha = 0.34 + 0.44 * (f / 31);
        ctx.strokeStyle = `rgba(0, 220, 255, ${depthAlpha.toFixed(2)})`;
        ctx.lineWidth = 1.1;
      }
      ctx.stroke();
    }

    // Draw LIVE Timbre / LFO scan cursor ribbon riding smoothly across the 3D surface!
    const f0 = Math.max(0, Math.min(31, Math.floor(auditionFrameFloat)));
    const f1 = Math.min(31, f0 + 1);
    const frac = auditionFrameFloat - f0;
    const zLive = (auditionFrameFloat / 31) * 2.2 - 1.1;
    const frameA = frames[f0];
    const frameB = frames[f1];

    if (frameA && frameB) {
      ctx.save();
      ctx.beginPath();
      for (let s = 0; s <= samplePoints; s++) {
        const idx = Math.min(SAMPLES_PER_CYCLE - 1, s * stride);
        const x = (s / samplePoints) * 2.1 - 1.05;
        const y = (frameA[idx] * (1 - frac) + frameB[idx] * frac) * 0.36;
        const p = project(x, y, zLive);
        if (s === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      }
      ctx.shadowColor = '#00e5ff';
      ctx.shadowBlur = 12;
      ctx.strokeStyle = '#00f0ff';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.restore();
    }

    // Subtle F01 / F32 corner markers on the 3D floor
    const pStart = project(-1.14, -0.36, -1.1);
    const pEnd = project(-1.14, -0.36, 1.1);
    ctx.fillStyle = '#5f6f8a';
    ctx.font = '9px "IBM Plex Mono", monospace';
    ctx.fillText('F01', pStart.sx - 12, pStart.sy + 4);
    ctx.fillText('F32', pEnd.sx - 12, pEnd.sy + 4);
  }, [frames, keyframeIndices, selectedFrame, auditionFrameFloat, orbit]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = {
      x: e.clientX,
      y: e.clientY,
      yaw: orbit.yaw,
      pitch: orbit.pitch,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.x;
    const dy = e.clientY - dragRef.current.y;
    setOrbit({
      yaw: Math.max(-1.25, Math.min(1.25, dragRef.current.yaw + dx * 0.008)),
      pitch: Math.max(0.12, Math.min(1.15, dragRef.current.pitch + dy * 0.006)),
    });
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const handleDoubleClick = () => {
    setOrbit({ yaw: -0.54, pitch: 0.64 });
  };

  return (
    <div className="oled-frame">
      <div className="oled-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ color: '#00e5ff', fontWeight: 700 }}>3D WATERFALL</span>
          <span style={{ color: '#6b7790' }}>32 CYCLES · DRAG TO ORBIT</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ color: '#00e5ff' }}>
            SCAN {(auditionFrameFloat + 1).toFixed(1)}
          </span>
          <button
            className="btn btn-sm"
            onClick={() => onSelectFrame(Math.round(auditionFrameFloat))}
            title="Jump editor to current Timbre scan frame"
          >
            SNAP
          </button>
        </div>
      </div>

      <div className="oled-canvas-wrap" ref={wrapRef}>
        <canvas
          ref={canvasRef}
          style={{ cursor: 'grab' }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
          onDoubleClick={handleDoubleClick}
        />
      </div>
    </div>
  );
};
