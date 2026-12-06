import type { StoredSessionSummary } from '../types/session';

const SESSIONS_STORAGE_KEY = 'rhetis_session_history_v1';
const SCRIPTS_STORAGE_KEY = 'rhetis_saved_scripts_v1';
const SETTINGS_STORAGE_KEY = 'rhetis_user_settings_v1';

export interface UserSettings {
  geminiApiKey: string;
  mockAIMode: boolean;
  useLaptopMicFallback: boolean;
  autoPlayScroll: boolean;
  teleprompterWpm: number;
  teleprompterFontSize: number;
}

export interface ScriptItem {
  id: string;
  title: string;
  content: string;
  created: string;
}

export const DEFAULT_SETTINGS: UserSettings = {
  geminiApiKey: '',
  mockAIMode: false,
  useLaptopMicFallback: false,
  autoPlayScroll: true,
  teleprompterWpm: 140,
  teleprompterFontSize: 24,
};

export const DEFAULT_SCRIPTS: ScriptItem[] = [
  {
    id: 'script-1',
    title: 'Executive Keynote — AI & Human Pace',
    content: `Good morning, everyone. Today, I want to talk about something that gets lost in our rush toward speed: the human rhythm of thought.

When we accelerate everything around us, we often forget that clear thinking requires space. In communication, pauses are not emptiness. They are the moments where understanding takes root.

Notice what happens when you pause after an important idea. Your audience absorbs it. Your heartbeat steadies. Your next thought arrives with clarity rather than panic.

Let us build tools that do not just speed us up, but help us stay centered, articulate, and present.`,
    created: 'Pre-loaded template',
  },
  {
    id: 'script-2',
    title: 'Product Pitch — Rhetis Companion',
    content: `Great speaking feels effortless, but behind every magnetic presenter is deliberate breath control and rhythmic pacing.

Rhetis pairs continuous hardware telemetry from an ESP32 micro-sensor with multimodal AI intelligence. While you speak, gentle haptic micro-pulses remind your nervous system to breathe before you run out of air.

No distracting phone notifications. Just calm, silent, peripheral biofeedback that rewires speaking habits in real time.`,
    created: 'Pre-loaded template',
  },
  {
    id: 'script-3',
    title: 'Cadence & Breath Drill — Lincoln Rehearsal',
    content: `Four score and seven years ago, our fathers brought forth on this continent a new nation, conceived in liberty, and dedicated to the proposition that all men are created equal.

Now we are engaged in a great civil war, testing whether that nation, or any nation so conceived and so dedicated, can long endure.

We are met on a great battlefield of that war. We have come to dedicate a portion of that field, as a final resting place for those who here gave their lives that that nation might live.`,
    created: 'Pre-loaded template',
  },
];

export class StorageService {
  public static getSettings(): UserSettings {
    try {
      const data = localStorage.getItem(SETTINGS_STORAGE_KEY) || localStorage.getItem('vocalpace_user_settings_v1');
      if (data) return { ...DEFAULT_SETTINGS, ...JSON.parse(data) };
    } catch {}
    return { ...DEFAULT_SETTINGS };
  }

  public static saveSettings(settings: Partial<UserSettings>): UserSettings {
    const current = this.getSettings();
    const updated = { ...current, ...settings };
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(updated));
    } catch (e) {
      console.error('Failed to save settings:', e);
    }
    return updated;
  }

  public static getSessions(): StoredSessionSummary[] {
    try {
      const data = localStorage.getItem(SESSIONS_STORAGE_KEY) || localStorage.getItem('vocalpace_session_history_v1');
      if (data) return JSON.parse(data);
    } catch {}
    return [];
  }

  public static saveSession(session: StoredSessionSummary) {
    const list = this.getSessions();
    const updated = [session, ...list.filter((s) => s.id !== session.id)].slice(0, 50); // keep last 50
    try {
      localStorage.setItem(SESSIONS_STORAGE_KEY, JSON.stringify(updated));
    } catch (e) {
      // If audio base64 exceeds localStorage quota, save without audioDataUrl
      console.warn('Quota exceeded, saving session metadata without heavy audio:', e);
      const withoutAudio = { ...session, audioDataUrl: undefined };
      const updatedWithout = [withoutAudio, ...list.filter((s) => s.id !== session.id)].slice(0, 50);
      try {
        localStorage.setItem(SESSIONS_STORAGE_KEY, JSON.stringify(updatedWithout));
      } catch {}
    }
  }

  public static deleteSession(id: string) {
    const list = this.getSessions();
    const filtered = list.filter((s) => s.id !== id);
    localStorage.setItem(SESSIONS_STORAGE_KEY, JSON.stringify(filtered));
  }

  public static clearAllSessions() {
    localStorage.removeItem(SESSIONS_STORAGE_KEY);
  }

  public static getScripts(): ScriptItem[] {
    try {
      const data = localStorage.getItem(SCRIPTS_STORAGE_KEY) || localStorage.getItem('vocalpace_saved_scripts_v1');
      if (data) {
        const parsed = JSON.parse(data);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return DEFAULT_SCRIPTS;
  }

  public static saveScript(script: ScriptItem) {
    const scripts = this.getScripts();
    const existingIndex = scripts.findIndex((s) => s.id === script.id);
    let updated: ScriptItem[];
    if (existingIndex >= 0) {
      updated = [...scripts];
      updated[existingIndex] = script;
    } else {
      updated = [script, ...scripts];
    }
    localStorage.setItem(SCRIPTS_STORAGE_KEY, JSON.stringify(updated));
  }

  public static deleteScript(id: string) {
    const scripts = this.getScripts();
    const filtered = scripts.filter((s) => s.id !== id);
    localStorage.setItem(SCRIPTS_STORAGE_KEY, JSON.stringify(filtered));
  }
}
