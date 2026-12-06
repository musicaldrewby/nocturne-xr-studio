/**
 * Nocturne XR Studio — Core Audio Engine
 *
 * Orchestrates the off-main-thread AudioWorklet DSP graph:
 *   ClockWorklet -> PolySynth / DrumMachine / Modular / FxMaster
 *   Modular CV Bus -> PolySynth / DrumMachine / FxMaster
 *   Live Resample Bus (with 1-block DelayNode cycle breaker) -> Modular Granular
 *   Lossless 16-bit Stereo WAV Recorder & Custom Audio File Importer
 */

import { buildDrumKit, buildGranularTexture } from './sample-bank.js';

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.initialized = false;
    this.clockNode = null;
    this.synthNode = null;
    this.modularNode = null;
    this.drumNode = null;
    this.fxNode = null;
    this.analyser = null;
    this.freqData = null;

    // Telemetry callbacks
    this.onStep = null;
    this.onStopped = null;
    this.onScope = null;
    this.onModularTelemetry = null;
    this.onVu = null;

    // Live WAV Recorder buffers
    this.isRecording = false;
    this.recChunksL = [];
    this.recChunksR = [];
  }

  async init() {
    if (this.initialized) {
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      return;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AudioCtx({ latencyHint: 'interactive' });

    const base = new URL('./worklets/', import.meta.url).href;
    await Promise.all([
      this.ctx.audioWorklet.addModule(base + 'clock-worklet.js'),
      this.ctx.audioWorklet.addModule(base + 'poly-synth-worklet.js'),
      this.ctx.audioWorklet.addModule(base + 'modular-worklet.js'),
      this.ctx.audioWorklet.addModule(base + 'drum-worklet.js'),
      this.ctx.audioWorklet.addModule(base + 'fx-master-worklet.js'),
    ]);

    // 1. Sample-accurate master clock (0 in, 1 out [4 ch])
    this.clockNode = new AudioWorkletNode(this.ctx, 'clock-sequencer-processor', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [4],
    });

    // 2. Juno-V 8-Voice Analog Poly Synth (in0: clock 4ch, in1: modular CV 4ch -> out0: stereo)
    this.synthNode = new AudioWorkletNode(this.ctx, 'poly-synth-processor', {
      numberOfInputs: 2,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      channelCountMode: 'explicit',
      channelInterpretation: 'discrete',
    });

    // 3. Nebula Semi-Modular & Granular Rack (in0: clock 4ch, in1: live resample 2ch -> out0: stereo, out1: CV 4ch)
    this.modularNode = new AudioWorkletNode(this.ctx, 'modular-processor', {
      numberOfInputs: 2,
      numberOfOutputs: 2,
      outputChannelCount: [2, 4],
      channelCountMode: 'explicit',
      channelInterpretation: 'discrete',
    });

    // 4. Kinetix 8-Channel Drum Machine (in0: clock 4ch, in1: CV 4ch -> out0: dry 2ch, out1: rev 2ch, out2: dly 2ch, out3: sc 1ch)
    this.drumNode = new AudioWorkletNode(this.ctx, 'drum-processor', {
      numberOfInputs: 2,
      numberOfOutputs: 4,
      outputChannelCount: [2, 2, 2, 1],
      channelCountMode: 'explicit',
      channelInterpretation: 'discrete',
    });

    // 5. Studio Mixer, Shimmer Reverb, Tape Delay & Lo-Fi Mastering Bus
    this.fxNode = new AudioWorkletNode(this.ctx, 'fx-master-processor', {
      numberOfInputs: 8,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      channelCountMode: 'explicit',
      channelInterpretation: 'discrete',
    });

    // Master Spectrum Analyser
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant = 0.78;
    this.freqData = new Uint8Array(this.analyser.frequencyBinCount);

    // 1-block DelayNode breaks the Web Audio zero-delay feedback cycle for live resampling
    const resampleDelay = this.ctx.createDelay(0.05);
    resampleDelay.delayTime.value = 128 / this.ctx.sampleRate;
    const resampleGain = this.ctx.createGain();
    resampleGain.gain.value = 0.75;

    // --- WIRE AUDIO-RATE GRAPH ---
    // Clock bus -> all instruments & tempo-synced FX
    this.clockNode.connect(this.synthNode, 0, 0);
    this.clockNode.connect(this.modularNode, 0, 0);
    this.clockNode.connect(this.drumNode, 0, 0);
    this.clockNode.connect(this.fxNode, 0, 6);

    // Modular CV bus (output 1) -> Poly Synth, Drums, FX/Tape
    this.modularNode.connect(this.synthNode, 1, 1);
    this.modularNode.connect(this.drumNode, 1, 1);
    this.modularNode.connect(this.fxNode, 1, 7);

    // Instrument outputs -> Mixer & FX Master
    this.synthNode.connect(this.fxNode, 0, 0);
    this.modularNode.connect(this.fxNode, 0, 1);
    this.drumNode.connect(this.fxNode, 0, 2);
    this.drumNode.connect(this.fxNode, 1, 3);
    this.drumNode.connect(this.fxNode, 2, 4);
    this.drumNode.connect(this.fxNode, 3, 5);

    // Live Resample bus (Synth + Drums -> 1-block delay -> Modular Granular)
    this.synthNode.connect(resampleGain, 0, 0);
    this.drumNode.connect(resampleGain, 0, 0);
    resampleGain.connect(resampleDelay);
    resampleDelay.connect(this.modularNode, 0, 1);

    // Master Out -> Analyser -> Speakers
    this.fxNode.connect(this.analyser);
    this.analyser.connect(this.ctx.destination);

    // --- MESSAGE HANDLERS ---
    this.clockNode.port.onmessage = (e) => {
      if (e.data.type === 'step' && this.onStep) this.onStep(e.data);
      else if (e.data.type === 'stopped' && this.onStopped) this.onStopped();
    };
    this.synthNode.port.onmessage = (e) => {
      if (e.data.type === 'scope' && this.onScope) this.onScope(e.data.samples);
    };
    this.modularNode.port.onmessage = (e) => {
      if (e.data.type === 'telemetry' && this.onModularTelemetry) this.onModularTelemetry(e.data);
    };
    this.fxNode.port.onmessage = (e) => {
      if (e.data.type === 'vu' && this.onVu) this.onVu(e.data.vu);
      else if (e.data.type === 'recChunk' && this.isRecording) {
        this.recChunksL.push(e.data.left);
        this.recChunksR.push(e.data.right);
      }
    };

    // Load default studio kit & granular texture
    this.loadDrumKit('synthwave');
    this.loadGranularTexture('tapeChoir');

    this.initialized = true;
    if (this.ctx.state === 'suspended') await this.ctx.resume();
  }

  async resume() {
    if (!this.initialized) {
      await this.init();
      return;
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
  }

  // --- TRANSPORT ---
  play() { this.clockNode?.port.postMessage({ type: 'play' }); }
  stop() { this.clockNode?.port.postMessage({ type: 'stop' }); }
  setBpm(bpm) { this.clockNode?.port.postMessage({ type: 'setBpm', value: bpm }); }
  setSwing(swing) { this.clockNode?.port.postMessage({ type: 'setSwing', value: swing }); }

  // --- POLY SYNTH ---
  setSynthParam(key, value) { this.synthNode?.port.postMessage({ type: 'param', key, value }); }
  setSynthParams(params) { this.synthNode?.port.postMessage({ type: 'params', params }); }
  setSynthSequence(steps) { this.synthNode?.port.postMessage({ type: 'setSequence', steps }); }
  noteOn(note, velocity = 0.85) { this.synthNode?.port.postMessage({ type: 'noteOn', note, velocity }); }
  noteOff(note) { this.synthNode?.port.postMessage({ type: 'noteOff', note }); }
  setSustain(down) { this.synthNode?.port.postMessage({ type: 'sustain', value: down }); }
  allNotesOff() { this.synthNode?.port.postMessage({ type: 'allNotesOff' }); }

  // --- MODULAR & GRANULAR ---
  setModularParam(key, value) { this.modularNode?.port.postMessage({ type: 'param', key, value }); }
  setModularParams(params) { this.modularNode?.port.postMessage({ type: 'params', params }); }
  setPatches(patches) { this.modularNode?.port.postMessage({ type: 'setPatches', patches }); }
  triggerFm(note) { this.modularNode?.port.postMessage({ type: 'triggerFm', note }); }
  captureGranularSnapshot() { this.modularNode?.port.postMessage({ type: 'captureSnapshot' }); }

  loadGranularTexture(textureId) {
    if (!this.modularNode || !this.ctx) return;
    const { left, right } = buildGranularTexture(textureId, this.ctx.sampleRate);
    this.modularNode.port.postMessage({ type: 'loadTexture', left, right }, [left.buffer, right.buffer]);
  }

  // --- DRUMS ---
  loadDrumKit(kitId) {
    if (!this.drumNode || !this.ctx) return;
    const samples = buildDrumKit(kitId, this.ctx.sampleRate);
    const transfers = samples.map((s) => s.buffer);
    this.drumNode.port.postMessage({ type: 'loadKit', samples }, transfers);
  }
  setDrumGlobal(key, value) { this.drumNode?.port.postMessage({ type: 'globalParam', key, value }); }
  setDrumTrackParam(track, key, value) { this.drumNode?.port.postMessage({ type: 'trackParam', track, key, value }); }
  setDrumPattern(tracks) { this.drumNode?.port.postMessage({ type: 'setPattern', tracks }); }
  setDrumStep(track, step, data) { this.drumNode?.port.postMessage({ type: 'setStep', track, step, data }); }
  triggerDrumPad(track, velocity = 0.9) { this.drumNode?.port.postMessage({ type: 'triggerPad', track, velocity }); }

  // --- MIXER, FX & MASTER TAPE ---
  setFxParam(key, value) { this.fxNode?.port.postMessage({ type: 'param', key, value }); }
  setFxParams(params) { this.fxNode?.port.postMessage({ type: 'params', params }); }

  // --- SPECTRUM ANALYSER ---
  getSpectrum() {
    if (!this.analyser || !this.freqData) return null;
    this.analyser.getByteFrequencyData(this.freqData);
    return this.freqData;
  }

  // --- CUSTOM AUDIO IMPORT (WAV/MP3/OGG) ---
  async importAudioFile(file, target = 'granular', drumTrack = 0) {
    if (!this.ctx) await this.init();
    const arrBuf = await file.arrayBuffer();
    const audioBuf = await this.ctx.decodeAudioData(arrBuf);
    if (target === 'granular') {
      const ch0 = audioBuf.getChannelData(0).slice();
      const ch1 = (audioBuf.numberOfChannels > 1 ? audioBuf.getChannelData(1) : ch0).slice();
      this.modularNode.port.postMessage({ type: 'loadTexture', left: ch0, right: ch1 }, [ch0.buffer, ch1.buffer]);
    } else {
      const mono = audioBuf.getChannelData(0).slice();
      this.drumNode.port.postMessage({ type: 'loadSample', track: drumTrack, sample: mono }, [mono.buffer]);
    }
  }

  // --- LIVE STEREO WAV RECORDER ---
  startRecording() {
    if (!this.fxNode) return;
    this.recChunksL = [];
    this.recChunksR = [];
    this.isRecording = true;
    this.fxNode.port.postMessage({ type: 'setRecording', value: true });
  }

  stopRecordingAndEncodeWav() {
    if (!this.fxNode || !this.isRecording) return null;
    this.isRecording = false;
    this.fxNode.port.postMessage({ type: 'setRecording', value: false });

    let totalLen = 0;
    for (let i = 0; i < this.recChunksL.length; i++) totalLen += this.recChunksL[i].length;
    if (totalLen === 0) return null;

    const sr = this.ctx.sampleRate;
    const dataBytes = totalLen * 4; // 2 channels * 16-bit PCM
    const buffer = new ArrayBuffer(44 + dataBytes);
    const view = new DataView(buffer);

    const writeStr = (off, str) => {
      for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
    };

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + dataBytes, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 2, true); // Stereo
    view.setUint32(24, sr, true);
    view.setUint32(28, sr * 4, true);
    view.setUint16(32, 4, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, dataBytes, true);

    let offset = 44;
    for (let c = 0; c < this.recChunksL.length; c++) {
      const chL = this.recChunksL[c];
      const chR = this.recChunksR[c];
      for (let i = 0; i < chL.length; i++) {
        const sL = Math.max(-1, Math.min(1, chL[i]));
        const sR = Math.max(-1, Math.min(1, chR[i]));
        view.setInt16(offset, sL < 0 ? sL * 0x8000 : sL * 0x7fff, true);
        offset += 2;
        view.setInt16(offset, sR < 0 ? sR * 0x8000 : sR * 0x7fff, true);
        offset += 2;
      }
    }

    this.recChunksL = [];
    this.recChunksR = [];
    return new Blob([buffer], { type: 'audio/wav' });
  }
}
