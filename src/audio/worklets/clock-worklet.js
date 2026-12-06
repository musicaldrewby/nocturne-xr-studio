/**
 * Nocturne XR Studio — Sample-Accurate Master Clock Worklet
 *
 * Outputs a 4-channel audio-rate clock bus so all instruments & FX stay
 * 100% sample-locked with zero main-thread jitter:
 *   ch0: Step trigger pulse (0 normally; equals stepIndex + 1 [1..64] on exact trigger sample)
 *   ch1: Beat phase ramp (0..1 per quarter note, for tempo-synced LFOs & delays)
 *   ch2: Normalized BPM (bpm / 120)
 *   ch3: Transport running (1.0 playing, 0.0 stopped)
 */
class ClockSequencerProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.bpm = 96;
    this.swing = 0.12; // 0..0.5
    this.playing = false;
    this.stepIndex = 0; // 0..63 (4 bars of 16th notes)
    this.samplesUntilNextStep = 0;
    this.beatPhase = 0;
    this.needImmediateTrigger = false;

    this.port.onmessage = (e) => {
      const msg = e.data;
      if (!msg) return;
      switch (msg.type) {
        case 'setBpm':
          this.bpm = Math.max(40, Math.min(200, Number(msg.value) || 96));
          break;
        case 'setSwing':
          this.swing = Math.max(0, Math.min(0.45, Number(msg.value) || 0));
          break;
        case 'play':
          if (!this.playing) {
            this.playing = true;
            this.stepIndex = 0;
            this.beatPhase = 0;
            this.samplesUntilNextStep = 0;
            this.needImmediateTrigger = true;
          }
          break;
        case 'stop':
          this.playing = false;
          this.stepIndex = 0;
          this.beatPhase = 0;
          this.samplesUntilNextStep = 0;
          this.needImmediateTrigger = false;
          this.port.postMessage({ type: 'stopped' });
          break;
        case 'reset':
          this.stepIndex = 0;
          this.beatPhase = 0;
          this.samplesUntilNextStep = 0;
          if (this.playing) this.needImmediateTrigger = true;
          break;
      }
    };
  }

  _stepDurationSamples(stepIdx) {
    const baseStep = (sampleRate * 60) / (this.bpm * 4);
    const swingOffset = baseStep * this.swing * 0.65;
    // Even steps are lengthened, odd steps shortened by the same amount
    return (stepIdx % 2 === 0) ? (baseStep + swingOffset) : Math.max(64, baseStep - swingOffset);
  }

  process(_inputs, outputs) {
    const out = outputs[0];
    if (!out || out.length < 4) return true;
    const chTrig = out[0];
    const chPhase = out[1];
    const chBpm = out[2];
    const chRun = out[3];
    const frames = chTrig.length;

    const bpmNorm = this.bpm / 120;
    const beatInc = (this.bpm / 60) / sampleRate;

    if (!this.playing) {
      for (let i = 0; i < frames; i++) {
        chTrig[i] = 0;
        chPhase[i] = this.beatPhase;
        chBpm[i] = bpmNorm;
        chRun[i] = 0;
      }
      return true;
    }

    for (let i = 0; i < frames; i++) {
      let trigVal = 0;

      if (this.needImmediateTrigger || this.samplesUntilNextStep <= 0) {
        this.needImmediateTrigger = false;
        const firedStep = this.stepIndex;
        trigVal = firedStep + 1; // 1..64
        this.samplesUntilNextStep += this._stepDurationSamples(firedStep);
        this.port.postMessage({
          type: 'step',
          step: firedStep,
          step16: firedStep & 15,
          bar: (firedStep >> 4) & 3,
          beat: (firedStep >> 2) & 3,
        });
        this.stepIndex = (firedStep + 1) & 63;
      }

      chTrig[i] = trigVal;
      chPhase[i] = this.beatPhase;
      chBpm[i] = bpmNorm;
      chRun[i] = 1;

      this.samplesUntilNextStep -= 1;
      this.beatPhase += beatInc;
      if (this.beatPhase >= 1) this.beatPhase -= 1;
    }

    return true;
  }
}

registerProcessor('clock-sequencer-processor', ClockSequencerProcessor);
