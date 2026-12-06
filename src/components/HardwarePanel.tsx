import React, { useState, useEffect, useRef } from 'react';
import { useHardware } from '../context/HardwareContext';
import { BreathPauseCalibrationModal } from './BreathPauseCalibrationModal';
import {
  Cpu,
  Usb,
  Sliders,
  RotateCcw,
  Zap,
  Activity,
  Terminal,
  AlertTriangle,
  Wind,
} from 'lucide-react';

export const HardwarePanel: React.FC = () => {
  const {
    connectionState,
    statusMessage,
    telemetry,
    config,
    isCalibrating,
    calCountdown,
    isWebSerialSupported,
    connectSerial,
    disconnectSerial,
    toggleSimulator,
    updateConfig,
    triggerCue,
    startCalibration,
    setManualFloor,
    resetPauseThreshold,
    resetSessionCounters,
  } = useHardware();

  const [showRawFeed, setShowRawFeed] = useState(false);
  const [showWiringGuide, setShowWiringGuide] = useState(false);
  const [isPauseCalOpen, setIsPauseCalOpen] = useState(false);

  const [floorDraft, setFloorDraft] = useState<string>(() =>
    String(Math.round(telemetry.floor || 300))
  );
  const isEditingFloorRef = useRef(false);

  useEffect(() => {
    if (!isEditingFloorRef.current) {
      setFloorDraft(String(Math.round(telemetry.floor)));
    }
  }, [telemetry.floor]);

  const handlePwmChange = (val: number) => {
    updateConfig({ pwmPct: val });
  };

  const handleMaxSpeechChange = (val: number) => {
    updateConfig({ maxSpeechSec: val });
  };

  const handleVadChange = (val: number) => {
    updateConfig({ vadMult: val });
  };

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

  const floorSliderVal = Math.min(5000, Math.max(100, Math.round(telemetry.floor || 100)));

  return (
    <div className="space-y-6">
      {/* Top Hardware Status Header */}
      <div className="bg-dark-900 border border-slate-800 rounded-2xl p-6">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="p-3 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-cyan-400">
              <Cpu className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h2 className="text-lg font-bold text-slate-100">ESP32-C3 Super Mini Telemetry</h2>
                {connectionState === 'connected' && (
                  <span className="flex items-center gap-1 text-xs px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 font-mono">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                    Connected 115200 (8N1)
                  </span>
                )}
                {connectionState === 'simulator' && (
                  <span className="flex items-center gap-1 text-xs px-2.5 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-500/40 text-cyan-300 font-mono">
                    <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse" />
                    Demo Simulator (20 Hz)
                  </span>
                )}
                {connectionState === 'disconnected' && (
                  <span className="flex items-center gap-1 text-xs px-2.5 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-400 font-mono">
                    <span className="w-2 h-2 rounded-full bg-slate-500" />
                    Disconnected
                  </span>
                )}
                {connectionState === 'connecting' && (
                  <span className="flex items-center gap-1 text-xs px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/40 text-amber-300 font-mono">
                    <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
                    Connecting...
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 mt-1">{statusMessage}</p>
            </div>
          </div>

          {/* Connection Actions */}
          <div className="flex flex-wrap items-center gap-3">
            {connectionState !== 'connected' ? (
              <button
                onClick={() => connectSerial()}
                disabled={!isWebSerialSupported}
                className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 active:scale-95 transition-all disabled:opacity-50 shadow-lg shadow-cyan-500/20"
              >
                <Usb className="w-4 h-4" />
                Connect ESP32-C3 (USB-C)
              </button>
            ) : (
              <button
                onClick={() => disconnectSerial()}
                className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 active:scale-95 transition-all border border-slate-700"
              >
                <RotateCcw className="w-4 h-4" />
                Disconnect Port
              </button>
            )}

            {/* Toggle Simulator */}
            <button
              onClick={() => toggleSimulator()}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold transition-all border ${
                connectionState === 'simulator'
                  ? 'border-cyan-500/50 bg-cyan-500/20 text-cyan-200'
                  : 'border-slate-800 bg-dark-950 text-slate-300 hover:bg-slate-850'
              }`}
            >
              <Activity className="w-4 h-4 text-cyan-400" />
              {connectionState === 'simulator' ? 'Disable Simulator' : 'Enable 20Hz Simulator'}
            </button>
          </div>
        </div>

        {!isWebSerialSupported && (
          <div className="mt-4 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center gap-2 text-xs text-amber-300">
            <AlertTriangle className="w-4 h-4 flex-shrink-0" />
            <span>
              Web Serial API is not supported in this browser. Please open in Google Chrome or Microsoft Edge to connect continuous USB hardware. Demo Simulator is fully operational!
            </span>
          </div>
        )}
      </div>

      {/* Main Configuration Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Hardware Threshold & Motor PWM Controls */}
        <div className="bg-dark-900 border border-slate-800 rounded-2xl p-6 space-y-6">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
              <Sliders className="w-4 h-4 text-cyan-400" />
              ESP32-C3 Thresholds &amp; Motor PWM
            </h3>
            <span className="text-[11px] font-mono text-slate-500">Live JSON Synced</span>
          </div>

          {/* Motor PWM Intensity Slider */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-300 font-medium">Haptic Motor Intensity (PWM)</span>
              <span className="font-mono text-amber-400 font-bold">{config.pwmPct}%</span>
            </div>
            <input
              type="range"
              min="40"
              max="100"
              step="1"
              value={config.pwmPct}
              onChange={(e) => handlePwmChange(Number(e.target.value))}
              className="w-full accent-amber-400 cursor-pointer h-2 bg-slate-800 rounded-lg"
            />
            <div className="flex justify-between text-[10px] text-slate-500 font-mono">
              <span>40% (Gentle)</span>
              <span>70% (Medium)</span>
              <span>100% (Max Power)</span>
            </div>
          </div>

          {/* Max Continuous Speech Slider */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-300 font-medium">Max Continuous Speech Threshold</span>
              <span className="font-mono text-cyan-400 font-bold">{config.maxSpeechSec} sec</span>
            </div>
            <input
              type="range"
              min="8"
              max="30"
              step="1"
              value={config.maxSpeechSec}
              onChange={(e) => handleMaxSpeechChange(Number(e.target.value))}
              className="w-full accent-cyan-400 cursor-pointer h-2 bg-slate-800 rounded-lg"
            />
            <div className="flex justify-between text-[10px] text-slate-500 font-mono">
              <span>8s (Fast cadence training)</span>
              <span>15s (Standard speech)</span>
              <span>30s (Extended monologue)</span>
            </div>
          </div>

          {/* VAD Sensitivity Multiplier Slider */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-300 font-medium">Voice Activity (VAD) Gate Multiplier</span>
              <span className="font-mono text-emerald-400 font-bold">{config.vadMult.toFixed(1)}x</span>
            </div>
            <input
              type="range"
              min="1.5"
              max="5.0"
              step="0.1"
              value={config.vadMult}
              onChange={(e) => handleVadChange(Number(e.target.value))}
              className="w-full accent-emerald-400 cursor-pointer h-2 bg-slate-800 rounded-lg"
            />
            <div className="flex justify-between text-[10px] text-slate-500 font-mono">
              <span>1.5x (Quiet room)</span>
              <span>2.5x (Optimal default)</span>
              <span>5.0x (Noisy environment)</span>
            </div>
          </div>

          {/* Fast-Speech Slow-Down Threshold Slider */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-300 font-medium">Fast-Speech Slow-Down Threshold</span>
              <span className="font-mono text-amber-300 font-bold">
                {config.fastSyllableRate.toFixed(1)} syl/s (~{Math.round(config.fastSyllableRate * 40)} WPM)
              </span>
            </div>
            <input
              type="range"
              min="3.5"
              max="6.5"
              step="0.1"
              value={config.fastSyllableRate}
              onChange={(e) => updateConfig({ fastSyllableRate: Number(e.target.value) })}
              className="w-full accent-amber-400 cursor-pointer h-2 bg-slate-800 rounded-lg"
            />
            <div className="flex justify-between text-[10px] text-slate-500 font-mono">
              <span>3.5 syl/s (~140 WPM)</span>
              <span>4.8 syl/s (~192 WPM)</span>
              <span>6.5 syl/s (~260 WPM)</span>
            </div>
          </div>

          {/* Manual Ambient Floor Adjustment */}
          <div className="space-y-2 pt-2 border-t border-slate-800/80">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-300 font-medium">Manual Ambient Floor (RMS)</span>
              <div className="flex items-center gap-1.5">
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
                  className="w-20 bg-slate-950 border border-slate-700 rounded-lg px-2 py-0.5 text-right font-mono text-cyan-300 font-bold focus:outline-none focus:ring-1 focus:ring-cyan-500"
                />
                <span className="text-[11px] font-mono text-slate-500">RMS</span>
              </div>
            </div>
            <input
              type="range"
              min={100}
              max={5000}
              step={25}
              value={floorSliderVal}
              onChange={(e) => handleFloorSliderChange(Number(e.target.value))}
              className="w-full accent-cyan-400 cursor-pointer h-2 bg-slate-800 rounded-lg"
            />
            <div className="flex justify-between text-[10px] text-slate-500 font-mono">
              <span>100 RMS</span>
              <span>VAD Gate: {(telemetry.floor * config.vadMult).toFixed(0)} RMS</span>
              <span>5000 RMS</span>
            </div>
          </div>

          {/* Breath Pause Threshold Summary */}
          <div className="p-3.5 rounded-xl bg-dark-950 border border-slate-800/90 flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                <Wind className="w-3.5 h-3.5 text-emerald-400" />
                Breath Pause Threshold
              </span>
              <span className="text-[11px] font-mono text-emerald-300">
                &gt;= {(config.pauseThresholdMs / 1000).toFixed(2)}s ({config.pauseThresholdMs} ms)
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setIsPauseCalOpen(true)}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 transition-colors"
              >
                Calibrate Breath Pause
              </button>
              {config.pauseThresholdMs !== 600 && (
                <button
                  onClick={() => resetPauseThreshold()}
                  className="px-2.5 py-1.5 rounded-lg text-[11px] border border-slate-700 text-slate-300 hover:bg-slate-800 transition-colors"
                >
                  Reset 0.6s
                </button>
              )}
            </div>
          </div>

          {/* Calibration & Counter Reset Buttons */}
          <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
            <button
              onClick={() => startCalibration()}
              disabled={isCalibrating}
              className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 transition-colors disabled:opacity-50"
            >
              <Zap className="w-3.5 h-3.5" />
              {isCalibrating ? `Calibrating Floor (${calCountdown}s)...` : 'Run 15s Ambient Calibration'}
            </button>

            <button
              onClick={() => resetSessionCounters()}
              className="flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium text-slate-400 hover:text-slate-200 border border-slate-800 hover:bg-slate-800/50 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Counters
            </button>
          </div>
        </div>

        {/* Manual Haptic Cue Testing & Remote Dispatch */}
        <div className="bg-dark-900 border border-slate-800 rounded-2xl p-6 flex flex-col justify-between space-y-6">
          <div>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
                <Zap className="w-4 h-4 text-amber-400" />
                Haptic Vibration Test Bench
              </h3>
              <span className="text-[11px] text-slate-500 font-mono">Manual Verification</span>
            </div>

            <p className="text-xs text-slate-400 leading-relaxed mb-6">
              Send immediate physical test pulses to the ERM vibration motor on the ESP32-C3 breadboard. This validates motor driving circuitry, transistor gate response, and tactile sensation before beginning a full practice session.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="bg-dark-950 border border-amber-500/30 rounded-xl p-4 flex flex-col justify-between">
                <div>
                  <div className="text-xs font-semibold text-amber-300 flex items-center gap-1.5 mb-1">
                    <span className="w-2 h-2 rounded-full bg-amber-400" />
                    Slow Down Cue
                  </div>
                  <p className="text-[11px] text-slate-400 leading-normal">
                    1 strong pulse (300ms @ full PWM). Triggered by sustained fast speaking pace or reaching 75% of continuous speech limit.
                  </p>
                </div>
                <button
                  onClick={() => triggerCue('slow')}
                  className="mt-4 w-full py-2.5 rounded-lg text-xs font-semibold bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 active:scale-95 transition-all"
                >
                  Trigger Slow Down (1 Pulse)
                </button>
              </div>

              <div className="bg-dark-950 border border-cyan-500/30 rounded-xl p-4 flex flex-col justify-between">
                <div>
                  <div className="text-xs font-semibold text-cyan-300 flex items-center gap-1.5 mb-1">
                    <span className="w-2 h-2 rounded-full bg-cyan-400" />
                    Breathe Cue
                  </div>
                  <p className="text-[11px] text-slate-400 leading-normal">
                    2 distinct rhythmic pulses (240ms ON / 180ms OFF / 240ms ON @ full PWM). Prompts a calm diaphragm inhale.
                  </p>
                </div>
                <button
                  onClick={() => triggerCue('breathe')}
                  className="mt-4 w-full py-2.5 rounded-lg text-xs font-semibold bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 active:scale-95 transition-all"
                >
                  Trigger Breathe (2 Pulses)
                </button>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-4 border-t border-slate-800 text-xs">
            <button
              onClick={() => setShowWiringGuide(!showWiringGuide)}
              className="text-cyan-400 hover:text-cyan-300 underline font-medium"
            >
              {showWiringGuide ? 'Hide Breadboard Pinout Guide' : 'View ESP32-C3 Breadboard Wiring'}
            </button>
            <button
              onClick={() => setShowRawFeed(!showRawFeed)}
              className="text-slate-400 hover:text-slate-200 flex items-center gap-1.5 font-mono text-[11px]"
            >
              <Terminal className="w-3.5 h-3.5" />
              {showRawFeed ? 'Hide Raw Feed' : 'Inspect 20Hz Telemetry'}
            </button>
          </div>
        </div>
      </div>

      {/* Raw 20Hz Telemetry Feed (Toggleable) */}
      {showRawFeed && (
        <div className="bg-slate-950 border border-slate-800 rounded-2xl p-5 space-y-3 font-mono text-xs">
          <div className="flex items-center justify-between text-slate-400">
            <span className="flex items-center gap-2">
              <Terminal className="w-4 h-4 text-cyan-400" />
              Live Serial Telemetry Stream (20 Hz Incoming)
            </span>
            <span className="text-emerald-400 text-[11px]">JSON Validated</span>
          </div>
          <pre className="p-4 bg-dark-950 rounded-xl text-cyan-300 overflow-x-auto border border-slate-800/80 text-[12px] leading-relaxed">
            {JSON.stringify(telemetry, null, 2)}
          </pre>
        </div>
      )}

      {/* Breadboard Wiring & Pinout Guide (Toggleable) */}
      {showWiringGuide && (
        <div className="bg-dark-900 border border-cyan-500/30 rounded-2xl p-6 space-y-4 text-xs text-slate-300">
          <div className="flex items-center gap-2 text-sm font-bold text-cyan-300">
            <Cpu className="w-4 h-4" />
            ESP32-C3 Super Mini + INMP441 + Haptic Motor Wiring
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-3.5 bg-dark-950 rounded-xl border border-slate-800 space-y-2">
              <span className="font-semibold text-slate-100 block">INMP441 MEMS Microphone (I2S):</span>
              <ul className="space-y-1 text-slate-400 font-mono text-[11px]">
                <li>• VDD → 3.3V</li>
                <li>• GND → GND</li>
                <li>• SCK (Bit Clock / BCLK) → GPIO 4</li>
                <li>• WS (Word Select / LRCLK) → GPIO 5</li>
                <li>• SD (Serial Data) → GPIO 6</li>
                <li>• L/R → GND (Left Channel Audio)</li>
              </ul>
            </div>
            <div className="p-3.5 bg-dark-950 rounded-xl border border-slate-800 space-y-2">
              <span className="font-semibold text-slate-100 block">1027 ERM Haptic Motor:</span>
              <ul className="space-y-1 text-slate-400 font-mono text-[11px]">
                <li>• PWM Signal → GPIO 7 (IO7, LEDC ch 0, 5 kHz)</li>
                <li>• Driver → 2N2222 NPN + 1kΩ base resistor</li>
                <li>• Flyback Diode → 1N4007 across motor pins</li>
                <li>• USB Connection → USB Type-C (CDC On Boot: Enabled)</li>
                <li>• Serial Baud Rate → 115200 (8N1)</li>
              </ul>
            </div>
          </div>
        </div>
      )}

      <BreathPauseCalibrationModal
        isOpen={isPauseCalOpen}
        onClose={() => setIsPauseCalOpen(false)}
      />
    </div>
  );
};
