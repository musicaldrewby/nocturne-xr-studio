/**
 * Nocturne XR Studio — Main Application Bootstrap
 *
 * Orchestrates Three.js WebXR (VR Studio + Quest 3 Mixed Reality Passthrough),
 * AudioWorklet DSP Engine, WebMIDI, all four 3D hardware consoles,
 * Session Save/Load, Audio File Drag-and-Drop, and Live WAV Recording.
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

import { AudioEngine } from './audio/audio-engine.js';
import { MidiManager } from './audio/midi-manager.js';
import { StudioState } from './state/studio-state.js';
import { STUDIO_PRESETS } from './state/presets.js';

import { StudioScene } from './xr/studio-scene.js';
import { PatchCableManager } from './xr/patch-cables.js';
import { StudioInteraction } from './xr/interaction.js';

import { PolySynthConsole } from './xr/consoles/poly-synth-console.js';
import { DrumConsole } from './xr/consoles/drum-console.js';
import { ModularConsole } from './xr/consoles/modular-console.js';
import { MixerTapeConsole } from './xr/consoles/mixer-tape-console.js';

// ---------- DOM REFERENCES ----------
const canvasHost = document.getElementById('viewport');
const btnAudio = document.getElementById('btn-audio');
const btnPlay = document.getElementById('btn-play');
const selPreset = document.getElementById('sel-preset');
const btnRec = document.getElementById('btn-rec');
const btnSave = document.getElementById('btn-save');
const btnLoad = document.getElementById('btn-load');
const fileLoadJson = document.getElementById('file-load-json');
const btnVr = document.getElementById('btn-vr');
const btnMr = document.getElementById('btn-mr');
const midiBadge = document.getElementById('midi-status');
const hoverToast = document.getElementById('hover-toast');
const splashOverlay = document.getElementById('splash-overlay');
const btnEnterStudio = document.getElementById('btn-enter-studio');

// ---------- THREE.JS & RENDERER ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
canvasHost.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(56, window.innerWidth / window.innerHeight, 0.04, 40);
camera.position.set(0, 1.38, 0.42);

const orbit = new OrbitControls(camera, renderer.domElement);
orbit.target.set(0, 0.96, -0.45);
orbit.enableDamping = true;
orbit.dampingFactor = 0.08;
orbit.minDistance = 0.25;
orbit.maxDistance = 3.2;
orbit.maxPolarAngle = Math.PI * 0.56;
orbit.update();

// ---------- AUDIO, STATE & MIDI ----------
const audio = new AudioEngine();
const state = new StudioState(audio);
const midi = new MidiManager(audio, state);

midi.onStatusChange = (text) => {
  if (midiBadge) midiBadge.textContent = text;
};

// ---------- STUDIO SCENE & PATCH CABLES ----------
const studioScene = new StudioScene(scene, renderer);
const patchCables = new PatchCableManager(studioScene.cockpitRoot, state);

// ---------- ASSEMBLE ALL 4 STUDIO CONSOLES IN U-SHAPED COCKPIT ----------
const polyConsole = new PolySynthConsole(state, audio, patchCables);
polyConsole.group.position.set(0, -0.02, 0.08);
polyConsole.group.rotation.set(-0.50, 0, 0);
studioScene.cockpitRoot.add(polyConsole.group);

const drumConsole = new DrumConsole(state, audio, patchCables);
drumConsole.group.position.set(-0.56, -0.01, 0.23);
drumConsole.group.rotation.set(-0.40, 0.56, 0, 'YXZ');
studioScene.cockpitRoot.add(drumConsole.group);

const modularConsole = new ModularConsole(state, audio, patchCables);
modularConsole.group.position.set(0.57, 0.01, 0.23);
modularConsole.group.rotation.set(-0.34, -0.56, 0, 'YXZ');
studioScene.cockpitRoot.add(modularConsole.group);

const mixerConsole = new MixerTapeConsole(state, audio, patchCables, {
  onTogglePassthrough: (active) => togglePassthrough(active),
  onToggleRecord: (active) => toggleWavRecording(active),
});
mixerConsole.group.position.set(0, 0.275, -0.085);
mixerConsole.group.rotation.set(0.14, 0, 0);
studioScene.cockpitRoot.add(mixerConsole.group);

// Build initial glowing 3D patch cables after all console transforms are positioned
studioScene.cockpitRoot.updateMatrixWorld(true);
patchCables.rebuildCables();

// ---------- INTERACTION (VR CONTROLLERS + HAPTICS + DESKTOP) ----------
const interaction = new StudioInteraction({
  renderer,
  scene,
  camera,
  orbitControls: orbit,
  cockpitRoot: studioScene.cockpitRoot,
  patchCables,
  midiManager: midi,
  onHoverInfo: (text) => {
    if (!hoverToast) return;
    hoverToast.textContent = text;
    hoverToast.classList.toggle('visible', !!text);
  },
});
interaction.refreshInteractables();

// ---------- AUDIO TELEMETRY WIRING ----------
audio.onStep = ({ step }) => {
  state.currentStep = step;
  drumConsole.updateStepPlayhead(step);
};
audio.onStopped = () => {
  state.currentStep = -1;
  drumConsole.updateStepPlayhead(-1);
};
audio.onScope = (samples) => {
  polyConsole.setScopeData(samples);
};
audio.onModularTelemetry = (data) => {
  modularConsole.setTelemetry(data);
  patchCables.updateTelemetry(data.signals);
};
audio.onVu = (vu) => {
  mixerConsole.updateVu(vu);
  studioScene.updateAudioReactive(vu);
};

// ---------- WAV RECORDING ----------
async function toggleWavRecording(wantRecord) {
  await ensureAudioStarted();
  const next = typeof wantRecord === 'boolean' ? wantRecord : !audio.isRecording;
  if (next && !audio.isRecording) {
    audio.startRecording();
    mixerConsole.setRecordingState(true);
    btnRec.classList.add('recording');
    btnRec.textContent = 'Stop & Save WAV';
  } else if (!next && audio.isRecording) {
    const blob = audio.stopRecordingAndEncodeWav();
    mixerConsole.setRecordingState(false);
    btnRec.classList.remove('recording');
    btnRec.textContent = 'Rec WAV';
    if (blob) {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nocturne-xr-session-${Date.now()}.wav`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    }
  }
}

// ---------- WEBXR VR & MIXED REALITY PASSTHROUGH SESSION MANAGER ----------
let currentXrSession = null;

async function startXrSession(mode) {
  await ensureAudioStarted();
  if (!navigator.xr) {
    alert('WebXR not available in this browser. Open on Meta Quest 3 or PCVR Chromium browser.');
    return;
  }
  if (currentXrSession) {
    await currentXrSession.end();
    return;
  }
  try {
    const sessionInit = {
      optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'],
    };
    const session = await navigator.xr.requestSession(mode, sessionInit);
    currentXrSession = session;
    const isAr = mode === 'immersive-ar';
    studioScene.setPassthroughMode(isAr);
    mixerConsole.setPassthroughButtonState(isAr);

    session.addEventListener('end', () => {
      currentXrSession = null;
      studioScene.setPassthroughMode(false);
      mixerConsole.setPassthroughButtonState(false);
      btnVr.textContent = 'Enter VR';
      btnMr.textContent = 'Quest 3 MR';
    });

    await renderer.xr.setSession(session);
    btnVr.textContent = isAr ? 'Enter VR' : 'Exit VR';
    btnMr.textContent = isAr ? 'Exit MR' : 'Quest 3 MR';
  } catch (err) {
    console.warn('[WebXR]', err);
    alert(`Could not start ${mode} session: ${err.message}`);
  }
}

function togglePassthrough(enable) {
  // In Quest 3 MR session or desktop preview, toggles room visibility cleanly
  studioScene.setPassthroughMode(enable);
  mixerConsole.setPassthroughButtonState(enable);
}

async function detectXrSupport() {
  if (!navigator.xr) {
    btnVr.title = 'WebXR requires Quest 3 Browser or PCVR';
    btnMr.title = 'Mixed Reality Passthrough requires Meta Quest 3';
    return;
  }
  try {
    const vrOk = await navigator.xr.isSessionSupported('immersive-vr');
    const arOk = await navigator.xr.isSessionSupported('immersive-ar');
    if (vrOk) btnVr.classList.add('ready');
    if (arOk) btnMr.classList.add('ready');
  } catch (_) { /* ignore */ }
}

// ---------- AUDIO BOOT & HUD CONTROLS ----------
async function ensureAudioStarted() {
  if (!audio.initialized) {
    await audio.init();
    state.syncAllToAudio();
    await midi.init();
    btnAudio.textContent = 'Audio Live';
    btnAudio.classList.add('active');
  } else {
    await audio.resume();
  }
}

// Populate Preset Selector
STUDIO_PRESETS.forEach((p, idx) => {
  const opt = document.createElement('option');
  opt.value = String(idx);
  opt.textContent = `${idx + 1}. ${p.name}`;
  selPreset.appendChild(opt);
});

selPreset.addEventListener('change', async () => {
  await ensureAudioStarted();
  state.loadPreset(Number(selPreset.value));
});

btnAudio.addEventListener('click', () => ensureAudioStarted());
btnPlay.addEventListener('click', async () => {
  await ensureAudioStarted();
  await state.togglePlay();
});
btnRec.addEventListener('click', () => toggleWavRecording());
btnVr.addEventListener('click', () => startXrSession('immersive-vr'));
btnMr.addEventListener('click', () => startXrSession('immersive-ar'));

btnEnterStudio.addEventListener('click', async () => {
  splashOverlay.classList.add('hidden');
  await ensureAudioStarted();
  if (!state.playing) await state.togglePlay();
});

// Session JSON Save / Load
btnSave.addEventListener('click', () => {
  const blob = new Blob([state.exportJson()], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `nocturne-session-${STUDIO_PRESETS[state.currentPresetIndex]?.id || 'custom'}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
});

btnLoad.addEventListener('click', () => fileLoadJson.click());
fileLoadJson.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    await ensureAudioStarted();
    const txt = await file.text();
    state.importJson(txt);
  } catch (err) {
    alert('Failed to load session JSON: ' + err.message);
  }
  fileLoadJson.value = '';
});

// Drag & Drop custom WAV / MP3 samples directly into the studio!
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', async (e) => {
  e.preventDefault();
  const file = e.dataTransfer?.files?.[0];
  if (!file) return;
  await ensureAudioStarted();
  if (file.name.toLowerCase().endsWith('.json')) {
    state.importJson(await file.text());
    return;
  }
  if (file.type.startsWith('audio/') || /\.(wav|mp3|ogg|flac)$/i.test(file.name)) {
    // Load into Modular Granular Cloud by default (or selected drum track if Shift held)
    if (e.shiftKey) {
      await audio.importAudioFile(file, 'drum', state.selectedDrumTrack);
      hoverToast.textContent = `Loaded "${file.name}" into Drum Track ${state.selectedDrumTrack + 1}`;
    } else {
      await audio.importAudioFile(file, 'granular');
      hoverToast.textContent = `Loaded "${file.name}" into Nebula Granular Cloud`;
    }
    hoverToast.classList.add('visible');
    setTimeout(() => hoverToast.classList.remove('visible'), 3000);
  }
});

// Sync HUD with state
state.subscribe((ev, data) => {
  if (ev === 'transport') {
    btnPlay.textContent = data.playing ? 'Stop' : 'Play';
    btnPlay.classList.toggle('active', data.playing);
  } else if (ev === 'presetLoaded') {
    selPreset.value = String(data.index);
  }
});

// Resize handling
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Expose debug handle for automated verification & power users
window.__NOCTURNE__ = { audio, state, midi, studioScene, patchCables, polyConsole, drumConsole, modularConsole, mixerConsole };

// ---------- MAIN RENDER LOOP ----------
const clock = new THREE.Clock();
let oledFrameSkip = 0;

renderer.setAnimationLoop(() => {
  const dt = Math.min(0.05, clock.getDelta());

  if (!renderer.xr.isPresenting) {
    orbit.update();
  }
  interaction.update(dt);

  // Update 3D consoles (throttle OLED canvas redraws to ~30Hz for crisp 90FPS on Quest 3)
  oledFrameSkip = (oledFrameSkip + 1) & 1;
  const spec = oledFrameSkip === 0 ? audio.getSpectrum() : null;

  polyConsole.update(dt);
  drumConsole.update(dt);
  modularConsole.update(dt);
  mixerConsole.update(dt, spec);

  renderer.render(scene, camera);
});

detectXrSupport();
