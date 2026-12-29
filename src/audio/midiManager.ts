export interface MidiDeviceInfo {
  id: string;
  name: string;
  manufacturer: string;
}

export interface MidiCallbacks {
  onNoteOn: (note: number, velocity: number) => void;
  onNoteOff: (note: number) => void;
  onTimbreCC?: (value01: number) => void;
  onCutoffCC?: (value01: number) => void;
  onPitchBend?: (bendMinus1To1: number) => void;
  onActivity?: (label: string) => void;
  onDevicesChange?: (devices: MidiDeviceInfo[]) => void;
}

export class WebMidiController {
  private access: MIDIAccess | null = null;
  private selectedInputId: string = 'all';
  private callbacks: MidiCallbacks;

  constructor(callbacks: MidiCallbacks) {
    this.callbacks = callbacks;
  }

  public static isSupported(): boolean {
    return typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function';
  }

  public async connect(): Promise<MidiDeviceInfo[]> {
    if (!WebMidiController.isSupported()) {
      return [];
    }
    this.access = await navigator.requestMIDIAccess({ sysex: false });
    this.access.onstatechange = () => {
      this.bindInputs();
      this.callbacks.onDevicesChange?.(this.getDevices());
    };
    this.bindInputs();
    const devices = this.getDevices();
    this.callbacks.onDevicesChange?.(devices);
    return devices;
  }

  public getDevices(): MidiDeviceInfo[] {
    if (!this.access) return [];
    const list: MidiDeviceInfo[] = [];
    this.access.inputs.forEach((input) => {
      list.push({
        id: input.id,
        name: input.name || 'MIDI Input',
        manufacturer: input.manufacturer || '',
      });
    });
    return list;
  }

  public selectInput(id: string): void {
    this.selectedInputId = id;
    this.bindInputs();
  }

  private bindInputs(): void {
    if (!this.access) return;
    this.access.inputs.forEach((input) => {
      if (this.selectedInputId === 'all' || input.id === this.selectedInputId) {
        input.onmidimessage = (e) => this.handleMessage(e);
      } else {
        input.onmidimessage = null;
      }
    });
  }

  private handleMessage(event: MIDIMessageEvent): void {
    const data = event.data;
    if (!data || data.length < 2) return;
    const status = data[0] & 0xf0;
    const d1 = data[1];
    const d2 = data[2] ?? 0;

    if (status === 0x90 && d2 > 0) {
      this.callbacks.onNoteOn(d1, d2 / 127);
      this.callbacks.onActivity?.(`NOTE ${d1}`);
    } else if (status === 0x80 || (status === 0x90 && d2 === 0)) {
      this.callbacks.onNoteOff(d1);
    } else if (status === 0xb0) {
      // CC 1 (Mod Wheel), CC 10 / CC 12 (MicroFreak Timbre CC) -> Timbre
      if (d1 === 1 || d1 === 10 || d1 === 12) {
        this.callbacks.onTimbreCC?.(d2 / 127);
        this.callbacks.onActivity?.(`CC${d1} TIMBRE`);
      } else if (d1 === 23 || d1 === 74) {
        // CC 23 (MicroFreak Cutoff) or CC 74 (Standard Brightness/Cutoff)
        this.callbacks.onCutoffCC?.(d2 / 127);
        this.callbacks.onActivity?.(`CC${d1} CUTOFF`);
      }
    } else if (status === 0xe0) {
      const value14 = ((d2 << 7) | d1) - 8192;
      this.callbacks.onPitchBend?.(value14 / 8192);
      this.callbacks.onActivity?.('PITCH BEND');
    }
  }

  public disconnect(): void {
    if (!this.access) return;
    this.access.inputs.forEach((input) => {
      input.onmidimessage = null;
    });
    this.access.onstatechange = null;
    this.access = null;
  }
}
