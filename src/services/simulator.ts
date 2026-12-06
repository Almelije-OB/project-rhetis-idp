import type { TelemetryData, HardwareConfig, OutgoingCommand } from '../types/telemetry';

export class ESP32Simulator {
  private intervalId: number | null = null;
  private onTelemetryCallback: ((data: TelemetryData) => void) | null = null;

  private config: HardwareConfig = {
    maxSpeechSec: 15,
    pwmPct: 100,
    vadMult: 2.5,
    pauseThresholdMs: 600,
    fastSyllableRate: 4.8,
  };

  private state = {
    ts: Date.now(),
    cal: false,
    calStartTime: 0,
    calDurationSec: 15.0,
    floor: 320.0,
    rms: 320.0,
    speaking: false,
    contSec: 0,
    pauses: 0,
    pwm: 0,
    cue: 'none' as 'none' | 'slow' | 'breathe',
    syllableRate: 0,
    pace: 0,
    forcedCueUntil: 0,
    pauseDurationSec: 0,
  };

  // Simulation speaking pattern cycle
  private phraseTargetSec = 6;
  private pauseTargetSec = 0.85;
  private currentPhraseElapsedSec = 0;
  private isSimulatedPause = false;
  private pauseCountedForCurrentGap = false;
  private isFastBurstPhrase = false;
  private fastBurstElapsedSec = 0;
  private lastSlowCueAt = 0;
  private slowHoldUntil = 0;

  constructor(callback?: (data: TelemetryData) => void) {
    if (callback) {
      this.onTelemetryCallback = callback;
    }
  }

  public setCallback(callback: (data: TelemetryData) => void) {
    this.onTelemetryCallback = callback;
  }

  public start() {
    if (this.intervalId) return;

    this.state.ts = Date.now();
    this.phraseTargetSec = 4 + Math.random() * 6; // 4 to 10 seconds
    this.isFastBurstPhrase = Math.random() > 0.65;

    // 20 Hz = 50ms interval
    this.intervalId = window.setInterval(() => {
      this.tick(0.05);
    }, 50);
  }

  public stop() {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }

  public sendCommand(cmd: OutgoingCommand) {
    const now = Date.now();
    switch (cmd.cmd) {
      case 'calibrate_15s': {
        this.state.cal = true;
        this.state.calStartTime = now;
        this.state.calDurationSec = 15.0;
        break;
      }
      case 'calibrate': {
        this.state.cal = true;
        this.state.calStartTime = now;
        this.state.calDurationSec = cmd.durationMs ? Math.max(1, cmd.durationMs / 1000) : 15.0;
        break;
      }
      case 'set_floor': {
        this.state.cal = false;
        this.state.floor = Math.min(5000, Math.max(100, Math.round(cmd.val)));
        break;
      }
      case 'set_pause_ms': {
        this.config.pauseThresholdMs = Math.min(1200, Math.max(350, Math.round(cmd.val)));
        break;
      }
      case 'reset': {
        this.state.contSec = 0;
        this.state.pauses = 0;
        this.state.cue = 'none';
        this.state.pwm = 0;
        this.state.syllableRate = 0;
        this.state.pace = 0;
        this.currentPhraseElapsedSec = 0;
        this.isSimulatedPause = false;
        this.pauseCountedForCurrentGap = false;
        this.fastBurstElapsedSec = 0;
        this.lastSlowCueAt = 0;
        this.slowHoldUntil = 0;
        break;
      }
      case 'cue': {
        this.state.cue = cmd.type;
        this.state.pwm = this.config.pwmPct;
        const durationMs = cmd.type === 'slow' ? 300 : 660;
        this.state.forcedCueUntil = now + durationMs;
        if (cmd.type === 'slow') {
          this.lastSlowCueAt = now;
          this.slowHoldUntil = now + 1200;
        }
        break;
      }
      case 'config': {
        this.config = {
          ...this.config,
          maxSpeechSec: cmd.maxSpeechSec,
          pwmPct: cmd.pwmPct,
          vadMult: cmd.vadMult,
          fastSyllableRate: cmd.fastSyllableRate ?? this.config.fastSyllableRate,
        };
        break;
      }
    }
  }

  private tick(dt: number) {
    const now = Date.now();
    this.state.ts = now;

    // 1. Handle Calibration mode (15 seconds default)
    if (this.state.cal) {
      const elapsedCal = (now - this.state.calStartTime) / 1000;
      if (elapsedCal >= this.state.calDurationSec) {
        this.state.cal = false;
        this.state.floor = Math.round(260 + Math.random() * 160); // 260 - 420 RMS
      } else {
        this.state.speaking = false;
        this.state.syllableRate = 0;
        this.state.pace = 0;
        this.state.rms = Math.round(this.state.floor + (Math.random() * 24 - 12));
        this.emit();
        return;
      }
    }

    const pauseThreshSec = this.config.pauseThresholdMs / 1000;

    // 2. Simulate Natural Voice Activity, Syllable Pace & Breathing Rhythm
    if (this.isSimulatedPause) {
      this.state.pauseDurationSec += dt;
      this.state.speaking = false;
      this.state.syllableRate = 0;
      this.state.pace = 0;
      this.fastBurstElapsedSec = 0;
      this.state.rms = Math.max(50, Math.round(this.state.floor + (Math.random() * 20 - 10)));

      if (!this.pauseCountedForCurrentGap && this.state.pauseDurationSec >= pauseThreshSec) {
        this.state.pauses += 1;
        this.state.contSec = 0;
        this.pauseCountedForCurrentGap = true;
      }

      if (this.state.pauseDurationSec >= this.pauseTargetSec) {
        this.isSimulatedPause = false;
        this.state.pauseDurationSec = 0;
        this.pauseCountedForCurrentGap = false;
        this.currentPhraseElapsedSec = 0;
        this.isFastBurstPhrase = Math.random() > 0.65;
        this.phraseTargetSec =
          Math.random() > 0.78
            ? this.config.maxSpeechSec + 1.5
            : 3.5 + Math.random() * (this.config.maxSpeechSec * 0.55);
      }
    } else {
      // User is speaking
      this.currentPhraseElapsedSec += dt;
      this.state.speaking = true;
      this.state.contSec = Math.round((this.state.contSec + dt) * 100) / 100;

      // Simulate syllable rate: normal 2.8-4.0 syl/s, fast burst 5.0-5.6 syl/s
      if (this.state.contSec >= 1.0) {
        const baseRate = this.isFastBurstPhrase && this.state.contSec >= 1.5 ? 5.2 : 3.4;
        const jitter = Math.sin(this.state.contSec * 3.1) * 0.35;
        this.state.syllableRate = Math.round((baseRate + jitter) * 10) / 10;
        this.state.pace = Math.round(this.state.syllableRate * 40);

        if (this.state.syllableRate >= this.config.fastSyllableRate && this.state.contSec >= 1.5) {
          this.fastBurstElapsedSec += dt;
        } else {
          this.fastBurstElapsedSec = Math.max(0, this.fastBurstElapsedSec - dt * 2);
        }
      } else {
        this.state.syllableRate = 0;
        this.state.pace = 0;
        this.fastBurstElapsedSec = 0;
      }

      const threshold = this.state.floor * this.config.vadMult;
      const speechFluctuation =
        Math.sin(this.state.contSec * 4) * 180 + Math.sin(this.state.contSec * 9) * 110;
      this.state.rms = Math.max(
        threshold + 80,
        Math.round(threshold + 350 + speechFluctuation + (Math.random() * 60 - 30))
      );

      if (this.currentPhraseElapsedSec >= this.phraseTargetSec) {
        this.isSimulatedPause = true;
        this.state.pauseDurationSec = 0;
        this.pauseCountedForCurrentGap = false;
        this.pauseTargetSec = 0.45 + Math.random() * 0.7;
      }
    }

    // 3. Determine Cues and Full Motor PWM (no 0.7x scaling)
    if (now < this.state.forcedCueUntil) {
      this.state.pwm = this.config.pwmPct;
    } else if (this.state.contSec >= this.config.maxSpeechSec) {
      this.state.cue = 'breathe';
      this.state.pwm = this.config.pwmPct;
    } else if (
      this.fastBurstElapsedSec >= 2.0 &&
      now - this.lastSlowCueAt >= 4000
    ) {
      this.state.cue = 'slow';
      this.state.pwm = this.config.pwmPct;
      this.lastSlowCueAt = now;
      this.slowHoldUntil = now + 1200;
      this.state.forcedCueUntil = now + 300;
      this.fastBurstElapsedSec = 0;
    } else if (now < this.slowHoldUntil) {
      this.state.cue = 'slow';
      this.state.pwm = 0;
    } else if (this.state.contSec >= this.config.maxSpeechSec * 0.75) {
      this.state.cue = 'slow';
      this.state.pwm = this.config.pwmPct;
    } else {
      this.state.cue = 'none';
      this.state.pwm = 0;
    }

    this.emit();
  }

  private emit() {
    if (this.onTelemetryCallback) {
      const {
        calDurationSec: _calDur,
        forcedCueUntil: _fcu,
        pauseDurationSec: _pds,
        ...telemetryPayload
      } = this.state;
      this.onTelemetryCallback({
        ...telemetryPayload,
        pauseMs: this.config.pauseThresholdMs,
      });
    }
  }

  public getConfig(): HardwareConfig {
    return { ...this.config };
  }
}
