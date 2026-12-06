/**
 * Nocturne XR Studio — Right Wing Console: "NEBULA" Semi-Modular & Granular Rack
 */

import * as THREE from 'three';
import {
  makeChassis, makeLabelMesh, KnobWidget, ButtonWidget, JackWidget, OledDisplayWidget,
} from '../widgets.js';
import { GRANULAR_TEXTURES } from '../../audio/sample-bank.js';

const SVF_MODES = ['LP', 'BP', 'HP'];

export class ModularConsole {
  constructor(state, audio, patchCables) {
    this.state = state;
    this.audio = audio;
    this.patchCables = patchCables;
    this.group = new THREE.Group();
    this.knobs = new Map();
    this.buttons = [];
    this.activeGrains = 0;
    this.signals = {};
    this.phaseVis = 0;

    const W = 0.54, H = 0.39, D = 0.055;
    this.group.add(makeChassis(W, H, D, 'NEBULA', 'MODULAR & GRANULAR CLOUD', 0xc278ff));

    // --- LIVE GRANULAR CLOUD OLED VISUALIZER ---
    this.oled = new OledDisplayWidget(0.20, 0.066, 256, 86);
    this.oled.group.position.set(-0.145, 0.118, 0.002);
    this.group.add(this.oled.group);

    // --- GRANULAR CONTROLS (TOP RIGHT & UPPER ROW) ---
    const addKnob = (key, label, x, y, opts = {}) => {
      const k = new KnobWidget({
        label,
        value: state.modular[key],
        min: opts.min ?? 0,
        max: opts.max ?? 1,
        exp: opts.exp ?? false,
        step: opts.step ?? 0,
        radius: opts.radius ?? 0.014,
        accentHex: opts.accentHex ?? 0xc278ff,
        midiBind: { domain: 'modular', key, min: opts.min ?? 0, max: opts.max ?? 1, exp: !!opts.exp, label: `MOD ${label}` },
        onChange: (v) => state.setParam('modular', key, v),
      });
      k.group.position.set(x, y, 0.002);
      this.group.add(k.group);
      this.knobs.set(key, k);
      return k;
    };

    // Texture & Resample Buttons (top right)
    this.btnTex = new ButtonWidget({
      label: this._texShort(state.granularTexture), width: 0.095, height: 0.022,
      active: !state.modular.grainLiveMode, accentHex: 0xc278ff, momentary: true,
      onPress: () => {
        const idx = GRANULAR_TEXTURES.findIndex((t) => t.id === state.granularTexture);
        const next = GRANULAR_TEXTURES[(idx + 1) % GRANULAR_TEXTURES.length];
        state.setGranularTexture(next.id);
        this._syncButtons();
      },
    });
    this.btnTex.group.position.set(0.028, 0.132, 0.002);

    this.btnLive = new ButtonWidget({
      label: 'LIVE IN', width: 0.068, height: 0.022, active: !!state.modular.grainLiveMode,
      accentHex: 0x38e8ff,
      onPress: (active) => {
        state.setParam('modular', 'grainLiveMode', active ? 1 : 0);
        this._syncButtons();
      },
    });
    this.btnLive.group.position.set(0.118, 0.132, 0.002);

    this.btnFreeze = new ButtonWidget({
      label: 'FREEZE', width: 0.068, height: 0.022, active: !!state.modular.grainFreeze,
      accentHex: 0x48ff9c,
      onPress: (active) => state.setParam('modular', 'grainFreeze', active ? 1 : 0),
    });
    this.btnFreeze.group.position.set(0.196, 0.132, 0.002);

    this.btnCapture = new ButtonWidget({
      label: 'SNAP', width: 0.056, height: 0.022, active: false, accentHex: 0xffa838, momentary: true,
      onPress: () => {
        this.audio.captureGranularSnapshot();
        this.state.setParam('modular', 'grainLiveMode', 0);
        this._syncButtons();
      },
    });
    this.btnCapture.group.position.set(0.010, 0.102, 0.002);

    this.btnSvf = new ButtonWidget({
      label: `SVF:${SVF_MODES[state.modular.svfMode | 0]}`, width: 0.064, height: 0.022,
      active: true, accentHex: 0xff52b8, momentary: true,
      onPress: () => {
        const next = ((state.modular.svfMode | 0) + 1) % 3;
        state.setParam('modular', 'svfMode', next);
        this.btnSvf.setLabel(`SVF:${SVF_MODES[next]}`);
      },
    });
    this.btnSvf.group.position.set(0.078, 0.102, 0.002);

    this.btnFmTrig = new ButtonWidget({
      label: 'FM PLUCK', width: 0.072, height: 0.022, active: false, accentHex: 0xffa838, momentary: true,
      onPress: async () => {
        await this.audio.resume();
        this.audio.triggerFm(state.modular.fmNote + 12);
      },
    });
    this.btnFmTrig.group.position.set(0.154, 0.102, 0.002);

    this.btnClearCables = new ButtonWidget({
      label: 'UNPATCH', width: 0.068, height: 0.022, active: false, accentHex: 0xff3b5c, momentary: true,
      onPress: () => state.clearPatches(),
    });
    this.btnClearCables.group.position.set(0.228, 0.102, 0.002);

    this.buttons.push(this.btnTex, this.btnLive, this.btnFreeze, this.btnCapture, this.btnSvf, this.btnFmTrig, this.btnClearCables);
    for (const b of this.buttons) this.group.add(b.group);

    // --- ROW 1: GRANULAR ENGINE KNOBS ---
    addKnob('grainLevel',   'CLOUD',   -0.220, 0.044, { min: 0, max: 1.1, accentHex: 0xc278ff });
    addKnob('grainPos',     'POS',     -0.146, 0.044, { min: 0, max: 1,   accentHex: 0xc278ff });
    addKnob('grainSize',    'SIZE',    -0.072, 0.044, { min: 0.04, max: 0.85, exp: true, accentHex: 0xc278ff });
    addKnob('grainDensity', 'DENS',     0.002, 0.044, { min: 1.5, max: 20, accentHex: 0xc278ff });
    addKnob('grainShimmer', 'SHIM',     0.076, 0.044, { min: 0, max: 1,   accentHex: 0x38e8ff });
    addKnob('grainPitch',   'PITCH',    0.150, 0.044, { min: -12, max: 12, step: 1, accentHex: 0x38e8ff });
    addKnob('svfCutoff',    'SVF CUT',  0.224, 0.044, { min: 90, max: 12000, exp: true, accentHex: 0xff52b8 });

    // --- ROW 2: WEST-COAST FM & MODULATION KNOBS ---
    addKnob('fmLevel',      'FM LVL',  -0.220, -0.026, { min: 0, max: 0.9, accentHex: 0xffa838 });
    addKnob('fmRatio',      'RATIO',   -0.146, -0.026, { min: 0.5, max: 6.0, accentHex: 0xffa838 });
    addKnob('fmIndex',      'INDEX',   -0.072, -0.026, { min: 0, max: 6.0, accentHex: 0xffa838 });
    addKnob('fmFold',       'FOLD',     0.002, -0.026, { min: 0, max: 1.0, accentHex: 0xff5a7a });
    addKnob('lfo1Rate',     'LFO 1',    0.076, -0.026, { min: 0.05, max: 6.0, exp: true, accentHex: 0x48ff9c });
    addKnob('lfo2Rate',     'LFO 2',    0.150, -0.026, { min: 0.1,  max: 12.0, exp: true, accentHex: 0x48ff9c });
    addKnob('attenuverter', 'CV AMT',   0.224, -0.026, { min: -1,   max: 1.2, accentHex: 0xffe048 });

    // --- BOTTOM SECTION: EURORACK 3.5MM PATCHBAY (6 OUT + 6 IN) ---
    const bayLbl = makeLabelMesh('EURORACK PATCHBAY — GRAB JACK TO PATCH (OR PATCH TO SYNTH / DRUMS / TAPE)', 0.50, 0.014, {
      fontSize: 16, color: '#9ab0d4', weight: '600',
    });
    bayLbl.position.set(0, -0.076, 0.0025);
    this.group.add(bayLbl);

    const outJacks = [
      { id: 'lfo1',     label: 'LFO 1' },
      { id: 'lfo2',     label: 'LFO 2' },
      { id: 'envMod',   label: 'ENV' },
      { id: 'shRand',   label: 'S&H' },
      { id: 'fmOut',    label: 'FM OUT' },
      { id: 'grainEnv', label: 'GRAIN' },
    ];
    for (let i = 0; i < outJacks.length; i++) {
      const j = new JackWidget({ id: outJacks[i].id, label: outJacks[i].label, direction: 'out', colorHex: 0xffa838 });
      j.group.position.set(-0.205 + i * 0.082, -0.104, 0.002);
      this.group.add(j.group);
      patchCables.registerJack(j);
    }

    const inJacks = [
      { id: 'grainPos',   label: 'G.POS' },
      { id: 'grainPitch', label: 'G.PTC' },
      { id: 'grainSize',  label: 'G.SIZE' },
      { id: 'fmIndex',    label: 'FM IDX' },
      { id: 'fmPitch',    label: 'FM PTC' },
      { id: 'svfCutoff',  label: 'SVF CV' },
    ];
    for (let i = 0; i < inJacks.length; i++) {
      const j = new JackWidget({ id: inJacks[i].id, label: inJacks[i].label, direction: 'in', colorHex: 0x38e8ff });
      j.group.position.set(-0.205 + i * 0.082, -0.155, 0.002);
      this.group.add(j.group);
      patchCables.registerJack(j);
    }

    this.state.subscribe((ev, data) => {
      if (ev === 'presetLoaded' || ev === 'granularTexture') {
        this.syncFromState();
      } else if (ev === 'param' && data.domain === 'modular') {
        const k = this.knobs.get(data.key);
        if (k) k.setValue(data.value, false);
        this._syncButtons();
      }
    });
  }

  _texShort(id) {
    if (id === 'glassShimmer') return 'GLASS';
    if (id === 'junoWash') return 'JUNO PAD';
    if (id === 'rhodesCloud') return 'RHODES';
    return 'CHOIR';
  }

  _syncButtons() {
    const m = this.state.modular;
    this.btnTex.setLabel(this._texShort(this.state.granularTexture));
    this.btnTex.setActive(!m.grainLiveMode);
    this.btnLive.setActive(!!m.grainLiveMode);
    this.btnFreeze.setActive(!!m.grainFreeze);
    this.btnSvf.setLabel(`SVF:${SVF_MODES[m.svfMode | 0]}`);
  }

  syncFromState() {
    for (const [key, knob] of this.knobs.entries()) {
      if (key in this.state.modular) knob.setValue(this.state.modular[key], false);
    }
    this._syncButtons();
  }

  setTelemetry(data) {
    this.activeGrains = data.activeGrains || 0;
    this.signals = data.signals || {};
  }

  update(dt) {
    this.phaseVis += dt;
    for (const b of this.buttons) b.update(dt);

    // Draw Granular Cloud Visualizer OLED
    const m = this.state.modular;
    this.oled.draw((ctx, w, h) => {
      ctx.fillStyle = '#090714';
      ctx.fillRect(0, 0, w, h);

      // Mode header
      ctx.fillStyle = m.grainLiveMode ? '#38e8ff' : '#d89eff';
      ctx.font = '700 12px monospace';
      ctx.fillText(
        `${m.grainLiveMode ? 'LIVE RESAMPLE' : this._texShort(this.state.granularTexture)}  GR:${this.activeGrains}  ${m.grainFreeze ? 'FRZ' : ''}`,
        8, 15
      );

      // Stylized ambient waveform bed
      ctx.strokeStyle = 'rgba(194, 120, 255, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let x = 0; x < w; x += 3) {
        const nx = x / w;
        const amp = Math.sin(nx * 19 + 0.5) * 0.4 + Math.sin(nx * 43) * 0.25 + Math.cos(nx * 9) * 0.25;
        const y = h * 0.58 + amp * 20;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // Playhead cursor
      const posX = m.grainPos * w;
      ctx.strokeStyle = '#ffcf6e';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(posX, 22); ctx.lineTo(posX, h - 4);
      ctx.stroke();

      // Animated grain particles orbiting playhead
      const count = Math.max(2, this.activeGrains);
      for (let i = 0; i < count; i++) {
        const seed = i * 1.618 + this.phaseVis * (1.2 + (i % 4) * 0.4);
        const gx = ((m.grainPos + Math.sin(seed * 1.7) * m.grainSpray) % 1 + 1) % 1 * w;
        const gy = 26 + ((Math.cos(seed * 2.3 + i) * 0.5 + 0.5) * (h - 34));
        const r = 2 + (m.grainSize * 4.5);
        ctx.fillStyle = (i % 3 === 0 && m.grainShimmer > 0.2) ? 'rgba(56, 232, 255, 0.85)' : 'rgba(210, 130, 255, 0.8)';
        ctx.beginPath();
        ctx.arc(gx, gy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }
}
