export interface FillerWordOccurrence {
  word: string;
  count: number;
  timestamps: number[]; // in seconds from recording start
}

export interface TelemetrySegment {
  type: 'speech' | 'pause';
  startSec: number;
  endSec: number;
  durationSec: number;
  peakRms?: number;
  avgRms?: number;
}

export interface TelemetryCueEvent {
  t: number;
  type: 'slow' | 'breathe';
  contSec: number;
}

export interface TelemetryEnvelopePoint {
  t: number;
  rms: number;
  speaking: boolean;
  cue: 'none' | 'slow' | 'breathe';
}

export interface RecordedTelemetrySession {
  source: 'esp32' | 'simulator';
  durationSec: number;
  pauseThresholdMs: number;
  totalPauses: number;
  maxContinuousSec: number;
  avgRms: number;
  peakRms: number;
  avgFloor: number;
  speakingTimeSec: number;
  silenceTimeSec: number;
  speechSegments: TelemetrySegment[];
  pauseSegments: TelemetrySegment[];
  cueEvents: TelemetryCueEvent[];
  rmsEnvelope: TelemetryEnvelopePoint[];
}

export interface AICoachingResult {
  overallScore: number;
  estimatedWpm: number;
  fillerWords: FillerWordOccurrence[];
  breathAndPauseSummary: string;
  vocalToneSummary: string;
  coachingTips: string[];
}

export interface SessionData {
  id: string;
  date: string;
  timestamp: number;
  durationSec: number;
  mode: 'free' | 'script';
  scriptTitle?: string;
  pauseCount: number;
  maxContinuousSec: number;
  inputSource?: 'esp32' | 'simulator' | 'laptop-mic';
  telemetrySession?: RecordedTelemetrySession;
  audioUrl?: string; // object URL or data URL
  audioBlob?: Blob;
  coachingResult?: AICoachingResult;
  isMockAI?: boolean;
}

export interface StoredSessionSummary {
  id: string;
  date: string;
  timestamp: number;
  durationSec: number;
  mode: 'free' | 'script';
  scriptTitle?: string;
  pauseCount: number;
  maxContinuousSec: number;
  inputSource?: 'esp32' | 'simulator' | 'laptop-mic';
  telemetrySession?: RecordedTelemetrySession;
  overallScore?: number;
  estimatedWpm?: number;
  coachingTips?: string[];
  audioDataUrl?: string; // base64 or stored in IndexedDB
  isMockAI?: boolean;
  fillerWords?: FillerWordOccurrence[];
  breathAndPauseSummary?: string;
  vocalToneSummary?: string;
}
