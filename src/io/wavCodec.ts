import JSZip from 'jszip';
import { flattenWavetable, sanitizeName } from '../dsp/dspPipeline';
import {
  CYCLES_PER_TABLE,
  ExportSettings,
  SAMPLES_PER_CYCLE,
  TOTAL_SAMPLES,
  WavetableBank,
  WavetableSlot,
} from '../types/wavetable';
import { serializeBank } from './bankStorage';

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

/**
 * Encodes a 32 x 2048 MicroFreak wavetable into a standard uncompressed mono PCM .wav
 * (16-bit or 24-bit, 44.1 kHz or 48 kHz) with exact 65,536 contiguous samples.
 */
export function encodeMicroFreakWav(
  frames: Float32Array[],
  settings: ExportSettings
): ArrayBuffer {
  const flat = flattenWavetable(frames);
  const numChannels = 1;
  const sampleRate = settings.sampleRate;
  const bitsPerSample = settings.bitDepth;
  const bytesPerSample = bitsPerSample / 8;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = TOTAL_SAMPLES * bytesPerSample;
  const fileSize = 44 + dataSize;

  const buffer = new ArrayBuffer(fileSize);
  const view = new DataView(buffer);

  // RIFF header
  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, fileSize - 8, true);
  writeAscii(view, 8, 'WAVE');

  // fmt chunk
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // AudioFormat = 1 (uncompressed PCM)
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);

  // data chunk
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  if (bitsPerSample === 16) {
    for (let i = 0; i < TOTAL_SAMPLES; i++) {
      const clamped = Math.max(-1, Math.min(1, flat[i]));
      const intVal = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
      view.setInt16(offset, Math.max(-32768, Math.min(32767, intVal)), true);
      offset += 2;
    }
  } else {
    // 24-bit signed little-endian PCM
    for (let i = 0; i < TOTAL_SAMPLES; i++) {
      const clamped = Math.max(-1, Math.min(1, flat[i]));
      const scaled =
        clamped < 0
          ? Math.round(clamped * 8388608)
          : Math.round(clamped * 8388607);
      const val = Math.max(-8388608, Math.min(8388607, scaled));
      view.setUint8(offset, val & 0xff);
      view.setUint8(offset + 1, (val >> 8) & 0xff);
      view.setUint8(offset + 2, (val >> 16) & 0xff);
      offset += 3;
    }
  }

  return buffer;
}

/**
 * Decodes a standard uncompressed 16-bit, 24-bit, or 32-bit float WAV file into mono Float32Array.
 */
export function decodeWavBuffer(arrayBuffer: ArrayBuffer): Float32Array {
  const view = new DataView(arrayBuffer);
  if (
    view.byteLength < 44 ||
    String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3)) !== 'RIFF'
  ) {
    throw new Error('Invalid WAV header (missing RIFF signature).');
  }

  let audioFormat = 1;
  let numChannels = 1;
  let bitsPerSample = 16;
  let dataOffset = -1;
  let dataSize = 0;

  let offset = 12;
  while (offset + 8 <= view.byteLength) {
    const id = String.fromCharCode(
      view.getUint8(offset),
      view.getUint8(offset + 1),
      view.getUint8(offset + 2),
      view.getUint8(offset + 3)
    );
    const size = view.getUint32(offset + 4, true);
    if (id === 'fmt ') {
      audioFormat = view.getUint16(offset + 8, true);
      numChannels = view.getUint16(offset + 10, true);
      bitsPerSample = view.getUint16(offset + 22, true);
    } else if (id === 'data') {
      dataOffset = offset + 8;
      dataSize = Math.min(size, view.byteLength - dataOffset);
      break;
    }
    offset += 8 + size + (size % 2);
  }

  if (dataOffset < 0 || dataSize <= 0) {
    throw new Error('WAV file contains no audio data chunk.');
  }

  const bytesPerSample = bitsPerSample / 8;
  const frameCount = Math.floor(dataSize / (bytesPerSample * numChannels));
  const mono = new Float32Array(frameCount);

  let pos = dataOffset;
  for (let i = 0; i < frameCount; i++) {
    let sum = 0;
    for (let ch = 0; ch < numChannels; ch++) {
      let s = 0;
      if (audioFormat === 3 && bitsPerSample === 32) {
        s = view.getFloat32(pos, true);
      } else if (bitsPerSample === 16) {
        s = view.getInt16(pos, true) / 32768;
      } else if (bitsPerSample === 24) {
        const b0 = view.getUint8(pos);
        const b1 = view.getUint8(pos + 1);
        const b2 = view.getUint8(pos + 2);
        let val = b0 | (b1 << 8) | (b2 << 16);
        if (val & 0x800000) val |= ~0xffffff;
        s = val / 8388608;
      } else if (bitsPerSample === 32 && audioFormat === 1) {
        s = view.getInt32(pos, true) / 2147483648;
      } else {
        throw new Error(`Unsupported WAV format (${audioFormat} / ${bitsPerSample}-bit).`);
      }
      sum += s;
      pos += bytesPerSample;
    }
    mono[i] = sum / numChannels;
  }
  return mono;
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2500);
}

export function formatSlotFilename(slotIndex: number, name: string): string {
  const num = String(slotIndex + 1).padStart(2, '0');
  const safe = sanitizeName(name, `Slot_${num}`).replace(/\s+/g, '_');
  return `${num}_${safe}.wav`;
}

export function downloadSlotWav(
  slot: WavetableSlot,
  slotIndex: number,
  settings: ExportSettings
): void {
  const wavBuffer = encodeMicroFreakWav(slot.frames, settings);
  const blob = new Blob([wavBuffer], { type: 'audio/wav' });
  triggerDownload(blob, formatSlotFilename(slotIndex, slot.name));
}

export async function downloadBankZip(
  bank: WavetableBank,
  settings: ExportSettings
): Promise<void> {
  const zip = new JSZip();
  const safeBank = sanitizeName(bank.name, 'Wave32_Bank').replace(/\s+/g, '_');
  const folder = zip.folder(safeBank) ?? zip;

  bank.slots.forEach((slot, idx) => {
    const wav = encodeMicroFreakWav(slot.frames, settings);
    folder.file(formatSlotFilename(idx, slot.name), wav);
  });

  const manifest = [
    `Wave32 — Unofficial Wavetable Editor for MicroFreak`,
    `====================================================`,
    `Bank Name:    ${bank.name}`,
    `Geometry:     ${CYCLES_PER_TABLE} cycles x ${SAMPLES_PER_CYCLE} samples = ${TOTAL_SAMPLES} samples`,
    `Format:       Uncompressed Mono PCM WAV (${settings.bitDepth}-bit / ${settings.sampleRate} Hz)`,
    `DSP:          DC-offset removed, phase-locked zero-crossing aligned`,
    ``,
    `Arturia MIDI Control Center Import:`,
    `1. Connect hardware via USB and open Arturia MIDI Control Center.`,
    `2. Open the "Wavetables" tab in MCC.`,
    `3. Drag any .wav file from this archive straight onto Slots 1-16.`,
    ``,
    `Slot Map:`,
    ...bank.slots.map(
      (s, i) => `  ${String(i + 1).padStart(2, '0')}. ${s.name.padEnd(21, ' ')} [${s.interpolation.toUpperCase()} / ${s.normalization.toUpperCase()}]`
    ),
  ].join('\n');

  folder.file('README_MCC_IMPORT.txt', manifest);
  folder.file(`${safeBank}.wave32.json`, JSON.stringify(serializeBank(bank), null, 2));

  const content = await zip.generateAsync({ type: 'blob' });
  triggerDownload(content, `${safeBank}_Wave32_16x.zip`);
}

export function downloadBankJson(bank: WavetableBank): void {
  const safeBank = sanitizeName(bank.name, 'Wave32_Bank').replace(/\s+/g, '_');
  const json = JSON.stringify(serializeBank(bank), null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  triggerDownload(blob, `${safeBank}.wave32.json`);
}
