import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useHardware } from '../context/HardwareContext';
import { AudioRecorderService } from '../services/audioRecorder';
import { TelemetrySessionRecorder } from '../services/telemetryRecorder';
import { GeminiAudioCoachService } from '../services/gemini';
import { StorageService } from '../services/storage';
import type { UserSettings, ScriptItem } from '../services/storage';
import type { SessionData, StoredSessionSummary, RecordedTelemetrySession } from '../types/session';
import {
  Play,
  Pause,
  RotateCcw,
  Mic,
  Square,
  Type,
  Gauge,
  Wind,
  BookOpen,
  Edit3,
  Loader2,
  Check,
  Cpu,
  AlertCircle,
} from 'lucide-react';

interface ScriptTeleprompterModeProps {
  onSessionComplete: (session: SessionData) => void;
  userSettings: UserSettings;
  onUpdateSettings: (partial: Partial<UserSettings>) => void;
}

const formatPauseBadgeSec = (ms: number) => {
  const sec = ms / 1000;
  return ms % 100 === 0 ? sec.toFixed(1) : sec.toFixed(2);
};

export const ScriptTeleprompterMode: React.FC<ScriptTeleprompterModeProps> = ({
  onSessionComplete,
  userSettings,
  onUpdateSettings,
}) => {
  const {
    connectionState,
    telemetry,
    config,
    resetSessionCounters,
    connectSerial,
    toggleSimulator,
    subscribeTelemetry,
  } = useHardware();

  // Scripts
  const [scripts, setScripts] = useState<ScriptItem[]>(() => StorageService.getScripts());
  const [selectedScriptId, setSelectedScriptId] = useState<string>(scripts[0]?.id || 'custom');
  const [customText, setCustomText] = useState<string>(scripts[0]?.content || '');
  const [scriptTitle, setScriptTitle] = useState<string>(scripts[0]?.title || 'Custom Rehearsal');
  const [isEditing, setIsEditing] = useState<boolean>(false);

  // Teleprompter Controls
  const [isScrolling, setIsScrolling] = useState<boolean>(false);
  const [voiceSyncedScroll, setVoiceSyncedScroll] = useState<boolean>(true);
  const [scrollSpeedWpm, setScrollSpeedWpm] = useState<number>(userSettings.teleprompterWpm || 140);
  const [fontSize, setFontSize] = useState<number>(userSettings.teleprompterFontSize || 26);
  const [showBreatheDots, setShowBreatheDots] = useState<boolean>(true);

  // Recording State
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [sessionDuration, setSessionDuration] = useState<number>(0);
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [analysisStatus, setAnalysisStatus] = useState<string>('');
  const [maxContinuousRun, setMaxContinuousRun] = useState<number>(0);
  const [inlineNotice, setInlineNotice] = useState<string | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const recorderRef = useRef<AudioRecorderService | null>(null);
  const telemetryRecorderRef = useRef<TelemetrySessionRecorder | null>(null);
  const telemetryUnsubRef = useRef<(() => void) | null>(null);
  const activeSourceRef = useRef<'esp32' | 'simulator' | 'laptop-mic'>('esp32');
  const sessionTimerRef = useRef<number | null>(null);
  const sessionStartRef = useRef<number>(0);
  const initialPausesRef = useRef<number>(0);
  const scrollAnimFrameRef = useRef<number | null>(null);

  // Live refs for smooth 60fps voice-synced teleprompter scrolling
  const speakingRef = useRef<boolean>(telemetry.speaking);
  const cueRef = useRef<string>(telemetry.cue);

  useEffect(() => {
    speakingRef.current = telemetry.speaking;
    cueRef.current = telemetry.cue;
  }, [telemetry.speaking, telemetry.cue]);

  useEffect(() => {
    if (connectionState !== 'disconnected' || userSettings.useLaptopMicFallback) {
      setInlineNotice(null);
    }
  }, [connectionState, userSettings.useLaptopMicFallback]);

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

  const isHardwareOrSim = connectionState === 'connected' || connectionState === 'simulator';

  const handleSelectScript = (id: string) => {
    setSelectedScriptId(id);
    const item = scripts.find((s) => s.id === id);
    if (item) {
      setCustomText(item.content);
      setScriptTitle(item.title);
      setIsEditing(false);
      resetScroll();
    }
  };

  const handleSaveCustomScript = () => {
    const newScript: ScriptItem = {
      id: selectedScriptId.startsWith('script-') ? selectedScriptId : `script_${Date.now()}`,
      title: scriptTitle || 'Untitled Script',
      content: customText,
      created: new Date().toLocaleDateString(),
    };
    StorageService.saveScript(newScript);
    setScripts(StorageService.getScripts());
    setSelectedScriptId(newScript.id);
    setIsEditing(false);
  };

  // Track max continuous run
  useEffect(() => {
    if (isRecording && telemetry.contSec > maxContinuousRun) {
      setMaxContinuousRun(telemetry.contSec);
    }
  }, [telemetry.contSec, isRecording, maxContinuousRun]);

  // Teleprompter Auto-Scroll Engine (with optional ESP32 voice-synced pacing)
  useEffect(() => {
    if (!isScrolling) {
      if (scrollAnimFrameRef.current) {
        cancelAnimationFrame(scrollAnimFrameRef.current);
        scrollAnimFrameRef.current = null;
      }
      return;
    }

    let lastTime = performance.now();
    const scrollStep = (currentTime: number) => {
      const delta = (currentTime - lastTime) / 1000;
      lastTime = currentTime;

      const container = scrollContainerRef.current;
      if (container) {
        const shouldPauseForVoice =
          isRecording &&
          isHardwareOrSim &&
          voiceSyncedScroll &&
          (!speakingRef.current || cueRef.current === 'breathe');

        if (!shouldPauseForVoice) {
          const pixelsPerSecond = (scrollSpeedWpm / 60) * (fontSize * 0.95);
          container.scrollTop += pixelsPerSecond * delta;
        }

        if (container.scrollTop + container.clientHeight >= container.scrollHeight - 5) {
          setIsScrolling(false);
          return;
        }
      }

      scrollAnimFrameRef.current = requestAnimationFrame(scrollStep);
    };

    scrollAnimFrameRef.current = requestAnimationFrame(scrollStep);

    return () => {
      if (scrollAnimFrameRef.current) {
        cancelAnimationFrame(scrollAnimFrameRef.current);
        scrollAnimFrameRef.current = null;
      }
    };
  }, [isScrolling, scrollSpeedWpm, fontSize, isRecording, isHardwareOrSim, voiceSyncedScroll]);

  const resetScroll = () => {
    setIsScrolling(false);
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  // Recording Controls (ESP32-C3 Mic-First, Laptop Mic only on explicit fallback)
  const handleStartSession = async () => {
    setInlineNotice(null);

    if (!isHardwareOrSim && !userSettings.useLaptopMicFallback) {
      setInlineNotice(
        'No ESP32-C3 connected. Connect via USB-C, enable the Demo Simulator, or toggle "Use Laptop Mic (No Hardware)" to rehearse.'
      );
      return;
    }

    if (isHardwareOrSim) {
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
    setIsScrolling(true);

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
    setIsScrolling(false);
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
      setAnalysisStatus('Compiling ESP32-C3 telemetry & script pacing log...');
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
      setAnalysisStatus('Saving rehearsal audio & preparing Gemini analysis...');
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
        ? 'Analyzing pacing against script content (Mock AI)...'
        : inputSource === 'laptop-mic'
        ? 'Calling Gemini 2.5 Flash native audio for script coaching...'
        : 'Sending ESP32-C3 telemetry & script to Gemini 2.5 Flash for coaching...'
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
        scriptText: customText,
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
        mode: 'script',
        scriptTitle,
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
        mode: 'script',
        scriptTitle,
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
    } catch (err) {
      console.error('Coaching analysis failed:', err);
      setIsAnalyzing(false);
      alert('AI coaching analysis encountered an issue.');
    }
  };

  // Word count and timing estimates
  const words = useMemo(() => {
    return customText.trim().split(/\s+/).filter(Boolean).length;
  }, [customText]);

  const estimatedMin = (words / scrollSpeedWpm).toFixed(1);

  const parsedParagraphs = useMemo(() => {
    if (!customText) return [];

    const paras = customText.split(/\n+/);
    return paras.map((p, pIndex) => {
      const parts = p.split(/([.!?]+|\n)/g);
      return {
        id: `p-${pIndex}`,
        parts: parts.filter(Boolean),
      };
    });
  }, [customText]);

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

      {/* Script Header & Controls Bar */}
      <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4 bg-dark-950/70 border border-slate-800 rounded-xl p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-cyan-400" />
            <select
              value={selectedScriptId}
              onChange={(e) => handleSelectScript(e.target.value)}
              className="bg-slate-900 border border-slate-700 text-slate-200 text-sm rounded-lg px-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-cyan-500"
            >
              {scripts.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          </div>

          <button
            onClick={() => setIsEditing(!isEditing)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-900/80 hover:bg-slate-800 text-xs text-slate-300 transition-colors"
          >
            <Edit3 className="w-3.5 h-3.5" />
            {isEditing ? 'Preview Reader' : 'Edit Script'}
          </button>

          <span className="text-xs text-slate-500 font-mono">
            {words} words · ~{estimatedMin} min
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div className="flex items-center gap-2">
            <Gauge className="w-3.5 h-3.5 text-slate-400" />
            <span className="text-slate-400">Pace:</span>
            <input
              type="range"
              min="90"
              max="210"
              step="5"
              value={scrollSpeedWpm}
              onChange={(e) => setScrollSpeedWpm(Number(e.target.value))}
              className="w-20 accent-cyan-400 cursor-pointer"
            />
            <span className="font-mono text-cyan-300 min-w-[50px]">{scrollSpeedWpm} WPM</span>
          </div>

          <div className="flex items-center gap-1.5 border-l border-slate-800 pl-3">
            <Type className="w-3.5 h-3.5 text-slate-400" />
            <button
              onClick={() => setFontSize((f) => Math.max(18, f - 2))}
              className="px-2 py-0.5 bg-slate-900 rounded border border-slate-800 text-slate-300 hover:text-white"
            >
              A-
            </button>
            <span className="font-mono text-slate-400 text-[11px]">{fontSize}px</span>
            <button
              onClick={() => setFontSize((f) => Math.min(44, f + 2))}
              className="px-2 py-0.5 bg-slate-900 rounded border border-slate-800 text-slate-300 hover:text-white"
            >
              A+
            </button>
          </div>

          <button
            onClick={() => setShowBreatheDots(!showBreatheDots)}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors ${
              showBreatheDots
                ? 'border-cyan-500/50 bg-cyan-500/10 text-cyan-300'
                : 'border-slate-800 bg-slate-900 text-slate-500'
            }`}
          >
            <Wind className="w-3 h-3" />
            [BREATHE] Dots
          </button>

          {isHardwareOrSim && (
            <button
              onClick={() => setVoiceSyncedScroll(!voiceSyncedScroll)}
              title="Pause teleprompter scrolling automatically during ESP32 breath pauses"
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors ${
                voiceSyncedScroll
                  ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-300'
                  : 'border-slate-800 bg-slate-900 text-slate-500'
              }`}
            >
              <Cpu className="w-3 h-3" />
              Voice-Synced
            </button>
          )}
        </div>
      </div>

      {/* Editor View vs Teleprompter Reader View */}
      {isEditing ? (
        <div className="bg-dark-950/70 border border-slate-800 rounded-xl p-6 space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1.5">
              Script Title
            </label>
            <input
              type="text"
              value={scriptTitle}
              onChange={(e) => setScriptTitle(e.target.value)}
              className="w-full bg-slate-900/90 border border-slate-700 rounded-lg px-3.5 py-2 text-sm text-slate-100 focus:outline-none focus:ring-1 focus:ring-cyan-500"
              placeholder="e.g. Q3 All-Hands Vision Update"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1.5">
              Script Content (Punctuation and line breaks will automatically generate [BREATHE] markers)
            </label>
            <textarea
              rows={10}
              value={customText}
              onChange={(e) => setCustomText(e.target.value)}
              className="w-full bg-slate-900/90 border border-slate-700 rounded-lg p-3.5 text-sm text-slate-100 leading-relaxed font-sans focus:outline-none focus:ring-1 focus:ring-cyan-500"
              placeholder="Type or paste your speech script here..."
            />
          </div>

          <div className="flex items-center justify-end gap-3">
            <button
              onClick={() => setIsEditing(false)}
              className="px-4 py-2 rounded-lg text-xs font-medium border border-slate-700 text-slate-300 hover:bg-slate-800 transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={handleSaveCustomScript}
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold transition-colors"
            >
              <Check className="w-3.5 h-3.5" />
              Save & Rehearse
            </button>
          </div>
        </div>
      ) : (
        <div className="relative rounded-2xl bg-dark-950 border border-slate-800/90 overflow-hidden shadow-2xl">
          <div className="absolute top-0 left-0 right-0 h-16 bg-gradient-to-b from-dark-950 via-dark-950/80 to-transparent pointer-events-none z-10" />
          <div className="absolute bottom-0 left-0 right-0 h-16 bg-gradient-to-t from-dark-950 via-dark-950/80 to-transparent pointer-events-none z-10" />

          <div className="absolute top-1/3 left-0 right-0 border-t border-cyan-500/20 pointer-events-none z-10 flex items-center justify-between px-4">
            <span className="text-[10px] font-mono tracking-widest text-cyan-400/50 uppercase">
              Eye-Line Focus Anchor
            </span>
            <div className="w-2 h-2 rounded-full bg-cyan-500/30" />
          </div>

          <div
            ref={scrollContainerRef}
            className="h-[380px] md:h-[440px] overflow-y-auto px-8 md:px-16 py-32 leading-relaxed text-slate-200 select-none scroll-smooth"
            style={{ fontSize: `${fontSize}px` }}
          >
            <div className="max-w-3xl mx-auto space-y-8">
              {parsedParagraphs.map((para) => (
                <p key={para.id} className="leading-relaxed tracking-wide font-normal">
                  {para.parts.map((segment, sIdx) => {
                    const isPunctuation = /[.!?]+/.test(segment);
                    return (
                      <span key={sIdx} className="inline">
                        {segment}
                        {isPunctuation && showBreatheDots && (
                          <span
                            className="inline-flex items-center gap-1 mx-2 align-middle text-[11px] font-mono text-cyan-300 bg-cyan-950/70 border border-cyan-500/40 rounded-full px-2 py-0.5 select-none shadow-[0_0_12px_rgba(6,182,212,0.35)]"
                            title="Natural phrasing breath pause"
                          >
                            <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse" />
                            <span className="tracking-tight text-[10px] uppercase font-bold text-cyan-200">
                              BREATHE
                            </span>
                          </span>
                        )}
                      </span>
                    );
                  })}
                </p>
              ))}
              <div className="h-48 text-center text-slate-600 text-sm font-mono pt-12">
                — End of Rehearsal Script —
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Inline Notice */}
      {inlineNotice && (
        <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center gap-2.5 text-xs text-amber-200">
          <AlertCircle className="w-4 h-4 text-amber-400 flex-shrink-0" />
          <span>{inlineNotice}</span>
        </div>
      )}

      {/* Teleprompter Footer Controls */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-4 bg-dark-950/70 border border-slate-800 rounded-xl p-4">
        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={() => setIsScrolling(!isScrolling)}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 text-xs font-semibold active:scale-95 transition-colors"
          >
            {isScrolling ? (
              <>
                <Pause className="w-3.5 h-3.5 text-amber-400" />
                Pause Scroll
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 text-cyan-400 fill-current" />
                Auto-Scroll
              </>
            )}
          </button>

          <button
            onClick={resetScroll}
            title="Reset scroll to beginning"
            className="p-2.5 rounded-xl border border-slate-800 bg-dark-950 hover:bg-slate-800 text-slate-400 hover:text-slate-200 text-xs transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <div className="hidden sm:flex items-center gap-3 text-xs text-slate-400 border-l border-slate-800 pl-3">
            <span>
              Run:{' '}
              <span
                className={`font-mono font-bold ${
                  telemetry.contSec >= config.maxSpeechSec ? 'text-cyan-400' : 'text-slate-200'
                }`}
              >
                {telemetry.contSec.toFixed(1)}s
              </span>
            </span>
            <span>
              Pauses:{' '}
              <span className="font-mono font-bold text-emerald-400">{telemetry.pauses}</span>{' '}
              <span className="text-[10px] font-mono text-slate-500">
                (&gt;={formatPauseBadgeSec(config.pauseThresholdMs)}s)
              </span>
            </span>
            <span className="font-mono text-[11px] uppercase text-slate-400">
              Cue:{' '}
              <strong
                className={
                  telemetry.cue === 'breathe'
                    ? 'text-cyan-400'
                    : telemetry.cue === 'slow'
                    ? 'text-amber-400'
                    : 'text-slate-500'
                }
              >
                {telemetry.cue}
              </strong>
            </span>
          </div>
        </div>

        {/* Primary Rehearsal Recording Button */}
        <div className="flex items-center gap-3">
          <span className="text-[11px] font-mono text-slate-400 hidden md:inline">
            {connectionState === 'connected'
              ? 'ESP32-C3 Mic'
              : connectionState === 'simulator'
              ? 'Demo Simulator'
              : userSettings.useLaptopMicFallback
              ? 'Laptop Mic'
              : 'Offline'}
          </span>

          {!isRecording ? (
            <button
              onClick={handleStartSession}
              disabled={isAnalyzing}
              className="flex items-center gap-2.5 px-6 py-2.5 rounded-xl font-semibold text-xs bg-gradient-to-r from-cyan-500 to-emerald-500 hover:from-cyan-400 hover:to-emerald-400 text-slate-950 shadow-lg shadow-cyan-500/20 active:scale-95 transition-all"
            >
              {isHardwareOrSim ? <Cpu className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
              Rehearse &amp; Record
            </button>
          ) : (
            <button
              onClick={handleStopSession}
              disabled={isAnalyzing}
              className="flex items-center gap-2.5 px-6 py-2.5 rounded-xl font-semibold text-xs bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-600/30 active:scale-95 transition-all animate-pulse"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              Stop &amp; Get Gemini Coaching
            </button>
          )}
        </div>
      </div>

      {/* Analysis In-Progress Banner */}
      {isAnalyzing && (
        <div className="p-4 rounded-xl border border-cyan-500/40 bg-cyan-950/40 backdrop-blur-md flex items-center gap-3.5 animate-pulse">
          <Loader2 className="w-5 h-5 text-cyan-400 animate-spin flex-shrink-0" />
          <div className="text-sm">
            <span className="font-semibold text-cyan-200">Gemini Analysis: </span>
            <span className="text-cyan-300/90">{analysisStatus}</span>
          </div>
        </div>
      )}
    </div>
  );
};
