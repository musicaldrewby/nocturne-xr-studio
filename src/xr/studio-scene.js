/**
 * Nocturne XR Studio — Studio Room Environment & Mixed Reality Passthrough
 *
 * Creates:
 *  - Moody analog synthwave studio room (wood acoustic slats, studio monitors,
 *    warm cove lighting, subtle horizon grid, audio-reactive glow).
 *  - Seamless VR Room <-> Quest 3 Mixed Reality Passthrough toggle.
 *  - Ergonomic `cockpitRoot` with a tactile front Desk Alignment Bar so users
 *    can position the hardware rig right above their physical desk/MIDI keyboard.
 */

import * as THREE from 'three';
import { makeLabelMesh } from './widgets.js';

export class StudioScene {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.isPassthrough = false;

    this.roomGroup = new THREE.Group();
    this.cockpitRoot = new THREE.Group();
    // Ergonomic height for seated/standing studio desk
    this.cockpitRoot.position.set(0, 0.94, -0.56);

    this.scene.add(this.roomGroup);
    this.scene.add(this.cockpitRoot);

    this.bgColor = new THREE.Color(0x070911);
    this.scene.background = this.bgColor;
    this.scene.fog = new THREE.FogExp2(0x070911, 0.085);

    this.wooferMeshes = [];
    this.coveLights = [];
    this.deskHandleHit = null;

    this._buildLighting();
    this._buildStudioRoom();
    this._buildCockpitStand();
  }

  _buildLighting() {
    const hemi = new THREE.HemisphereLight(0x8aa8ff, 0x261816, 0.72);
    this.scene.add(hemi);

    // Overhead warm studio desk light (illuminates aluminum faceplates & walnut cheeks)
    const keyLight = new THREE.DirectionalLight(0xfff1dc, 1.35);
    keyLight.position.set(0.4, 2.5, 0.9);
    this.scene.add(keyLight);

    // Subtle synthwave cyan rim light
    const rimL = new THREE.PointLight(0x38e8ff, 1.8, 5.5);
    rimL.position.set(-1.35, 1.55, -0.8);
    this.scene.add(rimL);

    // Subtle warm amber/magenta right fill
    const rimR = new THREE.PointLight(0xff6b9d, 1.6, 5.5);
    rimR.position.set(1.35, 1.55, -0.8);
    this.scene.add(rimR);

    this.coveLights.push(rimL, rimR);
  }

  _buildStudioRoom() {
    // Acoustic dark floor
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(12, 12),
      new THREE.MeshStandardMaterial({ color: 0x0b0d14, roughness: 0.85, metalness: 0.1 })
    );
    floor.rotation.x = -Math.PI * 0.5;
    floor.receiveShadow = true;
    this.roomGroup.add(floor);

    // Subtle synthwave architectural floor grid (low opacity, classy)
    const grid = new THREE.GridHelper(10, 24, 0x2a3c66, 0x161d30);
    grid.position.y = 0.002;
    grid.material.transparent = true;
    grid.material.opacity = 0.35;
    this.roomGroup.add(grid);

    // Curved acoustic studio backdrop wall
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x10131c, roughness: 0.88, metalness: 0.08 });
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(6.4, 3.2, 0.14), wallMat);
    backWall.position.set(0, 1.6, -2.35);
    this.roomGroup.add(backWall);

    // Warm vertical walnut acoustic wood slats across back wall (instanced for Quest 3 FPS!)
    const slatCount = 36;
    const slatGeo = new THREE.BoxGeometry(0.055, 2.7, 0.04);
    const slatMat = new THREE.MeshStandardMaterial({ color: 0x3b2418, roughness: 0.72, metalness: 0.06 });
    const slats = new THREE.InstancedMesh(slatGeo, slatMat, slatCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < slatCount; i++) {
      const x = -2.6 + (i / (slatCount - 1)) * 5.2;
      dummy.position.set(x, 1.48, -2.25);
      dummy.updateMatrix();
      slats.setMatrixAt(i, dummy.matrix);
    }
    this.roomGroup.add(slats);

    // Warm amber & cyan recessed studio cove light strips
    const topStrip = new THREE.Mesh(
      new THREE.BoxGeometry(5.2, 0.025, 0.02),
      new THREE.MeshBasicMaterial({ color: 0xffa448 })
    );
    topStrip.position.set(0, 2.86, -2.22);
    this.roomGroup.add(topStrip);

    const lowStrip = new THREE.Mesh(
      new THREE.BoxGeometry(5.2, 0.018, 0.02),
      new THREE.MeshBasicMaterial({ color: 0x38e8ff })
    );
    lowStrip.position.set(0, 0.18, -2.22);
    this.roomGroup.add(lowStrip);

    // Side acoustic walls
    const sideWallGeo = new THREE.BoxGeometry(0.14, 3.2, 5.2);
    const leftWall = new THREE.Mesh(sideWallGeo, wallMat);
    leftWall.position.set(-3.1, 1.6, 0.2);
    const rightWall = new THREE.Mesh(sideWallGeo, wallMat);
    rightWall.position.set(3.1, 1.6, 0.2);
    this.roomGroup.add(leftWall, rightWall);

    // Flanking Nearfield Studio Monitor Speakers on stands
    this._buildStudioMonitor(-1.05, 1.38, -1.22, 0.34);
    this._buildStudioMonitor(1.05, 1.38, -1.22, -0.34);
  }

  _buildStudioMonitor(x, y, z, rotY) {
    const mon = new THREE.Group();
    mon.position.set(x, y, z);
    mon.rotation.y = rotY;

    // Stand column
    const stand = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.032, y - 0.16, 12),
      new THREE.MeshStandardMaterial({ color: 0x161922, roughness: 0.5, metalness: 0.6 })
    );
    stand.position.y = -(y * 0.5 + 0.08);
    mon.add(stand);

    // Monitor cabinet
    const cab = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.36, 0.25),
      new THREE.MeshStandardMaterial({ color: 0x181c26, roughness: 0.48, metalness: 0.35 })
    );
    mon.add(cab);

    // Woofer cone (pulses subtly with kick/bass!)
    const woofer = new THREE.Mesh(
      new THREE.CylinderGeometry(0.072, 0.048, 0.022, 20),
      new THREE.MeshStandardMaterial({ color: 0xd9a032, roughness: 0.38, metalness: 0.45 })
    );
    woofer.rotation.x = Math.PI * 0.5;
    woofer.position.set(0, -0.055, 0.122);
    mon.add(woofer);
    this.wooferMeshes.push(woofer);

    // Ribbon tweeter
    const tweeter = new THREE.Mesh(
      new THREE.BoxGeometry(0.056, 0.042, 0.012),
      new THREE.MeshStandardMaterial({ color: 0x2c3445, roughness: 0.3, metalness: 0.8 })
    );
    tweeter.position.set(0, 0.088, 0.125);
    mon.add(tweeter);

    // Power LED
    const led = new THREE.Mesh(
      new THREE.CircleGeometry(0.005, 8),
      new THREE.MeshBasicMaterial({ color: 0x38e8ff })
    );
    led.position.set(0.085, 0.14, 0.127);
    mon.add(led);

    this.roomGroup.add(mon);
  }

  _buildCockpitStand() {
    // Sleek minimal studio desk frame under the center console (stays visible in MR so gear feels grounded!)
    const railMat = new THREE.MeshStandardMaterial({ color: 0x222836, roughness: 0.35, metalness: 0.78 });

    // Front Grab-to-Align Desk Calibration Handle (for Quest 3 MR desk alignment!)
    const handleGroup = new THREE.Group();
    handleGroup.position.set(0, -0.175, 0.245);

    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.34, 14), railMat);
    bar.rotation.z = Math.PI * 0.5;
    handleGroup.add(bar);

    const glowRingMat = new THREE.MeshBasicMaterial({ color: 0x38e8ff });
    const capL = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.018, 12), glowRingMat);
    capL.rotation.z = Math.PI * 0.5; capL.position.x = -0.175;
    const capR = capL.clone(); capR.position.x = 0.175;
    handleGroup.add(capL, capR);

    const lbl = makeLabelMesh('GRAB TO POSITION RIG (MR DESK ALIGN)', 0.30, 0.02, {
      fontSize: 18, color: '#9adfff', weight: '600',
    });
    lbl.position.set(0, 0.02, 0.005);
    handleGroup.add(lbl);

    this.deskHandleHit = new THREE.Mesh(
      new THREE.BoxGeometry(0.38, 0.055, 0.055),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    this.deskHandleHit.userData.widget = { type: 'rigHandle', instance: this };
    handleGroup.add(this.deskHandleHit);

    this.cockpitRoot.add(handleGroup);
  }

  /** Switch between full VR studio room and transparent Quest 3 Mixed Reality Passthrough */
  setPassthroughMode(enabled) {
    this.isPassthrough = !!enabled;
    this.roomGroup.visible = !this.isPassthrough;
    if (this.isPassthrough) {
      this.scene.background = null;
      this.scene.fog = null;
      this.renderer.setClearColor(0x000000, 0);
    } else {
      this.scene.background = this.bgColor;
      this.scene.fog = new THREE.FogExp2(0x070911, 0.085);
      this.renderer.setClearColor(this.bgColor, 1);
    }
  }

  /** Subtle audio-reactive room pulse & woofer motion */
  updateAudioReactive(vu) {
    if (!vu) return;
    const kickPulse = (vu.drum || 0) * 0.012;
    for (let i = 0; i < this.wooferMeshes.length; i++) {
      this.wooferMeshes[i].position.z = 0.122 + kickPulse;
    }
    if (this.coveLights.length >= 2) {
      this.coveLights[0].intensity = 1.6 + (vu.synth || 0) * 1.1;
      this.coveLights[1].intensity = 1.4 + (vu.mod || 0) * 1.2;
    }
  }
}
