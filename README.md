# Ripple

> A full-screen generative canvas & Web Audio toy — tap or click anywhere to send glowing
> rings rippling outward with harmonic synthesised tones.

## Tech

| Concern | Choice |
|---|---|
| Bundler | [Vite 6](https://vite.dev/) |
| Language | TypeScript 5 (strict, ES2022) |
| Rendering | Canvas 2D with additive blending (`globalCompositeOperation: "lighter"`) |
| Audio | Web Audio API — purely synthesised (zero audio sample files) |
| Input | Pointer Events API (mouse, touch, stylus unified with drag-speed & multi-touch) |
| PWA | Service Worker (shell precache + runtime JS caching) + Web Manifest + SVG icon |
| Libraries | **None** (zero runtime dependencies, zero cookies, zero network calls) |

---

## Quick start

```bash
# 1. Start the dev server
pnpm dev            # → http://localhost:5173

# 2. Production build
pnpm build          # outputs to dist/

# 3. Preview production build
pnpm preview        # → http://localhost:4173
```

---

## Kids Edition (ages 1–4)

Kids mode is **on by default**. Open `/?kids=0` for the original dark-pond experience (handy for development); `/?kids=1` forces kids mode on.

- **Cartoon characters** — frog, duck, fish, turtle, ladybug and butterfly pop up where a child taps. They are plain SVG files in `public/characters/`, drawn on their own overlay canvas (`src/characters.ts`) so the pond's trail-fade never smears them. Swap in better art by replacing the files and keeping the same names.
- **Instruments, not animal noises** — each character always plays the same instrument (frog = xylophone, duck = kazoo, fish = marimba, turtle = drum, ladybug = glockenspiel, butterfly = music box). Pitch still follows the tap position, so every sound is in key. All voices are synthesised in `src/instruments.ts`; there are still zero audio files.
- **Surprises** — every 5–9 taps the character does a flip and a silly sound plays (slide whistle, trombone wah, bike horn, squeak or boing).
- **Gentle by design** — character sounds are limited to 3 per second (extra taps fall back to the soft base note), start volume is capped at 60%, the master low-pass is lowered to 6 kHz, and every instrument is kept under a 4.2 kHz ceiling (tests enforce this for every scale).
- **Toddler-proof input** — the 3-finger debug gesture and keyboard shortcuts are off, and drags keep working with several fingers down.
- **Parent area** — press and hold the small gear in the top-right corner for 3 seconds to open settings: volume, scale, pond (Day/Night) and a **bedtime timer** (Off / 10 / 20 min). When time is up the pond dims, the volume fades, then the pond sleeps until a parent holds the gear to wake it. (A hold is a light gate, not a security lock.)
- **Idle** — after 6 seconds without touches a character peeks out, and the fireflies are larger.
- **Tuning** — everything lives in `CONFIG.kids` in `src/config.ts`.

---

## Features

### 1. First-Run Screen & Sound Notice
- An unobtrusive, centered sound notice: **`Tap anywhere. Sound on.`**
- Pulses gently on initial load to set auditory expectations.
- Fades out smoothly on the very first user interaction without blocking touches.

### 2. PWA & Service Worker
- Pre-caches static shell entries (`/`, `/index.html`, `/manifest.webmanifest`, `/icon.svg`) in `sw.js` and caches hashed Vite JS bundles (`/assets/*.js`) at runtime upon first fetch; offline launch requires at least one prior online load after the service worker activates so the JS bundle is cached.
- Installable on mobile home screens (iOS Safari "Add to Home Screen" & Android Chrome PWA install prompt).

### 3. Magnetic Timing & Lookahead Scheduler
- **Eighth-note grid**: ~70 BPM (~428.6 ms per step) with light swing.
- **Magnetic Snapping**: If a tap lands within **120 ms** of an eighth-note grid step, it snaps to that step using a Web Audio lookahead scheduler (100 ms lookahead horizon). Otherwise, plays immediately.
- **Settings Toggle**: Easily toggle the magnetic grid on/off via the HUD button in the top-right corner.

### 4. Interference Reward
- When two expanding rings visually intersect, the app plays a **soft fifth** above the lower note and spawns a **faint shimmer of luminous spark particles** at the intersection points.
- Rate-limited to **at most 4 triggers per second** for acoustic and visual clarity.

### 5. Idle Behaviour & Drifting Fireflies
- **Pond Idling**: After 20 seconds of inactivity, subtle quiet ripples appear automatically at gentle intervals so the pond never feels static.
- **Drifting Fireflies**: Bioluminescent fireflies drift in smooth organic paths across the dark water with breathing luminescence.

### 6. Safety, Reduced Motion & Pooling
- **Spawn Rate Softening**: Limits bright un-ramped ring spawns to 3 per second; any additional rings spawned within the 1-second window use a 200 ms soft fade-in ramp (note: this does not measure full-screen luminance or flash area per WCAG 2.3.1).
- **Reduced Motion Mode**: Automatically respects the OS `prefers-reduced-motion` setting (and includes a manual toggle in the HUD). In Reduced Motion mode, rings expand slower, stay smaller, fade in with a soft ramp, and avoid flashes.
- **Adaptive Performance**: If frame time stays above 20 ms for 2 seconds (dropping below 50 FPS), Ripple automatically switches to an Eco detail mode (reducing glow passes and firefly density). Ring and particle pools reuse pre-allocated slots, though minor per-frame allocations (such as active ring lists and colour strings) still occur in the Canvas 2D loop.

### 7. "Feel Test" Mode (`?test=1`)
Designed specifically for 10-person observational user studies:
- Append **`?test=1`** to the URL (e.g. `https://ripple.pages.dev/?test=1`).
- **Hidden 2-minute timer**: Runs silently in the background without any prompts or countdowns to observe natural engagement.
- **Played Past 2 Minutes**: Records whether the tester naturally kept playing past 120 seconds.
- **Observer Feedback Form**:
  - Automatically shows a discreet `📋 Complete Feel Test` button after 2 minutes (or press **Shift + T**).
  - Quick logger for: **smiled**, **said one more**, or **neither**, plus optional tester notes.
  - Saves locally in `localStorage` and exports as CSV (`downloadFeelTestCSV()`).

### 8. Hidden Debug Panel & Latency Telemetry
- **How to toggle**:
  - **3-finger tap** on touchscreens
  - Append **`?debug=1`** to the URL query string
  - Keyboard shortcut: **\`** (backtick) or **Shift + D**
  - Or click the **🛠️** icon in the HUD
- **Live telemetry displayed**:
  - **Tap-to-Ring time** (ms): from pointerdown to ring spawn in memory
  - **Estimated Tap-to-Sound latency** (ms): `AudioContext.baseLatency` + `outputLatency` + scheduling delay + dispatch delay
  - **Frame time** (ms) and live FPS
  - **Live ring count** (active / 150)
  - **Live voice count** (active / 24)
- **JSON Export**: Downloads the last 100 tap measurements with hardware specs and breakdown.

### 9. Privacy-First Local Analytics
- Tracks `first_tap_ms`, `taps_in_first_30s`, `session_length`, and `reached_2_minutes`.
- Stored safely in memory and in `localStorage` wrapped in `try/catch`.
- Exportable as CSV via `window.downloadAnalyticsCSV()`.

### 10. Centralized Configuration (`config.ts`)
All numbers and parameters are grouped inside [`src/config.ts`](src/config.ts) for easy tuning.

---

## Deploying to Cloudflare Pages (Free Tier)

Cloudflare Pages provides global CDN hosting with automatic HTTPS and HTTP/3 support on the free tier.

### Option A: Git Integration (Recommended)
1. Push your code to a GitHub or GitLab repository.
2. Log in to the [Cloudflare Dashboard](https://dash.cloudflare.com/) and navigate to **Workers & Pages** > **Create application** > **Pages** > **Connect to Git**.
3. Select your repository and configure build settings:
   - **Project name**: `ripple`
   - **Production branch**: `main`
   - **Framework preset**: `None`
   - **Build command**: `pnpm run build` *(or `npm run build`)*
   - **Build output directory**: `dist`
4. Under **Environment variables**, optionally specify:
   - `NODE_VERSION`: `20`
5. Click **Save and Deploy**. Cloudflare will build the site and provide an instant `*.pages.dev` URL.

### Option B: Direct Upload via Wrangler CLI
Deploy directly from your terminal in under 30 seconds without linking a Git repository:
```bash
# 1. Build the production assets
pnpm run build

# 2. Deploy to Cloudflare Pages
pnpm exec wrangler pages deploy dist --project-name=ripple
```

---

## 10-Person Feel Test Checklist

Use this checklist across testing rounds:

### Target Device Matrix
1. **Low-end Android** (e.g. Moto G / Redmi 9 / Galaxy A1x, Android 11+)
2. **Mid-range Android** (e.g. Pixel 7a / Galaxy A54 / Nothing Phone, 90/120Hz display)
3. **iPhone** (e.g. iPhone 11 / 13 / 15, iOS Safari)
4. **Desktop**: Chrome, Firefox, and Safari on macOS / Windows

---

### Verification Checklist per Device

#### 1. Audio Unlock & Initial Tap
- [ ] **Sound on first gesture**: Tap anywhere on the dark canvas. Does the AudioContext unlock immediately with no audible delay or pop?
- [ ] **First-run notice**: Does `"Tap anywhere. Sound on."` disappear smoothly upon the first tap?
- [ ] **iOS Mute Switch / Silent Mode**:
  > *Note on iOS*: Web Audio by default respects the physical Silent/Ringer toggle on iPhones. Ensure testers switch the physical mute slider to **Ring** or turn off Silent Mode in Control Center, or use headphones.
- [ ] **Headphone / Bluetooth Latency**: Check `AudioContext.outputLatency` in the debug panel when testing on Bluetooth vs wired headphones vs device speakers.

#### 2. Frame Rate & Thermal Impact
- [ ] **60 FPS Baseline**: Does the canvas stay fluid during rapid multi-finger play?
- [ ] **Adaptive Eco Mode Trigger**:
  - On low-end Android, check if frame times exceed 20 ms.
  - Does the HUD badge transition to `"Eco Mode"` after 2 seconds?
  - Verify that visual detail drops to 1 glow layer and fireflies reduce to 6 smoothly without crashing.
- [ ] **Battery & Thermal Throttling**: Run for 5+ minutes continuous play. Does the back of the device remain cool to the touch?

#### 3. Gesture Suppression & Multi-Touch
- [ ] **Pinch-to-zoom**: Try double-tapping or pinching with two fingers. Does the browser prevent zoom?
- [ ] **Overscroll bounce**: Try swiping rapidly across the edges. Is pull-to-refresh and elastic bounce suppressed?
- [ ] **Multi-finger chords**: Tap with 2, 3, and 4 fingers simultaneously. Do all rings bloom additively with distinct pitches?

#### 4. Feel Test Procedure (`?test=1`)
- [ ] Open the link with `?test=1` on the tester's device.
- [ ] Hand the device to the participant with no instructions beyond: *"Have a play with this for a moment."*
- [ ] **Observe silently**:
  - Did they smile?
  - Did they keep playing past the hidden 2-minute mark?
  - Did they say *"one more"* or try creating patterns?
- [ ] When they naturally pause or finish:
  - Tap `📋 Complete Feel Test` at the bottom-right (or press **Shift + T**).
  - Select **smiled / said one more / neither**.
  - Note any spontaneous quotes or gestures.
  - Click **Save Record**.
- [ ] At the end of the 10 tests, click **📊 CSV Export** to collect the full dataset.
