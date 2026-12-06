/**
 * Nocturne XR Studio — WebMIDI & QWERTY Musical Input Manager
 *
 * - Automatic WebMIDI device discovery (USB / Bluetooth MIDI keyboards & CC controllers)
 * - Supports Note On/Off, Velocity, Pitch Bend, Mod Wheel (CC1), Filter Cutoff (CC74), Sustain (CC64)
 * - Live MIDI CC Learn: arm any 3D knob and twist a hardware MIDI knob to bind them
 * - Desktop QWERTY musical keyboard fallback (Z..M / Q..I)
 */

const QWERTY_MAP = {
  KeyZ: 48, KeyS: 49, KeyX: 50, KeyD: 51, KeyC: 52, KeyV: 53, KeyG: 54,
  KeyB: 55, KeyH: 56, KeyN: 57, KeyJ: 58, KeyM: 59, Comma: 60,
  KeyQ: 60, Digit2: 61, KeyW: 62, Digit3: 63, KeyE: 64, KeyR: 65, Digit5: 66,
  KeyT: 67, Digit6: 68, KeyY: 69, Digit7: 70, KeyU: 71, KeyI: 72, KeyO: 74, KeyP: 76,
};

export class MidiManager {
  constructor(audioEngine, studioState) {
    this.audio = audioEngine;
    this.state = studioState;
    this.access = null;
    this.devices = [];
    this.onStatusChange = null;

    // MIDI CC Learn mappings: ccNum -> { domain, key, min, max, exp }
    this.ccBindings = new Map([
      [74, { domain: 'synth', key: 'cutoff', min: 80, max: 14000, exp: true }],
      [71, { domain: 'synth', key: 'resonance', min: 0, max: 0.92, exp: false }],
      [73, { domain: 'synth', key: 'aAttack', min: 0.005, max: 2.5, exp: true }],
      [72, { domain: 'synth', key: 'aRelease', min: 0.05, max: 4.0, exp: true }],
      [91, { domain: 'fx', key: 'revReturn', min: 0, max: 1.1, exp: false }],
      [94, { domain: 'fx', key: 'tapeWobble', min: 0, max: 0.85, exp: false }],
    ]);
    this.learnTarget = null; // { domain, key, min, max, exp, label }

    this.activeQwerty = new Set();
    this.qwertyOctave = 0;

    this._bindQwerty();
  }

  async init() {
    if (!navigator.requestMIDIAccess) {
      this._notifyStatus('WebMIDI unavailable in this browser');
      return false;
    }
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
      this._refreshInputs();
      this.access.onstatechange = () => this._refreshInputs();
      return true;
    } catch (err) {
      this._notifyStatus('WebMIDI permission denied');
      return false;
    }
  }

  _refreshInputs() {
    if (!this.access) return;
    this.devices = [];
    for (const input of this.access.inputs.values()) {
      input.onmidimessage = (ev) => this._onMidiMessage(ev);
      if (input.state === 'connected') {
        this.devices.push(input.name || 'MIDI Device');
      }
    }
    const label = this.devices.length > 0
      ? `MIDI: ${this.devices[0]}${this.devices.length > 1 ? ` (+${this.devices.length - 1})` : ''}`
      : 'MIDI Ready (Connect keyboard)';
    this._notifyStatus(label);
  }

  _notifyStatus(text) {
    if (this.onStatusChange) this.onStatusChange(text, this.devices);
  }

  armLearn(target) {
    this.learnTarget = target;
    this._notifyStatus(`MIDI Learn: twist CC for ${target.label || target.key}...`);
  }

  cancelLearn() {
    this.learnTarget = null;
    this._refreshInputs();
  }

  async _onMidiMessage(event) {
    const [status, d1, d2] = event.data;
    const cmd = status & 0xf0;
    const channel = status & 0x0f; // 9 (ch 10) = drums!

    if (!this.audio.initialized) {
      await this.audio.resume();
      this.state.syncAllToAudio();
    }

    if (cmd === 0x90 && d2 > 0) {
      const vel = d2 / 127;
      if (channel === 9) {
        // GM Drum map to our 8 tracks
        const trackMap = { 36: 0, 38: 1, 39: 2, 42: 3, 46: 4, 45: 5, 37: 6, 49: 7 };
        const tr = trackMap[d1] ?? (d1 % 8);
        this.audio.triggerDrumPad(tr, vel);
        this.state.emit('drumHit', { track: tr, velocity: vel });
      } else {
        this.audio.noteOn(d1, vel);
        this.state.emit('midiNote', { note: d1, on: true, velocity: vel });
      }
    } else if (cmd === 0x80 || (cmd === 0x90 && d2 === 0)) {
      if (channel !== 9) {
        this.audio.noteOff(d1);
        this.state.emit('midiNote', { note: d1, on: false });
      }
    } else if (cmd === 0xe0) {
      // Pitch bend (-2..+2 semitones)
      const val14 = ((d2 << 7) | d1) - 8192;
      const semi = (val14 / 8192) * 2.0;
      this.audio.setSynthParam('pitchBend', semi);
    } else if (cmd === 0xb0) {
      // Control Change
      const norm = d2 / 127;
      if (this.learnTarget) {
        this.ccBindings.set(d1, { ...this.learnTarget });
        const boundLabel = this.learnTarget.label || this.learnTarget.key;
        this.learnTarget = null;
        this._notifyStatus(`Bound CC${d1} -> ${boundLabel}`);
        return;
      }

      if (d1 === 1) {
        this.audio.setSynthParam('modWheel', norm);
      } else if (d1 === 64) {
        this.audio.setSustain(d2 >= 64);
      } else if (this.ccBindings.has(d1)) {
        const b = this.ccBindings.get(d1);
        const mapped = b.exp
          ? b.min * Math.pow(b.max / Math.max(0.0001, b.min), norm)
          : b.min + (b.max - b.min) * norm;
        this.state.setParam(b.domain, b.key, mapped);
      }
    }
  }

  _bindQwerty() {
    window.addEventListener('keydown', async (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT')) return;

      if (e.code === 'Space') {
        e.preventDefault();
        this.state.togglePlay();
        return;
      }
      if (e.code === 'BracketLeft') { this.qwertyOctave = Math.max(-2, this.qwertyOctave - 1); return; }
      if (e.code === 'BracketRight') { this.qwertyOctave = Math.min(2, this.qwertyOctave + 1); return; }

      const baseNote = QWERTY_MAP[e.code];
      if (baseNote !== undefined && !this.activeQwerty.has(e.code)) {
        this.activeQwerty.add(e.code);
        if (!this.audio.initialized) {
          await this.audio.resume();
          this.state.syncAllToAudio();
        }
        const midi = baseNote + this.qwertyOctave * 12;
        this.audio.noteOn(midi, 0.84);
        this.state.emit('midiNote', { note: midi, on: true, velocity: 0.84 });
      }
    });

    window.addEventListener('keyup', (e) => {
      const baseNote = QWERTY_MAP[e.code];
      if (baseNote !== undefined && this.activeQwerty.has(e.code)) {
        this.activeQwerty.delete(e.code);
        const midi = baseNote + this.qwertyOctave * 12;
        this.audio.noteOff(midi);
        this.state.emit('midiNote', { note: midi, on: false });
      }
    });
  }
}
