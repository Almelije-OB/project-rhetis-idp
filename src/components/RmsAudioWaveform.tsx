import React, { useRef, useEffect } from 'react';
import { useHardware } from '../context/HardwareContext';

interface RmsAudioWaveformProps {
  height?: number;
}

export const RmsAudioWaveform: React.FC<RmsAudioWaveformProps> = ({ height = 120 }) => {
  const { telemetry, config, recentRmsHistory } = useHardware();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const vadThreshold = telemetry.floor * config.vadMult;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Handle high-DPI
    const dpr = window.devicePixelRatio || 1;
    const width = canvas.parentElement?.clientWidth || 500;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    ctx.clearRect(0, 0, width, height);

    // Max dynamic RMS scale
    const maxRms = Math.max(1200, vadThreshold * 2.2, telemetry.rms * 1.2);

    // 1. Draw noise floor line
    const floorY = height - (telemetry.floor / maxRms) * height;
    ctx.strokeStyle = 'rgba(100, 116, 139, 0.4)';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, floorY);
    ctx.lineTo(width, floorY);
    ctx.stroke();

    // 2. Draw VAD threshold line
    const vadY = height - (vadThreshold / maxRms) * height;
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.5)';
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(0, vadY);
    ctx.lineTo(width, vadY);
    ctx.stroke();
    ctx.setLineDash([]); // reset dash

    // 3. Draw Historical RMS Waveform bars / area
    const count = recentRmsHistory.length;
    if (count > 1) {
      const barWidth = width / count;

      // Gradient for speech
      const gradient = ctx.createLinearGradient(0, height, 0, 0);
      gradient.addColorStop(0, 'rgba(6, 182, 212, 0.15)');
      gradient.addColorStop(0.6, 'rgba(16, 185, 129, 0.4)');
      gradient.addColorStop(1, 'rgba(6, 182, 212, 0.8)');

      // Draw filled waveform
      ctx.beginPath();
      ctx.moveTo(0, height);

      recentRmsHistory.forEach((point, i) => {
        const x = i * barWidth;
        const normalized = Math.min(1, point.rms / maxRms);
        const y = height - normalized * (height - 8);
        ctx.lineTo(x, y);
      });

      ctx.lineTo(width, height);
      ctx.closePath();
      ctx.fillStyle = gradient;
      ctx.fill();

      // Draw top contour stroke
      ctx.beginPath();
      recentRmsHistory.forEach((point, i) => {
        const x = i * barWidth;
        const normalized = Math.min(1, point.rms / maxRms);
        const y = height - normalized * (height - 8);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });

      ctx.strokeStyle = telemetry.speaking ? '#10b981' : '#06b6d4';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }, [recentRmsHistory, telemetry.floor, telemetry.rms, telemetry.speaking, vadThreshold, height]);

  return (
    <div className="bg-dark-950/70 border border-slate-800/80 rounded-xl p-4">
      {/* Top Header Information */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-2 text-xs">
        <div className="flex items-center gap-2">
          <div
            className={`w-2.5 h-2.5 rounded-full ${
              telemetry.speaking ? 'bg-emerald-400 animate-pulse' : 'bg-slate-600'
            }`}
          />
          <span className="font-medium text-slate-300">
            {telemetry.speaking ? 'Voice Activity Detected' : 'Silence / Breath Gap'}
          </span>
          <span className="text-slate-500 font-mono text-[11px]">
            ({telemetry.rms.toFixed(0)} RMS)
          </span>
        </div>

        <div className="flex items-center gap-4 text-[11px] text-slate-400 font-mono">
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-0.5 bg-slate-500 inline-block border-dashed" />
            <span>Floor: {telemetry.floor.toFixed(0)}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-0.5 bg-amber-500 inline-block" />
            <span>VAD Gate: {vadThreshold.toFixed(0)} ({config.vadMult}x)</span>
          </div>
        </div>
      </div>

      {/* Canvas container */}
      <div className="relative w-full rounded-lg overflow-hidden bg-slate-950/90 border border-slate-800/50">
        <canvas
          ref={canvasRef}
          style={{ width: '100%', height: `${height}px`, display: 'block' }}
        />

        {/* Live level bar indicator on right edge */}
        <div className="absolute right-2 top-2 bottom-2 w-1.5 bg-slate-800/80 rounded-full overflow-hidden flex flex-col justify-end">
          <div
            className={`w-full transition-all duration-75 rounded-full ${
              telemetry.speaking ? 'bg-gradient-to-t from-emerald-500 to-cyan-400' : 'bg-slate-600'
            }`}
            style={{
              height: `${Math.min(100, (telemetry.rms / Math.max(100, vadThreshold * 1.8)) * 100)}%`,
            }}
          />
        </div>
      </div>
    </div>
  );
};
