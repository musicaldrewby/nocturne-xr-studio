/**
 * Nocturne XR Studio — "Kinetix" 8-Channel Hybrid Drum Machine & Elektron Sequencer
 *
 * Inputs:
 *   input[0] (4 ch): Master Clock bus
 *   input[1] (4 ch): Modular CV bus (ch2 modulates global drum filter)
 * Outputs:
 *   output[0] (2 ch): Stereo Dry Drum Mix
 *   output[1] (2 ch): Stereo Reverb Send
 *   output[2] (2 ch): Stereo Delay Send
 *   output[3] (1 ch): Kick Sidechain Trigger Envelope
 */

const NUM_TRACKS = 8;
const MAX_ACTIVE_HITS = 24;

function fastTanh(x) {
  if (x > 3) return 1;
  if (x < -3) return -1;
  const x2 = x * x;
  return (x * (27 + x2)) / (27 + 9 * x2);
}

class DrumProcessor extends AudioWorkletProcessor {
  constructor() {
    super();

    this.global = {
      level: 0.85,
      drive: 0.18,
      tone: 0.0, // -1 (warm lo-fi dark) .. +1 (bright crisp)
      enabled: 1,
    };

    // 8 tracks with Elektron-style polymetric lengths, per-channel sound shaping & sends
    this.tracks = [];
    const defaultPan = [0, 0.04, -0.14, 0.24, 0.28, -0.26, -0.18, 0.34];
    const defaultRev = [0.04, 0.36, 0.42, 0.12, 0.24, 0.3, 0.22, 0.48];
    const defaultDly = [0.0, 0.12, 0.2, 0.08, 0.16, 0.22, 0.32, 0.38];

    for (let t = 0; t < NUM_TRACKS; t++) {
      const steps = new Array(16);
      for (let s = 0; s < 16; s++) {
        steps[s] = { active: false, velocity: 0.85, prob: 1.0, ratchet: 1, pitchLock: 0 };
      }
      this.tracks.push({
        index: t,
        sample: new Float32Array(256),
        length: 16,      // polymetric length 1..16
        stepCursor: 0,
        mute: false,
        level: t === 0 ? 0.95 : t === 1 ? 0.82 : 0.72,
        pitch: 0,        // semitones -12..+12
        decay: 1.0,      // 0.15..1.5
        filter: 0.0,     // -1 LP .. +1 HP
        pan: defaultPan[t],
        revSend: defaultRev[t],
        dlySend: defaultDly[t],
        steps,
      });
    }

    // Active playback voices (zero allocation)
    this.hits = [];
    for (let i = 0; i < MAX_ACTIVE_HITS; i++) {
      this.hits.push({
        active: false,
        trackIdx: 0,
        pos: 0,
        rate: 1,
        vel: 1,
        env: 1,
        decayCoeff: 0.9999,
        lpState: 0,
        hpState: 0,
        prevSample: 0,
        delaySamples: 0, // for ratchets
      });
    }

    this.sidechainEnv = 0;
    this.rngState = 987654321;
    this.globalLpL = 0;
    this.globalLpR = 0;
    this.wasRunning = false;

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

  _handleMessage(msg) {
    if (!msg) return;
    switch (msg.type) {
      case 'loadKit':
        if (Array.isArray(msg.samples)) {
          for (let t = 0; t < NUM_TRACKS; t++) {
            if (msg.samples[t]) this.tracks[t].sample = msg.samples[t];
          }
        }
        break;
      case 'loadSample':
        if (msg.track >= 0 && msg.track < NUM_TRACKS && msg.sample) {
          this.tracks[msg.track].sample = msg.sample;
        }
        break;
      case 'globalParam':
        if (msg.key in this.global) this.global[msg.key] = msg.value;
        break;
      case 'trackParam': {
        const tr = this.tracks[msg.track];
        if (tr && msg.key in tr) tr[msg.key] = msg.value;
        break;
      }
      case 'setPattern':
        if (Array.isArray(msg.tracks)) {
          for (let t = 0; t < NUM_TRACKS; t++) {
            const src = msg.tracks[t];
            if (!src) continue;
            const tr = this.tracks[t];
            if (typeof src.length === 'number') tr.length = Math.max(1, Math.min(16, src.length | 0));
            if (typeof src.level === 'number') tr.level = src.level;
            if (typeof src.pitch === 'number') tr.pitch = src.pitch;
            if (typeof src.decay === 'number') tr.decay = src.decay;
            if (typeof src.filter === 'number') tr.filter = src.filter;
            if (typeof src.pan === 'number') tr.pan = src.pan;
            if (typeof src.revSend === 'number') tr.revSend = src.revSend;
            if (typeof src.dlySend === 'number') tr.dlySend = src.dlySend;
            if (typeof src.mute === 'boolean') tr.mute = src.mute;
            if (Array.isArray(src.steps)) {
              for (let s = 0; s < 16; s++) {
                const st = src.steps[s];
                if (st) {
                  tr.steps[s] = {
                    active: !!st.active,
                    velocity: st.velocity ?? 0.85,
                    prob: st.prob ?? 1.0,
                    ratchet: st.ratchet ?? 1,
                    pitchLock: st.pitchLock ?? 0,
                  };
                }
              }
            }
          }
        }
        break;
      case 'setStep': {
        const tr = this.tracks[msg.track];
        if (tr && msg.step >= 0 && msg.step < 16 && msg.data) {
          Object.assign(tr.steps[msg.step], msg.data);
        }
        break;
      }
      case 'triggerPad':
        this._spawnHit(msg.track | 0, msg.velocity ?? 0.9, 0, 0);
        break;
    }
  }

  _spawnHit(trackIdx, velocity, pitchLock, delaySamples) {
    if (trackIdx < 0 || trackIdx >= NUM_TRACKS) return;
    const tr = this.tracks[trackIdx];
    if (!tr.sample || tr.sample.length < 4) return;

    // Choke Open Hat (4) when Closed Hat (3) triggers
    if (trackIdx === 3 && delaySamples === 0) {
      for (let i = 0; i < MAX_ACTIVE_HITS; i++) {
        if (this.hits[i].active && this.hits[i].trackIdx === 4) {
          this.hits[i].decayCoeff = 0.992;
        }
      }
    }

    // Find free hit slot or steal oldest
    let slot = this.hits[0];
    let maxPos = -1;
    for (let i = 0; i < MAX_ACTIVE_HITS; i++) {
      if (!this.hits[i].active) { slot = this.hits[i]; break; }
      if (this.hits[i].pos > maxPos) { maxPos = this.hits[i].pos; slot = this.hits[i]; }
    }

    const totalPitch = tr.pitch + (pitchLock || 0);
    slot.active = true;
    slot.trackIdx = trackIdx;
    slot.pos = 0;
    slot.rate = Math.pow(2, totalPitch / 12);
    slot.vel = Math.max(0.05, Math.min(1.2, velocity));
    slot.env = 1.0;
    slot.lpState = 0;
    slot.hpState = 0;
    slot.prevSample = 0;
    slot.delaySamples = delaySamples | 0;

    // Exponential decay shaping
    const decayTime = tr.decay >= 0.98 ? 4.0 : Math.max(0.035, tr.decay * 0.45);
    slot.decayCoeff = Math.exp(-1 / (decayTime * sampleRate));

    if (trackIdx === 0 && delaySamples === 0) {
      this.sidechainEnv = Math.max(this.sidechainEnv, Math.min(1, velocity));
    }
  }

  _onClockStep(globalStep, bpmNorm) {
    if (!this.global.enabled) return;
    const stepSamples = (sampleRate * 60) / (bpmNorm * 120 * 4);

    for (let t = 0; t < NUM_TRACKS; t++) {
      const tr = this.tracks[t];
      const localStep = globalStep % tr.length;
      tr.stepCursor = localStep;
      if (tr.mute) continue;
      const st = tr.steps[localStep];
      if (!st || !st.active) continue;
      if (st.prob < 0.999 && this._rand() > st.prob) continue;

      const ratchets = Math.max(1, Math.min(4, st.ratchet | 0));
      const subStep = Math.floor(stepSamples / ratchets);
      for (let r = 0; r < ratchets; r++) {
        const vel = st.velocity * (r === 0 ? 1.0 : 0.78);
        this._spawnHit(t, vel, st.pitchLock, r * subStep);
      }
    }
  }

  process(inputs, outputs) {
    const outDry = outputs[0];
    const outRev = outputs[1];
    const outDly = outputs[2];
    const outSc = outputs[3];
    if (!outDry || outDry.length < 2) return true;

    const dryL = outDry[0], dryR = outDry[1];
    const revL = outRev && outRev[0], revR = outRev && outRev[1];
    const dlyL = outDly && outDly[0], dlyR = outDly && outDly[1];
    const scOut = outSc && outSc[0];
    const frames = dryL.length;

    const clockIn = inputs[0];
    const hasClock = clockIn && clockIn.length >= 4 && clockIn[0].length === frames;
    const cvIn = inputs[1];
    const hasCv = cvIn && cvIn.length >= 4 && cvIn[0].length === frames;

    const scDecay = Math.exp(-1 / (0.21 * sampleRate));
    const driveGain = 1 + this.global.drive * 2.4;
    const gLevel = this.global.level;

    for (let i = 0; i < frames; i++) {
      if (hasClock) {
        const trig = clockIn[0][i];
        const running = clockIn[3][i];
        if (running > 0.5) {
          this.wasRunning = true;
          if (trig > 0.5) {
            this._onClockStep((trig | 0) - 1, clockIn[2][i] || 1);
          }
        } else if (this.wasRunning) {
          this.wasRunning = false;
        }
      }

      const cvFilter = hasCv ? cvIn[2][i] * 0.65 : 0;

      let dL = 0, dR = 0;
      let rL = 0, rR = 0;
      let dlL = 0, dlR = 0;

      for (let hIdx = 0; hIdx < MAX_ACTIVE_HITS; hIdx++) {
        const h = this.hits[hIdx];
        if (!h.active) continue;
        if (h.delaySamples > 0) {
          h.delaySamples--;
          if (h.delaySamples === 0 && h.trackIdx === 0) {
            this.sidechainEnv = Math.max(this.sidechainEnv, h.vel);
          }
          continue;
        }

        const tr = this.tracks[h.trackIdx];
        const buf = tr.sample;
        const idx0 = Math.floor(h.pos);
        if (idx0 >= buf.length - 1) {
          h.active = false;
          continue;
        }
        const frac = h.pos - idx0;
        let s = (buf[idx0] * (1 - frac) + buf[idx0 + 1] * frac) * h.vel * h.env;

        // Per-channel LP / HP tilt filter + modular CV
        const filtVal = Math.max(-0.95, Math.min(0.95, tr.filter + (h.trackIdx > 0 ? cvFilter : 0)));
        if (filtVal < -0.02) {
          const alpha = Math.pow(0.02, -filtVal);
          h.lpState += (s - h.lpState) * Math.max(0.03, alpha);
          s = h.lpState;
        } else if (filtVal > 0.02) {
          const alpha = 0.85 - filtVal * 0.55;
          h.hpState = alpha * (h.hpState + s - h.prevSample);
          h.prevSample = s;
          s = h.hpState;
        }

        const chSig = s * tr.level;
        // Kick stays rock-solid mono; others pan smoothly
        const pan = h.trackIdx === 0 ? 0.5 : (tr.pan * 0.5 + 0.5);
        const pL = Math.cos(pan * Math.PI * 0.5);
        const pR = Math.sin(pan * Math.PI * 0.5);

        dL += chSig * pL;
        dR += chSig * pR;
        if (tr.revSend > 0.005) {
          rL += chSig * pL * tr.revSend;
          rR += chSig * pR * tr.revSend;
        }
        if (tr.dlySend > 0.005) {
          dlL += chSig * pL * tr.dlySend;
          dlR += chSig * pR * tr.dlySend;
        }

        h.pos += h.rate;
        h.env *= h.decayCoeff;
        if (h.env < 0.0004) h.active = false;
      }

      // Global lo-fi tone & analog saturation
      let outSampleL = fastTanh(dL * driveGain) * gLevel;
      let outSampleR = fastTanh(dR * driveGain) * gLevel;
      if (this.global.tone < -0.02) {
        const a = Math.max(0.08, 1 + this.global.tone * 0.88);
        this.globalLpL += (outSampleL - this.globalLpL) * a;
        this.globalLpR += (outSampleR - this.globalLpR) * a;
        outSampleL = this.globalLpL;
        outSampleR = this.globalLpR;
      }

      dryL[i] = outSampleL;
      dryR[i] = outSampleR;
      if (revL && revR) { revL[i] = rL * gLevel; revR[i] = rR * gLevel; }
      if (dlyL && dlyR) { dlyL[i] = dlL * gLevel; dlyR[i] = dlR * gLevel; }

      // Smooth sidechain envelope
      if (scOut) scOut[i] = this.sidechainEnv;
      this.sidechainEnv *= scDecay;
    }

    return true;
  }
}

registerProcessor('drum-processor', DrumProcessor);
