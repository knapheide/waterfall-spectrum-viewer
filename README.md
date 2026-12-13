# Waterfall Spectrum Viewer

A real-time FFT spectrum and waterfall (spectrogram) viewer in a single, dependency-free HTML file.
Open `waterfall.html` in any modern browser — no build step, no server, works offline.

## Features

- **Sources:** microphone/line input (with device picker), audio files (button or drag & drop), built-in test signal
- Live spectrum with peak hold, scrolling waterfall with time axis
- Linear or log frequency axis; scroll to zoom, drag to pan, double-click to reset
- FFT size 256–32768, smoothing, adjustable floor/ceiling with **Auto** level
- Colormaps: Turbo, Viridis, Inferno, Magma, Classic, Gray — history recolours live
- Hover readout of frequency, live/peak level and historical level
- Export PNG; settings persist in `localStorage`

## Keyboard

| Key   | Action              |
|-------|---------------------|
| Space | Pause / resume      |
| L     | Toggle linear / log |
| A     | Auto level          |
| C     | Clear history       |
| S     | Save PNG            |

## Microphone notes

The mic requires a secure context: open the file directly (`file://`), or serve it from `localhost` or `https://`.
Plain `http://` hosting blocks microphone access (files and the test signal still work).

On Linux, "device not found" usually means the browser can't reach PulseAudio/PipeWire:

- Check a capture source exists: `pactl list short sources` (ignore `.monitor` entries)
- Snap browsers: `sudo snap connect firefox:audio-record` (or `chromium:audio-record`)
- Flatpak browsers: `flatpak override --user --socket=pulseaudio <app-id>`
