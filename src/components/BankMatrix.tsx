import React, { useState } from 'react';
import { Copy, Download, Edit3, Shuffle, Upload } from 'lucide-react';
import { MAX_NAME_LENGTH, WavetableSlot } from '../types/wavetable';
import { MiniWaveSvg } from './MiniWaveSvg';

interface BankMatrixProps {
  slots: WavetableSlot[];
  activeSlotIndex: number;
  onSelectSlot: (idx: number) => void;
  onRenameSlot: (idx: number, newName: string) => void;
  onReorderSlots: (fromIdx: number, toIdx: number) => void;
  onDuplicateSlot: (idx: number) => void;
  onRandomizeSlot: (idx: number) => void;
  onExportSlotWav: (idx: number) => void;
  onImportWavToSlot: (idx: number, file: File) => void;
}

export const BankMatrix: React.FC<BankMatrixProps> = ({
  slots,
  activeSlotIndex,
  onSelectSlot,
  onRenameSlot,
  onReorderSlots,
  onDuplicateSlot,
  onRandomizeSlot,
  onExportSlotWav,
  onImportWavToSlot,
}) => {
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [draftName, setDraftName] = useState('');
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  const startEdit = (idx: number, currentName: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingIdx(idx);
    setDraftName(currentName);
  };

  const commitEdit = (idx: number) => {
    onRenameSlot(idx, draftName);
    setEditingIdx(null);
  };

  return (
    <div className="hw-panel">
      <div className="hw-panel-header">
        <div className="hw-panel-title">
          <span className="accent-bar" />
          16-SLOT USER BANK
        </div>
        <span
          style={{
            fontFamily: 'var(--font-mono)',
            fontSize: 9.5,
            color: 'var(--text-muted)',
          }}
          title="Drag slots to reorder, or drop a .WAV file onto any slot to import"
        >
          DRAG / DROP .WAV
        </span>
      </div>

      <div className="bank-grid">
        {slots.map((slot, idx) => {
          const isActive = idx === activeSlotIndex;
          const isEditing = editingIdx === idx;
          const isDragOver = dragOverIdx === idx;
          // Preview mid-frame (Frame 16) for rich character snapshot
          const previewWave = slot.frames[15] ?? slot.frames[0];

          return (
            <div
              key={slot.id}
              className={`slot-card ${isActive ? 'active' : ''} ${
                isDragOver ? 'drag-over' : ''
              }`}
              draggable={!isEditing}
              onClick={() => onSelectSlot(idx)}
              onDoubleClick={(e) => startEdit(idx, slot.name, e)}
              onDragStart={(e) => {
                setDragIndex(idx);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('application/x-mf-slot', String(idx));
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverIdx(idx);
              }}
              onDragLeave={() => {
                if (dragOverIdx === idx) setDragOverIdx(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                setDragOverIdx(null);
                // Check if user dropped an external .wav file onto this slot!
                const droppedFile = e.dataTransfer.files?.[0];
                if (
                  droppedFile &&
                  droppedFile.name.toLowerCase().endsWith('.wav')
                ) {
                  onImportWavToSlot(idx, droppedFile);
                  setDragIndex(null);
                  return;
                }
                if (dragIndex !== null && dragIndex !== idx) {
                  onReorderSlots(dragIndex, idx);
                }
                setDragIndex(null);
              }}
              onDragEnd={() => {
                setDragIndex(null);
                setDragOverIdx(null);
              }}
            >
              <div className="slot-top">
                <span className="slot-idx">
                  {String(idx + 1).padStart(2, '0')}
                </span>
                <div className="slot-actions">
                  <button
                    className="slot-icon-btn"
                    title="Rename slot (max 21 chars)"
                    onClick={(e) => startEdit(idx, slot.name, e)}
                  >
                    <Edit3 size={11} />
                  </button>
                  <button
                    className="slot-icon-btn"
                    title="Duplicate into next slot"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDuplicateSlot(idx);
                    }}
                  >
                    <Copy size={11} />
                  </button>
                  <button
                    className="slot-icon-btn"
                    title="Musical Randomize this slot"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRandomizeSlot(idx);
                    }}
                  >
                    <Shuffle size={11} />
                  </button>
                  <button
                    className="slot-icon-btn"
                    title="Export this slot as MicroFreak .WAV"
                    onClick={(e) => {
                      e.stopPropagation();
                      onExportSlotWav(idx);
                    }}
                  >
                    <Download size={11} />
                  </button>
                </div>
              </div>

              <MiniWaveSvg
                samples={previewWave}
                color={isActive ? '#ff6f33' : '#00d8f5'}
                height={24}
              />

              {isEditing ? (
                <div
                  style={{ display: 'flex', flexDirection: 'column', gap: 2 }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <input
                    className="slot-name-input"
                    value={draftName}
                    maxLength={MAX_NAME_LENGTH}
                    autoFocus
                    onChange={(e) =>
                      setDraftName(e.target.value.slice(0, MAX_NAME_LENGTH))
                    }
                    onBlur={() => commitEdit(idx)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitEdit(idx);
                      if (e.key === 'Escape') setEditingIdx(null);
                    }}
                  />
                  <span
                    style={{
                      fontFamily: 'var(--font-mono)',
                      fontSize: 8.5,
                      color:
                        draftName.length >= MAX_NAME_LENGTH
                          ? 'var(--mf-amber)'
                          : 'var(--text-muted)',
                      textAlign: 'right',
                    }}
                  >
                    {draftName.length}/{MAX_NAME_LENGTH}
                  </span>
                </div>
              ) : (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 4,
                  }}
                >
                  <span className="slot-name" title={`${slot.name} (${slot.name.length}/21)`}>
                    {slot.name}
                  </span>
                  <span
                    style={{
                      fontFamily: 'var(--font-mono)',
                      fontSize: 8.5,
                      color: 'var(--text-muted)',
                      flexShrink: 0,
                    }}
                  >
                    {slot.keyframes.length}KF
                  </span>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Quick WAV Import Footer Hint */}
      <div
        style={{
          padding: '6px 10px',
          borderTop: '1px solid var(--border-subtle)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: 'rgba(0,0,0,0.2)',
        }}
      >
        <span
          style={{
            fontFamily: 'var(--font-mono)',
            fontSize: 9.5,
            color: 'var(--text-muted)',
          }}
        >
          DOUBLE-CLICK TO RENAME
        </span>
        <label
          className="btn btn-sm"
          style={{ cursor: 'pointer' }}
          title="Import any .WAV file into active slot (auto resampled to 32x2048)"
        >
          <Upload size={11} /> Import .WAV
          <input
            type="file"
            accept=".wav,audio/wav"
            style={{ display: 'none' }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                onImportWavToSlot(activeSlotIndex, file);
                e.target.value = '';
              }
            }}
          />
        </label>
      </div>
    </div>
  );
};
