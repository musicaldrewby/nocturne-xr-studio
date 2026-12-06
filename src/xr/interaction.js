/**
 * Nocturne XR Studio — Unified WebXR Controller (Haptics + Ray + Poke) & Desktop Mouse Interaction
 */

import * as THREE from 'three';

export class StudioInteraction {
  constructor({ renderer, scene, camera, orbitControls, cockpitRoot, patchCables, midiManager, onHoverInfo }) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.orbit = orbitControls;
    this.cockpitRoot = cockpitRoot;
    this.patchCables = patchCables;
    this.midi = midiManager;
    this.onHoverInfo = onHoverInfo;

    this.raycaster = new THREE.Raycaster();
    this.interactables = [];
    this.tempMat = new THREE.Matrix4();
    this.tempVec = new THREE.Vector3();
    this.tempVec2 = new THREE.Vector3();

    // Desktop mouse state
    this.pointer = new THREE.Vector2();
    this.mouseActive = null; // { type, widget, startY, startNorm, lastPad }
    this.shiftHeld = false;

    // VR controllers (0 = left, 1 = right)
    this.controllers = [];
    this._setupXRControllers();
    this._setupDesktopEvents();
  }

  /** Collect all meshes carrying userData.widget inside cockpitRoot */
  refreshInteractables() {
    this.interactables = [];
    this.cockpitRoot.traverse((obj) => {
      if (obj.isMesh && obj.userData && obj.userData.widget) {
        this.interactables.push(obj);
      }
    });
  }

  _pulseHaptic(inputSource, intensity = 0.35, durationMs = 22) {
    try {
      const gp = inputSource?.gamepad;
      if (gp && gp.hapticActuators && gp.hapticActuators.length > 0) {
        gp.hapticActuators[0].pulse(Math.min(1, intensity), durationMs);
      }
    } catch (_) { /* ignore unsupported haptics */ }
  }

  _setupXRControllers() {
    const rayGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, -1.6),
    ]);

    for (let i = 0; i < 2; i++) {
      const ctrl = this.renderer.xr.getController(i);
      const col = i === 0 ? 0x38e8ff : 0xff70c8;
      const lineMat = new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.72 });
      const rayLine = new THREE.Line(rayGeo, lineMat);
      ctrl.add(rayLine);

      // Glowing precision tip cursor at controller front (for tactile feel)
      const tip = new THREE.Mesh(
        new THREE.SphereGeometry(0.009, 12, 12),
        new THREE.MeshBasicMaterial({ color: col })
      );
      tip.position.set(0, 0, -0.02);
      ctrl.add(tip);

      // Reticle dot placed on hit surface
      const reticle = new THREE.Mesh(
        new THREE.RingGeometry(0.004, 0.007, 14),
        new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, depthTest: false })
      );
      reticle.visible = false;
      this.scene.add(reticle);

      const state = {
        index: i,
        ctrl,
        rayLine,
        reticle,
        inputSource: null,
        squeezing: false,
        grab: null, // { type, instance, startPos, startRotZ, startNorm, lastHapticBucket, rigOffset }
        prevTipPos: new THREE.Vector3(),
        tipSpeed: 0,
      };

      ctrl.addEventListener('connected', (ev) => { state.inputSource = ev.data; });
      ctrl.addEventListener('disconnected', () => { state.inputSource = null; });
      ctrl.addEventListener('squeezestart', () => { state.squeezing = true; });
      ctrl.addEventListener('squeezeend', () => { state.squeezing = false; });
      ctrl.addEventListener('selectstart', () => this._onXRSelectStart(state));
      ctrl.addEventListener('selectend', () => this._onXRSelectEnd(state));

      this.scene.add(ctrl);
      this.controllers.push(state);
    }
  }

  _raycastFromController(ctrl) {
    this.tempMat.identity().extractRotation(ctrl.matrixWorld);
    this.raycaster.ray.origin.setFromMatrixPosition(ctrl.matrixWorld);
    this.raycaster.ray.direction.set(0, 0, -1).applyMatrix4(this.tempMat);
    const hits = this.raycaster.intersectObjects(this.interactables, false);
    return hits.length > 0 ? hits[0] : null;
  }

  _onXRSelectStart(st) {
    const hit = this._raycastFromController(st.ctrl);
    if (!hit) return;
    const w = hit.object.userData.widget;
    if (!w) return;

    const worldPos = new THREE.Vector3().setFromMatrixPosition(st.ctrl.matrixWorld);

    if (w.type === 'button') {
      w.instance.trigger();
      this._pulseHaptic(st.inputSource, 0.45, 24);
    } else if (w.type === 'pad') {
      const vel = Math.max(0.45, Math.min(1.0, 0.65 + st.tipSpeed * 0.4));
      w.instance.press(vel);
      this._pulseHaptic(st.inputSource, 0.35 + vel * 0.5, 28);
      st.grab = { type: 'pad', instance: w.instance };
    } else if (w.type === 'knob' || w.type === 'fader') {
      st.grab = {
        type: w.type,
        instance: w.instance,
        startPos: worldPos.clone(),
        startRotZ: st.ctrl.rotation.z,
        startNorm: w.instance.norm,
        lastBucket: Math.round(w.instance.norm * 16),
      };
      this._pulseHaptic(st.inputSource, 0.25, 16);
    } else if (w.type === 'jack') {
      this.patchCables.beginDrag(w.instance, hit.point);
      st.grab = { type: 'jack', instance: w.instance };
      this._pulseHaptic(st.inputSource, 0.5, 25);
    } else if (w.type === 'rigHandle') {
      st.grab = {
        type: 'rigHandle',
        startCtrlPos: worldPos.clone(),
        startRigPos: this.cockpitRoot.position.clone(),
      };
      this._pulseHaptic(st.inputSource, 0.4, 25);
    }
  }

  _onXRSelectEnd(st) {
    if (!st.grab) return;
    if (st.grab.type === 'pad') {
      st.grab.instance.release();
    } else if (st.grab.type === 'jack') {
      const hit = this._raycastFromController(st.ctrl);
      const targetJack = hit?.object?.userData?.widget?.type === 'jack' ? hit.object.userData.widget.instance : null;
      const connected = this.patchCables.endDrag(targetJack);
      if (connected) this._pulseHaptic(st.inputSource, 0.72, 38);
    } else if (st.grab.type === 'rigHandle') {
      this.patchCables.rebuildCables();
      this._pulseHaptic(st.inputSource, 0.35, 22);
    }
    st.grab = null;
  }

  // ---------- DESKTOP 2D MOUSE INTERACTION ----------

  _setupDesktopEvents() {
    const dom = this.renderer.domElement;

    window.addEventListener('keydown', (e) => { if (e.key === 'Shift') this.shiftHeld = true; });
    window.addEventListener('keyup', (e) => { if (e.key === 'Shift') this.shiftHeld = false; });

    dom.addEventListener('pointerdown', (e) => {
      if (this.renderer.xr.isPresenting) return;
      this._updatePointer(e);
      const hit = this._raycastFromMouse();
      if (!hit) return;

      const w = hit.object.userData.widget;
      if (!w) return;

      // Shift+Right-Click on any knob arms WebMIDI CC Learn!
      if (e.button === 2 && w.type === 'knob' && w.instance.midiBind && this.midi) {
        e.preventDefault();
        this.midi.armLearn(w.instance.midiBind);
        return;
      }
      if (e.button !== 0) return;

      if (this.orbit) this.orbit.enabled = false;

      if (w.type === 'button') {
        w.instance.trigger();
        this.mouseActive = { type: 'button' };
      } else if (w.type === 'pad') {
        w.instance.press(0.88);
        this.mouseActive = { type: 'pad', instance: w.instance };
      } else if (w.type === 'knob' || w.type === 'fader') {
        this.mouseActive = {
          type: w.type,
          instance: w.instance,
          startY: e.clientY,
          startNorm: w.instance.norm,
        };
        this._emitHover(`${w.instance.label}: ${w.instance.getFormattedValue()}`);
      } else if (w.type === 'jack') {
        this.patchCables.beginDrag(w.instance, hit.point);
        this.mouseActive = { type: 'jack', instance: w.instance };
      } else if (w.type === 'rigHandle') {
        this.mouseActive = {
          type: 'rigHandle',
          startY: e.clientY,
          startRigY: this.cockpitRoot.position.y,
        };
      }
    });

    dom.addEventListener('contextmenu', (e) => {
      if (this.shiftHeld) e.preventDefault();
    });

    window.addEventListener('pointermove', (e) => {
      if (this.renderer.xr.isPresenting) return;
      this._updatePointer(e);

      if (this.mouseActive) {
        if (this.mouseActive.type === 'knob' || this.mouseActive.type === 'fader') {
          const sens = this.shiftHeld ? 0.0012 : 0.0052;
          const delta = (this.mouseActive.startY - e.clientY) * sens;
          this.mouseActive.instance.setNorm(this.mouseActive.startNorm + delta, true);
          this._emitHover(`${this.mouseActive.instance.label}: ${this.mouseActive.instance.getFormattedValue()}`);
        } else if (this.mouseActive.type === 'jack') {
          const hit = this._raycastFromMouse();
          let cursorWorld;
          let hoverJack = null;
          if (hit) {
            cursorWorld = hit.point;
            if (hit.object.userData.widget?.type === 'jack') hoverJack = hit.object.userData.widget.instance;
          } else {
            this.raycaster.setFromCamera(this.pointer, this.camera);
            cursorWorld = this.raycaster.ray.origin.clone().add(this.raycaster.ray.direction.clone().multiplyScalar(0.85));
          }
          this.patchCables.updateDrag(cursorWorld, hoverJack);
        } else if (this.mouseActive.type === 'rigHandle') {
          const dy = (this.mouseActive.startY - e.clientY) * 0.0015;
          this.cockpitRoot.position.y = Math.max(0.65, Math.min(1.45, this.mouseActive.startRigY + dy));
          this.patchCables.rebuildCables();
        }
        return;
      }

      // Passive hover readout
      const hit = this._raycastFromMouse();
      if (hit && hit.object.userData.widget) {
        const w = hit.object.userData.widget;
        dom.style.cursor = 'pointer';
        if (w.type === 'knob' || w.type === 'fader') {
          this._emitHover(`${w.instance.label}: ${w.instance.getFormattedValue()} (Shift+Drag = Fine, Shift+RightClick = MIDI Learn)`);
        } else if (w.type === 'jack') {
          this._emitHover(`JACK ${w.instance.label} (${w.instance.direction.toUpperCase()}) — Drag to Patch / Click to Unpatch`);
        } else if (w.type === 'button') {
          this._emitHover(`BTN: ${w.instance.label}`);
        } else if (w.type === 'pad') {
          this._emitHover(`PAD: ${w.instance.label}`);
        } else if (w.type === 'rigHandle') {
          this._emitHover('Desk Alignment Bar — Drag vertically to adjust rig height');
        }
      } else {
        dom.style.cursor = 'grab';
        this._emitHover('');
      }
    });

    window.addEventListener('pointerup', () => {
      if (!this.mouseActive) return;
      if (this.mouseActive.type === 'pad') {
        this.mouseActive.instance.release();
      } else if (this.mouseActive.type === 'jack') {
        const hit = this._raycastFromMouse();
        const targetJack = hit?.object?.userData?.widget?.type === 'jack' ? hit.object.userData.widget.instance : null;
        this.patchCables.endDrag(targetJack);
      }
      this.mouseActive = null;
      if (this.orbit) this.orbit.enabled = true;
    });
  }

  _updatePointer(e) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  }

  _raycastFromMouse() {
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.interactables, false);
    return hits.length > 0 ? hits[0] : null;
  }

  _emitHover(text) {
    if (this.onHoverInfo) this.onHoverInfo(text);
  }

  /** Per-frame VR controller update */
  update(dt) {
    if (!this.renderer.xr.isPresenting) return;

    for (const st of this.controllers) {
      const currPos = this.tempVec.setFromMatrixPosition(st.ctrl.matrixWorld);
      if (dt > 0.0001) {
        st.tipSpeed = currPos.distanceTo(st.prevTipPos) / dt;
      }
      st.prevTipPos.copy(currPos);

      const hit = this._raycastFromController(st.ctrl);
      if (hit) {
        st.reticle.visible = true;
        st.reticle.position.copy(hit.point);
        st.reticle.lookAt(this.camera.position);
      } else {
        st.reticle.visible = false;
      }

      if (!st.grab) continue;

      if (st.grab.type === 'knob' || st.grab.type === 'fader') {
        const fine = st.squeezing ? 0.25 : 1.0;
        const dy = (currPos.y - st.grab.startPos.y) * 3.4 * fine;
        const dRot = (st.grab.startRotZ - st.ctrl.rotation.z) * 0.42 * fine;
        const nextNorm = st.grab.startNorm + (st.grab.type === 'knob' ? (dy + dRot) : dy * 1.4);
        st.grab.instance.setNorm(nextNorm, true);

        const bucket = Math.round(st.grab.instance.norm * 16);
        if (bucket !== st.grab.lastBucket) {
          st.grab.lastBucket = bucket;
          this._pulseHaptic(st.inputSource, 0.16, 10);
        }
      } else if (st.grab.type === 'jack') {
        const targetPos = hit ? hit.point : currPos.clone().add(
          new THREE.Vector3(0, 0, -0.45).applyQuaternion(st.ctrl.quaternion)
        );
        const hoverJack = hit?.object?.userData?.widget?.type === 'jack' ? hit.object.userData.widget.instance : null;
        this.patchCables.updateDrag(targetPos, hoverJack);
      } else if (st.grab.type === 'rigHandle') {
        const delta = currPos.clone().sub(st.grab.startCtrlPos);
        this.cockpitRoot.position.copy(st.grab.startRigPos).add(delta);
        this.cockpitRoot.position.y = Math.max(0.55, Math.min(1.6, this.cockpitRoot.position.y));
      }
    }
  }
}
