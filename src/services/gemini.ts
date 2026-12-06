import type { AICoachingResult, RecordedTelemetrySession } from '../types/session';

export interface GeminiAnalysisParams {
  audioBlob?: Blob;
  mimeType?: string;
  telemetrySession?: RecordedTelemetrySession;
  inputSource?: 'esp32' | 'simulator' | 'laptop-mic';
  durationSec: number;
  pauseCount: number;
  maxContinuousSec: number;
  scriptText?: string;
  apiKey?: string;
  useMockAI?: boolean;
}

export class GeminiAudioCoachService {
  private static blobToBase64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = reader.result as string;
        const base64 = result.split(',')[1] || '';
        resolve(base64);
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  public static async analyzeSession(
    params: GeminiAnalysisParams
  ): Promise<{ result: AICoachingResult; isMock: boolean }> {
    const {
      audioBlob,
      mimeType,
      telemetrySession,
      inputSource,
      durationSec,
      pauseCount,
      maxContinuousSec,
      scriptText,
      apiKey,
      useMockAI,
    } = params;

    const key = apiKey || import.meta.env.VITE_GEMINI_API_KEY || '';
    const hasAudio = Boolean(audioBlob && audioBlob.size > 0);

    if (useMockAI || !key) {
      console.log('Using Mock AI Coaching (Mock toggle or missing key)');
      return {
        result: this.generateMockAnalysis(
          durationSec,
          pauseCount,
          maxContinuousSec,
          telemetrySession,
          scriptText
        ),
        isMock: true,
      };
    }

    try {
      let parts: Array<Record<string, unknown>> = [];

      if (hasAudio && audioBlob && inputSource === 'laptop-mic') {
        const base64Audio = await this.blobToBase64(audioBlob);
        let cleanedMime = mimeType || 'audio/webm';
        if (cleanedMime.includes(';')) {
          cleanedMime = cleanedMime.split(';')[0];
        }
        if (!cleanedMime) {
          cleanedMime = 'audio/webm';
        }

        const audioPrompt = `You are Rhetis's expert speech and breath coach. Analyze this speaker's native audio recording from a speech rehearsal.
Session context:
- Duration: ${Math.round(durationSec)} seconds
- Detected phrasing pauses: ${pauseCount}
- Longest uninterrupted speaking run: ${maxContinuousSec.toFixed(1)} seconds
${scriptText ? `- Intended script: "${scriptText.substring(0, 300)}..."` : ''}

Evaluate the speaker's vocal delivery, pacing, phrasing, breathing patterns, and filler words.
Return your evaluation strictly in the following JSON schema:
{
  "overallScore": <integer between 0 and 100 based on rhythm, calm pacing, clarity, and breath control>,
  "estimatedWpm": <integer estimated words per minute, ideal is 130-160>,
  "fillerWords": [
    {
      "word": "<filler word like 'um', 'uh', 'like', 'you know', 'so'>",
      "count": <integer count>,
      "timestamps": [<array of numbers representing seconds into the audio where this filler occurred>]
    }
  ],
  "breathAndPauseSummary": "<concise 1-2 sentence assessment of audible gasps, rushed transitions, and healthy phrasing pauses>",
  "vocalToneSummary": "<concise 1-2 sentence assessment of energy, confidence, and pitch stability>",
  "coachingTips": [
    "<actionable tip 1 focusing on breathing or phrasing>",
    "<actionable tip 2 focusing on pacing or filler reduction>",
    "<actionable tip 3 focusing on vocal presence or cadence>"
  ]
}
Make sure coachingTips has exactly 3 concise, highly actionable strings. Only output valid JSON.`;

        parts = [
          {
            inlineData: {
              mimeType: cleanedMime,
              data: base64Audio,
            },
          },
          {
            text: audioPrompt,
          },
        ];
      } else {
        // Telemetry-driven coaching from ESP32-C3 hardware (or Simulator)
        const tSummary = telemetrySession
          ? `
- Telemetry source: ${telemetrySession.source === 'esp32' ? 'ESP32-C3 INMP441 Hardware Microphone' : 'ESP32-C3 Demo Simulator'}
- Personalized breath-pause threshold: ${(telemetrySession.pauseThresholdMs / 1000).toFixed(2)}s (${telemetrySession.pauseThresholdMs} ms)
- Active speaking time: ${telemetrySession.speakingTimeSec.toFixed(1)}s | Silence/pause time: ${telemetrySession.silenceTimeSec.toFixed(1)}s
- RMS dynamics: avg ${telemetrySession.avgRms} RMS, peak ${telemetrySession.peakRms} RMS, ambient floor ${telemetrySession.avgFloor} RMS
- Speech segments (${telemetrySession.speechSegments.length}): ${JSON.stringify(telemetrySession.speechSegments.slice(0, 25))}
- Breath pause segments (${telemetrySession.pauseSegments.length}): ${JSON.stringify(telemetrySession.pauseSegments.slice(0, 25))}
- Haptic cue events (${telemetrySession.cueEvents.length}): ${JSON.stringify(telemetrySession.cueEvents.slice(0, 20))}`
          : '';

        const telemetryPrompt = `You are Rhetis's expert speech and breath coach. Analyze this speaker's rehearsal session captured from their ESP32-C3 wearable/desk biofeedback sensor.
Note: Raw waveform audio was processed on-device by the ESP32-C3 INMP441 microphone into timestamped RMS, speech, pause, and haptic cue telemetry.

Session context:
- Total Duration: ${durationSec.toFixed(1)} seconds
- Qualifying breath pauses: ${pauseCount}
- Longest uninterrupted speaking run: ${maxContinuousSec.toFixed(1)} seconds${tSummary}
${scriptText ? `- Intended script (${scriptText.trim().split(/\s+/).filter(Boolean).length} words): "${scriptText.substring(0, 500)}"` : ''}

Evaluate the speaker's pacing discipline, breath recovery intervals, vocal energy consistency (RMS vs floor), and haptic cue responsiveness.
Since no raw audio file was transmitted, return "fillerWords": [] (do not invent filler words).
Return your evaluation strictly in the following JSON schema:
{
  "overallScore": <integer between 0 and 100 based on breath rhythm, pause distribution, and continuous run control>,
  "estimatedWpm": <integer estimated words per minute based on speaking duty cycle and script length if provided, otherwise 130-165>,
  "fillerWords": [],
  "breathAndPauseSummary": "<concise 1-2 sentence assessment of breath intervals, pause duration, and any extended runs or haptic cue triggers>",
  "vocalToneSummary": "<concise 1-2 sentence assessment of vocal projection consistency and energy relative to the ambient floor>",
  "coachingTips": [
    "<actionable tip 1 focusing on breathing or phrasing intervals>",
    "<actionable tip 2 focusing on pacing before haptic cue thresholds>",
    "<actionable tip 3 focusing on vocal projection consistency>"
  ]
}
Make sure coachingTips has exactly 3 concise, highly actionable strings. Only output valid JSON.`;

        parts = [{ text: telemetryPrompt }];
      }

      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${key}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            contents: [{ parts }],
            generationConfig: {
              responseMimeType: 'application/json',
              temperature: 0.3,
            },
          }),
        }
      );

      if (!response.ok) {
        const errorText = await response.text();
        console.error('Gemini API returned error:', response.status, errorText);
        throw new Error(`Gemini API error (${response.status}): ${errorText}`);
      }

      const data = await response.json();
      const textContent = data.candidates?.[0]?.content?.parts?.[0]?.text;

      if (!textContent) {
        throw new Error('Gemini returned an empty response');
      }

      const parsed: AICoachingResult = JSON.parse(textContent);

      return {
        result: {
          overallScore: typeof parsed.overallScore === 'number' ? parsed.overallScore : 84,
          estimatedWpm: typeof parsed.estimatedWpm === 'number' ? parsed.estimatedWpm : 142,
          fillerWords: Array.isArray(parsed.fillerWords) ? parsed.fillerWords : [],
          breathAndPauseSummary:
            parsed.breathAndPauseSummary ||
            'Calm pacing with natural punctuation pauses detected.',
          vocalToneSummary: parsed.vocalToneSummary || 'Steady pitch with confident delivery.',
          coachingTips:
            Array.isArray(parsed.coachingTips) && parsed.coachingTips.length === 3
              ? parsed.coachingTips
              : [
                  'Inhale silently through the diaphragm before starting complex thoughts.',
                  'Use 1-second strategic pauses after key transition words.',
                  'Maintain vocal projection towards the end of sentences.',
                ],
        },
        isMock: false,
      };
    } catch (err) {
      console.warn('Falling back to Mock AI Coaching due to error:', err);
      return {
        result: this.generateMockAnalysis(
          durationSec,
          pauseCount,
          maxContinuousSec,
          telemetrySession,
          scriptText
        ),
        isMock: true,
      };
    }
  }

  public static generateMockAnalysis(
    durationSec: number,
    pauseCount: number,
    maxContinuousSec: number,
    telemetrySession?: RecordedTelemetrySession,
    scriptText?: string
  ): AICoachingResult {
    const dur = Math.max(5, durationSec);

    // Telemetry-based analysis when ESP32-C3 or Simulator was used
    if (telemetrySession) {
      const cueCount = telemetrySession.cueEvents.length;
      const breatheCues = telemetrySession.cueEvents.filter((c) => c.type === 'breathe').length;
      const speakingRatio =
        telemetrySession.speakingTimeSec / Math.max(1, telemetrySession.durationSec);

      let score = 90;
      if (maxContinuousSec > 16) score -= 12;
      else if (maxContinuousSec > 12) score -= 5;
      if (breatheCues > 0) score -= Math.min(12, breatheCues * 4);
      if (pauseCount < Math.floor(dur / 10)) score -= 7;
      score = Math.max(58, Math.min(98, Math.round(score)));

      let wpm = Math.round(125 + speakingRatio * 42);
      if (scriptText && scriptText.trim().length > 0) {
        const wordCount = scriptText.trim().split(/\s+/).filter(Boolean).length;
        const estFromScript = Math.round((wordCount / Math.max(10, dur)) * 60);
        if (estFromScript >= 85 && estFromScript <= 210) {
          wpm = estFromScript;
        }
      }

      const threshSec = (telemetrySession.pauseThresholdMs / 1000).toFixed(2);
      const avgPauseDur =
        telemetrySession.pauseSegments.length > 0
          ? (
              telemetrySession.pauseSegments.reduce((s, p) => s + p.durationSec, 0) /
              telemetrySession.pauseSegments.length
            ).toFixed(2)
          : threshSec;

      const breathSummary =
        cueCount > 0
          ? `ESP32-C3 recorded ${pauseCount} qualifying breath pauses (>= ${threshSec}s, avg ${avgPauseDur}s) across ${Math.round(dur)}s, with ${cueCount} haptic cue trigger(s) during a ${maxContinuousSec.toFixed(1)}s continuous run.`
          : `Well-paced ESP32-C3 rehearsal: ${pauseCount} qualifying breath pauses (>= ${threshSec}s, avg ${avgPauseDur}s) kept your longest continuous run to ${maxContinuousSec.toFixed(1)}s with zero overdue breath alerts.`;

      const snrRatio =
        telemetrySession.avgFloor > 0
          ? (telemetrySession.avgRms / telemetrySession.avgFloor).toFixed(1)
          : '2.5';

      const vocalTone =
        telemetrySession.peakRms > telemetrySession.avgFloor * 2
          ? `Strong projection averaging ${telemetrySession.avgRms} RMS (${snrRatio}x above your ${telemetrySession.avgFloor} RMS noise floor) with ${telemetrySession.peakRms} RMS peaks.`
          : `Soft vocal energy averaging ${telemetrySession.avgRms} RMS relative to the ${telemetrySession.avgFloor} RMS floor; consider projecting slightly stronger from the diaphragm.`;

      const tips = [
        breatheCues > 0
          ? `You triggered ${breatheCues} breathe cue(s); aim to finish sentences around ${Math.max(8, Math.round(maxContinuousSec * 0.75))}s before the double-pulse alert.`
          : `Great phrasing discipline—maintain your ~${avgPauseDur}s recovery pauses between major points.`,
        speakingRatio > 0.82
          ? 'Your active speaking ratio was high; let commas and periods breathe for a full half-second.'
          : 'Balanced speech-to-silence ratio; keep anchoring transitions with clean silent inhales.',
        telemetrySession.avgRms < telemetrySession.avgFloor * 2.5
          ? 'Project a bit more chest resonance toward the ESP32 mic to keep speech comfortably above the VAD gate.'
          : 'Consistent RMS energy across phrases—keep relaxing your jaw on sentence endings.',
      ];

      return {
        overallScore: score,
        estimatedWpm: wpm,
        fillerWords: [],
        breathAndPauseSummary: breathSummary,
        vocalToneSummary: vocalTone,
        coachingTips: tips,
      };
    }

    // Laptop mic audio fallback mock analysis
    let score = 88;
    if (maxContinuousSec > 16) score -= 12;
    else if (maxContinuousSec > 13) score -= 6;
    if (pauseCount < Math.floor(dur / 8)) score -= 8;
    score = Math.max(55, Math.min(97, score + Math.floor(Math.random() * 6 - 3)));

    const wpm = Math.round(135 + Math.random() * 20);

    const fillers = [
      {
        word: 'um',
        count: Math.max(1, Math.floor(dur / 15)),
        timestamps: [
          Math.min(dur - 1, Math.max(2, Math.round(dur * 0.22 * 10) / 10)),
          ...(dur > 20 ? [Math.round(dur * 0.65 * 10) / 10] : []),
        ],
      },
      {
        word: 'like',
        count: Math.max(1, Math.floor(dur / 22)),
        timestamps: [Math.min(dur - 1, Math.max(4, Math.round(dur * 0.48 * 10) / 10))],
      },
      {
        word: 'you know',
        count: dur > 25 ? 1 : 0,
        timestamps: dur > 25 ? [Math.round(dur * 0.82 * 10) / 10] : [],
      },
    ].filter((f) => f.count > 0);

    const breathSummary =
      maxContinuousSec > 14
        ? `Slight breath-stacking observed during the ${maxContinuousSec.toFixed(0)}s continuous run. You took ${pauseCount} recovery breaths, with good pause depth later in the session.`
        : `Well-distributed breath cycles (${pauseCount} phrasing pauses in ${Math.round(dur)}s). No audible gasping or rushed transitions at cadence breaks.`;

    const vocalTone =
      score > 80
        ? 'Resonant, grounded vocal cadence with steady pitch support across phrase endings.'
        : 'Good projection, though slight pitch elevation occurred before taking quick catch-up breaths.';

    const tips = [
      maxContinuousSec > 12
        ? 'Anchor each new sentence on a full, unhurried exhale to prevent running out of air.'
        : 'Maintain diaphragm expansion during commas for effortless phrasing.',
      'Allow your vocal chords to rest in natural silences instead of filling micro-pauses with vocalized fillers.',
      'Keep your chin parallel to the floor at the climax of key statements to enhance resonance.',
    ];

    return {
      overallScore: score,
      estimatedWpm: wpm,
      fillerWords: fillers,
      breathAndPauseSummary: breathSummary,
      vocalToneSummary: vocalTone,
      coachingTips: tips,
    };
  }
}
