# Ripple Desktop 5-Minute Smoke Checklist

Run `pnpm dev` and open `http://localhost:5173` in a desktop browser (with audio unmuted).

1. **First-Run Notice & First Tap**
   - [ ] Centered `"Tap anywhere. Sound on."` notice is visible on load.
   - [ ] Click anywhere on the dark canvas: the notice fades out, a glowing ring spawns at the cursor, and a soft pentatonic note plays immediately.
   - [ ] Horizontal position changes pitch (left = lower, right = higher across 2 octaves); vertical position changes brightness/reverb (top = bright/dry, bottom = dark/wet).

2. **All Four Scales**
   - [ ] Click the scale button in the top-right HUD to cycle through all 4 scales:
     - `Major Pentatonic`
     - `Rāga Bhūpālī`
     - `Hirajoshi`
     - `Blues`
   - [ ] Verify tapping spawns rings with noticeably different pitch intervals for each scale, and clicking the HUD button itself does **not** spawn a ring underneath.

3. **Magnetic Grid Toggle**
   - [ ] With `Grid: ON`, tap repeatedly near an ~430 ms eighth-note pulse and verify taps snap onto the grid.
   - [ ] Click `Grid: ON` to switch to `Grid: OFF` and verify taps play immediately without snapping.

4. **Motion Modes & Reduced Motion**
   - [ ] Click `Motion: Auto` -> `Motion: Reduced` -> `Motion: Full`.
   - [ ] In `Motion: Reduced`, verify rings are smaller, expand more slowly, and fade in without sudden flashes; verify fireflies stop pulsing and drift slower.
   - [ ] Toggle OS `prefers-reduced-motion: reduce` (or DevTools Rendering emulation) while on `Motion: Auto` and verify it honours the OS setting.

5. **Debug Panel (`?debug=1` / `` ` `` / `Shift+D` / `🛠️`)**
   - [ ] Open the debug panel via `?debug=1`, pressing `` ` ``, or clicking `🛠️`.
   - [ ] Verify live telemetry updates: Tap-to-Ring Time, Est. Tap-to-Sound (with `sched | base | out`), Frame Time, Live Rings (`/ 150`), Live Voices (`/ 24`), and Local Analytics (`First tap`, `Taps in first 30s`, `Session length`, `Reached 2 min`).
   - [ ] Click **Export Last 100 Measurements (JSON)** and verify a `.json` file downloads.
   - [ ] Click **Download Analytics Log (CSV)** and verify a `.csv` file downloads with `session_id`, `first_tap_ms`, `taps_in_first_30s`, `session_length_seconds`, `reached_2_minutes`.

6. **Feel Test Mode (`?test=1`)**
   - [ ] Open `http://localhost:5173/?test=1`.
   - [ ] Tap on the canvas, then press `Shift+T` (or wait 2 minutes for the `📋 Complete Feel Test` button).
   - [ ] Type a Tester ID, pick `smiled` / `said one more` / `neither`, type notes in the textarea (including spaces, uppercase `D`, or backtick `` ` ``), and click **Save Record**.
   - [ ] Click **CSV Export** and verify the `.csv` file downloads with the submitted row.
