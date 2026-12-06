# Project Rhetis (VocalPace) — Team Rhetis

> **Real-Time Speaking & Breathing Biofeedback (Web Serial + ESP32-C3) + Gemini AI Post-Session Coaching**

Project Rhetis (**VocalPace** by **Team Rhetis**) is a dark-mode-first browser Web Application (**React + TypeScript + Vite + Tailwind CSS**) paired with an **ESP32-C3 Super Mini** breadboard prototype over **USB Type-C** using the browser **Web Serial API** (**Google Chrome** / **Microsoft Edge**).

During speaking practice, the ESP32-C3 processes live audio from an **INMP441** MEMS microphone on-device, drives a **1027** coin vibration motor for silent haptic pacing/breathing cues, and streams 20 Hz telemetry to the web app for zero-cognitive-load peripheral visual feedback and **Gemini 2.5 Flash** post-session coaching.

---

## ⚡ Quick Start (Web App)

### 1. Install Dependencies & Run Dev Server
```bash
npm install
npm run dev
```
Open the local URL printed in the terminal (e.g., `http://localhost:5173`) in **Google Chrome** or **Microsoft Edge** (Web Serial API is required for hardware connection; a built-in **20 Hz Demo Simulator** is also included for testing without hardware).

### 2. Configure Gemini API Key (Optional)
Copy `.env.example` to `.env` and add your Gemini API key:
```bash
cp .env.example .env
```
```env
VITE_GEMINI_API_KEY=your_gemini_api_key_here
```
Alternatively, click the **Settings** gear icon in the top-right corner of the app to paste your API key (stored locally in browser `localStorage`) or enable **Mock AI Mode** to test the post-session dashboard offline.

---

## 🔧 Firmware Requirements & Flashing

Open `firmware/rhetis_esp32c3/rhetis_esp32c3.ino` in the **Arduino IDE**:

- **Target Core:** **ESP32 Arduino Core 2.0.17** (uses `ledcSetup`, `ledcAttachPin`, and `driver/i2s.h`)
- **Board:** `ESP32C3 Dev Module`
- **USB CDC On Boot:** **Enabled** (required for native USB Type-C serial communication)
- **Serial Baud Rate:** **`115200` baud (`8N1`)**, newline-delimited JSON (`\n`)

---

## 🛠️ Hardware Pinout (`ESP32-C3 Super Mini`)

### INMP441 MEMS Microphone (I2S Interface)
| INMP441 Pin | ESP32-C3 Super Mini Pin | Description |
|---|---|---|
| `VDD` | `3.3V` | Regulated 3.3V power |
| `GND` | `GND` | Common ground |
| `SCK` | `GPIO 4` (`IO4`) | I2S Bit Clock (BCLK) |
| `WS` | `GPIO 5` (`IO5`) | I2S Word Select (LRCLK) |
| `SD` | `GPIO 6` (`IO6`) | I2S Serial Data (`I2S_CHANNEL_FMT_ONLY_LEFT`) |
| `L/R` | `GND` | Left channel select |

### 1027 Coin Vibration Motor Driver Circuit
| Component | Connection |
|---|---|
| **PWM Control Pin** | `GPIO 7` (`IO7`) → `1kΩ` base resistor → **`2N2222`** NPN transistor base (LEDC channel 0, 5 kHz, 8-bit) |
| **Motor & Transistor** | `3.3V` / power rail → `1027` motor `+`; `1027` motor `-` → `2N2222` collector; `2N2222` emitter → `GND` |
| **Flyback Protection** | **`1N4007`** diode across `1027` motor terminals (cathode to `+`, anode to collector/`-`) |
| **USB Interface** | USB Type-C (`USB CDC On Boot: Enabled`) |

---

## 🔌 Hardware Serial Protocol

- **Connection:** Web Serial API at **115200 baud** (`8N1`), newline-delimited JSON (`\n`).

### Incoming Telemetry (20 Hz from ESP32-C3)
```json
{"ts":12345,"cal":false,"rms":412.5,"floor":320.0,"speaking":true,"contSec":6.40,"pauses":3,"pwm":100,"cue":"none","pauseMs":600,"syllableRate":3.4,"pace":136}
```
| Key | Type | Description |
|---|---|---|
| `ts` | `number` | Hardware timestamp in milliseconds |
| `cal` | `boolean` | `true` during active 15-second ambient noise calibration |
| `rms` | `number` | Live audio RMS level captured by the INMP441 microphone |
| `floor` | `number` | Calibrated or manually set ambient noise floor (`100`–`5000` RMS) |
| `speaking` | `boolean` | Live Voice Activity Detection (VAD) flag |
| `contSec` | `number` | Elapsed seconds of continuous speaking without a qualifying breath pause |
| `pauses` | `number` | Total detected breath/phrasing pauses in current session |
| `pwm` | `number` | Active haptic motor PWM intensity (`40%`–`100%`, default `100%`) |
| `cue` | `string` | Active cue: `"none"`, `"slow"` (`300ms` 1-pulse), or `"breathe"` (`240ms/180ms/240ms` 2-pulse) |
| `pauseMs` | `number` | Minimum breath-pause threshold in milliseconds (`350`–`1200`, default `600`) |
| `syllableRate` | `number` | Rolling 3-second detected syllable peak rate (`peaks/sec`) |
| `pace` | `number` | Estimated live speaking pace in WPM (`syllableRate * 40`) |

### Outgoing Commands (Web App → ESP32-C3, terminated with `\n`)
```json
{"cmd":"calibrate_15s"}
{"cmd":"set_floor","val":1200}
{"cmd":"set_pause_ms","val":450}
{"cmd":"reset"}
{"cmd":"cue","type":"slow"}
{"cmd":"cue","type":"breathe"}
{"cmd":"config","maxSpeechSec":15,"pwmPct":100,"vadMult":2.5,"fastSyllableRate":4.8}
```

---

## 🎯 Key Features

1. **ESP32-C3 Microphone-First Practice & Rehearsal:** Uses the ESP32-C3's INMP441 telemetry directly for live practice, teleprompter voice-synced scrolling, and session logging without prompting for laptop microphone permission (with an optional **"Use Laptop Mic (No Hardware)"** fallback toggle).
2. **Real-Time Fast-Speech & Breath Biofeedback:** Combines a 40 Hz syllable-rate detector (`CUE_SLOW` at sustained fast pace or `75%` of `maxSpeechSec`) with a continuous-speech breath trigger (`CUE_BREATHE`) and a peripheral Green / Amber / Blue glow ring.
3. **Personalized Breath Pause Calibration:** Guided 3-sentence reading modal measures natural phrase pauses and calibrates the pause threshold (`0.35s`–`1.20s`), synced to the ESP32-C3 via `set_pause_ms`.
4. **15-Second Ambient Floor Calibration & Manual Fine-Tuning:** 15s hardware calibration (`calibrate_15s`) plus real-time manual RMS floor slider/input (`100`–`5000` RMS via `set_floor`).
5. **Post-Session AI Coaching & Local History:** Generates coaching reports and telemetry timelines via Gemini 2.5 Flash (or Mock AI Mode) and stores history locally in `localStorage` with one-click deletion and JSON export.

---

## 📜 Non-Medical Coaching Notice
> **Notice:** Project Rhetis (VocalPace) is a general communication and speech rehearsal coaching tool, not a medical device. It is intended for public speaking pacing, presentation confidence, and breath awareness.
