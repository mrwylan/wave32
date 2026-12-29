import React, { useState } from 'react';
import {
  ArrowLeftRight,
  Copy,
  Diamond,
  ClipboardPaste,
  Trash2,
} from 'lucide-react';
import {
  CYCLES_PER_TABLE,
  InterpolationMode,
  Keyframe,
  NormalizationMode,
} from '../types/wavetable';

interface KeyframeTimelineProps {
  keyframes: Keyframe[];
  selectedFrame: number;
  auditionFrame: number;
  interpolation: InterpolationMode;
  normalization: NormalizationMode;
  hasClipboard: boolean;
  onSelectFrame: (frameIndex: number) => void;
  onAddOrPromoteKeyframe: (frameIndex: number) => void;
  onRemoveKeyframe: (frameIndex: number) => void;
  onMoveKeyframe: (fromIndex: number, toIndex: number) => void;
  onChangeInterpolation: (mode: InterpolationMode) => void;
  onChangeNormalization: (mode: NormalizationMode) => void;
  onCopyFrame: () => void;
  onPasteFrame: () => void;
  onReverseTable: () => void;
}

export const KeyframeTimeline: React.FC<KeyframeTimelineProps> = ({
  keyframes,
  selectedFrame,
  auditionFrame,
  interpolation,
  normalization,
  hasClipboard,
  onSelectFrame,
  onAddOrPromoteKeyframe,
  onRemoveKeyframe,
  onMoveKeyframe,
  onChangeInterpolation,
  onChangeNormalization,
  onCopyFrame,
  onPasteFrame,
  onReverseTable,
}) => {
  const [draggingFrom, setDraggingFrom] = useState<number | null>(null);
  const [dragHover, setDragHover] = useState<number | null>(null);

  const keyframeMap = new Map<number, Keyframe>();
  keyframes.forEach((kf) => keyframeMap.set(kf.frameIndex, kf));

  const selectedIsKf = keyframeMap.has(selectedFrame);

  return (
    <div className="hw-panel timeline-panel">
      <div className="timeline-toolbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <div className="hw-panel-title" style={{ marginRight: 4 }}>
            <span className="accent-bar" />
            32-STEP TIMELINE
          </div>

          {selectedIsKf ? (
            <button
              className="btn btn-sm"
              disabled={keyframes.length <= 1}
              onClick={() => onRemoveKeyframe(selectedFrame)}
              title="Remove keyframe at selected frame (keeps at least 1)"
            >
              <Trash2 size={12} /> Remove KF
            </button>
          ) : (
            <button
              className="btn btn-sm btn-cyan"
              onClick={() => onAddOrPromoteKeyframe(selectedFrame)}
              title="Pin current frame as editable keyframe"
            >
              <Diamond size={11} /> Pin Keyframe
            </button>
          )}

          <button
            className="btn btn-sm"
            onClick={onCopyFrame}
            title="Copy selected cycle"
          >
            <Copy size={12} /> Copy
          </button>
          <button
            className="btn btn-sm"
            disabled={!hasClipboard}
            onClick={onPasteFrame}
            title="Paste copied cycle as keyframe at selected step"
          >
            <ClipboardPaste size={12} /> Paste
          </button>
          <button
            className="btn btn-sm"
            onClick={onReverseTable}
            title="Reverse all keyframe positions (1 ↔ 32)"
          >
            <ArrowLeftRight size={12} /> Reverse
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <span
              style={{
                fontFamily: 'var(--font-mono)',
                fontSize: 9.5,
                color: 'var(--text-muted)',
              }}
            >
              MORPH
            </span>
            <div className="segmented">
              <button
                className={interpolation === 'spectral' ? 'active' : ''}
                onClick={() => onChangeInterpolation('spectral')}
                title="Phase-aligned FFT harmonic interpolation (zero phase dips)"
              >
                Spectral
              </button>
              <button
                className={interpolation === 'ease' ? 'active-orange' : ''}
                onClick={() => onChangeInterpolation('ease')}
                title="Smooth cosine Ease-In/Out spectral morph"
              >
                Ease-In/Out
              </button>
              <button
                className={interpolation === 'linear' ? 'active' : ''}
                onClick={() => onChangeInterpolation('linear')}
                title="Direct time-domain linear crossfade"
              >
                Linear
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <span
              style={{
                fontFamily: 'var(--font-mono)',
                fontSize: 9.5,
                color: 'var(--text-muted)',
              }}
            >
              LEVEL
            </span>
            <div className="segmented">
              <button
                className={normalization === 'rms' ? 'active' : ''}
                onClick={() => onChangeNormalization('rms')}
                title="RMS loudness balanced across all 32 cycles (consistent Timbre volume)"
              >
                RMS
              </button>
              <button
                className={normalization === 'peak' ? 'active' : ''}
                onClick={() => onChangeNormalization('peak')}
                title="Per-cycle peak normalized to -0.5 dBFS"
              >
                Peak
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="timeline-track">
        {Array.from({ length: CYCLES_PER_TABLE }, (_, idx) => {
          const kf = keyframeMap.get(idx);
          const isSelected = idx === selectedFrame;
          const isAudition = idx === Math.round(auditionFrame);
          const isDropTarget = dragHover === idx && draggingFrom !== null && draggingFrom !== idx;

          return (
            <div
              key={idx}
              className={`frame-cell ${kf ? 'keyframe' : ''} ${
                isSelected ? 'selected' : ''
              } ${isAudition ? 'audition-active' : ''}`}
              style={
                isDropTarget
                  ? {
                      borderColor: '#00e5ff',
                      background: 'rgba(0, 229, 255, 0.25)',
                    }
                  : undefined
              }
              title={
                kf
                  ? `Frame ${idx + 1}: ◆ ${kf.label} (Drag to move · Double-click to remove)`
                  : `Frame ${idx + 1}: Interpolated (Click to inspect · Double-click to pin keyframe)`
              }
              onClick={() => onSelectFrame(idx)}
              onDoubleClick={() => {
                if (kf) {
                  if (keyframes.length > 1) onRemoveKeyframe(idx);
                } else {
                  onAddOrPromoteKeyframe(idx);
                }
              }}
              draggable={Boolean(kf)}
              onDragStart={(e) => {
                if (!kf) return;
                setDraggingFrom(idx);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', String(idx));
              }}
              onDragOver={(e) => {
                if (draggingFrom !== null) {
                  e.preventDefault();
                  setDragHover(idx);
                }
              }}
              onDragLeave={() => {
                if (dragHover === idx) setDragHover(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (draggingFrom !== null && draggingFrom !== idx) {
                  onMoveKeyframe(draggingFrom, idx);
                }
                setDraggingFrom(null);
                setDragHover(null);
              }}
              onDragEnd={() => {
                setDraggingFrom(null);
                setDragHover(null);
              }}
            >
              {kf ? <div className="kf-diamond" /> : <div className="kf-dot" />}
              <span className="frame-num">{idx + 1}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};
