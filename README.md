# Waterfall Spectrum Viewer

A real-time FFT spectrum and waterfall (spectrogram) viewer in a single, dependency-free HTML file.
Open it in any modern browser — no server, no install, works offline. The page is built from the sources in
[`src/`](src); the built file isn't kept in the repository. Use the published copy below (save it to keep a copy
that works offline), or build it yourself with `npm run build` (Node.js only) and open `dist/waterfall.html`
(see [Development](#development)).

The latest version from `main` is at <https://knapheide.github.io/waterfall-spectrum-viewer/>.
The repository also holds a second single-file program, the [Audio Vector Network Analyzer](#audio-vector-network-analyzer),
at <https://knapheide.github.io/waterfall-spectrum-viewer/vna.html>.
Each pull request gets a preview at `https://knapheide.github.io/waterfall-spectrum-viewer/pr-preview/pr-<number>/`, linked in a comment on the PR (both published by `.github/workflows/pages.yml`).
Each publish adds a commit to the `gh-pages` branch; the **Prune gh-pages** workflow (Actions tab → Run workflow) squashes it to a single commit and removes previews of closed pull requests.

## Features

- **Live view:** microphone/line input (with device picker) or built-in test signal, scrolling waterfall
  with peak-hold spectrum, adjustable speed and smoothing
- **Analysis view:** audio files open *whole* and immediately; zoom and scroll freely in time and frequency
  - Live input is captured continuously (last 5 minutes) — press **Analyse** to open it in the same view
  - Overview strip of the whole recording with the current viewport; click/drag it to jump
  - Playback with a moving play position; click the spectrogram to set where playback starts
  - **Visible band only** (B): play back just the frequency range in view (8th-order Butterworth high/low-pass
    at its edges); the filters follow zoom and pan while playing
  - Spectrum panel shows the slice under the cursor plus the max over the visible time
  - Export the audio as WAV (handy for mic captures)
- **Band level panel** (left of the waterfall, toggle with **Energy**): the total level of everything in the
  visible frequency range over time, in dBFS RMS (full-scale sine = 0 dB). Zoom or pan in frequency to pick the
  band; hover it for exact values. Uses mean power across each row, so it stays correct when zoomed out.
  The selector next to **Energy** switches the panel between dB and linear power (full-scale sine = 1)
- **Navigation:** drag to pan, Ctrl+drag a box to zoom in (right-click steps back), pinch to zoom on trackpads and touchscreens
- Linear or log frequency axis, FFT size 256–32768, adjustable floor/ceiling with **Auto** level
- Colormaps: Turbo, Viridis, Inferno, Magma, Classic, Gray
- Hover readout of frequency, time and level; settings persist in `localStorage`
- **Export:**
  - **Spectrum JSON** — the spectrum in the top panel (live frame, or the analysis slice under the cursor / at the
    play position) at full FFT-bin resolution over the visible band, plus the peak line as drawn
  - **Band JSON** — the band level for every row in view, with times (analysis: seconds into the recording;
    live: seconds before now plus wall-clock timestamps)
  - **Waterfall PNG** — the waterfall image alone at full resolution, file name includes the frequency/time range
  - **Screenshot** — the whole view with axes and panels (S)
  - **WAV** — the analysed audio (analysis view)

## Controls

| Input | Live view | Analysis view |
|-------|-----------|---------------|
| Drag | pan frequency | pan frequency and time |
| Ctrl+drag (⌘+drag on Mac) | zoom to a frequency band | zoom to box (thin box: one axis only) |
| Right-click / Backspace / **Zoom back** | undo last box zoom | undo last box zoom |
| Pinch (trackpad) / Ctrl+wheel | zoom frequency | zoom time (on spectrum: zoom frequency) |
| Two-finger pinch (touchscreen) | zoom frequency | zoom time and frequency independently, and pan |
| Wheel | zoom frequency | scroll time (on spectrum: zoom frequency) |
| Shift+wheel | — | pan frequency |
| Alt+wheel | — | zoom frequency |
| Right/middle-drag | pan frequency | pan frequency and time |
| Click | — | set play position |
| Double-click / F | reset frequency | fit whole recording |
| Space | pause / resume | play / pause |
| Enter | open capture in analysis view | — |
| B | — | toggle **Visible band only** playback |
| ↑ ↓ PgUp PgDn Home End | — | scroll time |
| + / − | — | zoom time |
| Esc | — | back to live |
| L / A / S | lin↔log / auto level / save PNG | same |
| C | clear history and capture | — |

## How the analysis view works

Files are decoded in full (`decodeAudioData`) and analysed with the page's own FFT, using the same
Blackman window and dBFS scaling as the live `AnalyserNode`, so levels match between views. Each pixel row
covers a slice of time; when a row spans more audio than one FFT window, several windows are taken across
it and the per-bin maximum is kept, so short events stay visible when zoomed out. Rows are computed on
demand (coarse first, then refined) in a pool of Web Workers and cached, so scrolling and frequency zoom
are fast. If the browser refuses workers, it falls back to the main thread.

Very long files need memory for the decoded audio (roughly 10 MB per minute per channel at 44.1 kHz).

## Microphone notes

The mic requires a secure context: open the file directly (`file://`), or serve it from `localhost` or `https://`.
Plain `http://` hosting blocks microphone access (files and the test signal still work).

On Linux, "device not found" usually means the browser can't reach PulseAudio/PipeWire:

- Check a capture source exists: `pactl list short sources` (ignore `.monitor` entries)
- Snap browsers: `sudo snap connect firefox:audio-record` (or `chromium:audio-record`)
- Flatpak browsers: `flatpak override --user --socket=pulseaudio <app-id>`

## Audio Vector Network Analyzer

`vna.html` measures complex gain (magnitude and phase) and impedance over frequency, using the computer's audio
output as the source and its line input as the receiver. Like the viewer it is one HTML file that works offline.
**Demo** runs it on a simulated sound card and device, without hardware or sound.

**Wiring** (all grounds joined; the page shows both as diagrams):

| | Left input (reference) | Right input (measured) |
|---|---|---|
| Transmission: filters, amplifiers, cables | output | output → device → input |
| Impedance: speakers, coils, capacitors | output | output → series resistor *R ref* → input, with the device from there to ground |

The reference channel cancels the sound card's response and delay. With a mono or microphone input choose
**L only**: the input is then compared with the generated signal, which needs a calibration to be meaningful.
Start with the volume low. Connect only line-level circuits to an input, never mains or a power amplifier's output.

- **Stimulus:** stepped sine (a tone per point, selectable IFBW and settling time) or a fast chirp; 11–2001 points,
  log or linear, output level, averaging, continuous or single sweeps
- **Distortion:** both stimuli keep a device's harmonics out of its gain and impedance traces. Stepped sine also measures
  them: THD (harmonics 2–5, as far as they fit below 0.45 × the sample rate) and each harmonic relative to the
  fundamental, at the measuring input. The sound card's own distortion and noise are included and calibration does not
  change these traces, so measure a straight connection first and store it for comparison
- **Calibration:** *Thru* for transmission; *Open*, *Short* and *Load* (a known resistor) for impedance, which
  removes gain mismatch and the loading of the input. *Open* alone corrects the gain mismatch only
- **Displays:** two plots, each with gain, phase, unwrapped phase, group delay, real/imaginary, or |Z|, phase, R, X,
  series L or C, |Γ|, SWR, THD, harmonics 2–5; plus a polar plot or Smith chart (centre = *R ref*)
- **Tools:** up to 6 markers, max/min, −3 dB bandwidth and Q, stored comparison trace, delay removal,
  export as CSV, Touchstone `.s1p` and PNG

Calibrations last until the audio device is closed. Changing sweep points keeps them (they are interpolated);
a sweep outside the calibrated range is shown uncalibrated, with a note. With a single input the phase relies on the
round-trip delay staying constant, so recalibrate if the phase starts to tilt.

The chirp is always logarithmic, whatever the point spacing: a device's harmonics then arrive as separate echoes ahead
of its impulse response and are cut off (Farina's method). The separation is weakest for short chirps and at the lowest
frequencies, so use a longer chirp or stepped sine there.

## Development

The pages are written as separate files under `src/` and combined into `dist/waterfall.html` and `dist/vna.html` by a small
build script with no dependencies (Node.js only):

| Path | Contents |
|------|----------|
| `src/index.html` | page template: lists the files below in order |
| `src/styles.css` | all styles |
| `src/html/` | markup: `header.html` (toolbar), `analysis-bar.html`, `view.html` (canvases, splash) |
| `src/js/core.js` | constants, settings and `localStorage` |
| `src/js/colormaps.js` | colormaps and lookup table |
| `src/js/audio.js` | audio context, mic / file / test sources, live capture worklet |
| `src/js/fft.js` | radix-2 FFT |
| `src/js/analysis-compute.js` | analysis state, windowing, spectra from frames |
| `src/js/worker-pool.js` | Web Worker pool for the analysis FFTs |
| `src/js/analysis-view.js` | analysis rows, scheduling, rendering, overview, playback, WAV |
| `src/js/geometry.js` | layout and frequency ↔ pixel mapping, frequency zoom and pan |
| `src/js/energy.js` | band level |
| `src/js/live.js` | live per-frame processing |
| `src/js/drawing.js` | spectrum, waterfall, axes, energy panel, overlay |
| `src/js/loop.js` | main animation loop |
| `src/js/ui.js` | info line, toasts, controls, auto level |
| `src/js/export.js` | JSON / PNG exports |
| `src/js/zoom.js` | box zoom and zoom history |
| `src/js/controls.js` | button and keyboard bindings |
| `src/js/pointer.js` | mouse, wheel, touch pinch, drag and drop |
| `src/js/boot.js` | start-up |

The vector network analyzer lives in `src/vna/` and shares `src/styles.css` and `src/js/fft.js` with the viewer:

| Path | Contents |
|------|----------|
| `src/vna/index.html`, `header.html`, `view.html`, `vna.css` | page template, controls, plot area and start card, extra styles |
| `src/vna/js/core.js` | settings, number formatting, toasts |
| `src/vna/js/signal.js` | stimulus generation, phasor detection, delay finding |
| `src/vna/js/audio.js` | audio ports, generator and recorder worklets, demo simulation |
| `src/vna/js/correct.js` | calibration, impedance and Γ, display formats |
| `src/vna/js/run.js` | sweeps, averaging, calibration runs, input checks |
| `src/vna/js/plot.js` | plots, Smith chart, markers, bandwidth |
| `src/vna/js/ui.js` | controls, exports, pointer and keys, main loop |

A line holding only `<!-- @include path -->` in the template is replaced by that file. All JS files go into one
`<script>`, so they share one scope and run in the order the template lists them — keep that order when adding
code (a file may use what earlier files define at load time; functions may refer to anything).

```bash
npm run build   # write dist/waterfall.html and dist/vna.html from src/
```

`dist/` is ignored by git: commit only `src/`. `npm test` rebuilds first (run `npm run build` before calling
`npx playwright test` directly), and the Pages workflow builds the published copy.

## Tests

The viewer ships as a single HTML file; the repository also holds browser tests for it
([Playwright](https://playwright.dev), headless Chromium). They drive the real page with synthetic audio of known
content — a 1 kHz tone, a sweep, a click and a 5 kHz burst — and check the results against values worked out
by hand: FFT frequency and level, band levels, zoom and pan ranges, playback following, exports, live input
(Chrome's fake microphone) and the error shown when there is no microphone. The analyzer's tests measure its
simulated devices and compare the calibrated result with their known response.

```bash
npm install
npx playwright install chromium   # once, if Playwright's Chromium isn't installed yet
npm test                          # the suite (~1.5 min)
npm run test:perf                 # optional: timings on a 10-minute file, printed to the console
```

The tests also run on GitHub Actions for every push and pull request.
