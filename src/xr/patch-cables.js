/**
 * Nocturne XR Studio — 3D Glowing Catenary Patch Cables
 *
 * Renders physical 3D gravity-draped cables between any Eurorack JackWidgets
 * across the studio, pulsing in real time with actual AudioWorklet CV voltage!
 */

import * as THREE from 'three';

const CABLE_COLORS = [
  0xff8c38, // amber
  0x38e8ff, // cyan
  0xff45a8, // magenta
  0x48ff9c, // emerald
  0xb96bff, // violet
  0xffe048, // gold
];

export class PatchCableManager {
  constructor(parentGroup, state) {
    this.parent = parentGroup;
    this.state = state;
    this.jacks = new Map(); // id -> JackWidget
    this.cableGroup = new THREE.Group();
    this.parent.add(this.cableGroup);

    this.activeMeshes = []; // { patch, mesh, plugA, plugB, mat }
    this.dragCable = null;
    this.dragFromJack = null;
    this.dragTargetPos = new THREE.Vector3();

    this.plugGeo = new THREE.CylinderGeometry(0.006, 0.006, 0.022, 10);
    this.plugGeo.rotateX(Math.PI * 0.5);
    this.plugMat = new THREE.MeshStandardMaterial({
      color: 0xd0d8e8, roughness: 0.25, metalness: 0.85,
    });

    // Live drag preview cable
    this.previewMat = new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.85,
    });

    this.state.subscribe((ev) => {
      if (ev === 'patchesChanged' || ev === 'presetLoaded') {
        this.rebuildCables();
      }
    });
  }

  registerJack(jackWidget) {
    this.jacks.set(jackWidget.id, jackWidget);
  }

  _worldToLocal(worldPos) {
    return this.cableGroup.worldToLocal(worldPos.clone());
  }

  _buildCatenaryGeometry(pA, pB, sagBoost = 0) {
    const dist = pA.distanceTo(pB);
    const sag = Math.min(0.28, 0.05 + dist * 0.34 + sagBoost);
    const mid1 = pA.clone().lerp(pB, 0.25);
    const mid2 = pA.clone().lerp(pB, 0.5);
    const mid3 = pA.clone().lerp(pB, 0.75);

    // Pull cables forward slightly so they never clip through faceplates
    mid1.y -= sag * 0.75; mid1.z += 0.035;
    mid2.y -= sag;        mid2.z += 0.055;
    mid3.y -= sag * 0.75; mid3.z += 0.035;

    const curve = new THREE.CatmullRomCurve3([pA, mid1, mid2, mid3, pB]);
    return new THREE.TubeGeometry(curve, 22, 0.0042, 7, false);
  }

  rebuildCables() {
    // Dispose old cables
    for (const item of this.activeMeshes) {
      this.cableGroup.remove(item.mesh, item.plugA, item.plugB);
      item.mesh.geometry.dispose();
      item.mat.dispose();
    }
    this.activeMeshes = [];

    this.parent.updateMatrixWorld(true);

    const patches = this.state.patches || [];
    for (let i = 0; i < patches.length; i++) {
      const patch = patches[i];
      const jackA = this.jacks.get(patch.from);
      const jackB = this.jacks.get(patch.to);
      if (!jackA || !jackB) continue;

      const wA = jackA.getWorldSocketPosition();
      const wB = jackB.getWorldSocketPosition();
      const pA = this._worldToLocal(wA);
      const pB = this._worldToLocal(wB);

      const col = CABLE_COLORS[i % CABLE_COLORS.length];
      const mat = new THREE.MeshStandardMaterial({
        color: col,
        emissive: col,
        emissiveIntensity: 0.4,
        roughness: 0.42,
        metalness: 0.15,
      });

      const geo = this._buildCatenaryGeometry(pA, pB, (i % 3) * 0.014);
      const mesh = new THREE.Mesh(geo, mat);
      this.cableGroup.add(mesh);

      const plugA = new THREE.Mesh(this.plugGeo, this.plugMat);
      plugA.position.copy(pA);
      const plugB = new THREE.Mesh(this.plugGeo, this.plugMat);
      plugB.position.copy(pB);
      this.cableGroup.add(plugA, plugB);

      this.activeMeshes.push({ patch, mesh, plugA, plugB, mat });
    }
  }

  beginDrag(jackWidget, worldCursorPos) {
    this.dragFromJack = jackWidget;
    this.dragTargetPos.copy(worldCursorPos);
    const wantedDir = jackWidget.direction === 'out' ? 'in' : 'out';
    for (const j of this.jacks.values()) {
      j.setHighlight(j.direction === wantedDir ? 1 : 0);
    }
    this.updateDrag(worldCursorPos);
  }

  updateDrag(worldCursorPos, hoveredJack = null) {
    if (!this.dragFromJack) return;
    this.dragTargetPos.copy(worldCursorPos);
    const wantedDir = this.dragFromJack.direction === 'out' ? 'in' : 'out';
    for (const j of this.jacks.values()) {
      if (j === hoveredJack && j.direction === wantedDir) j.setHighlight(2);
      else if (j.direction === wantedDir) j.setHighlight(1);
      else j.setHighlight(0);
    }

    if (this.dragCable) {
      this.cableGroup.remove(this.dragCable);
      this.dragCable.geometry.dispose();
    }
    const pA = this._worldToLocal(this.dragFromJack.getWorldSocketPosition());
    const pB = this._worldToLocal(worldCursorPos);
    const geo = this._buildCatenaryGeometry(pA, pB, 0.02);
    this.dragCable = new THREE.Mesh(geo, this.previewMat);
    this.cableGroup.add(this.dragCable);
  }

  endDrag(targetJack) {
    if (!this.dragFromJack) return false;
    const fromJack = this.dragFromJack;
    this.dragFromJack = null;

    if (this.dragCable) {
      this.cableGroup.remove(this.dragCable);
      this.dragCable.geometry.dispose();
      this.dragCable = null;
    }
    for (const j of this.jacks.values()) j.setHighlight(0);

    if (targetJack && targetJack !== fromJack && targetJack.direction !== fromJack.direction) {
      const outJack = fromJack.direction === 'out' ? fromJack : targetJack;
      const inJack = fromJack.direction === 'in' ? fromJack : targetJack;
      this.state.addPatch(outJack.id, inJack.id, 0.65);
      return true;
    }

    // Dropping on same jack or empty space clears cables connected to dragged jack if it was an input
    if (targetJack === fromJack) {
      this.state.removePatchesOnJack(fromJack.id);
      return true;
    }
    return false;
  }

  /** Pulse cable emissive intensity in real time with actual AudioWorklet CV voltage */
  updateTelemetry(signals) {
    if (!signals) return;
    for (let i = 0; i < this.activeMeshes.length; i++) {
      const item = this.activeMeshes[i];
      const v = Math.abs(signals[item.patch.from] || 0);
      item.mat.emissiveIntensity = 0.25 + Math.min(1.6, v * 1.45);
    }
  }
}
