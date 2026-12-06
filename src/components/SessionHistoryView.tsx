import React, { useState, useEffect } from 'react';
import { StorageService } from '../services/storage';
import type { StoredSessionSummary, SessionData } from '../types/session';
import {
  History,
  Trash2,
  Calendar,
  Clock,
  Wind,
  ChevronRight,
  Download,
} from 'lucide-react';

interface SessionHistoryViewProps {
  onSelectSession: (session: SessionData) => void;
}

export const SessionHistoryView: React.FC<SessionHistoryViewProps> = ({ onSelectSession }) => {
  const [sessions, setSessions] = useState<StoredSessionSummary[]>([]);

  useEffect(() => {
    setSessions(StorageService.getSessions());
  }, []);

  const handleDelete = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (confirm('Delete this practice session record?')) {
      StorageService.deleteSession(id);
      setSessions(StorageService.getSessions());
    }
  };

  const handleClearAll = () => {
    if (confirm('Are you sure you want to permanently clear all session history for privacy?')) {
      StorageService.clearAllSessions();
      setSessions([]);
    }
  };

  const handleExportJSON = () => {
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(sessions, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    downloadAnchor.setAttribute('download', `rhetis_history_${new Date().toISOString().split('T')[0]}.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  };

  const formatSec = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}m ${s}s`;
  };

  return (
    <div className="space-y-6">
      {/* Top Header Card */}
      <div className="bg-dark-900 border border-slate-800 rounded-2xl p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 mb-1.5">
            <div className="p-2 rounded-xl bg-cyan-500/10 text-cyan-400 border border-cyan-500/30">
              <History className="w-5 h-5" />
            </div>
            <h2 className="text-lg font-bold text-slate-100">Rehearsal History</h2>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-300 font-mono">
              {sessions.length} recorded
            </span>
          </div>
          <p className="text-xs text-slate-400">
            All practice audio and telemetry summaries are stored locally in your browser.
          </p>
        </div>

        {sessions.length > 0 && (
          <div className="flex items-center gap-3">
            <button
              onClick={handleExportJSON}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-300 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              Export JSON
            </button>
            <button
              onClick={handleClearAll}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear All
            </button>
          </div>
        )}
      </div>

      {/* Session Cards List */}
      {sessions.length === 0 ? (
        <div className="bg-dark-900 border border-slate-800 rounded-2xl p-12 text-center space-y-3">
          <History className="w-10 h-10 text-slate-600 mx-auto" />
          <h3 className="text-base font-semibold text-slate-200">No practice sessions yet</h3>
          <p className="text-xs text-slate-400 max-w-sm mx-auto">
            Complete a practice rehearsal in Free-Speak or Script mode to record telemetry and view Gemini AI coaching reports.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {sessions.map((s) => (
            <div
              key={s.id}
              onClick={() => {
                const fullSession: SessionData = {
                  id: s.id,
                  date: s.date,
                  timestamp: s.timestamp,
                  durationSec: s.durationSec,
                  mode: s.mode,
                  scriptTitle: s.scriptTitle,
                  pauseCount: s.pauseCount,
                  maxContinuousSec: s.maxContinuousSec,
                  inputSource: s.inputSource,
                  telemetrySession: s.telemetrySession,
                  isMockAI: s.isMockAI,
                  coachingResult: {
                    overallScore: s.overallScore ?? 82,
                    estimatedWpm: s.estimatedWpm ?? 140,
                    fillerWords: s.fillerWords ?? [],
                    breathAndPauseSummary: s.breathAndPauseSummary ?? 'Good pacing maintained throughout.',
                    vocalToneSummary: s.vocalToneSummary ?? 'Resonant vocal presence.',
                    coachingTips: s.coachingTips ?? [
                      'Inhale silently through the diaphragm before speaking.',
                      'Maintain brief pauses after key transition points.',
                      'Keep chin level for optimal throat resonance.',
                    ],
                  },
                };
                onSelectSession(fullSession);
              }}
              className="bg-dark-900 hover:bg-dark-850 border border-slate-800 hover:border-slate-700/80 rounded-2xl p-5 transition-all cursor-pointer flex flex-col md:flex-row items-start md:items-center justify-between gap-4 group"
            >
              {/* Left Info */}
              <div className="space-y-2">
                <div className="flex items-center gap-3">
                  <span className="text-xs font-semibold uppercase tracking-wider text-cyan-400 bg-cyan-500/10 px-2 py-0.5 rounded border border-cyan-500/20">
                    {s.mode}
                  </span>
                  <span className="text-sm font-bold text-slate-100">
                    {s.scriptTitle ? s.scriptTitle : `Free-Speak Rehearsal`}
                  </span>
                  {s.isMockAI && (
                    <span className="text-[10px] text-slate-500 font-mono">
                      (Mock AI)
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-400">
                  <span className="flex items-center gap-1 font-mono">
                    <Calendar className="w-3.5 h-3.5 text-slate-500" />
                    {s.date}
                  </span>
                  <span className="flex items-center gap-1 font-mono">
                    <Clock className="w-3.5 h-3.5 text-slate-500" />
                    {formatSec(s.durationSec)}
                  </span>
                  <span className="flex items-center gap-1 font-mono text-emerald-400">
                    <Wind className="w-3.5 h-3.5" />
                    {s.pauseCount} pauses
                  </span>
                  {s.estimatedWpm && (
                    <span className="font-mono text-slate-300">
                      {s.estimatedWpm} WPM
                    </span>
                  )}
                </div>
              </div>

              {/* Right: Score and Delete */}
              <div className="flex items-center gap-5 w-full md:w-auto justify-between md:justify-end border-t md:border-t-0 pt-3 md:pt-0 border-slate-800">
                {typeof s.overallScore === 'number' && (
                  <div className="flex items-center gap-2">
                    <div className="text-right">
                      <div className="text-lg font-extrabold font-mono text-cyan-400">
                        {s.overallScore}
                      </div>
                      <div className="text-[10px] text-slate-500 font-medium">Score</div>
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <button
                    onClick={(e) => handleDelete(s.id, e)}
                    title="Delete session"
                    className="p-2.5 rounded-xl border border-slate-800 hover:border-rose-500/40 text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>

                  <div className="p-2 text-slate-500 group-hover:text-cyan-400 transition-colors">
                    <ChevronRight className="w-5 h-5" />
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
