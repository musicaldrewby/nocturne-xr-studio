/**
 * Nocturne XR Studio — Upper Bridge Console: Studio Mixer, Shimmer Reverb,
 * Stereo Tape Delay & Animated Lo-Fi Reel-to-Reel Mastering Deck
 */

import * as THREE from 'three';
import {
  makeChassis, makeLabelMesh, KnobWidget, FaderWidget, ButtonWidget, JackWidget, OledDisplayWidget, VuMeterWidget, MAT,
} from '../widgets.js';
import { STUDIO_PRESETS } from '../../state/presets.js';

export class MixerTapeConsole {
  constructor(state, audio, patchCables, hooks = {}) {
    this.state = state;
    this.audio = audio;
    this.patchCables = patchCables;
    this.hooks = hooks; // { onTogglePassthrough, onToggleRecord }
    this.group = new THREE.Group();
    this.knobs = new Map();
    this.faders = new Map();
    this.buttons = [];
    this.vuMeters = {};
    this.reels = [];

    const W = 0.84, H = 0.30, D = 0.055;
    this.group.add(makeChassis(W, H, D, 'NOCTURNE MASTER', 'MIXER • SHIMMER • LO-FI TAPE', 0xff52b8));

    // --- TOP TRANSPORT & STUDIO BAR ---
    this.btnPlay = new ButtonWidget({
      label: 'PLAY', width: 0.082, height: 0.025, active: false, accentHex: 0x26f5a8, momentary: true,
      onPress: () => this.state.togglePlay(),
    });
    this.btnPlay.group.position.set(-0.355, 0.092, 0.002);

    this.knobBpm = new KnobWidget({
      label: 'BPM', min: 60, max: 160, step: 1, value: state.bpm, radius: 0.0135, accentHex: 0x26f5a8,
      onChange: (v) => state.setBpm(v),
    });
    this.knobBpm.group.position.set(-0.278, 0.092, 0.002);

    this.knobSwing = new KnobWidget({
      label: 'SWING', min: 0, max: 0.4, value: state.swing, radius: 0.0135, accentHex: 0x26f5a8,
      onChange: (v) => state.setSwing(v),
    });
    this.knobSwing.group.position.set(-0.222, 0.092, 0.002);

    // Master OLED (Preset name, BPM, Spectrum bars!)
    this.oled = new OledDisplayWidget(0.24, 0.052, 280, 64);
    this.oled.group.position.set(-0.048, 0.092, 0.002);
    this.group.add(this.oled.group);

    this.btnPreset = new ButtonWidget({
      label: 'SCENE >', width: 0.078, height: 0.025, active: true, accentHex: 0x38e8ff, momentary: true,
      onPress: () => state.loadPreset(state.currentPresetIndex + 1),
    });
    this.btnPreset.group.position.set(0.125, 0.092, 0.002);

    this.btnRec = new ButtonWidget({
      label: 'REC WAV', width: 0.078, height: 0.025, active: false, accentHex: 0xff3b5c,
      onPress: (active) => {
        if (this.hooks.onToggleRecord) this.hooks.onToggleRecord(active);
      },
    });
    this.btnRec.group.position.set(0.214, 0.092, 0.002);

    this.btnMr = new ButtonWidget({
      label: 'MR PASS', width: 0.088, height: 0.025, active: false, accentHex: 0xffa838,
      onPress: (active) => {
        if (this.hooks.onTogglePassthrough) this.hooks.onTogglePassthrough(active);
      },
    });
    this.btnMr.group.position.set(0.312, 0.092, 0.002);

    this.buttons.push(this.btnPlay, this.btnPreset, this.btnRec, this.btnMr);
    this.group.add(this.btnPlay.group, this.knobBpm.group, this.knobSwing.group, this.btnPreset.group, this.btnRec.group, this.btnMr.group);

    // --- LEFT SECTION: 3-BUS STUDIO MIXER (FADERS + MUTE + REV SEND + VU) ---
    const chDefs = [
      { prefix: 'synth', label: 'SYNTH', x: -0.352, col: 0x38e8ff },
      { prefix: 'mod',   label: 'MOD',   x: -0.278, col: 0xc278ff },
      { prefix: 'drum',  label: 'DRUMS', x: -0.204, col: 0xff8c38 },
    ];
    for (const ch of chDefs) {
      const fader = new FaderWidget({
        label: ch.label, min: 0, max: 1.2, value: state.fx[`${ch.prefix}Level`],
        length: 0.096, accentHex: ch.col,
        onChange: (v) => state.setParam('fx', `${ch.prefix}Level`, v),
      });
      fader.group.position.set(ch.x - 0.01, -0.052, 0.002);
      this.group.add(fader.group);
      this.faders.set(`${ch.prefix}Level`, fader);

      const vu = new VuMeterWidget(0.094, 0.008, 10);
      vu.group.position.set(ch.x + 0.018, -0.052, 0.002);
      this.group.add(vu.group);
      this.vuMeters[ch.prefix] = vu;

      const revK = new KnobWidget({
        label: 'REV', min: 0, max: 1, value: state.fx[`${ch.prefix}Rev`],
        radius: 0.0115, accentHex: ch.col,
        onChange: (v) => state.setParam('fx', `${ch.prefix}Rev`, v),
      });
      revK.group.position.set(ch.x, 0.032, 0.002);
      this.group.add(revK.group);
      this.knobs.set(`${ch.prefix}Rev`, revK);

      const mBtn = new ButtonWidget({
        label: 'M', width: 0.024, height: 0.018, active: !!state.fx[`${ch.prefix}Mute`],
        accentHex: 0xff3b5c,
        onPress: (active) => state.setParam('fx', `${ch.prefix}Mute`, active ? 1 : 0),
      });
      mBtn.group.position.set(ch.x, -0.125, 0.002);
      this.group.add(mBtn.group);
      this.buttons.push(mBtn);
      this[`mute_${ch.prefix}`] = mBtn;
    }

    // --- CENTER SECTION: FDN SHIMMER HALL & STEREO TAPE DELAY ---
    const addFxKnob = (key, label, x, y, opts = {}) => {
      const k = new KnobWidget({
        label,
        value: state.fx[key],
        min: opts.min ?? 0,
        max: opts.max ?? 1,
        radius: opts.radius ?? 0.014,
        accentHex: opts.accentHex ?? 0x38e8ff,
        midiBind: { domain: 'fx', key, min: opts.min ?? 0, max: opts.max ?? 1, label: `FX ${label}` },
        onChange: (v) => state.setParam('fx', key, v),
      });
      k.group.position.set(x, y, 0.002);
      this.group.add(k.group);
      this.knobs.set(key, k);
      return k;
    };

    // Shimmer Reverb Strip
    addFxKnob('revDecay',   'HALL DEC', -0.116,  0.014, { min: 0.25, max: 0.96, accentHex: 0xb96bff });
    addFxKnob('revShimmer', 'SHIMMER',  -0.050,  0.014, { min: 0,    max: 0.85, accentHex: 0x38e8ff });
    addFxKnob('revReturn',  'REV RET',   0.016,  0.014, { min: 0,    max: 1.15, accentHex: 0xb96bff });

    this.btnRevFreeze = new ButtonWidget({
      label: 'FREEZE', width: 0.062, height: 0.020, active: !!state.fx.revFreeze, accentHex: 0x38e8ff,
      onPress: (active) => state.setParam('fx', 'revFreeze', active ? 1 : 0),
    });
    this.btnRevFreeze.group.position.set(0.088, 0.016, 0.002);
    this.group.add(this.btnRevFreeze.group);
    this.buttons.push(this.btnRevFreeze);

    // Tape Delay Strip
    addFxKnob('dlyFeedback', 'DLY FB',   -0.116, -0.072, { min: 0,    max: 0.85, accentHex: 0xffa838 });
    addFxKnob('dlyTone',     'DLY TONE', -0.050, -0.072, { min: 0.12, max: 0.95, accentHex: 0xffa838 });
    addFxKnob('dlyWobble',   'DLY WOB',   0.016, -0.072, { min: 0,    max: 0.85, accentHex: 0xff52b8 });
    addFxKnob('dlyReturn',   'DLY RET',   0.082, -0.072, { min: 0,    max: 1.15, accentHex: 0xffa838 });

    // --- RIGHT SECTION: ANIMATED REEL-TO-REEL LO-FI TAPE DECK & MASTERING ---
    this._buildTapeReels(0.242, 0.012);

    // Eurorack CV Input Jack for Tape Wobble / Shimmer modulation
    const jackTape = new JackWidget({ id: 'tapeWobble', label: 'TAPE CV', direction: 'in', colorHex: 0xff52b8 });
    jackTape.group.position.set(0.156, 0.012, 0.002);
    this.group.add(jackTape.group);
    patchCables.registerJack(jackTape);

    // Mastering & Lo-Fi Knobs under the spinning reels
    addFxKnob('tapeDrive',  'SAT',    0.154, -0.078, { min: 0, max: 0.9,  radius: 0.0125, accentHex: 0xff5a7a });
    addFxKnob('tapeWobble', 'WOW',    0.204, -0.078, { min: 0, max: 0.85, radius: 0.0125, accentHex: 0xff52b8 });
    addFxKnob('tapeNoise',  'VINYL',  0.254, -0.078, { min: 0, max: 0.35, radius: 0.0125, accentHex: 0xffa838 });
    addFxKnob('lofiCrush',  'CRUSH',  0.304, -0.078, { min: 0, max: 0.75, radius: 0.0125, accentHex: 0xc278ff });
    addFxKnob('sidechain',  'PUMP',   0.354, -0.078, { min: 0, max: 0.88, radius: 0.0125, accentHex: 0x26f5a8 });

    // Master Stereo Peak VU Meters (far right)
    const vuML = new VuMeterWidget(0.112, 0.010, 12);
    vuML.group.position.set(0.376, 0.012, 0.002);
    const vuMR = new VuMeterWidget(0.112, 0.010, 12);
    vuMR.group.position.set(0.392, 0.012, 0.002);
    this.group.add(vuML.group, vuMR.group);
    this.vuMeters.masterL = vuML;
    this.vuMeters.masterR = vuMR;

    this.state.subscribe((ev, data) => {
      if (ev === 'presetLoaded') {
        this.syncFromState();
      } else if (ev === 'transport') {
        this.btnPlay.setLabel(data.playing ? 'STOP' : 'PLAY');
        this.btnPlay.setActive(data.playing);
      } else if (ev === 'param') {
        if (data.domain === 'fx') {
          this.knobs.get(data.key)?.setValue(data.value, false);
          this.faders.get(data.key)?.setValue(data.value, false);
        } else if (data.domain === 'transport') {
          if (data.key === 'bpm') this.knobBpm.setValue(data.value, false);
          if (data.key === 'swing') this.knobSwing.setValue(data.value, false);
        }
      }
    });
  }

  _buildTapeReels(cx, cy) {
    // Dark recessed tape transport bay
    const bay = new THREE.Mesh(new THREE.BoxGeometry(0.155, 0.076, 0.006), MAT.slotDark);
    bay.position.set(cx, cy, 0.002);
    this.group.add(bay);

    const makeReel = (rx) => {
      const rGroup = new THREE.Group();
      rGroup.position.set(rx, cy, 0.009);

      // Metallic flange
      const flange = new THREE.Mesh(
        new THREE.CylinderGeometry(0.030, 0.030, 0.004, 24),
        MAT.chrome
      );
      flange.rotation.x = Math.PI * 0.5;
      rGroup.add(flange);

      // Magnetic dark tape pack
      const pack = new THREE.Mesh(
        new THREE.CylinderGeometry(0.022, 0.022, 0.005, 18),
        MAT.walnut
      );
      pack.rotation.x = Math.PI * 0.5;
      rGroup.add(pack);

      // 3 spokes so spin is crisp and unmistakable in VR
      for (let i = 0; i < 3; i++) {
        const ang = (i / 3) * Math.PI * 2;
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.022, 0.0065), MAT.slotDark);
        spoke.position.set(Math.cos(ang) * 0.015, Math.sin(ang) * 0.015, 0);
        spoke.rotation.z = ang + Math.PI * 0.5;
        rGroup.add(spoke);
      }

      // Center NAB hub
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.008, 12), MAT.knobBody);
      hub.rotation.x = Math.PI * 0.5;
      rGroup.add(hub);

      this.group.add(rGroup);
      this.reels.push(rGroup);
    };

    makeReel(cx - 0.039);
    makeReel(cx + 0.039);

    // Glowing tape head lamp
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.008, 0.008), new THREE.MeshBasicMaterial({ color: 0xff8c38 }));
    head.position.set(cx, cy - 0.032, 0.006);
    this.group.add(head);
  }

  syncFromState() {
    this.knobBpm.setValue(this.state.bpm, false);
    this.knobSwing.setValue(this.state.swing, false);
    for (const [k, w] of this.knobs.entries()) {
      if (k in this.state.fx) w.setValue(this.state.fx[k], false);
    }
    for (const [k, w] of this.faders.entries()) {
      if (k in this.state.fx) w.setValue(this.state.fx[k], false);
    }
    this.btnRevFreeze.setActive(!!this.state.fx.revFreeze);
    this.mute_synth?.setActive(!!this.state.fx.synthMute);
    this.mute_mod?.setActive(!!this.state.fx.modMute);
    this.mute_drum?.setActive(!!this.state.fx.drumMute);
  }

  setPassthroughButtonState(active) {
    this.btnMr.setActive(active);
    this.btnMr.setLabel(active ? 'VR ROOM' : 'MR PASS');
  }

  setRecordingState(active) {
    this.btnRec.setActive(active);
    this.btnRec.setLabel(active ? 'STOP REC' : 'REC WAV');
  }

  updateVu(vu) {
    if (!vu) return;
    this.vuMeters.synth?.setLevel(vu.synth);
    this.vuMeters.mod?.setLevel(vu.mod);
    this.vuMeters.drum?.setLevel(vu.drum);
    this.vuMeters.masterL?.setLevel(vu.masterL);
    this.vuMeters.masterR?.setLevel(vu.masterR);
  }

  update(dt, spectrumData) {
    for (const b of this.buttons) b.update(dt);

    // Spin physical tape reels when playing (with subtle wow speed variation!)
    const spinSpeed = this.state.playing ? (1.4 + this.state.bpm * 0.01) : 0.12;
    for (const r of this.reels) {
      r.rotation.z -= dt * spinSpeed;
    }

    // Draw Master Spectrum + Scene OLED
    const preset = STUDIO_PRESETS[this.state.currentPresetIndex];
    this.oled.draw((ctx, w, h) => {
      ctx.fillStyle = '#070a13';
      ctx.fillRect(0, 0, w, h);

      ctx.fillStyle = '#f2f6ff';
      ctx.font = '700 13px sans-serif';
      ctx.fillText((preset?.name || 'CUSTOM').toUpperCase(), 8, 16);

      ctx.fillStyle = '#26f5a8';
      ctx.font = '700 12px monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`${this.state.bpm} BPM`, w - 8, 16);
      ctx.textAlign = 'left';

      // Spectrum analyzer bars
      if (spectrumData) {
        const bars = 28;
        const barW = (w - 16) / bars;
        for (let i = 0; i < bars; i++) {
          const val = (spectrumData[i * 2] || 0) / 255;
          const bh = Math.max(2, val * (h - 26));
          ctx.fillStyle = i < 10 ? '#38e8ff' : i < 20 ? '#c278ff' : '#ff52b8';
          ctx.fillRect(8 + i * barW, h - 4 - bh, barW - 2, bh);
        }
      }
    });
  }
}
