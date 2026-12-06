/**
 * Nocturne XR Studio — Center Console: "JUNO-V" Analog Poly Synth
 */

import * as THREE from 'three';
import {
  makeChassis, makeLabelMesh, KnobWidget, ButtonWidget, PadWidget, JackWidget, OledDisplayWidget,
} from '../widgets.js';
import { NOTE_NAMES } from '../../state/studio-state.js';

const WAVES = ['SAW', 'PLS', 'TRI'];
const CHORUS_MODES = ['OFF', 'CH I', 'CH II', 'LUSH'];
const SEQ_MODES = ['SEQ', 'ARP', 'OFF'];

export class PolySynthConsole {
  constructor(state, audio, patchCables) {
    this.state = state;
    this.audio = audio;
    this.patchCables = patchCables;
    this.group = new THREE.Group();
    this.knobs = new Map();
    this.buttons = [];
    this.pads = [];
    this.padActiveNotes = new Map();
    this.scopeSamples = new Float32Array(128);
    this.lastParamReadout = 'JUNO-V READY';
    this.readoutTimer = 0;

    const W = 0.64, H = 0.37, D = 0.055;
    this.group.add(makeChassis(W, H, D, 'JUNO-V', '8-VOICE ANALOG POLY', 0x38e8ff));

    // OLED Oscilloscope & Readout
    this.oled = new OledDisplayWidget(0.19, 0.068, 256, 92);
    this.oled.group.position.set(-0.20, 0.095, 0.002);
    this.group.add(this.oled.group);

    // --- HELPER TO ADD KNOBS ---
    const addKnob = (key, label, x, y, opts = {}) => {
      const k = new KnobWidget({
        label,
        value: state.synth[key],
        accentHex: opts.accentHex ?? 0x38e8ff,
        min: opts.min ?? 0,
        max: opts.max ?? 1,
        exp: opts.exp ?? false,
        step: opts.step ?? 0,
        radius: opts.radius ?? 0.0155,
        format: opts.format,
        midiBind: { domain: 'synth', key, min: opts.min ?? 0, max: opts.max ?? 1, exp: !!opts.exp, label: `SYNTH ${label}` },
        onChange: (val, widget) => {
          state.setParam('synth', key, val);
          this.showReadout(`${label}: ${widget.getFormattedValue()}`);
        },
      });
      k.group.position.set(x, y, 0.002);
      this.group.add(k.group);
      this.knobs.set(key, k);
      return k;
    };

    // --- ROW 1 (TOP RIGHT): FILTER & DRIVE (HERO SECTION) ---
    addKnob('cutoff', 'CUTOFF', -0.025, 0.096, {
      min: 70, max: 14000, exp: true, radius: 0.021, accentHex: 0xff9d38,
      format: (v) => v >= 1000 ? `${(v / 1000).toFixed(1)}kHz` : `${Math.round(v)}Hz`,
    });
    addKnob('resonance', 'RESO', 0.052, 0.096, { min: 0, max: 0.9, accentHex: 0xff9d38 });
    addKnob('drive', 'DRIVE', 0.118, 0.096, { min: 0, max: 1, accentHex: 0xff5a7a });
    addKnob('envAmt', 'F.ENV', 0.184, 0.096, { min: -0.6, max: 1, accentHex: 0xff9d38 });
    addKnob('analogDrift', 'DRIFT', 0.252, 0.096, { min: 0, max: 1, accentHex: 0xc278ff });

    // --- ROW 2 (MIDDLE): OSC & ENVELOPES ---
    addKnob('oscMix', 'OSC MIX', -0.268, 0.004, { min: 0, max: 1 });
    addKnob('osc2Detune', 'DETUNE', -0.204, 0.004, { min: 0, max: 35, format: (v) => `${Math.round(v)}c` });
    addKnob('subLevel', 'SUB', -0.140, 0.004, { min: 0, max: 1 });
    addKnob('pwm', 'PWM', -0.076, 0.004, { min: 0.12, max: 0.88 });

    addKnob('aAttack', 'ATTACK', -0.004, 0.004, { min: 0.004, max: 2.5, exp: true, accentHex: 0x48ff9c, format: (v) => `${v.toFixed(2)}s` });
    addKnob('fDecay', 'DECAY', 0.060, 0.004, { min: 0.04, max: 3.0, exp: true, accentHex: 0x48ff9c, format: (v) => `${v.toFixed(2)}s` });
    addKnob('aRelease', 'RELEASE', 0.124, 0.004, { min: 0.05, max: 4.5, exp: true, accentHex: 0x48ff9c, format: (v) => `${v.toFixed(2)}s` });
    addKnob('lfoRate', 'LFO HZ', 0.188, 0.004, { min: 0.08, max: 8.0, exp: true, accentHex: 0xc278ff, format: (v) => `${v.toFixed(1)}Hz` });

    // --- CROSS-CONSOLE CV INPUT JACKS (RIGHT EDGE) ---
    const cvLbl = makeLabelMesh('CV IN', 0.06, 0.014, { fontSize: 18, color: '#7ddfff', weight: '700' });
    cvLbl.position.set(0.268, 0.044, 0.0025);
    this.group.add(cvLbl);

    const jackDefs = [
      { id: 'synthCutoff', label: 'CUT CV', y: 0.015 },
      { id: 'synthPitch',  label: 'PTC CV', y: -0.036 },
      { id: 'synthPwm',    label: 'PWM CV', y: -0.087 },
    ];
    for (const jd of jackDefs) {
      const jw = new JackWidget({ id: jd.id, label: jd.label, direction: 'in', colorHex: 0x38e8ff });
      jw.group.position.set(0.268, jd.y, 0.002);
      this.group.add(jw.group);
      patchCables.registerJack(jw);
    }

    // --- MODE BUTTONS ROW ---
    this.btnOsc1 = new ButtonWidget({
      label: `O1:${WAVES[state.synth.osc1Wave | 0]}`, width: 0.068, height: 0.022, active: true, accentHex: 0x38e8ff,
      momentary: true,
      onPress: () => {
        const next = ((state.synth.osc1Wave | 0) + 1) % 3;
        state.setParam('synth', 'osc1Wave', next);
        this.btnOsc1.setLabel(`O1:${WAVES[next]}`);
        this.showReadout(`OSC 1: ${WAVES[next]}`);
      },
    });
    this.btnOsc1.group.position.set(-0.262, -0.068, 0.002);

    this.btnOsc2 = new ButtonWidget({
      label: `O2:${WAVES[state.synth.osc2Wave | 0]}`, width: 0.068, height: 0.022, active: true, accentHex: 0x38e8ff,
      momentary: true,
      onPress: () => {
        const next = ((state.synth.osc2Wave | 0) + 1) % 3;
        state.setParam('synth', 'osc2Wave', next);
        this.btnOsc2.setLabel(`O2:${WAVES[next]}`);
        this.showReadout(`OSC 2: ${WAVES[next]}`);
      },
    });
    this.btnOsc2.group.position.set(-0.186, -0.068, 0.002);

    this.btnChorus = new ButtonWidget({
      label: CHORUS_MODES[state.synth.chorusMode | 0], width: 0.072, height: 0.022,
      active: state.synth.chorusMode > 0, accentHex: 0xff52b8, momentary: true,
      onPress: () => {
        const next = ((state.synth.chorusMode | 0) + 1) % 4;
        state.setParam('synth', 'chorusMode', next);
        this.btnChorus.setLabel(CHORUS_MODES[next]);
        this.btnChorus.setActive(next > 0);
        this.showReadout(`BBD CHORUS: ${CHORUS_MODES[next]}`);
      },
    });
    this.btnChorus.group.position.set(-0.106, -0.068, 0.002);

    this.btnSeq = new ButtonWidget({
      label: state.synth.seqEnabled ? SEQ_MODES[state.synth.seqMode | 0] : 'OFF',
      width: 0.072, height: 0.022, active: !!state.synth.seqEnabled, accentHex: 0x48ff9c, momentary: true,
      onPress: () => {
        if (!state.synth.seqEnabled) {
          state.setParam('synth', 'seqEnabled', 1);
          state.setParam('synth', 'seqMode', 0);
        } else if (state.synth.seqMode === 0) {
          state.setParam('synth', 'seqMode', 1);
        } else {
          state.setParam('synth', 'seqEnabled', 0);
        }
        this._syncModeButtons();
      },
    });
    this.btnSeq.group.position.set(-0.026, -0.068, 0.002);

    this.btnChord = new ButtonWidget({
      label: state.chordMode ? 'CHORDS' : 'NOTES', width: 0.078, height: 0.022,
      active: state.chordMode, accentHex: 0xffa838,
      onPress: (active) => {
        state.chordMode = active;
        this.btnChord.setLabel(active ? 'CHORDS' : 'NOTES');
        this.showReadout(active ? 'PAD GRID: CHORDS' : 'PAD GRID: SINGLE NOTES');
      },
    });
    this.btnChord.group.position.set(0.060, -0.068, 0.002);

    this.btnPanic = new ButtonWidget({
      label: 'HOLD OFF', width: 0.076, height: 0.022, active: false, accentHex: 0xff3b5c, momentary: true,
      onPress: () => {
        this.audio.allNotesOff();
        this.showReadout('ALL NOTES OFF');
      },
    });
    this.btnPanic.group.position.set(0.146, -0.068, 0.002);

    this.buttons.push(this.btnOsc1, this.btnOsc2, this.btnChorus, this.btnSeq, this.btnChord, this.btnPanic);
    for (const b of this.buttons) this.group.add(b.group);

    // --- PLAYABLE VELOCITY-SENSITIVE ISOMETRIC SCALE / CHORD PAD GRID (8 PADS) ---
    const padColors = [0x38e8ff, 0x52c8ff, 0x7b9cff, 0xa878ff, 0xd462ff, 0xff52b8, 0xff7088, 0xffa838];
    const padDegrees = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];
    for (let i = 0; i < 8; i++) {
      const pad = new PadWidget({
        label: padDegrees[i],
        width: 0.056,
        height: 0.048,
        colorHex: padColors[i],
        onDown: async (vel) => {
          await this.audio.resume();
          const notes = this.state.getScalePadNotes(i, 3);
          this.padActiveNotes.set(i, notes);
          for (const n of notes) this.audio.noteOn(n, vel);
          const rootName = NOTE_NAMES[notes[0] % 12];
          this.showReadout(this.state.chordMode ? `CHORD ${rootName} (${padDegrees[i]})` : `NOTE ${rootName}`);
        },
        onUp: () => {
          const notes = this.padActiveNotes.get(i);
          if (notes) {
            for (const n of notes) this.audio.noteOff(n);
            this.padActiveNotes.delete(i);
          }
        },
      });
      pad.group.position.set(-0.236 + i * 0.064, -0.132, 0.002);
      this.group.add(pad.group);
      this.pads.push(pad);
    }

    // Subscribe to state sync (presets / MIDI CC)
    this.state.subscribe((ev, data) => {
      if (ev === 'presetLoaded') {
        this.syncFromState();
      } else if (ev === 'param' && data.domain === 'synth') {
        const k = this.knobs.get(data.key);
        if (k) k.setValue(data.value, false);
        this._syncModeButtons();
      }
    });
  }

  showReadout(text) {
    this.lastParamReadout = text;
    this.readoutTimer = 2.4;
  }

  _syncModeButtons() {
    const s = this.state.synth;
    this.btnOsc1.setLabel(`O1:${WAVES[s.osc1Wave | 0]}`);
    this.btnOsc2.setLabel(`O2:${WAVES[s.osc2Wave | 0]}`);
    this.btnChorus.setLabel(CHORUS_MODES[s.chorusMode | 0]);
    this.btnChorus.setActive((s.chorusMode | 0) > 0);
    const seqLabel = !s.seqEnabled ? 'SEQ:OFF' : (s.seqMode === 1 ? 'ARP:UP' : 'SEQ:ON');
    this.btnSeq.setLabel(seqLabel);
    this.btnSeq.setActive(!!s.seqEnabled);
  }

  syncFromState() {
    for (const [key, knob] of this.knobs.entries()) {
      if (key in this.state.synth) knob.setValue(this.state.synth[key], false);
    }
    this._syncModeButtons();
  }

  setScopeData(samples) {
    this.scopeSamples = samples;
  }

  update(dt) {
    if (this.readoutTimer > 0) this.readoutTimer -= dt;
    for (const b of this.buttons) b.update(dt);
    for (const p of this.pads) p.update(dt);

    // Draw live glowing OLED oscilloscope
    this.oled.draw((ctx, w, h) => {
      ctx.fillStyle = '#070c16';
      ctx.fillRect(0, 0, w, h);

      // Subtle scope grid
      ctx.strokeStyle = 'rgba(56, 232, 255, 0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, h * 0.56); ctx.lineTo(w, h * 0.56);
      ctx.moveTo(w * 0.5, 22); ctx.lineTo(w * 0.5, h);
      ctx.stroke();

      // Header text
      ctx.fillStyle = this.readoutTimer > 0 ? '#ffcf6e' : '#7ae8ff';
      ctx.font = '700 13px monospace';
      ctx.fillText(this.readoutTimer > 0 ? this.lastParamReadout : `CUT ${Math.round(this.state.synth.cutoff)}Hz  RES ${Math.round(this.state.synth.resonance * 100)}%`, 8, 16);

      // Waveform
      ctx.strokeStyle = '#38e8ff';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      const s = this.scopeSamples;
      const midY = h * 0.58;
      const amp = h * 0.34;
      for (let i = 0; i < s.length; i++) {
        const x = (i / (s.length - 1)) * w;
        const y = midY - s[i] * amp;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    });
  }
}
