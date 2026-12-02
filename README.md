# FLX·W Web DJ Controller

A browser-based 2-channel DJ controller modeled on the DDJ-FLX4-W layout, built with plain HTML/CSS/JS and the Web Audio API (no build step).

## Features
- Two decks with CDJ-style CUE/PLAY, BEAT SYNC, tempo fader (±6/10/16%/WIDE), MASTER TEMPO (key lock), loops, hot cues and memory cues
- Jog wheels: vinyl scratch, pitch-bend nudge, SHIFT search
- Pad modes: Hot Cue / Keyboard, Pad FX1 / Pad FX2, Beat Jump / Beat Loop, Sampler (16 sounds)
- Mixer: trim, 3-band EQ (−26…+6 dB), CFX filter, Smart CFX, Smart Fader, crossfader, split-cue headphone output
- Beat FX: Delay, Echo, Ping Pong, Spiral, Reverb, Trans, Flanger, Phaser, Filter, Vinyl Brake
- Per-channel song picker, original demo songs, import your own files/folders (saved in the browser)
- Web MIDI with a DDJ-FLX4 default map, MIDI Learn and LED feedback
- Keyboard shortcuts and haptic feedback on supported devices

## Run
Serve the folder over HTTP and open it in Chrome or Edge:

```bash
python3 -m http.server 8765
```

Then visit http://localhost:8765 and press **POWER ON**.
