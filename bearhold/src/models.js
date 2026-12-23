import * as THREE from 'three';
import {
  FORMS, DNA_DROP_INFO, HUNTER_FAT_MAX, HUNTER_FAT_SCALE_MULT,
} from './config.js?v=20261222z';
import { clamp, lerp, damp, easeInOutQuad } from './utils.js?v=20261222z';

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

const UNIT_SPHERE = new THREE.SphereGeometry(1, 10, 8);
const UNIT_SPHERE_HI = new THREE.SphereGeometry(1, 14, 10);
// Shared across every creature — never dispose these when an entity dies.
UNIT_SPHERE.userData.shared = true;
UNIT_SPHERE_HI.userData.shared = true;

function stdMat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.9,
    metalness: 0,
    flatShading: true,
    ...opts,
  });
}

function addShadow(obj) {
  obj.traverse((o) => {
    if (!o.isMesh) return;
    o.receiveShadow = false;
    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    const bs = o.geometry.boundingSphere;
    const sc = Math.max(Math.abs(o.scale.x), Math.abs(o.scale.y), Math.abs(o.scale.z));
    const radius = (bs ? bs.radius : 1) * sc;
    // Only substantial pieces cast shadows — eyes, claws and teeth skip the
    // shadow pass, which keeps the frame cheap with a dozen animals on screen.
    o.castShadow = radius > 0.17;
  });
  return obj;
}

function formColors(form) {
  const c = form.colors;
  return {
    body: new THREE.Color(c.body),
    bodyDark: new THREE.Color(c.bodyDark),
    belly: new THREE.Color(c.belly),
    muzzle: new THREE.Color(c.muzzle),
    earInner: new THREE.Color(c.earInner),
    eye: new THREE.Color(c.eye),
  };
}

function formShape(form) {
  return {
    scale: form.scale,
    hump: form.hump,
    legThick: form.legThick,
  };
}

// ===========================================================================
// BEAR RIG — shared skeleton with five morphing coats
// ===========================================================================

export class BearModel {
  constructor() {
    const c = FORMS.grizzly.colors;
    this.mats = {
      body: stdMat(c.body),
      bodyDark: stdMat(c.bodyDark),
      belly: stdMat(c.belly),
      muzzle: stdMat(c.muzzle),
      earInner: stdMat(c.earInner),
      eye: new THREE.MeshBasicMaterial({ color: c.eye, toneMapped: false }),
      nose: stdMat(0x1a120e, { roughness: 0.35 }),
      claw: stdMat(0xe8dcc4, { roughness: 0.6 }),
      tooth: stdMat(0xf5efe0, { roughness: 0.45 }),
      mark: stdMat(0xd9cfe6, { roughness: 0.8 }),
    };

    const m = this.mats;
    this.group = new THREE.Group();
    this.group.name = 'bear';

    const bodyGroup = new THREE.Group();
    this.group.add(bodyGroup);

    // Two blended masses give an elongated, powerful bear torso instead of a
    // single round dome: lower hindquarters, deeper chest, distinct shoulders.
    const rump = new THREE.Mesh(UNIT_SPHERE_HI, m.body);
    rump.scale.set(0.62, 0.5, 0.8);
    rump.position.set(0, 1.12, -0.46);
    bodyGroup.add(rump);

    const chest = new THREE.Mesh(UNIT_SPHERE_HI, m.body);
    chest.scale.set(0.76, 0.55, 0.84);
    chest.position.set(0, 1.2, 0.28);
    bodyGroup.add(chest);

    // pale chest / belly fur
    const belly = new THREE.Mesh(UNIT_SPHERE, m.belly);
    belly.scale.set(0.45, 0.34, 0.72);
    belly.position.set(0, 1.02, 0.42);
    bodyGroup.add(belly);

    // shoulder hump (grizzly's signature, scaled by the form) — sits behind
    // the neck so the head and ears stay readable from the back.
    const hump = new THREE.Mesh(UNIT_SPHERE, m.body);
    hump.position.set(0, 1.67, 0.2);
    hump.scale.set(0.62, 0.22, 0.56);
    bodyGroup.add(hump);

    // thick neck connecting chest to head
    const neck = new THREE.Mesh(UNIT_SPHERE, m.body);
    neck.scale.set(0.46, 0.44, 0.46);
    neck.position.set(0, 1.46, 0.76);
    bodyGroup.add(neck);

    // soft shaggy shoulder ruff (rounded fur clumps, not sharp spikes) —
    // shown on grizzly and sloth bear
    const ruff = new THREE.Group();
    ruff.position.set(0, 1.48, 0.42);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      const tuft = new THREE.Mesh(UNIT_SPHERE, m.body);
      tuft.scale.set(0.23, 0.17, 0.25);
      tuft.position.set(Math.cos(a) * 0.40, -0.09 + Math.abs(Math.cos(a)) * 0.10, Math.sin(a) * 0.45);
      tuft.rotation.y = -a;
      ruff.add(tuft);
    }
    bodyGroup.add(ruff);

    // subtle fur tufts along the shoulder ridge
    const backTufts = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.14, 4), m.body);
      tuft.position.set(0, 1.76 - i * 0.04, 0.02 - i * 0.17);
      tuft.rotation.x = -0.7;
      backTufts.add(tuft);
    }
    bodyGroup.add(backTufts);

    // small stubby tail, blending into the rump fur
    const tail = new THREE.Mesh(UNIT_SPHERE, m.body);
    tail.scale.set(0.14, 0.14, 0.12);
    tail.position.set(0, 1.21, -1.23);
    bodyGroup.add(tail);

    // black bear's pale chest crescent
    const blackCrescent = new THREE.Group();
    const crescent = new THREE.Mesh(
      new THREE.TorusGeometry(0.2, 0.06, 6, 14, Math.PI * 1.25),
      m.mark,
    );
    crescent.position.set(0, 1.14, 1.13);
    crescent.rotation.z = Math.PI * 0.875;
    crescent.scale.set(1, 0.95, 0.75);
    blackCrescent.add(crescent);
    bodyGroup.add(blackCrescent);

    // panda saddle band across the shoulders
    const pandaBand = new THREE.Group();
    const bandTop = new THREE.Mesh(UNIT_SPHERE, m.bodyDark);
    bandTop.scale.set(0.68, 0.24, 0.48);
    bandTop.position.set(0, 1.55, 0.28);
    pandaBand.add(bandTop);
    for (const s of [-1, 1]) {
      const bandSide = new THREE.Mesh(UNIT_SPHERE, m.bodyDark);
      bandSide.scale.set(0.22, 0.46, 0.44);
      bandSide.position.set(s * 0.55, 1.3, 0.26);
      pandaBand.add(bandSide);
    }
    bodyGroup.add(pandaBand);

    // sloth bear's cream V-shaped chest blaze
    const slothChest = new THREE.Group();
    for (const s of [-1, 1]) {
      const blaze = new THREE.Mesh(UNIT_SPHERE, m.belly);
      blaze.scale.set(0.17, 0.3, 0.08);
      blaze.position.set(s * 0.15, 1.05, 1.1);
      blaze.rotation.z = -s * 0.52;
      slothChest.add(blaze);
    }
    bodyGroup.add(slothChest);

    // head — carried high enough to read above the shoulders from behind
    const head = new THREE.Group();
    head.position.set(0, 1.66, 1.02);
    bodyGroup.add(head);

    const skull = new THREE.Mesh(UNIT_SPHERE_HI, m.body);
    skull.scale.set(0.43, 0.39, 0.45);
    head.add(skull);

    // broad cheek fluff
    for (const s of [-1, 1]) {
      const cheek = new THREE.Mesh(UNIT_SPHERE, m.body);
      cheek.scale.set(0.21, 0.23, 0.22);
      cheek.position.set(s * 0.26, -0.05, 0.16);
      head.add(cheek);
    }

    const snoutBridge = new THREE.Mesh(UNIT_SPHERE, m.body);
    snoutBridge.scale.set(0.17, 0.14, 0.25);
    snoutBridge.position.set(0, 0.02, 0.35);
    head.add(snoutBridge);

    const snout = new THREE.Mesh(UNIT_SPHERE, m.muzzle);
    snout.scale.set(0.24, 0.2, 0.3);
    snout.position.set(0, -0.09, 0.39);
    head.add(snout);

    const nose = new THREE.Mesh(UNIT_SPHERE, m.nose);
    nose.scale.set(0.115, 0.09, 0.08);
    nose.position.set(0, -0.01, 0.675);
    head.add(nose);

    // lower jaw (opens on attacks)
    const jaw = new THREE.Group();
    jaw.position.set(0, -0.2, 0.33);
    const jawMesh = new THREE.Mesh(UNIT_SPHERE, m.muzzle);
    jawMesh.scale.set(0.18, 0.085, 0.22);
    jawMesh.position.set(0, -0.03, 0.13);
    jaw.add(jawMesh);
    for (const s of [-1, 1]) {
      const fang = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.13, 5), m.tooth);
      fang.position.set(s * 0.1, 0.035, 0.27);
      fang.rotation.x = Math.PI;
      jaw.add(fang);
    }
    head.add(jaw);

    // ears
    const earMeshes = [];
    for (const s of [-1, 1]) {
      const ear = new THREE.Mesh(UNIT_SPHERE, m.body);
      ear.scale.set(0.175, 0.185, 0.105);
      ear.position.set(s * 0.33, 0.33, -0.04);
      head.add(ear);
      earMeshes.push(ear);
      const inner = new THREE.Mesh(UNIT_SPHERE, m.earInner);
      inner.scale.set(0.085, 0.1, 0.045);
      inner.position.set(s * 0.32, 0.325, 0.035);
      head.add(inner);
    }

    // panda eye patches
    const pandaPatches = new THREE.Group();
    for (const s of [-1, 1]) {
      const patch = new THREE.Mesh(UNIT_SPHERE, m.bodyDark);
      patch.scale.set(0.15, 0.17, 0.07);
      patch.position.set(s * 0.2, 0.07, 0.385);
      patch.rotation.z = s * -0.28;
      pandaPatches.add(patch);
    }
    head.add(pandaPatches);

    // eyes, sockets and determined brows
    for (const s of [-1, 1]) {
      const socket = new THREE.Mesh(UNIT_SPHERE, m.nose);
      socket.scale.set(0.075, 0.075, 0.06);
      socket.position.set(s * 0.21, 0.085, 0.365);
      head.add(socket);
      const iris = new THREE.Mesh(UNIT_SPHERE, m.eye);
      iris.scale.setScalar(0.031);
      iris.position.set(s * 0.215, 0.09, 0.428);
      head.add(iris);

      const brow = new THREE.Mesh(UNIT_SPHERE, m.bodyDark);
      brow.scale.set(0.12, 0.032, 0.055);
      brow.position.set(s * 0.21, 0.2, 0.36);
      brow.rotation.z = -s * 0.28;
      head.add(brow);
    }

    // forehead fur tuft
    const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.22, 5), m.body);
    tuft.position.set(0, 0.42, 0.02);
    tuft.rotation.x = -0.25;
    head.add(tuft);

    // legs — each has a haunch, upper leg, paw and front claws
    const legDefs = [
      { x: -0.44, z: 0.62, front: true },
      { x: 0.44, z: 0.62, front: true },
      { x: -0.44, z: -0.62, front: false },
      { x: 0.44, z: -0.62, front: false },
    ];
    const legs = [];
    const upperMeshes = [];
    const claws = [];
    for (const def of legDefs) {
      const leg = new THREE.Group();
      leg.position.set(def.x, 0.98, def.z);

      const haunch = new THREE.Mesh(UNIT_SPHERE, m.body);
      haunch.scale.set(0.25, 0.31, 0.28);
      haunch.position.set(0, 0.02, 0);
      leg.add(haunch);

      const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.205, 0.68, 7), m.body);
      upper.position.y = -0.34;
      leg.add(upper);
      upperMeshes.push(upper);

      const paw = new THREE.Mesh(UNIT_SPHERE, m.bodyDark);
      paw.scale.set(1.04 * 0.23, 0.78 * 0.23, 1.28 * 0.23);
      paw.position.set(0, -0.79, 0.07);
      leg.add(paw);

      if (def.front) {
        for (const cx of [-0.105, 0, 0.105]) {
          const claw = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.16, 4), m.claw);
          claw.position.set(cx, -0.85, 0.32);
          claw.rotation.x = 1.25;
          leg.add(claw);
          claws.push(claw);
        }
      }
      this.group.add(leg);
      legs.push({ group: leg, upper, paw, front: def.front });
    }

    addShadow(this.group);

    this.parts = {
      bodyGroup, rump, chest, belly, hump, neck, tail, head, jaw, legs,
      ruff, backTufts, blackCrescent, pandaBand, slothChest, pandaPatches,
      claws, upperMeshes, earMeshes,
    };
    this.form = FORMS.grizzly;
    this.featureFormId = 'grizzly';
    this.shape = formShape(FORMS.grizzly);
    this.fromShape = { ...this.shape };
    this.toShape = { ...this.shape };
    this.colors = formColors(FORMS.grizzly);
    this.fromColors = this.colors;
    this.toColors = this.colors;
    this.morphing = false;
    this.morphT = 1;
    this.morphDur = 0.5;
    this.morphSquash = 0;
    this.morphGlow = 0;
    this.hurtFlash = 0;
    this.glowColor = new THREE.Color(FORMS.grizzly.glow);
    this.phase = 0;
    this.tmpColor = new THREE.Color();

    this._applyColors(this.colors);
    this._applyShape(this.shape);
    this._applyFormExtras('grizzly');
  }

  _applyColors(c) {
    this.mats.body.color.copy(c.body);
    this.mats.bodyDark.color.copy(c.bodyDark);
    this.mats.belly.color.copy(c.belly);
    this.mats.muzzle.color.copy(c.muzzle);
    this.mats.earInner.color.copy(c.earInner);
    this.mats.eye.color.copy(c.eye);
  }

  _applyShape(shape) {
    const p = this.parts;
    const humpAmt = Math.max(0.06, shape.hump);
    p.hump.scale.set(0.62, 0.22 * humpAmt, 0.56);
    p.hump.position.set(0, 1.64 + 0.05 * humpAmt, 0.2);
    for (const leg of p.legs) {
      leg.upper.scale.set(shape.legThick, 1, shape.legThick);
      leg.paw.scale.set(1.04 * 0.23 * shape.legThick, 0.78 * 0.23, 1.28 * 0.23 * shape.legThick);
    }
  }

  _applyFormExtras(formId) {
    this.featureFormId = formId;
    const p = this.parts;
    const form = FORMS[formId] || FORMS.grizzly;
    const panda = formId === 'panda';
    const sloth = formId === 'sloth';
    const grizzly = formId === 'grizzly';

    p.pandaBand.visible = panda;
    p.pandaPatches.visible = panda;
    p.blackCrescent.visible = formId === 'black';
    p.slothChest.visible = sloth;
    p.ruff.visible = grizzly || sloth;

    // The grizzly carries a much heavier hindquarter/back mass than the
    // chest, giving the classic sloping bear silhouette; the other coats
    // keep the balanced torso proportions.
    if (grizzly) {
      p.rump.scale.set(0.88, 0.68, 0.95);
      p.rump.position.set(0, 1.16, -0.42);
      p.chest.scale.set(0.63, 0.46, 0.76);
      p.chest.position.set(0, 1.12, 0.36);
      p.tail.position.set(0, 1.22, -1.43);
    } else {
      p.rump.scale.set(0.62, 0.5, 0.8);
      p.rump.position.set(0, 1.12, -0.46);
      p.chest.scale.set(0.76, 0.55, 0.84);
      p.chest.position.set(0, 1.2, 0.28);
      p.tail.position.set(0, 1.21, -1.23);
    }
    // The ridge tufts poked through the back as dark slivers from behind;
    // the smooth shoulder silhouette reads cleaner without them.
    p.backTufts.visible = false;

    if (sloth) {
      p.ruff.scale.set(1.12, 1.2, 1.08);
      p.ruff.position.set(0, 1.46, 0.36);
    } else if (grizzly) {
      p.ruff.scale.set(0.98, 0.92, 0.98);
      p.ruff.position.set(0, 1.46, 0.4);
    } else {
      p.ruff.scale.set(0.84, 0.72, 0.86);
    }
    p.ruff.children.forEach((tuft) => {
      tuft.material = this.mats.body;
    });
    p.backTufts.children.forEach((tuft) => {
      tuft.scale.setScalar(sloth ? 1.3 : 1);
      tuft.material = this.mats.body;
    });

    // panda's limbs and ears are black; other forms use body fur on the legs.
    for (const upper of p.upperMeshes) upper.material = panda ? this.mats.bodyDark : this.mats.body;
    for (const ear of p.earMeshes) ear.material = panda ? this.mats.bodyDark : this.mats.body;

    const clawScale = (form.claws || 1) * 1.05;
    for (const claw of p.claws) {
      claw.scale.set(1, clawScale, clawScale);
      claw.rotation.x = sloth ? 0.95 : grizzly ? 1.28 : 1.22;
    }
  }

  setForm(form) {
    this.form = form;
    this.colors = formColors(form);
    this.shape = formShape(form);
    this._applyColors(this.colors);
    this._applyShape(this.shape);
    this._applyFormExtras(form.id);
    this.group.scale.setScalar(this.shape.scale);
    this.morphing = false;
    this.morphT = 1;
    this.morphSquash = 0;
    this.morphGlow = 0;
  }

  morphTo(form) {
    this.fromColors = {
      body: this.mats.body.color.clone(),
      bodyDark: this.mats.bodyDark.color.clone(),
      belly: this.mats.belly.color.clone(),
      muzzle: this.mats.muzzle.color.clone(),
      earInner: this.mats.earInner.color.clone(),
      eye: this.mats.eye.color.clone(),
    };
    this.toColors = formColors(form);
    this.fromShape = { ...this.shape };
    this.toShape = formShape(form);
    this.colors = formColors(form);
    this.form = form;
    this.morphT = 0;
    this.morphDur = form.morphDuration;
    this.morphing = true;
    this.glowColor.set(form.glow);
    this._applyFormExtras(form.id);
  }

  flashHurt() {
    this.hurtFlash = 1;
  }

  update(dt, time, anim = {}) {
    const {
      moving = false,
      speedNorm = 0,
      attackP = -1,
      channeling = false,
      dashing = false,
    } = anim;

    const p = this.parts;

    // ---- coat morphing
    if (this.morphing) {
      this.morphT = Math.min(1, this.morphT + dt / this.morphDur);
      const e = easeInOutQuad(this.morphT);
      this.mats.body.color.lerpColors(this.fromColors.body, this.toColors.body, e);
      this.mats.bodyDark.color.lerpColors(this.fromColors.bodyDark, this.toColors.bodyDark, e);
      this.mats.belly.color.lerpColors(this.fromColors.belly, this.toColors.belly, e);
      this.mats.muzzle.color.lerpColors(this.fromColors.muzzle, this.toColors.muzzle, e);
      this.mats.earInner.color.lerpColors(this.fromColors.earInner, this.toColors.earInner, e);
      this.mats.eye.color.lerpColors(this.fromColors.eye, this.toColors.eye, e);
      this.shape.scale = lerp(this.fromShape.scale, this.toShape.scale, e);
      this.shape.hump = lerp(this.fromShape.hump, this.toShape.hump, e);
      this.shape.legThick = lerp(this.fromShape.legThick, this.toShape.legThick, e);
      this._applyShape(this.shape);
      this.morphSquash = Math.sin(Math.PI * this.morphT);
      this.morphGlow = this.morphSquash;
      if (this.morphT >= 1) {
        this.morphing = false;
        this.morphSquash = 0;
        this.morphGlow = 0;
      }
    } else {
      this.morphSquash = 0;
      this.morphGlow = 0;
    }

    // ---- emissive glow: morph flash or hurt flash
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 3.5);
    let emissiveIntensity = 0;
    if (this.hurtFlash > 0.01) {
      this.tmpColor.set(0xff3a25);
      emissiveIntensity = this.hurtFlash * 0.8;
    } else if (this.morphGlow > 0.01) {
      this.tmpColor.copy(this.glowColor);
      emissiveIntensity = this.morphGlow * 0.85;
    }
    for (const key of ['body', 'bodyDark', 'belly', 'muzzle', 'earInner']) {
      const mat = this.mats[key];
      if (emissiveIntensity > 0.01) {
        mat.emissive.copy(this.tmpColor);
        mat.emissiveIntensity = emissiveIntensity;
      } else {
        mat.emissiveIntensity = 0;
      }
    }

    // ---- root scale (coat size + morph squash + dash stretch)
    const sh = this.shape;
    let sx = sh.scale * (1 - 0.16 * this.morphSquash);
    let sy = sh.scale * (1 + 0.13 * this.morphSquash);
    let sz = sh.scale * (1 - 0.16 * this.morphSquash);
    if (dashing) {
      sx *= 0.93;
      sy *= 0.93;
      sz *= 1.17;
    }
    this.group.scale.set(sx, sy, sz);

    // ---- gait / idle animation
    if (moving) this.phase += dt * (5.4 + speedNorm * 9.5);
    const bob = moving ? Math.sin(this.phase * 2) * 0.05 : Math.sin(time * 1.6) * 0.018;
    let rotX = moving ? 0.025 + Math.sin(this.phase * 2) * 0.012 : 0;
    let rotZ = moving ? Math.sin(this.phase) * 0.035 : 0;
    let posZ = 0;
    let posY = bob;
    let headX = Math.sin(time * 1.3) * 0.03;
    let headY = Math.sin(time * 0.7) * 0.08;
    let jawTarget = 0;

    const legTargets = moving
      ? [Math.sin(this.phase) * 0.58, -Math.sin(this.phase) * 0.58, -Math.sin(this.phase) * 0.58, Math.sin(this.phase) * 0.58]
      : [0, 0, 0, 0];

    if (attackP >= 0) {
      const sw = Math.sin(clamp(attackP, 0, 1) * Math.PI);
      posZ += sw * 0.42;
      rotX += sw * 0.1;
      legTargets[1] += -1.35 * sw;
      legTargets[0] += -0.55 * sw;
      legTargets[2] += 0.25 * sw;
      headX += 0.22 * sw;
      jawTarget = 0.38 * sw;
    }

    if (channeling) {
      rotX += 0.12;
      headX += 0.32;
      posY -= 0.05;
      rotZ += Math.sin(time * 3) * 0.015;
    }

    if (dashing) {
      rotX += 0.24;
      posZ += 0.05;
    }

    p.bodyGroup.position.set(0, posY, posZ);
    p.bodyGroup.rotation.x = damp(p.bodyGroup.rotation.x, rotX, 16, dt);
    p.bodyGroup.rotation.z = damp(p.bodyGroup.rotation.z, rotZ, 14, dt);

    p.head.rotation.x = damp(p.head.rotation.x, headX, 10, dt);
    p.head.rotation.y = damp(p.head.rotation.y, headY, 6, dt);
    p.jaw.rotation.x = damp(p.jaw.rotation.x, jawTarget, 22, dt);

    for (let i = 0; i < p.legs.length; i++) {
      const leg = p.legs[i];
      leg.group.rotation.x = damp(leg.group.rotation.x, legTargets[i], 18, dt);
    }

    p.tail.rotation.y = Math.sin(time * 2.1 + this.phase * 0.4) * 0.22;
  }
}

// ===========================================================================
// QUADRUPEDS — wolf, boar, elk, rabbit (+ infected and guardian variants)
// ===========================================================================

const INFECTED_COLORS = {
  wolf: { body: 0x56604f, dark: 0x383f35, belly: 0x707960, leg: 0x454d3e, eye: 0xff5b3d },
  boar: { body: 0x4d4636, dark: 0x2f2b20, belly: 0x5f5945, leg: 0x3a3529, eye: 0xff7442 },
  elk: { body: 0x5a5746, dark: 0x37342b, belly: 0x6d6954, leg: 0x47443a, eye: 0xff4f35 },
  rabbit: { body: 0x5f6453, dark: 0x404539, belly: 0x747963, leg: 0x474c3e, eye: 0xff4a36 },
};

const GUARDIAN_COLORS = {
  wolf: { body: 0x8e99aa, dark: 0x394250, belly: 0xf1e5c8, leg: 0x4d5666, eye: 0xffd76a, antler: 0xf6d98c },
  boar: { body: 0x9a7249, dark: 0x4a3320, belly: 0xe8d1a6, leg: 0x563d27, eye: 0xffe08a, antler: 0xf3dfb5 },
  elk: { body: 0xcfa46c, dark: 0x5f462b, belly: 0xf4e1c0, leg: 0x75583a, eye: 0xffe08a, antler: 0xf6d98c },
  rabbit: { body: 0xd7c4a6, dark: 0xa89478, belly: 0xfff4df, leg: 0xb8a487, eye: 0xffe08a, antler: 0xf6d98c },
};

const QUAD_SPECS = {
  wolf: {
    colors: { body: 0x7b8494, dark: 0x4f5765, belly: 0xb9c1cc, leg: 0x626b79 },
    body: { rx: 0.36, ry: 0.42, rz: 0.82, y: 0.9 },
    legs: { topY: 0.72, len: 0.68, rad: 0.095, x: 0.24, z: 0.48 },
    head: { y: 1.16, z: 0.86, r: 0.29, sx: 1.0, sy: 0.95, sz: 1.02 },
    snout: { r: 0.14, sx: 0.9, sy: 0.75, sz: 1.75, y: -0.07, z: 0.28 },
    eyeSize: 0.048,
    height: 1.55,
  },
  boar: {
    colors: { body: 0xa9764b, dark: 0x6f4a2c, belly: 0xc7986a, leg: 0x5a3c24 },
    body: { rx: 0.47, ry: 0.43, rz: 0.68, y: 0.72 },
    legs: { topY: 0.5, len: 0.47, rad: 0.115, x: 0.27, z: 0.4 },
    head: { y: 0.72, z: 0.79, r: 0.3, sx: 1.05, sy: 0.92, sz: 0.95 },
    snout: { r: 0.16, sx: 1.0, sy: 0.75, sz: 0.95, y: -0.09, z: 0.3 },
    eyeSize: 0.052,
    height: 1.2,
  },
  elk: {
    colors: { body: 0xb98b58, dark: 0x6e5233, belly: 0xdfc193, leg: 0x7c5d3c, antler: 0xdcc7a2 },
    body: { rx: 0.48, ry: 0.5, rz: 0.78, y: 1.26 },
    legs: { topY: 1.0, len: 0.96, rad: 0.09, x: 0.28, z: 0.52 },
    head: { y: 1.5, z: 0.5, r: 0.26, sx: 0.92, sy: 0.95, sz: 1.05, pivotY: 1.56, pivotZ: 0.52, neckLen: 0.62 },
    snout: { r: 0.14, sx: 0.88, sy: 0.76, sz: 1.45, y: -0.05, z: 0.26 },
    eyeSize: 0.05,
    height: 2.5,
  },
  rabbit: {
    colors: { body: 0xcbb99f, dark: 0x9c8a70, belly: 0xf0e7d6, leg: 0xa8967c },
    body: { rx: 0.17, ry: 0.18, rz: 0.24, y: 0.27 },
    legs: null,
    head: { y: 0.4, z: 0.19, r: 0.125, sx: 0.95, sy: 0.95, sz: 1.0 },
    snout: { r: 0.07, sx: 0.85, sy: 0.75, sz: 1.2, y: -0.03, z: 0.1 },
    eyeSize: 0.032,
    height: 0.62,
  },
};

export function createQuadruped(species, { infected = false, guardian = false } = {}) {
  const spec = QUAD_SPECS[species];
  const colors = infected
    ? INFECTED_COLORS[species]
    : guardian
      ? GUARDIAN_COLORS[species]
      : spec.colors;
  const bodyMat = stdMat(colors.body);
  const darkMat = stdMat(colors.dark);
  const bellyMat = stdMat(colors.belly);
  const legMat = stdMat(colors.leg);
  const noseMat = stdMat(0x17110d, { roughness: 0.4 });
  const eyeMat = new THREE.MeshBasicMaterial({
    color: infected ? colors.eye : guardian ? colors.eye : 0x15111a,
    toneMapped: false,
  });
  const boneMat = stdMat(
    species === 'elk' ? (infected ? 0x7c7565 : (colors.antler || 0xdcc7a2)) : 0xe6dcc6,
    { roughness: guardian ? 0.35 : 0.6, metalness: guardian ? 0.25 : 0 },
  );
  const armorMat = stdMat(guardian ? 0x6d7469 : 0x444444, { roughness: 0.5, metalness: 0.35 });
  const runeMat = new THREE.MeshBasicMaterial({ color: 0xffdf8a, toneMapped: false });

  const group = new THREE.Group();
  group.name = `${guardian ? 'guardian-' : infected ? 'infected-' : ''}${species}`;
  const bodyGroup = new THREE.Group();
  group.add(bodyGroup);

  // torso
  const torso = new THREE.Mesh(UNIT_SPHERE_HI, bodyMat);
  torso.scale.set(spec.body.rx, spec.body.ry, spec.body.rz);
  torso.position.set(0, spec.body.y, 0);
  bodyGroup.add(torso);

  // lighter underside
  const belly = new THREE.Mesh(UNIT_SPHERE, bellyMat);
  belly.scale.set(spec.body.rx * 0.72, spec.body.ry * 0.62, spec.body.rz * 0.82);
  belly.position.set(0, spec.body.y - spec.body.ry * 0.32, 0.02);
  bodyGroup.add(belly);

  // legs (except rabbit, which gets tiny paws)
  const legs = [];
  if (spec.legs) {
    const lg = spec.legs;
    const legPositions = [
      { x: -lg.x, z: lg.z },
      { x: lg.x, z: lg.z },
      { x: -lg.x, z: -lg.z },
      { x: lg.x, z: -lg.z },
    ];
    for (const lp of legPositions) {
      const leg = new THREE.Group();
      leg.position.set(lp.x, lg.topY, lp.z);
      const upper = new THREE.Mesh(new THREE.CylinderGeometry(lg.rad * 0.8, lg.rad, lg.len, 6), legMat);
      upper.position.y = -lg.len / 2;
      leg.add(upper);
      const paw = new THREE.Mesh(UNIT_SPHERE, darkMat);
      paw.scale.set(lg.rad * 1.35, lg.rad * 0.85, lg.rad * 1.7);
      paw.position.set(0, -lg.len + lg.rad * 0.2, lg.rad * 0.4);
      leg.add(paw);
      group.add(leg);
      legs.push(leg);
    }
  } else {
    for (const s of [-1, 1]) {
      const paw = new THREE.Mesh(UNIT_SPHERE, darkMat);
      paw.scale.set(0.075, 0.05, 0.14);
      paw.position.set(s * 0.1, 0.06, s > 0 ? 0.15 : -0.05);
      bodyGroup.add(paw);
    }
  }

  // head (and neck for elk)
  let headPivot;
  let headParent = bodyGroup;
  if (spec.head.neckLen) {
    const neckGroup = new THREE.Group();
    neckGroup.position.set(0, spec.head.pivotY, spec.head.pivotZ);
    neckGroup.rotation.x = 0.5;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(spec.head.r * 0.58, spec.head.r * 0.72, spec.head.neckLen, 7), bodyMat);
    neck.position.y = spec.head.neckLen / 2;
    neckGroup.add(neck);
    const mane = new THREE.Mesh(UNIT_SPHERE, darkMat);
    mane.scale.set(spec.head.r * 0.5, spec.head.neckLen * 0.42, spec.head.r * 0.42);
    mane.position.set(0, spec.head.neckLen * 0.55, -spec.head.r * 0.25);
    neckGroup.add(mane);
    bodyGroup.add(neckGroup);

    const headGroup = new THREE.Group();
    headGroup.position.set(0, spec.head.neckLen, 0);
    neckGroup.add(headGroup);
    headPivot = neckGroup;
    headParent = headGroup;

    const skull = new THREE.Mesh(UNIT_SPHERE_HI, bodyMat);
    skull.scale.set(spec.head.r * spec.head.sx, spec.head.r * spec.head.sy, spec.head.r * spec.head.sz);
    headGroup.add(skull);

    const snout = new THREE.Mesh(UNIT_SPHERE, bellyMat);
    snout.scale.set(spec.snout.r * spec.snout.sx, spec.snout.r * spec.snout.sy, spec.snout.r * spec.snout.sz);
    snout.position.set(0, spec.snout.y, spec.snout.z);
    headGroup.add(snout);

    const nose = new THREE.Mesh(UNIT_SPHERE, noseMat);
    nose.scale.setScalar(spec.snout.r * 0.32);
    nose.position.set(0, spec.snout.y + 0.01, spec.snout.z + spec.snout.r * spec.snout.sz * 0.85);
    headGroup.add(nose);

    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(UNIT_SPHERE, eyeMat);
      eye.scale.setScalar(spec.eyeSize * (infected || guardian ? 1.35 : 1));
      eye.position.set(s * spec.head.r * 0.56, spec.head.r * 0.18, spec.head.r * spec.head.sz * 0.78);
      headGroup.add(eye);

      const ear = new THREE.Mesh(UNIT_SPHERE, darkMat);
      ear.scale.set(spec.head.r * 0.28, spec.head.r * 0.6, spec.head.r * 0.16);
      ear.position.set(s * spec.head.r * 0.82, spec.head.r * 0.35, -spec.head.r * 0.05);
      ear.rotation.z = -s * 0.9;
      headGroup.add(ear);
    }

    // antlers
    const antlerScale = guardian ? 1.22 : 1;
    for (const s of [-1, 1]) {
      const antler = new THREE.Group();
      antler.position.set(s * 0.09, spec.head.r * 0.72, -0.03);
      antler.rotation.z = -s * 0.52;
      antler.rotation.x = -0.12;
      antler.scale.setScalar(antlerScale);
      const beamGeo = new THREE.CylinderGeometry(0.026, 0.036, 0.62, 5).translate(0, 0.31, 0);
      antler.add(new THREE.Mesh(beamGeo, boneMat));
      const tineGeo = new THREE.CylinderGeometry(0.018, 0.028, 0.3, 5).translate(0, 0.15, 0);
      const t1 = new THREE.Mesh(tineGeo, boneMat);
      t1.position.set(0, 0.2, 0);
      t1.rotation.z = s * 1.05;
      t1.rotation.x = -0.2;
      antler.add(t1);
      const t2 = new THREE.Mesh(tineGeo, boneMat);
      t2.position.set(0, 0.38, 0);
      t2.rotation.z = s * 0.85;
      t2.rotation.x = -0.35;
      t2.scale.setScalar(0.85);
      antler.add(t2);
      const t3 = new THREE.Mesh(tineGeo, boneMat);
      t3.position.set(0, 0.46, 0.02);
      t3.rotation.x = -0.95;
      t3.scale.setScalar(0.6);
      antler.add(t3);
      if (guardian) {
        const t4 = new THREE.Mesh(tineGeo, boneMat);
        t4.position.set(0, 0.55, 0.02);
        t4.rotation.z = -s * 0.55;
        t4.rotation.x = -0.25;
        t4.scale.setScalar(0.75);
        antler.add(t4);
      }
      headGroup.add(antler);
      if (guardian) {
        const gem = new THREE.Mesh(UNIT_SPHERE, runeMat);
        gem.scale.setScalar(0.055);
        gem.position.set(s * 0.13, 0.36, 0.06);
        antler.add(gem);
      }
    }
  } else {
    const headGroup = new THREE.Group();
    headGroup.position.set(0, spec.head.y, spec.head.z);
    bodyGroup.add(headGroup);
    headPivot = headGroup;
    headParent = headGroup;

    const skull = new THREE.Mesh(UNIT_SPHERE_HI, bodyMat);
    skull.scale.set(spec.head.r * spec.head.sx, spec.head.r * spec.head.sy, spec.head.r * spec.head.sz);
    headGroup.add(skull);

    const snout = new THREE.Mesh(UNIT_SPHERE, species === 'boar' ? darkMat : bellyMat);
    snout.scale.set(spec.snout.r * spec.snout.sx, spec.snout.r * spec.snout.sy, spec.snout.r * spec.snout.sz);
    snout.position.set(0, spec.snout.y, spec.snout.z);
    headGroup.add(snout);

    const nose = new THREE.Mesh(UNIT_SPHERE, noseMat);
    nose.scale.setScalar(spec.snout.r * 0.32);
    nose.position.set(0, spec.snout.y + 0.01, spec.snout.z + spec.snout.r * spec.snout.sz * 0.85);
    headGroup.add(nose);

    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(UNIT_SPHERE, eyeMat);
      eye.scale.setScalar(spec.eyeSize * (infected || guardian ? 1.35 : 1));
      eye.position.set(s * spec.head.r * 0.55, spec.head.r * 0.18, spec.head.r * spec.head.sz * 0.78);
      headGroup.add(eye);

      if (species === 'wolf') {
        const ear = new THREE.Mesh(new THREE.ConeGeometry(spec.head.r * 0.34, spec.head.r * 1.05, 4), darkMat);
        ear.position.set(s * spec.head.r * 0.58, spec.head.r * 0.95, -0.02);
        ear.rotation.z = -s * 0.22;
        ear.rotation.x = -0.1;
        headGroup.add(ear);
      } else if (species === 'boar') {
        const ear = new THREE.Mesh(new THREE.ConeGeometry(spec.head.r * 0.36, spec.head.r * 0.75, 4), darkMat);
        ear.position.set(s * spec.head.r * 0.68, spec.head.r * 0.78, -0.04);
        ear.rotation.z = -s * 0.55;
        ear.rotation.x = -0.45;
        headGroup.add(ear);

        const tusk = new THREE.Mesh(new THREE.ConeGeometry(guardian ? 0.045 : 0.032, guardian ? 0.32 : 0.22, 5), boneMat);
        tusk.position.set(s * 0.125, -0.12, 0.4);
        tusk.rotation.x = -0.55;
        tusk.rotation.z = -s * 0.35;
        headGroup.add(tusk);
      } else if (species === 'rabbit') {
        const ear = new THREE.Mesh(UNIT_SPHERE, bodyMat);
        ear.scale.set(0.048, 0.18, 0.032);
        ear.position.set(s * 0.06, 0.56, 0.08);
        ear.rotation.x = -0.25;
        ear.rotation.z = -s * 0.14;
        headGroup.add(ear);
        const inner = new THREE.Mesh(UNIT_SPHERE, bellyMat);
        inner.scale.set(0.024, 0.13, 0.02);
        inner.position.set(s * 0.06, 0.555, 0.105);
        inner.rotation.x = -0.25;
        inner.rotation.z = -s * 0.14;
        headGroup.add(inner);
      }
    }

    if (species === 'wolf') {
      for (const s of [-1, 1]) {
        const cheek = new THREE.Mesh(UNIT_SPHERE, bellyMat);
        cheek.scale.set(0.12, 0.16, 0.1);
        cheek.position.set(s * 0.21, -0.08, 0.13);
        headGroup.add(cheek);
      }
    }
  }

  // tails
  if (species === 'wolf') {
    const tail = new THREE.Mesh(UNIT_SPHERE, darkMat);
    tail.scale.set(0.14, 0.44, 0.13);
    tail.position.set(0, 1.02, -0.9);
    tail.rotation.x = -1.05;
    bodyGroup.add(tail);
  } else if (species === 'elk') {
    const tail = new THREE.Mesh(UNIT_SPHERE, bellyMat);
    tail.scale.set(0.085, 0.16, 0.075);
    tail.position.set(0, 1.42, -0.79);
    tail.rotation.x = 0.45;
    bodyGroup.add(tail);
  } else if (species === 'boar') {
    const tail = new THREE.Mesh(UNIT_SPHERE, darkMat);
    tail.scale.setScalar(0.065);
    tail.position.set(0, 0.86, -0.68);
    bodyGroup.add(tail);

    for (let i = 0; i < 5; i++) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.07, guardian ? 0.26 : 0.17, 4), darkMat);
      spike.position.set(0, 1.1 - Math.abs(i - 2) * 0.025, -0.34 + i * 0.16);
      spike.rotation.x = -0.25;
      bodyGroup.add(spike);
    }
  } else if (species === 'rabbit') {
    const tail = new THREE.Mesh(UNIT_SPHERE, bellyMat);
    tail.scale.setScalar(0.08);
    tail.position.set(0, 0.3, -0.25);
    bodyGroup.add(tail);
  }

  // infected boils / glowing growths
  if (infected) {
    const pusMat = new THREE.MeshBasicMaterial({ color: species === 'rabbit' ? 0xff6a4a : 0xcf6dff, toneMapped: false });
    const spots = [
      [-0.14, 0.8, 0.1], [0.16, 0.82, -0.14], [0.02, 0.86, 0.24],
    ];
    for (const sp of spots) {
      const pus = new THREE.Mesh(UNIT_SPHERE, pusMat);
      const s = 0.055 + Math.random() * 0.035;
      pus.scale.setScalar(s);
      pus.position.set(sp[0] * spec.body.rx * 2.2, spec.body.y + spec.body.ry * 0.72 + sp[1] * 0.12, sp[2] * spec.body.rz * 2);
      bodyGroup.add(pus);
    }
  }

  // guardian form — bark-and-stone barding, glowing runes and a proud mantle
  if (guardian) {
    const by = spec.body.y;
    const rx = spec.body.rx;
    const ry = spec.body.ry;
    const rz = spec.body.rz;
    const plates = [
      { z: rz * 0.34, sy: ry * 0.28, sx: rx * 0.82, sz: rz * 0.3 },
      { z: 0, sy: ry * 0.32, sx: rx * 0.9, sz: rz * 0.26 },
      { z: -rz * 0.38, sy: ry * 0.26, sx: rx * 0.78, sz: rz * 0.28 },
    ];
    for (const p of plates) {
      const plate = new THREE.Mesh(UNIT_SPHERE, armorMat);
      plate.scale.set(p.sx, p.sy, p.sz);
      plate.position.set(0, by + ry * 0.72, p.z);
      bodyGroup.add(plate);
      const rune = new THREE.Mesh(UNIT_SPHERE, runeMat);
      rune.scale.set(0.045, 0.03, 0.07);
      rune.position.set(0, by + ry * 0.72 + p.sy * 0.86, p.z);
      bodyGroup.add(rune);
    }
    for (const s of [-1, 1]) {
      const side = new THREE.Mesh(UNIT_SPHERE, armorMat);
      side.scale.set(rx * 0.18, ry * 0.62, rz * 0.46);
      side.position.set(s * rx * 0.86, by + ry * 0.18, 0);
      bodyGroup.add(side);
      const shoulderRune = new THREE.Mesh(UNIT_SPHERE, runeMat);
      shoulderRune.scale.setScalar(0.042);
      shoulderRune.position.set(s * rx * 0.96, by + ry * 0.5, rz * 0.16);
      bodyGroup.add(shoulderRune);

      // proud golden mantle feathers / bark fronds behind the shoulders
      for (let k = 0; k < 3; k++) {
        const frond = new THREE.Mesh(new THREE.ConeGeometry(rx * 0.14, ry * (0.7 + k * 0.12), 4), boneMat);
        frond.position.set(s * rx * (0.55 + k * 0.08), by + ry * (0.72 + k * 0.08), -rz * (0.22 + k * 0.12));
        frond.rotation.x = -0.85 - k * 0.16;
        frond.rotation.z = s * (0.28 + k * 0.1);
        bodyGroup.add(frond);
      }
    }
    group.scale.setScalar(1.1);
  }

  addShadow(group);

  let phase = 0;
  const baseHeadX = species === 'elk' ? 0.05 : 0;

  const model = {
    group,
    height: spec.height * (guardian ? 1.12 : 1),
    update(dt, time, anim = {}) {
      const { moving = false, attackP = -1 } = anim;
      if (species === 'rabbit') {
        if (moving) phase += dt * 14;
        const hop = moving ? Math.abs(Math.sin(phase)) * 0.17 : 0;
        bodyGroup.position.y = hop;
        bodyGroup.rotation.x = moving ? Math.sin(phase * 2) * 0.06 : 0;
        if (attackP >= 0) {
          const sw = Math.sin(clamp(attackP, 0, 1) * Math.PI);
          bodyGroup.position.z = sw * 0.16;
          headPivot.rotation.x = sw * 0.3;
        } else {
          bodyGroup.position.z = 0;
          headPivot.rotation.x = damp(headPivot.rotation.x, 0, 12, dt);
        }
        return;
      }

      if (moving) phase += dt * (species === 'elk' ? 6.4 : species === 'boar' ? 7.6 : 9.2);
      const bob = moving ? Math.sin(phase * 2) * 0.025 : Math.sin(time * 1.5) * 0.012;
      bodyGroup.position.y = damp(bodyGroup.position.y, bob, 12, dt);
      bodyGroup.rotation.z = moving ? Math.sin(phase) * 0.028 : 0;
      bodyGroup.rotation.x = moving ? Math.sin(phase * 2) * 0.018 : 0;

      for (let i = 0; i < legs.length; i++) {
        const sign = i === 0 || i === 3 ? 1 : -1;
        const target = moving ? Math.sin(phase) * 0.52 * sign : 0;
        legs[i].rotation.x = damp(legs[i].rotation.x, target, 14, dt);
      }

      headPivot.rotation.x = damp(
        headPivot.rotation.x,
        baseHeadX + Math.sin(time * 1.3 + phase * 0.15) * 0.035,
        8,
        dt,
      );
      headPivot.rotation.y = Math.sin(time * 0.65 + (species === 'wolf' ? 1 : 2)) * 0.07;

      if (attackP >= 0) {
        const sw = Math.sin(clamp(attackP, 0, 1) * Math.PI);
        bodyGroup.position.z = sw * 0.28;
        headPivot.rotation.x += sw * 0.32;
      } else {
        bodyGroup.position.z = damp(bodyGroup.position.z, 0, 20, dt);
      }
    },
  };
  return model;
}

// ===========================================================================
// HUMANOID ZOMBIES — walkers, runners, brutes
// ===========================================================================

const HUMANOID_PALETTES = {
  walker: { skin: 0x62795a, skinDark: 0x485c42, cloth: 0x4a3d34, pants: 0x333a39, eye: 0xffd34a, scale: 1.0, lean: 0.14, bulk: 1.0 },
  runner: { skin: 0x7c6656, skinDark: 0x5d4a3d, cloth: 0x5a2c28, pants: 0x2b2b30, eye: 0xff7043, scale: 0.92, lean: 0.28, bulk: 0.82 },
  brute: { skin: 0x57516d, skinDark: 0x403b52, cloth: 0x382b46, pants: 0x272331, eye: 0xff3b2f, scale: 1.42, lean: 0.16, bulk: 1.36 },
};

export function createHumanoidZombie(kind) {
  const pal = HUMANOID_PALETTES[kind] || HUMANOID_PALETTES.walker;
  const skinMat = stdMat(pal.skin);
  const skinDarkMat = stdMat(pal.skinDark);
  const clothMat = stdMat(pal.cloth);
  const pantsMat = stdMat(pal.pants);
  const eyeMat = new THREE.MeshBasicMaterial({ color: pal.eye, toneMapped: false });
  const mouthMat = stdMat(0x1b1113);
  const boneMat = stdMat(0xd9cfb4, { roughness: 0.6 });

  const group = new THREE.Group();
  group.name = `zombie-${kind}`;

  const bulk = pal.bulk;

  // legs
  const legGroups = [];
  for (const s of [-1, 1]) {
    const leg = new THREE.Group();
    leg.position.set(s * 0.2, 0.82, 0);
    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.11, 0.74, 6), pantsMat);
    thigh.position.y = -0.37;
    leg.add(thigh);
    const foot = new THREE.Mesh(UNIT_SPHERE, skinDarkMat);
    foot.scale.set(0.15, 0.075, 0.22);
    foot.position.set(0, -0.78, 0.06);
    leg.add(foot);
    group.add(leg);
    legGroups.push(leg);
  }

  // torso group
  const torsoGroup = new THREE.Group();
  torsoGroup.position.set(0, 1.22, 0);
  group.add(torsoGroup);

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.5, 4, 8), clothMat);
  torso.scale.set(1.05 * bulk, 1, 0.82 * bulk);
  torsoGroup.add(torso);

  // torn tunic skirt
  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.3 * bulk, 0.4 * bulk, 0.32, 7), clothMat);
  skirt.position.y = -0.46;
  torsoGroup.add(skirt);

  // exposed chest rip
  const rip = new THREE.Mesh(UNIT_SPHERE, skinDarkMat);
  rip.scale.set(0.2 * bulk, 0.22, 0.1);
  rip.position.set(0.03, 0.06, 0.22 * bulk);
  torsoGroup.add(rip);

  // shoulders
  for (const s of [-1, 1]) {
    const shoulder = new THREE.Mesh(UNIT_SPHERE, clothMat);
    shoulder.scale.setScalar(0.17 * bulk);
    shoulder.position.set(s * 0.34 * bulk, 0.34, 0);
    torsoGroup.add(shoulder);
  }

  // head
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.66, 0.08);
  torsoGroup.add(headGroup);
  const skull = new THREE.Mesh(UNIT_SPHERE_HI, skinMat);
  skull.scale.set(0.26, 0.27, 0.245);
  headGroup.add(skull);
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(UNIT_SPHERE, eyeMat);
    eye.scale.setScalar(pal.scale === 1.42 ? 0.062 : 0.05);
    eye.position.set(s * 0.1, 0.055, 0.215);
    headGroup.add(eye);
  }
  const mouth = new THREE.Mesh(UNIT_SPHERE, mouthMat);
  mouth.scale.set(0.09, 0.05, 0.045);
  mouth.position.set(0, -0.09, 0.22);
  headGroup.add(mouth);

  // arms raised forward
  const armGroups = [];
  for (const s of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(s * 0.38 * bulk, 0.26, 0.04);
    arm.rotation.x = -1.2;
    arm.rotation.z = -s * 0.1;

    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.1 * bulk, 0.09 * bulk, 0.28, 6), clothMat);
    sleeve.position.y = -0.12;
    arm.add(sleeve);

    const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.075 * bulk, 0.065 * bulk, 0.42, 6), skinMat);
    forearm.position.y = -0.44;
    arm.add(forearm);

    const hand = new THREE.Mesh(UNIT_SPHERE, skinDarkMat);
    hand.scale.set(0.1 * bulk, 0.09 * bulk, 0.13 * bulk);
    hand.position.y = -0.68;
    arm.add(hand);

    torsoGroup.add(arm);
    armGroups.push(arm);
  }

  // brute bone spikes
  if (kind === 'brute') {
    for (const [x, y, z, rz] of [[-0.36, 0.5, -0.1, 0.5], [0.36, 0.5, -0.1, -0.5], [0, 0.34, -0.3, 0]]) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.26, 5), boneMat);
      spike.position.set(x, y, z);
      spike.rotation.z = rz;
      spike.rotation.x = z < 0 ? 0.5 : 0;
      torsoGroup.add(spike);
    }
  }

  addShadow(group);
  group.scale.setScalar(pal.scale);

  let phase = Math.random() * Math.PI * 2;
  const baseArmX = -1.2;

  return {
    group,
    height: 2.0 * pal.scale,
    update(dt, time, anim = {}) {
      const { moving = false, attackP = -1 } = anim;
      if (moving) phase += dt * (kind === 'runner' ? 11 : kind === 'brute' ? 5.2 : 6.4);

      for (let i = 0; i < 2; i++) {
        const s = i === 0 ? -1 : 1;
        const target = moving ? Math.sin(phase) * 0.55 * s : 0;
        legGroups[i].rotation.x = damp(legGroups[i].rotation.x, target, 13, dt);
      }

      torsoGroup.rotation.x = damp(
        torsoGroup.rotation.x,
        pal.lean + (moving ? Math.sin(phase * 2 + 0.5) * 0.04 : 0),
        10,
        dt,
      );
      torsoGroup.rotation.z = moving ? Math.sin(phase) * 0.06 : Math.sin(time * 1.1) * 0.018;
      torsoGroup.position.y = 1.22 + (moving ? Math.abs(Math.sin(phase)) * 0.035 : Math.sin(time * 1.5) * 0.012);
      torsoGroup.position.z = 0;

      for (let i = 0; i < 2; i++) {
        const s = i === 0 ? -1 : 1;
        const arm = armGroups[i];
        const swing = Math.sin(time * 2.1 + phase * 0.7 + s) * 0.11;
        let target = baseArmX + swing;
        let rz = -s * 0.1;
        if (attackP >= 0) {
          const sw = Math.sin(clamp(attackP, 0, 1) * Math.PI);
          target += sw * 0.5;
          rz += s * 0.25 * sw;
        }
        arm.rotation.x = damp(arm.rotation.x, target, 12, dt);
        arm.rotation.z = damp(arm.rotation.z, rz, 10, dt);
      }

      headGroup.rotation.x = -pal.lean * 0.35 + Math.sin(time * 1.7 + phase * 0.1) * 0.06;
      headGroup.rotation.z = Math.sin(time * 1.1 + phase * 0.5) * 0.09;

      if (attackP >= 0) {
        const sw = Math.sin(clamp(attackP, 0, 1) * Math.PI);
        torsoGroup.position.z = sw * 0.24;
        torsoGroup.rotation.x += sw * 0.12;
        headGroup.rotation.x += sw * 0.2;
      }
    },
  };
}

// ===========================================================================
// ZOMBIE BOSS — The Harebinder, Shepherd of the Warren
// ===========================================================================

export function createHumanoidZombieBoss() {
  const base = createHumanoidZombie('brute');
  const group = new THREE.Group();
  group.name = 'harebinder';

  // The brute rig scaled up into a hulking boss silhouette.
  const bossScale = 1.36;
  base.group.scale.setScalar(1.42 * bossScale);
  group.add(base.group);

  const S = 1.42 * bossScale; // local-to-world multiplier for the base rig
  const headY = 1.88 * S;
  const torsoY = 1.22 * S;

  const crownMat = stdMat(0x2e2642, { roughness: 0.65 });
  const boneMat = stdMat(0xe8dfc4, { roughness: 0.55 });
  const clothMat = stdMat(0x241830, { roughness: 0.95 });
  const glowGreen = new THREE.MeshBasicMaterial({ color: 0xa8ff6b, toneMapped: false });
  const glowPurple = new THREE.MeshBasicMaterial({ color: 0xcf6dff, toneMapped: false, transparent: true, opacity: 0.9 });
  const darkBone = stdMat(0x9f9580, { roughness: 0.65 });

  // Bone circlet sitting on the skull.
  const circlet = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.06, 6, 16), crownMat);
  circlet.rotation.x = Math.PI / 2;
  circlet.position.set(0, headY + 0.35, 0.12);
  group.add(circlet);

  // Rabbit-ear crown — two tall ears and a pair of small twitching ones.
  const ears = [];
  const bigEarGeo = new THREE.ConeGeometry(0.135, 1.22, 5);
  const smallEarGeo = new THREE.ConeGeometry(0.075, 0.62, 4);
  const innerEarGeo = new THREE.ConeGeometry(0.062, 0.88, 4);
  for (const side of [-1, 1]) {
    const ear = new THREE.Group();
    ear.position.set(side * 0.19, headY + 0.42, 0.1);
    ear.rotation.z = -side * 0.19;
    const outer = new THREE.Mesh(bigEarGeo, boneMat);
    outer.position.y = 0.57;
    ear.add(outer);
    const inner = new THREE.Mesh(innerEarGeo, glowPurple);
    inner.position.set(0, 0.52, 0.075);
    ear.add(inner);
    group.add(ear);
    ears.push(ear);

    const small = new THREE.Group();
    small.position.set(side * 0.34, headY + 0.32, 0.06);
    small.rotation.z = -side * 0.62;
    const smallMesh = new THREE.Mesh(smallEarGeo, darkBone);
    smallMesh.position.y = 0.28;
    small.add(smallMesh);
    group.add(small);
    ears.push(small);
  }
  // extra crown spikes
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.4;
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.3, 4), boneMat);
    spike.position.set(Math.cos(a) * 0.34, headY + 0.38, 0.12 + Math.sin(a) * 0.34);
    spike.rotation.z = -Math.cos(a) * 0.5;
    spike.rotation.x = Math.sin(a) * 0.5;
    group.add(spike);
  }

  // Massive shoulder pauldrons / bone spurs.
  for (const side of [-1, 1]) {
    const pauldron = new THREE.Mesh(UNIT_SPHERE, crownMat);
    pauldron.scale.set(0.42, 0.3, 0.42);
    pauldron.position.set(side * 0.95, torsoY + 0.62, 0.02);
    group.add(pauldron);
    const spur = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.55, 5), boneMat);
    spur.position.set(side * 1.08, torsoY + 0.86, 0.02);
    spur.rotation.z = -side * 0.55;
    group.add(spur);
  }

  // Back bone spines.
  for (let i = 0; i < 4; i++) {
    const spine = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.55 - i * 0.05, 5), boneMat);
    spine.position.set(0, torsoY + 0.42 - i * 0.28, -0.58 - i * 0.03);
    spine.rotation.x = 0.65;
    group.add(spine);
  }

  // Glowing infected core in the chest, caged by rib bones.
  const core = new THREE.Mesh(UNIT_SPHERE, glowGreen);
  core.scale.set(0.3, 0.36, 0.22);
  core.position.set(0, torsoY + 0.06, 0.68);
  group.add(core);
  const coreRing = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.045, 5, 14), darkBone);
  coreRing.position.set(0, torsoY + 0.06, 0.72);
  group.add(coreRing);
  const corePulseMat = new THREE.MeshBasicMaterial({ color: 0xcf6dff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const coreHalo = new THREE.Mesh(UNIT_SPHERE, corePulseMat);
  coreHalo.scale.set(0.44, 0.5, 0.28);
  coreHalo.position.copy(core.position);
  group.add(coreHalo);

  // Tattered warren cloak hanging from the shoulders.
  const cloak = [];
  for (let i = 0; i < 5; i++) {
    const strip = new THREE.Mesh(new THREE.ConeGeometry(0.22, 1.5 - Math.abs(i - 2) * 0.2, 4), clothMat);
    strip.position.set((i - 2) * 0.34, torsoY - 0.55, -0.62);
    strip.rotation.x = 0.08;
    strip.scale.z = 0.35;
    group.add(strip);
    cloak.push(strip);
  }

  // Sickly green glow so the boss reads at night.
  const light = new THREE.PointLight(0xa8ff6b, 2.4, 10, 2);
  light.position.set(0, torsoY + 0.4, 0.9);
  group.add(light);

  addShadow(group);

  return {
    group,
    height: 2.16 * S,
    update(dt, time, anim = {}) {
      base.update(dt, time, anim);
      const twitch = Math.sin(time * 2.7) * 0.06 + Math.sin(time * 8.3) * 0.025;
      if (ears[0]) ears[0].rotation.z = 0.19 + twitch;
      if (ears[1]) ears[1].rotation.z = -0.19 - twitch;
      if (ears[2]) ears[2].rotation.z = 0.62 + twitch * 0.8;
      if (ears[3]) ears[3].rotation.z = -0.62 - twitch * 0.8;
      for (let i = 0; i < ears.length; i += 2) {
        ears[i].rotation.x = Math.sin(time * 1.8 + i) * 0.045;
        if (ears[i + 1]) ears[i + 1].rotation.x = Math.sin(time * 2.1 + i) * 0.06;
      }
      const pulse = 1 + Math.sin(time * 3.6) * 0.09;
      const shriek = anim.attackP >= 0 ? Math.sin(clamp(anim.attackP, 0, 1) * Math.PI) : 0;
      core.scale.set(0.3 * pulse + shriek * 0.06, 0.36 * pulse + shriek * 0.08, 0.22 * pulse);
      coreHalo.scale.set((0.44 + shriek * 0.2) * pulse, (0.5 + shriek * 0.22) * pulse, 0.28);
      corePulseMat.opacity = 0.28 + Math.sin(time * 3.6) * 0.08 + shriek * 0.25;
      light.intensity = 1.9 + Math.sin(time * 4.1) * 0.6 + shriek * 4.5;
      for (let i = 0; i < cloak.length; i++) {
        cloak[i].rotation.x = 0.08 + Math.sin(time * 2.2 + i * 0.7) * 0.09 + shriek * 0.18;
        cloak[i].rotation.z = Math.sin(time * 1.7 + i) * 0.05;
      }
    },
  };
}

// ===========================================================================
// HUNTER BOSS — The Iron Marshal: white horse, cowboy hat and minigun
// ===========================================================================

export function createHunterBossModel() {
  const group = new THREE.Group();
  group.name = 'iron-marshal';

  const whiteMat = stdMat(0xf1efe7, { roughness: 0.85 });
  const whiteShade = stdMat(0xd7d3c7, { roughness: 0.9 });
  const maneMat = stdMat(0xc9c4b6, { roughness: 0.95 });
  const hoofMat = stdMat(0x26231f, { roughness: 0.8 });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x18130f });
  const leatherMat = stdMat(0x5b3a20, { roughness: 0.8 });
  const blanketMat = stdMat(0x7c2f24, { roughness: 0.9 });
  const coatMat = stdMat(0x3e3026, { roughness: 0.9 });
  const vestMat = stdMat(0x7a5738, { roughness: 0.85 });
  const pantsMat = stdMat(0x2b2f38, { roughness: 0.85 });
  const bootMat = stdMat(0x1a1714, { roughness: 0.8 });
  const skinMat = stdMat(0xc89670, { roughness: 0.85 });
  const hairMat = stdMat(0x3a2a1d, { roughness: 0.9 });
  const hatMat = stdMat(0x4a3221, { roughness: 0.85 });
  const hatBandMat = stdMat(0x1c1510, { roughness: 0.7 });
  const goldMat = stdMat(0xe3b45a, { roughness: 0.4, metalness: 0.5 });
  const steelMat = stdMat(0x8c949c, { roughness: 0.32, metalness: 0.65 });
  const gunMat = stdMat(0x30363d, { roughness: 0.36, metalness: 0.7 });
  const gunDark = stdMat(0x1b1f24, { roughness: 0.5, metalness: 0.5 });
  const scarfMat = stdMat(0xa63a2c, { roughness: 0.85 });

  // ---------------- white horse ----------------
  const horse = new THREE.Group();
  horse.name = 'white-horse';
  group.add(horse);

  const barrel = new THREE.Mesh(new THREE.CapsuleGeometry(0.56, 1.28, 4, 8), whiteMat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 1.72, 0);
  barrel.scale.set(1.04, 1, 0.92);
  horse.add(barrel);

  const chestMass = new THREE.Mesh(UNIT_SPHERE_HI, whiteMat);
  chestMass.scale.set(0.58, 0.64, 0.52);
  chestMass.position.set(0, 1.72, 0.62);
  horse.add(chestMass);

  const rumpMass = new THREE.Mesh(UNIT_SPHERE_HI, whiteMat);
  rumpMass.scale.set(0.56, 0.62, 0.52);
  rumpMass.position.set(0, 1.76, -0.72);
  horse.add(rumpMass);

  const neck = new THREE.Group();
  neck.position.set(0, 2.02, 0.64);
  neck.rotation.x = 0.55;
  horse.add(neck);
  const neckMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.4, 1.16, 8), whiteMat);
  neckMesh.position.y = 0.55;
  neck.add(neckMesh);
  for (let i = 0; i < 7; i++) {
    const tuft = new THREE.Mesh(UNIT_SPHERE, maneMat);
    tuft.scale.set(0.15, 0.14, 0.23);
    tuft.position.set(0, 0.12 + i * 0.15, -0.3 - i * 0.02);
    neck.add(tuft);
  }

  const head = new THREE.Group();
  head.position.set(0, 3.14, 1.38);
  head.rotation.x = 0.42;
  head.scale.setScalar(1.1);
  horse.add(head);
  const skull = new THREE.Mesh(UNIT_SPHERE_HI, whiteMat);
  skull.scale.set(0.33, 0.3, 0.42);
  skull.position.set(0, 0.02, 0);
  head.add(skull);
  const snoutMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.45, 4, 8), whiteMat);
  snoutMesh.rotation.x = Math.PI / 2;
  snoutMesh.position.set(0, -0.1, 0.5);
  snoutMesh.scale.set(1, 1, 0.88);
  head.add(snoutMesh);
  const nose = new THREE.Mesh(UNIT_SPHERE, hoofMat);
  nose.scale.set(0.21, 0.19, 0.16);
  nose.position.set(0, -0.06, 0.9);
  head.add(nose);
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.28, 5), whiteMat);
    ear.position.set(s * 0.18, 0.34, -0.08);
    ear.rotation.z = -s * 0.18;
    head.add(ear);
    const eye = new THREE.Mesh(UNIT_SPHERE, eyeMat);
    eye.scale.set(0.05, 0.055, 0.045);
    eye.position.set(s * 0.27, 0.1, 0.22);
    head.add(eye);
    const forelock = new THREE.Mesh(UNIT_SPHERE, maneMat);
    forelock.scale.set(0.14, 0.11, 0.18);
    forelock.position.set(s * 0.08, 0.26, 0.16);
    head.add(forelock);
    const cheek = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.025, 5, 10), leatherMat);
    cheek.rotation.y = Math.PI / 2;
    cheek.position.set(s * 0.28, 0.02, 0.25);
    head.add(cheek);
  }

  const tail = new THREE.Group();
  tail.position.set(0, 1.95, -1.15);
  horse.add(tail);
  for (let i = 0; i < 4; i++) {
    const tuft = new THREE.Mesh(UNIT_SPHERE, maneMat);
    tuft.scale.set(0.16 - i * 0.018, 0.26, 0.16 - i * 0.015);
    tuft.position.set(0, -0.15 - i * 0.26, -0.28 - i * 0.12);
    tuft.rotation.x = -0.4 - i * 0.1;
    tail.add(tuft);
  }

  const legs = [];
  const legDefs = [
    [-0.36, 0.64, true], [0.36, 0.64, true],
    [-0.38, -0.7, false], [0.38, -0.7, false],
  ];
  for (const [x, z, front] of legDefs) {
    const leg = new THREE.Group();
    leg.position.set(x, 1.5, z);
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.11, 0.8, 7), whiteMat);
    upper.position.y = -0.4;
    leg.add(upper);
    const knee = new THREE.Mesh(UNIT_SPHERE, whiteShade);
    knee.scale.set(0.14, 0.15, 0.15);
    knee.position.y = -0.8;
    leg.add(knee);
    const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.075, 0.58, 6), whiteShade);
    lower.position.y = -1.07;
    leg.add(lower);
    const feather = new THREE.Mesh(UNIT_SPHERE, maneMat);
    feather.scale.set(0.15, 0.16, 0.17);
    feather.position.set(0, -0.98, -0.02);
    leg.add(feather);
    const hoof = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.13, 0.15, 7), hoofMat);
    hoof.position.y = -1.42;
    leg.add(hoof);
    horse.add(leg);
    legs.push({ group: leg, front });
  }

  // saddle, blanket and stirrups
  const blanket = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.08, 1.08), blanketMat);
  blanket.position.set(0, 2.2, -0.08);
  horse.add(blanket);
  const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.16, 0.7), leatherMat);
  saddle.position.set(0, 2.3, -0.1);
  horse.add(saddle);
  const saddleBack = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.12, 8), leatherMat);
  saddleBack.rotation.x = Math.PI / 2;
  saddleBack.position.set(0, 2.38, -0.45);
  horse.add(saddleBack);

  // ---------------- rider ----------------
  const rider = new THREE.Group();
  rider.name = 'marshal-rider';
  group.add(rider);
  const hips = new THREE.Mesh(UNIT_SPHERE, pantsMat);
  hips.scale.set(0.42, 0.3, 0.38);
  hips.position.set(0, 2.45, -0.12);
  rider.add(hips);
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.29, 0.38, 4, 8), coatMat);
  torso.position.set(0, 2.78, -0.12);
  torso.scale.set(1.06, 1, 0.86);
  rider.add(torso);
  const vest = new THREE.Mesh(UNIT_SPHERE, vestMat);
  vest.scale.set(0.25, 0.32, 0.16);
  vest.position.set(0, 2.78, 0.1);
  rider.add(vest);
  const star = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.02, 5), goldMat);
  star.rotation.x = Math.PI / 2;
  star.position.set(-0.12, 2.88, 0.23);
  rider.add(star);
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.08, 8), leatherMat);
  belt.position.set(0, 2.5, -0.1);
  rider.add(belt);
  for (const s of [-1, 1]) {
    const tailCoat = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.75, 5), coatMat);
    tailCoat.position.set(s * 0.3, 2.15, -0.36);
    tailCoat.rotation.x = 0.25;
    tailCoat.rotation.z = -s * 0.15;
    tailCoat.scale.z = 0.55;
    rider.add(tailCoat);
  }
  const bandana = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.06, 5, 12), scarfMat);
  bandana.rotation.x = Math.PI / 2;
  bandana.position.set(0, 3.07, -0.02);
  rider.add(bandana);

  const headRider = new THREE.Group();
  headRider.position.set(0, 3.3, -0.04);
  rider.add(headRider);
  const skullR = new THREE.Mesh(UNIT_SPHERE_HI, skinMat);
  skullR.scale.set(0.245, 0.27, 0.24);
  headRider.add(skullR);
  const jaw = new THREE.Mesh(UNIT_SPHERE, hairMat);
  jaw.scale.set(0.2, 0.16, 0.18);
  jaw.position.set(0, -0.2, 0.05);
  headRider.add(jaw);
  const stache = new THREE.Mesh(UNIT_SPHERE, hairMat);
  stache.scale.set(0.14, 0.045, 0.07);
  stache.position.set(0, -0.09, 0.23);
  headRider.add(stache);
  for (const s of [-1, 1]) {
    const eyeR = new THREE.Mesh(UNIT_SPHERE, eyeMat);
    eyeR.scale.setScalar(0.032);
    eyeR.position.set(s * 0.09, 0.03, 0.2);
    headRider.add(eyeR);
    const browR = new THREE.Mesh(UNIT_SPHERE, hairMat);
    browR.scale.set(0.085, 0.025, 0.05);
    browR.position.set(s * 0.09, 0.09, 0.2);
    browR.rotation.z = -s * 0.25;
    headRider.add(browR);
  }
  // cowboy hat: wide brim, curled sides, crown and gold badge
  const hatGroup = new THREE.Group();
  hatGroup.position.set(0, 0.24, -0.02);
  hatGroup.rotation.x = -0.08;
  headRider.add(hatGroup);
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.58, 0.055, 12), hatMat);
  brim.scale.z = 1.15;
  hatGroup.add(brim);
  for (const s of [-1, 1]) {
    const side = new THREE.Mesh(UNIT_SPHERE, hatMat);
    side.scale.set(0.2, 0.035, 0.31);
    side.position.set(s * 0.44, 0.075, 0);
    side.rotation.z = s * 0.32;
    hatGroup.add(side);
  }
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.3, 0.28, 9), hatMat);
  crown.position.y = 0.17;
  hatGroup.add(crown);
  const crownTop = new THREE.Mesh(UNIT_SPHERE, hatMat);
  crownTop.scale.set(0.25, 0.08, 0.25);
  crownTop.position.y = 0.31;
  hatGroup.add(crownTop);
  const hatBand = new THREE.Mesh(new THREE.CylinderGeometry(0.292, 0.3, 0.055, 10), hatBandMat);
  hatBand.position.y = 0.08;
  hatGroup.add(hatBand);
  const hatBadge = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.025, 6), goldMat);
  hatBadge.rotation.x = Math.PI / 2;
  hatBadge.position.set(0, 0.1, 0.3);
  hatGroup.add(hatBadge);

  // arms holding the minigun grips
  for (const s of [-1, 1]) {
    const shoulder = new THREE.Mesh(UNIT_SPHERE, coatMat);
    shoulder.scale.set(0.18, 0.18, 0.18);
    shoulder.position.set(s * 0.4, 2.96, -0.06);
    rider.add(shoulder);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.085, 0.62, 6), coatMat);
    arm.position.set(s * 0.42, 2.76, 0.2);
    arm.rotation.x = -0.9;
    arm.rotation.z = -s * 0.1;
    rider.add(arm);
    const hand = new THREE.Mesh(UNIT_SPHERE, skinMat);
    hand.scale.set(0.09, 0.09, 0.09);
    hand.position.set(s === 1 ? 0.6 : 0.3, 2.61, 0.54);
    rider.add(hand);
  }
  // legs astride the horse
  for (const s of [-1, 1]) {
    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.12, 0.62, 6), pantsMat);
    thigh.position.set(s * 0.55, 2.18, -0.08);
    thigh.rotation.z = s * 0.22;
    rider.add(thigh);
    const boot = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.5, 6), bootMat);
    boot.position.set(s * 0.64, 1.66, 0.02);
    boot.rotation.z = s * 0.08;
    rider.add(boot);
    const stirrup = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.03, 5, 10), leatherMat);
    stirrup.position.set(s * 0.68, 1.42, 0.06);
    rider.add(stirrup);
  }

  // ---------------- minigun ----------------
  const gun = new THREE.Group();
  // Mounted on the rider's right side so the long barrel cluster clears the
  // horse's neck and head instead of clipping through them.
  gun.position.set(0.64, 2.74, 0.46);
  gun.rotation.y = 0.07;
  group.add(gun);
  const gunBody = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.32, 0.56), gunMat);
  gunBody.position.set(0, 0, -0.04);
  gun.add(gunBody);
  const gunTop = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.1, 0.44), gunDark);
  gunTop.position.set(0, 0.2, 0);
  gun.add(gunTop);
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.3, 10), gunDark);
  drum.rotation.z = Math.PI / 2;
  drum.position.set(-0.42, -0.03, -0.08);
  gun.add(drum);
  const drumBand = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.09, 10), goldMat);
  drumBand.rotation.z = Math.PI / 2;
  drumBand.position.set(-0.42, -0.03, -0.08);
  gun.add(drumBand);
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.36, 6), gunDark);
  grip.position.set(0, -0.2, -0.2);
  grip.rotation.x = 0.4;
  gun.add(grip);
  const barrels = new THREE.Group();
  barrels.position.set(0, 0, 0.25);
  gun.add(barrels);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.5, 6), i % 2 ? steelMat : gunMat);
    b.rotation.x = Math.PI / 2;
    b.position.set(Math.cos(a) * 0.145, Math.sin(a) * 0.145, 0.72);
    barrels.add(b);
  }
  for (const z of [0.25, 1.38, 1.48]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.035, 5, 12), z > 1 ? steelMat : gunDark);
    ring.position.z = z;
    barrels.add(ring);
  }
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xffb45a, toneMapped: false, transparent: true, opacity: 0.65 });
  const muzzleGlow = new THREE.Mesh(UNIT_SPHERE, glowMat);
  muzzleGlow.scale.set(0.12, 0.12, 0.08);
  muzzleGlow.position.set(0, 0, 1.5);
  barrels.add(muzzleGlow);

  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0, 1.56);
  barrels.add(muzzle);

  addShadow(group);

  let phase = Math.random() * Math.PI * 2;
  return {
    group,
    muzzle,
    height: 4.05,
    update(dt, time, anim = {}) {
      const { moving = false, spin = 0, recoil = 0, rearing = 0, drowsy = false } = anim;
      if (moving) phase += dt * 8.4 * (drowsy ? 0.6 : 1);
      for (let i = 0; i < legs.length; i++) {
        const leg = legs[i];
        const swing = moving ? Math.sin(phase + (leg.front ? 0 : Math.PI) + (i % 2 ? Math.PI : 0)) * 0.5 : 0;
        const rearLift = rearing > 0 && leg.front ? -rearing * 0.95 + Math.sin(time * 17 + i) * 0.12 * rearing : 0;
        leg.group.rotation.x = damp(leg.group.rotation.x, swing + rearLift, 14, dt);
      }
      const bob = moving ? Math.abs(Math.sin(phase * 2)) * 0.07 : Math.sin(time * 1.7) * 0.018;
      group.position.y = bob + rearing * 0.1;
      group.rotation.z = moving ? Math.sin(phase) * 0.018 : 0;
      head.rotation.x = 0.42 - rearing * 0.35 + Math.sin(time * 1.4) * 0.035;
      head.rotation.y = Math.sin(time * 0.8) * 0.06 * (1 - spin);
      neck.rotation.x = 0.55 - rearing * 0.18;
      tail.rotation.x = Math.sin(time * 2.4) * 0.12 + (moving ? Math.sin(phase) * 0.14 : 0);
      tail.rotation.z = Math.sin(time * 1.8 + 0.4) * 0.1;
      barrels.rotation.z -= dt * (spin > 0.02 ? (4 + spin * 32) : 0);
      gun.rotation.x = damp(gun.rotation.x, -recoil * 0.035, 16, dt);
      gun.position.z = 0.46 - recoil * 0.04;
      muzzleGlow.material.opacity = 0.18 + spin * 0.55 + Math.sin(time * 24) * 0.12 * spin;
      muzzleGlow.scale.setScalar(0.08 + spin * 0.1 + recoil * 0.05);
    },
  };
}

// ===========================================================================
// HUMAN HUNTERS — scouts, trappers, wardens and DNA-carrying poachers
// ===========================================================================

const HUNTER_PALETTES = {
  scout: {
    skin: 0xb98d6b, dark: 0x8f6a4d, coat: 0x4c5a3a, coatTrim: 0x2e3825, pants: 0x2d2a22,
    boots: 0x201c16, hat: 0x3c4630, accent: 0x9a7447, scale: 0.98, bulk: 0.95, weapon: 'crossbow',
  },
  trapper: {
    skin: 0xc49a76, dark: 0x96714f, coat: 0x6c4a2e, coatTrim: 0x4a3120, pants: 0x342a21,
    boots: 0x241b14, hat: 0x4a3420, accent: 0xc9a25a, scale: 1.05, bulk: 1.06, weapon: 'harpoon',
  },
  warden: {
    skin: 0xb08263, dark: 0x876049, coat: 0x3f4a58, coatTrim: 0x2a323d, pants: 0x242a33,
    boots: 0x161a20, hat: 0x2c343f, accent: 0xb0b8c4, metal: 0x7c8794, scale: 1.3, bulk: 1.32, weapon: 'hammer',
  },
  poacher: {
    skin: 0xc79b7a, dark: 0x9b7458, coat: 0xb7b39f, coatTrim: 0x8d8874, pants: 0x3d3a32,
    boots: 0x24211b, hat: 0x5d5644, accent: 0x8fe08a, scale: 1.04, bulk: 1.0, weapon: 'rifle',
  },
  executioner: {
    skin: 0xb58a6a, dark: 0x8a6550, coat: 0x2c3038, coatTrim: 0x1e2228, pants: 0x1d2026,
    boots: 0x121418, hat: 0x181b20, accent: 0xd05a4a, metal: 0x8c949e, scale: 1.12, bulk: 1.12, weapon: 'harpoon',
  },
};

export function createHumanoidHunter(kind, { dna = null, fat = 0 } = {}) {
  const pal = HUNTER_PALETTES[kind] || HUNTER_PALETTES.scout;
  const fatLevel = clamp(fat, 0, HUNTER_FAT_MAX);
  const skinMat = stdMat(pal.skin);
  const skinDarkMat = stdMat(pal.dark);
  const coatMat = stdMat(pal.coat);
  const trimMat = stdMat(pal.coatTrim);
  const pantsMat = stdMat(pal.pants);
  const bootMat = stdMat(pal.boots);
  const hatMat = stdMat(pal.hat);
  const accentMat = stdMat(pal.accent);
  const metalMat = stdMat(pal.metal || 0x8a9098, { roughness: 0.45, metalness: 0.45 });
  const woodMat = stdMat(0x5a3b22, { roughness: 0.7 });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x241a12 });
  const dnaColor = dna && DNA_DROP_INFO[dna] ? DNA_DROP_INFO[dna].color : 0x9be08a;
  const dnaMat = new THREE.MeshBasicMaterial({ color: dnaColor, toneMapped: false });

  const group = new THREE.Group();
  group.name = `hunter-${kind}`;
  const girth = 1 + fatLevel * 0.2;
  const bulk = pal.bulk * girth;
  const fatScale = 1 + fatLevel * HUNTER_FAT_SCALE_MULT;

  // legs with tall boots
  const legGroups = [];
  for (const s of [-1, 1]) {
    const leg = new THREE.Group();
    leg.position.set(s * 0.19 * (1 + fatLevel * 0.07), 0.86, 0);
    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.11, 0.56, 6), pantsMat);
    thigh.position.y = -0.28;
    leg.add(thigh);
    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.095, 0.34, 6), bootMat);
    shin.position.y = -0.64;
    leg.add(shin);
    const boot = new THREE.Mesh(UNIT_SPHERE, bootMat);
    boot.scale.set(0.15, 0.09, 0.24);
    boot.position.set(0, -0.82, 0.07);
    leg.add(boot);
    group.add(leg);
    legGroups.push(leg);
  }

  // torso / coat
  const torsoGroup = new THREE.Group();
  torsoGroup.position.set(0, 1.24, 0);
  group.add(torsoGroup);

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.27 * bulk, 0.5, 4, 8), coatMat);
  torso.scale.set(1.05, 1, 0.78 * (1 + fatLevel * 0.18));
  torsoGroup.add(torso);

  // well-fed poachers develop a visible belly
  if (fatLevel > 0) {
    const belly = new THREE.Mesh(UNIT_SPHERE, coatMat);
    belly.scale.set(0.3 * bulk, 0.27 * (1 + fatLevel * 0.05), 0.25 * bulk * (1 + fatLevel * 0.16));
    belly.position.set(0, -0.07, 0.07);
    torsoGroup.add(belly);
    const beltGirth = new THREE.Mesh(new THREE.TorusGeometry(0.31 * bulk, 0.04, 6, 12), trimMat);
    beltGirth.rotation.x = Math.PI / 2;
    beltGirth.scale.y = 0.82 * (1 + fatLevel * 0.18);
    beltGirth.position.y = -0.2;
    torsoGroup.add(beltGirth);
  }

  // long coat skirt
  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.28 * bulk, 0.38 * bulk, kind === 'poacher' ? 0.5 : 0.38, 7), coatMat);
  skirt.position.y = -0.44;
  torsoGroup.add(skirt);

  // belt
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.3 * bulk, 0.3 * bulk, 0.09, 8), trimMat);
  belt.position.y = -0.2;
  torsoGroup.add(belt);
  const buckle = new THREE.Mesh(UNIT_SPHERE, metalMat);
  buckle.scale.set(0.07, 0.06, 0.04);
  buckle.position.set(0, -0.2, 0.29 * bulk);
  torsoGroup.add(buckle);

  // shoulders
  for (const s of [-1, 1]) {
    const shoulder = new THREE.Mesh(UNIT_SPHERE, kind === 'warden' ? metalMat : coatMat);
    shoulder.scale.setScalar((kind === 'warden' ? 0.21 : 0.16) * bulk);
    shoulder.position.set(s * 0.32 * bulk, 0.32, 0);
    torsoGroup.add(shoulder);
  }

  // backpack / satchel
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.34 * bulk, 0.42, 0.2), trimMat);
  pack.position.set(0, 0.16, -0.25 * bulk);
  torsoGroup.add(pack);
  if (kind === 'poacher') {
    const canister = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.3, 7), metalMat);
    canister.position.set(0.16, 0.2, -0.36);
    torsoGroup.add(canister);
    const glow = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.2, 7), dnaMat);
    glow.position.set(-0.16, 0.2, -0.36);
    torsoGroup.add(glow);
    const vialTip = new THREE.Mesh(UNIT_SPHERE, dnaMat);
    vialTip.scale.setScalar(0.055);
    vialTip.position.set(-0.16, 0.39, -0.36);
    torsoGroup.add(vialTip);
  }

  // head
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.66, 0.02);
  torsoGroup.add(headGroup);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 0.12, 6), skinDarkMat);
  neck.position.y = -0.2;
  headGroup.add(neck);
  const skull = new THREE.Mesh(UNIT_SPHERE_HI, skinMat);
  skull.scale.set(0.22, 0.25, 0.22);
  headGroup.add(skull);

  // face
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(UNIT_SPHERE, eyeMat);
    eye.scale.setScalar(0.032);
    eye.position.set(s * 0.085, 0.035, 0.2);
    headGroup.add(eye);
    const brow = new THREE.Mesh(UNIT_SPHERE, skinDarkMat);
    brow.scale.set(0.07, 0.022, 0.035);
    brow.position.set(s * 0.085, 0.1, 0.19);
    brow.rotation.z = -s * 0.22;
    headGroup.add(brow);
  }
  const noseMesh = new THREE.Mesh(UNIT_SPHERE, skinDarkMat);
  noseMesh.scale.set(0.04, 0.055, 0.055);
  noseMesh.position.set(0, 0.0, 0.215);
  headGroup.add(noseMesh);

  // headgear
  if (kind === 'scout') {
    const hood = new THREE.Mesh(UNIT_SPHERE, coatMat);
    hood.scale.set(0.275, 0.29, 0.27);
    hood.position.set(0, 0.05, -0.045);
    headGroup.add(hood);
    const scarf = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.23, 0.16, 7), accentMat);
    scarf.position.set(0, -0.17, 0.0);
    torsoGroup.add(scarf);
  } else if (kind === 'trapper') {
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.38, 0.05, 10), hatMat);
    brim.position.set(0, 0.23, 0);
    headGroup.add(brim);
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.22, 8), hatMat);
    crown.position.set(0, 0.35, 0);
    headGroup.add(crown);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.225, 0.225, 0.045, 8), accentMat);
    band.position.set(0, 0.27, 0);
    headGroup.add(band);
    // rope coil
    const rope = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.035, 5, 10), accentMat);
    rope.position.set(0.28 * bulk, 0.12, 0.02);
    rope.rotation.y = Math.PI / 2;
    torsoGroup.add(rope);
  } else if (kind === 'warden') {
    const helm = new THREE.Mesh(UNIT_SPHERE_HI, metalMat);
    helm.scale.set(0.27, 0.27, 0.27);
    helm.position.set(0, 0.12, -0.01);
    headGroup.add(helm);
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.31, 0.06, 9), metalMat);
    rim.position.set(0, 0.1, 0);
    headGroup.add(rim);
    const nasal = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.2, 0.04), metalMat);
    nasal.position.set(0, 0.03, 0.27);
    headGroup.add(nasal);
  } else {
    // poacher: field cap and goggles
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.24, 0.13, 8), hatMat);
    cap.position.set(0, 0.25, 0);
    headGroup.add(cap);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.035, 0.18), trimMat);
    visor.position.set(0, 0.2, 0.2);
    headGroup.add(visor);
    for (const s of [-1, 1]) {
      const goggle = new THREE.Mesh(new THREE.TorusGeometry(0.066, 0.018, 5, 10), metalMat);
      goggle.position.set(s * 0.085, 0.05, 0.225);
      headGroup.add(goggle);
      const lens = new THREE.Mesh(UNIT_SPHERE, dnaMat);
      lens.scale.set(0.05, 0.05, 0.025);
      lens.position.set(s * 0.085, 0.05, 0.24);
      headGroup.add(lens);
    }
  }

  // arms (right arm carries the weapon)
  const armGroups = [];
  for (const s of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(s * 0.36 * bulk, 0.28, 0.03);
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.09 * bulk, 0.085 * bulk, 0.44, 6), coatMat);
    upper.position.y = -0.22;
    arm.add(upper);
    const hand = new THREE.Mesh(UNIT_SPHERE, skinDarkMat);
    hand.scale.set(0.085, 0.08, 0.1);
    hand.position.y = -0.48;
    arm.add(hand);
    // default pose: right arm ready, left arm relaxed
    if (s === -1) {
      arm.rotation.x = -0.35;
      arm.rotation.z = -0.18;
    } else {
      arm.rotation.x = -1.08;
      arm.rotation.z = 0.14;
    }
    torsoGroup.add(arm);
    armGroups.push(arm);
  }

  // weapons
  const weaponGroup = new THREE.Group();
  weaponGroup.position.set(0.42 * bulk, 0.07, 0.34);
  torsoGroup.add(weaponGroup);
  const weapon = pal.weapon;
  if (weapon === 'crossbow') {
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.07, 0.72), woodMat);
    stock.position.z = 0.18;
    weaponGroup.add(stock);
    const bow = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.025, 5, 10, Math.PI), metalMat);
    bow.rotation.z = Math.PI / 2;
    bow.rotation.y = Math.PI / 2;
    bow.position.z = 0.44;
    bow.scale.set(0.55, 1.05, 1);
    weaponGroup.add(bow);
    const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.6, 5), accentMat);
    bolt.rotation.x = Math.PI / 2;
    bolt.position.z = 0.27;
    weaponGroup.add(bolt);
  } else if (weapon === 'harpoon') {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 1.75, 6), woodMat);
    shaft.rotation.x = Math.PI / 2;
    shaft.position.z = 0.35;
    weaponGroup.add(shaft);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.26, 5), metalMat);
    tip.rotation.x = Math.PI / 2;
    tip.position.z = 1.32;
    weaponGroup.add(tip);
    for (const s of [-1, 1]) {
      const barb = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.13, 4), metalMat);
      barb.position.set(s * 0.07, 0, 1.16);
      barb.rotation.z = -s * 0.85;
      barb.rotation.x = 0;
      weaponGroup.add(barb);
    }
    const coil = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.035, 5, 10), accentMat);
    coil.position.set(0, 0, 0.06);
    weaponGroup.add(coil);
  } else if (weapon === 'hammer') {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 1.25, 6), woodMat);
    shaft.rotation.x = Math.PI / 2;
    shaft.position.z = 0.28;
    weaponGroup.add(shaft);
    const headBlock = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.24, 0.3), metalMat);
    headBlock.position.z = 0.88;
    weaponGroup.add(headBlock);
    for (const s of [-1, 1]) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.07, 0.34), accentMat);
      band.position.set(s * 0.02, 0, 0.88);
      band.scale.x = 0.85;
      weaponGroup.add(band);
    }
  } else {
    // poacher's tranquilizer rifle
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.12, 0.42), woodMat);
    stock.position.z = -0.06;
    weaponGroup.add(stock);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.95, 6), metalMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.z = 0.56;
    weaponGroup.add(barrel);
    const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.3, 6), trimMat);
    scope.rotation.x = Math.PI / 2;
    scope.position.set(0, 0.12, 0.12);
    weaponGroup.add(scope);
    const dart = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.13, 5), dnaMat);
    dart.rotation.x = Math.PI / 2;
    dart.position.z = 1.07;
    weaponGroup.add(dart);
  }

  // Muzzle marker at the business end of each weapon: bullets spawn here.
  const muzzle = new THREE.Object3D();
  if (weapon === 'crossbow') muzzle.position.set(0, 0.03, 0.62);
  else if (weapon === 'harpoon') muzzle.position.set(0, 0, 1.46);
  else if (weapon === 'hammer') muzzle.position.set(0, 0, 1.0);
  else muzzle.position.set(0, 0, 1.16);
  weaponGroup.add(muzzle);

  addShadow(group);
  group.scale.setScalar(pal.scale * fatScale);

  let phase = Math.random() * Math.PI * 2;
  const baseArmX = { right: -1.08, left: -0.35 };

  return {
    group,
    muzzle,
    height: 2.02 * pal.scale * fatScale,
    update(dt, time, anim = {}) {
      const { moving = false, attackP = -1, drowsy = false, aiming = false, aimP = 0, recoil = 0 } = anim;
      const aim = aiming ? clamp(aimP, 0, 1) : 0;
      const recoilK = recoil > 0 ? Math.sin(clamp(recoil, 0, 1) * Math.PI) : 0;
      if (moving) phase += dt * (kind === 'warden' ? 4.9 : 7.2) * (drowsy ? 0.55 : 1);

      for (let i = 0; i < 2; i++) {
        const s = i === 0 ? -1 : 1;
        const target = moving ? Math.sin(phase) * 0.52 * s : 0;
        legGroups[i].rotation.x = damp(legGroups[i].rotation.x, target, 12, dt);
      }

      const bob = moving ? Math.abs(Math.sin(phase)) * 0.03 : Math.sin(time * 1.5) * 0.012;
      torsoGroup.position.y = 1.24 + bob;
      torsoGroup.rotation.x = damp(
        torsoGroup.rotation.x,
        (moving ? 0.08 : 0.02) + (drowsy ? 0.16 : 0) - aim * 0.045 + recoilK * 0.05,
        10,
        dt,
      );
      torsoGroup.rotation.z = moving ? Math.sin(phase) * 0.045 : Math.sin(time * 1.1) * 0.016;

      // arms: the shooting arm levels the weapon while aiming, the off-hand
      // comes across to brace it.
      armGroups[0].rotation.x = damp(
        armGroups[0].rotation.x,
        baseArmX.left + (moving ? Math.sin(phase) * 0.28 : Math.sin(time * 1.8) * 0.06) - aim * 0.92,
        10,
        dt,
      );
      armGroups[1].rotation.x = damp(
        armGroups[1].rotation.x,
        baseArmX.right + (moving ? Math.sin(phase + 1) * 0.08 : Math.sin(time * 1.6) * 0.04) - aim * 0.44 + recoilK * 0.18,
        10,
        dt,
      );
      armGroups[0].rotation.z = damp(armGroups[0].rotation.z, -0.18 + aim * 0.34, 10, dt);
      armGroups[1].rotation.z = damp(armGroups[1].rotation.z, 0.14 - aim * 0.2, 10, dt);

      // weapon pose: shoulder it when aiming, kick back on recoil, lunge on melee
      let wx = (0.42 - 0.14 * aim) * bulk;
      let wy = 0.07 + 0.12 * aim + Math.sin(time * 2.4) * 0.007 * aim;
      let wz = 0.34 - 0.06 * aim;
      if (attackP >= 0) {
        const sw = Math.sin(clamp(attackP, 0, 1) * Math.PI);
        torsoGroup.position.z = sw * 0.16;
        torsoGroup.rotation.x += sw * 0.12;
        armGroups[1].rotation.x -= sw * (kind === 'warden' ? 0.9 : 0.28);
        wz += sw * (kind === 'warden' ? 0.28 : 0.1);
      } else {
        torsoGroup.position.z = damp(torsoGroup.position.z, 0, 18, dt);
      }
      if (recoilK > 0) wz -= recoilK * 0.14;
      weaponGroup.position.x = damp(weaponGroup.position.x, wx, 12, dt);
      weaponGroup.position.y = damp(weaponGroup.position.y, wy, 12, dt);
      weaponGroup.position.z = damp(weaponGroup.position.z, wz, 22, dt);
      weaponGroup.rotation.x = damp(weaponGroup.rotation.x, -recoilK * 0.1, 16, dt);

      headGroup.rotation.x = Math.sin(time * 1.4 + phase * 0.1) * 0.035 + (drowsy ? 0.22 : 0) - aim * 0.07;
      headGroup.rotation.y = Math.sin(time * 0.6 + 1.7) * 0.08 * (1 - aim * 0.75);
    },
  };
}

// ===========================================================================
// BAMBOO STALKS + DNA PICKUPS
// ===========================================================================

export function createBambooStalk() {
  const group = new THREE.Group();
  group.name = 'bamboo-stalk';
  const stalkMat = stdMat(0x6fa84a, { roughness: 0.75 });
  const stalkDark = stdMat(0x4a7d35, { roughness: 0.8 });
  const nodeMat = stdMat(0x9ccf72, { roughness: 0.7 });
  const leafMat = stdMat(0x8fcf68, { roughness: 0.8 });
  const leafDark = stdMat(0x5a9c44, { roughness: 0.85 });

  const segments = 4;
  for (let i = 0; i < segments; i++) {
    const seg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11 - i * 0.012, 0.125 - i * 0.012, 0.62, 7),
      i % 2 === 0 ? stalkMat : stalkDark,
    );
    seg.position.y = 0.31 + i * 0.62;
    seg.rotation.z = Math.sin(i * 1.3) * 0.035;
    group.add(seg);
    const node = new THREE.Mesh(new THREE.TorusGeometry(0.108 - i * 0.012, 0.022, 5, 10), nodeMat);
    node.rotation.x = Math.PI / 2;
    node.position.y = 0.62 * (i + 1);
    group.add(node);
  }

  // leafy crown
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.3;
    const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.52, 4), i % 2 ? leafMat : leafDark);
    const y = 2.15 + (i % 3) * 0.16;
    leaf.position.set(Math.cos(a) * 0.2, y, Math.sin(a) * 0.2);
    leaf.rotation.z = Math.cos(a) * 0.95;
    leaf.rotation.x = Math.sin(a) * 0.95;
    group.add(leaf);
  }
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.34, 5), leafMat);
  tip.position.y = 2.72;
  group.add(tip);

  addShadow(group);
  return { group, height: 2.75 };
}

export function createDnaPickupModel(dna) {
  const info = DNA_DROP_INFO[dna] || DNA_DROP_INFO.panda;
  const group = new THREE.Group();
  group.name = `dna-${dna}`;
  const color = info.color;
  const glowMat = new THREE.MeshBasicMaterial({ color, toneMapped: false });
  const darkMat = stdMat(0x1c2426, { roughness: 0.3, metalness: 0.3 });

  const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.4, 0.14, 8), darkMat);
  pedestal.position.y = 0.07;
  group.add(pedestal);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.035, 5, 16), glowMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.16;
  group.add(ring);

  const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.26, 1), glowMat);
  orb.position.y = 1.05;
  group.add(orb);

  // twin helix strands
  for (let s = 0; s < 2; s++) {
    const strandMat = s === 0 ? glowMat : stdMat(0xf4f7f2, { roughness: 0.35 });
    for (let i = 0; i < 8; i++) {
      const y = 1.05 - 0.42 + i * 0.12;
      const a = i * 0.85 + s * Math.PI;
      const bead = new THREE.Mesh(UNIT_SPHERE, strandMat);
      bead.scale.setScalar(0.045);
      bead.position.set(Math.cos(a) * 0.26, y, Math.sin(a) * 0.26);
      group.add(bead);
    }
  }
  addShadow(group);
  return { group, height: 1.6 };
}

// ===========================================================================
// BIRDS
// ===========================================================================

const BIRD_PALETTES = [
  { body: 0x6b7a8a, belly: 0xd98a55 },
  { body: 0x8a6b52, belly: 0xe0b68a },
  { body: 0x4f5d6e, belly: 0xc7d4e2 },
];

export function createBird() {
  const pal = BIRD_PALETTES[Math.floor(Math.random() * BIRD_PALETTES.length)];
  const bodyMat = stdMat(pal.body);
  const bellyMat = stdMat(pal.belly);
  const wingMat = stdMat(new THREE.Color(pal.body).multiplyScalar(0.75));
  const beakMat = stdMat(0xd9a24e);
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x141018 });

  const group = new THREE.Group();
  const bodyGroup = new THREE.Group();
  group.add(bodyGroup);

  const body = new THREE.Mesh(UNIT_SPHERE, bodyMat);
  body.scale.set(0.115, 0.1, 0.17);
  bodyGroup.add(body);

  const belly = new THREE.Mesh(UNIT_SPHERE, bellyMat);
  belly.scale.set(0.085, 0.07, 0.12);
  belly.position.set(0, -0.035, 0.03);
  bodyGroup.add(belly);

  const head = new THREE.Mesh(UNIT_SPHERE, bodyMat);
  head.scale.setScalar(0.075);
  head.position.set(0, 0.065, 0.145);
  bodyGroup.add(head);

  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.1, 4), beakMat);
  beak.rotation.x = Math.PI / 2;
  beak.position.set(0, 0.055, 0.24);
  bodyGroup.add(beak);

  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(UNIT_SPHERE, eyeMat);
    eye.scale.setScalar(0.016);
    eye.position.set(s * 0.045, 0.085, 0.19);
    bodyGroup.add(eye);
  }

  // tail
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.18, 4), wingMat);
  tail.rotation.x = -Math.PI / 2 - 0.25;
  tail.position.set(0, 0.02, -0.2);
  bodyGroup.add(tail);

  // wings
  const wings = [];
  for (const s of [-1, 1]) {
    const wing = new THREE.Group();
    wing.position.set(s * 0.07, 0.02, 0.01);
    const feather = new THREE.Mesh(UNIT_SPHERE, wingMat);
    feather.scale.set(0.2, 0.016, 0.115);
    feather.position.x = s * 0.17;
    wing.add(feather);
    group.add(wing);
    wings.push(wing);
  }

  addShadow(group);
  const seed = Math.random() * Math.PI * 2;

  return {
    group,
    height: 0.35,
    update(dt, time, anim = {}) {
      const flap = Math.sin(time * 15 + seed);
      const lifting = anim.moving ? 1 : 0.35;
      wings[0].rotation.z = (0.15 + flap * 0.8) * lifting;
      wings[1].rotation.z = -(0.15 + flap * 0.8) * lifting;
      bodyGroup.position.y = Math.sin(time * 2.2 + seed) * 0.04;
    },
  };
}

// ===========================================================================
// Billboards: floating health bars and text labels
// ===========================================================================

export function makeBar({ width = 1.25, height = 0.11, color = 0x7fd16b } = {}) {
  const group = new THREE.Group();
  const bgMat = new THREE.MeshBasicMaterial({
    color: 0x05090a, transparent: true, opacity: 0.78, depthTest: false, depthWrite: false, toneMapped: false,
  });
  const bg = new THREE.Mesh(new THREE.PlaneGeometry(width + 0.07, height + 0.07), bgMat);
  bg.renderOrder = 48;
  group.add(bg);

  const fillGeo = new THREE.PlaneGeometry(1, 1).translate(0.5, 0, 0);
  const fillMat = new THREE.MeshBasicMaterial({
    color, transparent: true, opacity: 1, depthTest: false, depthWrite: false, toneMapped: false,
  });
  const fill = new THREE.Mesh(fillGeo, fillMat);
  fill.scale.set(width, height, 1);
  fill.position.set(-width / 2, 0, 0.002);
  fill.renderOrder = 49;
  group.add(fill);

  return {
    group,
    width,
    height,
    setFraction(f) {
      const frac = clamp(f, 0, 1);
      fill.scale.x = Math.max(0.0001, width * frac);
      fill.visible = frac > 0.002;
    },
    setColor(c) {
      fillMat.color.set(c);
    },
    dispose() {
      bg.geometry.dispose();
      bgMat.dispose();
      fillGeo.dispose();
      fillMat.dispose();
    },
  };
}

export function makeLabel(text, { color = '#f4ead8', bg = 'rgba(7,12,14,0.78)', fontSize = 40, height = 0.46 } = {}) {
  const canvas = document.createElement('canvas');
  let ctx = canvas.getContext('2d');
  const font = `700 ${fontSize}px "Segoe UI", system-ui, sans-serif`;
  ctx.font = font;
  const textW = Math.ceil(ctx.measureText(text).width);
  const padX = 30;
  canvas.width = textW + padX * 2;
  canvas.height = fontSize + 30;
  ctx = canvas.getContext('2d');
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = bg;
  if (ctx.roundRect) {
    ctx.beginPath();
    ctx.roundRect(3, 3, canvas.width - 6, canvas.height - 6, 20);
    ctx.fill();
  } else {
    ctx.fillRect(3, 3, canvas.width - 6, canvas.height - 6);
  }
  ctx.fillStyle = color;
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  const mat = new THREE.SpriteMaterial({
    map: tex, transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.renderOrder = 60;
  const aspect = canvas.width / canvas.height;
  sprite.scale.set(height * aspect, height, 1);
  sprite.center.set(0.5, 0);
  return sprite;
}

export function disposeObject(obj) {
  if (!obj) return;
  obj.traverse((o) => {
    if (o.isMesh && o.geometry && !o.geometry.userData.shared) {
      o.geometry.dispose?.();
    }
    if (o.isSprite || o.isMesh) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!m) continue;
        if (m.map && m.map.isCanvasTexture) m.map.dispose();
        m.dispose?.();
      }
    }
  });
}
