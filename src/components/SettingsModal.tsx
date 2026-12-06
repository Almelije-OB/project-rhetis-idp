import React, { useState, useEffect } from 'react';
import { StorageService } from '../services/storage';
import type { UserSettings } from '../services/storage';
import {
  X,
  Key,
  Eye,
  EyeOff,
  Save,
  Check,
  Shield,
  Sliders,
} from 'lucide-react';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: UserSettings;
  onSaveSettings: (settings: UserSettings) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  settings,
  onSaveSettings,
}) => {
  const [apiKey, setApiKey] = useState(settings.geminiApiKey || '');
  const [showKey, setShowKey] = useState(false);
  const [mockAI, setMockAI] = useState(settings.mockAIMode);
  const [useLaptopMic, setUseLaptopMic] = useState(Boolean(settings.useLaptopMicFallback));
  const [wpm, setWpm] = useState(settings.teleprompterWpm || 140);
  const [fontSize, setFontSize] = useState(settings.teleprompterFontSize || 26);
  const [savedSuccess, setSavedSuccess] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setApiKey(settings.geminiApiKey || '');
      setMockAI(settings.mockAIMode);
      setUseLaptopMic(Boolean(settings.useLaptopMicFallback));
      setWpm(settings.teleprompterWpm || 140);
      setFontSize(settings.teleprompterFontSize || 26);
    }
  }, [isOpen, settings]);

  if (!isOpen) return null;

  const handleSave = () => {
    const updated: UserSettings = {
      ...settings,
      geminiApiKey: apiKey.trim(),
      mockAIMode: mockAI,
      useLaptopMicFallback: useLaptopMic,
      teleprompterWpm: wpm,
      teleprompterFontSize: fontSize,
    };
    StorageService.saveSettings(updated);
    onSaveSettings(updated);
    setSavedSuccess(true);
    setTimeout(() => {
      setSavedSuccess(false);
      onClose();
    }, 600);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in">
      <div className="bg-dark-900 border border-slate-800 rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl space-y-6 p-6">
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-cyan-500/10 text-cyan-400 border border-cyan-500/30">
              <Sliders className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-100">Application Settings</h2>
              <p className="text-xs text-slate-400">Gemini Native Audio API & Preferences</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Gemini API Key Configuration */}
        <div className="space-y-4 text-xs">
          <div>
            <label className="block text-slate-300 font-semibold mb-1.5 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <Key className="w-3.5 h-3.5 text-cyan-400" />
                Gemini API Key (gemini-2.5-flash)
              </span>
              <span className="text-[11px] text-slate-500 font-normal">
                or via .env VITE_GEMINI_API_KEY
              </span>
            </label>
            <div className="relative">
              <input
                type={showKey ? 'text' : 'password'}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="AIzaSy..."
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 pr-10 text-slate-100 font-mono text-xs focus:outline-none focus:ring-1 focus:ring-cyan-500"
              />
              <button
                type="button"
                onClick={() => setShowKey(!showKey)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
              >
                {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <p className="text-[11px] text-slate-500 mt-1">
              Your key is kept exclusively in your browser's local memory and used directly for audio coaching requests.
            </p>
          </div>

          {/* Mock AI Mode Toggle */}
          <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-950/80 border border-slate-800">
            <div>
              <span className="font-semibold text-slate-200 block">Mock AI Coaching Mode</span>
              <span className="text-slate-400 text-[11px]">
                Generate instant mock coaching offline without consuming API quota.
              </span>
            </div>
            <button
              onClick={() => setMockAI(!mockAI)}
              className={`w-12 h-6 flex items-center rounded-full p-1 transition-colors ${
                mockAI ? 'bg-cyan-500 justify-end' : 'bg-slate-700 justify-start'
              }`}
            >
              <div className="w-4 h-4 rounded-full bg-white shadow-md transform" />
            </button>
          </div>

          {/* Laptop Mic Fallback Toggle */}
          <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-950/80 border border-slate-800">
            <div className="pr-3">
              <span className="font-semibold text-slate-200 block">
                Use Laptop Mic (No Hardware)
              </span>
              <span className="text-slate-400 text-[11px]">
                Only enable when practicing without an ESP32-C3 connected. When ESP32-C3 is connected, hardware mic telemetry is always used.
              </span>
            </div>
            <button
              onClick={() => setUseLaptopMic(!useLaptopMic)}
              className={`w-12 h-6 flex-shrink-0 flex items-center rounded-full p-1 transition-colors ${
                useLaptopMic ? 'bg-amber-500 justify-end' : 'bg-slate-700 justify-start'
              }`}
            >
              <div className="w-4 h-4 rounded-full bg-white shadow-md transform" />
            </button>
          </div>

          {/* Teleprompter Defaults */}
          <div className="space-y-3 pt-2 border-t border-slate-800">
            <span className="font-semibold text-slate-300 block">Teleprompter Defaults</span>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-[11px] text-slate-400 mb-1 block">Default Speed (WPM)</label>
                <input
                  type="number"
                  min="90"
                  max="220"
                  value={wpm}
                  onChange={(e) => setWpm(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-slate-100 text-xs font-mono"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-400 mb-1 block">Default Font Size (px)</label>
                <input
                  type="number"
                  min="18"
                  max="44"
                  value={fontSize}
                  onChange={(e) => setFontSize(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-slate-100 text-xs font-mono"
                />
              </div>
            </div>
          </div>

          {/* Non-Medical Notice Disclaimer */}
          <div className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800 text-[11px] text-slate-400 space-y-1">
            <div className="flex items-center gap-1.5 text-slate-300 font-semibold">
              <Shield className="w-3.5 h-3.5 text-cyan-400" />
              Non-Medical Coaching Disclaimer
            </div>
            <p className="leading-relaxed">
              Rhetis is a general communication and speech rehearsal coaching tool, not a medical device. It provides non-clinical pacing guidance and breathing awareness.
            </p>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-800">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-medium border border-slate-700 text-slate-300 hover:bg-slate-800 transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            className="flex items-center gap-1.5 px-5 py-2 rounded-xl text-xs font-bold bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition-colors shadow-lg shadow-cyan-500/20"
          >
            {savedSuccess ? (
              <>
                <Check className="w-3.5 h-3.5" />
                Saved!
              </>
            ) : (
              <>
                <Save className="w-3.5 h-3.5" />
                Save Preferences
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
