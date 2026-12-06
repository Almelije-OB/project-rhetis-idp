import React, { useState } from 'react';
import { HardwareProvider, useHardware } from './context/HardwareContext';
import { PeripheralVisualRing } from './components/PeripheralVisualRing';
import { FreeSpeakMode } from './components/FreeSpeakMode';
import { ScriptTeleprompterMode } from './components/ScriptTeleprompterMode';
import { HardwarePanel } from './components/HardwarePanel';
import { PostSessionDashboard } from './components/PostSessionDashboard';
import { SessionHistoryView } from './components/SessionHistoryView';
import { SettingsModal } from './components/SettingsModal';
import { StorageService } from './services/storage';
import type { UserSettings } from './services/storage';
import type { SessionData } from './types/session';
import {
  Mic,
  BookOpen,
  Cpu,
  History,
  Settings as SettingsIcon,
  Shield,
  Activity,
} from 'lucide-react';

type TabView = 'practice' | 'scripts' | 'history' | 'hardware' | 'coaching';

const AppContent: React.FC = () => {
  const [currentTab, setCurrentTab] = useState<TabView>('practice');
  const [activeSession, setActiveSession] = useState<SessionData | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [userSettings, setUserSettings] = useState<UserSettings>(() => StorageService.getSettings());

  const { connectionState } = useHardware();

  const handleUpdateSettings = (partial: Partial<UserSettings>) => {
    const updated = StorageService.saveSettings(partial);
    setUserSettings(updated);
  };

  const handleSessionComplete = (session: SessionData) => {
    setActiveSession(session);
    setCurrentTab('coaching');
  };

  const handleSelectHistorySession = (session: SessionData) => {
    setActiveSession(session);
    setCurrentTab('coaching');
  };

  return (
    <div className="min-h-screen bg-dark-950 text-slate-100 flex flex-col font-sans selection:bg-cyan-500/30 selection:text-cyan-200">
      {/* Top Main Navigation Bar */}
      <header className="sticky top-0 z-40 bg-dark-900/90 backdrop-blur-md border-b border-slate-800/80 px-4 sm:px-8 py-3.5">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
          {/* Logo & Identity */}
          <div
            onClick={() => setCurrentTab('practice')}
            className="flex items-center gap-3 cursor-pointer select-none group"
          >
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-cyan-500 to-emerald-400 p-[1.5px] shadow-lg shadow-cyan-500/20">
              <div className="w-full h-full bg-dark-950 rounded-[10px] flex items-center justify-center group-hover:bg-dark-900 transition-colors">
                <Activity className="w-5 h-5 text-cyan-400" />
              </div>
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="font-extrabold text-base tracking-tight text-slate-100">
                  Rhe<span className="text-cyan-400">tis</span>
                </span>
                <span className="text-[10px] uppercase font-mono px-1.5 py-0.2 rounded bg-cyan-500/10 text-cyan-300 border border-cyan-500/30">
                  ESP32
                </span>
              </div>
              <span className="text-[10px] text-slate-400 block -mt-0.5">
                Biofeedback & Gemini Native Audio
              </span>
            </div>
          </div>

          {/* Center 4 Views Navigation Tabs */}
          <nav className="hidden md:flex items-center gap-1 p-1 rounded-xl bg-dark-950 border border-slate-800/90">
            <button
              onClick={() => setCurrentTab('practice')}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                currentTab === 'practice'
                  ? 'bg-cyan-500 text-slate-950 shadow-md shadow-cyan-500/20'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
              }`}
            >
              <Mic className="w-3.5 h-3.5" />
              Practice
            </button>

            <button
              onClick={() => setCurrentTab('scripts')}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                currentTab === 'scripts'
                  ? 'bg-cyan-500 text-slate-950 shadow-md shadow-cyan-500/20'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              Scripts
            </button>

            <button
              onClick={() => setCurrentTab('history')}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                currentTab === 'history'
                  ? 'bg-cyan-500 text-slate-950 shadow-md shadow-cyan-500/20'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              History
            </button>

            <button
              onClick={() => setCurrentTab('hardware')}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                currentTab === 'hardware'
                  ? 'bg-cyan-500 text-slate-950 shadow-md shadow-cyan-500/20'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
              }`}
            >
              <Cpu className="w-3.5 h-3.5" />
              Hardware
            </button>
          </nav>

          {/* Right: Live Connection Badge & Settings */}
          <div className="flex items-center gap-2 sm:gap-3">
            {/* Live Connection Badge */}
            <div
              onClick={() => setCurrentTab('hardware')}
              className="cursor-pointer"
              title="Click to view Hardware controls"
            >
              {connectionState === 'connected' && (
                <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-mono font-medium">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  <span className="hidden sm:inline">Connected 115200</span>
                  <span className="sm:hidden">115200</span>
                </div>
              )}
              {connectionState === 'simulator' && (
                <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-cyan-500/15 border border-cyan-500/40 text-cyan-300 text-xs font-mono font-medium">
                  <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse" />
                  <span className="hidden sm:inline">Demo Simulator</span>
                  <span className="sm:hidden">Demo</span>
                </div>
              )}
              {connectionState === 'disconnected' && (
                <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-800 border border-slate-700 text-slate-400 text-xs font-mono">
                  <span className="w-2 h-2 rounded-full bg-slate-500" />
                  <span className="hidden sm:inline">Disconnected</span>
                  <span className="sm:hidden">Offline</span>
                </div>
              )}
              {connectionState === 'connecting' && (
                <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-500/15 border border-amber-500/40 text-amber-300 text-xs font-mono">
                  <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
                  <span>Connecting...</span>
                </div>
              )}
            </div>

            {/* Settings Trigger */}
            <button
              onClick={() => setIsSettingsOpen(true)}
              className="p-2 rounded-xl border border-slate-800 bg-dark-950 hover:bg-slate-800 text-slate-400 hover:text-slate-200 transition-colors"
              title="Settings & Gemini API Key"
            >
              <SettingsIcon className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Mobile Sub-Navigation Bar */}
        <div className="flex md:hidden items-center justify-around pt-3 mt-2 border-t border-slate-800/60 text-xs">
          <button
            onClick={() => setCurrentTab('practice')}
            className={`flex items-center gap-1.5 py-1 ${
              currentTab === 'practice' ? 'text-cyan-400 font-bold' : 'text-slate-400'
            }`}
          >
            <Mic className="w-3.5 h-3.5" />
            Practice
          </button>
          <button
            onClick={() => setCurrentTab('scripts')}
            className={`flex items-center gap-1.5 py-1 ${
              currentTab === 'scripts' ? 'text-cyan-400 font-bold' : 'text-slate-400'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            Scripts
          </button>
          <button
            onClick={() => setCurrentTab('history')}
            className={`flex items-center gap-1.5 py-1 ${
              currentTab === 'history' ? 'text-cyan-400 font-bold' : 'text-slate-400'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            History
          </button>
          <button
            onClick={() => setCurrentTab('hardware')}
            className={`flex items-center gap-1.5 py-1 ${
              currentTab === 'hardware' ? 'text-cyan-400 font-bold' : 'text-slate-400'
            }`}
          >
            <Cpu className="w-3.5 h-3.5" />
            Hardware
          </button>
        </div>
      </header>

      {/* Main App Body */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 md:p-8">
        {/* Practice Mode (Free-Speak) with Zero-Cognitive-Load Peripheral Ring */}
        {currentTab === 'practice' && (
          <div className="space-y-6">
            <PeripheralVisualRing>
              <FreeSpeakMode
                onSessionComplete={handleSessionComplete}
                userSettings={userSettings}
                onUpdateSettings={handleUpdateSettings}
              />
            </PeripheralVisualRing>
          </div>
        )}

        {/* Script Mode (Teleprompter) with Zero-Cognitive-Load Peripheral Ring */}
        {currentTab === 'scripts' && (
          <div className="space-y-6">
            <PeripheralVisualRing>
              <ScriptTeleprompterMode
                onSessionComplete={handleSessionComplete}
                userSettings={userSettings}
                onUpdateSettings={handleUpdateSettings}
              />
            </PeripheralVisualRing>
          </div>
        )}

        {/* History Tab */}
        {currentTab === 'history' && (
          <SessionHistoryView onSelectSession={handleSelectHistorySession} />
        )}

        {/* Hardware & Simulator Tab */}
        {currentTab === 'hardware' && <HardwarePanel />}

        {/* Post-Session Coaching Dashboard */}
        {currentTab === 'coaching' && activeSession && (
          <PostSessionDashboard
            session={activeSession}
            onNewSession={() => setCurrentTab('practice')}
          />
        )}
      </main>

      {/* Non-Medical Notice Disclaimer Footer */}
      <footer className="mt-auto border-t border-slate-800/80 bg-dark-900/60 py-6 px-4 sm:px-8 text-xs text-slate-400">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4 text-center md:text-left">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-cyan-400 flex-shrink-0" />
            <span>
              <strong>Non-Medical Coaching Notice:</strong> Rhetis is a general communication and rehearsal coaching tool, not a medical device.
            </span>
          </div>

          <div className="flex items-center gap-4 text-slate-500 font-mono text-[11px]">
            <span>Web Serial API (115200 8N1)</span>
            <span>•</span>
            <span>Gemini 2.5 Flash Native Audio</span>
            <span>•</span>
            <span>ESP32-C3 Super Mini</span>
          </div>
        </div>
      </footer>

      {/* Settings Modal */}
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        settings={userSettings}
        onSaveSettings={(s) => setUserSettings(s)}
      />
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <HardwareProvider>
      <AppContent />
    </HardwareProvider>
  );
};

export default App;
