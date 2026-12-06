/**
 * Nocturne XR Studio — "Juno-V" 8-Voice Analog Poly Synth Worklet
 *
 * Features:
 *  - 8 voices with PolyBLEP anti-aliased Osc 1 & Osc 2 (Saw, Pulse w/ PWM, Triangle)
 *  - Sub-oscillator (-1 / -2 oct) + pink-shaped analog noise
 *  - Per-voice organic analog pitch & filter drift (authentic vintage width)
 *  - Zero-Delay Feedback (ZDF) 4-pole ladder filter with tanh drive & bass comp
 *  - Dual exponential ADSR envelopes (Filter + Amp)
 *  - Built-in lush stereo BBD-style Analog Chorus (Off / I / II / Lush)
 *  - Built-in sample-accurate Poly Arp / Chord Sequencer synced to clock bus
 *  - Audio-rate CV modulation inputs from Modular Rack (Cutoff, Pitch, PWM, Amp)
 */

const NUM_VOICES = 8;
const TWO_PI = Math.PI * 2;
const CHORUS_BUF_LEN = 2048;
const CHORUS_MASK = CHORUS_BUF_LEN - 1;

// Scale intervals for built-in musical sequencer & arp
const MIDI_TO_HZ = new Float32Array(128);
for (let m = 0; m < 128; m++) {
  MIDI_TO_HZ[m] = 440 * Math.pow(2, (m - 69) / 12);
}

function fastTanh(x) {
  if (x > 3) return 1;
  if (x < -3) return -1;
  const x2 = x * x;
  return (x * (27 + x2)) / (27 + 9 * x2);
}

function polyBlep(t, dt) {
  if (t < dt) {
    const x = t / dt;
    return x + x - x * x - 1;
  }
  if (t > 1 - dt) {
    const x = (t - 1) / dt;
    return x * x + x + x + 1;
  }
  return 0;
}

class PolySynthProcessor extends AudioWorkletProcessor {
  constructor() {
    super();

    // Synth parameters
    this.p = {
      osc1Wave: 0,      // 0: Saw, 1: Pulse, 2: Tri
      osc1Oct: 0,       // -1, 0, +1
      osc2Wave: 1,      // 0: Saw, 1: Pulse, 2: Tri
      osc2Semi: 0,      // -12..+12
      osc2Detune: 9,    // cents
      oscMix: 0.48,     // 0=osc1, 1=osc2
      pwm: 0.5,         // 0.1..0.9
      subLevel: 0.35,   // 0..1
      noiseLevel: 0.03, // 0..0.5
      analogDrift: 0.35,// 0..1
      cutoff: 2400,     // Hz (60..16000)
      resonance: 0.28,  // 0..0.95
      drive: 0.25,      // 0..1
      envAmt: 0.55,     // -1..1
      keyTrack: 0.5,    // 0..1
      fAttack: 0.04,
      fDecay: 0.65,
      fSustain: 0.35,
      fRelease: 1.4,
      aAttack: 0.03,
      aDecay: 0.5,
      aSustain: 0.72,
      aRelease: 1.6,
      chorusMode: 2,    // 0: Off, 1: I, 2: II, 3: Lush
      lfoRate: 0.45,    // Hz
      lfoPwm: 0.25,     // 0..0.4
      lfoVibrato: 0.04, // semitones
      glide: 0.0,       // 0..0.35s
      pitchBend: 0,     // -2..+2 semitones
      modWheel: 0,      // 0..1
      // Built-in Sequencer / Arp
      seqEnabled: 1,    // 0 or 1
      seqMode: 0,       // 0: Pattern, 1: Arp Up, 2: Arp UpDown, 3: Chord Hold
      seqGate: 0.65,    // 0.15..0.95
      seqOctaves: 2,    // 1..3
      gain: 0.78,
    };

    // 16-step polyphonic synth sequence (each step has notes[], velocity, cutoffLock (-1 = none))
    this.sequence = new Array(16);
    for (let i = 0; i < 16; i++) {
      this.sequence[i] = { active: false, notes: [], velocity: 0.8, cutoffOffset: 0 };
    }

    // Voice pool (zero allocation during process)
    this.voices = [];
    for (let i = 0; i < NUM_VOICES; i++) {
      this.voices.push({
        active: false,
        note: -1,
        fromSeq: false,
        velocity: 0.8,
        age: 0,
        targetFreq: 220,
        currFreq: 220,
        phase1: (i * 0.137) % 1,
        phase2: (i * 0.311) % 1,
        subPhase: (i * 0.219) % 1,
        triInt1: 0,
        triInt2: 0,
        // ZDF 4-pole ladder filter states
        s1: 0, s2: 0, s3: 0, s4: 0,
        // Envelopes: stage 0=idle, 1=attack, 2=decay, 3=sustain, 4=release
        aStage: 0, aEnv: 0,
        fStage: 0, fEnv: 0,
        // Per-voice unique analog drift characteristics
        driftPhase: i * 1.17,
        driftRate: 0.11 + (i % 4) * 0.043,
        fixedDetune: ((i % 2 === 0 ? 1 : -1) * (0.4 + (i * 0.17))) * 0.001, // subtle cents offset
        fixedCutoff: 1 + ((i - 3.5) * 0.012),
        panL: Math.cos((0.35 + (i / (NUM_VOICES - 1)) * 0.3) * Math.PI * 0.5),
        panR: Math.sin((0.35 + (i / (NUM_VOICES - 1)) * 0.3) * Math.PI * 0.5),
        gateSamplesLeft: -1,
        stepCutoffOffset: 0,
      });
    }

    this.heldNotes = [];
    this.sustainPedal = false;
    this.sustainedNotes = new Set();
    this.arpPos = 0;
    this.arpDir = 1;
    this.voiceCounter = 0;

    // Noise generator state (pink-ish filter)
    this.noiseSeed = 2463534242;
    this.pink0 = 0;
    this.pink1 = 0;
    this.pink2 = 0;

    // Internal LFO for PWM/Vibrato
    this.lfoPhase = 0;

    // BBD Stereo Chorus delay buffers
    this.chorusBufL = new Float32Array(CHORUS_BUF_LEN);
    this.chorusBufR = new Float32Array(CHORUS_BUF_LEN);
    this.chorusWrite = 0;
    this.chorusLfo1 = 0;
    this.chorusLfo2 = 0.25;
    this.chorusLpL = 0;
    this.chorusLpR = 0;

    // Scope ring buffer (sent periodically to main thread for OLED oscilloscope)
    this.scopeBuf = new Float32Array(128);
    this.scopeIdx = 0;
    this.scopeCounter = 0;

    // Smoothed cutoff to avoid zipper noise
    this.smoothCutoff = this.p.cutoff;
    this.lastSeqStep = -1;

    this.port.onmessage = (e) => this._handleMessage(e.data);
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
      case 'noteOn':
        this._noteOn(msg.note | 0, msg.velocity ?? 0.85, false, -1, 0);
        if (!this.heldNotes.includes(msg.note | 0)) {
          this.heldNotes.push(msg.note | 0);
          this.heldNotes.sort((a, b) => a - b);
        }
        break;
      case 'noteOff': {
        const n = msg.note | 0;
        const idx = this.heldNotes.indexOf(n);
        if (idx >= 0) this.heldNotes.splice(idx, 1);
        if (this.sustainPedal) {
          this.sustainedNotes.add(n);
        } else {
          this._noteOff(n, false);
        }
        break;
      }
      case 'sustain':
        this.sustainPedal = !!msg.value;
        if (!this.sustainPedal) {
          for (const n of this.sustainedNotes) {
            if (!this.heldNotes.includes(n)) this._noteOff(n, false);
          }
          this.sustainedNotes.clear();
        }
        break;
      case 'allNotesOff':
        this.heldNotes.length = 0;
        this.sustainedNotes.clear();
        for (let i = 0; i < NUM_VOICES; i++) {
          const v = this.voices[i];
          if (v.active && v.aStage !== 4) {
            v.aStage = 4;
            v.fStage = 4;
          }
        }
        break;
      case 'setSequence':
        if (Array.isArray(msg.steps)) {
          for (let i = 0; i < 16; i++) {
            const s = msg.steps[i];
            if (s) {
              this.sequence[i] = {
                active: !!s.active,
                notes: Array.isArray(s.notes) ? s.notes.slice(0, 4) : [],
                velocity: s.velocity ?? 0.8,
                cutoffOffset: s.cutoffOffset ?? 0,
              };
            }
          }
        }
        break;
      case 'setStep':
        if (msg.index >= 0 && msg.index < 16 && msg.step) {
          this.sequence[msg.index] = {
            active: !!msg.step.active,
            notes: Array.isArray(msg.step.notes) ? msg.step.notes.slice(0, 4) : [],
            velocity: msg.step.velocity ?? 0.8,
            cutoffOffset: msg.step.cutoffOffset ?? 0,
          };
        }
        break;
    }
  }

  _allocVoice(note) {
    // 1. Reuse same note if already active
    for (let i = 0; i < NUM_VOICES; i++) {
      if (this.voices[i].active && this.voices[i].note === note) return this.voices[i];
    }
    // 2. Free inactive voice
    for (let i = 0; i < NUM_VOICES; i++) {
      if (!this.voices[i].active) return this.voices[i];
    }
    // 3. Steal quietest releasing voice, else oldest voice
    let steal = this.voices[0];
    let bestScore = Infinity;
    for (let i = 0; i < NUM_VOICES; i++) {
      const v = this.voices[i];
      const score = (v.aStage === 4 ? v.aEnv * 0.1 : 10 + v.aEnv) + v.age * 1e-9;
      if (score < bestScore) {
        bestScore = score;
        steal = v;
      }
    }
    return steal;
  }

  _noteOn(note, velocity, fromSeq, gateSamples, cutoffOffset) {
    if (note < 12 || note > 115) return;
    const v = this._allocVoice(note);
    const freq = MIDI_TO_HZ[note];
    const wasActive = v.active;
    v.active = true;
    v.note = note;
    v.fromSeq = fromSeq;
    v.velocity = Math.max(0.05, Math.min(1, velocity));
    v.age = ++this.voiceCounter;
    v.targetFreq = freq;
    if (!wasActive || this.p.glide <= 0.001) {
      v.currFreq = freq;
    }
    v.aStage = 1;
    v.fStage = 1;
    if (!wasActive) {
      v.s1 = v.s2 = v.s3 = v.s4 = 0;
    }
    v.gateSamplesLeft = gateSamples;
    v.stepCutoffOffset = cutoffOffset || 0;
  }

  _noteOff(note, fromSeqOnly) {
    for (let i = 0; i < NUM_VOICES; i++) {
      const v = this.voices[i];
      if (v.active && v.note === note && (!fromSeqOnly || v.fromSeq)) {
        v.aStage = 4;
        v.fStage = 4;
        v.gateSamplesLeft = -1;
      }
    }
  }

  _triggerSeqStep(step16, bpmNorm) {
    if (!this.p.seqEnabled) return;
    const stepSamples = (sampleRate * 60) / (bpmNorm * 120 * 4);
    const gateSamples = Math.max(256, Math.floor(stepSamples * this.p.seqGate));

    // Arp modes if user is holding notes on MIDI / pads
    if (this.p.seqMode === 1 || this.p.seqMode === 2) {
      if (this.heldNotes.length === 0) return;
      const total = this.heldNotes.length * this.p.seqOctaves;
      if (total <= 0) return;
      if (this.arpPos >= total) this.arpPos = 0;
      const baseIdx = this.arpPos % this.heldNotes.length;
      const oct = Math.floor(this.arpPos / this.heldNotes.length);
      const note = this.heldNotes[baseIdx] + oct * 12;
      this._noteOn(note, 0.85, true, gateSamples, 0);

      if (this.p.seqMode === 1) {
        this.arpPos = (this.arpPos + 1) % total;
      } else {
        if (total > 1) {
          this.arpPos += this.arpDir;
          if (this.arpPos >= total - 1) {
            this.arpPos = total - 1;
            this.arpDir = -1;
          } else if (this.arpPos <= 0) {
            this.arpPos = 0;
            this.arpDir = 1;
          }
        }
      }
      return;
    }

    // Pattern mode (0)
    const st = this.sequence[step16];
    if (!st || !st.active || st.notes.length === 0) return;
    // Longer gate for sustained pads if next step is empty
    let holdSteps = 1;
    for (let k = 1; k < 4; k++) {
      const nextSt = this.sequence[(step16 + k) & 15];
      if (nextSt && !nextSt.active) holdSteps++;
      else break;
    }
    const patternGate = Math.floor(stepSamples * (holdSteps - 0.15) * Math.max(0.35, this.p.seqGate));
    for (let n = 0; n < st.notes.length; n++) {
      this._noteOn(st.notes[n], st.velocity, true, patternGate, st.cutoffOffset);
    }
  }

  _nextNoise() {
    let x = this.noiseSeed;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.noiseSeed = x >>> 0;
    const white = (this.noiseSeed / 2147483648) - 1;
    // Soft pink approximation
    this.pink0 = 0.997 * this.pink0 + white * 0.029;
    this.pink1 = 0.985 * this.pink1 + white * 0.032;
    this.pink2 = 0.950 * this.pink2 + white * 0.048;
    return (this.pink0 + this.pink1 + this.pink2 + white * 0.15) * 1.4;
  }

  _renderOsc(wave, phase, dt, pw) {
    if (wave === 0) {
      // PolyBLEP Saw
      let y = 2 * phase - 1;
      y -= polyBlep(phase, dt);
      return y;
    } else if (wave === 1) {
      // PolyBLEP Pulse with PWM
      let y = phase < pw ? 1 : -1;
      y += polyBlep(phase, dt);
      y -= polyBlep((phase + 1 - pw) % 1, dt);
      return y;
    } else {
      // Clean Triangle
      return phase < 0.5 ? (4 * phase - 1) : (3 - 4 * phase);
    }
  }

  process(inputs, outputs) {
    const out = outputs[0];
    if (!out || out.length < 2) return true;
    const outL = out[0];
    const outR = out[1];
    const frames = outL.length;

    const clockIn = inputs[0];
    const hasClock = clockIn && clockIn.length >= 4 && clockIn[0].length === frames;
    const cvIn = inputs[1];
    const hasCv = cvIn && cvIn.length >= 4 && cvIn[0].length === frames;

    const invSr = 1 / sampleRate;
    const p = this.p;

    // Precompute envelope coefficients
    const aAttCoeff = 1 - Math.exp(-invSr / Math.max(0.002, p.aAttack));
    const aDecCoeff = 1 - Math.exp(-invSr / Math.max(0.005, p.aDecay));
    const aRelCoeff = 1 - Math.exp(-invSr / Math.max(0.01, p.aRelease));

    const fAttCoeff = 1 - Math.exp(-invSr / Math.max(0.002, p.fAttack));
    const fDecCoeff = 1 - Math.exp(-invSr / Math.max(0.005, p.fDecay));
    const fRelCoeff = 1 - Math.exp(-invSr / Math.max(0.01, p.fRelease));

    const glideCoeff = p.glide > 0.001 ? (1 - Math.exp(-invSr / p.glide)) : 1;
    const oct1Mult = Math.pow(2, p.osc1Oct);
    const osc2Ratio = Math.pow(2, (p.osc2Semi + p.osc2Detune * 0.01) / 12);
    const pitchBendRatio = Math.pow(2, p.pitchBend / 12);
    const lfoInc = p.lfoRate * invSr;
    const driveGain = 1 + p.drive * 2.6;
    const resK = p.resonance * 3.85; // 4.0 = self-oscillation threshold
    const mix2 = p.oscMix;
    const mix1 = 1 - mix2;

    // Chorus parameters
    const chorusMode = p.chorusMode | 0;
    const chorusRate1 = chorusMode === 1 ? 0.38 : chorusMode === 2 ? 0.62 : 0.45;
    const chorusRate2 = chorusMode === 3 ? 0.92 : chorusRate1 * 1.13;
    const chorusDepth = chorusMode === 1 ? 0.0022 : chorusMode === 2 ? 0.0038 : 0.0052;
    const chorusMix = chorusMode === 0 ? 0 : chorusMode === 1 ? 0.36 : chorusMode === 2 ? 0.5 : 0.62;
    const chorusBase = 0.0055 * sampleRate;

    for (let i = 0; i < frames; i++) {
      // Check sample-accurate clock trigger
      if (hasClock) {
        const trig = clockIn[0][i];
        const running = clockIn[3][i];
        if (running > 0.5 && trig > 0.5) {
          const step16 = ((trig | 0) - 1) & 15;
          this._triggerSeqStep(step16, clockIn[2][i] || 1);
        } else if (running < 0.5 && this.lastSeqStep !== -1) {
          // Stop any sequencer-held voices when transport stops
          for (let vIdx = 0; vIdx < NUM_VOICES; vIdx++) {
            if (this.voices[vIdx].fromSeq && this.voices[vIdx].aStage !== 4) {
              this.voices[vIdx].aStage = 4;
              this.voices[vIdx].fStage = 4;
            }
          }
          this.lastSeqStep = -1;
        }
        if (running > 0.5) this.lastSeqStep = 1;
      }

      // Smooth cutoff
      this.smoothCutoff += (p.cutoff - this.smoothCutoff) * 0.003;

      // Internal LFO
      this.lfoPhase += lfoInc;
      if (this.lfoPhase >= 1) this.lfoPhase -= 1;
      const lfoVal = Math.sin(this.lfoPhase * TWO_PI);

      // Modular CV inputs
      const cvCut = hasCv ? cvIn[0][i] : 0;
      const cvPitch = hasCv ? cvIn[1][i] : 0;
      const cvPwm = hasCv ? cvIn[2][i] : 0;
      const cvAmp = hasCv ? cvIn[3][i] : 0;

      const pw = Math.max(0.08, Math.min(0.92, p.pwm + lfoVal * p.lfoPwm * 0.35 + cvPwm * 0.3));
      const vibRatio = Math.pow(2, (lfoVal * (p.lfoVibrato + p.modWheel * 0.35) + cvPitch * 2.0) / 12) * pitchBendRatio;
      const noiseSample = p.noiseLevel > 0.001 ? this._nextNoise() * p.noiseLevel : 0;

      let sumL = 0;
      let sumR = 0;

      for (let vIdx = 0; vIdx < NUM_VOICES; vIdx++) {
        const v = this.voices[vIdx];
        if (!v.active) continue;

        // Sequencer gate countdown
        if (v.gateSamplesLeft > 0) {
          v.gateSamplesLeft--;
          if (v.gateSamplesLeft === 0) {
            v.aStage = 4;
            v.fStage = 4;
          }
        }

        // Amp envelope
        if (v.aStage === 1) {
          v.aEnv += (1.05 - v.aEnv) * aAttCoeff;
          if (v.aEnv >= 1.0) { v.aEnv = 1.0; v.aStage = 2; }
        } else if (v.aStage === 2) {
          v.aEnv += (p.aSustain - v.aEnv) * aDecCoeff;
          if (Math.abs(v.aEnv - p.aSustain) < 0.0005) v.aStage = 3;
        } else if (v.aStage === 3) {
          v.aEnv += (p.aSustain - v.aEnv) * 0.01;
        } else if (v.aStage === 4) {
          v.aEnv += (0 - v.aEnv) * aRelCoeff;
          if (v.aEnv < 0.00025) {
            v.aEnv = 0;
            v.active = false;
            v.aStage = 0;
            continue;
          }
        }

        // Filter envelope
        if (v.fStage === 1) {
          v.fEnv += (1.05 - v.fEnv) * fAttCoeff;
          if (v.fEnv >= 1.0) { v.fEnv = 1.0; v.fStage = 2; }
        } else if (v.fStage === 2) {
          v.fEnv += (p.fSustain - v.fEnv) * fDecCoeff;
          if (Math.abs(v.fEnv - p.fSustain) < 0.0005) v.fStage = 3;
        } else if (v.fStage === 3) {
          v.fEnv += (p.fSustain - v.fEnv) * 0.01;
        } else if (v.fStage === 4) {
          v.fEnv += (0 - v.fEnv) * fRelCoeff;
        }

        // Glide & per-voice organic analog drift
        v.currFreq += (v.targetFreq - v.currFreq) * glideCoeff;
        v.driftPhase += v.driftRate * invSr;
        if (v.driftPhase >= 1) v.driftPhase -= 1;
        const drift = 1 + (Math.sin(v.driftPhase * TWO_PI) * 0.0028 + v.fixedDetune) * p.analogDrift;

        const baseFreq = v.currFreq * vibRatio * drift;
        const dt1 = Math.min(0.45, baseFreq * oct1Mult * invSr);
        const dt2 = Math.min(0.45, baseFreq * osc2Ratio * invSr);
        const dtSub = Math.min(0.45, baseFreq * 0.5 * invSr);

        v.phase1 += dt1; if (v.phase1 >= 1) v.phase1 -= 1;
        v.phase2 += dt2; if (v.phase2 >= 1) v.phase2 -= 1;
        v.subPhase += dtSub; if (v.subPhase >= 1) v.subPhase -= 1;

        const o1 = this._renderOsc(p.osc1Wave | 0, v.phase1, dt1, pw);
        const o2 = this._renderOsc(p.osc2Wave | 0, v.phase2, dt2, pw);
        const sub = (v.subPhase < 0.5 ? 0.6 : -0.6) + Math.sin(v.subPhase * TWO_PI) * 0.4;

        let sig = (o1 * mix1 + o2 * mix2 + sub * p.subLevel + noiseSample) * 0.55;

        // ZDF 4-pole Transistor Ladder Filter with drive & resonance bass compensation
        const keyRatio = Math.pow(v.currFreq / 261.63, p.keyTrack);
        const envOct = v.fEnv * p.envAmt * 5.2 + cvCut * 3.5 + v.stepCutoffOffset * 3.0;
        const voiceCut = Math.max(
          45,
          Math.min(sampleRate * 0.42, this.smoothCutoff * keyRatio * v.fixedCutoff * Math.pow(2, envOct))
        );
        const g = Math.tan(Math.PI * voiceCut * invSr);
        const G = g / (1 + g);
        const G2 = G * G;
        const G3 = G2 * G;
        const G4 = G2 * G2;

        // Feedback estimate
        const S = G3 * v.s1 + G2 * v.s2 + G * v.s3 + v.s4;
        const driven = fastTanh(sig * driveGain);
        // Bass compensation (+0.45*resK) prevents ladder low-end thinning
        const u = (driven * (1 + resK * 0.35) - resK * S) / (1 + resK * G4);

        const y1 = fastTanh(u - v.s1) * G + v.s1; v.s1 = y1 + (y1 - v.s1);
        const y2 = (y1 - v.s2) * G + v.s2;        v.s2 = y2 + (y2 - v.s2);
        const y3 = (y2 - v.s3) * G + v.s3;        v.s3 = y3 + (y3 - v.s3);
        const y4 = (y3 - v.s4) * G + v.s4;        v.s4 = y4 + (y4 - v.s4);

        const ampMod = Math.max(0.15, 1 + cvAmp * 0.5);
        const voiceOut = y4 * v.aEnv * v.velocity * ampMod * 0.42;
        sumL += voiceOut * v.panL;
        sumR += voiceOut * v.panR;
      }

      // Analog Stereo BBD Chorus
      let finalL = sumL;
      let finalR = sumR;
      if (chorusMix > 0.001) {
        this.chorusLfo1 += chorusRate1 * invSr; if (this.chorusLfo1 >= 1) this.chorusLfo1 -= 1;
        this.chorusLfo2 += chorusRate2 * invSr; if (this.chorusLfo2 >= 1) this.chorusLfo2 -= 1;

        // Triangle LFOs for authentic Juno BBD sweep
        const tri1 = 1 - 4 * Math.abs(this.chorusLfo1 - 0.5);
        const tri2 = 1 - 4 * Math.abs(this.chorusLfo2 - 0.5);
        const dL = chorusBase + tri1 * chorusDepth * sampleRate;
        const dR = chorusBase - tri1 * chorusDepth * sampleRate * 0.85 + tri2 * chorusDepth * sampleRate * 0.25;

        const w = this.chorusWrite;
        this.chorusBufL[w] = sumL;
        this.chorusBufR[w] = sumR;

        // Linear interpolated delay reads
        const rL = w - dL;
        const iL0 = Math.floor(rL) & CHORUS_MASK;
        const fL = rL - Math.floor(rL);
        let wetL = this.chorusBufL[iL0] * (1 - fL) + this.chorusBufL[(iL0 + 1) & CHORUS_MASK] * fL;

        const rR = w - dR;
        const iR0 = Math.floor(rR) & CHORUS_MASK;
        const fR = rR - Math.floor(rR);
        let wetR = this.chorusBufR[iR0] * (1 - fR) + this.chorusBufR[(iR0 + 1) & CHORUS_MASK] * fR;

        // Subtle warm BBD anti-aliasing low-pass (~9kHz)
        this.chorusLpL += (wetL - this.chorusLpL) * 0.55;
        this.chorusLpR += (wetR - this.chorusLpR) * 0.55;

        finalL = sumL * (1 - chorusMix * 0.35) + this.chorusLpL * chorusMix;
        finalR = sumR * (1 - chorusMix * 0.35) + this.chorusLpR * chorusMix;
        this.chorusWrite = (w + 1) & CHORUS_MASK;
      }

      const gOut = p.gain;
      outL[i] = fastTanh(finalL * gOut);
      outR[i] = fastTanh(finalR * gOut);

      // Capture scope data
      if ((i & 3) === 0) {
        this.scopeBuf[this.scopeIdx] = (outL[i] + outR[i]) * 0.5;
        this.scopeIdx = (this.scopeIdx + 1) & 127;
      }
    }

    this.scopeCounter++;
    if (this.scopeCounter >= 12) {
      this.scopeCounter = 0;
      this.port.postMessage({ type: 'scope', samples: this.scopeBuf.slice() });
    }

    return true;
  }
}

registerProcessor('poly-synth-processor', PolySynthProcessor);
