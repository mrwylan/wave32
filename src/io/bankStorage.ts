import { sanitizeName } from '../dsp/dspPipeline';
import { buildWavetableFrames } from '../dsp/interpolator';
import {
  SAMPLES_PER_CYCLE,
  SLOTS_PER_BANK,
  SerializedBank,
  WavetableBank,
  WavetableSlot,
} from '../types/wavetable';

const DB_NAME = 'Wave32BankStorageDB';
const DB_VERSION = 1;
const STORE_NAME = 'banks';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function serializeBank(bank: WavetableBank): SerializedBank {
  return {
    version: 1,
    id: bank.id,
    name: sanitizeName(bank.name),
    createdAt: bank.createdAt,
    updatedAt: bank.updatedAt,
    slots: bank.slots.map((slot) => ({
      id: slot.id,
      name: sanitizeName(slot.name),
      interpolation: slot.interpolation,
      normalization: slot.normalization,
      evolutionStyle: slot.evolutionStyle,
      keyframes: slot.keyframes.map((kf) => ({
        frameIndex: kf.frameIndex,
        label: kf.label,
        waveId: kf.waveId,
        samples: Array.from(kf.samples),
      })),
    })),
  };
}

export function deserializeBank(raw: SerializedBank): WavetableBank {
  if (!raw || !Array.isArray(raw.slots) || raw.slots.length === 0) {
    throw new Error('Invalid bank JSON structure.');
  }

  const slots: WavetableSlot[] = [];
  for (let i = 0; i < SLOTS_PER_BANK; i++) {
    const src = raw.slots[i] ?? raw.slots[0];
    const keyframes = src.keyframes.map((kf) => {
      const arr = new Float32Array(SAMPLES_PER_CYCLE);
      for (let j = 0; j < Math.min(SAMPLES_PER_CYCLE, kf.samples.length); j++) {
        arr[j] = kf.samples[j];
      }
      return {
        frameIndex: Math.max(0, Math.min(31, Math.round(kf.frameIndex))),
        label: kf.label || 'Keyframe',
        waveId: kf.waveId,
        samples: arr,
      };
    });
    const interpolation = src.interpolation ?? 'spectral';
    const normalization = src.normalization ?? 'rms';
    slots.push({
      id: src.id || `slot-${i + 1}`,
      name: sanitizeName(src.name || `Slot ${i + 1}`),
      interpolation,
      normalization,
      evolutionStyle: src.evolutionStyle,
      keyframes,
      frames: buildWavetableFrames(keyframes, interpolation, normalization),
    });
  }

  return {
    id: raw.id || `bank-${Date.now()}`,
    name: sanitizeName(raw.name || 'Imported Bank'),
    createdAt: raw.createdAt || Date.now(),
    updatedAt: raw.updatedAt || Date.now(),
    slots,
  };
}

export async function saveBankToDb(bank: WavetableBank): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openDb();
  const payload = serializeBank(bank);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(payload);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadAllBanksFromDb(): Promise<WavetableBank[]> {
  if (typeof indexedDB === 'undefined') return [];
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => {
      const records = (req.result as SerializedBank[]) || [];
      const banks: WavetableBank[] = [];
      for (const rec of records) {
        try {
          banks.push(deserializeBank(rec));
        } catch {
          // Skip corrupted legacy records safely
        }
      }
      banks.sort((a, b) => b.updatedAt - a.updatedAt);
      resolve(banks);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function deleteBankFromDb(bankId: string): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(bankId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
