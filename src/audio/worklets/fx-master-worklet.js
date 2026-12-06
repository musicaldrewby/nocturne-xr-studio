/**
 * Nocturne XR Studio — Studio Mixer, Shimmer FDN Reverb, Tape Delay & Lo-Fi Mastering Bus
 *
 * Inputs:
 *   input[0] (2 ch): Poly Synth dry
 *   input[1] (2 ch): Modular / Granular dry
 *   input[2] (2 ch): Drums dry
 *   input[3] (2 ch): Drums Reverb Send
 *   input[4] (2 ch): Drums Delay Send
 *   input[5] (1 ch): Kick Sidechain Envelope
 *   input[6] (4 ch): Master Clock bus (for tempo-synced tape delay)
 *   input[7] (4 ch): Modular CV bus (ch3 -> Tape Wobble & Shimmer CV)
 * Outputs:
 *   output[0] (2 ch): Mastered stereo studio output
 */

const TWO_PI = Math.PI * 2;
const FDN_LINES = 8;
const FDN_PRIMES = [1487, 1789, 2113, 2539, 2903, 3323, 3769, 4217]; // lush Hall prime lengths
const DELAY_MAX = 96000;
const TAPE_BUF_LEN = 4096;
const TAPE_MASK = TAPE_BUF_LEN - 1;
const SHIMMER_BUF_LEN = 4096;
const SHIMMER_MASK = SHIMMER_BUF_LEN - 1;

function fastTanh(x) {
  if (x > 3) return 1;
  if (x < -3) return -1;
  const x2 = x * x;
  return (x * (27 + x2)) / (27 + 9 * x2);
}

class FxMasterProcessor extends AudioWorkletProcessor {
  constructor() {
    super();

    this.p = {
      // Mixer Channels (0: Synth, 1: Modular, 2: Drums)
      synthLevel: 0.84, synthPan: 0.0, synthRev: 0.42, synthDly: 0.28, synthMute: 0, synthSolo: 0,
      modLevel:   0.78, modPan:   0.0, modRev:   0.52, modDly:   0.32, modMute:   0, modSolo:   0,
      drumLevel:  0.88, drumPan:  0.0, drumRev:  0.30, drumDly:  0.18, drumMute:  0, drumSolo:  0,

      // Send A: 8-Line Modulated Hadamard FDN Shimmer Hall Reverb
      revDecay:   0.82,   // 0.2..0.97
      revDamp:    0.42,   // 0.05..0.9 (high-freq absorption)
      revShimmer: 0.32,   // 0..0.85 (+1 octave ethereal shimmer)
      revFreeze:  0,      // 0 or 1
      revReturn:  0.65,   // 0..1.2

      // Send B: Stereo Tape / BBD Ping-Pong Delay
      dlyDiv:     0.75,   // beats (0.5 = 8th, 0.75 = dotted 8th, 1.0 = quarter)
      dlyFeedback:0.46,   // 0..0.88
      dlyTone:    0.55,   // 0.1..1.0 dark tape filter
      dlyWobble:  0.22,   // 0..1 tape pitch drift
      dlyReturn:  0.55,   // 0..1.2

      // Master Lo-Fi Tape & Mastering Bus
      sidechain:  0.38,   // 0..0.9 (kick ducks synth & modular)
      tapeDrive:  0.28,   // 0..1 warm asymmetric tape saturation
      tapeWobble: 0.16,   // 0..1 wow & flutter
      tapeNoise:  0.06,   // 0..0.4 subtle vinyl/tape floor + soft dust
      lofiCrush:  0.0,    // 0..0.8 sample-rate / bit-depth lo-fi flavor
      stereoWidth:1.15,   // 0.5..1.6 (with mono sub-bass preservation)
      masterGain: 0.92,
    };

    // FDN Shimmer Reverb buffers & states
    this.fdnBufs = [];
    this.fdnIdx = new Int32Array(FDN_LINES);
    this.fdnLp = new Float32Array(FDN_LINES);
    this.fdnModPhase = new Float32Array(FDN_LINES);
    for (let k = 0; k < FDN_LINES; k++) {
      this.fdnBufs.push(new Float32Array(FDN_PRIMES[k] + 64));
      this.fdnModPhase[k] = k / FDN_LINES;
    }
    this.fdnTemp = new Float32Array(FDN_LINES);

    // Dual-head granular +1 octave pitch shifter for Shimmer feedback
    this.shimBuf = new Float32Array(SHIMMER_BUF_LEN);
    this.shimWrite = 0;
    this.shimPhaseA = 0;
    this.shimPhaseB = 0.5;
    this.shimLp = 0;

    // Stereo Tape Ping-Pong Delay
    this.dlyBufL = new Float32Array(DELAY_MAX);
    this.dlyBufR = new Float32Array(DELAY_MAX);
    this.dlyWrite = 0;
    this.dlyLpL = 0; this.dlyLpR = 0;
    this.dlyHpL = 0; this.dlyHpR = 0;
    this.dlyPrevL = 0; this.dlyPrevR = 0;
    this.dlyWobPhase = 0;
    this.smoothDlySamp = Math.floor(sampleRate * 0.45);

    // Master Lo-Fi Tape Wow/Flutter delay buffer
    this.tapeBufL = new Float32Array(TAPE_BUF_LEN);
    this.tapeBufR = new Float32Array(TAPE_BUF_LEN);
    this.tapeWrite = 0;
    this.wowPhase = 0;
    this.flutterPhase = 0;

    // Sub-bass mono crossover (1-pole ~120Hz)
    this.bassLpL = 0;
    this.bassLpR = 0;

    // Lo-fi sample-and-hold state & vinyl/tape noise
    this.crushHoldL = 0;
    this.crushHoldR = 0;
    this.crushCounter = 0;
    this.rng = 42424242;
    this.hissLpL = 0;
    this.hissLpR = 0;

    // Master Glue Compressor & Brickwall Limiter
    this.compEnv = 0;
    this.limGain = 1.0;

    // Live stereo VU meters + waveform snapshot
    this.vu = { synth: 0, mod: 0, drum: 0, masterL: 0, masterR: 0, gr: 0 };
    this.meterCounter = 0;

    // Live WAV recording capture inside worklet
    this.recording = false;
    this.recChunkL = new Float32Array(2048);
    this.recChunkR = new Float32Array(2048);
    this.recPos = 0;

    this.port.onmessage = (e) => {
      const msg = e.data;
      if (!msg) return;
      if (msg.type === 'param' && msg.key in this.p) {
        this.p[msg.key] = msg.value;
      } else if (msg.type === 'params' && msg.params) {
        for (const k in msg.params) {
          if (k in this.p) this.p[k] = msg.params[k];
        }
      } else if (msg.type === 'setRecording') {
        this.recording = !!msg.value;
        this.recPos = 0;
      }
    };
  }

  _rand() {
    let x = this.rng;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rng = x >>> 0;
    return (this.rng / 2147483648) - 1;
  }

  process(inputs, outputs) {
    const out = outputs[0];
    if (!out || out.length < 2) return true;
    const outL = out[0];
    const outR = out[1];
    const frames = outL.length;

    const inSynth = inputs[0];
    const inMod = inputs[1];
    const inDrum = inputs[2];
    const inDrumRev = inputs[3];
    const inDrumDly = inputs[4];
    const inSc = inputs[5];
    const inClock = inputs[6];
    const inCv = inputs[7];

    const hasSynth = inSynth && inSynth.length >= 2 && inSynth[0].length === frames;
    const hasMod = inMod && inMod.length >= 2 && inMod[0].length === frames;
    const hasDrum = inDrum && inDrum.length >= 2 && inDrum[0].length === frames;
    const hasDrumRev = inDrumRev && inDrumRev.length >= 2 && inDrumRev[0].length === frames;
    const hasDrumDly = inDrumDly && inDrumDly.length >= 2 && inDrumDly[0].length === frames;
    const hasSc = inSc && inSc.length >= 1 && inSc[0].length === frames;
    const hasClock = inClock && inClock.length >= 4 && inClock[0].length === frames;
    const hasCv = inCv && inCv.length >= 4 && inCv[0].length === frames;

    const p = this.p;
    const invSr = 1 / sampleRate;

    // Solo logic
    const anySolo = p.synthSolo || p.modSolo || p.drumSolo;
    const gSynth = (anySolo ? (p.synthSolo ? 1 : 0) : (p.synthMute ? 0 : 1)) * p.synthLevel;
    const gMod   = (anySolo ? (p.modSolo ? 1 : 0)   : (p.modMute ? 0 : 1))   * p.modLevel;
    const gDrum  = (anySolo ? (p.drumSolo ? 1 : 0)  : (p.drumMute ? 0 : 1))  * p.drumLevel;

    // Pan gains
    const sPanL = Math.cos((p.synthPan * 0.5 + 0.5) * Math.PI * 0.5) * 1.414;
    const sPanR = Math.sin((p.synthPan * 0.5 + 0.5) * Math.PI * 0.5) * 1.414;
    const mPanL = Math.cos((p.modPan * 0.5 + 0.5) * Math.PI * 0.5) * 1.414;
    const mPanR = Math.sin((p.modPan * 0.5 + 0.5) * Math.PI * 0.5) * 1.414;

    const bassAlpha = 1 - Math.exp(-TWO_PI * 120 * invSr);
    const revFb = p.revFreeze ? 0.996 : Math.min(0.955, 0.35 + p.revDecay * 0.59);
    const revDampAlpha = Math.max(0.06, 1 - p.revDamp * 0.88);
    const dlyLpAlpha = 0.08 + p.dlyTone * 0.62;
    const tapeDriveGain = 1 + p.tapeDrive * 2.2;
    const shimWindowSamp = 2400;
    const shimPhaseInc = invSr * (sampleRate / shimWindowSamp);

    let peakS = 0, peakM = 0, peakD = 0, peakML = 0, peakMR = 0;

    for (let i = 0; i < frames; i++) {
      const sc = hasSc ? inSc[0][i] : 0;
      const duck = 1 - Math.min(0.88, sc * p.sidechain * 0.92);
      const cvTape = hasCv ? inCv[3][i] : 0;

      // Channel Inputs
      const sL = (hasSynth ? inSynth[0][i] : 0) * gSynth * sPanL * duck;
      const sR = (hasSynth ? inSynth[1][i] : 0) * gSynth * sPanR * duck;
      const mL = (hasMod ? inMod[0][i] : 0) * gMod * mPanL * (0.35 + 0.65 * duck);
      const mR = (hasMod ? inMod[1][i] : 0) * gMod * mPanR * (0.35 + 0.65 * duck);
      const dL = (hasDrum ? inDrum[0][i] : 0) * gDrum;
      const dR = (hasDrum ? inDrum[1][i] : 0) * gDrum;

      peakS = Math.max(peakS, Math.abs(sL) + Math.abs(sR));
      peakM = Math.max(peakM, Math.abs(mL) + Math.abs(mR));
      peakD = Math.max(peakD, Math.abs(dL) + Math.abs(dR));

      // --- SEND A: 8-Line Modulated Hadamard FDN Shimmer Hall Reverb ---
      const revInL = (p.revFreeze ? 0 : (sL * p.synthRev + mL * p.modRev + (hasDrumRev ? inDrumRev[0][i] * p.drumRev : 0) * (gDrum > 0 ? 1 : 0)));
      const revInR = (p.revFreeze ? 0 : (sR * p.synthRev + mR * p.modRev + (hasDrumRev ? inDrumRev[1][i] * p.drumRev : 0) * (gDrum > 0 ? 1 : 0)));

      // Read & gently modulate all 8 FDN lines
      for (let k = 0; k < FDN_LINES; k++) {
        const buf = this.fdnBufs[k];
        const prime = FDN_PRIMES[k];
        this.fdnModPhase[k] += (0.28 + k * 0.09) * invSr;
        if (this.fdnModPhase[k] >= 1) this.fdnModPhase[k] -= 1;
        const modOff = 8 + Math.sin(this.fdnModPhase[k] * TWO_PI) * 5.5;
        let rPos = this.fdnIdx[k] - (prime - modOff);
        if (rPos < 0) rPos += buf.length;
        const i0 = Math.floor(rPos) % buf.length;
        const i1 = (i0 + 1) % buf.length;
        const frac = rPos - Math.floor(rPos);
        const raw = buf[i0] * (1 - frac) + buf[i1] * frac;
        // High-frequency damping
        this.fdnLp[k] += (raw - this.fdnLp[k]) * revDampAlpha;
        this.fdnTemp[k] = this.fdnLp[k];
      }

      // Fast 8x8 Hadamard orthogonal mixing matrix (scaled by 1/sqrt(8) = 0.35355)
      const t0 = this.fdnTemp[0], t1 = this.fdnTemp[1], t2 = this.fdnTemp[2], t3 = this.fdnTemp[3];
      const t4 = this.fdnTemp[4], t5 = this.fdnTemp[5], t6 = this.fdnTemp[6], t7 = this.fdnTemp[7];
      const a0 = t0 + t1, a1 = t0 - t1, a2 = t2 + t3, a3 = t2 - t3;
      const a4 = t4 + t5, a5 = t4 - t5, a6 = t6 + t7, a7 = t6 - t7;
      const b0 = a0 + a2, b1 = a1 + a3, b2 = a0 - a2, b3 = a1 - a3;
      const b4 = a4 + a6, b5 = a5 + a7, b6 = a4 - a6, b7 = a5 - a7;
      const hScale = 0.35355339 * revFb;

      // +1 Octave Granular Shimmer Pitch Shifter fed from reverb tail
      const shimAmt = Math.max(0, Math.min(0.85, p.revShimmer + cvTape * 0.25));
      let shimOut = 0;
      if (shimAmt > 0.01) {
        this.shimBuf[this.shimWrite] = (b0 - b4) * 0.2;
        this.shimPhaseA += shimPhaseInc; if (this.shimPhaseA >= 1) this.shimPhaseA -= 1;
        this.shimPhaseB += shimPhaseInc; if (this.shimPhaseB >= 1) this.shimPhaseB -= 1;

        // Reading backwards relative to write at +1x speed (so net +2x speed = +1 octave up!)
        const dA = (1 - this.shimPhaseA) * shimWindowSamp;
        const dB = (1 - this.shimPhaseB) * shimWindowSamp;
        const rA = (this.shimWrite - Math.floor(dA)) & SHIMMER_MASK;
        const rB = (this.shimWrite - Math.floor(dB)) & SHIMMER_MASK;
        const wA = 0.5 - 0.5 * Math.cos(TWO_PI * this.shimPhaseA);
        const wB = 0.5 - 0.5 * Math.cos(TWO_PI * this.shimPhaseB);
        const rawShim = (this.shimBuf[rA] * wA + this.shimBuf[rB] * wB) * 0.9;
        this.shimLp += (rawShim - this.shimLp) * 0.32;
        shimOut = this.shimLp * shimAmt * 0.42;
        this.shimWrite = (this.shimWrite + 1) & SHIMMER_MASK;
      }

      const mixed = [
        (b0 + b4) * hScale + revInL * 0.35 + shimOut,
        (b1 + b5) * hScale + revInR * 0.35 - shimOut,
        (b2 + b6) * hScale + revInL * 0.32 + shimOut * 0.7,
        (b3 + b7) * hScale + revInR * 0.32 - shimOut * 0.7,
        (b0 - b4) * hScale + revInL * 0.30,
        (b1 - b5) * hScale + revInR * 0.30,
        (b2 - b6) * hScale - revInL * 0.28,
        (b3 - b7) * hScale - revInR * 0.28,
      ];

      for (let k = 0; k < FDN_LINES; k++) {
        const buf = this.fdnBufs[k];
        buf[this.fdnIdx[k]] = fastTanh(mixed[k]);
        this.fdnIdx[k]++;
        if (this.fdnIdx[k] >= buf.length) this.fdnIdx[k] = 0;
      }

      const revOutL = (t0 + t2 + t4 - t6) * 0.32 * p.revReturn;
      const revOutR = (t1 + t3 - t5 + t7) * 0.32 * p.revReturn;

      // --- SEND B: Tempo-Synced Stereo Tape / BBD Ping-Pong Delay ---
      const bpmNorm = hasClock ? (inClock[2][i] || 0.8) : 0.8;
      const targetDly = Math.max(1200, Math.min(DELAY_MAX - 512, (sampleRate * 60 / (bpmNorm * 120)) * p.dlyDiv));
      this.smoothDlySamp += (targetDly - this.smoothDlySamp) * 0.0008;

      this.dlyWobPhase += 0.68 * invSr;
      if (this.dlyWobPhase >= 1) this.dlyWobPhase -= 1;
      const dlyMod = Math.sin(this.dlyWobPhase * TWO_PI) * p.dlyWobble * 95;

      const dSampL = Math.max(64, this.smoothDlySamp + dlyMod);
      const dSampR = Math.max(64, this.smoothDlySamp * 0.6667 - dlyMod * 0.8); // dotted ping-pong spread

      let rDL = this.dlyWrite - dSampL; if (rDL < 0) rDL += DELAY_MAX;
      let rDR = this.dlyWrite - dSampR; if (rDR < 0) rDR += DELAY_MAX;
      const iDL0 = Math.floor(rDL) % DELAY_MAX;
      const iDR0 = Math.floor(rDR) % DELAY_MAX;
      const fDL = rDL - Math.floor(rDL);
      const fDR = rDR - Math.floor(rDR);

      let tapL = this.dlyBufL[iDL0] * (1 - fDL) + this.dlyBufL[(iDL0 + 1) % DELAY_MAX] * fDL;
      let tapR = this.dlyBufR[iDR0] * (1 - fDR) + this.dlyBufR[(iDR0 + 1) % DELAY_MAX] * fDR;

      // Warm tape bandpass filter in feedback path
      this.dlyLpL += (tapL - this.dlyLpL) * dlyLpAlpha;
      this.dlyLpR += (tapR - this.dlyLpR) * dlyLpAlpha;
      this.dlyHpL = 0.985 * (this.dlyHpL + this.dlyLpL - this.dlyPrevL);
      this.dlyHpR = 0.985 * (this.dlyHpR + this.dlyLpR - this.dlyPrevR);
      this.dlyPrevL = this.dlyLpL;
      this.dlyPrevR = this.dlyLpR;

      const dlyInL = sL * p.synthDly + mL * p.modDly + (hasDrumDly ? inDrumDly[0][i] * p.drumDly : 0);
      const dlyInR = sR * p.synthDly + mR * p.modDly + (hasDrumDly ? inDrumDly[1][i] * p.drumDly : 0);

      // Cross-feedback ping-pong with warm tape saturation
      this.dlyBufL[this.dlyWrite] = fastTanh(dlyInL + this.dlyHpR * p.dlyFeedback);
      this.dlyBufR[this.dlyWrite] = fastTanh(dlyInR + this.dlyHpL * p.dlyFeedback);
      this.dlyWrite++;
      if (this.dlyWrite >= DELAY_MAX) this.dlyWrite = 0;

      const dlyOutL = this.dlyHpL * p.dlyReturn;
      const dlyOutR = this.dlyHpR * p.dlyReturn;

      // --- SUM MIX BUS ---
      let mixL = sL + mL + dL + revOutL + dlyOutL;
      let mixR = sR + mR + dR + revOutR + dlyOutR;

      // Smart Stereo Width with Mono Sub-Bass Preservation (<120Hz)
      this.bassLpL += (mixL - this.bassLpL) * bassAlpha;
      this.bassLpR += (mixR - this.bassLpR) * bassAlpha;
      const bassMono = (this.bassLpL + this.bassLpR) * 0.5;
      const hiL = mixL - this.bassLpL;
      const hiR = mixR - this.bassLpR;
      const hiMid = (hiL + hiR) * 0.5;
      const hiSide = (hiL - hiR) * 0.5 * p.stereoWidth;
      mixL = bassMono + hiMid + hiSide;
      mixR = bassMono + hiMid - hiSide;

      // --- MASTER LO-FI TAPE DECK ---
      // 1. Wow & Flutter modulated delay
      const effWob = Math.max(0, Math.min(1, p.tapeWobble + cvTape * 0.35));
      if (effWob > 0.005) {
        this.wowPhase += 0.52 * invSr; if (this.wowPhase >= 1) this.wowPhase -= 1;
        this.flutterPhase += 5.9 * invSr; if (this.flutterPhase >= 1) this.flutterPhase -= 1;
        const wobSamp = 260 + (Math.sin(this.wowPhase * TWO_PI) * 145 + Math.sin(this.flutterPhase * TWO_PI) * 18) * effWob;
        this.tapeBufL[this.tapeWrite] = mixL;
        this.tapeBufR[this.tapeWrite] = mixR;
        const rT = this.tapeWrite - wobSamp;
        const iT0 = Math.floor(rT) & TAPE_MASK;
        const fT = rT - Math.floor(rT);
        mixL = this.tapeBufL[iT0] * (1 - fT) + this.tapeBufL[(iT0 + 1) & TAPE_MASK] * fT;
        mixR = this.tapeBufR[iT0] * (1 - fT) + this.tapeBufR[(iT0 + 1) & TAPE_MASK] * fT;
        this.tapeWrite = (this.tapeWrite + 1) & TAPE_MASK;
      }

      // 2. Lo-Fi Sample-Rate / Bit-Depth character (dialable from 0 = pristine hi-fi)
      if (p.lofiCrush > 0.02) {
        const holdPeriod = 1 + Math.floor(p.lofiCrush * 10);
        if (this.crushCounter <= 0) {
          const steps = Math.pow(2, 14 - p.lofiCrush * 9);
          this.crushHoldL = Math.round(mixL * steps) / steps;
          this.crushHoldR = Math.round(mixR * steps) / steps;
          this.crushCounter = holdPeriod;
        }
        this.crushCounter--;
        mixL = mixL * (1 - p.lofiCrush * 0.7) + this.crushHoldL * (p.lofiCrush * 0.7);
        mixR = mixR * (1 - p.lofiCrush * 0.7) + this.crushHoldR * (p.lofiCrush * 0.7);
      }

      // 3. Subtle Vinyl / Analog Tape Noise Floor + occasional soft dust tick
      if (p.tapeNoise > 0.002) {
        const nL = this._rand();
        const nR = this._rand();
        this.hissLpL += (nL - this.hissLpL) * 0.25;
        this.hissLpR += (nR - this.hissLpR) * 0.25;
        const crackle = (Math.abs(nL) > 0.9994) ? nR * 0.14 : 0;
        const bed = p.tapeNoise * 0.018;
        mixL += (this.hissLpL * bed + crackle * p.tapeNoise);
        mixR += (this.hissLpR * bed + crackle * p.tapeNoise);
      }

      // 4. Warm Asymmetric Tape Saturation
      if (p.tapeDrive > 0.01) {
        const satL = fastTanh((mixL + 0.04 * p.tapeDrive) * tapeDriveGain) - fastTanh(0.04 * p.tapeDrive);
        const satR = fastTanh((mixR + 0.04 * p.tapeDrive) * tapeDriveGain) - fastTanh(0.04 * p.tapeDrive);
        mixL = satL / (1 + p.tapeDrive * 0.45);
        mixR = satR / (1 + p.tapeDrive * 0.45);
      }

      // 5. Master Bus Glue Compressor & Brickwall True-Peak Limiter (-0.5dB ceiling)
      mixL *= p.masterGain;
      mixR *= p.masterGain;
      const peak = Math.max(Math.abs(mixL), Math.abs(mixR));
      const compCoeff = peak > this.compEnv ? 0.008 : 0.00025;
      this.compEnv += (peak - this.compEnv) * compCoeff;
      const glueGain = this.compEnv > 0.55 ? (0.55 + (this.compEnv - 0.55) * 0.45) / this.compEnv : 1.0;

      mixL *= glueGain;
      mixR *= glueGain;

      const postPeak = Math.max(Math.abs(mixL), Math.abs(mixR));
      const ceiling = 0.94;
      const targetLim = postPeak > ceiling ? (ceiling / postPeak) : 1.0;
      const limCoeff = targetLim < this.limGain ? 0.45 : 0.0012;
      this.limGain += (targetLim - this.limGain) * limCoeff;

      const finalL = fastTanh(mixL * this.limGain);
      const finalR = fastTanh(mixR * this.limGain);
      outL[i] = finalL;
      outR[i] = finalR;

      peakML = Math.max(peakML, Math.abs(finalL));
      peakMR = Math.max(peakMR, Math.abs(finalR));

      // Capture stereo master for lossless WAV recording
      if (this.recording) {
        this.recChunkL[this.recPos] = finalL;
        this.recChunkR[this.recPos] = finalR;
        this.recPos++;
        if (this.recPos >= this.recChunkL.length) {
          this.port.postMessage({
            type: 'recChunk',
            left: this.recChunkL.slice(),
            right: this.recChunkR.slice(),
          });
          this.recPos = 0;
        }
      }
    }

    this.vu.synth = Math.min(1, peakS * 0.7);
    this.vu.mod   = Math.min(1, peakM * 0.7);
    this.vu.drum  = Math.min(1, peakD * 0.7);
    this.vu.masterL = Math.min(1, peakML);
    this.vu.masterR = Math.min(1, peakMR);
    this.vu.gr = Math.min(1, 1 - this.limGain);

    this.meterCounter++;
    if (this.meterCounter >= 10) {
      this.meterCounter = 0;
      this.port.postMessage({ type: 'vu', vu: { ...this.vu } });
    }

    return true;
  }
}

registerProcessor('fx-master-processor', FxMasterProcessor);
