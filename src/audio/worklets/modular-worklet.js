/**
 * Nocturne XR Studio — "Nebula" Semi-Modular & Granular Rack Worklet
 *
 * Inputs:
 *   input[0] (4 ch): Master Clock bus
 *   input[1] (2 ch): Studio live-resample stereo input (for real-time granulation)
 * Outputs:
 *   output[0] (2 ch): Stereo Modular Audio (Granular Cloud + West-Coast FM through SVF Filter)
 *   output[1] (4 ch): Cross-Instrument CV Bus:
 *     ch0 -> Poly Synth Cutoff CV
 *     ch1 -> Poly Synth Pitch / Vibrato CV
 *     ch2 -> Poly Synth PWM & Drum Filter CV
 *     ch3 -> Master Tape Wobble & Reverb Shimmer CV
 */

const TWO_PI = Math.PI * 2;
const MAX_GRAINS = 20;
const RESAMPLE_SEC = 4;

function fastTanh(x) {
  if (x > 3) return 1;
  if (x < -3) return -1;
  const x2 = x * x;
  return (x * (27 + x2)) / (27 + 9 * x2);
}

class ModularProcessor extends AudioWorkletProcessor {
  constructor() {
    super();

    this.p = {
      // Granular Cloud Engine
      grainEnabled: 1,
      grainLevel: 0.55,
      grainPos: 0.35,      // 0..1
      grainSpray: 0.18,    // 0..0.5
      grainSize: 0.24,     // seconds (0.03..0.85)
      grainDensity: 8.0,   // grains/sec (1..24)
      grainPitch: 0,       // semitones (-12..+12)
      grainShimmer: 0.3,   // 0..1 chance of +12st octave grain
      grainSpread: 0.75,   // stereo spread 0..1
      grainFreeze: 0,      // 0: active buffer/live, 1: frozen
      grainLiveMode: 0,    // 0: curated bank buffer, 1: live studio resample buffer

      // West-Coast FM / Wavefolder Voice
      fmEnabled: 1,
      fmLevel: 0.28,
      fmNote: 45,          // base MIDI note (A2)
      fmRatio: 2.0,        // modulator ratio (0.5..8)
      fmIndex: 1.8,        // modulation index (0..8)
      fmFold: 0.35,        // wavefolder drive (0..1)
      fmDecay: 0.55,       // LPG decay seconds (0.05..3.0)
      fmTriggerDiv: 4,     // clock trigger every N 16th steps (0 = drone/manual)

      // Multi-mode SVF Filter (shared modular output tone)
      svfCutoff: 4200,     // 80..14000 Hz
      svfRes: 0.25,        // 0..0.92
      svfMode: 0,          // 0: LP, 1: BP, 2: HP

      // Modulation Sources
      lfo1Rate: 0.22,      // Hz
      lfo1Wave: 0,         // 0: Sine, 1: Tri, 2: Saw, 3: S&H
      lfo2Rate: 1.6,       // Hz
      lfo2Wave: 1,         // 0: Sine, 1: Tri, 2: Saw, 3: S&H
      attenuverter: 0.75,  // global CV depth -1..1
    };

    // Real patch cables: array of { id, from, to, amount }
    this.patches = [];

    // Sample & live resample buffers (4 sec stereo)
    const bufLen = Math.floor(sampleRate * RESAMPLE_SEC);
    this.bufLen = bufLen;
    this.bankL = new Float32Array(bufLen);
    this.bankR = new Float32Array(bufLen);
    this.liveL = new Float32Array(bufLen);
    this.liveR = new Float32Array(bufLen);
    this.liveWrite = 0;

    // Initialize bank with a warm fallback ambient pad so it sounds great immediately
    this._generateFallbackTexture();

    // Grain pool (zero allocation)
    this.grains = [];
    for (let i = 0; i < MAX_GRAINS; i++) {
      this.grains.push({
        active: false,
        readPos: 0,
        rate: 1,
        age: 0,
        length: 4096,
        panL: 0.7,
        panR: 0.7,
        gain: 0.4,
      });
    }
    this.grainSpawnTimer = 0;
    this.grainEnvFollow = 0;

    // FM voice state
    this.fmCarrierPhase = 0;
    this.fmModPhase = 0;
    this.fmEnv = 0;
    this.fmNoteHz = 110;
    this.fmStepCounter = 0;
    this.fmScale = [0, 3, 7, 10, 12, 14, 15, 19]; // Minor 9th ambient scale

    // Modulator states
    this.lfo1Phase = 0;
    this.lfo2Phase = 0.37;
    this.shVal = 0;
    this.shSmooth = 0;
    this.modEnv = 0;
    this.rngState = 133791823;

    // SVF filter states (L & R)
    this.svfLowL = 0; this.svfBandL = 0;
    this.svfLowR = 0; this.svfBandR = 0;

    // Live signal telemetry for glowing 3D patch cables & grain visualizer
    this.srcVals = {
      lfo1: 0, lfo2: 0, envMod: 0, shRand: 0, fmOut: 0, grainEnv: 0,
    };
    this.meterCounter = 0;

    this.port.onmessage = (e) => this._handleMessage(e.data);
  }

  _rand() {
    let x = this.rngState;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rngState = x >>> 0;
    return this.rngState / 4294967296;
  }

  _generateFallbackTexture() {
    const freqs = [110, 164.81, 196.0, 220.0, 261.63, 329.63, 392.0, 493.88];
    const len = this.bufLen;
    for (let i = 0; i < len; i++) {
      const t = i / sampleRate;
      let l = 0, r = 0;
      for (let k = 0; k < freqs.length; k++) {
        const f = freqs[k];
        const env = 0.5 + 0.5 * Math.sin(TWO_PI * (0.15 + k * 0.04) * t + k);
        l += Math.sin(TWO_PI * f * t + k * 0.5) * env * 0.11;
        r += Math.sin(TWO_PI * (f * 1.0025) * t + k * 1.2) * env * 0.11;
      }
      this.bankL[i] = l;
      this.bankR[i] = r;
    }
  }

  _handleMessage(msg) {
    if (!msg) return;
    switch (msg.type) {
      case 'param':
        if (msg.key in this.p) this.p[msg.key] = msg.value;
        break;
      case 'params':
        if (msg.params) {
          for (const k in msg.params) {
            if (k in this.p) this.p[k] = msg.params[k];
          }
        }
        break;
      case 'setPatches':
        this.patches = Array.isArray(msg.patches) ? msg.patches : [];
        break;
      case 'loadTexture':
        if (msg.left && msg.right) {
          const srcL = msg.left;
          const srcR = msg.right;
          const len = this.bufLen;
          for (let i = 0; i < len; i++) {
            this.bankL[i] = srcL[i % srcL.length];
            this.bankR[i] = srcR[i % srcR.length];
          }
        }
        break;
      case 'triggerFm':
        this.fmEnv = 1.0;
        this.modEnv = 1.0;
        if (typeof msg.note === 'number') {
          this.fmNoteHz = 440 * Math.pow(2, (msg.note - 69) / 12);
        }
        break;
      case 'captureSnapshot':
        // Copy live ring buffer into bank and freeze
        this.bankL.set(this.liveL);
        this.bankR.set(this.liveR);
        this.p.grainLiveMode = 0;
        break;
    }
  }

  _evalLfo(wave, phase) {
    if (wave === 0) return Math.sin(phase * TWO_PI);
    if (wave === 1) return 1 - 4 * Math.abs(phase - 0.5);
    if (wave === 2) return 2 * phase - 1;
    return this.shVal;
  }

  _spawnGrain(posMod, pitchMod, sizeMod) {
    let slot = null;
    for (let i = 0; i < MAX_GRAINS; i++) {
      if (!this.grains[i].active) { slot = this.grains[i]; break; }
    }
    if (!slot) return;

    const p = this.p;
    const len = this.bufLen;
    const sizeSec = Math.max(0.03, Math.min(0.9, p.grainSize * Math.pow(2, sizeMod * 1.2)));
    const lengthSamples = Math.floor(sizeSec * sampleRate);

    let normPos = p.grainPos + posMod * 0.35 + (this._rand() - 0.5) * p.grainSpray;
    normPos = ((normPos % 1) + 1) % 1;

    let semi = p.grainPitch + pitchMod * 12;
    if (this._rand() < p.grainShimmer) {
      semi += (this._rand() < 0.75 ? 12 : 7); // Octave or fifth shimmer!
    }
    const rate = Math.pow(2, semi / 12);

    const pan = 0.5 + (this._rand() - 0.5) * p.grainSpread;
    slot.active = true;
    slot.readPos = normPos * len;
    slot.rate = rate;
    slot.age = 0;
    slot.length = Math.max(256, lengthSamples);
    slot.panL = Math.cos(pan * Math.PI * 0.5);
    slot.panR = Math.sin(pan * Math.PI * 0.5);
    slot.gain = 0.36;
  }

  process(inputs, outputs) {
    const audioOut = outputs[0];
    const cvOut = outputs[1];
    if (!audioOut || audioOut.length < 2) return true;

    const outL = audioOut[0];
    const outR = audioOut[1];
    const frames = outL.length;

    const hasCvOut = cvOut && cvOut.length >= 4;
    const clockIn = inputs[0];
    const hasClock = clockIn && clockIn.length >= 4 && clockIn[0].length === frames;
    const liveIn = inputs[1];
    const hasLive = liveIn && liveIn.length >= 2 && liveIn[0].length === frames;

    const invSr = 1 / sampleRate;
    const p = this.p;
    const len = this.bufLen;

    const lfo1Inc = p.lfo1Rate * invSr;
    const lfo2Inc = p.lfo2Rate * invSr;
    const fmDecayCoeff = Math.exp(-invSr / Math.max(0.04, p.fmDecay));
    const modEnvDecay = Math.exp(-invSr / 0.45);
    const grainInterval = sampleRate / Math.max(1, p.grainDensity);
    const srcL = p.grainLiveMode ? this.liveL : this.bankL;
    const srcR = p.grainLiveMode ? this.liveR : this.bankR;

    const patches = this.patches;
    const numPatches = patches.length;
    const atten = p.attenuverter;

    for (let i = 0; i < frames; i++) {
      // Record live studio feed into resample ring buffer when not frozen
      if (hasLive && !p.grainFreeze) {
        this.liveL[this.liveWrite] = liveIn[0][i];
        this.liveR[this.liveWrite] = liveIn[1][i];
        this.liveWrite++;
        if (this.liveWrite >= len) this.liveWrite = 0;
      }

      // Clock triggers for Sample & Hold and West-Coast FM Euclidean/Div voice
      if (hasClock) {
        const trig = clockIn[0][i];
        const running = clockIn[3][i];
        if (running > 0.5 && trig > 0.5) {
          const step = (trig | 0) - 1;
          // Update S&H on every 8th note (even 16th steps)
          if ((step & 1) === 0) {
            this.shVal = this._rand() * 2 - 1;
          }
          // Trigger FM voice on clock division
          const div = p.fmTriggerDiv | 0;
          if (div > 0 && (step % div) === 0 && p.fmEnabled) {
            this.fmEnv = 0.85 + this._rand() * 0.15;
            this.modEnv = 1.0;
            const scaleNote = this.fmScale[(this.fmStepCounter++) % this.fmScale.length];
            const midi = p.fmNote + scaleNote;
            this.fmNoteHz = 440 * Math.pow(2, (midi - 69) / 12);
          }
        }
      }

      // Advance LFOs & envelopes
      this.lfo1Phase += lfo1Inc; if (this.lfo1Phase >= 1) this.lfo1Phase -= 1;
      this.lfo2Phase += lfo2Inc; if (this.lfo2Phase >= 1) this.lfo2Phase -= 1;
      const vLfo1 = this._evalLfo(p.lfo1Wave | 0, this.lfo1Phase);
      const vLfo2 = this._evalLfo(p.lfo2Wave | 0, this.lfo2Phase);
      this.shSmooth += (this.shVal - this.shSmooth) * 0.012;
      this.modEnv *= modEnvDecay;

      // Collect modulation destinations via active patch cables
      let mGrainPos = 0, mGrainPitch = 0, mGrainSize = 0;
      let mFmIndex = 0, mFmPitch = 0, mSvfCut = 0;
      let cvSynthCut = 0, cvSynthPitch = 0, cvPwmDrum = 0, cvTapeFx = 0;

      // West-Coast FM + Wavefolder Voice (evaluated first so it can also act as audio-rate patch source)
      let fmSample = 0;
      if (p.fmEnabled) {
        const activeEnv = (p.fmTriggerDiv | 0) === 0 ? 0.65 : this.fmEnv;
        this.fmEnv *= fmDecayCoeff;
        if (activeEnv > 0.0005) {
          const fmFreq = this.fmNoteHz * Math.pow(2, (mFmPitch * 7) / 12);
          this.fmModPhase += fmFreq * p.fmRatio * invSr;
          if (this.fmModPhase >= 1) this.fmModPhase -= 1;
          const modSig = Math.sin(this.fmModPhase * TWO_PI);

          this.fmCarrierPhase += fmFreq * invSr;
          if (this.fmCarrierPhase >= 1) this.fmCarrierPhase -= 1;
          const idx = Math.max(0, p.fmIndex * activeEnv + mFmIndex * 2.5);
          let raw = Math.sin(this.fmCarrierPhase * TWO_PI + modSig * idx);
          // Sinusoidal West-Coast wavefolder
          if (p.fmFold > 0.01) {
            const foldGain = 1 + p.fmFold * 4.5 * activeEnv;
            raw = Math.sin(raw * foldGain * Math.PI * 0.5);
          }
          fmSample = raw * activeEnv * p.fmLevel * 0.65;
        }
      }

      this.srcVals.lfo1 = vLfo1;
      this.srcVals.lfo2 = vLfo2;
      this.srcVals.envMod = this.modEnv;
      this.srcVals.shRand = this.shSmooth;
      this.srcVals.fmOut = fmSample * 2.0;
      this.srcVals.grainEnv = this.grainEnvFollow;

      for (let k = 0; k < numPatches; k++) {
        const patch = patches[k];
        const sVal = (this.srcVals[patch.from] || 0) * (patch.amount ?? 1) * atten;
        switch (patch.to) {
          case 'grainPos':      mGrainPos += sVal; break;
          case 'grainPitch':    mGrainPitch += sVal; break;
          case 'grainSize':     mGrainSize += sVal; break;
          case 'fmIndex':       mFmIndex += sVal; break;
          case 'fmPitch':       mFmPitch += sVal; break;
          case 'svfCutoff':     mSvfCut += sVal; break;
          case 'synthCutoff':   cvSynthCut += sVal; break;
          case 'synthPitch':    cvSynthPitch += sVal; break;
          case 'synthPwm':
          case 'drumFilter':    cvPwmDrum += sVal; break;
          case 'tapeWobble':
          case 'reverbShimmer': cvTapeFx += sVal; break;
        }
      }

      // Granular Cloud Engine
      let gL = 0, gR = 0;
      if (p.grainEnabled) {
        this.grainSpawnTimer -= 1;
        if (this.grainSpawnTimer <= 0) {
          this._spawnGrain(mGrainPos, mGrainPitch, mGrainSize);
          this.grainSpawnTimer = grainInterval * (0.7 + this._rand() * 0.6);
        }

        for (let gIdx = 0; gIdx < MAX_GRAINS; gIdx++) {
          const g = this.grains[gIdx];
          if (!g.active) continue;
          const normAge = g.age / g.length;
          // Smooth Hann window
          const win = 0.5 - 0.5 * Math.cos(TWO_PI * normAge);

          const pos = g.readPos;
          const idx0 = Math.floor(pos) % len;
          const idx1 = (idx0 + 1) % len;
          const frac = pos - Math.floor(pos);

          const sL = srcL[idx0] * (1 - frac) + srcL[idx1] * frac;
          const sR = srcR[idx0] * (1 - frac) + srcR[idx1] * frac;

          const wGain = win * g.gain;
          gL += sL * wGain * g.panL;
          gR += sR * wGain * g.panR;

          g.readPos += g.rate;
          if (g.readPos >= len) g.readPos -= len;
          g.age++;
          if (g.age >= g.length) g.active = false;
        }
        gL *= p.grainLevel;
        gR *= p.grainLevel;
      }

      const gMag = Math.abs(gL) + Math.abs(gR);
      this.grainEnvFollow += (Math.min(1, gMag * 1.4) - this.grainEnvFollow) * 0.002;

      // Combine Granular + FM into stereo Multi-Mode SVF Filter
      const inL = gL + fmSample * 0.88;
      const inR = gR + fmSample * 0.92;

      const cutHz = Math.max(70, Math.min(sampleRate * 0.4, p.svfCutoff * Math.pow(2, mSvfCut * 3.0)));
      const f = Math.min(0.85, 2 * Math.sin(Math.PI * cutHz * invSr));
      const q = Math.max(0.08, 1 - p.svfRes * 0.92);

      // Chamberlin SVF (L)
      const hpL = inL - this.svfLowL - q * this.svfBandL;
      this.svfBandL += f * hpL;
      this.svfLowL += f * this.svfBandL;

      // Chamberlin SVF (R)
      const hpR = inR - this.svfLowR - q * this.svfBandR;
      this.svfBandR += f * hpR;
      this.svfLowR += f * this.svfBandR;

      const mode = p.svfMode | 0;
      const filtL = mode === 0 ? this.svfLowL : mode === 1 ? this.svfBandL : hpL;
      const filtR = mode === 0 ? this.svfLowR : mode === 1 ? this.svfBandR : hpR;

      outL[i] = fastTanh(filtL);
      outR[i] = fastTanh(filtR);

      if (hasCvOut) {
        cvOut[0][i] = cvSynthCut;
        cvOut[1][i] = cvSynthPitch;
        cvOut[2][i] = cvPwmDrum;
        cvOut[3][i] = cvTapeFx;
      }
    }

    this.meterCounter++;
    if (this.meterCounter >= 12) {
      this.meterCounter = 0;
      let activeGrains = 0;
      for (let gIdx = 0; gIdx < MAX_GRAINS; gIdx++) {
        if (this.grains[gIdx].active) activeGrains++;
      }
      this.port.postMessage({
        type: 'telemetry',
        signals: { ...this.srcVals },
        activeGrains,
      });
    }

    return true;
  }
}

registerProcessor('modular-processor', ModularProcessor);
