# Nocturne XR Studio

A professional, studio-grade WebXR electronic music room built for **lush ambient synthwave**, **semi-modular granular synthesis**, and **warm lo-fi tape mastering**. Designed for **Meta Quest 3 (VR & Mixed Reality Passthrough)**, **PCVR**, and **Desktop 2D** with **WebMIDI** support.

## Live Instruments & DSP (100% Off-Main-Thread AudioWorklets)
- **JUNO-V (Analog Poly Synth):** 8-voice PolyBLEP oscillators, per-voice analog drift, ZDF 4-pole ladder filter with drive & bass compensation, stereo BBD chorus (`OFF / I / II / LUSH`), OLED oscilloscope, and playable scale/chord pads.
- **KINETIX-8 (Hybrid Drum Machine & Sequencer):** 8-channel drum engine with 3 curated kits (*80s Linn/707*, *Analog 808/909*, *Lo-Fi Dusty Tape*), Elektron-style polymetric step lengths (`16 / 12 / 10 / 8`), per-track shaping, and kick sidechain trigger output.
- **NEBULA (Semi-Modular & Granular Rack):** 20-grain stereo granular cloud (4 ambient textures + live studio resampling & freeze), West-Coast FM/wavefolder voice, dual LFOs + S&H, multi-mode SVF filter, and interactive glowing 3D Eurorack patch cables.
- **NOCTURNE MASTER (Mixer, Shimmer & Lo-Fi Tape Deck):** 3-bus mixer with VU meters, 8-line Hadamard FDN Shimmer Hall reverb, tempo-synced stereo tape ping-pong delay, animated spinning reel-to-reel tape deck (saturation, wow/flutter, vinyl noise, lo-fi crush, sidechain pump, brickwall limiter), and one-click lossless `.wav` recording.

## Controls
- **Quest 3 VR & Mixed Reality:** Tap **Enter VR** or **Quest 3 MR**. Grab the glowing front **Desk Alignment Bar** to float the rig right over your real desk and physical MIDI keyboard. Hold grip/squeeze while turning knobs for fine-tune mode.
- **WebMIDI:** Connect any USB/Bluetooth MIDI keyboard or CC controller. On desktop, `Shift + Right-Click` any knob to arm **MIDI CC Learn**.
- **Desktop:** Orbit with mouse, drag knobs (`Shift` = fine), drag between Eurorack jacks to patch glowing cables, `Space` = Play/Stop, `Z–M` / `Q–P` = Play keys (`[` / `]` shifts octave), drag & drop `.wav`/`.mp3` files to sample.

## Local Development (HTTPS for Quest 3 LAN)
```bash
python server.py
```
Opens `http://localhost:8080` (Desktop/PCVR) and `https://<LAN-IP>:8443` (Meta Quest 3 over Wi-Fi).
