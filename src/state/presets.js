/**
 * Nocturne XR Studio — Curated Studio Presets / Scenes
 *
 * Four full-studio arrangements tailored for lush ambient synthwave,
 * modular experimental sound design, and warm lo-fi tape character.
 */

function makeSteps(patternStr, velMap = {}, probMap = {}, ratchetMap = {}) {
  const steps = [];
  for (let i = 0; i < 16; i++) {
    const ch = patternStr[i] || '.';
    const active = ch === 'x' || ch === 'X' || ch === 'o';
    const velocity = velMap[i] ?? (ch === 'X' ? 1.0 : ch === 'o' ? 0.55 : 0.82);
    steps.push({
      active,
      velocity,
      prob: probMap[i] ?? 1.0,
      ratchet: ratchetMap[i] ?? 1,
      pitchLock: 0,
    });
  }
  return steps;
}

function makeSynthSeq(stepObj) {
  const steps = [];
  for (let i = 0; i < 16; i++) {
    const s = stepObj[i];
    if (s) {
      steps.push({
        active: true,
        notes: s.notes,
        velocity: s.vel ?? 0.8,
        cutoffOffset: s.cut ?? 0,
      });
    } else {
      steps.push({ active: false, notes: [], velocity: 0.8, cutoffOffset: 0 });
    }
  }
  return steps;
}

export const STUDIO_PRESETS = [
  {
    id: 'midnight-synthwave',
    name: 'Midnight Synthwave',
    subtitle: 'Lush Am9 analog pads, 80s gated snare & shimmer tape',
    bpm: 102,
    swing: 0.08,
    scaleRoot: 9,      // A
    scaleType: 'minor',
    drumKit: 'synthwave',
    granularTexture: 'junoWash',
    synth: {
      osc1Wave: 0, osc1Oct: 0, osc2Wave: 1, osc2Semi: 0, osc2Detune: 11,
      oscMix: 0.48, pwm: 0.44, subLevel: 0.36, noiseLevel: 0.02, analogDrift: 0.42,
      cutoff: 1450, resonance: 0.28, drive: 0.26, envAmt: 0.52, keyTrack: 0.55,
      fAttack: 0.03, fDecay: 0.85, fSustain: 0.32, fRelease: 1.5,
      aAttack: 0.025, aDecay: 0.55, aSustain: 0.72, aRelease: 1.4,
      chorusMode: 2, lfoRate: 0.42, lfoPwm: 0.28, lfoVibrato: 0.03, glide: 0.0,
      seqEnabled: 1, seqMode: 0, seqGate: 0.78, seqOctaves: 2, gain: 0.8,
    },
    synthSeq: makeSynthSeq({
      0:  { notes: [45, 57, 60, 64], vel: 0.88, cut: 0.15 }, // Am
      4:  { notes: [45, 55, 60, 64], vel: 0.72, cut: -0.08 },
      8:  { notes: [41, 53, 57, 60], vel: 0.85, cut: 0.18 }, // Fmaj7
      12: { notes: [43, 55, 59, 64], vel: 0.80, cut: 0.10 }, // G6
    }),
    modular: {
      grainEnabled: 1, grainLevel: 0.44, grainPos: 0.32, grainSpray: 0.18,
      grainSize: 0.32, grainDensity: 7.5, grainPitch: 0, grainShimmer: 0.35,
      grainSpread: 0.85, grainFreeze: 0, grainLiveMode: 0,
      fmEnabled: 1, fmLevel: 0.22, fmNote: 57, fmRatio: 2.0, fmIndex: 1.4,
      fmFold: 0.25, fmDecay: 0.48, fmTriggerDiv: 6,
      svfCutoff: 3400, svfRes: 0.24, svfMode: 0,
      lfo1Rate: 0.18, lfo1Wave: 0, lfo2Rate: 0.65, lfo2Wave: 1, attenuverter: 0.65,
    },
    patches: [
      { id: 'p1', from: 'lfo1', to: 'synthCutoff', amount: 0.42 },
      { id: 'p2', from: 'lfo2', to: 'grainPos', amount: 0.55 },
      { id: 'p3', from: 'shRand', to: 'svfCutoff', amount: 0.32 },
    ],
    drumGlobal: { level: 0.88, drive: 0.22, tone: 0.0, enabled: 1 },
    drums: [
      { length: 16, level: 0.96, pitch: 0,  decay: 1.0, filter: 0.0,  pan: 0.0,   revSend: 0.04, dlySend: 0.0,  steps: makeSteps('X...x...X...x...') },
      { length: 16, level: 0.86, pitch: 0,  decay: 1.0, filter: 0.0,  pan: 0.02,  revSend: 0.46, dlySend: 0.12, steps: makeSteps('....X.......X...') },
      { length: 16, level: 0.54, pitch: 1,  decay: 0.9, filter: 0.05, pan: -0.15, revSend: 0.42, dlySend: 0.18, steps: makeSteps('....o.......o..o', {}, { 15: 0.5 }) },
      { length: 16, level: 0.58, pitch: 0,  decay: 0.7, filter: 0.1,  pan: 0.24,  revSend: 0.14, dlySend: 0.08, steps: makeSteps('x.o.x.o.x.o.x.o.') },
      { length: 16, level: 0.48, pitch: 0,  decay: 0.8, filter: 0.05, pan: 0.28,  revSend: 0.24, dlySend: 0.15, steps: makeSteps('..o.......o.....') },
      { length: 16, level: 0.62, pitch: -2, decay: 0.9, filter: -0.1, pan: -0.28, revSend: 0.34, dlySend: 0.22, steps: makeSteps('..............x.', {}, { 14: 0.65 }) },
      { length: 16, level: 0.52, pitch: 0,  decay: 0.8, filter: 0.0,  pan: -0.2,  revSend: 0.28, dlySend: 0.36, steps: makeSteps('......o....o....', {}, { 6: 0.7, 11: 0.75 }) },
      { length: 12, level: 0.46, pitch: 2,  decay: 0.85,filter: 0.0,  pan: 0.32,  revSend: 0.45, dlySend: 0.38, steps: makeSteps('..o.....o.......', {}, { 2: 0.55, 8: 0.6 }) },
    ],
    fx: {
      synthLevel: 0.84, synthPan: 0.0, synthRev: 0.46, synthDly: 0.30, synthMute: 0, synthSolo: 0,
      modLevel: 0.74, modPan: 0.0, modRev: 0.56, modDly: 0.34, modMute: 0, modSolo: 0,
      drumLevel: 0.88, drumPan: 0.0, drumRev: 0.32, drumDly: 0.18, drumMute: 0, drumSolo: 0,
      revDecay: 0.84, revDamp: 0.38, revShimmer: 0.34, revFreeze: 0, revReturn: 0.68,
      dlyDiv: 0.75, dlyFeedback: 0.46, dlyTone: 0.56, dlyWobble: 0.22, dlyReturn: 0.54,
      sidechain: 0.42, tapeDrive: 0.28, tapeWobble: 0.14, tapeNoise: 0.05, lofiCrush: 0.0, stereoWidth: 1.18, masterGain: 0.92,
    },
  },

  {
    id: 'tape-cloud-ambient',
    name: 'Tape Cloud Ambient',
    subtitle: 'Slow choral grain clouds, shimmer hall & warm reel drift',
    bpm: 74,
    swing: 0.06,
    scaleRoot: 9,
    scaleType: 'minor',
    drumKit: 'lofiTape',
    granularTexture: 'tapeChoir',
    synth: {
      osc1Wave: 0, osc1Oct: 0, osc2Wave: 2, osc2Semi: 12, osc2Detune: 14,
      oscMix: 0.42, pwm: 0.5, subLevel: 0.42, noiseLevel: 0.04, analogDrift: 0.65,
      cutoff: 920, resonance: 0.22, drive: 0.18, envAmt: 0.36, keyTrack: 0.45,
      fAttack: 0.85, fDecay: 1.8, fSustain: 0.48, fRelease: 2.8,
      aAttack: 0.65, aDecay: 1.2, aSustain: 0.78, aRelease: 3.2,
      chorusMode: 3, lfoRate: 0.24, lfoPwm: 0.22, lfoVibrato: 0.06, glide: 0.12,
      seqEnabled: 1, seqMode: 0, seqGate: 0.95, seqOctaves: 2, gain: 0.76,
    },
    synthSeq: makeSynthSeq({
      0: { notes: [45, 52, 59, 64], vel: 0.76, cut: 0.08 }, // Am9
      8: { notes: [41, 48, 55, 60], vel: 0.74, cut: 0.12 }, // Fmaj9
    }),
    modular: {
      grainEnabled: 1, grainLevel: 0.78, grainPos: 0.4, grainSpray: 0.26,
      grainSize: 0.52, grainDensity: 11.0, grainPitch: 0, grainShimmer: 0.58,
      grainSpread: 0.95, grainFreeze: 0, grainLiveMode: 0,
      fmEnabled: 1, fmLevel: 0.26, fmNote: 69, fmRatio: 3.0, fmIndex: 1.1,
      fmFold: 0.15, fmDecay: 1.4, fmTriggerDiv: 12,
      svfCutoff: 2800, svfRes: 0.18, svfMode: 0,
      lfo1Rate: 0.11, lfo1Wave: 0, lfo2Rate: 0.29, lfo2Wave: 1, attenuverter: 0.72,
    },
    patches: [
      { id: 'p1', from: 'lfo1', to: 'grainPos', amount: 0.65 },
      { id: 'p2', from: 'lfo2', to: 'synthCutoff', amount: 0.35 },
      { id: 'p3', from: 'shRand', to: 'grainPitch', amount: 0.22 },
      { id: 'p4', from: 'lfo1', to: 'tapeWobble', amount: 0.38 },
    ],
    drumGlobal: { level: 0.55, drive: 0.28, tone: -0.35, enabled: 1 },
    drums: [
      { length: 16, level: 0.75, pitch: -2, decay: 1.0, filter: -0.3, pan: 0.0,   revSend: 0.18, dlySend: 0.05, steps: makeSteps('x.........o.....', {}, { 10: 0.5 }) },
      { length: 16, level: 0.45, pitch: -3, decay: 0.7, filter: -0.4, pan: 0.08,  revSend: 0.65, dlySend: 0.38, steps: makeSteps('........o.......', {}, { 8: 0.65 }) },
      { length: 16, level: 0.35, pitch: -2, decay: 0.7, filter: -0.35,pan: -0.18, revSend: 0.55, dlySend: 0.42, steps: makeSteps('................') },
      { length: 16, level: 0.38, pitch: -2, decay: 0.5, filter: -0.3, pan: 0.26,  revSend: 0.35, dlySend: 0.28, steps: makeSteps('..o...o...o...o.', {}, { 2: 0.6, 6: 0.5, 10: 0.65, 14: 0.45 }) },
      { length: 16, level: 0.30, pitch: -1, decay: 0.6, filter: -0.3, pan: 0.3,   revSend: 0.45, dlySend: 0.35, steps: makeSteps('................') },
      { length: 16, level: 0.42, pitch: -4, decay: 0.9, filter: -0.3, pan: -0.25, revSend: 0.55, dlySend: 0.45, steps: makeSteps('......o.........', {}, { 6: 0.45 }) },
      { length: 11, level: 0.45, pitch: 0,  decay: 0.7, filter: -0.2, pan: -0.22, revSend: 0.62, dlySend: 0.58, steps: makeSteps('...o.....o......', {}, { 3: 0.55, 9: 0.5 }) },
      { length: 13, level: 0.52, pitch: 4,  decay: 1.0, filter: -0.1, pan: 0.32,  revSend: 0.72, dlySend: 0.62, steps: makeSteps('.....o..........', {}, { 5: 0.6 }) },
    ],
    fx: {
      synthLevel: 0.80, synthPan: 0.0, synthRev: 0.72, synthDly: 0.42, synthMute: 0, synthSolo: 0,
      modLevel: 0.88, modPan: 0.0, modRev: 0.78, modDly: 0.45, modMute: 0, modSolo: 0,
      drumLevel: 0.56, drumPan: 0.0, drumRev: 0.55, drumDly: 0.42, drumMute: 0, drumSolo: 0,
      revDecay: 0.92, revDamp: 0.32, revShimmer: 0.62, revFreeze: 0, revReturn: 0.88,
      dlyDiv: 0.75, dlyFeedback: 0.58, dlyTone: 0.44, dlyWobble: 0.38, dlyReturn: 0.64,
      sidechain: 0.14, tapeDrive: 0.34, tapeWobble: 0.32, tapeNoise: 0.12, lofiCrush: 0.08, stereoWidth: 1.32, masterGain: 0.92,
    },
  },

  {
    id: 'modular-acid-drift',
    name: 'Modular Acid Drift',
    subtitle: 'West-Coast FM wavefolding, 808/909 polymeters & CV mayhem',
    bpm: 118,
    swing: 0.14,
    scaleRoot: 9,
    scaleType: 'minor',
    drumKit: 'analog808',
    granularTexture: 'glassShimmer',
    synth: {
      osc1Wave: 0, osc1Oct: -1, osc2Wave: 1, osc2Semi: 7, osc2Detune: 7,
      oscMix: 0.36, pwm: 0.3, subLevel: 0.48, noiseLevel: 0.02, analogDrift: 0.28,
      cutoff: 680, resonance: 0.56, drive: 0.52, envAmt: 0.72, keyTrack: 0.65,
      fAttack: 0.006, fDecay: 0.24, fSustain: 0.14, fRelease: 0.45,
      aAttack: 0.005, aDecay: 0.22, aSustain: 0.45, aRelease: 0.35,
      chorusMode: 1, lfoRate: 1.9, lfoPwm: 0.32, lfoVibrato: 0.02, glide: 0.03,
      seqEnabled: 1, seqMode: 0, seqGate: 0.52, seqOctaves: 2, gain: 0.82,
    },
    synthSeq: makeSynthSeq({
      0:  { notes: [45], vel: 0.95, cut: 0.22 },
      2:  { notes: [57], vel: 0.78, cut: 0.05 },
      3:  { notes: [48], vel: 0.85, cut: 0.35 },
      6:  { notes: [52], vel: 0.88, cut: 0.12 },
      8:  { notes: [45], vel: 0.92, cut: 0.18 },
      10: { notes: [55], vel: 0.84, cut: 0.42 },
      11: { notes: [52], vel: 0.75, cut: -0.05 },
      14: { notes: [43], vel: 0.90, cut: 0.28 },
    }),
    modular: {
      grainEnabled: 1, grainLevel: 0.42, grainPos: 0.5, grainSpray: 0.22,
      grainSize: 0.14, grainDensity: 12.0, grainPitch: 12, grainShimmer: 0.42,
      grainSpread: 0.85, grainFreeze: 0, grainLiveMode: 0,
      fmEnabled: 1, fmLevel: 0.56, fmNote: 57, fmRatio: 1.5, fmIndex: 3.4,
      fmFold: 0.62, fmDecay: 0.32, fmTriggerDiv: 3,
      svfCutoff: 2400, svfRes: 0.48, svfMode: 0,
      lfo1Rate: 0.48, lfo1Wave: 2, lfo2Rate: 3.2, lfo2Wave: 3, attenuverter: 0.82,
    },
    patches: [
      { id: 'p1', from: 'lfo1', to: 'synthCutoff', amount: 0.58 },
      { id: 'p2', from: 'shRand', to: 'fmIndex', amount: 0.65 },
      { id: 'p3', from: 'envMod', to: 'svfCutoff', amount: 0.55 },
      { id: 'p4', from: 'lfo2', to: 'drumFilter', amount: 0.45 },
    ],
    drumGlobal: { level: 0.92, drive: 0.36, tone: 0.05, enabled: 1 },
    drums: [
      { length: 16, level: 0.98, pitch: 0,  decay: 1.0, filter: 0.0,  pan: 0.0,   revSend: 0.02, dlySend: 0.0,  steps: makeSteps('X...X...X...X...') },
      { length: 16, level: 0.82, pitch: 1,  decay: 0.85,filter: 0.05, pan: 0.04,  revSend: 0.28, dlySend: 0.14, steps: makeSteps('....X.......X..o', {}, { 15: 0.6 }) },
      { length: 16, level: 0.66, pitch: 0,  decay: 0.8, filter: 0.1,  pan: -0.14, revSend: 0.32, dlySend: 0.22, steps: makeSteps('....x.......x...') },
      { length: 16, level: 0.62, pitch: 0,  decay: 0.55,filter: 0.15, pan: 0.24,  revSend: 0.10, dlySend: 0.12, steps: makeSteps('x.x.x.x.x.x.x.x.', {}, {}, { 14: 2 }) },
      { length: 16, level: 0.54, pitch: 0,  decay: 0.72,filter: 0.1,  pan: 0.28,  revSend: 0.20, dlySend: 0.18, steps: makeSteps('..x...o...x...o.') },
      { length: 12, level: 0.65, pitch: -1, decay: 0.8, filter: -0.05,pan: -0.3,  revSend: 0.24, dlySend: 0.25, steps: makeSteps('..o....x..o.....') },
      { length: 10, level: 0.58, pitch: 2,  decay: 0.7, filter: 0.1,  pan: -0.22, revSend: 0.22, dlySend: 0.42, steps: makeSteps('...x..o...') },
      { length: 14, level: 0.52, pitch: 0,  decay: 0.75,filter: 0.05, pan: 0.35,  revSend: 0.38, dlySend: 0.44, steps: makeSteps('..o.....x...o.') },
    ],
    fx: {
      synthLevel: 0.82, synthPan: 0.0, synthRev: 0.30, synthDly: 0.36, synthMute: 0, synthSolo: 0,
      modLevel: 0.82, modPan: 0.0, modRev: 0.44, modDly: 0.44, modMute: 0, modSolo: 0,
      drumLevel: 0.92, drumPan: 0.0, drumRev: 0.24, drumDly: 0.20, drumMute: 0, drumSolo: 0,
      revDecay: 0.76, revDamp: 0.45, revShimmer: 0.24, revFreeze: 0, revReturn: 0.58,
      dlyDiv: 0.75, dlyFeedback: 0.54, dlyTone: 0.62, dlyWobble: 0.18, dlyReturn: 0.60,
      sidechain: 0.56, tapeDrive: 0.38, tapeWobble: 0.10, tapeNoise: 0.04, lofiCrush: 0.04, stereoWidth: 1.16, masterGain: 0.92,
    },
  },

  {
    id: 'dusty-lofi-tape',
    name: 'Dusty Lo-Fi Tape',
    subtitle: 'Swung cassette drums, Rhodes cloud & vinyl wow/flutter',
    bpm: 84,
    swing: 0.26,
    scaleRoot: 9,
    scaleType: 'minor',
    drumKit: 'lofiTape',
    granularTexture: 'rhodesCloud',
    synth: {
      osc1Wave: 2, osc1Oct: 0, osc2Wave: 1, osc2Semi: 0, osc2Detune: 13,
      oscMix: 0.44, pwm: 0.48, subLevel: 0.26, noiseLevel: 0.06, analogDrift: 0.78,
      cutoff: 1080, resonance: 0.18, drive: 0.34, envAmt: 0.32, keyTrack: 0.4,
      fAttack: 0.04, fDecay: 0.9, fSustain: 0.28, fRelease: 1.6,
      aAttack: 0.035, aDecay: 0.75, aSustain: 0.62, aRelease: 1.5,
      chorusMode: 2, lfoRate: 0.35, lfoPwm: 0.18, lfoVibrato: 0.08, glide: 0.02,
      seqEnabled: 1, seqMode: 0, seqGate: 0.88, seqOctaves: 1, gain: 0.78,
    },
    synthSeq: makeSynthSeq({
      0:  { notes: [50, 57, 60, 64], vel: 0.80, cut: 0.06 }, // Dm9
      6:  { notes: [48, 55, 59, 64], vel: 0.74, cut: -0.04 }, // Cmaj7
      10: { notes: [45, 52, 55, 60], vel: 0.78, cut: 0.05 }, // Am7
    }),
    modular: {
      grainEnabled: 1, grainLevel: 0.56, grainPos: 0.45, grainSpray: 0.20,
      grainSize: 0.38, grainDensity: 6.5, grainPitch: 0, grainShimmer: 0.18,
      grainSpread: 0.8, grainFreeze: 0, grainLiveMode: 0,
      fmEnabled: 0, fmLevel: 0.20, fmNote: 57, fmRatio: 2.0, fmIndex: 1.0,
      fmFold: 0.15, fmDecay: 0.6, fmTriggerDiv: 8,
      svfCutoff: 1900, svfRes: 0.16, svfMode: 0,
      lfo1Rate: 0.26, lfo1Wave: 0, lfo2Rate: 0.9, lfo2Wave: 1, attenuverter: 0.52,
    },
    patches: [
      { id: 'p1', from: 'lfo1', to: 'grainPos', amount: 0.48 },
      { id: 'p2', from: 'lfo1', to: 'tapeWobble', amount: 0.44 },
    ],
    drumGlobal: { level: 0.86, drive: 0.38, tone: -0.42, enabled: 1 },
    drums: [
      { length: 16, level: 0.92, pitch: -1, decay: 0.9, filter: -0.25,pan: 0.0,   revSend: 0.08, dlySend: 0.0,  steps: makeSteps('X......o..X.....', {}, { 7: 0.75 }) },
      { length: 16, level: 0.82, pitch: -1, decay: 0.85,filter: -0.30,pan: 0.03,  revSend: 0.34, dlySend: 0.16, steps: makeSteps('....X.......X...') },
      { length: 16, level: 0.42, pitch: -2, decay: 0.7, filter: -0.35,pan: -0.14, revSend: 0.36, dlySend: 0.22, steps: makeSteps('............o...', {}, { 12: 0.5 }) },
      { length: 16, level: 0.52, pitch: -1, decay: 0.55,filter: -0.35,pan: 0.22,  revSend: 0.16, dlySend: 0.10, steps: makeSteps('x.o.x.o.x.o.x.o.') },
      { length: 16, level: 0.38, pitch: -1, decay: 0.65,filter: -0.30,pan: 0.26,  revSend: 0.24, dlySend: 0.18, steps: makeSteps('..............o.', {}, { 14: 0.65 }) },
      { length: 16, level: 0.48, pitch: -2, decay: 0.8, filter: -0.3, pan: -0.24, revSend: 0.28, dlySend: 0.20, steps: makeSteps('................') },
      { length: 16, level: 0.52, pitch: -1, decay: 0.7, filter: -0.2, pan: -0.18, revSend: 0.32, dlySend: 0.34, steps: makeSteps('..o.......o.....', {}, { 2: 0.6, 10: 0.55 }) },
      { length: 16, level: 0.48, pitch: 0,  decay: 0.85,filter: -0.25,pan: 0.28,  revSend: 0.48, dlySend: 0.38, steps: makeSteps('......o.........', {}, { 6: 0.6 }) },
    ],
    fx: {
      synthLevel: 0.84, synthPan: 0.0, synthRev: 0.44, synthDly: 0.28, synthMute: 0, synthSolo: 0,
      modLevel: 0.78, modPan: 0.0, modRev: 0.52, modDly: 0.30, modMute: 0, modSolo: 0,
      drumLevel: 0.86, drumPan: 0.0, drumRev: 0.28, drumDly: 0.16, drumMute: 0, drumSolo: 0,
      revDecay: 0.78, revDamp: 0.62, revShimmer: 0.16, revFreeze: 0, revReturn: 0.60,
      dlyDiv: 0.75, dlyFeedback: 0.42, dlyTone: 0.35, dlyWobble: 0.48, dlyReturn: 0.48,
      sidechain: 0.34, tapeDrive: 0.48, tapeWobble: 0.42, tapeNoise: 0.20, lofiCrush: 0.24, stereoWidth: 1.06, masterGain: 0.92,
    },
  },
];
