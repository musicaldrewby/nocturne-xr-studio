/**
 * Nocturne XR Studio — Tactile 3D Hardware Widgets Library
 *
 * Quest 3 optimized PBR studio hardware controls with high-DPI canvas silkscreen
 * typography, glowing LED rings, velocity-sensitive pads, OLED scopes, and VU meters.
 */

import * as THREE from 'three';

// Shared materials for low draw-call overhead & cohesive studio finish
export const MAT = {
  chassis: new THREE.MeshStandardMaterial({
    color: 0x171a22, roughness: 0.55, metalness: 0.45,
  }),
  faceplate: new THREE.MeshStandardMaterial({
    color: 0x1f232e, roughness: 0.48, metalness: 0.52,
  }),
  walnut: new THREE.MeshStandardMaterial({
    color: 0x4b2e1e, roughness: 0.62, metalness: 0.08,
  }),
  knobBody: new THREE.MeshStandardMaterial({
    color: 0x14171f, roughness: 0.35, metalness: 0.65,
  }),
  knobCap: new THREE.MeshStandardMaterial({
    color: 0x2d3342, roughness: 0.28, metalness: 0.78,
  }),
  chrome: new THREE.MeshStandardMaterial({
    color: 0xb8c2d6, roughness: 0.22, metalness: 0.9,
  }),
  slotDark: new THREE.MeshStandardMaterial({
    color: 0x090b10, roughness: 0.85, metalness: 0.1,
  }),
  pointerWhite: new THREE.MeshBasicMaterial({ color: 0xf6f8ff }),
};

const labelCache = new Map();

export function makeLabelTexture(text, {
  width = 256,
  height = 64,
  fontSize = 26,
  color = '#d8e0f0',
  bg = null,
  align = 'center',
  weight = '600',
  letterSpacing = 0,
} = {}) {
  const key = `${text}|${width}|${height}|${fontSize}|${color}|${bg}|${align}|${weight}`;
  if (labelCache.has(key)) return labelCache.get(key);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (bg) {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.font = `${weight} ${fontSize}px "Segoe UI", system-ui, -apple-system, sans-serif`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  const x = align === 'left' ? 10 : align === 'right' ? width - 10 : width * 0.5;
  ctx.fillText(text, x, height * 0.52);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  labelCache.set(key, tex);
  return tex;
}

export function makeLabelMesh(text, w, h, opts = {}) {
  const tex = makeLabelTexture(text, {
    width: Math.max(128, Math.round(w * 900)),
    height: Math.max(48, Math.round(h * 900)),
    ...opts,
  });
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  mesh.renderOrder = 2;
  return mesh;
}

/**
 * Boutique hardware chassis with walnut end-cheeks, brushed faceplate, title & LED accent bar
 */
export function makeChassis(width, height, depth, title, subtitle, accentHex = 0x38e8ff) {
  const group = new THREE.Group();

  // Main aluminum enclosure
  const body = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), MAT.chassis);
  body.position.z = -depth * 0.5;
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  // Recessed faceplate
  const face = new THREE.Mesh(new THREE.PlaneGeometry(width - 0.016, height - 0.014), MAT.faceplate);
  face.position.z = 0.001;
  face.receiveShadow = true;
  group.add(face);

  // Walnut wood side-cheeks
  const cheekW = 0.018;
  const cheekGeo = new THREE.BoxGeometry(cheekW, height + 0.008, depth + 0.012);
  const leftCheek = new THREE.Mesh(cheekGeo, MAT.walnut);
  leftCheek.position.set(-width * 0.5 - cheekW * 0.5, 0, -depth * 0.5 + 0.004);
  const rightCheek = new THREE.Mesh(cheekGeo, MAT.walnut);
  rightCheek.position.set(width * 0.5 + cheekW * 0.5, 0, -depth * 0.5 + 0.004);
  group.add(leftCheek, rightCheek);

  // Top accent LED bar
  const accentMat = new THREE.MeshBasicMaterial({ color: accentHex });
  const bar = new THREE.Mesh(new THREE.BoxGeometry(width - 0.03, 0.004, 0.004), accentMat);
  bar.position.set(0, height * 0.5 - 0.01, 0.002);
  group.add(bar);

  // Header silkscreen
  const titleMesh = makeLabelMesh(title, width * 0.55, 0.026, {
    fontSize: 30, color: '#f2f5ff', align: 'left', weight: '700',
  });
  titleMesh.position.set(-width * 0.5 + 0.018 + width * 0.275, height * 0.5 - 0.028, 0.0025);
  group.add(titleMesh);

  if (subtitle) {
    const subMesh = makeLabelMesh(subtitle, width * 0.42, 0.018, {
      fontSize: 20, color: '#8fa0bf', align: 'right', weight: '500',
    });
    subMesh.position.set(width * 0.5 - 0.018 - width * 0.21, height * 0.5 - 0.028, 0.0025);
    group.add(subMesh);
  }

  return group;
}

/**
 * Tactile 3D Rotary Knob with glowing 270-degree LED arc & crisp label
 */
export class KnobWidget {
  constructor({
    label,
    min = 0,
    max = 1,
    value = 0.5,
    exp = false,
    step = 0,
    radius = 0.017,
    accentHex = 0x38e8ff,
    format = null,
    midiBind = null,
    onChange = null,
  }) {
    this.label = label;
    this.min = min;
    this.max = max;
    this.exp = exp;
    this.step = step;
    this.format = format;
    this.midiBind = midiBind;
    this.onChange = onChange;

    this.group = new THREE.Group();

    // Base ring LED indicator
    this.ringSegments = 13;
    this.ringMeshes = [];
    const dotGeo = new THREE.CircleGeometry(radius * 0.13, 8);
    this.accentColor = new THREE.Color(accentHex);
    this.dimColor = new THREE.Color(0x283044);

    for (let i = 0; i < this.ringSegments; i++) {
      const t = i / (this.ringSegments - 1);
      const ang = THREE.MathUtils.degToRad(225 - t * 270);
      const m = new THREE.Mesh(dotGeo, new THREE.MeshBasicMaterial({ color: this.dimColor.clone() }));
      m.position.set(Math.cos(ang) * (radius * 1.32), Math.sin(ang) * (radius * 1.32), 0.0025);
      this.group.add(m);
      this.ringMeshes.push(m);
    }

    // Rotating rotor assembly
    this.rotor = new THREE.Group();
    const cyl = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.88, radius, radius * 1.15, 20),
      MAT.knobBody
    );
    cyl.rotation.x = Math.PI * 0.5;
    cyl.position.z = radius * 0.58;
    this.rotor.add(cyl);

    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.72, radius * 0.76, 0.003, 20),
      MAT.knobCap
    );
    cap.rotation.x = Math.PI * 0.5;
    cap.position.z = radius * 1.18;
    this.rotor.add(cap);

    // Crisp pointer notch
    const ptr = new THREE.Mesh(new THREE.BoxGeometry(radius * 0.14, radius * 0.55, 0.004), MAT.pointerWhite);
    ptr.position.set(0, radius * 0.36, radius * 1.24);
    this.rotor.add(ptr);

    this.group.add(this.rotor);

    // Invisible generous collider for effortless VR grab & mouse drag
    this.hitMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 1.5, radius * 1.5, radius * 1.6, 12),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    this.hitMesh.rotation.x = Math.PI * 0.5;
    this.hitMesh.position.z = radius * 0.7;
    this.hitMesh.userData.widget = { type: 'knob', instance: this };
    this.group.add(this.hitMesh);

    // Silkscreen label underneath
    const lbl = makeLabelMesh(label, radius * 4.4, 0.015, {
      fontSize: 20, color: '#bcc7dd', weight: '600',
    });
    lbl.position.set(0, -radius * 1.85, 0.0025);
    this.group.add(lbl);

    this.norm = 0.5;
    this.value = value;
    this.setValue(value, false);
  }

  _valToNorm(v) {
    if (this.exp) {
      const safeMin = Math.max(0.0001, this.min);
      return Math.max(0, Math.min(1, Math.log(Math.max(safeMin, v) / safeMin) / Math.log(this.max / safeMin)));
    }
    return Math.max(0, Math.min(1, (v - this.min) / (this.max - this.min || 1)));
  }

  _normToVal(n) {
    const clamped = Math.max(0, Math.min(1, n));
    let v;
    if (this.exp) {
      const safeMin = Math.max(0.0001, this.min);
      v = safeMin * Math.pow(this.max / safeMin, clamped);
    } else {
      v = this.min + (this.max - this.min) * clamped;
    }
    if (this.step > 0) v = Math.round(v / this.step) * this.step;
    return Math.max(this.min, Math.min(this.max, v));
  }

  setNorm(n, emit = true) {
    this.norm = Math.max(0, Math.min(1, n));
    const newVal = this._normToVal(this.norm);
    const changed = Math.abs(newVal - this.value) > 1e-6;
    this.value = newVal;
    this._updateVisual();
    if (emit && changed && this.onChange) this.onChange(this.value, this);
    return changed;
  }

  setValue(v, emit = false) {
    this.value = Math.max(this.min, Math.min(this.max, v));
    this.norm = this._valToNorm(this.value);
    this._updateVisual();
    if (emit && this.onChange) this.onChange(this.value, this);
  }

  getFormattedValue() {
    if (this.format) return this.format(this.value);
    if (this.step >= 1) return String(Math.round(this.value));
    if (this.max >= 100) return Math.round(this.value) + '';
    return this.value.toFixed(2);
  }

  _updateVisual() {
    // 270 deg sweep: norm 0 -> +135 deg, norm 1 -> -135 deg
    this.rotor.rotation.z = THREE.MathUtils.degToRad(135 - this.norm * 270);
    const litCount = Math.round(this.norm * (this.ringSegments - 1));
    for (let i = 0; i < this.ringSegments; i++) {
      this.ringMeshes[i].material.color.copy(i <= litCount ? this.accentColor : this.dimColor);
    }
  }
}

/**
 * Studio Console Linear Fader (Mixer channels)
 */
export class FaderWidget {
  constructor({
    label,
    min = 0,
    max = 1.2,
    value = 0.85,
    length = 0.11,
    accentHex = 0x38e8ff,
    onChange = null,
  }) {
    this.label = label;
    this.min = min;
    this.max = max;
    this.length = length;
    this.onChange = onChange;
    this.group = new THREE.Group();

    const track = new THREE.Mesh(new THREE.BoxGeometry(0.006, length, 0.004), MAT.slotDark);
    track.position.z = 0.002;
    this.group.add(track);

    this.fillMat = new THREE.MeshBasicMaterial({ color: accentHex });
    this.fill = new THREE.Mesh(new THREE.BoxGeometry(0.004, length, 0.005), this.fillMat);
    this.fill.position.z = 0.003;
    this.group.add(this.fill);

    this.cap = new THREE.Group();
    const capMesh = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.015, 0.014), MAT.knobCap);
    capMesh.position.z = 0.01;
    const capLine = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.0025, 0.002), MAT.pointerWhite);
    capLine.position.z = 0.0175;
    this.cap.add(capMesh, capLine);
    this.group.add(this.cap);

    this.hitMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.032, length + 0.024, 0.028),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    this.hitMesh.position.z = 0.012;
    this.hitMesh.userData.widget = { type: 'fader', instance: this };
    this.group.add(this.hitMesh);

    const lbl = makeLabelMesh(label, 0.058, 0.016, { fontSize: 20, color: '#bcc7dd' });
    lbl.position.set(0, -length * 0.5 - 0.018, 0.0025);
    this.group.add(lbl);

    this.norm = 0.7;
    this.value = value;
    this.setValue(value, false);
  }

  setNorm(n, emit = true) {
    this.norm = Math.max(0, Math.min(1, n));
    const v = this.min + (this.max - this.min) * this.norm;
    const changed = Math.abs(v - this.value) > 1e-5;
    this.value = v;
    this._updateVisual();
    if (emit && changed && this.onChange) this.onChange(this.value, this);
    return changed;
  }

  setValue(v, emit = false) {
    this.value = Math.max(this.min, Math.min(this.max, v));
    this.norm = (this.value - this.min) / (this.max - this.min || 1);
    this._updateVisual();
    if (emit && this.onChange) this.onChange(this.value, this);
  }

  getFormattedValue() {
    return `${Math.round(this.value * 100)}%`;
  }

  _updateVisual() {
    const y = (this.norm - 0.5) * this.length;
    this.cap.position.y = y;
    const h = Math.max(0.002, this.norm * this.length);
    this.fill.scale.y = h / this.length;
    this.fill.position.y = -this.length * 0.5 + h * 0.5;
  }
}

/**
 * Tactile Backlit Hardware Button / Toggle
 */
export class ButtonWidget {
  constructor({
    label,
    width = 0.052,
    height = 0.022,
    active = false,
    accentHex = 0x38e8ff,
    momentary = false,
    onPress = null,
  }) {
    this.label = label;
    this.active = active;
    this.momentary = momentary;
    this.onPress = onPress;
    this.accentColor = new THREE.Color(accentHex);
    this.offColor = new THREE.Color(0x262c3b);

    this.group = new THREE.Group();
    this.mat = new THREE.MeshStandardMaterial({
      color: this.offColor.clone(),
      emissive: this.accentColor.clone(),
      emissiveIntensity: active ? 0.65 : 0.04,
      roughness: 0.42,
      metalness: 0.2,
    });
    this.mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.011), this.mat);
    this.mesh.position.z = 0.0055;
    this.mesh.userData.widget = { type: 'button', instance: this };
    this.group.add(this.mesh);

    this.lblMesh = makeLabelMesh(label, width * 0.94, height * 0.85, {
      fontSize: 20, color: '#f0f4ff', weight: '700',
    });
    this.lblMesh.position.z = 0.0118;
    this.group.add(this.lblMesh);

    this.pressAnim = 0;
    this.setActive(active);
  }

  setLabel(newText) {
    this.label = newText;
    const w = this.lblMesh.geometry.parameters.width;
    const h = this.lblMesh.geometry.parameters.height;
    this.lblMesh.material.map = makeLabelTexture(newText, {
      width: Math.max(128, Math.round(w * 900)),
      height: Math.max(48, Math.round(h * 900)),
      fontSize: 20, color: '#f0f4ff', weight: '700',
    });
    this.lblMesh.material.needsUpdate = true;
  }

  setActive(val) {
    this.active = !!val;
    this.mat.color.copy(this.active ? this.accentColor : this.offColor);
    this.mat.emissiveIntensity = this.active ? 0.62 : 0.03;
  }

  trigger() {
    this.pressAnim = 1.0;
    if (!this.momentary) this.setActive(!this.active);
    if (this.onPress) this.onPress(this.active, this);
  }

  update(dt) {
    if (this.pressAnim > 0) {
      this.pressAnim = Math.max(0, this.pressAnim - dt * 8);
      const z = 0.0055 - this.pressAnim * 0.003;
      this.mesh.position.z = z;
      this.lblMesh.position.z = z + 0.0063;
      if (this.momentary) {
        this.mat.emissiveIntensity = 0.04 + this.pressAnim * 0.8;
      }
    }
  }
}

/**
 * Velocity-Sensitive Silicone Pad (Drum Pads, Sequencer Steps, Isometric Chord Pads)
 */
export class PadWidget {
  constructor({
    label = '',
    width = 0.042,
    height = 0.042,
    colorHex = 0x38e8ff,
    onDown = null,
    onUp = null,
  }) {
    this.label = label;
    this.onDown = onDown;
    this.onUp = onUp;
    this.baseColor = new THREE.Color(colorHex);
    this.idleColor = new THREE.Color(0x1f2533);
    this.isLit = false;
    this.isPlayhead = false;
    this.flash = 0;
    this.isDown = false;

    this.group = new THREE.Group();
    this.mat = new THREE.MeshStandardMaterial({
      color: this.idleColor.clone(),
      emissive: this.baseColor.clone(),
      emissiveIntensity: 0.06,
      roughness: 0.5,
      metalness: 0.1,
    });
    this.mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.012), this.mat);
    this.mesh.position.z = 0.006;
    this.mesh.userData.widget = { type: 'pad', instance: this };
    this.group.add(this.mesh);

    if (label) {
      this.lbl = makeLabelMesh(label, width * 0.9, height * 0.45, {
        fontSize: 20, color: '#eef4ff', weight: '700',
      });
      this.lbl.position.z = 0.0126;
      this.group.add(this.lbl);
    }
  }

  setLit(lit, playhead = false) {
    this.isLit = lit;
    this.isPlayhead = playhead;
    this._syncVisual();
  }

  press(velocity = 0.85) {
    this.isDown = true;
    this.flash = Math.min(1.0, 0.4 + velocity * 0.7);
    this._syncVisual();
    if (this.onDown) this.onDown(velocity, this);
  }

  release() {
    if (!this.isDown) return;
    this.isDown = false;
    this._syncVisual();
    if (this.onUp) this.onUp(this);
  }

  _syncVisual() {
    const intensity = this.isPlayhead
      ? 1.15
      : Math.max(this.flash * 1.1, this.isLit ? 0.52 : 0.05);
    if (this.isPlayhead) {
      this.mat.color.setHex(0xffffff);
      this.mat.emissive.setHex(0xffffff);
    } else {
      this.mat.emissive.copy(this.baseColor);
      this.mat.color.copy(this.isLit || this.flash > 0.2 ? this.baseColor : this.idleColor);
    }
    this.mat.emissiveIntensity = intensity;
    const depthOff = this.isDown ? 0.0035 : 0;
    this.mesh.position.z = 0.006 - depthOff;
    if (this.lbl) this.lbl.position.z = 0.0126 - depthOff;
  }

  update(dt) {
    if (this.flash > 0) {
      this.flash = Math.max(0, this.flash - dt * 4.5);
      this._syncVisual();
    }
  }
}

/**
 * Brushed Chrome 3.5mm Eurorack Patch Jack
 */
export class JackWidget {
  constructor({ id, label, direction = 'out', colorHex = 0xffa838 }) {
    this.id = id;
    this.label = label;
    this.direction = direction; // 'out' or 'in'
    this.colorHex = colorHex;
    this.group = new THREE.Group();

    // Glowing halo ring
    this.haloMat = new THREE.MeshBasicMaterial({
      color: colorHex, transparent: true, opacity: 0.45,
    });
    this.halo = new THREE.Mesh(new THREE.RingGeometry(0.0085, 0.0115, 20), this.haloMat);
    this.halo.position.z = 0.0025;
    this.group.add(this.halo);

    // Chrome hex nut / collar
    const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.0085, 0.007, 6), MAT.chrome);
    nut.rotation.x = Math.PI * 0.5;
    nut.position.z = 0.004;
    this.group.add(nut);

    // Dark socket hole
    const hole = new THREE.Mesh(new THREE.CylinderGeometry(0.0042, 0.0042, 0.008, 12), MAT.slotDark);
    hole.rotation.x = Math.PI * 0.5;
    hole.position.z = 0.0045;
    this.group.add(hole);

    // Generous grab hitbox
    this.hitMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.018, 10, 10),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    this.hitMesh.position.z = 0.006;
    this.hitMesh.userData.widget = { type: 'jack', instance: this };
    this.group.add(this.hitMesh);

    const lbl = makeLabelMesh(label, 0.056, 0.013, {
      fontSize: 18, color: direction === 'out' ? '#ffcf86' : '#a8e6ff', weight: '600',
    });
    lbl.position.set(0, -0.017, 0.0025);
    this.group.add(lbl);
  }

  setHighlight(state) {
    // 0: normal, 1: compatible target, 2: hovered
    if (state === 2) {
      this.haloMat.opacity = 1.0;
      this.halo.scale.setScalar(1.32);
    } else if (state === 1) {
      this.haloMat.opacity = 0.85;
      this.halo.scale.setScalar(1.16);
    } else {
      this.haloMat.opacity = 0.42;
      this.halo.scale.setScalar(1.0);
    }
  }

  getWorldSocketPosition(target = new THREE.Vector3()) {
    this.group.updateWorldMatrix(true, false);
    return target.set(0, 0, 0.009).applyMatrix4(this.group.matrixWorld);
  }
}

/**
 * Live Canvas-Backed Glowing Hardware OLED Display
 */
export class OledDisplayWidget {
  constructor(width, height, pxW = 256, pxH = 112) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = pxW;
    this.canvas.height = pxH;
    this.ctx = this.canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;

    this.group = new THREE.Group();
    const bezel = new THREE.Mesh(new THREE.BoxGeometry(width + 0.01, height + 0.01, 0.006), MAT.slotDark);
    bezel.position.z = 0.002;
    this.group.add(bezel);

    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(width, height),
      new THREE.MeshBasicMaterial({ map: this.texture })
    );
    screen.position.z = 0.0055;
    this.group.add(screen);
  }

  draw(renderFn) {
    renderFn(this.ctx, this.canvas.width, this.canvas.height);
    this.texture.needsUpdate = true;
  }
}

/**
 * 10-Segment Glowing LED Bar-Graph VU Meter
 */
export class VuMeterWidget {
  constructor(height = 0.11, width = 0.011, segments = 10) {
    this.segments = segments;
    this.group = new THREE.Group();
    this.leds = [];

    const segH = (height / segments) * 0.76;
    const stepY = height / segments;
    const geo = new THREE.PlaneGeometry(width, segH);

    for (let i = 0; i < segments; i++) {
      const ratio = i / (segments - 1);
      const col = ratio > 0.82 ? 0xff3b5c : ratio > 0.6 ? 0xffb838 : 0x26f5a8;
      const mat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.15 });
      const m = new THREE.Mesh(geo, mat);
      m.position.set(0, -height * 0.5 + (i + 0.5) * stepY, 0.003);
      this.group.add(m);
      this.leds.push(m);
    }
  }

  setLevel(level) {
    const lit = Math.round(Math.max(0, Math.min(1, level)) * this.segments);
    for (let i = 0; i < this.segments; i++) {
      this.leds[i].material.opacity = i < lit ? 0.96 : 0.12;
    }
  }
}
