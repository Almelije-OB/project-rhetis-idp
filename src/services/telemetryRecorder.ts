import type { TelemetryData } from '../types/telemetry';
import type {
  RecordedTelemetrySession,
  TelemetrySegment,
  TelemetryCueEvent,
  TelemetryEnvelopePoint,
} from '../types/session';

export class TelemetrySessionRecorder {
  private source: 'esp32' | 'simulator' = 'esp32';
  private pauseThresholdMs = 600;
  private startTimeMs = 0;
  private lastSampleTimeMs = 0;

  private rmsSum = 0;
  private floorSum = 0;
  private sampleCount = 0;
  private peakRms = 0;
  private maxContinuousSec = 0;

  private speakingTimeSec = 0;
  private silenceTimeSec = 0;

  private initialHwPauses: number | null = null;
  private lastHwPauses = 0;

  private currentSegment: {
    type: 'speech' | 'pause';
    startSec: number;
    rmsSum: number;
    sampleCount: number;
    peakRms: number;
  } | null = null;

  private speechSegments: TelemetrySegment[] = [];
  private pauseSegments: TelemetrySegment[] = [];
  private cueEvents: TelemetryCueEvent[] = [];
  private lastCue: 'none' | 'slow' | 'breathe' = 'none';

  private rmsEnvelope: TelemetryEnvelopePoint[] = [];
  private lastEnvelopeTimeMs = 0;

  public start(source: 'esp32' | 'simulator', pauseThresholdMs: number, initialPauses = 0) {
    this.source = source;
    this.pauseThresholdMs = pauseThresholdMs;
    this.startTimeMs = Date.now();
    this.lastSampleTimeMs = this.startTimeMs;

    this.rmsSum = 0;
    this.floorSum = 0;
    this.sampleCount = 0;
    this.peakRms = 0;
    this.maxContinuousSec = 0;
    this.speakingTimeSec = 0;
    this.silenceTimeSec = 0;

    this.initialHwPauses = initialPauses;
    this.lastHwPauses = initialPauses;

    this.currentSegment = null;
    this.speechSegments = [];
    this.pauseSegments = [];
    this.cueEvents = [];
    this.lastCue = 'none';
    this.rmsEnvelope = [];
    this.lastEnvelopeTimeMs = 0;
  }

  public pushSample(data: TelemetryData) {
    const now = Date.now();
    const elapsedSec = Math.max(0, (now - this.startTimeMs) / 1000);
    const dtSec = Math.min(0.25, Math.max(0.01, (now - this.lastSampleTimeMs) / 1000));
    this.lastSampleTimeMs = now;

    if (this.initialHwPauses === null) {
      this.initialHwPauses = data.pauses;
    }
    this.lastHwPauses = data.pauses;

    this.rmsSum += data.rms;
    this.floorSum += data.floor;
    this.sampleCount += 1;
    if (data.rms > this.peakRms) this.peakRms = data.rms;
    if (data.contSec > this.maxContinuousSec) this.maxContinuousSec = data.contSec;

    if (data.speaking) {
      this.speakingTimeSec += dtSec;
    } else {
      this.silenceTimeSec += dtSec;
    }

    // Track speech/pause segments
    const segType: 'speech' | 'pause' = data.speaking ? 'speech' : 'pause';
    if (!this.currentSegment) {
      this.currentSegment = {
        type: segType,
        startSec: elapsedSec,
        rmsSum: data.rms,
        sampleCount: 1,
        peakRms: data.rms,
      };
    } else if (this.currentSegment.type !== segType) {
      this.closeCurrentSegment(elapsedSec);
      this.currentSegment = {
        type: segType,
        startSec: elapsedSec,
        rmsSum: data.rms,
        sampleCount: 1,
        peakRms: data.rms,
      };
    } else {
      this.currentSegment.rmsSum += data.rms;
      this.currentSegment.sampleCount += 1;
      if (data.rms > this.currentSegment.peakRms) {
        this.currentSegment.peakRms = data.rms;
      }
    }

    // Track cue transitions
    if (data.cue !== this.lastCue) {
      if (data.cue === 'slow' || data.cue === 'breathe') {
        this.cueEvents.push({
          t: Math.round(elapsedSec * 10) / 10,
          type: data.cue,
          contSec: Math.round(data.contSec * 10) / 10,
        });
      }
      this.lastCue = data.cue;
    }

    // Downsample RMS envelope to ~4 Hz (every 250ms), cap at 400 points
    if (now - this.lastEnvelopeTimeMs >= 250 && this.rmsEnvelope.length < 400) {
      this.lastEnvelopeTimeMs = now;
      this.rmsEnvelope.push({
        t: Math.round(elapsedSec * 10) / 10,
        rms: Math.round(data.rms),
        speaking: data.speaking,
        cue: data.cue,
      });
    }
  }

  private closeCurrentSegment(endSec: number) {
    if (!this.currentSegment) return;
    const dur = Math.max(0, endSec - this.currentSegment.startSec);
    if (dur < 0.05) return;

    const segment: TelemetrySegment = {
      type: this.currentSegment.type,
      startSec: Math.round(this.currentSegment.startSec * 100) / 100,
      endSec: Math.round(endSec * 100) / 100,
      durationSec: Math.round(dur * 100) / 100,
      peakRms: Math.round(this.currentSegment.peakRms),
      avgRms: Math.round(this.currentSegment.rmsSum / Math.max(1, this.currentSegment.sampleCount)),
    };

    if (segment.type === 'speech') {
      this.speechSegments.push(segment);
    } else {
      this.pauseSegments.push(segment);
    }
  }

  public stop(): RecordedTelemetrySession {
    const endSec = Math.max(0.1, (Date.now() - this.startTimeMs) / 1000);
    this.closeCurrentSegment(endSec);

    const thresholdSec = this.pauseThresholdMs / 1000;
    const qualifyingPauses = this.pauseSegments.filter((p) => p.durationSec >= thresholdSec);
    const hwPausesDelta =
      this.initialHwPauses !== null ? Math.max(0, this.lastHwPauses - this.initialHwPauses) : 0;

    return {
      source: this.source,
      durationSec: Math.round(endSec * 10) / 10,
      pauseThresholdMs: this.pauseThresholdMs,
      totalPauses: Math.max(hwPausesDelta, qualifyingPauses.length),
      maxContinuousSec: Math.round(this.maxContinuousSec * 10) / 10,
      avgRms: this.sampleCount > 0 ? Math.round(this.rmsSum / this.sampleCount) : 0,
      peakRms: Math.round(this.peakRms),
      avgFloor: this.sampleCount > 0 ? Math.round(this.floorSum / this.sampleCount) : 0,
      speakingTimeSec: Math.round(this.speakingTimeSec * 10) / 10,
      silenceTimeSec: Math.round(this.silenceTimeSec * 10) / 10,
      speechSegments: this.speechSegments.slice(0, 120),
      pauseSegments: qualifyingPauses.slice(0, 120),
      cueEvents: this.cueEvents.slice(0, 60),
      rmsEnvelope: this.rmsEnvelope,
    };
  }
}
