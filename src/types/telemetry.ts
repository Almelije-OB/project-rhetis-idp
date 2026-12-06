export interface TelemetryData {
  ts: number;
  cal: boolean;
  rms: number;
  floor: number;
  speaking: boolean;
  contSec: number;
  pauses: number;
  pwm: number;
  cue: 'none' | 'slow' | 'breathe';
  pauseMs?: number;
  syllableRate?: number;
  pace?: number;
}

export interface HardwareConfig {
  maxSpeechSec: number;     // 8 to 30 seconds
  pwmPct: number;           // 40% to 100% (default 100%)
  vadMult: number;          // 1.5 to 5.0
  pauseThresholdMs: number; // 350 to 1200 ms (default 600)
  fastSyllableRate: number; // 3.5 to 6.5 peaks/sec (default 4.8)
}

export type OutgoingCommand =
  | { cmd: 'calibrate'; durationMs?: number }
  | { cmd: 'calibrate_15s' }
  | { cmd: 'reset' }
  | { cmd: 'cue'; type: 'slow' | 'breathe' }
  | {
      cmd: 'config';
      maxSpeechSec: number;
      pwmPct: number;
      vadMult: number;
      fastSyllableRate?: number;
    }
  | { cmd: 'set_floor'; val: number }
  | { cmd: 'set_pause_ms'; val: number };

export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'simulator';

export interface SerialPortInfo {
  usbVendorId?: number;
  usbProductId?: number;
}
