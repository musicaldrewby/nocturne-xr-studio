/**
 * Nocturne XR Studio — Curated Studio Sample Bank
 *
 * Procedurally renders crisp, multi-layered 48kHz studio drum kits and
 * lush 4-second stereo ambient granular textures on startup (100% offline-safe
 * for Quest 3 standalone, zero broken URLs) plus custom WAV/audio import.
 */

const TWO_PI = Math.PI * 2;

function createRng(seed) {
  let s = seed >>> 0;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    s = s >>> 0;
    return (s / 2147483648) - 1;
  };
}

function tanh(x) {
  return Math.tanh(x);
}

function normalize(buf, targetPeak = 0.92) {
  let peak = 0;
  for (let i = 0; i < buf.length; i++) {
    const a = Math.abs(buf[i]);
    if (a > peak) peak = a;
  }
  if (peak > 1e-5) {
    const g = targetPeak / peak;
    for (let i = 0; i < buf.length; i++) buf[i] *= g;
  }
  return buf;
}

function onePoleLP(buf, cutoffHz, sr) {
  const a = 1 - Math.exp(-TWO_PI * cutoffHz / sr);
  let y = 0;
  for (let i = 0; i < buf.length; i++) {
    y += (buf[i] - y) * a;
    buf[i] = y;
  }
  return buf;
}

function onePoleHP(buf, cutoffHz, sr) {
  const r = Math.exp(-TWO_PI * cutoffHz / sr);
  let y = 0, prev = 0;
  for (let i = 0; i < buf.length; i++) {
    y = r * (y + buf[i] - prev);
    prev = buf[i];
    buf[i] = y;
  }
  return buf;
}

// ---------- DRUM SYNTHESIS HELPERS ----------

function makeKick(sr, { startHz, endHz, pitchDecay, ampDecay, click, drive, subTail }) {
  const len = Math.floor(sr * Math.max(0.45, ampDecay * 3.5));
  const out = new Float32Array(len);
  const rand = createRng(101);
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const f = endHz + (startHz - endHz) * Math.exp(-t / pitchDecay);
    phase += TWO_PI * f / sr;
    const body = Math.sin(phase) * Math.exp(-t / ampDecay);
    const sub = Math.sin(phase * 0.5) * subTail * Math.exp(-t / (ampDecay * 1.4));
    const transient = (Math.sin(TWO_PI * 1950 * t) * 0.5 + rand() * 0.5) * click * Math.exp(-t / 0.0045);
    out[i] = tanh((body + sub + transient) * drive);
  }
  return normalize(out, 0.96);
}

function makeSnare(sr, { toneHz, toneDecay, noiseDecay, gatedAmt, bright, dust }) {
  const len = Math.floor(sr * (gatedAmt > 0 ? 0.52 : 0.36));
  const out = new Float32Array(len);
  const noiseBuf = new Float32Array(len);
  const rand = createRng(202);
  let p1 = 0, p2 = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const f1 = toneHz * (1 + 0.55 * Math.exp(-t / 0.014));
    p1 += TWO_PI * f1 / sr;
    p2 += TWO_PI * (f1 * 1.62) / sr;
    const body = (Math.sin(p1) * 0.75 + Math.sin(p2) * 0.25) * Math.exp(-t / toneDecay);

    // Gated 80s reverb envelope on noise layer
    let nEnv = Math.exp(-t / noiseDecay);
    if (gatedAmt > 0 && t < 0.21) {
      nEnv = Math.max(nEnv, gatedAmt * (1 - t * 1.4));
    } else if (gatedAmt > 0 && t >= 0.21) {
      nEnv *= Math.exp(-(t - 0.21) / 0.018);
    }
    noiseBuf[i] = rand() * nEnv;
    out[i] = body;
  }
  onePoleHP(noiseBuf, 1100, sr);
  onePoleLP(noiseBuf, bright ? 9500 : 4800, sr);

  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const snap = Math.sin(TWO_PI * 3200 * t) * Math.exp(-t / 0.003) * 0.35;
    out[i] = tanh((out[i] * 0.85 + noiseBuf[i] * (dust ? 0.95 : 1.35) + snap) * 1.35);
  }
  return normalize(out, 0.92);
}

function makeClap(sr, { spread, tailDecay, bright }) {
  const len = Math.floor(sr * 0.38);
  const out = new Float32Array(len);
  const rand = createRng(303);
  const bursts = [0, spread, spread * 2.05, spread * 3.1];
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    let env = 0;
    for (let b = 0; b < bursts.length; b++) {
      const dt = t - bursts[b];
      if (dt >= 0) {
        env += Math.exp(-dt / (b === 3 ? tailDecay : 0.007)) * (b === 3 ? 0.85 : 0.65);
      }
    }
    out[i] = rand() * env;
  }
  onePoleHP(out, 950, sr);
  onePoleLP(out, bright ? 6500 : 3600, sr);
  for (let i = 0; i < len; i++) out[i] = tanh(out[i] * 1.8);
  return normalize(out, 0.88);
}

function makeHat(sr, { decay, metallic, cutoffLP, cutoffHP }) {
  const len = Math.floor(sr * Math.max(0.08, decay * 4.5));
  const out = new Float32Array(len);
  const rand = createRng(404 + Math.floor(decay * 1000));
  // Classic 808/909 6 inharmonic square oscillators
  const ratios = [263, 400, 421, 474, 587, 845];
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    let metal = 0;
    for (let k = 0; k < 6; k++) {
      metal += Math.sin(TWO_PI * ratios[k] * 1.45 * t) > 0 ? 1 : -1;
    }
    const sig = (metal / 6) * metallic + rand() * (1 - metallic * 0.55);
    out[i] = sig * Math.exp(-t / decay);
  }
  onePoleHP(out, cutoffHP, sr);
  onePoleLP(out, cutoffLP, sr);
  return normalize(out, 0.8);
}

function makeTom(sr, { startHz, endHz, decay, drive }) {
  const len = Math.floor(sr * Math.max(0.32, decay * 3.8));
  const out = new Float32Array(len);
  const rand = createRng(505);
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const f = endHz + (startHz - endHz) * Math.exp(-t / 0.045);
    phase += TWO_PI * f / sr;
    const hit = rand() * Math.exp(-t / 0.006) * 0.25;
    out[i] = tanh((Math.sin(phase) * Math.exp(-t / decay) + hit) * drive);
  }
  return normalize(out, 0.88);
}

function makeRim(sr, { freq1, freq2, decay }) {
  const len = Math.floor(sr * 0.14);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const sig = (Math.sin(TWO_PI * freq1 * t) * 0.65 + Math.sin(TWO_PI * freq2 * t) * 0.45) * Math.exp(-t / decay);
    out[i] = tanh(sig * 2.1);
  }
  return normalize(out, 0.82);
}

function makePerc(sr, { baseHz, modHz, decay, noiseAmt }) {
  const len = Math.floor(sr * 0.34);
  const out = new Float32Array(len);
  const rand = createRng(707);
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const fm = Math.sin(TWO_PI * modHz * t) * 2.4 * Math.exp(-t / (decay * 0.6));
    const tone = Math.sin(TWO_PI * baseHz * t + fm);
    const n = rand() * noiseAmt;
    out[i] = tanh((tone * 0.8 + n) * Math.exp(-t / decay) * 1.3);
  }
  onePoleHP(out, 280, sr);
  return normalize(out, 0.82);
}

export const DRUM_KITS = [
  { id: 'synthwave', name: '80s Synthwave (Linn / 707)' },
  { id: 'analog808', name: 'Analog 808 / 909' },
  { id: 'lofiTape',  name: 'Lo-Fi Dusty Tape' },
];

export const DRUM_NAMES = ['KICK', 'SNARE', 'CLAP', 'CH', 'OH', 'TOM', 'RIM', 'PERC'];

export function buildDrumKit(kitId, sr = 48000) {
  if (kitId === 'analog808') {
    return [
      makeKick(sr,  { startHz: 145, endHz: 42,  pitchDecay: 0.042, ampDecay: 0.34, click: 0.25, drive: 1.45, subTail: 0.45 }),
      makeSnare(sr, { toneHz: 195,  toneDecay: 0.085, noiseDecay: 0.14, gatedAmt: 0.0, bright: true, dust: false }),
      makeClap(sr,  { spread: 0.011, tailDecay: 0.095, bright: true }),
      makeHat(sr,   { decay: 0.038, metallic: 0.75, cutoffLP: 13500, cutoffHP: 6200 }),
      makeHat(sr,   { decay: 0.26,  metallic: 0.78, cutoffLP: 13000, cutoffHP: 5800 }),
      makeTom(sr,   { startHz: 155, endHz: 78,  decay: 0.22, drive: 1.3 }),
      makeRim(sr,   { freq1: 1750,  freq2: 2620, decay: 0.014 }),
      makePerc(sr,  { baseHz: 540,  modHz: 810, decay: 0.09, noiseAmt: 0.15 }),
    ];
  }

  if (kitId === 'lofiTape') {
    return [
      makeKick(sr,  { startHz: 120, endHz: 48,  pitchDecay: 0.032, ampDecay: 0.18, click: 0.15, drive: 1.75, subTail: 0.25 }),
      makeSnare(sr, { toneHz: 172,  toneDecay: 0.075, noiseDecay: 0.13, gatedAmt: 0.0, bright: false, dust: true }),
      makeClap(sr,  { spread: 0.014, tailDecay: 0.07, bright: false }),
      makeHat(sr,   { decay: 0.032, metallic: 0.35, cutoffLP: 6200,  cutoffHP: 3400 }),
      makeHat(sr,   { decay: 0.17,  metallic: 0.38, cutoffLP: 5800,  cutoffHP: 3100 }),
      makeTom(sr,   { startHz: 140, endHz: 84,  decay: 0.15, drive: 1.55 }),
      makeRim(sr,   { freq1: 1120,  freq2: 1680, decay: 0.012 }),
      makePerc(sr,  { baseHz: 420,  modHz: 630, decay: 0.075, noiseAmt: 0.38 }),
    ];
  }

  // Default: 80s Synthwave (LinnDrum / TR-707 punch + gated snare vibe)
  return [
    makeKick(sr,  { startHz: 170, endHz: 49,  pitchDecay: 0.028, ampDecay: 0.22, click: 0.55, drive: 1.55, subTail: 0.22 }),
    makeSnare(sr, { toneHz: 185,  toneDecay: 0.10, noiseDecay: 0.19, gatedAmt: 0.55, bright: true, dust: false }),
    makeClap(sr,  { spread: 0.012, tailDecay: 0.13, bright: true }),
    makeHat(sr,   { decay: 0.042, metallic: 0.62, cutoffLP: 12500, cutoffHP: 5500 }),
    makeHat(sr,   { decay: 0.24,  metallic: 0.65, cutoffLP: 11800, cutoffHP: 5200 }),
    makeTom(sr,   { startHz: 215, endHz: 92,  decay: 0.24, drive: 1.35 }),
    makeRim(sr,   { freq1: 1480,  freq2: 2380, decay: 0.016 }),
    makePerc(sr,  { baseHz: 660,  modHz: 990, decay: 0.12, noiseAmt: 0.22 }),
  ];
}

// ---------- CURATED GRANULAR AMBIENT TEXTURES ----------

export const GRANULAR_TEXTURES = [
  { id: 'tapeChoir',    name: 'Warm Tape Choir' },
  { id: 'glassShimmer', name: 'Glass Shimmer' },
  { id: 'junoWash',     name: 'Juno Pad Wash' },
  { id: 'rhodesCloud',  name: 'Dusty Rhodes Cloud' },
];

export function buildGranularTexture(textureId, sr = 48000) {
  const len = Math.floor(sr * 4);
  const left = new Float32Array(len);
  const right = new Float32Array(len);
  const rand = createRng(textureId.charCodeAt(0) * 997);

  // Seamless periodic harmonic base (frequencies quantized to integer cycles over 4 seconds)
  const qHz = (hz) => Math.max(1, Math.round(hz * 4)) / 4;

  let chord = [110, 164.81, 196.0, 220.0, 261.63, 329.63, 392.0, 493.88]; // Am9
  let overtones = [1, 2, 3];
  let weights = [1.0, 0.38, 0.18];
  let lpCut = 3200;

  if (textureId === 'glassShimmer') {
    chord = [220, 329.63, 440, 493.88, 659.25, 783.99, 987.77, 1318.5];
    overtones = [1, 2, 3.01, 4.98];
    weights = [0.9, 0.45, 0.26, 0.14];
    lpCut = 8500;
  } else if (textureId === 'junoWash') {
    chord = [110, 130.81, 164.81, 196.0, 246.94, 293.66, 329.63, 440.0]; // Am11
    overtones = [1, 2, 3, 4, 5];
    weights = [1.0, 0.55, 0.35, 0.22, 0.12];
    lpCut = 2600;
  } else if (textureId === 'rhodesCloud') {
    chord = [146.83, 220.0, 261.63, 329.63, 392.0, 493.88, 587.33]; // Dm9/Am
    overtones = [1, 2, 4, 7];
    weights = [1.0, 0.32, 0.16, 0.08];
    lpCut = 3800;
  }

  for (let n = 0; n < chord.length; n++) {
    const fL = qHz(chord[n]);
    const fR = qHz(chord[n] * (n % 2 === 0 ? 1.0035 : 0.9965));
    const modRate = (1 + (n % 3)) * 0.25; // seamless over 4 sec
    const phaseOff = n * 0.91;

    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const swell = 0.58 + 0.42 * Math.sin(TWO_PI * modRate * t + phaseOff);
      let sL = 0, sR = 0;
      for (let h = 0; h < overtones.length; h++) {
        const mult = overtones[h];
        const w = weights[h];
        sL += Math.sin(TWO_PI * fL * mult * t + h * 0.7) * w;
        sR += Math.sin(TWO_PI * fR * mult * t + h * 1.1) * w;
      }
      left[i] += sL * swell * 0.12;
      right[i] += sR * swell * 0.12;
    }
  }

  // Subtle tape air & gentle saturation
  for (let i = 0; i < len; i++) {
    left[i] = tanh((left[i] + rand() * 0.004) * 1.3);
    right[i] = tanh((right[i] + rand() * 0.004) * 1.3);
  }
  onePoleLP(left, lpCut, sr);
  onePoleLP(right, lpCut, sr);

  normalize(left, 0.82);
  normalize(right, 0.82);
  return { left, right };
}
