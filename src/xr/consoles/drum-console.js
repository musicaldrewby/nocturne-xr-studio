/**
 * Nocturne XR Studio — Left Wing Console: "KINETIX" Hybrid Drum Machine & 16-Step Sequencer
 */

import * as THREE from 'three';
import {
  makeChassis, makeLabelMesh, KnobWidget, ButtonWidget, PadWidget, JackWidget,
} from '../widgets.js';
import { DRUM_KITS, DRUM_NAMES } from '../../audio/sample-bank.js';

const POLY_LENGTHS = [16, 12, 10, 8];

export class DrumConsole {
  constructor(state, audio, patchCables) {
    this.state = state;
    this.audio = audio;
    this.patchCables = patchCables;
    this.group = new THREE.Group();
    this.buttons = [];
    this.drumPads = [];
    this.stepPads = [];
    this.trackKnobs = new Map();
    this.globalKnobs = new Map();

    const W = 0.52, H = 0.37, D = 0.055;
    this.group.add(makeChassis(W, H, D, 'KINETIX-8', 'HYBRID DRUM & SEQUENCER', 0xff8c38));

    // --- TOP ROW: KIT SELECT, GLOBAL DRIVE/TONE, TRACK MUTE & POLYMETRIC LENGTH ---
    this.btnKit = new ButtonWidget({
      label: this._kitShortName(state.drumKit), width: 0.095, height: 0.023,
      active: true, accentHex: 0xff8c38, momentary: true,
      onPress: () => {
        const idx = DRUM_KITS.findIndex((k) => k.id === state.drumKit);
        const next = DRUM_KITS[(idx + 1) % DRUM_KITS.length];
        state.setDrumKit(next.id);
        this.btnKit.setLabel(this._kitShortName(next.id));
      },
    });
    this.btnKit.group.position.set(-0.196, 0.118, 0.002);

    this.btnMute = new ButtonWidget({
      label: 'TRK MUTE', width: 0.072, height: 0.023, active: false, accentHex: 0xff3b5c,
      onPress: (active) => {
        state.setDrumTrackParam(state.selectedDrumTrack, 'mute', active);
      },
    });
    this.btnMute.group.position.set(-0.104, 0.118, 0.002);

    this.btnLen = new ButtonWidget({
      label: 'LEN:16', width: 0.068, height: 0.023, active: true, accentHex: 0x38e8ff, momentary: true,
      onPress: () => {
        const tr = state.drums[state.selectedDrumTrack];
        const curIdx = POLY_LENGTHS.indexOf(tr.length);
        const nextLen = POLY_LENGTHS[(curIdx + 1) % POLY_LENGTHS.length];
        state.setDrumTrackParam(state.selectedDrumTrack, 'length', nextLen);
        this._syncTrackUI();
      },
    });
    this.btnLen.group.position.set(-0.026, 0.118, 0.002);

    const kDrive = new KnobWidget({
      label: 'DRIVE', min: 0, max: 0.9, value: state.drumGlobal.drive, radius: 0.014, accentHex: 0xff5a7a,
      midiBind: { domain: 'drumGlobal', key: 'drive', min: 0, max: 0.9, label: 'DRUM DRIVE' },
      onChange: (v) => state.setParam('drumGlobal', 'drive', v),
    });
    kDrive.group.position.set(0.056, 0.112, 0.002);
    this.globalKnobs.set('drive', kDrive);

    const kTone = new KnobWidget({
      label: 'LO-FI', min: -0.85, max: 0.35, value: state.drumGlobal.tone, radius: 0.014, accentHex: 0xffa838,
      midiBind: { domain: 'drumGlobal', key: 'tone', min: -0.85, max: 0.35, label: 'DRUM TONE' },
      onChange: (v) => state.setParam('drumGlobal', 'tone', v),
    });
    kTone.group.position.set(0.124, 0.112, 0.002);
    this.globalKnobs.set('tone', kTone);

    // Modular CV Input Jack for Drum Filter modulation
    const jackFilt = new JackWidget({ id: 'drumFilter', label: 'FLT CV', direction: 'in', colorHex: 0xff8c38 });
    jackFilt.group.position.set(0.204, 0.112, 0.002);
    this.group.add(jackFilt.group);
    patchCables.registerJack(jackFilt);

    this.buttons.push(this.btnKit, this.btnMute, this.btnLen);
    this.group.add(this.btnKit.group, this.btnMute.group, this.btnLen.group, kDrive.group, kTone.group);

    // --- ROW 2: PER-TRACK SOUND SHAPING KNOBS ---
    const trackDefs = [
      { key: 'level',   label: 'LEVEL',  min: 0,    max: 1.2,  accentHex: 0xffa838 },
      { key: 'pitch',   label: 'PITCH',  min: -12,  max: 12,   accentHex: 0x38e8ff, step: 1 },
      { key: 'decay',   label: 'DECAY',  min: 0.15, max: 1.2,  accentHex: 0x48ff9c },
      { key: 'filter',  label: 'FILTER', min: -0.85,max: 0.85, accentHex: 0xff52b8 },
      { key: 'revSend', label: 'REV',    min: 0,    max: 0.9,  accentHex: 0xb96bff },
      { key: 'dlySend', label: 'DELAY',  min: 0,    max: 0.9,  accentHex: 0x38e8ff },
    ];
    for (let i = 0; i < trackDefs.length; i++) {
      const td = trackDefs[i];
      const k = new KnobWidget({
        label: td.label,
        min: td.min,
        max: td.max,
        step: td.step || 0,
        value: state.drums[0][td.key],
        radius: 0.014,
        accentHex: td.accentHex,
        onChange: (v) => state.setDrumTrackParam(state.selectedDrumTrack, td.key, v),
      });
      k.group.position.set(-0.205 + i * 0.082, 0.044, 0.002);
      this.group.add(k.group);
      this.trackKnobs.set(td.key, k);
    }

    // --- ROW 3: 8 VELOCITY-SENSITIVE DRUM TRIGGER / SELECT PADS ---
    const padCols = [0xff5a5a, 0xff9438, 0xffd038, 0x48ff9c, 0x38e8ff, 0x6b9cff, 0xb96bff, 0xff52b8];
    for (let t = 0; t < 8; t++) {
      const pad = new PadWidget({
        label: DRUM_NAMES[t],
        width: 0.052,
        height: 0.036,
        colorHex: padCols[t],
        onDown: async (vel) => {
          await this.audio.resume();
          this.state.selectDrumTrack(t);
          this.audio.triggerDrumPad(t, vel);
        },
      });
      pad.group.position.set(-0.206 + t * 0.059, -0.025, 0.002);
      this.group.add(pad.group);
      this.drumPads.push(pad);
    }

    // --- ROWS 4 & 5: 16-STEP ELEKTRON-STYLE SEQUENCER GRID ---
    const seqLbl = makeLabelMesh('16-STEP SEQUENCER (SELECTED TRACK)', 0.34, 0.015, {
      fontSize: 18, color: '#a0b0cf', weight: '600',
    });
    seqLbl.position.set(0, -0.062, 0.0025);
    this.group.add(seqLbl);

    for (let s = 0; s < 16; s++) {
      const row = Math.floor(s / 8);
      const col = s % 8;
      const isQuarter = (s % 4) === 0;
      const pad = new PadWidget({
        label: String(s + 1),
        width: 0.052,
        height: 0.036,
        colorHex: isQuarter ? 0xff9d38 : 0x38e8ff,
        onDown: async () => {
          await this.audio.resume();
          this.state.toggleDrumStep(this.state.selectedDrumTrack, s);
        },
      });
      pad.group.position.set(-0.206 + col * 0.059, -0.095 - row * 0.044, 0.002);
      this.group.add(pad.group);
      this.stepPads.push(pad);
    }

    this._syncTrackUI();

    this.state.subscribe((ev, data) => {
      if (ev === 'presetLoaded' || ev === 'drumTrackSelected' || ev === 'drumStep') {
        this._syncTrackUI();
      } else if (ev === 'drumHit') {
        const p = this.drumPads[data.track];
        if (p) p.flash = 0.9;
      } else if (ev === 'param' && data.domain === 'drumGlobal') {
        const k = this.globalKnobs.get(data.key);
        if (k) k.setValue(data.value, false);
      }
    });
  }

  _kitShortName(id) {
    if (id === 'analog808') return '808 / 909';
    if (id === 'lofiTape') return 'LO-FI KIT';
    return '80s LINN';
  }

  _syncTrackUI() {
    const trIdx = this.state.selectedDrumTrack;
    const tr = this.state.drums[trIdx];
    if (!tr) return;

    this.btnKit.setLabel(this._kitShortName(this.state.drumKit));
    this.btnMute.setActive(!!tr.mute);
    this.btnLen.setLabel(`LEN:${tr.length}`);
    this.globalKnobs.get('drive')?.setValue(this.state.drumGlobal.drive, false);
    this.globalKnobs.get('tone')?.setValue(this.state.drumGlobal.tone, false);

    for (const [key, knob] of this.trackKnobs.entries()) {
      if (key in tr) knob.setValue(tr[key], false);
    }

    for (let t = 0; t < 8; t++) {
      this.drumPads[t].setLit(t === trIdx, false);
    }
    this.updateStepPlayhead(this.state.currentStep);
  }

  updateStepPlayhead(globalStep) {
    const tr = this.state.drums[this.state.selectedDrumTrack];
    if (!tr) return;
    const playStep = globalStep >= 0 ? (globalStep % tr.length) : -1;
    for (let s = 0; s < 16; s++) {
      const inLen = s < tr.length;
      const active = inLen && !!tr.steps[s]?.active;
      const isHead = s === playStep;
      this.stepPads[s].setLit(active, isHead);
    }
  }

  update(dt) {
    for (const b of this.buttons) b.update(dt);
    for (const p of this.drumPads) p.update(dt);
    for (const p of this.stepPads) p.update(dt);
  }
}
