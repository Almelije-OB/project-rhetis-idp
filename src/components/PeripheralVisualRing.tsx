import React, { useMemo } from 'react';
import { useHardware } from '../context/HardwareContext';
import { Wind, AlertCircle, CheckCircle2 } from 'lucide-react';

interface PeripheralVisualRingProps {
  children: React.ReactNode;
  isRecording?: boolean;
}

export const PeripheralVisualRing: React.FC<PeripheralVisualRingProps> = ({
  children,
  isRecording,
}) => {
  const { telemetry, config, isFastPace } = useHardware();

  const isFastTriggered =
    isFastPace ||
    (telemetry.cue === 'slow' && telemetry.contSec < config.maxSpeechSec * 0.75);

  // Determine visual ring state
  const ringState = useMemo(() => {
    if (!isRecording && !telemetry.speaking && telemetry.cue === 'none' && !isFastPace) {
      return 'idle';
    }

    if (telemetry.cue === 'breathe' || telemetry.contSec >= config.maxSpeechSec) {
      return 'blue'; // Cue triggered: prompts a calm breath
    }

    if (
      telemetry.cue === 'slow' ||
      isFastPace ||
      telemetry.contSec >= config.maxSpeechSec * 0.75
    ) {
      return 'amber'; // Slow down (fast speech or approaching threshold)
    }

    if (telemetry.speaking || isRecording) {
      return 'green'; // Steady speaking
    }

    return 'idle';
  }, [
    telemetry.cue,
    telemetry.contSec,
    telemetry.speaking,
    config.maxSpeechSec,
    isRecording,
    isFastPace,
  ]);

  // Visual classes and status badge details
  const configMap = {
    idle: {
      borderClass: 'border-slate-800/80 shadow-[0_0_20px_-5px_rgba(30,41,59,0.3)]',
      badgeBg: 'bg-slate-900/90 border-slate-700/60 text-slate-400',
      text: 'Standby — Ready to Speak',
      icon: CheckCircle2,
      dotColor: 'bg-slate-500',
      accentColor: 'text-slate-400',
    },
    green: {
      borderClass:
        'border-emerald-500/80 shadow-[0_0_40px_2px_rgba(16,185,129,0.28)] ring-1 ring-emerald-500/40',
      badgeBg: 'bg-emerald-950/90 border-emerald-500/60 text-emerald-300',
      text: 'Steady Cadence — Vocal Projection Good',
      icon: CheckCircle2,
      dotColor: 'bg-emerald-400 animate-pulse',
      accentColor: 'text-emerald-400',
    },
    amber: {
      borderClass:
        'border-amber-500/90 shadow-[0_0_55px_6px_rgba(245,158,11,0.38)] ring-2 ring-amber-500/60',
      badgeBg: 'bg-amber-950/90 border-amber-500/70 text-amber-200',
      text: isFastTriggered
        ? 'Slow Down — Fast Speaking Pace Detected'
        : 'Threshold Approaching — Prepare Natural Pause',
      icon: AlertCircle,
      dotColor: 'bg-amber-400 animate-ping',
      accentColor: 'text-amber-400',
    },
    blue: {
      borderClass:
        'border-cyan-400 shadow-[0_0_75px_12px_rgba(6,182,212,0.45)] ring-2 ring-cyan-400/80 animate-ring-breath',
      badgeBg: 'bg-cyan-950/95 border-cyan-400 text-cyan-200 shadow-lg shadow-cyan-900/50',
      text: 'Inhale Calmer Breath (Haptic Cue Active)',
      icon: Wind,
      dotColor: 'bg-cyan-300 animate-pulse',
      accentColor: 'text-cyan-300',
    },
  };

  const currentConfig = configMap[ringState];
  const StatusIcon = currentConfig.icon;
  const hasLivePace =
    telemetry.speaking && typeof telemetry.syllableRate === 'number' && telemetry.syllableRate > 0;

  return (
    <div className="relative w-full rounded-2xl transition-all duration-500 ease-out">
      {/* Outer Glow Halo */}
      <div
        className={`absolute -inset-[2px] rounded-2xl pointer-events-none transition-all duration-700 ${currentConfig.borderClass}`}
      />

      {/* Floating State Ribbon */}
      <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 z-20 transition-all duration-300">
        <div
          className={`flex items-center gap-2 px-3.5 py-1 rounded-full text-xs font-medium tracking-wide border shadow-xl backdrop-blur-md transition-all duration-300 whitespace-nowrap ${currentConfig.badgeBg}`}
        >
          <span className={`w-2 h-2 rounded-full ${currentConfig.dotColor}`} />
          <StatusIcon className={`w-3.5 h-3.5 ${currentConfig.accentColor}`} />
          <span>{currentConfig.text}</span>
          {ringState !== 'idle' && (
            <span className="text-[10px] opacity-80 font-mono ml-1">
              {telemetry.contSec.toFixed(1)}s / {config.maxSpeechSec}s
              {hasLivePace &&
                ` · ${telemetry.pace ?? Math.round((telemetry.syllableRate ?? 0) * 40)} WPM (${(
                  telemetry.syllableRate ?? 0
                ).toFixed(1)} syl/s)`}
            </span>
          )}
        </div>
      </div>

      {/* Inner Practice View Content */}
      <div className="relative z-10 w-full bg-dark-900/90 backdrop-blur-md rounded-2xl border border-slate-800/80 p-6 md:p-8">
        {children}
      </div>
    </div>
  );
};
