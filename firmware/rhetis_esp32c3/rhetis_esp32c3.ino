/*
 * Rhetis (VocalPace) — ESP32-C3 Super Mini Companion Firmware
 * Target Core: ESP32 Arduino Core 2.0.17 (uses ledcSetup / ledcAttachPin)
 *
 * Hardware Pinout:
 *   INMP441 MEMS Mic (I2S):
 *     VDD -> 3.3V
 *     GND -> GND
 *     L/R -> GND (Left channel)
 *     SCK -> GPIO 4
 *     WS  -> GPIO 5
 *     SD  -> GPIO 6
 *   ERM Haptic Motor (via NPN / MOSFET + flyback diode):
 *     PWM -> GPIO 7 (LEDC Channel 0, 5000 Hz, 8-bit)
 *
 * Serial Protocol:
 *   USB CDC / UART @ 115200 baud (8N1), newline-delimited JSON (\n).
 *   Outgoing Telemetry (20 Hz / 50 ms):
 *     {"ts":12345,"cal":false,"rms":412.5,"floor":320.0,"speaking":true,"contSec":6.40,"pauses":3,"pwm":100,"cue":"none","pauseMs":600,"syllableRate":3.4,"pace":136}
 *
 *   Incoming Commands:
 *     {"cmd":"calibrate_15s"}
 *     {"cmd":"calibrate"}
 *     {"cmd":"set_floor","val":1200}
 *     {"cmd":"set_pause_ms","val":450}
 *     {"cmd":"config","maxSpeechSec":15,"pwmPct":100,"vadMult":2.5,"fastSyllableRate":4.8}
 *     {"cmd":"reset"}
 *     {"cmd":"cue","type":"slow"}
 *     {"cmd":"cue","type":"breathe"}
 */

#include <Arduino.h>
#include <driver/i2s.h>
#include <math.h>

// ---------------- Pin & Peripheral Configuration ----------------
#define I2S_PORT        I2S_NUM_0
#define I2S_SCK_PIN     4
#define I2S_WS_PIN      5
#define I2S_SD_PIN      6

#define MOTOR_PIN       7
#define MOTOR_LEDC_CH   0
#define MOTOR_LEDC_FREQ 5000
#define MOTOR_LEDC_RES  8

#define SAMPLE_RATE     16000
#define I2S_READ_LEN    256
#define AUDIO_TICK_MS   25      // 40 Hz audio envelope & syllable peak sampling
#define TELEMETRY_MS    50      // 20 Hz serial telemetry emission
#define DEFAULT_CAL_MS  15000UL // 15-second ambient floor calibration

// Fast-speech / syllable-rate detection constants
#define PACE_WINDOW_MS      3000UL // 3-second rolling window
#define PEAK_BUF_SIZE       32
#define PEAK_REFRACTORY_MS  130UL  // Max ~7.7 syllables/sec
#define FAST_SUSTAIN_MS     2000UL // Must stay above threshold for 2.0s
#define SLOW_COOLDOWN_MS    4000UL // Minimum 4.0s between CUE_SLOW haptic alerts
#define SLOW_CUE_HOLD_MS    1200UL // Keep cue="slow" visible in telemetry for 1.2s

// ---------------- Runtime Config & State ----------------
float    maxSpeechSec     = 15.0f;
int      pwmPct           = 100;    // 40..100 % (Default 100% max vibration)
float    vadMult          = 2.5f;   // 1.5..5.0 x
uint32_t pauseThresholdMs = 600;    // 350..1200 ms
float    fastSyllableRate = 4.8f;   // 3.0..7.5 peaks/sec (~192 WPM)

float    noiseFloor       = 320.0f; // 100..5000 RMS
float    liveRms          = 0.0f;
float    instantRms       = 0.0f;
bool     isSpeaking       = false;
float    contSec          = 0.0f;
uint32_t pauseCount       = 0;

// Calibration state
bool     isCalibrating    = false;
uint32_t calStartMs       = 0;
uint32_t calDurationMs    = DEFAULT_CAL_MS;
double   calRmsSum        = 0.0;
uint32_t calSampleCount   = 0;

// Speech / Pause tracking
uint32_t lastAudioTickMs    = 0;
uint32_t lastTelemetryMs    = 0;
uint32_t silenceStartMs     = 0;
bool     pauseCountedInGap  = false;
bool     hasSpokenInSession = false;

// Syllable-rate / fast-speech detector state
float    rmsFast            = 0.0f;
float    prevRmsFast        = 0.0f;
float    rmsMean            = 0.0f;
bool     peakArmed          = true;
uint32_t lastPeakMs         = 0;
uint32_t peakTimestamps[PEAK_BUF_SIZE];
int      peakWriteIdx       = 0;
float    syllableRate       = 0.0f;
int      estimatedPaceWpm   = 0;
uint32_t fastSpeechAccumMs  = 0;

// Cue & Haptic Pulse State Machine (non-blocking)
enum CueState { CUE_NONE, CUE_SLOW, CUE_BREATHE };
CueState activeCue        = CUE_NONE;
bool     slowTriggered    = false;
uint32_t lastSlowCueMs    = 0;
uint32_t lastBreatheCueMs = 0;

int      hapticPhase      = 0;     // 0 = idle, 1..3 = pulse stages
int      hapticMode       = 0;     // 1 = single pulse (slow), 2 = double pulse (breathe)
uint32_t hapticStageMs    = 0;
int      currentMotorPwm  = 0;

String   serialRxBuffer   = "";
int32_t  i2sSamples[I2S_READ_LEN];

// ---------------- Helper Functions ----------------
int pctToDuty(int pct) {
  int clamped = constrain(pct, 0, 100);
  return (clamped * 255) / 100;
}

void setMotorOutput(int pct) {
  currentMotorPwm = pct;
  ledcWrite(MOTOR_LEDC_CH, pct > 0 ? pctToDuty(pct) : 0);
}

void resetPaceDetector() {
  for (int i = 0; i < PEAK_BUF_SIZE; i++) {
    peakTimestamps[i] = 0;
  }
  peakWriteIdx = 0;
  syllableRate = 0.0f;
  estimatedPaceWpm = 0;
  fastSpeechAccumMs = 0;
  rmsFast = 0.0f;
  prevRmsFast = 0.0f;
  rmsMean = 0.0f;
  peakArmed = true;
  lastPeakMs = 0;
}

void triggerHaptic(CueState cueType) {
  uint32_t now = millis();
  if (cueType == CUE_SLOW) {
    activeCue = CUE_SLOW;
    lastSlowCueMs = now;
    hapticMode = 1;
    hapticPhase = 1;
    hapticStageMs = now;
    setMotorOutput(pwmPct); // Full configured PWM (no 0.75x scaling)
  } else if (cueType == CUE_BREATHE) {
    activeCue = CUE_BREATHE;
    hapticMode = 2;
    hapticPhase = 1;
    hapticStageMs = now;
    setMotorOutput(pwmPct);
  }
}

void updateHapticMachine(uint32_t now) {
  if (hapticPhase == 0) {
    // Release CUE_SLOW visual/telemetry hold after SLOW_CUE_HOLD_MS if not near maxSpeechSec
    if (activeCue == CUE_SLOW &&
        (now - lastSlowCueMs >= SLOW_CUE_HOLD_MS) &&
        (contSec < maxSpeechSec * 0.75f)) {
      activeCue = CUE_NONE;
    }
    return;
  }

  uint32_t elapsed = now - hapticStageMs;

  if (hapticMode == 1) {
    // 1-pulse "slow" cue: 300ms ON -> DONE
    if (hapticPhase == 1 && elapsed >= 300) {
      setMotorOutput(0);
      hapticPhase = 0;
    }
  } else if (hapticMode == 2) {
    // 2-pulse "breathe" cue: 240ms ON, 180ms OFF, 240ms ON -> DONE
    if (hapticPhase == 1 && elapsed >= 240) {
      setMotorOutput(0);
      hapticPhase = 2;
      hapticStageMs = now;
    } else if (hapticPhase == 2 && elapsed >= 180) {
      setMotorOutput(pwmPct);
      hapticPhase = 3;
      hapticStageMs = now;
    } else if (hapticPhase == 3 && elapsed >= 240) {
      setMotorOutput(0);
      hapticPhase = 0;
      if (contSec < maxSpeechSec) {
        activeCue = CUE_NONE;
      }
    }
  }
}

// Lightweight JSON value extractors (no external ArduinoJson dependency required)
String extractJsonString(const String& json, const char* key) {
  String pat = String("\"") + key + "\"";
  int keyIdx = json.indexOf(pat);
  if (keyIdx < 0) return "";
  int colonIdx = json.indexOf(':', keyIdx + pat.length());
  if (colonIdx < 0) return "";
  int q1 = json.indexOf('"', colonIdx + 1);
  if (q1 < 0) return "";
  int q2 = json.indexOf('"', q1 + 1);
  if (q2 < 0) return "";
  return json.substring(q1 + 1, q2);
}

bool extractJsonNumber(const String& json, const char* key, float& outVal) {
  String pat = String("\"") + key + "\"";
  int keyIdx = json.indexOf(pat);
  if (keyIdx < 0) return false;
  int colonIdx = json.indexOf(':', keyIdx + pat.length());
  if (colonIdx < 0) return false;

  int start = colonIdx + 1;
  while (start < (int)json.length() && (json[start] == ' ' || json[start] == '\t')) {
    start++;
  }
  int end = start;
  while (end < (int)json.length()) {
    char c = json[end];
    if ((c >= '0' && c <= '9') || c == '.' || c == '-') {
      end++;
    } else {
      break;
    }
  }
  if (end <= start) return false;
  outVal = json.substring(start, end).toFloat();
  return true;
}

void startCalibration(uint32_t durationMs) {
  isCalibrating = true;
  calStartMs = millis();
  calDurationMs = durationMs;
  calRmsSum = 0.0;
  calSampleCount = 0;
  isSpeaking = false;
  setMotorOutput(0);
  hapticPhase = 0;
  activeCue = CUE_NONE;
  resetPaceDetector();
}

void handleSerialCommand(const String& line) {
  if (line.length() == 0 || line[0] != '{') return;

  String cmd = extractJsonString(line, "cmd");
  if (cmd == "calibrate_15s") {
    startCalibration(DEFAULT_CAL_MS);
  } else if (cmd == "calibrate") {
    float dur = (float)DEFAULT_CAL_MS;
    extractJsonNumber(line, "durationMs", dur);
    startCalibration((uint32_t)constrain((long)dur, 1000L, 60000L));
  } else if (cmd == "set_floor") {
    float val = noiseFloor;
    if (extractJsonNumber(line, "val", val)) {
      noiseFloor = constrain(val, 100.0f, 5000.0f);
      isCalibrating = false;
    }
  } else if (cmd == "set_pause_ms") {
    float val = (float)pauseThresholdMs;
    if (extractJsonNumber(line, "val", val)) {
      pauseThresholdMs = (uint32_t)constrain((long)roundf(val), 350L, 1200L);
    }
  } else if (cmd == "reset") {
    contSec = 0.0f;
    pauseCount = 0;
    activeCue = CUE_NONE;
    slowTriggered = false;
    lastSlowCueMs = 0;
    lastBreatheCueMs = 0;
    pauseCountedInGap = false;
    hasSpokenInSession = false;
    silenceStartMs = millis();
    hapticPhase = 0;
    setMotorOutput(0);
    resetPaceDetector();
  } else if (cmd == "cue") {
    String cueType = extractJsonString(line, "type");
    if (cueType == "slow") {
      triggerHaptic(CUE_SLOW);
    } else if (cueType == "breathe") {
      triggerHaptic(CUE_BREATHE);
    }
  } else if (cmd == "config") {
    float val = 0.0f;
    if (extractJsonNumber(line, "maxSpeechSec", val)) {
      maxSpeechSec = constrain(val, 8.0f, 30.0f);
    }
    if (extractJsonNumber(line, "pwmPct", val)) {
      pwmPct = constrain((int)roundf(val), 40, 100);
    }
    if (extractJsonNumber(line, "vadMult", val)) {
      vadMult = constrain(val, 1.5f, 5.0f);
    }
    if (extractJsonNumber(line, "fastSyllableRate", val)) {
      fastSyllableRate = constrain(val, 3.0f, 7.5f);
    }
  }
}

void processSerialInput() {
  while (Serial.available() > 0) {
    char c = (char)Serial.read();
    if (c == '\n') {
      serialRxBuffer.trim();
      if (serialRxBuffer.length() > 0) {
        handleSerialCommand(serialRxBuffer);
      }
      serialRxBuffer = "";
    } else if (c != '\r') {
      if (serialRxBuffer.length() < 256) {
        serialRxBuffer += c;
      } else {
        serialRxBuffer = ""; // guard overflow
      }
    }
  }
}

void setupI2S() {
  const i2s_config_t i2s_config = {
    .mode = (i2s_mode_t)(I2S_MODE_MASTER | I2S_MODE_RX),
    .sample_rate = SAMPLE_RATE,
    .bits_per_sample = I2S_BITS_PER_SAMPLE_32BIT,
    .channel_format = I2S_CHANNEL_FMT_ONLY_LEFT,
    .communication_format = I2S_COMM_FORMAT_I2S,
    .intr_alloc_flags = ESP_INTR_FLAG_LEVEL1,
    .dma_buf_count = 4,
    .dma_buf_len = I2S_READ_LEN,
    .use_apll = false,
    .tx_desc_auto_clear = false,
    .fixed_mclk = 0
  };

  const i2s_pin_config_t pin_config = {
    .bck_io_num = I2S_SCK_PIN,
    .ws_io_num = I2S_WS_PIN,
    .data_out_num = I2S_PIN_NO_CHANGE,
    .data_in_num = I2S_SD_PIN
  };

  i2s_driver_install(I2S_PORT, &i2s_config, 0, NULL);
  i2s_set_pin(I2S_PORT, &pin_config);
  i2s_zero_dma_buffer(I2S_PORT);
}

float readMicRms() {
  size_t bytesRead = 0;
  esp_err_t err = i2s_read(I2S_PORT, i2sSamples, sizeof(i2sSamples), &bytesRead, 20 / portTICK_PERIOD_MS);
  if (err != ESP_OK || bytesRead == 0) {
    return liveRms;
  }

  int count = bytesRead / sizeof(int32_t);
  if (count <= 0) return liveRms;

  // Compute DC mean first so stationary mic offset doesn't inflate RMS
  double mean = 0.0;
  for (int i = 0; i < count; i++) {
    int32_t s = i2sSamples[i] >> 14; // Scale 24-bit I2S word to ~100..5000 RMS range
    mean += (double)s;
  }
  mean /= (double)count;

  double sumSq = 0.0;
  for (int i = 0; i < count; i++) {
    double s = (double)(i2sSamples[i] >> 14) - mean;
    sumSq += s * s;
  }

  instantRms = (float)sqrt(sumSq / (double)count);
  // Smooth lightly for stable 20 Hz telemetry
  liveRms = (liveRms * 0.4f) + (instantRms * 0.6f);
  return liveRms;
}

void updateSyllablePaceDetector(uint32_t now, uint32_t dtMs, float vadThreshold, bool speechStarted) {
  if (speechStarted) {
    rmsFast = instantRms;
    prevRmsFast = instantRms;
    rmsMean = fmaxf(vadThreshold, instantRms * 0.85f);
    peakArmed = true;
  }

  prevRmsFast = rmsFast;
  rmsFast = (rmsFast * 0.45f) + (instantRms * 0.55f);
  rmsMean = (rmsMean * 0.92f) + (instantRms * 0.08f);

  // Rising-edge RMS-peak / syllable envelope detection
  if (peakArmed &&
      (now - lastPeakMs >= PEAK_REFRACTORY_MS) &&
      (rmsFast > rmsMean * 1.18f) &&
      (rmsFast > vadThreshold * 1.10f) &&
      (rmsFast > prevRmsFast)) {
    peakTimestamps[peakWriteIdx] = now;
    peakWriteIdx = (peakWriteIdx + 1) % PEAK_BUF_SIZE;
    peakArmed = false;
    lastPeakMs = now;
  } else if (!peakArmed && (rmsFast < rmsMean * 0.95f || rmsFast < prevRmsFast * 0.85f)) {
    peakArmed = true;
  }

  // Rolling 3-second syllable rate
  int peaksInWindow = 0;
  for (int i = 0; i < PEAK_BUF_SIZE; i++) {
    if (peakTimestamps[i] > 0 && (now - peakTimestamps[i]) <= PACE_WINDOW_MS) {
      peaksInWindow++;
    }
  }

  if (contSec >= 1.0f) {
    float windowSec = fminf(contSec, PACE_WINDOW_MS / 1000.0f);
    syllableRate = (float)peaksInWindow / windowSec;
    estimatedPaceWpm = (int)roundf(syllableRate * 40.0f);
  } else {
    syllableRate = 0.0f;
    estimatedPaceWpm = 0;
  }

  // Sustained fast-speech accumulator
  if (contSec >= 1.5f && syllableRate >= fastSyllableRate) {
    fastSpeechAccumMs += dtMs;
  } else {
    uint32_t decay = dtMs * 2UL;
    fastSpeechAccumMs = (fastSpeechAccumMs > decay) ? (fastSpeechAccumMs - decay) : 0UL;
  }
}

const char* cueToString(CueState cue) {
  switch (cue) {
    case CUE_SLOW:    return "slow";
    case CUE_BREATHE: return "breathe";
    default:          return "none";
  }
}

void emitTelemetry(uint32_t now) {
  Serial.print("{\"ts\":");
  Serial.print(now);
  Serial.print(",\"cal\":");
  Serial.print(isCalibrating ? "true" : "false");
  Serial.print(",\"rms\":");
  Serial.print(liveRms, 1);
  Serial.print(",\"floor\":");
  Serial.print(noiseFloor, 1);
  Serial.print(",\"speaking\":");
  Serial.print(isSpeaking ? "true" : "false");
  Serial.print(",\"contSec\":");
  Serial.print(contSec, 2);
  Serial.print(",\"pauses\":");
  Serial.print(pauseCount);
  Serial.print(",\"pwm\":");
  Serial.print(currentMotorPwm);
  Serial.print(",\"cue\":\"");
  Serial.print(cueToString(activeCue));
  Serial.print("\",\"pauseMs\":");
  Serial.print(pauseThresholdMs);
  Serial.print(",\"syllableRate\":");
  Serial.print(syllableRate, 1);
  Serial.print(",\"pace\":");
  Serial.print(estimatedPaceWpm);
  Serial.println("}");
}

// ---------------- Arduino Lifecycle ----------------
void setup() {
  Serial.begin(115200);
  delay(200);

  // ESP32 Arduino Core 2.0.17 LEDC PWM API
  ledcSetup(MOTOR_LEDC_CH, MOTOR_LEDC_FREQ, MOTOR_LEDC_RES);
  ledcAttachPin(MOTOR_PIN, MOTOR_LEDC_CH);
  setMotorOutput(0);

  setupI2S();
  resetPaceDetector();

  lastAudioTickMs = millis();
  lastTelemetryMs = millis();
  silenceStartMs = millis();
}

void loop() {
  processSerialInput();

  uint32_t now = millis();
  updateHapticMachine(now);

  // Sample audio & update syllable/speech state at 40 Hz (25 ms)
  if (now - lastAudioTickMs >= AUDIO_TICK_MS) {
    uint32_t dtMs = now - lastAudioTickMs;
    float dtSec = dtMs / 1000.0f;
    lastAudioTickMs = now;

    readMicRms();

    if (isCalibrating) {
      calRmsSum += (double)liveRms;
      calSampleCount++;
      isSpeaking = false;

      if (now - calStartMs >= calDurationMs) {
        isCalibrating = false;
        if (calSampleCount > 0) {
          float avgFloor = (float)(calRmsSum / (double)calSampleCount);
          noiseFloor = constrain(avgFloor, 100.0f, 5000.0f);
        }
      }
    } else {
      // Voice Activity Detection (VAD) against floor * vadMult
      float vadThreshold = noiseFloor * vadMult;
      bool prevSpeaking = isSpeaking;
      isSpeaking = (liveRms >= vadThreshold);

      if (isSpeaking) {
        bool speechStarted = !prevSpeaking;
        hasSpokenInSession = true;
        pauseCountedInGap = false;
        contSec += dtSec;

        updateSyllablePaceDetector(now, dtMs, vadThreshold, speechStarted);

        if (contSec >= maxSpeechSec) {
          if (activeCue != CUE_BREATHE || (now - lastBreatheCueMs >= 3000UL)) {
            lastBreatheCueMs = now;
            triggerHaptic(CUE_BREATHE);
          }
        } else if (fastSpeechAccumMs >= FAST_SUSTAIN_MS &&
                   (lastSlowCueMs == 0 || (now - lastSlowCueMs >= SLOW_COOLDOWN_MS))) {
          // Primary fast-speech trigger (syllable-rate detector)
          fastSpeechAccumMs = 0;
          triggerHaptic(CUE_SLOW);
        } else if (contSec >= maxSpeechSec * 0.75f) {
          // Secondary fallback trigger (approaching continuous speech threshold)
          if (!slowTriggered && (lastSlowCueMs == 0 || (now - lastSlowCueMs >= SLOW_COOLDOWN_MS))) {
            slowTriggered = true;
            triggerHaptic(CUE_SLOW);
          }
        }
      } else {
        if (prevSpeaking) {
          silenceStartMs = now;
          pauseCountedInGap = false;
        }

        // Decay fast-speech accumulator while silent
        uint32_t decay = dtMs * 2UL;
        fastSpeechAccumMs = (fastSpeechAccumMs > decay) ? (fastSpeechAccumMs - decay) : 0UL;

        if (hasSpokenInSession && !pauseCountedInGap && (now - silenceStartMs >= pauseThresholdMs)) {
          pauseCount++;
          pauseCountedInGap = true;
          contSec = 0.0f;
          slowTriggered = false;
          resetPaceDetector();
          if (hapticPhase == 0) {
            activeCue = CUE_NONE;
          }
        }
      }
    }
  }

  // Emit serial JSON telemetry at 20 Hz (50 ms)
  if (now - lastTelemetryMs >= TELEMETRY_MS) {
    lastTelemetryMs = now;
    emitTelemetry(now);
  }
}
