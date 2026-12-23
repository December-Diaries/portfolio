import * as THREE from 'three';
import {
  ZOMBIE_TYPES, HUNTER_TYPES, ANIMALS, DAY_HP_SCALE, DAY_DMG_SCALE, DAY_SPEED_SCALE,
  XP_HP_SCALE, XP_DMG_SCALE, XP_SPEED_SCALE, XP_STUN_RES, XP_KNOCK_RES, MAX_XP,
  TERRITORY_RADIUS, ALLY_EVOLVE_TRUST, ALLY_GUARDIAN_STAT_MULT,
  HARPOON_COOLDOWN, HARPOON_RANGE, HARPOON_MIN_RANGE, HARPOON_PULL_DURATION,
  HARPOON_CARRIER_CHANCE, NIGHT_DURATION, MAX_FACTION_ROSTER,
  HUNTER_FAT_MAX, HUNTER_FAT_HP_MULT, HUNTER_FAT_DMG_MULT, HUNTER_FAT_SPEED_MULT,
  zombieTypePool, hunterTypePool, DNA_DROP_INFO,
} from './config.js?v=20261222z';
import {
  createHumanoidZombie, createHumanoidZombieBoss, createHumanoidHunter,
  createHunterBossModel, createQuadruped, createBird, createBambooStalk, createDnaPickupModel,
  makeBar, makeLabel, disposeObject,
} from './models.js?v=20261222z';
import {
  TAU, clamp, lerp, damp, dampAngle, dist2D, rand, easeOutCubic, weighted, choice,
} from './utils.js?v=20261222z';

const ICE_GEO = new THREE.IcosahedronGeometry(1, 0);
ICE_GEO.userData.shared = true;
const ICE_MAT = new THREE.MeshStandardMaterial({
  color: 0x9fe8ff,
  emissive: 0x2e8fc4,
  emissiveIntensity: 0.55,
  transparent: true,
  opacity: 0.42,
  roughness: 0.12,
  metalness: 0.1,
  flatShading: true,
  depthWrite: false,
});

function makeIceShell(height, radius) {
  const mesh = new THREE.Mesh(ICE_GEO, ICE_MAT);
  mesh.position.set(0, height * 0.5, 0);
  mesh.scale.set(radius * 1.75, height * 0.56, radius * 1.75);
  mesh.visible = false;
  mesh.renderOrder = 2;
  return mesh;
}

function disposeBar(scene, bar) {
  if (!bar) return;
  scene.remove(bar.group);
  bar.dispose();
}

function disposeLabel(scene, label) {
  if (!label) return;
  scene.remove(label);
  if (label.material) {
    if (label.material.map) label.material.map.dispose();
    label.material.dispose();
  }
}

function placeBillboard(obj, x, y, z, camera) {
  obj.position.set(x, y, z);
  if (obj.quaternion) obj.quaternion.copy(camera.quaternion);
}

const DNA_MIN_DAY = { panda: 2, sloth: 3 };

// ===========================================================================
// ENEMY — shared implementation for both hostile factions
// ===========================================================================

export class Enemy {
  constructor(game, { faction = 'zombie', type, x, z, day = 1, fromAnimal = false, roster = null, harpoon = false, dna = null } = {}) {
    const def = (faction === 'hunter' ? HUNTER_TYPES[type] : ZOMBIE_TYPES[type])
      || (faction === 'hunter' ? HUNTER_TYPES.scout : ZOMBIE_TYPES.walker);
    const resolvedType = (faction === 'hunter' ? HUNTER_TYPES[type] : ZOMBIE_TYPES[type]) ? type : (faction === 'hunter' ? 'scout' : 'walker');
    this.game = game;
    this.faction = faction;
    this.type = resolvedType;
    this.def = def;
    this.name = def.name;
    this.isHunter = faction === 'hunter';
    this.isConverted = fromAnimal;
    this.alive = true;
    this.targetable = true;
    this.removed = false;
    this.isMinion = !!def.bossMinion;
    this.bossOwner = null;
    this.minionTarget = null;
    this.minionCast = null;
    this.minionHooked = null;
    this.minionState = 'seek';
    this.minionHadTarget = false;

    this.xp = clamp(roster?.xp ?? 0, 0, MAX_XP);
    this.harpoon = !!(roster?.harpoon ?? harpoon);
    this.dna = roster?.dna ?? dna ?? null;
    this.fat = this.isHunter ? clamp(roster?.fat ?? 0, 0, HUNTER_FAT_MAX) : 0;
    this.rosterId = roster?.id ?? null;

    const hpScale = fromAnimal ? 1 + (day - 1) * 0.05 : DAY_HP_SCALE(day);
    const dmgScale = fromAnimal ? 1 + (day - 1) * 0.04 : DAY_DMG_SCALE(day);
    const speedScale = fromAnimal ? 1 + (day - 1) * 0.01 : DAY_SPEED_SCALE(day);
    const fatHp = 1 + this.fat * HUNTER_FAT_HP_MULT;
    const fatDmg = 1 + this.fat * HUNTER_FAT_DMG_MULT;
    const fatSpeed = 1 - this.fat * HUNTER_FAT_SPEED_MULT;

    this.maxHp = Math.max(1, Math.round(def.hp * hpScale * XP_HP_SCALE(this.xp) * fatHp));
    this.hp = this.maxHp;
    this.speed = def.speed * speedScale * XP_SPEED_SCALE(this.xp) * fatSpeed;
    this.damage = def.damage * dmgScale * XP_DMG_SCALE(this.xp) * fatDmg;
    this.infect = def.infect ?? 0;
    this.attackCooldown = def.attackCooldown;
    this.attackTimer = rand(0.2, 0.7);
    this.range = def.range;
    this.preferredRange = def.preferredRange || def.range * 0.7;
    this.radius = def.radius;
    this.knockRes = clamp((def.knockRes || 0) + XP_KNOCK_RES(this.xp), 0, 0.9);
    this.stunRes = clamp((def.stunRes || 0) + XP_STUN_RES(this.xp), 0, 0.85);
    this.ranged = !!(faction === 'hunter' && def.ranged);
    this.isBoss = !!def.boss;

    // Faction-specific timers: zombie bosses shriek for their warren, hunters
    // aim telegraphed shots and trappers lob snares.
    this.warrenCooldown = def.summonInterval ? rand(2.4, 4.0) : 0;
    this.hurlCooldown = def.boss ? rand(2.8, 4.5) : 0;
    this.launch = null;
    this.aimCast = null;
    this.aimMesh = null;
    this.recoil = 0;
    this.snareTimer = (this.isHunter && def.snare) ? rand(2.5, 5.0) : 0;
    this.strafeDir = Math.random() < 0.5 ? 1 : -1;
    this.strafeTimer = rand(1.4, 3.2);

    if (this.isBoss) {
      this.model = this.isHunter ? createHunterBossModel() : createHumanoidZombieBoss();
    } else if (this.isHunter) {
      this.model = createHumanoidHunter(resolvedType, { dna: this.dna, fat: this.fat });
    } else if (def.model === 'humanoid') {
      this.model = createHumanoidZombie(resolvedType);
    } else {
      const species = def.model.slice(2);
      this.model = createQuadruped(species, { infected: true });
      if (def.scale && def.scale !== 1) {
        this.model.group.scale.setScalar(this.model.group.scale.x * def.scale);
      }
    }
    const modelOwnScale = def.model === 'humanoid' || def.model === 'boss' || def.model === 'hunter_boss';
    this.height = this.model.height * (modelOwnScale ? 1 : (def.scale || 1));

    this.group = new THREE.Group();
    this.group.add(this.model.group);
    this.group.position.set(x, 0, z);
    this.group.scale.setScalar(0.2);
    game.scene.add(this.group);

    this.iceShell = makeIceShell(this.height, this.radius);
    this.group.add(this.iceShell);

    this.bar = makeBar({
      width: 1.05 + this.radius * 0.55,
      height: 0.1,
      color: this.isHunter ? 0xffbe62 : 0xe86a55,
    });
    this.bar.group.visible = false;
    game.scene.add(this.bar.group);

    this.label = null;
    const notable = this.isBoss || this.isMinion
      || (this.isConverted && this.type !== 'z_rabbit')
      || this.xp > 0 || this.harpoon || this.dna || this.fat > 0;
    if (notable) {
      let text = this.isBoss
        ? (def.bossName || this.name).toUpperCase()
        : this.name.toUpperCase();
      if (!this.isBoss) {
        if (this.xp > 0) text += ` · VET ${this.xp}`;
        if (this.harpoon) text += ' · HARPOON';
        if (this.fat > 0) text += ` · WELL-FED ×${this.fat}`;
        if (this.dna && DNA_DROP_INFO[this.dna]) text += ` · ${DNA_DROP_INFO[this.dna].name.toUpperCase()}`;
      }
      this.label = makeLabel(text, {
        color: this.isBoss ? (this.isHunter ? '#ffd9a0' : '#d4ff9e') : this.isHunter ? '#ffe0a8' : '#ffb09a',
        bg: this.isBoss ? (this.isHunter ? 'rgba(24,15,6,0.88)' : 'rgba(8,18,10,0.84)') : this.isHunter ? 'rgba(18,13,7,0.8)' : 'rgba(24,8,10,0.78)',
        fontSize: 34,
        height: this.isBoss ? 0.36 : 0.28,
      });
      game.scene.add(this.label);
    }

    this.yaw = Math.random() * TAU;
    this.group.rotation.y = this.yaw;
    this.frontWidth = 0;
    this.hurlTargetLogged = false;

    this.freezeTimer = 0;
    this.stunTimer = 0;
    this.drowsyTimer = 0;
    this.drowsyFactor = 0.42;
    this.slowed = false;
    this.spawnT = 0;
    this.kbx = 0;
    this.kbz = 0;
    this.attackAnim = 0;
    this.attackAnimDur = 0.34;
    this.statusFxTimer = 0;

    this.harpoonCooldown = this.harpoon ? rand(3.5, 8.5) : 0;
    this.harpoonCast = null;
    this.harpoonPull = null;
    this.minigun = def.minigun ? {
      state: 'idle', timer: 0, spin: 0, shotsLeft: 0, shotTimer: 0,
      strafeDir: Math.random() < 0.5 ? 1 : -1, strafeTimer: rand(1.5, 3.2), recoil: 0,
    } : null;

    this.retreating = false;
    this.retreatDone = false;
    this.target = null;
    this.retargetTimer = rand(0, 0.4);
    this.playerBias = fromAnimal ? 0.9 : this.isHunter ? rand(0.98, 1.14) : rand(0.92, 1.12);
    this.walked = false;
  }

  get x() { return this.group.position.x; }
  get z() { return this.group.position.z; }

  _pickTarget() {
    const g = this.game;
    let best = null;
    let bestScore = Infinity;
    const px = this.group.position.x;
    const pz = this.group.position.z;

    const consider = (e, weight) => {
      if (!e || !e.alive || e.targetable === false) return;
      const ep = e.group.position;
      const d = dist2D(px, pz, ep.x, ep.z);
      let w = weight;
      if (e === g.player) w *= this.playerBias;
      if (e.isRabbit && d > 7) return;
      const score = d * w;
      if (score < bestScore) { bestScore = score; best = e; }
    };

    consider(g.player, 1.0);
    for (const a of g.allies) consider(a, 1.05);
    if (this.faction === 'zombie') {
      // The infected spread through the wildlife.
      for (const w of g.wildAnimals) consider(w, 0.84);
      for (const r of g.rabbits) if (r.alive) consider(r, 1.3);
    } else {
      // Hunters also stalk wildlife — poaching a wild animal feeds them.
      for (const w of g.wildAnimals) consider(w, 0.88);
    }

    if (!best) best = g.player;
    return best;
  }

  _pickHarpoonTarget() {
    const g = this.game;
    const px = this.group.position.x;
    const pz = this.group.position.z;
    let best = null;
    let bestScore = Infinity;
    const consider = (e, weight) => {
      if (!e || !e.alive || e.targetable === false) return;
      if (e.isPlayer && (e.invuln > 0 || (e.dash && e.dash.active))) return;
      const ep = e.group.position;
      const d = dist2D(px, pz, ep.x, ep.z);
      if (d < HARPOON_MIN_RANGE || d > HARPOON_RANGE) return;
      const score = d * weight;
      if (score < bestScore) { bestScore = score; best = e; }
    };
    consider(g.player, 0.85);
    for (const a of g.allies) consider(a, 1.0);
    return best;
  }

  // ----------------------------------------------------------------------
  // Hunter aim telegraph
  // ----------------------------------------------------------------------

  _beginAim(target) {
    if (!target || !target.alive) return;
    this._cancelAim();
    this.aimCast = { t: 0, dur: 0.46, target };
    const g = this.game;
    const geo = new THREE.CylinderGeometry(0.032, 0.032, 1, 5);
    geo.translate(0, 0.5, 0);
    // Aim line is warning-red; the actual bolt/tracer uses the hunter's own
    // projectile colour so "aiming" and "attack" lines never look alike.
    const mat = new THREE.MeshBasicMaterial({
      color: 0xff4553, transparent: true, opacity: 0.78,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 8;
    g.scene.add(mesh);
    this.aimMesh = mesh;
    g.audio.hunterAim();
    const p = this.group.position;
    const tp = target.group.position;
    this.yaw = Math.atan2(tp.x - p.x, tp.z - p.z);
    this.group.rotation.y = this.yaw;
    // closing warning ring on the target while the red aim line charges
    g.fx.ring({ x: tp.x, z: tp.z }, { color: 0xff5a55, from: 1.0, to: 0.35, duration: 0.46, opacity: 0.8 });
  }

  _updateAim(dt) {
    const c = this.aimCast;
    if (!c) return;
    const g = this.game;
    if (!c.target || !c.target.alive) {
      this._cancelAim();
      return;
    }
    c.t += dt;
    const p = this.group.position;
    const tp = c.target.group.position;
    const dx = tp.x - p.x;
    const dz = tp.z - p.z;
    this.yaw = dampAngle(this.yaw, Math.atan2(dx, dz), 12, dt);
    this.group.rotation.y = this.yaw;

    const mesh = this.aimMesh;
    if (mesh) {
      const sx = p.x;
      const sy = 1.35;
      const sz = p.z;
      const vx = tp.x - sx;
      const vy = 1.15 - sy;
      const vz = tp.z - sz;
      const len = Math.hypot(vx, vy, vz) || 1;
      mesh.position.set(sx, sy, sz);
      mesh.scale.set(1, len, 1);
      mesh.quaternion.setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        new THREE.Vector3(vx / len, vy / len, vz / len),
      );
      const prog = clamp(c.t / c.dur, 0, 1);
      mesh.material.color.setHex(prog > 0.72 ? 0xff1a24 : 0xff3d4c);
      mesh.material.opacity = 0.58 + 0.18 * Math.sin(c.t * 34) + prog * 0.24;
    }

    if (c.t >= c.dur) {
      const target = c.target;
      this._cancelAim();
      if (target && target.alive) {
        this._fireProjectile(target);
        this.attackTimer = this.attackCooldown * rand(0.92, 1.1);
      }
    }
  }

  _cancelAim() {
    if (this.aimMesh) {
      this.game.scene.remove(this.aimMesh);
      this.aimMesh.geometry.dispose();
      this.aimMesh.material.dispose();
      this.aimMesh = null;
    }
    this.aimCast = null;
  }

  // ----------------------------------------------------------------------
  // Zombie boss: call every rabbit in the field into the infected warren
  // ----------------------------------------------------------------------

  performWarrenShriek(game, { fromCutscene = false } = {}) {
    const g = game || this.game;
    const p = this.group.position;
    this.attackAnim = this.attackAnimDur;
    this.warrenCooldown = (this.def.summonInterval || 13) * (this.drowsyTimer > 0 ? 1.35 : 1);
    const height = this.height || 4;

    g.fx.ring({ x: p.x, z: p.z }, { color: 0xa8ff6b, from: 0.8, to: 12.5, duration: 0.85, opacity: 0.9 });
    g.fx.ring({ x: p.x, z: p.z }, { color: 0xcf6dff, from: 0.4, to: 7.0, duration: 0.65, opacity: 0.85 });
    g.fx.burst(
      { x: p.x, y: height * 0.45, z: p.z },
      { count: 38, color: 0xa8ff6b, color2: 0xcf6dff, speed: 8.5, speedMin: 1.4, life: 1.05, size: 0.4, gravity: -1.1, up: 1.6, radius: 1.0 },
    );
    g.fx.flashLight({ x: p.x, z: p.z }, 0x9cff72, 15, 0.6);
    g.fx.shake(fromCutscene ? 0.55 : 0.42);
    g.audio.bossShriek();

    const converted = g.convertAllRabbits(this);
    if (!fromCutscene) {
      if (converted > 0) {
        g.ui.toast(
          `The Harebinder shrieks — ${converted} rabbit${converted === 1 ? '' : 's'} rise as infected!`,
          'danger',
          3.2,
        );
      } else {
        g.ui.toast('The Harebinder shrieks for its warren...', 'danger', 2.6);
      }
    }
    return converted;
  }

  freeze(duration) {
    if (!this.alive) return;
    this.freezeTimer = Math.max(this.freezeTimer, duration);
    this.iceShell.visible = true;
    this.attackAnim = 0;
    this.kbx = 0;
    this.kbz = 0;
    this.harpoonCast = null;
    this._cancelAim();
    const p = this.group.position;
    this.game.fx.burst(
      { x: p.x, y: this.height * 0.5, z: p.z },
      { count: 7, color: 0x9fe8ff, color2: 0xffffff, speed: 2.9, life: 0.55, size: 0.24, gravity: 0.7, up: 0.4, radius: this.radius },
    );
  }

  applyDrowsy(duration, factor = 0.42) {
    if (!this.alive) return;
    this.drowsyTimer = Math.max(this.drowsyTimer, duration);
    this.drowsyFactor = Math.min(this.drowsyFactor, factor);
    const p = this.group.position;
    this.game.fx.burst(
      { x: p.x, y: this.height * 0.65, z: p.z },
      { count: 5, color: 0xffd08a, color2: 0xb08cff, speed: 1.1, speedMin: 0.2, life: 0.8, size: 0.18, gravity: 0.25, up: 0.5, radius: this.radius * 0.6, drag: 1.5 },
    );
  }

  takeDamage(amount, { stun = 0, knockback = 0, dirX = 0, dirZ = 0, freezeBonus = true } = {}) {
    if (!this.alive) return 0;
    let dmg = amount;
    const frozen = this.freezeTimer > 0;
    if (frozen && freezeBonus) dmg *= 1.5;
    dmg = Math.round(dmg * 10) / 10;

    this.hp -= dmg;

    if (knockback > 0) {
      const k = knockback * 6 * (1 - this.knockRes);
      this.kbx += dirX * k;
      this.kbz += dirZ * k;
    }
    if (stun > 0) {
      this.stunTimer = Math.max(this.stunTimer, stun * (1 - this.stunRes));
      this.harpoonCast = null;
      this._cancelAim();
    }

    const p = this.group.position;
    this.game.fx.damageText(
      { x: p.x, y: this.height + 0.15, z: p.z },
      `-${Math.round(dmg)}`,
      frozen ? 'crit' : '',
      dmg >= 34,
    );
    this.game.fx.burst(
      { x: p.x, y: this.height * 0.52, z: p.z },
      {
        count: 5,
        color: this.isHunter ? 0xffc06a : (this.type.startsWith('z_') ? 0xcf6dff : 0xb7dd6c),
        color2: this.isHunter ? 0xfff0d0 : 0xf4f0b0,
        speed: 3.3,
        life: 0.34,
        size: 0.22,
        gravity: -4.5,
        up: 0.7,
        radius: this.radius * 0.55,
      },
    );

    if (this.hp <= 0) {
      this.hp = 0;
      this.die();
    }
    return dmg;
  }

  die() {
    if (!this.alive) return;
    this.alive = false;
    this.targetable = false;
    this.harpoonCast = null;
    const p = this.group.position;
    const g = this.game;
    g.fx.burst(
      { x: p.x, y: this.height * 0.55, z: p.z },
      {
        count: 20,
        color: this.isHunter ? 0xffbe62 : (this.type.startsWith('z_') ? 0xcf6dff : 0x9ed36a),
        color2: 0xfff0c0,
        speed: 5.2,
        life: 0.7,
        size: 0.32,
        gravity: -3.5,
        up: 1.4,
        radius: this.radius * 0.6,
      },
    );
    g.fx.ring({ x: p.x, y: 0, z: p.z }, {
      color: this.isHunter ? 0xffbe62 : 0xb7dd6c,
      from: 0.4, to: 2.2, duration: 0.38, opacity: 0.5,
    });
    g.onEnemyKilled(this);
  }

  applyHarpoonPull(source, duration = HARPOON_PULL_DURATION) {
    if (!this.alive || this.isBoss || !source || !source.group) return;
    const p = this.group.position;
    const sp = source.group.position;
    const dx = sp.x - p.x;
    const dz = sp.z - p.z;
    const d = Math.hypot(dx, dz) || 1;
    const stop = 2.1;
    if (d <= stop) return;
    this.harpoonPull = {
      fromX: p.x,
      fromZ: p.z,
      toX: sp.x - (dx / d) * stop,
      toZ: sp.z - (dz / d) * stop,
      t: 0,
      dur: duration,
    };
  }

  _beginHarpoonCast(target) {
    const g = this.game;
    const p = this.group.position;
    const tp = target.group.position;
    this.harpoonCast = {
      t: 0,
      dur: 0.55,
      target,
      startX: tp.x,
      startZ: tp.z,
      fired: false,
    };
    this.attackAnim = this.attackAnimDur;
    if (g.factions && g.factions[this.faction]) {
      g.factions[this.faction].harpoonLockUntil = g.time + 4.5;
    }
    const color = this.isHunter ? 0xffc56a : 0xa8e06a;
    g.fx.beam({ x: p.x, z: p.z }, { x: tp.x, z: tp.z }, { color, duration: 0.5, radius: 0.035, opacity: 0.75 });
    g.fx.ring({ x: tp.x, z: tp.z }, { color: 0xff6a4a, from: 0.3, to: 1.4, duration: 0.5, opacity: 0.8 });
    g.audio.harpoon();
  }

  _updateHarpoonCast(dt) {
    const g = this.game;
    const c = this.harpoonCast;
    c.t += dt;
    const target = c.target;
    if (!target || !target.alive) {
      this.harpoonCast = null;
      this.harpoonCooldown = Math.min(this.harpoonCooldown || 4, 4);
      return;
    }
    const p = this.group.position;
    const tp = target.group.position;
    this.yaw = dampAngle(this.yaw, Math.atan2(tp.x - p.x, tp.z - p.z), 10, dt);
    this.group.rotation.y = this.yaw;

    if (c.t < c.dur) return;

    // fire — the target can dodge by dashing or moving far during the wind-up
    const moved = dist2D(tp.x, tp.z, c.startX, c.startZ);
    const dist = dist2D(p.x, p.z, tp.x, tp.z);
    const dodged = moved > 2.2 || dist > HARPOON_RANGE * 1.25
      || (target.isPlayer && (target.invuln > 0 || (target.dash && target.dash.active)));
    const color = this.isHunter ? 0xffc56a : 0xa8e06a;
    g.fx.beam({ x: p.x, z: p.z }, { x: tp.x, z: tp.z }, {
      color: dodged ? 0x9aa0a6 : color,
      duration: 0.4,
      radius: dodged ? 0.025 : 0.06,
      opacity: 0.95,
    });
    if (!dodged) {
      if (target.applyHarpoonPull) target.applyHarpoonPull(this, HARPOON_PULL_DURATION);
      if (target.takeDamage) target.takeDamage(this.damage * 0.4, this);
      g.fx.shake(0.26);
      g.audio.harpoon();
      if (!g._harpoonToastAt || g.time - g._harpoonToastAt > 3.5) {
        g._harpoonToastAt = g.time;
        g.ui.toast(
          this.isHunter
            ? 'A hunter harpoon reels you in!'
            : 'An infected harpoon drags you toward the horde!',
          'danger',
          2.4,
        );
      }
    } else {
      g.fx.ring({ x: c.startX, z: c.startZ }, { color: 0x9aa0a6, from: 0.3, to: 1.2, duration: 0.3, opacity: 0.5 });
    }
    this.harpoonCast = null;
    this.harpoonCooldown = HARPOON_COOLDOWN * (this.drowsyTimer > 0 ? 1.3 : 1);
  }

  update(dt, time, camera) {
    if (!this.alive) return;

    // spawn pop-in
    if (this.spawnT < 1) {
      this.spawnT = Math.min(1, this.spawnT + dt / 0.42);
      this.group.scale.setScalar(0.25 + 0.75 * easeOutCubic(this.spawnT));
    }

    const g = this.game;
    const p = this.group.position;

    // ----- hurled hares in flight (ballistic arc from the boss to the bear)
    if (this.launch) {
      const L = this.launch;
      if (L.delay > 0) {
        L.delay -= dt;
        return;
      }
      L.t += dt;
      const prog = clamp(L.t / L.dur, 0, 1);
      p.x = lerp(L.fromX, L.toX, prog);
      p.z = lerp(L.fromZ, L.toZ, prog);
      p.y = Math.max(0, lerp(L.fromY, 0, prog) + Math.sin(prog * Math.PI) * L.arc);
      this.yaw = L.yaw;
      this.group.rotation.set(prog * Math.PI * 2 * L.spin, L.yaw, 0);
      this.model.update(dt, time, { moving: true });
      L.trailTimer -= dt;
      if (L.trailTimer <= 0) {
        L.trailTimer = 0.05;
        g.fx.burst(
          { x: p.x, y: p.y + 0.25, z: p.z },
          { count: 2, color: 0xcf6dff, color2: 0xa8ff6b, speed: 0.9, life: 0.4, size: 0.22, gravity: -1.4, up: 0.1, radius: 0.12 },
        );
      }
      if (prog >= 1) {
        p.y = 0;
        this.launch = null;
        this.group.rotation.set(0, this.yaw, 0);
        this.group.scale.setScalar(1);
        this.spawnT = 1;
        g.fx.ring({ x: p.x, z: p.z }, { color: 0xcf6dff, from: 0.3, to: 1.9, duration: 0.38, opacity: 0.85 });
        g.fx.burst(
          { x: p.x, y: 0.35, z: p.z },
          { count: 16, color: 0xcf6dff, color2: 0xa8ff6b, speed: 3.2, life: 0.55, size: 0.26, gravity: -1.5, up: 0.8, radius: 0.35 },
        );
        g.fx.shake(0.16);
        g.audio.hit();
        const pl = g.player;
        if (pl && pl.alive && dist2D(p.x, p.z, pl.group.position.x, pl.group.position.z) < 1.9) {
          pl.takeDamage(this.damage * 0.55, this);
        }
        this.attackTimer = rand(0.25, 0.55);
      }
      this._updateBillboards(camera, false, false);
      return;
    }

    // ----- retreat at dawn
    if (this.retreating || g.dayEnding) {
      this.retreating = true;
      this.harpoonCast = null;
      this._cancelAim();
      const r = Math.hypot(p.x, p.z) || 1;
      const sp = this.speed * 1.5;
      p.x += (p.x / r) * sp * dt;
      p.z += (p.z / r) * sp * dt;
      this.yaw = dampAngle(this.yaw, Math.atan2(p.x, p.z), 8, dt);
      this.group.rotation.y = this.yaw;
      this.model.update(dt, time, { moving: true });
      this.bar.group.visible = false;
      if (this.label) {
        this.label.visible = false;
      }
      if (r > 45) {
        this.alive = false;
        this.retreatDone = true;
      }
      return;
    }

    // Dragged in by a hunter harpoon (the Marshal's Executioner reeling in
    // an infected zombie for execution) — overrides normal movement briefly.
    if (this.harpoonPull) {
      const hp = this.harpoonPull;
      hp.t += dt;
      const prog = clamp(hp.t / hp.dur, 0, 1);
      const e = easeOutCubic(prog);
      p.x = lerp(hp.fromX, hp.toX, e);
      p.z = lerp(hp.fromZ, hp.toZ, e);
      const r = Math.hypot(p.x, p.z);
      const lim = TERRITORY_RADIUS - 0.8;
      if (r > lim) { p.x *= lim / r; p.z *= lim / r; }
      if (prog >= 1) this.harpoonPull = null;
      this.group.rotation.y = this.yaw;
      const attackP = this.attackAnim > 0 ? 1 - this.attackAnim / this.attackAnimDur : -1;
      this.model.update(dt, time, { moving: false, attackP, drowsy: this.drowsyTimer > 0 });
      this._updateBillboards(camera, false, this.drowsyTimer > 0);
      return;
    }

    // timers
    if (this.freezeTimer > 0) {
      this.freezeTimer -= dt;
      if (this.freezeTimer <= 0) {
        this.freezeTimer = 0;
        this.iceShell.visible = false;
      }
    }
    const frozen = this.freezeTimer > 0;
    if (this.stunTimer > 0) this.stunTimer = Math.max(0, this.stunTimer - dt);
    if (this.drowsyTimer > 0) {
      this.drowsyTimer -= dt;
      if (this.drowsyTimer <= 0) {
        this.drowsyTimer = 0;
        this.drowsyFactor = 0.42;
      }
    }
    const drowsy = this.drowsyTimer > 0;
    const surging = !this.isHunter && g.factions?.zombie?.surgeUntil > g.time;
    this.attackTimer -= dt * (drowsy ? 0.55 : 1) * (surging ? 1.15 : 1);
    if (this.attackAnim > 0) this.attackAnim = Math.max(0, this.attackAnim - dt);
    if (this.recoil > 0) this.recoil = Math.max(0, this.recoil - dt);
    if (this.harpoonCooldown > 0) this.harpoonCooldown = Math.max(0, this.harpoonCooldown - dt * (drowsy ? 0.5 : 1));

    if (drowsy) {
      this.statusFxTimer -= dt;
      if (this.statusFxTimer <= 0) {
        this.statusFxTimer = rand(0.55, 0.95);
        g.fx.burst(
          { x: p.x + rand(-0.3, 0.3), y: this.height * 0.7 + rand(0, 0.3), z: p.z + rand(-0.3, 0.3) },
          { count: 1, color: 0xffd08a, color2: 0xc9a6ff, speed: 0.4, speedMin: 0.1, life: 0.9, size: 0.16, gravity: 0.3, up: 0.55, radius: 0.1, drag: 0.8 },
        );
      }
    }

    // target
    this.retargetTimer -= dt;
    if (!this.target || !this.target.alive || this.retargetTimer <= 0) {
      this.target = this._pickTarget();
      this.retargetTimer = rand(0.45, 0.85);
    }

    // knockback
    if (Math.abs(this.kbx) > 0.02 || Math.abs(this.kbz) > 0.02) {
      p.x += this.kbx * dt;
      p.z += this.kbz * dt;
      const k = Math.exp(-6 * dt);
      this.kbx *= k;
      this.kbz *= k;
    }

    let moving = false;
    const canAct = !frozen && this.stunTimer <= 0;

    // Hunter boss (The Iron Marshal) and his executioner minion run custom AI.
    if (this.isMinion) {
      this._updateMinion(dt, time, camera, { frozen, drowsy, canAct });
      return;
    }
    if (this.isBoss && this.isHunter) {
      this._updateMarshalAI(dt, time, camera, { frozen, drowsy, canAct });
      return;
    }

    // telegraphed hunter aim wind-up
    if (this.aimCast && !canAct) this._cancelAim();
    if (this.aimCast) {
      this._updateAim(dt);
      const stillAiming = this.aimCast;
      const aimP = stillAiming ? clamp(stillAiming.t / stillAiming.dur, 0, 1) : 0;
      const attackP = this.attackAnim > 0 ? 1 - this.attackAnim / this.attackAnimDur : -1;
      if (!frozen) {
        this.model.update(dt, time, {
          moving: false, attackP, drowsy,
          aiming: !!stillAiming, aimP,
          recoil: this.recoil > 0 ? 1 - this.recoil / 0.22 : 0,
        });
      }
      this._updateBillboards(camera, frozen, drowsy);
      return;
    }

    // zombie boss periodically calls the warren and hurls infected hares
    if (this.isBoss && canAct) {
      this.warrenCooldown -= dt * (drowsy ? 0.55 : 1);
      if (this.warrenCooldown <= 0) {
        this.performWarrenShriek(g);
      }
      if (this.target && this.target.alive) {
        this.hurlCooldown -= dt * (drowsy ? 0.6 : 1);
        if (this.hurlCooldown <= 0) {
          this.hurlCooldown = rand(5.6, 7.6);
          this.attackAnimDur = 0.5;
          this.attackAnim = 0.5;
          const count = (this.xp >= 2 || g.day >= 8) ? 2 : 1;
          g.throwBossHares(this, count);
        }
      }
    }

    // harpoon wind-up / fire
    if (this.harpoon && !this.harpoonCast && canAct && this.harpoonCooldown <= 0) {
      const lockUntil = g.factions?.[this.faction]?.harpoonLockUntil || 0;
      if (g.time >= lockUntil) {
        const ht = this._pickHarpoonTarget();
        if (ht) this._beginHarpoonCast(ht);
      }
    }
    if (this.harpoonCast) {
      this._updateHarpoonCast(dt);
      const attackP = this.attackAnim > 0 ? 1 - this.attackAnim / this.attackAnimDur : -1;
      if (!frozen) {
        this.model.update(dt, time, {
          moving: false, attackP, drowsy,
          recoil: this.recoil > 0 ? 1 - this.recoil / 0.22 : 0,
        });
      }
      this._updateBillboards(camera, frozen, drowsy);
      return;
    }

    if (canAct && this.target) {
      const tpos = this.target.group.position;
      const dx = tpos.x - p.x;
      const dz = tpos.z - p.z;
      const dist = Math.hypot(dx, dz) || 0.001;
      const reach = this.range + (this.target.radius || 0.55);
      const yawToTarget = Math.atan2(dx, dz);
      let moveX = 0;
      let moveZ = 0;
      let approachDist = Infinity;

      // Trappers lob a snare net at range to root prey before closing in.
      if (this.def.snare) {
        this.snareTimer -= dt * (drowsy ? 0.6 : 1);
        if (this.snareTimer <= 0 && this.attackTimer <= 0) {
          const canSnare = !this.target.isWild && !this.target.isRabbit;
          if (canSnare && dist > 2.4 && dist < 9.5) {
            this.snareTimer = (this.def.snareCooldown || 9.5) + rand(0, 2.5);
            this.attackTimer = this.attackCooldown * 0.7;
            this.attackAnim = this.attackAnimDur;
            const muzzle = this._getMuzzleOrigin();
            g.projectiles.push(new Projectile(g, {
              owner: this,
              x: muzzle.x,
              y: muzzle.y,
              z: muzzle.z,
              target: this.target,
              speed: 10.5,
              damage: this.damage * 0.4,
              color: 0xd8efb0,
              effect: 'snare',
              effectDuration: 1.7,
              radius: 0.36,
              scale: 1.35,
            }));
            g.audio.snare();
            g.fx.burst(
              { x: muzzle.x, y: muzzle.y, z: muzzle.z },
              { count: 6, color: 0xd8efb0, color2: 0xffffff, speed: 2.2, life: 0.3, size: 0.2, gravity: -2, up: 0.4, radius: 0.2 },
            );
          } else if (dist <= 2.4) {
            this.snareTimer = 0.8;
          }
        }
      }

      if (this.ranged) {
        // Keep distance, circle at range and fire telegraphed shots.
        if (dist > this.range * 0.9) {
          moveX = dx / dist;
          moveZ = dz / dist;
        } else if (dist < this.preferredRange * 0.55) {
          moveX = -dx / dist;
          moveZ = -dz / dist;
        } else {
          this.strafeTimer -= dt;
          if (this.strafeTimer <= 0) {
            this.strafeTimer = rand(1.6, 3.8);
            this.strafeDir *= -1;
          }
          moveX = (-dz / dist) * this.strafeDir * 0.62;
          moveZ = (dx / dist) * this.strafeDir * 0.62;
        }
        if (dist <= reach + 0.2 && this.attackTimer <= 0 && !this.aimCast) {
          this.attackAnim = this.attackAnimDur;
          this._beginAim(this.target);
        }
      } else {
        if (dist > reach) {
          moveX = dx / dist;
          moveZ = dz / dist;
        } else if (this.attackTimer <= 0) {
          this.attackTimer = this.attackCooldown * rand(0.9, 1.12);
          this.attackAnim = this.attackAnimDur;
          if (this.target.onEnemyAttack) this.target.onEnemyAttack(this);
          else if (this.target.onZombieAttack) this.target.onZombieAttack(this);
        }
      }

      if (moveX !== 0 || moveZ !== 0) {
        const slow = (this.slowed ? 0.78 : 1) * (drowsy ? this.drowsyFactor : 1);
        const sp = this.speed * slow * (surging ? 1.32 : 1);

        // separation from every other enemy
        let sx = 0;
        let sz = 0;
        for (const other of g.enemies) {
          if (other === this || !other.alive) continue;
          const ox = p.x - other.group.position.x;
          const oz = p.z - other.group.position.z;
          const rSum = this.radius + other.radius;
          const d2 = ox * ox + oz * oz;
          if (d2 < rSum * rSum && d2 > 0.0001) {
            const d = Math.sqrt(d2);
            const push = (rSum - d) / rSum;
            sx += (ox / d) * push;
            sz += (oz / d) * push;
          }
        }

        const nx = p.x + (moveX + sx * 1.65) * sp * dt;
        const nz = p.z + (moveZ + sz * 1.65) * sp * dt;

        // Bamboo walls block movement; blocked enemies hack at the stalk.
        let wall = null;
        for (const w of g.bambooWalls) {
          if (!w.alive) continue;
          const wx = nx - w.x;
          const wz = nz - w.z;
          const minD = this.radius + w.radius;
          if (wx * wx + wz * wz < minD * minD) { wall = w; break; }
        }
        if (wall) {
          if (this.attackTimer <= 0) {
            this.attackTimer = this.attackCooldown * rand(0.9, 1.1) * (drowsy ? 1.5 : 1);
            this.attackAnim = this.attackAnimDur;
            wall.takeDamage(this.damage * 0.85, this);
          }
        } else {
          p.x = nx;
          p.z = nz;
          moving = true;
        }

        // stay inside the reachable arena
        const r = Math.hypot(p.x, p.z);
        const limit = TERRITORY_RADIUS - 0.8;
        if (r > limit) {
          p.x *= limit / r;
          p.z *= limit / r;
        }
      }

      this.yaw = dampAngle(this.yaw, yawToTarget, 8, dt);
      this.group.rotation.y = this.yaw;
    }

    // Never let knockback or separation push an enemy beyond the bear's reach.
    const arenaR = Math.hypot(p.x, p.z);
    const arenaLimit = TERRITORY_RADIUS - 0.8;
    if (arenaR > arenaLimit) {
      p.x *= arenaLimit / arenaR;
      p.z *= arenaLimit / arenaR;
    }

    const attackP = this.attackAnim > 0 ? 1 - this.attackAnim / this.attackAnimDur : -1;
    if (!frozen) {
      this.model.update(dt, time, {
        moving, attackP, drowsy,
        recoil: this.recoil > 0 ? 1 - this.recoil / 0.22 : 0,
      });
    }
    this.walked = moving;
    this._updateBillboards(camera, frozen, drowsy);
  }

  _updateBillboards(camera, frozen, drowsy) {
    const p = this.group.position;
    const showBar = !this.isBoss && (this.hp < this.maxHp || frozen || drowsy);
    this.bar.group.visible = showBar;
    if (showBar) {
      this.bar.setFraction(this.hp / this.maxHp);
      placeBillboard(this.bar.group, p.x, this.height + 0.3, p.z, camera);
    }
    if (this.label) {
      this.label.position.set(p.x, this.height + (showBar ? 0.54 : 0.3), p.z);
      this.label.visible = true;
    }
  }

  _getMuzzleOrigin() {
    if (this.model && this.model.muzzle) {
      this.group.updateMatrixWorld(true);
      const v = new THREE.Vector3();
      return this.model.muzzle.getWorldPosition(v);
    }
    const p = this.group.position;
    return new THREE.Vector3(p.x, 1.35 + (this.isBoss ? 1.8 : 0), p.z);
  }

  _fireProjectile(target) {
    const g = this.game;
    const p = this.group.position;
    const muzzle = this._getMuzzleOrigin();
    const color = this.def.projectileColor || 0xffc56a;
    g.projectiles.push(new Projectile(g, {
      owner: this,
      x: muzzle.x,
      y: muzzle.y,
      z: muzzle.z,
      target,
      speed: this.def.projectileSpeed || 15,
      damage: this.damage,
      color,
    }));
    this.recoil = 0.22;
    // Bright attack tracer in the projectile's own colour (gold/green),
    // deliberately distinct from the warning-red aiming line.
    if (target && target.group) {
      const dx = target.group.position.x - p.x;
      const dz = target.group.position.z - p.z;
      const dl = Math.hypot(dx, dz) || 1;
      g.fx.beam(
        { x: muzzle.x, z: muzzle.z },
        { x: muzzle.x + (dx / dl) * 9.5, z: muzzle.z + (dz / dl) * 9.5 },
        { color, duration: 0.14, radius: 0.022, opacity: 0.9 },
      );
    }
    g.audio.shot();
    g.fx.burst(
      { x: muzzle.x, y: muzzle.y, z: muzzle.z },
      { count: 6, color, color2: 0xffffff, speed: 2.6, life: 0.24, size: 0.2, gravity: 0, up: 0.15, radius: 0.05 },
    );
    g.fx.flashLight({ x: muzzle.x, z: muzzle.z }, color, 2.5, 0.12);
  }

  // ----------------------------------------------------------------------
  // Hunter boss: The Iron Marshal (mounted minigun barrage)
  // ----------------------------------------------------------------------

  _fireMinigunShot(g, target) {
    const muzzle = this._getMuzzleOrigin();
    const color = this.def.projectileColor || 0xffd27a;
    g.projectiles.push(new Projectile(g, {
      owner: this,
      x: muzzle.x,
      y: muzzle.y,
      z: muzzle.z,
      target,
      speed: this.def.projectileSpeed || 18,
      damage: this.damage,
      color,
      radius: 0.22,
      scale: 1.25,
    }));
    g.audio.minigunShot();
    g.fx.burst(
      { x: muzzle.x, y: muzzle.y, z: muzzle.z },
      { count: 3, color, color2: 0xfff6d8, speed: 4.5, life: 0.16, size: 0.22, gravity: 0, up: 0.12, radius: 0.08 },
    );
    const tp = target.group.position;
    const dx = tp.x - muzzle.x;
    const dz = tp.z - muzzle.z;
    const dl = Math.hypot(dx, dz) || 1;
    g.fx.beam(
      { x: muzzle.x, z: muzzle.z },
      { x: muzzle.x + (dx / dl) * 7, z: muzzle.z + (dz / dl) * 7 },
      { color, duration: 0.07, radius: 0.018, opacity: 0.85 },
    );
  }

  _updateMarshalAI(dt, time, camera, { frozen, drowsy, canAct }) {
    const g = this.game;
    const p = this.group.position;
    const m = this.minigun || (this.minigun = {
      state: 'idle', timer: 0, spin: 0, shotsLeft: 0, shotTimer: 0,
      strafeDir: 1, strafeTimer: 2, recoil: 0,
    });
    this.retargetTimer -= dt;
    if (!this.target || !this.target.alive || this.retargetTimer <= 0
      || (g.player && g.player.alive && this.target !== g.player)) {
      this.target = g.player && g.player.alive ? g.player : this._pickTarget();
      this.retargetTimer = rand(0.4, 0.7);
    }
    const target = this.target;
    const tp = target && target.group ? target.group.position : null;
    let moving = false;
    let yawTarget = this.yaw;
    const dx = tp ? tp.x - p.x : Math.sin(this.yaw);
    const dz = tp ? tp.z - p.z : Math.cos(this.yaw);
    const dist = Math.max(0.001, Math.hypot(dx, dz));
    const toYaw = Math.atan2(dx, dz);
    if (m.recoil > 0) m.recoil = Math.max(0, m.recoil - dt * 6.5);

    if (canAct && target && target.alive) {
      if (m.state === 'idle') {
        m.spin = Math.max(0, m.spin - dt * 2.8);
        if (this.attackTimer <= 0 && dist <= this.range) {
          m.state = 'spinup';
          m.timer = 0.68;
          m.spin = Math.max(m.spin, 0.12);
          g.audio.minigunSpin();
          g.fx.ring({ x: tp.x, z: tp.z }, { color: 0xff6a4a, from: 1.0, to: 0.35, duration: 0.68, opacity: 0.82 });
          g.fx.beam({ x: p.x, z: p.z }, { x: tp.x, z: tp.z }, { color: 0xffb45a, duration: 0.68, radius: 0.025, opacity: 0.5 });
        } else {
          const preferred = this.preferredRange || 8.5;
          let mx = 0;
          let mz = 0;
          if (dist > this.range * 0.9) {
            mx = dx / dist;
            mz = dz / dist;
          } else if (dist < preferred * 0.55) {
            mx = -dx / dist;
            mz = -dz / dist;
          } else {
            m.strafeTimer -= dt;
            if (m.strafeTimer <= 0) {
              m.strafeTimer = rand(2.2, 4.0);
              m.strafeDir *= -1;
            }
            mx = (-dz / dist) * m.strafeDir * 0.68;
            mz = (dx / dist) * m.strafeDir * 0.68;
          }
          const sp = this.speed * (drowsy ? 0.6 : 1);
          p.x += mx * sp * dt;
          p.z += mz * sp * dt;
          if (mx !== 0 || mz !== 0) moving = true;
        }
        yawTarget = toYaw;
      } else if (m.state === 'spinup') {
        m.timer -= dt * (drowsy ? 0.65 : 1);
        m.spin = Math.min(1, m.spin + dt * 3.0);
        yawTarget = toYaw;
        if (m.timer <= 0) {
          m.state = 'firing';
          m.shotsLeft = 16;
          m.shotTimer = 0;
          m.spin = 1;
        }
      } else if (m.state === 'firing') {
        m.spin = 1;
        yawTarget = toYaw;
        m.shotTimer -= dt * (drowsy ? 0.55 : 1);
        if (m.shotTimer <= 0) {
          m.shotTimer = 0.075;
          this._fireMinigunShot(g, target);
          m.recoil = 1;
          m.shotsLeft -= 1;
          if (m.shotsLeft <= 0) {
            m.state = 'idle';
            m.spin = 0.3;
            this.attackTimer = rand(2.7, 3.7);
          }
        }
      }
      const rr = Math.hypot(p.x, p.z);
      const lim = TERRITORY_RADIUS - 1.3;
      if (rr > lim) {
        p.x *= lim / rr;
        p.z *= lim / rr;
      }
      this.yaw = dampAngle(this.yaw, yawTarget, m.state === 'firing' ? 10 : 6, dt);
    } else {
      m.spin = Math.max(0, m.spin - dt * 1.2);
    }

    this.group.rotation.y = this.yaw;
    const aim = m.state === 'spinup' || m.state === 'firing';
    if (!frozen) {
      this.model.update(dt, time, {
        moving,
        spin: m.spin,
        recoil: m.recoil,
        aiming: aim,
        drowsy,
        attackP: m.state === 'firing' ? 0.45 : -1,
      });
    }
    this._updateBillboards(camera, frozen, drowsy);
  }

  // ----------------------------------------------------------------------
  // Boss minion: hunts allies one by one with harpoon + lethal melee
  // ----------------------------------------------------------------------

  _updateMinion(dt, time, camera, { frozen, drowsy, canAct }) {
    const g = this.game;
    const p = this.group.position;
    // Prefer allies; once every ally has fallen, reel in and execute the
    // infected zombies on the field instead of despawning.
    const livingAllies = g.allies.filter((a) => a.alive);
    const zombies = g.enemies.filter((e) => e.alive && e.faction === 'zombie' && !e.isBoss);
    const pool = livingAllies.length > 0 ? livingAllies : zombies;
    if (pool.length === 0) {
      this.minionTarget = null;
      this.minionCast = null;
      this.minionHooked = null;
      this.minionState = 'seek';
      if (!frozen) this.model.update(dt, time, { moving: false, drowsy });
      this._updateBillboards(camera, frozen, drowsy);
      return;
    }
    if (!this.minionTarget || !this.minionTarget.alive || !pool.includes(this.minionTarget)) {
      let best = null;
      let bestD = Infinity;
      for (const a of pool) {
        const d = dist2D(p.x, p.z, a.x, a.z);
        if (d < bestD) { bestD = d; best = a; }
      }
      this.minionTarget = best;
      this.minionCast = null;
      this.minionHooked = null;
      this.minionState = 'seek';
      if (best) {
        this.minionHadTarget = true;
        this.attackTimer = Math.max(this.attackTimer, 0.45);
      }
    }
    const target = this.minionTarget;
    if (!target || !target.alive) {
      if (!frozen) this.model.update(dt, time, { moving: false, drowsy });
      this._updateBillboards(camera, frozen, drowsy);
      return;
    }
    const tp = target.group.position;
    const dx = tp.x - p.x;
    const dz = tp.z - p.z;
    const dist = Math.hypot(dx, dz) || 0.001;
    const toYaw = Math.atan2(dx, dz);
    let moving = false;

    if (this.minionCast) {
      if (canAct) {
        const c = this.minionCast;
        if (!c.target || !c.target.alive) {
          this.minionCast = null;
        } else {
          c.t += dt;
          this.yaw = dampAngle(this.yaw, toYaw, 12, dt);
          c.fxTimer -= dt;
          if (c.fxTimer <= 0) {
            c.fxTimer = 0.12;
            g.fx.beam({ x: p.x, z: p.z }, { x: tp.x, z: tp.z }, { color: 0xffb45a, duration: 0.12, radius: 0.025, opacity: 0.65 });
          }
          if (c.t >= c.dur) {
            this.minionCast = null;
            if (target.alive) {
              if (target.applyHarpoonPull) target.applyHarpoonPull(this, 0.42);
              this.minionHooked = target;
              this.minionState = 'chase';
              this.attackTimer = Math.max(this.attackTimer, 0.5);
              g.fx.beam({ x: p.x, z: p.z }, { x: tp.x, z: tp.z }, { color: 0xffc56a, duration: 0.35, radius: 0.065, opacity: 0.95 });
              g.fx.ring({ x: tp.x, z: tp.z }, { color: 0xffcf7a, from: 0.4, to: 1.7, duration: 0.45, opacity: 0.85 });
              g.fx.burst({ x: tp.x, y: 1.2, z: tp.z }, { count: 10, color: 0xffc56a, color2: 0xffffff, speed: 3.0, life: 0.5, size: 0.24, gravity: -1, up: 0.7, radius: 0.35 });
              g.audio.harpoon();
              if (g.time - (g._minionToastAt || -99) > 2.5) {
                g._minionToastAt = g.time;
                const victim = target.faction === 'zombie' ? `an infected ${target.name}` : target.name;
                g.ui.toast(`The Executioner harpoons ${victim} — reeling them in!`, 'danger', 2.4);
              }
            }
          }
        }
      }
    } else if (this.minionHooked === target && target.alive) {
      const strikeRange = this.range + (target.radius || 0.5);
      if (dist > strikeRange) {
        if (canAct) {
          const sp = this.speed * (drowsy ? 0.6 : 1);
          p.x += (dx / dist) * sp * dt;
          p.z += (dz / dist) * sp * dt;
          moving = true;
          this.yaw = dampAngle(this.yaw, toYaw, 12, dt);
        }
      } else if (canAct && this.attackTimer <= 0) {
        this.attackTimer = this.attackCooldown;
        this.attackAnimDur = 0.4;
        this.attackAnim = 0.4;
        this.yaw = toYaw;
        g.fx.slash({ x: p.x, z: p.z }, this.yaw, { color: 0xffb45a, range: 3.2, arc: 1.65, duration: 0.3 });
        g.fx.ring({ x: tp.x, z: tp.z }, { color: 0xff6a4a, from: 0.5, to: 3.2, duration: 0.45, opacity: 0.9 });
        g.fx.burst({ x: tp.x, y: 1.2, z: tp.z }, { count: 26, color: 0xffc56a, color2: 0xff5a45, speed: 5.2, life: 0.75, size: 0.32, gravity: -2.2, up: 1.3, radius: 0.55 });
        g.fx.shake(0.36);
        g.fx.damageText({ x: tp.x, y: 2.1, z: tp.z }, 'EXECUTED!', 'crit trap', true);
        g.audio.hit();
        const wasZombie = target.faction === 'zombie';
        target.takeDamage(this.damage, this);
        if (wasZombie) {
          g.executionerZombieKills = (g.executionerZombieKills || 0) + 1;
          g.stats.executionerZombies = (g.stats.executionerZombies || 0) + 1;
          g.ui.toast(
            `The Executioner executes ${target.name} — ${g.executionerZombieKills} infected claimed!`,
            'info',
            2.2,
          );
        } else {
          g.ui.toast(`${target.name} was executed by the Marshal's Executioner!`, 'danger', 2.8);
        }
        this.minionHooked = null;
        this.minionTarget = null;
        this.minionState = 'seek';
        this.attackTimer = Math.max(this.attackTimer, 0.5);
      } else if (!canAct) {
        this.yaw = dampAngle(this.yaw, toYaw, 8, dt);
      }
    } else {
      if (canAct) {
        if (dist > 15 && this.minionState !== 'harpoon') {
          const sp = this.speed * (drowsy ? 0.6 : 1);
          p.x += (dx / dist) * sp * dt;
          p.z += (dz / dist) * sp * dt;
          moving = true;
          this.yaw = dampAngle(this.yaw, toYaw, 10, dt);
        } else if (this.attackTimer <= 0) {
          this.minionState = 'harpoon';
          this.minionCast = { t: 0, dur: 0.55, target, fxTimer: 0 };
          this.attackTimer = 0.95;
          this.attackAnimDur = 0.45;
          this.attackAnim = 0.45;
          this.yaw = toYaw;
          g.fx.beam({ x: p.x, z: p.z }, { x: tp.x, z: tp.z }, { color: 0xffb45a, duration: 0.55, radius: 0.03, opacity: 0.72 });
          g.fx.ring({ x: tp.x, z: tp.z }, { color: 0xff6a4a, from: 0.95, to: 0.32, duration: 0.55, opacity: 0.8 });
          g.audio.hunterAim();
        } else {
          this.yaw = dampAngle(this.yaw, toYaw, 10, dt);
        }
      }
    }

    const rr = Math.hypot(p.x, p.z);
    const lim = TERRITORY_RADIUS - 0.9;
    if (rr > lim) {
      p.x *= lim / rr;
      p.z *= lim / rr;
    }
    this.group.rotation.y = this.yaw;
    const attackP = this.attackAnim > 0 ? 1 - this.attackAnim / this.attackAnimDur : -1;
    if (!frozen) this.model.update(dt, time, { moving, attackP, drowsy });
    this._updateBillboards(camera, frozen, drowsy);
  }

  dispose() {
    if (this.removed) return;
    this.removed = true;
    this._cancelAim();
    const g = this.game;
    g.scene.remove(this.group);
    disposeObject(this.model.group);
    disposeBar(g.scene, this.bar);
    if (this.label) disposeLabel(g.scene, this.label);
  }
}

export class Zombie extends Enemy {
  constructor(game, type, x, z, opts = {}) {
    super(game, { ...opts, faction: 'zombie', type, x, z });
  }
}

export class Hunter extends Enemy {
  constructor(game, type, x, z, opts = {}) {
    super(game, { ...opts, faction: 'hunter', type, x, z });
  }
}

// ===========================================================================
// PROJECTILES (hunter bolts / tranquilizer darts)
// ===========================================================================

export class Projectile {
  constructor(game, {
    owner, x, y = 1.25, z, target, dirX = null, dirZ = null,
    speed = 15, damage = 8, color = 0xffc56a,
    effect = null, effectDuration = 1.5, freeze = 0, stun = 0, pierce = false, life = 4,
    coneRadius = 0, shard = false, shardType = null, radius = 0.2, scale = 1,
  }) {
    this.game = game;
    this.owner = owner;
    this.faction = owner?.faction || 'hunter';
    this.friendly = !!(owner && owner.isPlayer);
    this.target = target;
    this.speed = speed;
    this.damage = damage;
    this.color = color;
    this.effect = effect;
    this.effectDuration = effectDuration;
    this.freeze = freeze;
    this.stun = stun;
    this.pierce = pierce;
    this.coneRadius = coneRadius;
    this.shard = shard;
    this.shardType = shardType;
    this.hit = new Set();
    this.alive = true;
    this.radius = radius;
    this.life = life;
    this.trailTimer = 0;

    const geo = shardType === 'bamboo'
      ? new THREE.ConeGeometry(0.15, 2.0, 6)
      : shard
        ? new THREE.ConeGeometry(0.22, 1.7, 7)
        : new THREE.CylinderGeometry(0.035, 0.02, 0.7, 5);
    geo.rotateX(Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ color, toneMapped: false });
    this.mesh = new THREE.Mesh(geo, mat);
    this.group = new THREE.Group();
    this.group.add(this.mesh);
    this.group.position.set(x, y, z);
    if (scale !== 1) this.mesh.scale.setScalar(scale);
    game.scene.add(this.group);
    this.dirX = 0;
    this.dirZ = 1;
    if (dirX !== null && dirZ !== null) {
      const d = Math.hypot(dirX, dirZ) || 1;
      this.dirX = dirX / d;
      this.dirZ = dirZ / d;
    } else if (target) {
      const dx = target.group.position.x - x;
      const dz = target.group.position.z - z;
      const d = Math.hypot(dx, dz) || 1;
      this.dirX = dx / d;
      this.dirZ = dz / d;
    }
  }

  get x() { return this.group.position.x; }
  get z() { return this.group.position.z; }

  update(dt) {
    if (!this.alive) return;
    const g = this.game;
    const p = this.group.position;
    this.life -= dt;
    if (this.life <= 0) { this.alive = false; return; }

    // Bolts travel in a straight line along the direction they were fired.
    // They never steer toward the target, so stepping aside dodges them.
    const prevX = p.x;
    const prevZ = p.z;
    p.x += this.dirX * this.speed * dt;
    p.z += this.dirZ * this.speed * dt;
    this.group.rotation.y = Math.atan2(this.dirX, this.dirZ);

    this.trailTimer -= dt;
    if (this.trailTimer <= 0) {
      this.trailTimer = this.shard ? 0.045 : 0.06;
      g.fx.burst(
        { x: p.x, y: p.y, z: p.z },
        {
          count: this.shard ? 2 : 1, color: this.color, color2: 0xffffff,
          speed: this.shard ? 1.2 : 0.5, speedMin: 0.05, life: this.shard ? 0.34 : 0.22,
          size: this.shard ? 0.36 : 0.16, gravity: 0, up: 0, radius: this.shard ? 0.18 : 0.05, drag: 1,
        },
      );
    }

    // Friendly frost shards sweep a generous cone-like corridor forward,
    // piercing and freezing everything caught inside their width.
    if (this.friendly) {
      const segX = p.x - prevX;
      const segZ = p.z - prevZ;
      const segLen2 = segX * segX + segZ * segZ || 0.0001;
      const sweepRadius = this.coneRadius > 0 ? this.coneRadius : this.radius + 0.25;
      for (const e of g.enemies) {
        if (!e.alive || this.hit.has(e)) continue;
        const ep = e.group.position;
        const t = clamp(((ep.x - prevX) * segX + (ep.z - prevZ) * segZ) / segLen2, 0, 1);
        const nearX = prevX + segX * t;
        const nearZ = prevZ + segZ * t;
        const hitR = (e.radius || 0.55) + sweepRadius;
        if (dist2D(nearX, nearZ, ep.x, ep.z) < hitR) {
          this.hit.add(e);
          e.takeDamage(this.damage, {
            knockback: this.stun > 0 ? 1.8 : 1.1,
            dirX: this.dirX,
            dirZ: this.dirZ,
            stun: this.stun || 0.12,
            freezeBonus: false,
          });
          if (e.alive && this.freeze > 0) {
            e.freeze(this.freeze);
            g.fx.ring({ x: e.x, z: e.z }, { color: 0x9fe8ff, from: 0.25, to: 1.5, duration: 0.35, opacity: 0.8 });
          }
          g.fx.burst(
            { x: ep.x, y: (e.height || 1.5) * 0.55, z: ep.z },
            { count: 10, color: 0x9fe8ff, color2: 0xffffff, speed: 3.4, life: 0.4, size: 0.24, gravity: -1.0, up: 0.6, radius: 0.3 },
          );
          if (!this.pierce) { this.alive = false; return; }
        }
      }
      if (Math.hypot(p.x, p.z) > 39) this.alive = false;
      return;
    }

    // bamboo walls intercept shots
    for (const w of g.bambooWalls) {
      if (!w.alive) continue;
      if (dist2D(p.x, p.z, w.x, w.z) < w.radius + this.radius) {
        w.takeDamage(this.damage * 0.8, this.owner);
        this.alive = false;
        return;
      }
    }

    // hit target
    if (this.target && this.target.alive) {
      const tp = this.target.group.position;
      const hitR = (this.target.radius || 0.6) + this.radius + 0.25;
      if (dist2D(p.x, p.z, tp.x, tp.z) < hitR) {
        if (this.target.isWild) {
          if (this.target.onHunterHit) this.target.onHunterHit(this.owner);
          else g.poachAnimal(this.target, this.owner);
        } else {
          const invulnerable = this.target.isPlayer
            && (this.target.invuln > 0 || (this.target.dash && this.target.dash.active));
          if (!invulnerable) {
            if (this.target.takeDamage) this.target.takeDamage(this.damage, this.owner);
            if (this.effect === 'snare' && this.target.applySnare && this.target.alive) {
              this.target.applySnare(this.effectDuration, this.owner);
              g.fx.ring({ x: p.x, z: p.z }, { color: 0xcfe8a8, from: 0.3, to: 1.6, duration: 0.45, opacity: 0.75 });
              g.fx.burst(
                { x: p.x, y: 1.0, z: p.z },
                { count: 12, color: 0xcfe8a8, color2: 0xffffff, speed: 3.0, life: 0.5, size: 0.24, gravity: -1.5, up: 0.7, radius: 0.4 },
              );
            }
          }
        }
        g.fx.burst(
          { x: p.x, y: p.y, z: p.z },
          { count: 6, color: this.color, color2: 0xffffff, speed: 2.8, life: 0.28, size: 0.2, gravity: -2, up: 0.4, radius: 0.2 },
        );
        this.alive = false;
        return;
      }
    }

    if (Math.hypot(p.x, p.z) > 39) this.alive = false;
  }

  dispose() {
    this.game.scene.remove(this.group);
    disposeObject(this.group);
  }
}

// ===========================================================================
// BAMBOO WALL — low-HP barrier created by the Panda's Bamboo Grove
// ===========================================================================

export class BambooWall {
  constructor(game, x, z, { hp = 60, duration = 7.5 } = {}) {
    this.game = game;
    this.alive = true;
    this.radius = 0.58;
    this.maxHp = hp;
    this.hp = hp;
    this.lifetime = duration;
    this.maxLifetime = duration;
    this.baseScale = rand(0.92, 1.12);
    this.pop = 0;
    this.phase = Math.random() * TAU;
    this.hitFlash = 0;

    this.model = createBambooStalk();
    this.height = this.model.height;
    this.group = new THREE.Group();
    this.group.add(this.model.group);
    this.group.position.set(x, 0, z);
    this.group.rotation.y = Math.random() * TAU;
    this.group.scale.setScalar(0.01);
    game.scene.add(this.group);

    this.bar = makeBar({ width: 0.9, height: 0.08, color: 0x9ed36a });
    this.bar.group.visible = false;
    game.scene.add(this.bar.group);
  }

  get x() { return this.group.position.x; }
  get z() { return this.group.position.z; }

  takeDamage(amount, source) {
    if (!this.alive) return;
    this.hp -= amount;
    this.hitFlash = 1;
    const p = this.group.position;
    this.game.fx.burst(
      { x: p.x, y: rand(0.5, 1.8), z: p.z },
      { count: 4, color: 0x9ed36a, color2: 0xd9c48a, speed: 2.4, life: 0.35, size: 0.18, gravity: -3.5, up: 0.7, radius: 0.25 },
    );
    if (this.hp <= 0) {
      this.hp = 0;
      this.alive = false;
      this.game.fx.burst(
        { x: p.x, y: 1.0, z: p.z },
        { count: 16, color: 0x9ed36a, color2: 0xe6d59a, speed: 4.5, life: 0.65, size: 0.26, gravity: -3, up: 1.2, radius: 0.5 },
      );
      this.game.fx.ring({ x: p.x, z: p.z }, { color: 0x9ed36a, from: 0.3, to: 1.6, duration: 0.35, opacity: 0.5 });
      this.game.audio.hit();
    }
  }

  update(dt, time, camera) {
    if (!this.alive) return;
    this.lifetime -= dt;
    if (this.lifetime <= 0) {
      this.alive = false;
      return;
    }
    if (this.pop < 1) {
      this.pop = Math.min(1, this.pop + dt / 0.32);
      const s = 0.22 + 0.78 * easeOutCubic(this.pop);
      this.group.scale.setScalar(s * this.baseScale);
    }
    this.group.rotation.z = Math.sin(time * 1.8 + this.phase) * 0.035;
    this.group.rotation.x = Math.sin(time * 1.3 + this.phase * 1.4) * 0.02;
    this.hitFlash = Math.max(0, this.hitFlash - dt * 5);
    if (this.hitFlash > 0) {
      this.group.scale.setScalar((1 + this.hitFlash * 0.08) * this.baseScale);
    } else if (this.pop >= 1) {
      this.group.scale.setScalar(this.baseScale);
    }

    const showBar = this.hp < this.maxHp || this.lifetime < 1.2;
    this.bar.group.visible = showBar;
    if (showBar) {
      this.bar.setFraction(this.hp / this.maxHp);
      placeBillboard(this.bar.group, this.x, this.height + 0.2, this.z, camera);
    }
  }

  dispose() {
    this.game.scene.remove(this.group);
    disposeObject(this.model.group);
    disposeBar(this.game.scene, this.bar);
  }
}

// ===========================================================================
// DNA PICKUP — dropped by a defeated poacher
// ===========================================================================

export class DnaPickup {
  constructor(game, dna, x, z) {
    this.game = game;
    this.dna = dna;
    this.info = DNA_DROP_INFO[dna] || DNA_DROP_INFO.panda;
    this.alive = true;
    this.radius = 0.5;
    this.lifetime = 45;
    this.seed = Math.random() * 10;
    this.pop = 0;

    this.model = createDnaPickupModel(dna);
    this.height = this.model.height;
    this.group = new THREE.Group();
    this.group.add(this.model.group);
    this.group.position.set(x, 0, z);
    this.group.scale.setScalar(0.01);
    game.scene.add(this.group);

    this.label = makeLabel(`${this.info.name} · walk over to collect`, {
      color: '#fff4d8',
      bg: 'rgba(10,18,16,0.82)',
      fontSize: 34,
      height: 0.28,
    });
    game.scene.add(this.label);

    game.fx.ring({ x, z }, { color: this.info.color, from: 0.4, to: 3.2, duration: 0.7, opacity: 0.85 });
  }

  get x() { return this.group.position.x; }
  get z() { return this.group.position.z; }

  update(dt, time) {
    if (!this.alive) return;
    this.lifetime -= dt;
    if (this.lifetime <= 0) {
      this.alive = false;
      return;
    }
    if (this.pop < 1) {
      this.pop = Math.min(1, this.pop + dt / 0.4);
      this.group.scale.setScalar(0.25 + 0.75 * easeOutCubic(this.pop));
    }
    this.group.position.y = 0.1 + Math.sin(time * 2.2 + this.seed) * 0.12;
    this.model.group.rotation.y += dt * 1.4;
    this.label.position.set(this.x, 2.2 + Math.sin(time * 2.2 + this.seed) * 0.08, this.z);

    const player = this.game.player;
    if (player && player.alive && dist2D(player.group.position.x, player.group.position.z, this.x, this.z) < 2.5) {
      this.game.collectDna(this);
    }
  }

  dispose() {
    const g = this.game;
    g.scene.remove(this.group);
    disposeObject(this.model.group);
    disposeLabel(g.scene, this.label);
  }
}

// ===========================================================================
// WILD ANIMAL — can be infected or soothed/saved
// ===========================================================================

export class WildAnimal {
  constructor(game, species, x, z) {
    const def = ANIMALS[species];
    this.game = game;
    this.species = species;
    this.def = def;
    this.name = def.name;
    this.alive = true;
    this.saved = false;
    this.targetable = true;
    this.radius = def.radius;
    this.isWild = true;

    this.calm = 0;
    this.corruption = 0;
    // Hunters need 2-3 hits to poach an animal, giving the bear time to intervene.
    this.poachNeeded = species === 'wolf' ? 2 : 3;
    this.poachHits = 0;
    this.poachWarned = false;
    this.beingSoothed = false;
    this.inGrove = false;
    this.warned = false;
    this.panic = 0;
    this.bolt = 0;
    this.wanderTimer = 0;
    this.wanderTarget = { x, z };
    this.yaw = Math.random() * TAU;
    this.seed = Math.random() * 20;

    this.model = createQuadruped(species, { infected: false });
    this.height = this.model.height;
    this.group = new THREE.Group();
    this.group.add(this.model.group);
    this.group.position.set(x, 0, z);
    this.group.rotation.y = this.yaw;
    game.scene.add(this.group);

    this.barCalm = makeBar({ width: 1.25, height: 0.095, color: 0xf0b565 });
    this.barCalm.group.visible = false;
    game.scene.add(this.barCalm.group);
    this.barCorrupt = makeBar({ width: 1.25, height: 0.095, color: 0xc65b9f });
    this.barCorrupt.group.visible = false;
    game.scene.add(this.barCorrupt.group);
    this.barPoach = makeBar({ width: 1.25, height: 0.095, color: 0xff9a5a });
    this.barPoach.group.visible = false;
    game.scene.add(this.barPoach.group);

    this.label = makeLabel(`${this.name}  ·  hold E to soothe`, {
      color: '#f4ead8', bg: 'rgba(7,12,14,0.76)', fontSize: 34, height: 0.28,
    });
    this.label.visible = false;
    game.scene.add(this.label);
  }

  get x() { return this.group.position.x; }
  get z() { return this.group.position.z; }

  onEnemyAttack(enemy) {
    if (enemy && enemy.faction === 'hunter') {
      this.onHunterHit(enemy);
      return;
    }
    this.corrupt(enemy.infect || enemy.damage * 1.4 || 15, enemy);
  }

  onZombieAttack(zombie) {
    this.onEnemyAttack(zombie);
  }

  onHunterHit(hunter) {
    if (!this.alive || this.saved) return;
    this.poachHits += 1;
    this.panic = 1;
    const g = this.game;
    const p = this.group.position;
    g.fx.burst(
      { x: p.x, y: this.height * 0.6, z: p.z },
      { count: 8, color: 0xff9a5a, color2: 0xffe0b0, speed: 2.8, life: 0.45, size: 0.25, gravity: -1.5, up: 1.0, radius: 0.35 },
    );
    if (!this.poachWarned) {
      this.poachWarned = true;
      g.ui.toast(`A hunter is trying to poach the ${this.name}!`, 'danger', 2.8);
    }
    if (this.poachHits >= this.poachNeeded) {
      g.poachAnimal(this, hunter);
      return;
    }
    g.audio.hit();
    // startle the animal away from the hunter that just hit it
    if (hunter && hunter.group) {
      const dx = p.x - hunter.group.position.x;
      const dz = p.z - hunter.group.position.z;
      const dl = Math.hypot(dx, dz) || 1;
      p.x += (dx / dl) * 0.7;
      p.z += (dz / dl) * 0.7;
    }
  }

  corrupt(amount, source) {
    if (!this.alive || this.saved) return;
    this.corruption = Math.min(100, this.corruption + amount);
    this.panic = 1;
    if (!this.warned) {
      this.warned = true;
      this.game.ui.toast(`${this.name} is being infected — clear the enemies or soothe it!`, 'danger');
    }
    const p = this.group.position;
    this.game.fx.burst(
      { x: p.x, y: this.height * 0.6, z: p.z },
      { count: 5, color: 0xcf6dff, color2: 0xe2695a, speed: 2.4, life: 0.5, size: 0.26, gravity: -1.2, up: 0.9, radius: 0.4 },
    );
    if (this.corruption >= 100) {
      this.game.infectAnimal(this);
    }
  }

  soothe(dt) {
    if (!this.alive || this.saved) return;
    this.calm = Math.min(100, this.calm + 65 * dt);
    this.corruption = Math.max(0, this.corruption - 28 * dt);
  }

  update(dt, time, camera, playerPos) {
    if (!this.alive) return;
    const pos = this.group.position;

    let nearest = null;
    let nd = 8.2;
    for (const e of this.game.enemies) {
      if (!e.alive) continue;
      const d = dist2D(pos.x, pos.z, e.x, e.z);
      if (d < nd) { nd = d; nearest = e; }
    }

    let moving = false;
    if (nearest) {
      const dx = pos.x - nearest.x;
      const dz = pos.z - nearest.z;
      const dl = Math.hypot(dx, dz) || 1;
      let fx = dx / dl;
      let fz = dz / dl;
      const r = Math.hypot(pos.x, pos.z);
      if (r > 23) {
        const k = (r - 23) / 7;
        fx -= (pos.x / r) * k * 1.9;
        fz -= (pos.z / r) * k * 1.9;
        const l = Math.hypot(fx, fz) || 1;
        fx /= l;
        fz /= l;
      }
      const sp = this.def.speed * 0.97;
      pos.x += fx * sp * dt;
      pos.z += fz * sp * dt;
      this.yaw = dampAngle(this.yaw, Math.atan2(fx, fz), 9, dt);
      this.panic = 1;
      moving = true;
    } else {
      this.panic = Math.max(0, this.panic - dt * 0.7);
      this.wanderTimer -= dt;
      if (this.wanderTimer <= 0) {
        this.wanderTimer = rand(2.6, 5.5);
        const a = Math.random() * TAU;
        const rr = rand(5, 23);
        this.wanderTarget = { x: Math.cos(a) * rr, z: Math.sin(a) * rr };
      }
      const dx = this.wanderTarget.x - pos.x;
      const dz = this.wanderTarget.z - pos.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.7) {
        const sp = this.def.speed * 0.23;
        pos.x += (dx / d) * sp * dt;
        pos.z += (dz / d) * sp * dt;
        this.yaw = dampAngle(this.yaw, Math.atan2(dx, dz), 4.5, dt);
        moving = true;
      } else {
        this.yaw = dampAngle(this.yaw, this.yaw + Math.sin(time * 0.6 + this.seed) * 0.3, 1.5, dt);
      }
    }

    // stay inside the territory
    const r = Math.hypot(pos.x, pos.z);
    if (r > 28) {
      pos.x *= 28 / r;
      pos.z *= 28 / r;
    }

    this.group.rotation.y = this.yaw;
    this.model.update(dt, time, { moving });

    // calm drifts away slowly when not being soothed
    if (!this.beingSoothed && this.calm > 0) {
      this.calm = Math.max(0, this.calm - 4.5 * dt);
    }
    if (this.corruption > 0 && (this.calm > 40 || this.inGrove)) {
      this.corruption = Math.max(0, this.corruption - (this.inGrove ? 10 : 2) * dt);
    }
    if (this.inGrove) {
      this.calm = Math.min(100, this.calm + 20 * dt);
      if (this.calm >= 100) this.game.saveAnimal(this, { auto: false });
      if (!this.alive) return;
    }
    this.inGrove = false;

    // billboards
    const showBars = this.corruption > 0.5 || this.calm > 0.5 || this.poachHits > 0;
    this.barCalm.group.visible = showBars;
    this.barCorrupt.group.visible = showBars;
    this.barPoach.group.visible = showBars;
    if (showBars) {
      this.barCalm.setFraction(this.calm / 100);
      this.barCorrupt.setFraction(this.corruption / 100);
      this.barPoach.setFraction(1 - this.poachHits / this.poachNeeded);
      placeBillboard(this.barCalm.group, pos.x, this.height + 0.66, pos.z, camera);
      placeBillboard(this.barCorrupt.group, pos.x, this.height + 0.5, pos.z, camera);
      placeBillboard(this.barPoach.group, pos.x, this.height + 0.34, pos.z, camera);
    }

    let playerDist = 99;
    if (playerPos) playerDist = dist2D(pos.x, pos.z, playerPos.x, playerPos.z);
    const showLabel = playerDist < 10 || this.corruption > 0.5 || this.poachHits > 0;
    this.label.visible = showLabel;
    if (showLabel) {
      this.label.position.set(pos.x, this.height + (showBars ? 0.82 : 0.58), pos.z);
    }
  }

  dispose() {
    const g = this.game;
    g.scene.remove(this.group);
    disposeObject(this.model.group);
    disposeBar(g.scene, this.barCalm);
    disposeBar(g.scene, this.barCorrupt);
    disposeBar(g.scene, this.barPoach);
    disposeLabel(g.scene, this.label);
  }
}

// ===========================================================================
// ALLY — saved animal that fights alongside you and evolves with trust
// ===========================================================================

export class Ally {
  constructor(game, entry, x, z) {
    this.game = game;
    this.entry = entry;
    this.species = entry.species;
    this.def = ANIMALS[entry.species];
    this.name = entry.name;
    this.trust = entry.trust;
    this.evolved = entry.trust >= ALLY_EVOLVE_TRUST;
    this.alive = true;
    this.targetable = true;
    this.isAlly = true;
    this.radius = this.def.radius * (this.evolved ? 1.12 : 1);

    const trustHp = 1 + (entry.trust - 1) * 0.12;
    const trustDmg = 1 + (entry.trust - 1) * 0.14;
    const buff = 1 + game.allyBuff;
    const guardianMult = this.evolved ? ALLY_GUARDIAN_STAT_MULT : 1;
    this.maxHp = Math.round(this.def.hp * trustHp * buff * guardianMult);
    this.hp = this.maxHp;
    this.damage = this.def.damage * trustDmg * buff * guardianMult;
    // Slightly varied stride per animal so the pack doesn't move in lockstep.
    this.speed = this.def.speed * (this.evolved ? 1.06 : 1) * (0.94 + (entry.id % 5) * 0.025);
    this.range = this.def.range * (this.evolved ? 1.12 : 1);
    this.cooldown = this.def.cooldown * (this.evolved ? 0.84 : 1);

    this.model = createQuadruped(this.species, { infected: false, guardian: this.evolved });
    this.height = this.model.height;
    this.group = new THREE.Group();
    this.group.add(this.model.group);
    this.group.position.set(x, 0, z);
    this.yaw = Math.random() * TAU;
    this.group.rotation.y = this.yaw;
    game.scene.add(this.group);

    // soft golden ring marking a friend
    const ringGeo = new THREE.RingGeometry(this.radius * 1.35, this.radius * 1.62, 30);
    ringGeo.rotateX(-Math.PI / 2);
    this.ringMat = new THREE.MeshBasicMaterial({
      color: this.evolved ? 0xffdf8a : 0xf6d47a,
      transparent: true, opacity: this.evolved ? 0.55 : 0.42,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.ring = new THREE.Mesh(ringGeo, this.ringMat);
    this.ring.position.y = 0.04;
    this.ring.renderOrder = 2;
    this.group.add(this.ring);

    this.bar = makeBar({ width: 1.15, height: 0.09, color: this.evolved ? 0xffdf8a : 0x8ed081 });
    this.bar.group.visible = false;
    game.scene.add(this.bar.group);

    this.label = makeLabel(
      `${this.name} ${'★'.repeat(entry.trust)}${this.evolved ? ' · Guardian' : ''}`,
      {
        color: this.evolved ? '#ffe6a3' : '#f6d47a',
        bg: 'rgba(20,15,7,0.76)',
        fontSize: 34,
        height: 0.26,
      },
    );
    this.label.visible = false;
    game.scene.add(this.label);

    this.attackTimer = rand(0, 0.4);
    this.attackAnim = 0;
    this.attackAnimDur = 0.3;
    this.target = null;
    this.retarget = rand(0, 0.4);
    this.walked = false;
    this.harpoonPull = null;
    this.spawnT = 0;
    this.lastMode = 'aggression';
    this.lastTargetMode = 'aggression';
    this.rootTimer = 0;
    this.abilityHits = 0;
    this.dash = null;
  }

  get x() { return this.group.position.x; }
  get z() { return this.group.position.z; }

  onEnemyAttack(enemy) {
    this.takeDamage(enemy.damage, enemy);
  }

  onZombieAttack(zombie) {
    this.onEnemyAttack(zombie);
  }

  applyHarpoonPull(source, duration = HARPOON_PULL_DURATION) {
    if (!this.alive || !source || !source.group) return;
    const p = this.group.position;
    const sp = source.group.position;
    const dx = sp.x - p.x;
    const dz = sp.z - p.z;
    const d = Math.hypot(dx, dz) || 1;
    const stop = 2.1;
    if (d <= stop) return;
    const toX = sp.x - (dx / d) * stop;
    const toZ = sp.z - (dz / d) * stop;
    this.harpoonPull = { fromX: p.x, fromZ: p.z, toX, toZ, t: 0, dur: duration };
  }

  applySnare(duration = 1.7) {
    if (!this.alive) return;
    this.rootTimer = Math.max(this.rootTimer || 0, duration);
    const p = this.group.position;
    this.game.fx.ring({ x: p.x, z: p.z }, { color: 0xcfe8a8, from: 0.3, to: 1.5, duration: 0.4, opacity: 0.7 });
  }

  takeDamage(amount, source) {
    if (!this.alive) return;
    const dmg = this.evolved ? amount * 0.85 : amount;
    this.hp -= dmg;
    const p = this.group.position;
    this.game.fx.damageText({ x: p.x, y: this.height + 0.1, z: p.z }, `-${Math.round(dmg)}`, 'player');
    this.game.fx.burst(
      { x: p.x, y: this.height * 0.55, z: p.z },
      { count: 4, color: 0xff8b78, speed: 2.4, life: 0.35, size: 0.22, gravity: -3, up: 0.6, radius: 0.3 },
    );
    if (this.hp <= 0) {
      this.hp = 0;
      this.alive = false;
      this.targetable = false;
      this.game.onAllyDowned(this);
    }
  }

  update(dt, time, camera) {
    if (!this.alive) return;
    const g = this.game;
    const pos = this.group.position;

    if (this.spawnT < 1) {
      this.spawnT = Math.min(1, this.spawnT + dt / 0.45);
      const s = 0.45 + 0.55 * easeOutCubic(this.spawnT);
      this.model.group.scale.setScalar((this.evolved ? 1.1 : 1) * s);
    }

    this.attackTimer -= dt;
    if (this.attackAnim > 0) this.attackAnim = Math.max(0, this.attackAnim - dt);
    if (this.rootTimer > 0) this.rootTimer = Math.max(0, this.rootTimer - dt);

    // harpoon pull interrupts normal behaviour
    if (this.harpoonPull) {
      const hp = this.harpoonPull;
      hp.t += dt;
      const prog = clamp(hp.t / hp.dur, 0, 1);
      const e = easeOutCubic(prog);
      pos.x = lerp(hp.fromX, hp.toX, e);
      pos.z = lerp(hp.fromZ, hp.toZ, e);
      const r = Math.hypot(pos.x, pos.z);
      if (r > TERRITORY_RADIUS) {
        pos.x *= TERRITORY_RADIUS / r;
        pos.z *= TERRITORY_RADIUS / r;
      }
      if (prog >= 1) this.harpoonPull = null;
      this.group.rotation.y = this.yaw;
      this.model.update(dt, time, { moving: false });
      this._updateBillboards(camera);
      return;
    }

    // Command mode: aggression hunts enemies, group guards the bear, flee
    // pulls back from every nearby threat without fighting.
    const mode = g.allyMode || 'aggression';
    const playerPos = g.player.group.position;
    if (this.lastMode !== mode) {
      this.lastMode = mode;
      const col = mode === 'group' ? 0x8ed081 : mode === 'flee' ? 0x8fd3ef : 0xffdf8a;
      this.ringMat.color.setHex(col);
    }

    // snared allies are rooted briefly, like the bear
    if (this.rootTimer > 0) {
      this.dash = null;
      this.group.rotation.y = this.yaw;
      this.model.update(dt, time, { moving: false });
      this.ringMat.opacity = (this.evolved ? 0.44 : 0.3) + Math.sin(time * 2.2 + this.trust) * 0.09;
      this._updateBillboards(camera);
      return;
    }

    // pick nearest enemy according to the current command
    this.retarget -= dt;
    const modeChanged = this.lastTargetMode !== mode;
    if (modeChanged || !this.target || !this.target.alive || this.retarget <= 0) {
      this.lastTargetMode = mode;
      this.retarget = rand(0.35, 0.65);
      let best = null;
      if (mode !== 'flee') {
        let bestD = mode === 'group' ? 16 : 24;
        for (const e of g.enemies) {
          if (!e.alive) continue;
          if (mode === 'group' && dist2D(playerPos.x, playerPos.z, e.x, e.z) > 8.5) continue;
          const d = dist2D(pos.x, pos.z, e.x, e.z);
          if (d < bestD) { bestD = d; best = e; }
        }
      }
      this.target = best;
    }

    let moving = false;

    // ---- Boar Dash: short damaging charge through enemies -----------------
    if (this.dash) {
      const d = this.dash;
      d.t += dt;
      const prog = clamp(d.t / d.dur, 0, 1);
      const e = easeOutCubic(prog);
      pos.x = lerp(d.fromX, d.toX, e);
      pos.z = lerp(d.fromZ, d.toZ, e);
      this.yaw = d.yaw;
      this.group.rotation.y = this.yaw;
      moving = true;
      d.trailTimer -= dt;
      if (d.trailTimer <= 0) {
        d.trailTimer = 0.03;
        g.fx.burst(
          { x: pos.x, y: 0.35, z: pos.z },
          { count: 2, color: 0xffcf8a, color2: 0xd9a05c, speed: 1.4, life: 0.35, size: 0.22, gravity: 0.2, up: 0.5, radius: 0.25, drag: 1.5 },
        );
      }
      for (const e2 of [...g.enemies]) {
        if (!e2.alive || d.hit.has(e2)) continue;
        const edx = e2.x - pos.x;
        const edz = e2.z - pos.z;
        const ed = Math.hypot(edx, edz) || 0.001;
        if (ed > 1.55 + (e2.radius || 0.5)) continue;
        d.hit.add(e2);
        e2.takeDamage(d.damage, {
          knockback: 2.2,
          stun: 0.35,
          dirX: edx / ed,
          dirZ: edz / ed,
        });
        g.fx.ring({ x: e2.x, z: e2.z }, { color: 0xffcf8a, from: 0.25, to: 1.6, duration: 0.3, opacity: 0.8 });
        g.fx.burst(
          { x: e2.x, y: (e2.height || 1.5) * 0.55, z: e2.z },
          { count: 8, color: 0xffcf8a, color2: 0xfff3cf, speed: 3.6, life: 0.35, size: 0.24, gravity: -3, up: 0.8, radius: 0.35 },
        );
        g.audio.hit();
      }
      if (prog >= 1) {
        this.dash = null;
        g.fx.ring({ x: pos.x, z: pos.z }, { color: 0xd9a05c, from: 0.3, to: 1.5, duration: 0.28, opacity: 0.55 });
      }
    } else if (mode === 'flee') {
      let rx = 0;
      let rz = 0;
      let threatened = false;
      for (const e of g.enemies) {
        if (!e.alive) continue;
        const ex = pos.x - e.x;
        const ez = pos.z - e.z;
        const ed = Math.hypot(ex, ez) || 0.001;
        if (ed < 12) {
          const w = (12 - ed) / 12;
          rx += (ex / ed) * w;
          rz += (ez / ed) * w;
          threatened = true;
        }
      }
      const pd = dist2D(pos.x, pos.z, playerPos.x, playerPos.z) || 0.001;
      if (pd > 5.2) {
        const w = Math.min(1.2, (pd - 5.2) / 5) * 0.85;
        rx += ((playerPos.x - pos.x) / pd) * w;
        rz += ((playerPos.z - pos.z) / pd) * w;
      }
      const rr = Math.hypot(pos.x, pos.z);
      const edge = TERRITORY_RADIUS - 2.5;
      if (rr > edge) {
        const w = (rr - edge) / 2.5;
        rx -= (pos.x / rr) * (0.6 + w * 1.4);
        rz -= (pos.z / rr) * (0.6 + w * 1.4);
      }
      const rl = Math.hypot(rx, rz);
      if (rl > 0.05) {
        const sp = this.speed * (threatened ? 1.14 : 0.92);
        rx /= rl;
        rz /= rl;
        pos.x += rx * sp * dt;
        pos.z += rz * sp * dt;
        moving = true;
        this.yaw = dampAngle(this.yaw, Math.atan2(rx, rz), 10, dt);
      } else {
        const follow = g.getAllyFollowPoint(this);
        const fdx = follow.x - pos.x;
        const fdz = follow.z - pos.z;
        const fd = Math.hypot(fdx, fdz);
        if (fd > 1.3) {
          const sp = this.speed * 0.85;
          pos.x += (fdx / fd) * sp * dt;
          pos.z += (fdz / fd) * sp * dt;
          moving = true;
          this.yaw = dampAngle(this.yaw, Math.atan2(fdx, fdz), 6, dt);
        } else {
          this.yaw = dampAngle(this.yaw, this.yaw + Math.sin(time * 0.6 + this.trust) * 0.2, 1.5, dt);
        }
      }
    } else {
      const target = this.target;
      const groupTooFar = mode === 'group' && target
        && dist2D(playerPos.x, playerPos.z, target.x, target.z) > 10;
      const engage = target && target.alive && !groupTooFar;

      let destX;
      let destZ;
      if (engage) {
        destX = target.x;
        destZ = target.z;
      } else {
        const follow = g.getAllyFollowPoint(this);
        destX = follow.x;
        destZ = follow.z;
      }

      const dx = destX - pos.x;
      const dz = destZ - pos.z;
      const dist = Math.hypot(dx, dz) || 0.001;

      if (engage) {
        const reach = this.range + (target.radius || 0.55);
        if (dist > reach) {
          const sp = this.speed;
          pos.x += (dx / dist) * sp * dt;
          pos.z += (dz / dist) * sp * dt;
          moving = true;
        } else if (this.attackTimer <= 0) {
          const haste = g.hasteTimer > 0 ? (g.hasteMult || 1.28) : 1;
          this.attackTimer = this.cooldown * rand(0.9, 1.1) / haste;
          this.attackAnim = this.attackAnimDur;
          target.takeDamage(this.damage, {
            knockback: 0.7,
            dirX: dx / dist,
            dirZ: dz / dist,
          });
          const tp = target.group.position;
          g.fx.burst(
            { x: tp.x, y: (target.height || 1.5) * 0.55, z: tp.z },
            { count: 4, color: 0xf6d47a, color2: 0xfff3cf, speed: 3, life: 0.3, size: 0.2, gravity: -3, up: 0.5, radius: 0.3 },
          );
          g.audio.hit();
          this._onAbilityHit(target);
        }
        this.yaw = dampAngle(this.yaw, Math.atan2(dx, dz), 9, dt);
      } else if (dist > 1.4) {
        const sp = this.speed * 0.92;
        pos.x += (dx / dist) * sp * dt;
        pos.z += (dz / dist) * sp * dt;
        moving = true;
        this.yaw = dampAngle(this.yaw, Math.atan2(dx, dz), 6, dt);
      } else {
        this.yaw = dampAngle(this.yaw, this.yaw + Math.sin(time * 0.6 + this.trust) * 0.2, 1.5, dt);
      }
    }

    // Personal space: keep pet allies from clipping into one another or the bear.
    for (const other of g.allies) {
      if (other === this || !other.alive) continue;
      const ox = pos.x - other.group.position.x;
      const oz = pos.z - other.group.position.z;
      const od = Math.hypot(ox, oz);
      const minD = (this.radius + other.radius) * 1.35 + 0.35;
      if (od < minD) {
        if (od > 0.001) {
          const push = (minD - od) * 0.5;
          pos.x += (ox / od) * push;
          pos.z += (oz / od) * push;
        } else {
          const a = this.trust * 1.7 + this.radius * 11 + other.radius * 17;
          pos.x += Math.cos(a) * 0.35;
          pos.z += Math.sin(a) * 0.35;
        }
      }
    }
    const pdx = pos.x - playerPos.x;
    const pdz = pos.z - playerPos.z;
    const pd = Math.hypot(pdx, pdz);
    const minPlayerD = this.radius + 0.9;
    if (pd < minPlayerD && pd > 0.001) {
      const push = minPlayerD - pd;
      pos.x += (pdx / pd) * push;
      pos.z += (pdz / pd) * push;
    }

    // stay in arena
    const r = Math.hypot(pos.x, pos.z);
    if (r > TERRITORY_RADIUS) {
      pos.x *= TERRITORY_RADIUS / r;
      pos.z *= TERRITORY_RADIUS / r;
    }

    this.group.rotation.y = this.yaw;
    const attackAnimP = this.attackAnim > 0 ? 1 - this.attackAnim / this.attackAnimDur : -1;
    this.model.update(dt, time, { moving, attackP: attackAnimP });

    // ring pulse
    this.ringMat.opacity = (this.evolved ? 0.44 : 0.3) + Math.sin(time * 2.2 + this.trust) * 0.09;

    this._updateBillboards(camera);
  }

  _onAbilityHit(target) {
    const g = this.game;
    this.abilityHits += 1;
    if (this.species === 'wolf') {
      // Wolf: every 3 hits lands a Pack Howl that speeds up the whole party.
      if (this.abilityHits >= 3) {
        this.abilityHits = 0;
        g.triggerWolfHowl(this);
      }
    } else if (this.species === 'boar') {
      // Boar: every 3 hits charges through the target and anything in the way.
      if (this.abilityHits >= 3 && !this.dash) {
        this.abilityHits = 0;
        const tgt = target && target.alive ? target : this.target;
        g.triggerBoarDash(this, tgt);
      }
    } else if (this.species === 'elk') {
      // Elk: every 4 hits sweeps nearby enemies, stunning and knocking back.
      if (this.abilityHits >= 4) {
        this.abilityHits = 0;
        const tgt = target && target.alive ? target : this.target;
        g.triggerElkSweep(this, tgt);
      }
    }
  }

  _updateBillboards(camera) {
    const g = this.game;
    const pos = this.group.position;
    const showBar = this.hp < this.maxHp;
    this.bar.group.visible = showBar;
    if (showBar) {
      this.bar.setFraction(this.hp / this.maxHp);
      placeBillboard(this.bar.group, pos.x, this.height + 0.34, pos.z, camera);
    }
    const player = g.player;
    const near = player && dist2D(pos.x, pos.z, player.group.position.x, player.group.position.z) < 15;
    this.label.visible = near || showBar;
    if (this.label.visible) {
      this.label.position.set(pos.x, this.height + (showBar ? 0.76 : 0.48), pos.z);
    }
  }

  dispose() {
    const g = this.game;
    g.scene.remove(this.group);
    disposeObject(this.model.group);
    this.ring.geometry.dispose();
    this.ringMat.dispose();
    disposeBar(g.scene, this.bar);
    disposeLabel(g.scene, this.label);
  }
}

// ===========================================================================
// AMBIENT RABBIT — fast, rarely infectable
// ===========================================================================

export class Rabbit {
  constructor(game, x, z) {
    this.game = game;
    this.alive = true;
    this.targetable = true;
    this.isRabbit = true;
    this.radius = 0.28;
    this.speed = 7.4;
    this.bolt = 0;
    this.wanderTimer = 0;
    this.wanderTarget = { x, z };
    this.yaw = Math.random() * TAU;
    this.seed = Math.random() * 10;
    this.model = createQuadruped('rabbit', { infected: false });
    this.group = new THREE.Group();
    this.group.add(this.model.group);
    this.group.position.set(x, 0, z);
    this.group.rotation.y = this.yaw;
    game.scene.add(this.group);
  }

  get x() { return this.group.position.x; }
  get z() { return this.group.position.z; }

  onEnemyAttack(enemy) {
    if (enemy && enemy.faction === 'zombie' && Math.random() < 0.13) {
      this.game.infectRabbit(this);
      return;
    }
    this.bolt = 2.6;
    const pos = this.group.position;
    const dx = pos.x - enemy.group.position.x;
    const dz = pos.z - enemy.group.position.z;
    const dl = Math.hypot(dx, dz) || 1;
    pos.x += (dx / dl) * 1.2;
    pos.z += (dz / dl) * 1.2;
    this.game.ui.toast('A rabbit slipped away from the horde!', 'info', 1.8);
  }

  onZombieAttack(zombie) {
    this.onEnemyAttack(zombie);
  }

  update(dt, time) {
    if (!this.alive) return;
    const pos = this.group.position;
    this.bolt = Math.max(0, this.bolt - dt);

    let nearest = null;
    let nd = 6.5;
    for (const e of this.game.enemies) {
      if (!e.alive) continue;
      const d = dist2D(pos.x, pos.z, e.x, e.z);
      if (d < nd) { nd = d; nearest = e; }
    }

    let moving = false;
    if (nearest || this.bolt > 0) {
      let fx = 0;
      let fz = 0;
      if (nearest) {
        const dx = pos.x - nearest.x;
        const dz = pos.z - nearest.z;
        const dl = Math.hypot(dx, dz) || 1;
        fx = dx / dl;
        fz = dz / dl;
      } else {
        fx = Math.sin(this.yaw);
        fz = Math.cos(this.yaw);
      }
      const r = Math.hypot(pos.x, pos.z);
      if (r > 27) {
        fx -= (pos.x / r) * 1.4;
        fz -= (pos.z / r) * 1.4;
        const l = Math.hypot(fx, fz) || 1;
        fx /= l;
        fz /= l;
      }
      const sp = this.speed * (nearest ? 1 : 1.25);
      pos.x += fx * sp * dt;
      pos.z += fz * sp * dt;
      this.yaw = dampAngle(this.yaw, Math.atan2(fx, fz), 12, dt);
      moving = true;
    } else {
      this.wanderTimer -= dt;
      if (this.wanderTimer <= 0) {
        this.wanderTimer = rand(1.6, 3.6);
        const a = Math.random() * TAU;
        const rr = rand(5, 25);
        this.wanderTarget = { x: Math.cos(a) * rr, z: Math.sin(a) * rr };
      }
      const dx = this.wanderTarget.x - pos.x;
      const dz = this.wanderTarget.z - pos.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.8) {
        const sp = 2.2;
        pos.x += (dx / d) * sp * dt;
        pos.z += (dz / d) * sp * dt;
        this.yaw = dampAngle(this.yaw, Math.atan2(dx, dz), 7, dt);
        moving = true;
      }
    }

    const r = Math.hypot(pos.x, pos.z);
    if (r > 29.5) { pos.x *= 29.5 / r; pos.z *= 29.5 / r; }
    this.group.rotation.y = this.yaw;
    this.model.update(dt, time, { moving });
  }

  dispose() {
    this.game.scene.remove(this.group);
    disposeObject(this.model.group);
  }
}

// ===========================================================================
// AMBIENT BIRD — flies away from danger, never infected
// ===========================================================================

export class Bird {
  constructor(game, x, z) {
    this.game = game;
    this.alive = true;
    this.targetable = false;
    this.model = createBird();
    this.group = this.model.group;
    this.cx = x;
    this.cz = z;
    this.radius = rand(2.5, 8);
    this.height = rand(1.7, 3.4);
    this.angle = Math.random() * TAU;
    this.dir = Math.random() < 0.5 ? 1 : -1;
    this.speed = rand(0.32, 0.55);
    this.scare = 0;
    this.seed = Math.random() * TAU;
    this.yaw = 0;
    game.scene.add(this.group);
    this.group.position.set(x, this.height, z);
  }

  update(dt, time) {
    if (!this.alive) return;
    const pos = this.group.position;
    let danger = false;
    for (const e of this.game.enemies) {
      if (!e.alive) continue;
      if (dist2D(pos.x, pos.z, e.x, e.z) < 7) { danger = true; break; }
    }
    this.scare = damp(this.scare, danger ? 1 : 0, 3, dt);

    this.angle += dt * this.speed * this.dir * (1 + this.scare * 1.6);
    const rad = this.radius * (1 + this.scare * 0.45);
    const nx = this.cx + Math.cos(this.angle) * rad;
    const nz = this.cz + Math.sin(this.angle) * rad;
    const ny = this.height + this.scare * 3.2 + Math.sin(time * 1.7 + this.seed) * 0.25;
    pos.set(nx, ny, nz);

    const yaw = Math.atan2(-Math.sin(this.angle) * this.dir, Math.cos(this.angle) * this.dir);
    this.group.rotation.y = dampAngle(this.group.rotation.y, yaw, 5, dt);
    this.group.rotation.x = Math.sin(time * 2 + this.seed) * 0.07;
    this.model.update(dt, time, { moving: true });
  }

  dispose() {
    this.game.scene.remove(this.group);
    disposeObject(this.group);
  }
}

// ===========================================================================
// NIGHT DIRECTOR — survival timer, continuous faction pressure, roster returns
// ===========================================================================

export class NightDirector {
  constructor(game, day) {
    this.game = game;
    this.day = day;
    this.duration = NIGHT_DURATION(day);
    this.timeLeft = this.duration;
    this.elapsed = 0;
    this.started = false;
    this.done = false;
    this.spawnTimer = 1.2;
    this.spawned = 0;
    this.returningQueue = [];
    this.specialQueue = [];
    this.harpoonSpawned = { zombie: false, hunter: false };
    this.hunterCooldown = 0;
    this.surgeTimer = 15 + rand(0, 3);

    this._prepareReturning();
    this._prepareDnaCarriers();
    this._prepareBosses();
  }

  _prepareBosses() {
    const g = this.game;
    if (this.day >= 4) {
      const bossReturns = this.returningQueue.some((e) => e.type === 'harebinder')
        || g.factions.zombie.roster.some((e) => e.type === 'harebinder');
      // A fresh Harebinder stalks the territory on Night 4 and again on Night 8
      // if the first one was slain. A surviving boss simply returns as a veteran.
      if ((this.day === 4 || this.day === 8) && !bossReturns) {
        this.specialQueue.push({
          faction: 'zombie',
          type: 'harebinder',
          boss: true,
          spawnAt: 8,
        });
      }
    }
    if (this.day === 6) {
      const marshalReturns = this.returningQueue.some((e) => e.faction === 'hunter' && e.type === 'marshal')
        || g.factions.hunter.roster.some((e) => e.type === 'marshal');
      // The Iron Marshal rides in on Night 6; if he survives dawn he joins the
      // hunter roster as a veteran boss.
      if (!marshalReturns) {
        this.specialQueue.push({
          faction: 'hunter',
          type: 'marshal',
          boss: true,
          spawnAt: 8,
        });
      }
    }
  }

  _spawnHunterSquad() {
    const g = this.game;
    const fac = g.factions.hunter;
    const base = Math.random() * TAU;
    const dir = compassName(base);
    // Next-day reinforcements earned when the Executioner butchered >5 zombies.
    const bonus = Math.max(0, g.hunterReinforcements || 0);
    if (bonus > 0) g.hunterReinforcements = 0;
    const size = Math.min(3, 1 + (this.day >= 2 ? 1 : 0) + (this.day >= 5 && Math.random() < 0.55 ? 1 : 0)) + bonus;

    g.ui.toast(`Hunters sweep in from the ${dir}!`, 'danger', 2.6);
    if (bonus > 0) {
      g.ui.toast(
        `Executioner reinforcements: +${bonus} extra hunter${bonus === 1 ? '' : 's'} ride with this squad!`,
        'danger',
        3.2,
      );
    }
    g.spawnFactionSignal(base, 'hunter');
    g.audio.hunterHorn();

    let harpoonGiven = false;
    for (let i = 0; i < size; i++) {
      if (this.activeCount >= this.maxActive() + 2 + bonus) break;
      let harpoon = false;
      if (fac.harpoonUnlocked) {
        if (!this.harpoonSpawned.hunter) harpoon = true;
        else if (!harpoonGiven && Math.random() < HARPOON_CARRIER_CHANCE) harpoon = true;
      }
      const type = weighted(hunterTypePool(this.day));
      const a = base + rand(-0.34, 0.34);
      const r = rand(29.2, 30.4);
      g.spawnEnemyAt('hunter', type, Math.cos(a) * r, Math.sin(a) * r, { day: this.day, harpoon });
      if (harpoon) {
        this.harpoonSpawned.hunter = true;
        harpoonGiven = true;
      }
      this.spawned++;
    }
    // Hunters regroup and plan before the next sweep.
    this.hunterCooldown = 5.8 + rand(0, 2.2);
  }

  _prepareReturning() {
    const g = this.game;
    const entries = [];
    for (const fac of ['zombie', 'hunter']) {
      const faction = g.factions[fac];
      for (const entry of faction.roster) {
        const needsDna = entry.dna && !g.unlockedForms.includes((DNA_DROP_INFO[entry.dna] || {}).formId);
        const carrier = needsDna ? entry.dna : null;
        entries.push({
          roster: entry,
          faction: fac,
          type: entry.type,
          xp: entry.xp,
          harpoon: !!entry.harpoon,
          dna: carrier,
          fat: entry.fat || 0,
        });
        if (entry.harpoon) this.harpoonSpawned[fac] = true;
      }
    }
    // shuffle lightly so both factions mix, but keep returning units early
    for (let i = entries.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [entries[i], entries[j]] = [entries[j], entries[i]];
    }
    this.returningQueue = entries;
  }

  _prepareDnaCarriers() {
    const g = this.game;
    const already = new Set();
    for (const e of this.returningQueue) {
      if (e.dna) already.add(e.dna);
    }
    let delay = 7;
    for (const dna of ['panda', 'sloth']) {
      if (g.unlockedForms.includes((DNA_DROP_INFO[dna] || {}).formId)) continue;
      if (this.day < (DNA_MIN_DAY[dna] || 1)) continue;
      if (already.has(dna)) continue;
      this.specialQueue.push({
        faction: 'hunter',
        type: 'poacher',
        xp: 0,
        harpoon: false,
        dna,
        spawnAt: delay,
      });
      delay += 12;
    }
  }

  get activeCount() {
    let n = 0;
    for (const e of this.game.enemies) if (e.alive) n++;
    return n;
  }

  maxActive() {
    const progress = 1 - this.timeLeft / this.duration;
    return Math.min(13, 5 + Math.floor(this.day * 0.7) + (progress > 0.8 ? 2 : 0));
  }

  spawnInterval(progress) {
    return Math.max(1.05, 3.05 - this.day * 0.12 - progress * 0.9);
  }

  _spawnNew(faction, forcedHarpoon = false) {
    const g = this.game;
    const fac = g.factions[faction];
    let harpoon = false;
    if (fac.harpoonUnlocked) {
      if (!this.harpoonSpawned[faction]) harpoon = true;
      else if (Math.random() < HARPOON_CARRIER_CHANCE) harpoon = true;
    }
    if (forcedHarpoon) harpoon = true;

    let type;
    if (faction === 'zombie') {
      type = weighted(zombieTypePool(this.day));
    } else {
      type = weighted(hunterTypePool(this.day));
    }
    if (harpoon) this.harpoonSpawned[faction] = true;
    g.spawnEnemy(faction, type, { day: this.day, harpoon });
    return { faction, type, harpoon };
  }

  _spawnNext() {
    const g = this.game;
    const counts = { zombie: 0, hunter: 0 };
    for (const e of g.enemies) if (e.alive && counts[e.faction] !== undefined) counts[e.faction]++;

    // returning survivors come back early and often, interleaved with new blood
    if (this.returningQueue.length > 0 && (this.spawned < 2 || this.spawned % 2 === 0)) {
      const entry = this.returningQueue.shift();
      if (entry.dna && g.unlockedForms.includes((DNA_DROP_INFO[entry.dna] || {}).formId)) {
        entry.dna = null;
      }
      g.spawnEnemy(entry.faction, entry.type, {
        day: this.day,
        roster: entry.roster,
        harpoon: entry.harpoon,
        dna: entry.dna,
        fat: entry.fat,
      });
      this.spawned++;
      return true;
    }

    // pick a faction — nudge toward whichever side is currently thinner
    let faction;
    if (this.hunterCooldown > 0) faction = 'zombie';
    else if (counts.zombie + 2 <= counts.hunter) faction = 'zombie';
    else if (counts.hunter + 2 <= counts.zombie) faction = 'hunter';
    else faction = weighted([['zombie', 0.62], ['hunter', 0.38]]);

    if (faction === 'hunter') {
      this._spawnHunterSquad();
    } else {
      this._spawnNew('zombie');
      this.spawned++;
    }
    return true;
  }

  update(dt) {
    if (this.done) return;
    // The timer starts when night actually falls.
    if (this.game.phaseLabel !== 'Night') return;
    this.started = true;

    this.timeLeft = Math.max(0, this.timeLeft - dt);
    this.elapsed += dt;
    if (this.timeLeft <= 0) {
      this.done = true;
      return;
    }

    if (this.hunterCooldown > 0) this.hunterCooldown = Math.max(0, this.hunterCooldown - dt);

    // The infected periodically surge in a clustered wave.
    this.surgeTimer -= dt;
    if (this.surgeTimer <= 0 && this.timeLeft > 10) {
      this.surgeTimer = 21 + rand(0, 6);
      this.game.triggerZombieSurge();
    }

    // special DNA carriers and zombie bosses
    for (let i = this.specialQueue.length - 1; i >= 0; i--) {
      const sp = this.specialQueue[i];
      if (!sp.boss) {
        const formId = (DNA_DROP_INFO[sp.dna] || {}).formId;
        if (formId && this.game.unlockedForms.includes(formId)) {
          this.specialQueue.splice(i, 1);
          continue;
        }
      }
      const room = sp.boss ? this.maxActive() + 2 : this.maxActive();
      if (this.elapsed >= sp.spawnAt && this.activeCount < room) {
        this.specialQueue.splice(i, 1);
        if (sp.boss) {
          this.game.spawnBoss(sp.type, sp.faction);
          this.spawned++;
        } else {
          g_spawnSpecial(this.game, sp, this.day);
          this.spawned++;
        }
      }
    }

    const progress = 1 - this.timeLeft / this.duration;
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      if (this.timeLeft < 2.4) {
        this.spawnTimer = 0.5;
        return;
      }
      if (this.activeCount >= this.maxActive()) {
        this.spawnTimer = 0.35;
        return;
      }
      this._spawnNext();
      this.spawnTimer = this.spawnInterval(progress) * rand(0.84, 1.16);
    }
  }
}

function compassName(angle) {
  // Spawn angles: 0 = East (+X), PI/2 = South (+Z), -PI/2 = North (-Z).
  const names = ['East', 'South-East', 'South', 'South-West', 'West', 'North-West', 'North', 'North-East'];
  let a = angle % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  const idx = Math.round(a / (Math.PI / 4)) % 8;
  return names[idx];
}

function g_spawnSpecial(game, sp, day) {
  game.spawnEnemy('hunter', 'poacher', {
    day,
    dna: sp.dna,
    harpoon: false,
  });
  const info = DNA_DROP_INFO[sp.dna];
  if (info) {
    game.ui.toast(`A Poacher carrying ${info.name} has entered the territory!`, 'danger', 4.2);
  }
}
