import React, { useState, useEffect, useRef } from 'react';
import { useHardware } from '../context/HardwareContext';
import { RmsAudioWaveform } from './RmsAudioWaveform';
import { BreathPauseCalibrationModal } from './BreathPauseCalibrationModal';
import { AudioRecorderService } from '../services/audioRecorder';
import { TelemetrySessionRecorder } from '../services/telemetryRecorder';
import { GeminiAudioCoachService } from '../services/gemini';
import { StorageService } from '../services/storage';
import type { UserSettings } from '../services/storage';
import type { SessionData, StoredSessionSummary, RecordedTelemetrySession } from '../types/session';
import {
  Mic,
  Square,
  RotateCcw,
  Wind,
  Flame,
  Activity,
  Sliders,
  Loader2,
  Cpu,
  AlertCircle,
} from 'lucide-react';

interface FreeSpeakModeProps {
  onSessionComplete: (session: SessionData) => void;
  userSettings: UserSettings;
  onUpdateSettings: (partial: Partial<UserSettings>) => void;
}

const formatPauseBadgeSec = (ms: number) => {
  const sec = ms / 1000;
  return ms % 100 === 0 ? sec.toFixed(1) : sec.toFixed(2);
};

export const FreeSpeakMode: React.FC<FreeSpeakModeProps> = ({
  onSessionComplete,
  userSettings,
  onUpdateSettings,
}) => {
  const {
    connectionState,
    telemetry,
    config,
    resetSessionCounters,
    startCalibration,
    setManualFloor,
    resetPauseThreshold,
    isCalibrating,
    calCountdown,
    triggerCue,
    connectSerial,
    toggleSimulator,
    subscribeTelemetry,
  } = useHardware();

  const [isRecording, setIsRecording] = useState(false);
  const [sessionDuration, setSessionDuration] = useState(0);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisStatus, setAnalysisStatus] = useState('');
  const [maxContinuousRun, setMaxContinuousRun] = useState(0);
  const [isPauseCalOpen, setIsPauseCalOpen] = useState(false);
  const [inlineNotice, setInlineNotice] = useState<string | null>(null);

  // Manual floor draft state so typing digits doesn't jump mid-entry
  const [floorDraft, setFloorDraft] = useState<string>(() =>
    String(Math.round(telemetry.floor || 300))
  );
  const isEditingFloorRef = useRef(false);

  const recorderRef = useRef<AudioRecorderService | null>(null);
  const telemetryRecorderRef = useRef<TelemetrySessionRecorder | null>(null);
  const telemetryUnsubRef = useRef<(() => void) | null>(null);
  const activeSourceRef = useRef<'esp32' | 'simulator' | 'laptop-mic'>('esp32');
  const sessionTimerRef = useRef<number | null>(null);
  const sessionStartRef = useRef<number>(0);
  const initialPausesRef = useRef<number>(0);

  // Sync draft floor from incoming telemetry when user is not actively typing
  useEffect(() => {
    if (!isEditingFloorRef.current) {
      setFloorDraft(String(Math.round(telemetry.floor)));
    }
  }, [telemetry.floor]);

  // Clear inline notice once hardware connects or fallback is enabled
  useEffect(() => {
    if (connectionState !== 'disconnected' || userSettings.useLaptopMicFallback) {
      setInlineNotice(null);
    }
  }, [connectionState, userSettings.useLaptopMicFallback]);

  // Track max continuous run during session
  useEffect(() => {
    if (isRecording && telemetry.contSec > maxContinuousRun) {
      setMaxContinuousRun(telemetry.contSec);
    }
  }, [telemetry.contSec, isRecording, maxContinuousRun]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (telemetryUnsubRef.current) {
        telemetryUnsubRef.current();
        telemetryUnsubRef.current = null;
      }
      if (sessionTimerRef.current) {
        clearInterval(sessionTimerRef.current);
      }
    };
  }, []);

  const handleFloorSliderChange = (val: number) => {
    setFloorDraft(String(val));
    setManualFloor(val);
  };

  const handleFloorInputChange = (raw: string) => {
    setFloorDraft(raw);
    const parsed = Number(raw);
    if (!Number.isNaN(parsed) && parsed >= 100 && parsed <= 5000) {
      setManualFloor(parsed);
    }
  };

  const handleFloorInputBlur = () => {
    isEditingFloorRef.current = false;
    const parsed = Number(floorDraft);
    if (Number.isNaN(parsed) || floorDraft.trim() === '') {
      setFloorDraft(String(Math.round(telemetry.floor)));
      return;
    }
    const clamped = Math.min(5000, Math.max(100, Math.round(parsed)));
    setFloorDraft(String(clamped));
    setManualFloor(clamped);
  };

  const isHardwareOrSim = connectionState === 'connected' || connectionState === 'simulator';

  const handleStartSession = async () => {
    setInlineNotice(null);

    if (!isHardwareOrSim && !userSettings.useLaptopMicFallback) {
      setInlineNotice(
        'No ESP32-C3 connected. Connect via USB-C, enable the Demo Simulator, or turn on "Use Laptop Mic (No Hardware)" to start.'
      );
      return;
    }

    if (isHardwareOrSim) {
      // ESP32-C3 / Simulator telemetry-driven session (NO getUserMedia / laptop mic!)
      await resetSessionCounters();

      const source: 'esp32' | 'simulator' =
        connectionState === 'connected' ? 'esp32' : 'simulator';
      activeSourceRef.current = source;

      const tRecorder = new TelemetrySessionRecorder();
      tRecorder.start(source, config.pauseThresholdMs, 0);
      telemetryRecorderRef.current = tRecorder;
      telemetryUnsubRef.current = subscribeTelemetry((sample) => {
        tRecorder.pushSample(sample);
      });
    } else {
      // Explicit Laptop Mic fallback mode
      activeSourceRef.current = 'laptop-mic';
      const recorder = new AudioRecorderService();
      recorderRef.current = recorder;
      const started = await recorder.start();

      if (!started) {
        setInlineNotice(
          'Could not access laptop microphone. Please allow browser mic access or connect your ESP32-C3.'
        );
        return;
      }
    }

    sessionStartRef.current = Date.now();
    initialPausesRef.current = isHardwareOrSim ? 0 : telemetry.pauses;
    setMaxContinuousRun(0);
    setSessionDuration(0);
    setIsRecording(true);

    sessionTimerRef.current = window.setInterval(() => {
      setSessionDuration((Date.now() - sessionStartRef.current) / 1000);
    }, 200);
  };

  const handleStopSession = async () => {
    if (sessionTimerRef.current) {
      clearInterval(sessionTimerRef.current);
      sessionTimerRef.current = null;
    }

    setIsRecording(false);
    setIsAnalyzing(true);

    const inputSource = activeSourceRef.current;
    const duration = Math.max(
      0.5,
      sessionDuration || (Date.now() - sessionStartRef.current) / 1000
    );

    let telemetrySession: RecordedTelemetrySession | undefined;
    let audioBlob: Blob | undefined;
    let mimeType = 'audio/webm';
    let audioUrl = '';
    let detectedPauses = Math.max(0, telemetry.pauses - initialPausesRef.current);
    let peakRun = maxContinuousRun;

    if (inputSource === 'esp32' || inputSource === 'simulator') {
      setAnalysisStatus('Compiling ESP32-C3 telemetry timeline...');
      if (telemetryUnsubRef.current) {
        telemetryUnsubRef.current();
        telemetryUnsubRef.current = null;
      }
      if (telemetryRecorderRef.current) {
        telemetrySession = telemetryRecorderRef.current.stop();
        telemetryRecorderRef.current = null;
        detectedPauses = telemetrySession.totalPauses;
        peakRun = Math.max(peakRun, telemetrySession.maxContinuousSec);
      }
    } else {
      setAnalysisStatus('Processing laptop microphone audio recording...');
      if (recorderRef.current) {
        const recorded = await recorderRef.current.stop();
        audioBlob = recorded.blob;
        mimeType = recorded.mimeType;
        if (audioBlob.size > 0) {
          audioUrl = URL.createObjectURL(audioBlob);
        }
        recorderRef.current = null;
      }
    }

    setAnalysisStatus(
      userSettings.mockAIMode || !userSettings.geminiApiKey
        ? 'Generating speech rhythm analysis (Mock AI mode)...'
        : inputSource === 'laptop-mic'
        ? 'Connecting to Gemini 2.5 Flash for native audio coaching...'
        : 'Sending ESP32-C3 telemetry log to Gemini 2.5 Flash for AI coaching...'
    );

    try {
      const { result, isMock } = await GeminiAudioCoachService.analyzeSession({
        audioBlob,
        mimeType,
        telemetrySession,
        inputSource,
        durationSec: duration,
        pauseCount: detectedPauses,
        maxContinuousSec: peakRun,
        apiKey: userSettings.geminiApiKey,
        useMockAI: userSettings.mockAIMode,
      });

      const sessionId = 'session_' + Date.now();
      const sessionDate = new Date().toLocaleString();

      const completedSession: SessionData = {
        id: sessionId,
        date: sessionDate,
        timestamp: Date.now(),
        durationSec: duration,
        mode: 'free',
        pauseCount: detectedPauses,
        maxContinuousSec: peakRun,
        inputSource,
        telemetrySession,
        audioBlob,
        audioUrl: audioUrl || undefined,
        coachingResult: result,
        isMockAI: isMock,
      };

      const summary: StoredSessionSummary = {
        id: sessionId,
        date: sessionDate,
        timestamp: Date.now(),
        durationSec: duration,
        mode: 'free',
        pauseCount: detectedPauses,
        maxContinuousSec: peakRun,
        inputSource,
        telemetrySession,
        overallScore: result.overallScore,
        estimatedWpm: result.estimatedWpm,
        coachingTips: result.coachingTips,
        isMockAI: isMock,
        fillerWords: result.fillerWords,
        breathAndPauseSummary: result.breathAndPauseSummary,
        vocalToneSummary: result.vocalToneSummary,
      };

      StorageService.saveSession(summary);
      setIsAnalyzing(false);
      onSessionComplete(completedSession);
    } catch (err: any) {
      console.error('Coaching analysis failed:', err);
      setIsAnalyzing(false);
      alert('AI coaching analysis encountered an error. Check console for details.');
    }
  };

  // Pacing progress percentage
  const pacingRatio = Math.min(1, telemetry.contSec / config.maxSpeechSec);
  const pacingPct = Math.round(pacingRatio * 100);

  const formatTime = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const floorSliderVal = Math.min(5000, Math.max(100, Math.round(telemetry.floor || 100)));

  return (
    <div className="space-y-6">
      {/* Hardware Connection / Simulator Notice Banner */}
      {connectionState === 'disconnected' && (
        <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-900/80 border border-slate-800 text-xs text-slate-300">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-slate-500 flex-shrink-0" />
            <span>
              <strong>Hardware Disconnected:</strong> Plug in your ESP32-C3 via USB-C, enable Demo Simulator, or toggle Laptop Mic fallback.
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => connectSerial()}
              className="px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold transition-colors"
            >
              Connect ESP32-C3
            </button>
            <button
              onClick={() => toggleSimulator(true)}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors border border-slate-700"
            >
              Enable Simulator
            </button>
            <button
              onClick={() =>
                onUpdateSettings({ useLaptopMicFallback: !userSettings.useLaptopMicFallback })
              }
              className={`px-3 py-1.5 rounded-lg border transition-colors font-medium ${
                userSettings.useLaptopMicFallback
                  ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                  : 'border-slate-700 bg-dark-950 text-slate-400 hover:text-slate-200'
              }`}
            >
              {userSettings.useLaptopMicFallback
                ? '✓ Use Laptop Mic (No Hardware)'
                : 'Use Laptop Mic (No Hardware)'}
            </button>
          </div>
        </div>
      )}

      {connectionState === 'simulator' && (
        <div className="flex items-center justify-between p-3 rounded-xl bg-cyan-950/40 border border-cyan-500/30 text-xs text-cyan-200">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse" />
            <span>
              <strong>Demo Simulator Active:</strong> Generating simulated 20 Hz mock telemetry (no laptop mic used).
            </span>
          </div>
          <button
            onClick={() => toggleSimulator(false)}
            className="text-[11px] underline text-cyan-300 hover:text-cyan-100 font-medium"
          >
            Turn Off Simulator
          </button>
        </div>
      )}

      {/* Top Session Stats Bar */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {/* Continuous Speech Counter */}
        <div className="bg-dark-950/70 border border-slate-800 rounded-xl p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="flex items-center gap-1.5 font-medium">
              <Activity className="w-3.5 h-3.5 text-cyan-400" />
              Continuous Run
            </span>
            <span className="font-mono text-[11px] text-slate-500">
              Limit: {config.maxSpeechSec}s
            </span>
          </div>

          <div className="my-2 flex items-baseline gap-1.5">
            <span
              className={`text-3xl font-extrabold font-mono transition-colors ${
                telemetry.contSec >= config.maxSpeechSec
                  ? 'text-cyan-400'
                  : telemetry.contSec >= config.maxSpeechSec * 0.75
                  ? 'text-amber-400'
                  : 'text-slate-100'
              }`}
            >
              {telemetry.contSec.toFixed(1)}
            </span>
            <span className="text-xs text-slate-400 font-sans">sec</span>
          </div>

          {/* Mini progress bar */}
          <div className="w-full bg-slate-800/80 h-1.5 rounded-full overflow-hidden">
            <div
              className={`h-full transition-all duration-100 ${
                telemetry.contSec >= config.maxSpeechSec
                  ? 'bg-cyan-400'
                  : telemetry.contSec >= config.maxSpeechSec * 0.75
                  ? 'bg-amber-400'
                  : 'bg-emerald-400'
              }`}
              style={{ width: `${pacingPct}%` }}
            />
          </div>
        </div>

        {/* Breath / Phrasing Pauses */}
        <div className="bg-dark-950/70 border border-slate-800 rounded-xl p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="flex items-center gap-1.5 font-medium">
              <Wind className="w-3.5 h-3.5 text-emerald-400" />
              Breath Pauses
            </span>
            <span className="font-mono text-[11px] text-emerald-300/80">
              (&gt;= {formatPauseBadgeSec(config.pauseThresholdMs)}s)
            </span>
          </div>

          <div className="my-2 flex items-baseline gap-1.5">
            <span className="text-3xl font-extrabold font-mono text-emerald-400">
              {telemetry.pauses}
            </span>
            <span className="text-xs text-slate-400 font-sans">pauses</span>
          </div>

          <div className="flex items-center justify-between gap-2 pt-0.5">
            <button
              onClick={() => setIsPauseCalOpen(true)}
              disabled={isRecording}
              className="text-[11px] text-emerald-400 hover:text-emerald-300 transition-colors font-medium text-left disabled:opacity-50"
            >
              ⊕ Calibrate Breath Pause
            </button>
            {config.pauseThresholdMs !== 600 && (
              <button
                onClick={() => resetPauseThreshold()}
                disabled={isRecording}
                title="Reset breath pause threshold back to 0.6s"
                className="text-[10px] font-mono text-slate-400 hover:text-slate-200 underline disabled:opacity-50"
              >
                Reset 0.6s
              </button>
            )}
          </div>
          {isRecording && (
            <span className="text-[11px] text-slate-400 mt-1 font-mono">
              Session: {formatTime(sessionDuration)}
            </span>
          )}
        </div>

        {/* Live Motor PWM & Cue */}
        <div className="bg-dark-950/70 border border-slate-800 rounded-xl p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="flex items-center gap-1.5 font-medium">
              <Flame className="w-3.5 h-3.5 text-amber-400" />
              Haptic Cue
            </span>
            <span className="font-mono text-[11px] text-slate-500">ESP32 PWM</span>
          </div>

          <div className="my-2 flex items-baseline gap-2">
            <span
              className={`text-2xl font-bold uppercase tracking-wider ${
                telemetry.cue === 'breathe'
                  ? 'text-cyan-400'
                  : telemetry.cue === 'slow'
                  ? 'text-amber-400'
                  : 'text-slate-500'
              }`}
            >
              {telemetry.cue}
            </span>
            {telemetry.pwm > 0 && (
              <span className="text-xs font-mono text-amber-400 bg-amber-500/10 px-1.5 py-0.5 rounded">
                {telemetry.pwm}% PWM
              </span>
            )}
          </div>

          <div className="text-[11px] text-slate-400 truncate">
            {telemetry.cue === 'breathe'
              ? '2-pulse calm breath (240ms × 2)'
              : telemetry.cue === 'slow'
              ? '1-pulse slow down (300ms)'
              : telemetry.speaking &&
                typeof telemetry.syllableRate === 'number' &&
                telemetry.syllableRate > 0
              ? `Pace: ${telemetry.pace ?? Math.round(telemetry.syllableRate * 40)} WPM (${telemetry.syllableRate.toFixed(1)} syl/s)`
              : 'Motor silent'}
          </div>
        </div>

        {/* Ambient Calibration / Noise Floor + Manual Adjustment */}
        <div className="bg-dark-950/70 border border-slate-800 rounded-xl p-4 flex flex-col justify-between space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="flex items-center gap-1.5 font-medium">
              <Sliders className="w-3.5 h-3.5 text-cyan-400" />
              Ambient Floor
            </span>
            {isCalibrating && (
              <span className="text-xs font-bold text-cyan-400 animate-pulse font-mono">
                {calCountdown}s
              </span>
            )}
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-baseline gap-1">
              <input
                type="number"
                min={100}
                max={5000}
                step={25}
                value={floorDraft}
                onFocus={() => {
                  isEditingFloorRef.current = true;
                }}
                onChange={(e) => handleFloorInputChange(e.target.value)}
                onBlur={handleFloorInputBlur}
                aria-label="Manual Ambient Floor RMS"
                className="w-20 bg-slate-900/90 border border-slate-700/80 rounded-lg px-2 py-0.5 text-xl font-extrabold font-mono text-slate-100 focus:outline-none focus:ring-1 focus:ring-cyan-500"
              />
              <span className="text-xs text-slate-400 font-sans">RMS</span>
            </div>
          </div>

          <input
            type="range"
            min={100}
            max={5000}
            step={25}
            value={floorSliderVal}
            onChange={(e) => handleFloorSliderChange(Number(e.target.value))}
            aria-label="Adjust Ambient Floor Slider"
            className="w-full h-1.5 bg-slate-800 rounded-lg accent-cyan-400 cursor-pointer"
          />

          <button
            onClick={() => startCalibration()}
            disabled={isCalibrating}
            className="text-[11px] text-cyan-400 hover:text-cyan-300 transition-colors text-left font-medium disabled:opacity-50"
          >
            {isCalibrating ? `Calibrating (${calCountdown}s)...` : '↺ Calibrate 15s Floor'}
          </button>
        </div>
      </div>

      {/* Main Large Visual Waveform & Audio Gauge */}
      <RmsAudioWaveform height={140} />

      {/* Inline Notice (e.g. disconnected without fallback enabled) */}
      {inlineNotice && (
        <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center gap-2.5 text-xs text-amber-200">
          <AlertCircle className="w-4 h-4 text-amber-400 flex-shrink-0" />
          <span>{inlineNotice}</span>
        </div>
      )}

      {/* Primary Action Buttons */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-2">
        <div className="flex flex-wrap items-center gap-3">
          {!isRecording ? (
            <button
              onClick={handleStartSession}
              disabled={isAnalyzing}
              className="flex items-center gap-2.5 px-6 py-3.5 rounded-xl font-semibold text-sm bg-gradient-to-r from-cyan-500 to-emerald-500 hover:from-cyan-400 hover:to-emerald-400 text-slate-950 shadow-lg shadow-cyan-500/20 active:scale-95 transition-all duration-200"
            >
              {isHardwareOrSim ? <Cpu className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              Start Practice Session
            </button>
          ) : (
            <button
              onClick={handleStopSession}
              disabled={isAnalyzing}
              className="flex items-center gap-2.5 px-6 py-3.5 rounded-xl font-semibold text-sm bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-600/30 active:scale-95 transition-all duration-200 animate-pulse"
            >
              <Square className="w-4 h-4 fill-current" />
              Finish & Analyze with Gemini
            </button>
          )}

          <button
            onClick={() => resetSessionCounters()}
            title="Reset speaking timer and pause counters"
            className="p-3 rounded-xl border border-slate-800 bg-dark-950 hover:bg-slate-800 text-slate-400 hover:text-slate-200 transition-colors active:scale-95"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          <span className="text-[11px] font-mono text-slate-400 px-2.5 py-1 rounded-lg bg-dark-950 border border-slate-800">
            {connectionState === 'connected'
              ? 'Input: ESP32-C3 Mic'
              : connectionState === 'simulator'
              ? 'Input: Demo Simulator'
              : userSettings.useLaptopMicFallback
              ? 'Input: Laptop Mic'
              : 'Input: Disconnected'}
          </span>
        </div>

        {/* Quick Test Haptic Triggers */}
        <div className="flex items-center gap-2 text-xs">
          <span className="text-slate-500 mr-1 hidden lg:inline">Test Haptic Cues:</span>
          <button
            onClick={() => triggerCue('slow')}
            className="px-3 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 active:scale-95 transition-colors font-medium"
          >
            Test Slow Down (1 Pulse)
          </button>
          <button
            onClick={() => triggerCue('breathe')}
            className="px-3 py-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20 active:scale-95 transition-colors font-medium"
          >
            Test Breathe (2 Pulses)
          </button>
        </div>
      </div>

      {/* Analysis In-Progress Overlay Banner */}
      {isAnalyzing && (
        <div className="mt-4 p-4 rounded-xl border border-cyan-500/40 bg-cyan-950/40 backdrop-blur-md flex items-center gap-3.5 animate-pulse">
          <Loader2 className="w-5 h-5 text-cyan-400 animate-spin flex-shrink-0" />
          <div className="text-sm">
            <span className="font-semibold text-cyan-200">Gemini Analysis: </span>
            <span className="text-cyan-300/90">{analysisStatus}</span>
          </div>
        </div>
      )}

      {/* Personalized Breath Pause Calibration Modal */}
      <BreathPauseCalibrationModal
        isOpen={isPauseCalOpen}
        onClose={() => setIsPauseCalOpen(false)}
      />
    </div>
  );
};
