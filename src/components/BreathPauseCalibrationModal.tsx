import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useHardware } from '../context/HardwareContext';
import {
  X,
  Wind,
  Play,
  Square,
  RotateCcw,
  Check,
  Activity,
  Usb,
  AlertCircle,
} from 'lucide-react';

interface BreathPauseCalibrationModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const TEST_PARAGRAPH =
  'Clear communication begins with a steady, unhurried breath. When you reach the end of a thought, pause naturally before beginning the next sentence. Notice how a brief silence gives your audience space to absorb your words.';

type CalibrationPhase = 'idle' | 'recording' | 'result';

export const BreathPauseCalibrationModal: React.FC<BreathPauseCalibrationModalProps> = ({
  isOpen,
  onClose,
}) => {
  const {
    connectionState,
    telemetry,
    config,
    connectSerial,
    toggleSimulator,
    setPauseThresholdMs,
    resetPauseThreshold,
    subscribeTelemetry,
  } = useHardware();

  const [phase, setPhase] = useState<CalibrationPhase>('idle');
  const [detectedGapsMs, setDetectedGapsMs] = useState<number[]>([]);
  const [hasSeenSpeech, setHasSeenSpeech] = useState(false);
  const [appliedSuccess, setAppliedSuccess] = useState(false);

  const hasSeenSpeechRef = useRef(false);
  const lastSpeakingRef = useRef(false);
  const silenceStartMsRef = useRef<number | null>(null);

  // Reset modal state whenever opened
  useEffect(() => {
    if (isOpen) {
      setPhase('idle');
      setDetectedGapsMs([]);
      setHasSeenSpeech(false);
      setAppliedSuccess(false);
      hasSeenSpeechRef.current = false;
      lastSpeakingRef.current = false;
      silenceStartMsRef.current = null;
    }
  }, [isOpen]);

  // Subscribe to raw 20 Hz telemetry while recording the calibration passage
  useEffect(() => {
    if (!isOpen || phase !== 'recording') return;

    hasSeenSpeechRef.current = false;
    lastSpeakingRef.current = false;
    silenceStartMsRef.current = null;

    const unsubscribe = subscribeTelemetry((data) => {
      const now = Date.now();

      if (data.speaking) {
        if (!hasSeenSpeechRef.current) {
          hasSeenSpeechRef.current = true;
          setHasSeenSpeech(true);
        } else if (!lastSpeakingRef.current && silenceStartMsRef.current !== null) {
          // Transition false -> true: silence gap just ended
          const gapMs = now - silenceStartMsRef.current;
          if (gapMs >= 150 && gapMs <= 3000) {
            setDetectedGapsMs((prev) => [...prev, Math.round(gapMs)]);
          }
          silenceStartMsRef.current = null;
        }
      } else {
        // Not speaking
        if (hasSeenSpeechRef.current && lastSpeakingRef.current) {
          // Transition true -> false: silence gap started
          silenceStartMsRef.current = now;
        }
      }

      lastSpeakingRef.current = data.speaking;
    });

    return unsubscribe;
  }, [isOpen, phase, subscribeTelemetry]);

  const stats = useMemo(() => {
    if (detectedGapsMs.length === 0) {
      return null;
    }
    const sorted = [...detectedGapsMs].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    const medianMs =
      sorted.length % 2 === 0
        ? Math.round((sorted[mid - 1] + sorted[mid]) / 2)
        : sorted[mid];
    const avgMs = Math.round(
      detectedGapsMs.reduce((acc, v) => acc + v, 0) / detectedGapsMs.length
    );

    // Personalized threshold: 75% of speaker's median natural phrase pause, clamped [350ms, 1200ms]
    const rawRec = Math.round((medianMs * 0.75) / 10) * 10;
    const recommendedMs = Math.min(1200, Math.max(350, rawRec));

    return {
      medianMs,
      avgMs,
      recommendedMs,
    };
  }, [detectedGapsMs]);

  if (!isOpen) return null;

  const isHardwareReady = connectionState === 'connected' || connectionState === 'simulator';
  const vadThreshold = Math.max(100, telemetry.floor * config.vadMult);

  const handleStartReading = () => {
    setDetectedGapsMs([]);
    setHasSeenSpeech(false);
    setAppliedSuccess(false);
    setPhase('recording');
  };

  const handleFinishReading = () => {
    // Include an active trailing gap if user paused cleanly at the end >= 200ms
    if (hasSeenSpeechRef.current && !lastSpeakingRef.current && silenceStartMsRef.current !== null) {
      const trailingGap = Date.now() - silenceStartMsRef.current;
      if (trailingGap >= 200 && trailingGap <= 2500) {
        setDetectedGapsMs((prev) => [...prev, Math.round(trailingGap)]);
      }
    }
    setPhase('result');
  };

  const handleApplyThreshold = async () => {
    if (!stats) return;
    await setPauseThresholdMs(stats.recommendedMs);
    setAppliedSuccess(true);
    setTimeout(() => {
      onClose();
    }, 650);
  };

  const handleResetDefault = async () => {
    await resetPauseThreshold();
    setAppliedSuccess(true);
    setTimeout(() => {
      onClose();
    }, 550);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in">
      <div className="bg-dark-900 border border-slate-800 rounded-2xl w-full max-w-2xl overflow-hidden shadow-2xl p-6 space-y-5">
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
              <Wind className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-100">
                Calibrate Personalized Breath Pause
              </h2>
              <p className="text-xs text-slate-400">
                Current threshold:{' '}
                <span className="font-mono text-emerald-300">
                  &gt;= {(config.pauseThresholdMs / 1000).toFixed(2)}s ({config.pauseThresholdMs} ms)
                </span>
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Disconnected Warning */}
        {!isHardwareReady && (
          <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-amber-200">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-amber-400 flex-shrink-0" />
              <span>
                Connect your ESP32-C3 microphone via USB-C (or enable the Simulator) to measure live speaking gaps.
              </span>
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              <button
                onClick={() => connectSerial()}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold transition-colors"
              >
                <Usb className="w-3.5 h-3.5" />
                Connect ESP32
              </button>
              <button
                onClick={() => toggleSimulator(true)}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors"
              >
                Simulator
              </button>
            </div>
          </div>
        )}

        {/* Standardized Test Passage */}
        <div className="p-5 rounded-xl bg-dark-950 border border-slate-800/90 space-y-2.5">
          <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-wider text-slate-400">
            <span>Standardized Test Passage — Read Aloud at Natural Pace</span>
            <span className="text-cyan-400">
              {connectionState === 'connected'
                ? 'ESP32-C3 Mic'
                : connectionState === 'simulator'
                ? 'Demo Simulator'
                : 'Offline'}
            </span>
          </div>
          <p className="text-base md:text-lg leading-relaxed text-slate-100 font-normal">
            "{TEST_PARAGRAPH}"
          </p>
        </div>

        {/* Live Telemetry & Recording Status */}
        {phase === 'recording' && (
          <div className="p-4 rounded-xl bg-emerald-950/20 border border-emerald-500/30 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <span
                  className={`w-2.5 h-2.5 rounded-full ${
                    telemetry.speaking ? 'bg-emerald-400 animate-pulse' : 'bg-cyan-400'
                  }`}
                />
                <span className="font-semibold text-slate-200">
                  {telemetry.speaking
                    ? 'Speech Detected — Reading...'
                    : hasSeenSpeech
                    ? 'Pause / Silence Gap Detected...'
                    : 'Waiting for you to begin speaking...'}
                </span>
              </div>
              <span className="font-mono text-slate-400 text-[11px]">
                {telemetry.rms.toFixed(0)} RMS (Floor {telemetry.floor.toFixed(0)})
              </span>
            </div>

            {/* Live RMS Meter */}
            <div className="w-full h-2 bg-slate-900 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-75 ${
                  telemetry.speaking ? 'bg-emerald-400' : 'bg-cyan-500/60'
                }`}
                style={{
                  width: `${Math.min(100, (telemetry.rms / (vadThreshold * 1.8)) * 100)}%`,
                }}
              />
            </div>

            {/* Detected Pause Chips */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-[11px] text-slate-400">
                Measured pauses ({detectedGapsMs.length}):
              </span>
              {detectedGapsMs.length === 0 ? (
                <span className="text-[11px] text-slate-500 italic">
                  Pause briefly at commas & periods as you read...
                </span>
              ) : (
                detectedGapsMs.map((ms, idx) => (
                  <span
                    key={idx}
                    className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-mono text-[11px]"
                  >
                    {(ms / 1000).toFixed(2)}s
                  </span>
                ))
              )}
            </div>
          </div>
        )}

        {/* Result Summary */}
        {phase === 'result' && (
          <div className="p-4 rounded-xl bg-dark-950 border border-slate-800 space-y-3">
            {stats ? (
              <>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <span className="text-xs text-slate-400 block">
                      Recommended Breath Pause Threshold
                    </span>
                    <div className="flex items-baseline gap-2 mt-0.5">
                      <span className="text-3xl font-extrabold font-mono text-emerald-400">
                        {(stats.recommendedMs / 1000).toFixed(2)}s
                      </span>
                      <span className="text-xs font-mono text-slate-400">
                        ({stats.recommendedMs} ms)
                      </span>
                    </div>
                  </div>
                  <div className="text-xs text-slate-400 font-mono space-y-0.5 sm:text-right">
                    <div>Gaps measured: {detectedGapsMs.length}</div>
                    <div>Median pause: {(stats.medianMs / 1000).toFixed(2)}s</div>
                    <div>Average pause: {(stats.avgMs / 1000).toFixed(2)}s</div>
                  </div>
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Calibrated from your natural phrasing gaps (clamped safely between 0.35s and 1.20s) so genuine breath pauses register cleanly while micro-breaks inside words are ignored.
                </p>
              </>
            ) : (
              <div className="text-xs text-amber-300 flex items-center gap-2">
                <Activity className="w-4 h-4 flex-shrink-0" />
                <span>
                  No silence gaps between phrases were captured. Try reading the full passage with a clear brief pause at each period, or check your Ambient Floor level.
                </span>
              </div>
            )}
          </div>
        )}

        {/* Footer Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-800">
          <button
            onClick={handleResetDefault}
            disabled={phase === 'recording'}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium border border-slate-800 text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 transition-colors disabled:opacity-40"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset to 0.6s Default
          </button>

          <div className="flex items-center gap-2.5">
            {phase === 'idle' && (
              <button
                onClick={handleStartReading}
                disabled={!isHardwareReady}
                className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold bg-gradient-to-r from-emerald-500 to-cyan-500 hover:from-emerald-400 hover:to-cyan-400 text-slate-950 shadow-lg shadow-emerald-500/20 disabled:opacity-40 transition-all"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Start Calibration Reading
              </button>
            )}

            {phase === 'recording' && (
              <>
                <button
                  onClick={() => setPhase('idle')}
                  className="px-4 py-2.5 rounded-xl text-xs font-medium border border-slate-700 text-slate-300 hover:bg-slate-800 transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={handleFinishReading}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-600/25 transition-all"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  Finish & Calculate
                </button>
              </>
            )}

            {phase === 'result' && (
              <>
                <button
                  onClick={handleStartReading}
                  className="px-4 py-2.5 rounded-xl text-xs font-medium border border-slate-700 text-slate-300 hover:bg-slate-800 transition-colors"
                >
                  Try Again
                </button>
                {stats && (
                  <button
                    onClick={handleApplyThreshold}
                    className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-lg shadow-emerald-500/20 transition-all"
                  >
                    <Check className="w-3.5 h-3.5" />
                    {appliedSuccess ? 'Applied to ESP32!' : 'Apply & Send to ESP32'}
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
