import type { TelemetryData, OutgoingCommand, ConnectionState } from '../types/telemetry';

export class WebSerialService {
  private port: any = null;
  private reader: any = null;
  private writer: any = null;
  private isReading = false;
  private buffer = '';
  private writeQueue: Promise<boolean> = Promise.resolve(true);
  private onTelemetryCallback: ((data: TelemetryData) => void) | null = null;
  private onStatusChangeCallback: ((status: ConnectionState, message?: string) => void) | null = null;

  constructor() {
    if (this.isSupported()) {
      (navigator as any).serial.addEventListener('disconnect', (event: any) => {
        if (event.port === this.port) {
          this.disconnect('Device physically disconnected');
        }
      });
    }
  }

  public isSupported(): boolean {
    return typeof navigator !== 'undefined' && 'serial' in navigator;
  }

  public setCallbacks(
    onTelemetry: (data: TelemetryData) => void,
    onStatusChange: (status: ConnectionState, message?: string) => void
  ) {
    this.onTelemetryCallback = onTelemetry;
    this.onStatusChangeCallback = onStatusChange;
  }

  public async connect(): Promise<boolean> {
    if (!this.isSupported()) {
      this.onStatusChangeCallback?.('disconnected', 'Web Serial API is not supported in this browser. Use Chrome or Edge.');
      return false;
    }

    try {
      this.onStatusChangeCallback?.('connecting', 'Requesting serial port...');
      // Prompt user to select ESP32-C3 port
      this.port = await (navigator as any).serial.requestPort();

      // Open at 115200 baud, 8N1
      await this.port.open({
        baudRate: 115200,
        dataBits: 8,
        stopBits: 1,
        parity: 'none',
        bufferSize: 4096,
      });

      this.onStatusChangeCallback?.('connected', 'Connected at 115200 baud (ESP32-C3)');
      this.startReading();
      return true;
    } catch (err: any) {
      console.error('Serial connection error:', err);
      const msg = err.name === 'NotFoundError' ? 'No device selected' : (err.message || 'Connection failed');
      this.onStatusChangeCallback?.('disconnected', msg);
      return false;
    }
  }

  public async disconnect(reason = 'Disconnected'): Promise<void> {
    this.isReading = false;

    if (this.reader) {
      try {
        await this.reader.cancel();
      } catch (err) {
        console.warn('Reader cancel err:', err);
      }
      try {
        this.reader.releaseLock();
      } catch (err) {
        console.warn('Reader release err:', err);
      }
      this.reader = null;
    }

    if (this.writer) {
      try {
        this.writer.releaseLock();
      } catch (err) {
        console.warn('Writer release err:', err);
      }
      this.writer = null;
    }

    if (this.port) {
      try {
        await this.port.close();
      } catch (err) {
        console.warn('Port close err:', err);
      }
      this.port = null;
    }

    this.buffer = '';
    this.onStatusChangeCallback?.('disconnected', reason);
  }

  public sendCommand(cmd: OutgoingCommand): Promise<boolean> {
    const task = this.writeQueue.then(() => this.writeCommandInternal(cmd));
    this.writeQueue = task.catch(() => false);
    return task;
  }

  private async writeCommandInternal(cmd: OutgoingCommand): Promise<boolean> {
    if (!this.port || !this.port.writable) {
      return false;
    }

    let writer: any = null;
    try {
      const payload = JSON.stringify(cmd) + '\n';
      const encoder = new TextEncoder();
      const encoded = encoder.encode(payload);

      writer = this.port.writable.getWriter();
      await writer.write(encoded);
      return true;
    } catch (err) {
      console.error('Error sending serial command:', err);
      return false;
    } finally {
      if (writer) {
        try {
          writer.releaseLock();
        } catch {}
      }
    }
  }

  private async startReading() {
    this.isReading = true;
    const decoder = new TextDecoder();

    while (this.port && this.port.readable && this.isReading) {
      try {
        this.reader = this.port.readable.getReader();

        while (this.isReading) {
          const { value, done } = await this.reader.read();
          if (done) {
            break;
          }
          if (value) {
            const chunk = decoder.decode(value, { stream: true });
            this.buffer += chunk;
            this.processBuffer();
          }
        }
      } catch (err: any) {
        if (this.isReading) {
          console.error('Serial read loop error:', err);
        }
      } finally {
        if (this.reader) {
          try {
            this.reader.releaseLock();
          } catch {}
          this.reader = null;
        }
      }
    }
  }

  private processBuffer() {
    const lines = this.buffer.split('\n');
    // Keep whatever incomplete line remains after the last \n
    this.buffer = lines.pop() || '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || !line.startsWith('{') || !line.endsWith('}')) {
        continue;
      }

      try {
        const parsed = JSON.parse(line);
        // Validate required keys from the ESP32-C3 firmware
        if (typeof parsed.rms === 'number' && typeof parsed.speaking === 'boolean') {
          const telemetry: TelemetryData = {
            ts: parsed.ts ?? Date.now(),
            cal: Boolean(parsed.cal),
            rms: Number(parsed.rms),
            floor: Number(parsed.floor ?? 85.0),
            speaking: Boolean(parsed.speaking),
            contSec: Number(parsed.contSec ?? 0),
            pauses: Number(parsed.pauses ?? 0),
            pwm: Number(parsed.pwm ?? 0),
            cue: (['none', 'slow', 'breathe'].includes(parsed.cue) ? parsed.cue : 'none') as any,
            pauseMs: typeof parsed.pauseMs === 'number' ? Number(parsed.pauseMs) : undefined,
            syllableRate:
              typeof parsed.syllableRate === 'number' ? Number(parsed.syllableRate) : undefined,
            pace: typeof parsed.pace === 'number' ? Number(parsed.pace) : undefined,
          };

          this.onTelemetryCallback?.(telemetry);
        }
      } catch (e) {
        // Line was corrupted or partial, ignore
      }
    }
  }
}
