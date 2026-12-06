import React, { useRef, useState, useEffect } from 'react';
import type { SessionData } from '../types/session';
import {
  Sparkles,
  Award,
  Wind,
  Activity,
  Play,
  Pause,
  Volume2,
  Clock,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Download,
  Cpu,
} from 'lucide-react';

interface PostSessionDashboardProps {
  session: SessionData;
  onNewSession: () => void;
}

export const PostSessionDashboard: React.FC<PostSessionDashboardProps> = ({
  session,
  onNewSession,
}) => {
  const coaching = session.coachingResult;
  const telemetryLog = session.telemetrySession;
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const timelineCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(session.durationSec || 0);

  // Sync audio player duration when Laptop Mic audio exists
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const handleTimeUpdate = () => setCurrentTime(audio.currentTime);
    const handleLoadedMetadata = () => {
      if (audio.duration && !isNaN(audio.duration)) {
        setAudioDuration(audio.duration);
      }
    };
    const handleEnded = () => {
      setIsPlaying(false);
      setCurrentTime(0);
    };

    audio.addEventListener('timeupdate', handleTimeUpdate);
    audio.addEventListener('loadedmetadata', handleLoadedMetadata);
    audio.addEventListener('ended', handleEnded);

    return () => {
      audio.removeEventListener('timeupdate', handleTimeUpdate);
      audio.removeEventListener('loadedmetadata', handleLoadedMetadata);
      audio.removeEventListener('ended', handleEnded);
    };
  }, [session.audioUrl]);

  // Draw ESP32-C3 Telemetry Session Timeline Canvas
  useEffect(() => {
    if (!telemetryLog || !timelineCanvasRef.current) return;
    const canvas = timelineCanvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const height = 130;
    const dpr = window.devicePixelRatio || 1;
    const width = canvas.parentElement?.clientWidth || 700;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    ctx.clearRect(0, 0, width, height);

    const env = telemetryLog.rmsEnvelope;
    const totalDur = Math.max(1, telemetryLog.durationSec);
    const maxRms = Math.max(500, telemetryLog.peakRms * 1.15, telemetryLog.avgFloor * 3);

    // 1. Shade speech segments lightly
    telemetryLog.speechSegments.forEach((seg) => {
      const x1 = (seg.startSec / totalDur) * width;
      const x2 = (seg.endSec / totalDur) * width;
      ctx.fillStyle = 'rgba(16, 185, 129, 0.08)';
      ctx.fillRect(x1, 0, Math.max(1, x2 - x1), height);
    });

    // 2. Ambient floor baseline
    const floorY = height - (telemetryLog.avgFloor / maxRms) * (height - 14);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, floorY);
    ctx.lineTo(width, floorY);
    ctx.stroke();
    ctx.setLineDash([]);

    // 3. Draw RMS envelope bars/curve
    if (env.length > 1) {
      const gradient = ctx.createLinearGradient(0, height, 0, 0);
      gradient.addColorStop(0, 'rgba(6, 182, 212, 0.12)');
      gradient.addColorStop(0.65, 'rgba(16, 185, 129, 0.35)');
      gradient.addColorStop(1, 'rgba(6, 182, 212, 0.75)');

      ctx.beginPath();
      ctx.moveTo(0, height);
      env.forEach((pt) => {
        const x = (pt.t / totalDur) * width;
        const y = height - Math.min(1, pt.rms / maxRms) * (height - 14);
        ctx.lineTo(x, y);
      });
      ctx.lineTo(width, height);
      ctx.closePath();
      ctx.fillStyle = gradient;
      ctx.fill();

      ctx.beginPath();
      env.forEach((pt, idx) => {
        const x = (pt.t / totalDur) * width;
        const y = height - Math.min(1, pt.rms / maxRms) * (height - 14);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = '#06b6d4';
      ctx.lineWidth = 1.75;
      ctx.stroke();
    }

    // 4. Haptic cue event vertical markers
    telemetryLog.cueEvents.forEach((cue) => {
      const x = (cue.t / totalDur) * width;
      ctx.strokeStyle = cue.type === 'breathe' ? '#38bdf8' : '#f59e0b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();

      ctx.fillStyle = cue.type === 'breathe' ? '#38bdf8' : '#f59e0b';
      ctx.beginPath();
      ctx.arc(x, 8, 3.5, 0, Math.PI * 2);
      ctx.fill();
    });
  }, [telemetryLog]);

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;

    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
    } else {
      audio.play().then(() => setIsPlaying(true)).catch((e) => console.warn(e));
    }
  };

  const handleSeek = (time: number) => {
    const audio = audioRef.current;
    if (audio) {
      audio.currentTime = time;
      setCurrentTime(time);
      if (!isPlaying) {
        audio.play().then(() => setIsPlaying(true)).catch((e) => console.warn(e));
      }
    }
  };

  const handleDownloadTelemetry = () => {
    if (!telemetryLog) return;
    const dataStr =
      'data:text/json;charset=utf-8,' +
      encodeURIComponent(JSON.stringify(telemetryLog, null, 2));
    const anchor = document.createElement('a');
    anchor.setAttribute('href', dataStr);
    anchor.setAttribute('download', `rhetis_telemetry_${session.id}.json`);
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  };

  const formatSec = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  if (!coaching) {
    return (
      <div className="bg-dark-900 border border-slate-800 rounded-2xl p-8 text-center space-y-4">
        <AlertCircle className="w-8 h-8 text-amber-400 mx-auto" />
        <h3 className="text-lg font-bold text-slate-100">Coaching Data Unavailable</h3>
        <p className="text-xs text-slate-400">
          This session completed without post-session AI analysis.
        </p>
        <button
          onClick={onNewSession}
          className="px-5 py-2.5 rounded-xl bg-cyan-500 text-slate-950 font-semibold text-xs"
        >
          Start New Rehearsal
        </button>
      </div>
    );
  }

  const score = coaching.overallScore;
  const scoreColor =
    score >= 85 ? 'text-emerald-400' : score >= 70 ? 'text-cyan-400' : 'text-amber-400';
  const scoreBg =
    score >= 85
      ? 'border-emerald-500/40 bg-emerald-500/10'
      : score >= 70
      ? 'border-cyan-500/40 bg-cyan-500/10'
      : 'border-amber-500/40 bg-amber-500/10';

  const inputSourceLabel =
    session.inputSource === 'esp32'
      ? 'ESP32-C3 Hardware Mic'
      : session.inputSource === 'simulator'
      ? 'Demo Simulator Telemetry'
      : session.audioUrl
      ? 'Laptop Mic Audio'
      : 'Telemetry Session';

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Top Header Card */}
      <div className="bg-dark-900 border border-slate-800 rounded-2xl p-6 md:p-8">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div>
            <div className="flex flex-wrap items-center gap-2.5 mb-2">
              <span className="p-2 rounded-xl bg-cyan-500/10 text-cyan-400 border border-cyan-500/30">
                <Sparkles className="w-5 h-5" />
              </span>
              <h2 className="text-xl md:text-2xl font-bold text-slate-100">
                Post-Session Speech &amp; Breath Coaching
              </h2>
              <span className="text-[10px] font-mono uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-cyan-500/10 text-cyan-300 border border-cyan-500/30">
                {inputSourceLabel}
              </span>
              {session.isMockAI && (
                <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 border border-slate-700">
                  Mock AI Mode
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400">
              Session completed on {session.date} · Mode:{' '}
              <span className="capitalize text-slate-300 font-medium">{session.mode}</span>
              {session.scriptTitle && ` ("${session.scriptTitle}")`} · Duration:{' '}
              <span className="font-mono text-slate-300">{formatSec(session.durationSec)}</span>
            </p>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={onNewSession}
              className="flex items-center gap-2 px-5 py-3 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 hover:from-cyan-400 hover:to-emerald-400 text-slate-950 font-bold text-xs shadow-lg shadow-cyan-500/20 active:scale-95 transition-all"
            >
              <RotateCcw className="w-4 h-4" />
              Start New Practice
            </button>
          </div>
        </div>

        {/* Big 4 Metric Highlights */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-8">
          <div className={`p-4 rounded-xl border ${scoreBg} flex flex-col justify-between`}>
            <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
              <Award className="w-4 h-4 text-cyan-400" />
              Rhythm &amp; Breath Score
            </span>
            <div className="my-2 flex items-baseline gap-1">
              <span className={`text-4xl font-extrabold font-mono ${scoreColor}`}>{score}</span>
              <span className="text-xs text-slate-400">/ 100</span>
            </div>
            <span className="text-[11px] text-slate-400">
              {score >= 85
                ? 'Exemplary cadence & poise'
                : score >= 70
                ? 'Solid steady rhythm'
                : 'Slight breath rush'}
            </span>
          </div>

          <div className="p-4 rounded-xl border border-slate-800 bg-dark-950/70 flex flex-col justify-between">
            <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-cyan-400" />
              Pacing Speed
            </span>
            <div className="my-2 flex items-baseline gap-1">
              <span className="text-4xl font-extrabold font-mono text-slate-100">
                {coaching.estimatedWpm}
              </span>
              <span className="text-xs text-slate-400">WPM</span>
            </div>
            <span className="text-[11px] text-slate-400">
              {coaching.estimatedWpm < 125
                ? 'Deliberate & contemplative'
                : coaching.estimatedWpm <= 165
                ? 'Ideal presentation pace'
                : 'Fast delivery — pause more'}
            </span>
          </div>

          <div className="p-4 rounded-xl border border-slate-800 bg-dark-950/70 flex flex-col justify-between">
            <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
              <Wind className="w-4 h-4 text-emerald-400" />
              Breath Recovery Pauses
            </span>
            <div className="my-2 flex items-baseline gap-1">
              <span className="text-4xl font-extrabold font-mono text-emerald-400">
                {session.pauseCount}
              </span>
              <span className="text-xs text-slate-400">pauses</span>
            </div>
            <span className="text-[11px] text-slate-400 font-mono">
              ~{(session.durationSec / Math.max(1, session.pauseCount)).toFixed(1)}s between breaths
            </span>
          </div>

          <div className="p-4 rounded-xl border border-slate-800 bg-dark-950/70 flex flex-col justify-between">
            <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
              <Activity className="w-4 h-4 text-amber-400" />
              Peak Monologue Run
            </span>
            <div className="my-2 flex items-baseline gap-1">
              <span className="text-4xl font-extrabold font-mono text-amber-400">
                {session.maxContinuousSec.toFixed(1)}
              </span>
              <span className="text-xs text-slate-400">sec</span>
            </div>
            <span className="text-[11px] text-slate-400">
              {session.maxContinuousSec > 16 ? 'Approached air exhaustion' : 'Well-spaced phrasing'}
            </span>
          </div>
        </div>
      </div>

      {/* ESP32-C3 Telemetry Session Timeline Card */}
      {telemetryLog && (
        <div className="bg-dark-900 border border-slate-800 rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
              <Cpu className="w-4 h-4 text-cyan-400" />
              ESP32-C3 Telemetry Envelope &amp; Haptic Cue Log
            </div>
            <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono text-slate-400">
              <span>Speaking: {telemetryLog.speakingTimeSec.toFixed(1)}s</span>
              <span>Silence: {telemetryLog.silenceTimeSec.toFixed(1)}s</span>
              <span>
                Avg/Peak: {telemetryLog.avgRms}/{telemetryLog.peakRms} RMS
              </span>
              <span>
                Pause Gate: &gt;={(telemetryLog.pauseThresholdMs / 1000).toFixed(2)}s
              </span>
              <button
                onClick={handleDownloadTelemetry}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-300 transition-colors"
              >
                <Download className="w-3 h-3" />
                Telemetry JSON
              </button>
            </div>
          </div>

          <div className="w-full rounded-xl overflow-hidden bg-slate-950 border border-slate-800/80 p-2">
            <canvas
              ref={timelineCanvasRef}
              style={{ width: '100%', height: '130px', display: 'block' }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-400">
            <div className="flex flex-wrap items-center gap-4 font-mono">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500/30 border border-emerald-400/50" />
                Speech Segments ({telemetryLog.speechSegments.length})
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-0.5 bg-slate-400 inline-block" />
                Floor ({telemetryLog.avgFloor} RMS)
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-amber-400" />
                Slow Cue
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-sky-400" />
                Breathe Cue
              </span>
            </div>

            {telemetryLog.cueEvents.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-slate-500">Cue Timestamps:</span>
                {telemetryLog.cueEvents.map((cue, idx) => (
                  <span
                    key={idx}
                    className={`px-2 py-0.5 rounded font-mono text-[10px] border ${
                      cue.type === 'breathe'
                        ? 'bg-sky-500/15 border-sky-500/30 text-sky-300'
                        : 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                    }`}
                  >
                    {cue.type.toUpperCase()} @ {cue.t.toFixed(1)}s
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Audio Playback Bar with Interactive Seek & Timestamp Markers (Laptop Mic fallback only) */}
      {session.audioUrl && (
        <div className="bg-dark-900 border border-slate-800 rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between text-xs text-slate-300">
            <div className="flex items-center gap-2 font-semibold">
              <Volume2 className="w-4 h-4 text-cyan-400" />
              Rehearsal Audio Recording Playback
            </div>
            <span className="font-mono text-slate-400">
              {formatSec(currentTime)} / {formatSec(audioDuration)}
            </span>
          </div>

          <audio ref={audioRef} src={session.audioUrl} preload="metadata" />

          <div className="relative pt-2 pb-4">
            <input
              type="range"
              min="0"
              max={audioDuration || session.durationSec || 1}
              step="0.1"
              value={currentTime}
              onChange={(e) => handleSeek(Number(e.target.value))}
              className="w-full h-2.5 bg-slate-800 rounded-lg accent-cyan-400 cursor-pointer"
            />

            {coaching.fillerWords.flatMap((fw) =>
              fw.timestamps.map((t, idx) => {
                const leftPct = Math.min(
                  100,
                  (t / (audioDuration || session.durationSec || 1)) * 100
                );
                return (
                  <button
                    key={`${fw.word}-${idx}`}
                    onClick={() => handleSeek(t)}
                    title={`Jump to "${fw.word}" at ${t.toFixed(1)}s`}
                    className="absolute top-1 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-amber-400 border-2 border-dark-900 hover:scale-125 transition-transform shadow-md"
                    style={{ left: `${leftPct}%` }}
                  />
                );
              })
            )}
          </div>

          <div className="flex items-center justify-between pt-1">
            <div className="flex items-center gap-3">
              <button
                onClick={togglePlay}
                className="p-3 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold active:scale-95 transition-all shadow-md shadow-cyan-500/20"
              >
                {isPlaying ? (
                  <Pause className="w-4 h-4 fill-current" />
                ) : (
                  <Play className="w-4 h-4 fill-current" />
                )}
              </button>
              <span className="text-xs text-slate-400">
                {isPlaying ? 'Playing session audio...' : 'Click play to review vocal delivery'}
              </span>
            </div>

            <a
              href={session.audioUrl}
              download={`rhetis_rehearsal_${session.id}.webm`}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-800 hover:bg-slate-800 text-xs text-slate-300 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              Download Audio
            </a>
          </div>

          {coaching.fillerWords.length > 0 && (
            <div className="pt-4 border-t border-slate-800/80">
              <span className="text-xs text-slate-400 font-medium block mb-2.5">
                Click any timestamp to listen to filler words:
              </span>
              <div className="flex flex-wrap gap-2">
                {coaching.fillerWords.map((fw) => (
                  <div
                    key={fw.word}
                    className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs"
                  >
                    <span className="font-semibold text-amber-300">"{fw.word}"</span>
                    <span className="text-slate-500 font-mono text-[11px]">({fw.count}x)</span>
                    <div className="flex items-center gap-1">
                      {fw.timestamps.map((t, i) => (
                        <button
                          key={i}
                          onClick={() => handleSeek(t)}
                          className="px-1.5 py-0.5 rounded bg-amber-500/15 hover:bg-amber-500/30 text-amber-300 font-mono text-[10px] transition-colors"
                        >
                          {t.toFixed(1)}s
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Detailed AI Vocal Analysis & Exactly 3 Actionable Tips */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-dark-900 border border-slate-800 rounded-2xl p-6 space-y-5">
          <h3 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
            <Wind className="w-4 h-4 text-emerald-400" />
            Vocal Dynamics &amp; Breath Cadence
          </h3>

          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-dark-950/80 border border-slate-800/80 space-y-1.5">
              <span className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Breath &amp; Transition Assessment
              </span>
              <p className="text-xs text-slate-300 leading-relaxed">
                {coaching.breathAndPauseSummary}
              </p>
            </div>

            <div className="p-4 rounded-xl bg-dark-950/80 border border-slate-800/80 space-y-1.5">
              <span className="text-xs font-semibold text-cyan-300 flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5" />
                Vocal Resonance &amp; Energy
              </span>
              <p className="text-xs text-slate-300 leading-relaxed">
                {coaching.vocalToneSummary}
              </p>
            </div>
          </div>
        </div>

        <div className="bg-dark-900 border border-slate-800 rounded-2xl p-6 space-y-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-cyan-400" />
              3 Actionable Coaching Directives
            </h3>
            <span className="text-[11px] font-mono text-cyan-400/80">
              {session.audioUrl ? 'Gemini Native Audio' : 'Gemini 2.5 Flash'}
            </span>
          </div>

          <div className="space-y-3">
            {coaching.coachingTips.map((tip, idx) => (
              <div
                key={idx}
                className="flex items-start gap-3.5 p-3.5 rounded-xl bg-dark-950/80 border border-slate-800/80 text-xs text-slate-200 leading-relaxed"
              >
                <span className="flex-shrink-0 w-6 h-6 rounded-full bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 font-bold font-mono flex items-center justify-center text-xs">
                  {idx + 1}
                </span>
                <span className="pt-0.5">{tip}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
