/**
 * Nocturne XR Studio — Central Reactive State & Patch Manager
 *
 * Bridges UI / 3D VR hardware consoles, Presets, WebMIDI, and AudioEngine.
 */

import { STUDIO_PRESETS } from './presets.js';

export const SCALES = {
  minor:      [0, 2, 3, 5, 7, 8, 10],
  dorian:     [0, 2, 3, 5, 7, 9, 10],
  major:      [0, 2, 4, 5, 7, 9, 11],
  pentatonic: [0, 3, 5, 7, 10],
  phrygian:   [0, 1, 3, 5, 7, 8, 10],
};

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

export class StudioState {
  constructor(audioEngine) {
    this.audio = audioEngine;
    this.listeners = new Set();

    // Live transport / runtime state
    this.playing = false;
    this.currentStep = -1;
    this.currentPresetIndex = 0;
    this.selectedDrumTrack = 0;
    this.chordMode = true; // Isometric pad grid plays lush triads/7ths when true

    // Clone preset 0 as initial state
    const p0 = deepClone(STUDIO_PRESETS[0]);
    this.bpm = p0.bpm;
    this.swing = p0.swing;
    this.scaleRoot = p0.scaleRoot;
    this.scaleType = p0.scaleType;
    this.drumKit = p0.drumKit;
    this.granularTexture = p0.granularTexture;
    this.synth = p0.synth;
    this.synthSeq = p0.synthSeq;
    this.modular = p0.modular;
    this.patches = p0.patches;
    this.drumGlobal = p0.drumGlobal;
    this.drums = p0.drums;
    this.fx = p0.fx;

    this.nextPatchId = 100;
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(event, payload) {
    for (const fn of this.listeners) {
      try { fn(event, payload); } catch (err) { console.error('[StudioState]', err); }
    }
  }

  /** Push entire state into the AudioEngine (called after audio init or preset load) */
  syncAllToAudio() {
    if (!this.audio?.initialized) return;
    this.audio.setBpm(this.bpm);
    this.audio.setSwing(this.swing);
    this.audio.loadDrumKit(this.drumKit);
    this.audio.loadGranularTexture(this.granularTexture);
    this.audio.setSynthParams(this.synth);
    this.audio.setSynthSequence(this.synthSeq);
    this.audio.setModularParams(this.modular);
    this.audio.setPatches(this.patches);
    for (const k in this.drumGlobal) this.audio.setDrumGlobal(k, this.drumGlobal[k]);
    this.audio.setDrumPattern(this.drums);
    this.audio.setFxParams(this.fx);
  }

  loadPreset(index) {
    const idx = ((index % STUDIO_PRESETS.length) + STUDIO_PRESETS.length) % STUDIO_PRESETS.length;
    const p = deepClone(STUDIO_PRESETS[idx]);
    this.currentPresetIndex = idx;
    this.bpm = p.bpm;
    this.swing = p.swing;
    this.scaleRoot = p.scaleRoot;
    this.scaleType = p.scaleType;
    this.drumKit = p.drumKit;
    this.granularTexture = p.granularTexture;
    this.synth = p.synth;
    this.synthSeq = p.synthSeq;
    this.modular = p.modular;
    this.patches = p.patches;
    this.drumGlobal = p.drumGlobal;
    this.drums = p.drums;
    this.fx = p.fx;

    this.syncAllToAudio();
    this.emit('presetLoaded', { index: idx, preset: STUDIO_PRESETS[idx] });
  }

  // --- TRANSPORT ---
  async togglePlay() {
    await this.audio.resume();
    if (!this.audio.initialized) return;
    if (this.playing) {
      this.playing = false;
      this.currentStep = -1;
      this.audio.stop();
    } else {
      this.syncAllToAudio();
      this.playing = true;
      this.audio.play();
    }
    this.emit('transport', { playing: this.playing });
  }

  setBpm(val) {
    this.bpm = Math.max(50, Math.min(180, Math.round(val)));
    this.audio.setBpm(this.bpm);
    this.emit('param', { domain: 'transport', key: 'bpm', value: this.bpm });
  }

  setSwing(val) {
    this.swing = Math.max(0, Math.min(0.45, val));
    this.audio.setSwing(this.swing);
    this.emit('param', { domain: 'transport', key: 'swing', value: this.swing });
  }

  // --- GENERIC PARAMETER SETTER (used by 3D widgets & MIDI CC Learn) ---
  setParam(domain, key, value) {
    if (domain === 'synth') {
      this.synth[key] = value;
      this.audio.setSynthParam(key, value);
    } else if (domain === 'modular') {
      this.modular[key] = value;
      this.audio.setModularParam(key, value);
    } else if (domain === 'fx') {
      this.fx[key] = value;
      this.audio.setFxParam(key, value);
    } else if (domain === 'drumGlobal') {
      this.drumGlobal[key] = value;
      this.audio.setDrumGlobal(key, value);
    } else if (domain === 'transport') {
      if (key === 'bpm') return this.setBpm(value);
      if (key === 'swing') return this.setSwing(value);
    }
    this.emit('param', { domain, key, value });
  }

  getParam(domain, key) {
    if (domain === 'synth') return this.synth[key];
    if (domain === 'modular') return this.modular[key];
    if (domain === 'fx') return this.fx[key];
    if (domain === 'drumGlobal') return this.drumGlobal[key];
    if (domain === 'transport') return key === 'bpm' ? this.bpm : this.swing;
    return 0;
  }

  // --- DRUMS ---
  setDrumKit(kitId) {
    this.drumKit = kitId;
    this.audio.loadDrumKit(kitId);
    this.emit('drumKit', { kitId });
  }

  setGranularTexture(texId) {
    this.granularTexture = texId;
    this.modular.grainLiveMode = 0;
    this.audio.setModularParam('grainLiveMode', 0);
    this.audio.loadGranularTexture(texId);
    this.emit('granularTexture', { texId });
  }

  selectDrumTrack(trackIdx) {
    this.selectedDrumTrack = Math.max(0, Math.min(7, trackIdx | 0));
    this.emit('drumTrackSelected', { track: this.selectedDrumTrack });
  }

  setDrumTrackParam(trackIdx, key, value) {
    const tr = this.drums[trackIdx];
    if (!tr) return;
    tr[key] = value;
    this.audio.setDrumTrackParam(trackIdx, key, value);
    this.emit('drumTrackParam', { track: trackIdx, key, value });
  }

  toggleDrumStep(trackIdx, stepIdx) {
    const tr = this.drums[trackIdx];
    if (!tr || !tr.steps[stepIdx]) return;
    const st = tr.steps[stepIdx];
    st.active = !st.active;
    this.audio.setDrumStep(trackIdx, stepIdx, { active: st.active });
    this.emit('drumStep', { track: trackIdx, step: stepIdx, data: st });
  }

  // --- MODULAR PATCH CABLES ---
  addPatch(from, to, amount = 0.6) {
    // Replace existing cable on the same destination if already patched with same source, else allow stacking
    const existing = this.patches.find((p) => p.from === from && p.to === to);
    if (existing) {
      existing.amount = amount;
    } else {
      this.patches.push({ id: 'p' + (++this.nextPatchId), from, to, amount });
    }
    this.audio.setPatches(this.patches);
    this.emit('patchesChanged', { patches: this.patches });
  }

  removePatch(patchId) {
    const idx = this.patches.findIndex((p) => p.id === patchId);
    if (idx >= 0) {
      this.patches.splice(idx, 1);
      this.audio.setPatches(this.patches);
      this.emit('patchesChanged', { patches: this.patches });
    }
  }

  removePatchesOnJack(jackId) {
    const before = this.patches.length;
    this.patches = this.patches.filter((p) => p.from !== jackId && p.to !== jackId);
    if (this.patches.length !== before) {
      this.audio.setPatches(this.patches);
      this.emit('patchesChanged', { patches: this.patches });
    }
  }

  clearPatches() {
    this.patches = [];
    this.audio.setPatches(this.patches);
    this.emit('patchesChanged', { patches: this.patches });
  }

  // --- SCALE & CHORD HELPER FOR PLAYABLE VR PAD GRID ---
  getScalePadNotes(padIndex, baseOctave = 3) {
    const scale = SCALES[this.scaleType] || SCALES.minor;
    const deg = padIndex % scale.length;
    const octShift = Math.floor(padIndex / scale.length);
    const rootMidi = (baseOctave + 1 + octShift) * 12 + this.scaleRoot;
    const rootNote = rootMidi + scale[deg];
    if (!this.chordMode) return [rootNote];

    // Lush diatonic 7th / 9th chord voicing
    const noteAt = (step) => {
      const idx = (deg + step) % scale.length;
      const extraOct = Math.floor((deg + step) / scale.length);
      return rootMidi + scale[idx] + extraOct * 12;
    };
    return [rootNote - 12, rootNote, noteAt(2), noteAt(4), noteAt(6)];
  }

  // --- SESSION JSON SERIALIZATION ---
  exportJson() {
    return JSON.stringify({
      version: 1,
      name: STUDIO_PRESETS[this.currentPresetIndex]?.name || 'Custom Session',
      bpm: this.bpm,
      swing: this.swing,
      scaleRoot: this.scaleRoot,
      scaleType: this.scaleType,
      drumKit: this.drumKit,
      granularTexture: this.granularTexture,
      synth: this.synth,
      synthSeq: this.synthSeq,
      modular: this.modular,
      patches: this.patches,
      drumGlobal: this.drumGlobal,
      drums: this.drums,
      fx: this.fx,
    }, null, 2);
  }

  importJson(jsonStr) {
    const data = JSON.parse(jsonStr);
    if (!data || !data.synth) throw new Error('Invalid Nocturne session JSON');
    this.bpm = data.bpm ?? 96;
    this.swing = data.swing ?? 0.08;
    this.scaleRoot = data.scaleRoot ?? 9;
    this.scaleType = data.scaleType ?? 'minor';
    this.drumKit = data.drumKit ?? 'synthwave';
    this.granularTexture = data.granularTexture ?? 'tapeChoir';
    this.synth = { ...this.synth, ...data.synth };
    if (Array.isArray(data.synthSeq)) this.synthSeq = data.synthSeq;
    this.modular = { ...this.modular, ...data.modular };
    if (Array.isArray(data.patches)) this.patches = data.patches;
    if (data.drumGlobal) this.drumGlobal = { ...this.drumGlobal, ...data.drumGlobal };
    if (Array.isArray(data.drums)) this.drums = data.drums;
    if (data.fx) this.fx = { ...this.fx, ...data.fx };
    this.syncAllToAudio();
    this.emit('presetLoaded', { index: this.currentPresetIndex, preset: { name: data.name || 'Imported Session' } });
  }
}
