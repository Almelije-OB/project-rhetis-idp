import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import type { TelemetryData, HardwareConfig, OutgoingCommand, ConnectionState } from '../types/telemetry';
import { WebSerialService } from '../services/serial';
import { ESP32Simulator } from '../services/simulator';

const CALIBRATION_DURATION_SEC = 15;
const DEFAULT_PAUSE_THRESHOLD_MS = 600;
const DEFAULT_FAST_SYLLABLE_RATE = 4.8;
const FAST_SUSTAIN_MS = 2000;
const SLOW_COOLDOWN_MS = 4000;
const HW_CONFIG_STORAGE_KEY = 'rhetis_hw_config_v2';

interface HardwareContextType {
  connectionState: ConnectionState;
  statusMessage: string;
  telemetry: TelemetryData;
  config: HardwareConfig;
  isCalibrating: boolean;
  calCountdown: number;
  isFastPace: boolean;
  recentRmsHistory: { ts: number; rms: number; speaking: boolean }[];
  isWebSerialSupported: boolean;
  connectSerial: () => Promise<boolean>;
  disconnectSerial: () => Promise<void>;
  toggleSimulator: (enable?: boolean) => void;
  sendCommand: (cmd: OutgoingCommand) => Promise<boolean>;
  updateConfig: (newConfig: Partial<HardwareConfig>) => Promise<boolean>;
  triggerCue: (type: 'slow' | 'breathe') => Promise<boolean>;
  startCalibration: () => Promise<boolean>;
  setManualFloor: (val: number) => Promise<boolean>;
  setPauseThresholdMs: (val: number) => Promise<boolean>;
  resetPauseThreshold: () => Promise<boolean>;
  resetSessionCounters: () => Promise<boolean>;
  subscribeTelemetry: (listener: (data: TelemetryData) => void) => () => void;
}

const DEFAULT_CONFIG: HardwareConfig = {
  maxSpeechSec: 15,
  pwmPct: 100,
  vadMult: 2.5,
  pauseThresholdMs: DEFAULT_PAUSE_THRESHOLD_MS,
  fastSyllableRate: DEFAULT_FAST_SYLLABLE_RATE,
};

const INITIAL_TELEMETRY: TelemetryData = {
  ts: 0,
  cal: false,
  rms: 0,
  floor: 0,
  speaking: false,
  contSec: 0,
  pauses: 0,
  pwm: 0,
  cue: 'none',
  syllableRate: 0,
  pace: 0,
};

const HardwareContext = createContext<HardwareContextType | null>(null);

export const HardwareProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [connectionState, setConnectionState] = useState<ConnectionState>('disconnected');
  const [statusMessage, setStatusMessage] = useState<string>(
    'ESP32-C3 disconnected. Connect via USB-C or enable Simulator.'
  );
  const [telemetry, setTelemetry] = useState<TelemetryData>(INITIAL_TELEMETRY);
  const [config, setConfig] = useState<HardwareConfig>(() => {
    try {
      const savedV2 = localStorage.getItem(HW_CONFIG_STORAGE_KEY);
      if (savedV2) {
        return { ...DEFAULT_CONFIG, ...JSON.parse(savedV2) };
      }
      const savedLegacy =
        localStorage.getItem('rhetis_hw_config') || localStorage.getItem('vocalpace_hw_config');
      if (savedLegacy) {
        const parsed = JSON.parse(savedLegacy);
        // Migrate non-PWM settings while adopting the new 100% max vibration default
        return {
          ...DEFAULT_CONFIG,
          maxSpeechSec: parsed.maxSpeechSec ?? DEFAULT_CONFIG.maxSpeechSec,
          vadMult: parsed.vadMult ?? DEFAULT_CONFIG.vadMult,
          pauseThresholdMs: parsed.pauseThresholdMs ?? DEFAULT_CONFIG.pauseThresholdMs,
        };
      }
    } catch {}
    return DEFAULT_CONFIG;
  });

  const [calCountdown, setCalCountdown] = useState<number>(CALIBRATION_DURATION_SEC);
  const [isFastPace, setIsFastPace] = useState<boolean>(false);
  const [recentRmsHistory, setRecentRmsHistory] = useState<
    { ts: number; rms: number; speaking: boolean }[]
  >([]);

  const serialServiceRef = useRef<WebSerialService | null>(null);
  const simulatorRef = useRef<ESP32Simulator | null>(null);
  const calTimerRef = useRef<number | null>(null);
  const telemetryListenersRef = useRef<Set<(data: TelemetryData) => void>>(new Set());

  // Refs for real-time fast-pace detection without stale closures
  const configRef = useRef<HardwareConfig>(config);
  const connectionStateRef = useRef<ConnectionState>(connectionState);
  const fastPaceStartMsRef = useRef<number | null>(null);
  const lastSlowCueMsRef = useRef<number>(0);

  useEffect(() => {
    configRef.current = config;
  }, [config]);

  useEffect(() => {
    connectionStateRef.current = connectionState;
  }, [connectionState]);

  const subscribeTelemetry = useCallback((listener: (data: TelemetryData) => void) => {
    telemetryListenersRef.current.add(listener);
    return () => {
      telemetryListenersRef.current.delete(listener);
    };
  }, []);

  // Initialize services
  useEffect(() => {
    const serial = new WebSerialService();
    const sim = new ESP32Simulator();

    serialServiceRef.current = serial;
    simulatorRef.current = sim;

    const handleTelemetry = (data: TelemetryData) => {
      const now = Date.now();
      const fastThresh = configRef.current.fastSyllableRate;
      const fastWpmThresh = Math.round(fastThresh * 40);

      if (data.cue === 'slow') {
        lastSlowCueMsRef.current = now;
      }

      const isCurrentlyFast =
        data.speaking &&
        ((typeof data.syllableRate === 'number' && data.syllableRate >= fastThresh) ||
          (typeof data.pace === 'number' && data.pace >= fastWpmThresh));

      if (isCurrentlyFast) {
        if (fastPaceStartMsRef.current === null) {
          fastPaceStartMsRef.current = now;
        }
        const sustainedMs = now - fastPaceStartMsRef.current;
        const sustained = sustainedMs >= FAST_SUSTAIN_MS;
        setIsFastPace(sustained);

        // Fallback trigger from web app if ESP32 hasn't already fired slow/breathe within cooldown
        if (
          sustained &&
          data.cue !== 'slow' &&
          data.cue !== 'breathe' &&
          now - lastSlowCueMsRef.current >= SLOW_COOLDOWN_MS
        ) {
          lastSlowCueMsRef.current = now;
          if (connectionStateRef.current === 'connected') {
            serial.sendCommand({ cmd: 'cue', type: 'slow' });
          } else if (connectionStateRef.current === 'simulator') {
            sim.sendCommand({ cmd: 'cue', type: 'slow' });
          }
        }
      } else {
        fastPaceStartMsRef.current = null;
        setIsFastPace(false);
      }

      telemetryListenersRef.current.forEach((listener) => {
        try {
          listener(data);
        } catch (err) {
          console.error('Telemetry subscriber error:', err);
        }
      });

      setTelemetry(data);
      setRecentRmsHistory((prev) => {
        const next = [...prev, { ts: data.ts, rms: data.rms, speaking: data.speaking }];
        if (next.length > 50) next.shift(); // retain last 50 data points (~2.5s at 20Hz)
        return next;
      });
    };

    serial.setCallbacks(handleTelemetry, (status, message) => {
      setConnectionState(status);
      if (message) setStatusMessage(message);
    });

    sim.setCallback(handleTelemetry);

    return () => {
      serial.disconnect();
      sim.stop();
    };
  }, []);

  // Sync 15-second calibration countdown
  useEffect(() => {
    if (telemetry.cal) {
      if (!calTimerRef.current) {
        setCalCountdown(CALIBRATION_DURATION_SEC);
        const startTime = Date.now();
        calTimerRef.current = window.setInterval(() => {
          const elapsed = (Date.now() - startTime) / 1000;
          const remaining = Math.max(0, Math.ceil(CALIBRATION_DURATION_SEC - elapsed));
          setCalCountdown(remaining);
          if (remaining <= 0 && calTimerRef.current) {
            clearInterval(calTimerRef.current);
            calTimerRef.current = null;
          }
        }, 200);
      }
    } else {
      if (calTimerRef.current) {
        clearInterval(calTimerRef.current);
        calTimerRef.current = null;
      }
      setCalCountdown(CALIBRATION_DURATION_SEC);
    }
  }, [telemetry.cal]);

  const sendCommand = useCallback(
    async (cmd: OutgoingCommand): Promise<boolean> => {
      if (connectionState === 'connected' && serialServiceRef.current) {
        return await serialServiceRef.current.sendCommand(cmd);
      } else if (connectionState === 'simulator' && simulatorRef.current) {
        simulatorRef.current.sendCommand(cmd);
        return true;
      }
      return false;
    },
    [connectionState]
  );

  const connectSerial = useCallback(async (): Promise<boolean> => {
    if (!serialServiceRef.current) return false;

    if (simulatorRef.current) {
      simulatorRef.current.stop();
    }

    const success = await serialServiceRef.current.connect();
    if (success) {
      await serialServiceRef.current.sendCommand({
        cmd: 'config',
        maxSpeechSec: config.maxSpeechSec,
        pwmPct: config.pwmPct,
        vadMult: config.vadMult,
        fastSyllableRate: config.fastSyllableRate,
      });
      await serialServiceRef.current.sendCommand({
        cmd: 'set_pause_ms',
        val: config.pauseThresholdMs,
      });
    } else {
      setStatusMessage('Connection failed. You can enable Demo Simulator anytime.');
    }
    return success;
  }, [config]);

  const disconnectSerial = useCallback(async (): Promise<void> => {
    if (serialServiceRef.current) {
      await serialServiceRef.current.disconnect();
    }
    setIsFastPace(false);
    fastPaceStartMsRef.current = null;
    setConnectionState('disconnected');
    setStatusMessage('Hardware disconnected');
  }, []);

  const toggleSimulator = useCallback(
    (enable?: boolean) => {
      const shouldEnable = enable !== undefined ? enable : connectionState !== 'simulator';

      if (shouldEnable) {
        if (serialServiceRef.current) {
          serialServiceRef.current.disconnect();
        }
        if (simulatorRef.current) {
          simulatorRef.current.start();
          simulatorRef.current.sendCommand({
            cmd: 'config',
            maxSpeechSec: config.maxSpeechSec,
            pwmPct: config.pwmPct,
            vadMult: config.vadMult,
            fastSyllableRate: config.fastSyllableRate,
          });
          simulatorRef.current.sendCommand({
            cmd: 'set_pause_ms',
            val: config.pauseThresholdMs,
          });
        }
        setConnectionState('simulator');
        setStatusMessage('Demo Simulator active (20 Hz Mock Telemetry)');
      } else {
        if (simulatorRef.current) {
          simulatorRef.current.stop();
        }
        setIsFastPace(false);
        fastPaceStartMsRef.current = null;
        setConnectionState('disconnected');
        setStatusMessage('Hardware disconnected');
      }
    },
    [connectionState, config]
  );

  const updateConfig = useCallback(
    async (newConfig: Partial<HardwareConfig>): Promise<boolean> => {
      const merged = { ...config, ...newConfig };
      setConfig(merged);
      try {
        localStorage.setItem(HW_CONFIG_STORAGE_KEY, JSON.stringify(merged));
      } catch {}

      return await sendCommand({
        cmd: 'config',
        maxSpeechSec: merged.maxSpeechSec,
        pwmPct: merged.pwmPct,
        vadMult: merged.vadMult,
        fastSyllableRate: merged.fastSyllableRate,
      });
    },
    [config, sendCommand]
  );

  const triggerCue = useCallback(
    async (type: 'slow' | 'breathe'): Promise<boolean> => {
      if (type === 'slow') {
        lastSlowCueMsRef.current = Date.now();
      }
      return await sendCommand({ cmd: 'cue', type });
    },
    [sendCommand]
  );

  const startCalibration = useCallback(async (): Promise<boolean> => {
    return await sendCommand({ cmd: 'calibrate_15s' });
  }, [sendCommand]);

  const setManualFloor = useCallback(
    async (val: number): Promise<boolean> => {
      const clamped = Math.min(5000, Math.max(100, Math.round(val)));
      setTelemetry((prev) => ({ ...prev, floor: clamped, cal: false }));
      return await sendCommand({ cmd: 'set_floor', val: clamped });
    },
    [sendCommand]
  );

  const setPauseThresholdMs = useCallback(
    async (val: number): Promise<boolean> => {
      const clamped = Math.min(1200, Math.max(350, Math.round(val)));
      const merged = { ...config, pauseThresholdMs: clamped };
      setConfig(merged);
      try {
        localStorage.setItem(HW_CONFIG_STORAGE_KEY, JSON.stringify(merged));
      } catch {}
      return await sendCommand({ cmd: 'set_pause_ms', val: clamped });
    },
    [config, sendCommand]
  );

  const resetPauseThreshold = useCallback(async (): Promise<boolean> => {
    return await setPauseThresholdMs(DEFAULT_PAUSE_THRESHOLD_MS);
  }, [setPauseThresholdMs]);

  const resetSessionCounters = useCallback(async (): Promise<boolean> => {
    fastPaceStartMsRef.current = null;
    lastSlowCueMsRef.current = 0;
    setIsFastPace(false);
    return await sendCommand({ cmd: 'reset' });
  }, [sendCommand]);

  const isWebSerialSupported = serialServiceRef.current?.isSupported() ?? false;

  return (
    <HardwareContext.Provider
      value={{
        connectionState,
        statusMessage,
        telemetry,
        config,
        isCalibrating: telemetry.cal,
        calCountdown,
        isFastPace,
        recentRmsHistory,
        isWebSerialSupported,
        connectSerial,
        disconnectSerial,
        toggleSimulator,
        sendCommand,
        updateConfig,
        triggerCue,
        startCalibration,
        setManualFloor,
        setPauseThresholdMs,
        resetPauseThreshold,
        resetSessionCounters,
        subscribeTelemetry,
      }}
    >
      {children}
    </HardwareContext.Provider>
  );
};

export const useHardware = () => {
  const context = useContext(HardwareContext);
  if (!context) {
    throw new Error('useHardware must be used within a HardwareProvider');
  }
  return context;
};
