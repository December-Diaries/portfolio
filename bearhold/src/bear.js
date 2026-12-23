import * as THREE from 'three';
import { BearModel } from './models.js?v=20261222z';
import {
  FORMS, FORM_ORDER, DEFAULT_FORMS, TERRITORY_RADIUS,
  ABILITY_MAX_CHARGES, COMBO_WINDOW, SAME_FORM_STRAIN_WINDOW, COMBO_STRAIN_MULT,
  COMBOS, comboKey,
} from './config.js?v=20261222z';
import {
  TAU, clamp, lerp, damp, dampAngle, angleDiff, dist2D, rand, easeOutCubic,
} from './utils.js?v=20261222z';

export class Player {
  constructor(game) {
    this.game = game;
    this.model = new BearModel();
    this.group = this.model.group;
    game.scene.add(this.group);
    this.group.position.set(0, 0, 1.5);
    this.radius = 0.88;
    this.alive = true;
    this.targetable = true;
    this.isPlayer = true;
    this.facing = 0;
    this.activeForms = [...DEFAULT_FORMS];
    this.dash = null;
    this.channeling = false;

    // form aura light parented to the bear
    this.formLight = new THREE.PointLight(FORMS.grizzly.glow, 0.7, 7, 2);
    this.formLight.position.set(0, 1.9, 0);
    this.group.add(this.formLight);

    // polar chill aura ring (world-space so its radius is easy to read)
    const ringGeo = new THREE.RingGeometry(0.955, 1.0, 72);
    ringGeo.rotateX(-Math.PI / 2);
    this.auraMat = new THREE.MeshBasicMaterial({
      color: 0x8fe4ff, transparent: true, opacity: 0.16, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    });
    this.auraRing = new THREE.Mesh(ringGeo, this.auraMat);
    this.auraRing.visible = false;
    this.auraRing.renderOrder = 2;
    game.scene.add(this.auraRing);

    this.resetStats();
  }

  resetStats() {
    this.maxHp = 100;
    this.hp = 100;
    this.damageMult = 1;
    this.speedMult = 1;
    this.attackSpeedMult = 1;
    this.abilityCdMult = 1;
    this.resistBonus = 0;
    this.regen = 0;
    // Merchant boon: periodic heal (e.g. Sunglasses: +10 HP every 10s).
    this.healEvery = 0;
    this.healEveryAmount = 0;
    this.healEveryTimer = 0;

    this.grizzlyRadiusBonus = 0;
    this.grizzlyDamageBonus = 0;
    this.polarFreezeBonus = 0;
    this.polarAuraBonus = 0;
    this.blackDashBonus = 0;
    this.blackDamageBonus = 0;
    this.blackCdBonus = 0;
    this.pandaRadiusBonus = 0;
    this.pandaHealMult = 1;
    this.pandaWallHpBonus = 0;
    this.slothDurationBonus = 0;
    this.slothRadiusBonus = 0;
    this.comboWindowBonus = 0;
    this.comboPowerBonus = 0;

    this.formId = 'grizzly';
    this.form = FORMS.grizzly;
    this.model.setForm(this.form);
    this.formLight.color.set(this.form.glow);

    this.attackTimer = 0;
    this.attackAnimT = 0;
    this.attackAnimDur = 0.3;
    this.morphLock = 0;
    this.invuln = 0;
    this.hurtSfxTimer = 0;
    this.dash = null;
    this.harpoonPull = null;
    this.channeling = false;
    this.movingAmt = 0;
    this.currentSpeed = 0;
    this.auraTimer = 0;
    this.channelFxTimer = 0;
    this.rootTimer = 0;
    this.rotTimer = 0;
    this.rotDps = 0;
    this.alive = true;
    this.targetable = true;
    this.formsUsed = new Set(['grizzly']);
    this.auraRing.visible = false;
    // Polar and Panda auto-cast on switch: each has its own switch-in cooldown
    // plus 3 loaded strikes (frost shards / bamboo spears) that fire on the
    // next three swipes.
    this.switchTimers = { polar: 0, panda: 0 };
    this.switchTimerMax = { polar: 0, panda: 0 };
    this.autoStrikes = { polar: 0, panda: 0 };
    this.switchCdToastAt = -999;

    // Ability charges are shared across forms and carry over when morphing.
    this.abilityMaxCharges = ABILITY_MAX_CHARGES;
    this.abilityCharges = this.abilityMaxCharges;
    this.abilityRechargeQueue = [];
    this.lastAbilityForm = null;
    this.lastAbilityAt = -999;
    this.comboCount = 0;
    this.strainedEchoToastAt = -999;
    this._snareToastAt = -999;
  }

  reset() {
    this.activeForms = [...DEFAULT_FORMS];
    this.resetStats();
    this.group.position.set(0, 0, 3.2);
    this.facing = Math.PI;
    this.group.rotation.y = this.facing;
    this.model.group.rotation.set(0, 0, 0);
    this.model.setForm(FORMS.grizzly);
  }

  setActiveForms(forms) {
    const valid = [];
    for (const id of forms || []) {
      if (FORMS[id] && !valid.includes(id)) valid.push(id);
    }
    for (const id of DEFAULT_FORMS) {
      if (valid.length >= 3) break;
      if (!valid.includes(id)) valid.push(id);
    }
    this.activeForms = valid.slice(0, 3);
    if (!this.activeForms.includes(this.formId)) {
      this.setForm(this.activeForms[0], { force: true, silent: true });
    }
    this.formsUsed = new Set([this.formId]);
  }

  prepareForNight() {
    this.abilityCharges = this.abilityMaxCharges;
    this.abilityRechargeQueue = [];
    this.lastAbilityForm = null;
    this.lastAbilityAt = -999;
    this.harpoonPull = null;
    this.dash = null;
    this.attackTimer = 0;
    this.invuln = 0;
    this.morphLock = 0;
    this.rootTimer = 0;
    this.rotTimer = 0;
    this.rotDps = 0;
    this.healEveryTimer = this.healEvery > 0 ? this.healEvery : 0;
    this.hasteFxTimer = 0;
    this.switchTimers = { polar: 0, panda: 0 };
    this.switchTimerMax = { polar: 0, panda: 0 };
    this.autoStrikes = { polar: 0, panda: 0 };
    this.switchCdToastAt = -999;
    this._autoAbilityToastAt = -999;
  }

  // ======================================================================
  // Damage / healing
  // ======================================================================

  onZombieAttack(zombie) {
    this.takeDamage(zombie.damage, zombie);
  }

  onEnemyAttack(enemy) {
    this.takeDamage(enemy.damage, enemy);
  }

  applyHarpoonPull(source, duration = 0.55) {
    if (!this.alive || !source || !source.group) return;
    if (this.dash && this.dash.active) return;
    const pos = this.group.position;
    const sp = source.group.position;
    const dx = sp.x - pos.x;
    const dz = sp.z - pos.z;
    const d = Math.hypot(dx, dz) || 1;
    const stop = 2.2;
    if (d <= stop) return;
    const toX = sp.x - (dx / d) * stop;
    const toZ = sp.z - (dz / d) * stop;
    this.harpoonPull = {
      fromX: pos.x,
      fromZ: pos.z,
      toX,
      toZ,
      t: 0,
      dur: duration,
    };
  }

  takeDamage(amount, source) {
    if (!this.alive) return;
    if (this.invuln > 0 || (this.dash && this.dash.active)) return;
    const resist = clamp(this.form.resist + this.resistBonus, 0, 0.78);
    const dmg = Math.max(1, amount * (1 - resist));
    this.hp = Math.max(0, this.hp - dmg);
    this.model.flashHurt();

    const pos = this.group.position;
    const g = this.game;
    g.fx.shake(0.22);
    g.fx.damageText({ x: pos.x, y: 2.2, z: pos.z }, `-${Math.round(dmg)}`, 'player', dmg >= 18);
    g.fx.burst(
      { x: pos.x, y: 1.25, z: pos.z },
      { count: 6, color: 0xff7a5c, color2: 0xffd0a0, speed: 3.0, life: 0.4, size: 0.26, gravity: -3, up: 0.8, radius: 0.5 },
    );
    g.ui.flashDamage(clamp(dmg / 22, 0.22, 0.85));
    if (this.hurtSfxTimer <= 0) {
      g.audio.hurt();
      this.hurtSfxTimer = 0.18;
    }
    // Zombie bites rot; hunters only deal clean damage.
    if (source && source.faction === 'zombie' && this.hp > 0) {
      this.applyRot(source.isBoss ? 5.5 : 4.0, source.isBoss ? 2.6 : 1.4);
    }
    if (this.hp <= 0) {
      this.hp = 0;
      this.alive = false;
      this.targetable = false;
      this.die();
    }
  }

  applyRot(duration = 4.0, dps = 1.4) {
    if (!this.alive) return;
    this.rotTimer = Math.max(this.rotTimer || 0, duration);
    this.rotDps = Math.max(this.rotDps || 0, dps);
  }

  applySnare(duration = 1.7) {
    if (!this.alive) return;
    if (this.dash && this.dash.active) return;
    this.rootTimer = Math.max(this.rootTimer || 0, duration);
    const g = this.game;
    const pos = this.group.position;
    const trappedFor = Math.max(this.rootTimer, duration);
    g.fx.ring({ x: pos.x, z: pos.z }, { color: 0xcfe8a8, from: 0.3, to: 1.6, duration: 0.45, opacity: 0.75 });
    g.fx.burst(
      { x: pos.x, y: 1.0, z: pos.z },
      { count: 14, color: 0xcfe8a8, color2: 0xffffff, speed: 2.8, life: 0.45, size: 0.24, gravity: -1.0, up: 0.8, radius: 0.4 },
    );
    g.fx.damageText({ x: pos.x, y: 2.45, z: pos.z }, 'TRAPPED!', 'crit trap', true);
    g.fx.shake(0.16);
    if (g.time - (this._snareToastAt ?? -99) > 1.0) {
      this._snareToastAt = g.time;
      g.ui.toast(`Snared by a trapper — immobilized for ${trappedFor.toFixed(1)}s!`, 'danger', 2.2);
    }
  }

  die() {
    this.dash = null;
    this.harpoonPull = null;
    this.channeling = false;
    this.auraRing.visible = false;
    const pos = this.group.position;
    this.game.fx.burst(
      { x: pos.x, y: 1.1, z: pos.z },
      { count: 28, color: 0xff8b6b, color2: 0xffe0b0, speed: 5.5, life: 0.9, size: 0.36, gravity: -3, up: 1.5, radius: 0.6 },
    );
    this.game.fx.shake(0.6);
    this.game.onPlayerDefeated();
  }

  heal(amount) {
    if (!this.alive) return;
    const before = this.hp;
    this.hp = Math.min(this.maxHp, this.hp + amount);
    const healed = Math.round(this.hp - before);
    if (healed > 0) {
      const pos = this.group.position;
      this.game.fx.damageText({ x: pos.x, y: 2.2, z: pos.z }, `+${healed}`, 'heal');
    }
  }

  healQuiet(amount) {
    if (!this.alive) return;
    this.hp = Math.min(this.maxHp, this.hp + amount);
  }

  // ======================================================================
  // Forms
  // ======================================================================

  getAuraRadius() {
    return FORMS.polar.auraRadius + this.polarAuraBonus;
  }

  getAbilityCdMax(formId = this.formId) {
    const f = FORMS[formId] || this.form;
    let cd = f.abilityCooldown;
    if (f.id === 'black') cd -= this.blackCdBonus;
    return Math.max(1.2, cd) * this.abilityCdMult;
  }

  getRechargeInfo() {
    const q = this.abilityRechargeQueue;
    if (q.length > 0) {
      const next = q[0];
      const remaining = Math.max(0, next.remaining);
      const total = Math.max(0.001, next.total);
      return {
        charges: this.abilityCharges,
        max: this.abilityMaxCharges,
        remaining,
        total,
        progress: clamp(1 - remaining / total, 0, 1),
      };
    }
    return {
      charges: this.abilityCharges,
      max: this.abilityMaxCharges,
      remaining: 0,
      total: 0,
      progress: 1,
    };
  }

  getSwitchInfo(formId) {
    const max = this.switchTimerMax?.[formId] || 0;
    const total = max > 0 ? max : this.getAbilityCdMax(formId);
    const remaining = Math.max(0, this.switchTimers?.[formId] || 0);
    return {
      remaining,
      total,
      progress: clamp(1 - remaining / Math.max(0.001, total), 0, 1),
      ready: remaining <= 0,
    };
  }

  getAutoStrikes(formId) {
    return this.autoStrikes?.[formId] || 0;
  }

  getComboWindow() {
    return COMBO_WINDOW + this.comboWindowBonus;
  }

  getActiveCombo(previewFormId = this.formId) {
    if (!this.lastAbilityForm || this.lastAbilityForm === previewFormId) return null;
    if (this.game.time - this.lastAbilityAt > this.getComboWindow()) return null;
    const key = comboKey(this.lastAbilityForm, previewFormId);
    const c = COMBOS[key];
    return c ? { key, ...c } : null;
  }

  _consumeAbilityCharge(formId, extraCd = 0) {
    this.abilityCharges = Math.max(0, this.abilityCharges - 1);
    const total = this.getAbilityCdMax(formId) + extraCd;
    this.abilityRechargeQueue.push({ remaining: total, total });
  }

  setForm(formId, { force = false, silent = false } = {}) {
    if (!this.alive) return;
    if (!this.activeForms.includes(formId)) return;
    if (!force && (formId === this.formId || this.morphLock > 0)) return;
    if (formId === this.formId) return;

    const form = FORMS[formId];
    if (!form) return;

    // Auto-cast forms gate re-entry on their switch cooldown.
    const switchLeft = this.switchTimers?.[formId] || 0;
    if (form.autoOnSwitch && !force && switchLeft > 0) {
      const g = this.game;
      if (g.time - (this.switchCdToastAt ?? -99) > 1.2) {
        this.switchCdToastAt = g.time;
        g.ui.toast(`${form.name} is cooling down — ${Math.ceil(switchLeft)}s before switching in.`, 'info', 1.8);
      }
      return;
    }

    const prev = this.formId;
    this.formId = formId;
    this.form = form;

    if (silent) {
      this.model.setForm(form);
      this.formLight.color.set(form.glow);
      this.formsUsed.add(formId);
      this.auraRing.visible = false;
      this.autoStrikes[formId] = 0;
      return;
    }

    // Unused spears/shards are lost when leaving an auto-cast form.
    if (FORMS[prev]?.autoOnSwitch) this.autoStrikes[prev] = 0;

    // NOTE: ability charges, recharge timers and combo state deliberately stay
    // untouched here. The cooldown is carried over to the new form.
    this.model.morphTo(form);
    this.morphLock = 0.35;
    this.formsUsed.add(formId);
    this.formLight.color.set(form.glow);
    this.game.audio.form(formId);
    this.game.ui.onFormChanged(formId);
    this.playMorphFX(formId, prev);

    if (form.autoOnSwitch) this._enterAutoForm(formId);
  }

  _enterAutoForm(formId) {
    const g = this.game;
    const pos = this.group.position;
    const p = { x: pos.x, z: pos.z };
    const sinceLast = g.time - this.lastAbilityAt;
    const strained = this.lastAbilityForm === formId && sinceLast <= SAME_FORM_STRAIN_WINDOW;
    const combo = (!strained && this.lastAbilityForm && this.lastAbilityForm !== formId && sinceLast <= this.getComboWindow())
      ? this.getActiveCombo(formId)
      : null;
    if (combo) {
      this.comboCount++;
      if (g.stats) g.stats.combos = (g.stats.combos || 0) + 1;
      combo.comboPower = 1 + this.comboPowerBonus;
      this._comboToast(combo);
    }
    if (formId === 'polar') this._castPolar({ pos, p, formId, strained, combo, comboPower: combo ? combo.comboPower : 1 });
    else if (formId === 'panda') this._castPanda({ pos, p, formId, strained, combo, comboPower: combo ? combo.comboPower : 1 });
    this.lastAbilityForm = formId;
    this.lastAbilityAt = g.time;
    this.autoStrikes[formId] = 3;
    // The form's abilityCooldown is the cooldown to switch into it again.
    this.switchTimers[formId] = this.getAbilityCdMax(formId);
    this.switchTimerMax[formId] = this.switchTimers[formId];
  }

  playMorphFX(formId, prev) {
    const g = this.game;
    const fx = g.fx;
    const p = { x: this.group.position.x, z: this.group.position.z };
    const form = FORMS[formId];

    if (formId === 'grizzly') {
      fx.ring(p, { color: 0xffb45a, from: 0.5, to: 4.6, duration: 0.58, opacity: 0.9 });
      fx.ring(p, { color: 0xffe2a8, from: 0.25, to: 2.6, duration: 0.4, opacity: 0.7 });
      fx.burst({ x: p.x, y: 1.0, z: p.z }, {
        count: 28, color: 0xffb45a, color2: 0xb5552a, speed: 5.2, speedMin: 1.2,
        life: 0.75, size: 0.34, gravity: 0.4, up: 1.9, radius: 0.7, drag: 1.8,
      });
      fx.flashLight(p, 0xffb45a, 8, 0.45);
      fx.shake(0.28);
    } else if (formId === 'polar') {
      fx.ring(p, { color: 0x8fe4ff, from: 0.5, to: 4.8, duration: 0.62, opacity: 0.95 });
      fx.ring(p, { color: 0xe8fbff, from: 0.2, to: 3.0, duration: 0.46, opacity: 0.75 });
      fx.burst({ x: p.x, y: 1.1, z: p.z }, {
        count: 34, color: 0x9fe8ff, color2: 0xffffff, speed: 4.6, speedMin: 0.9,
        life: 0.95, size: 0.3, gravity: -0.4, up: 1.3, radius: 0.8, drag: 1.3,
      });
      fx.flashLight(p, 0x8fe4ff, 10, 0.5);
      fx.shake(0.14);
    } else if (formId === 'panda') {
      fx.ring(p, { color: 0xa8e08a, from: 0.4, to: 4.2, duration: 0.55, opacity: 0.9 });
      fx.ring(p, { color: 0xf0ede4, from: 0.2, to: 2.5, duration: 0.42, opacity: 0.7 });
      fx.burst({ x: p.x, y: 1.1, z: p.z }, {
        count: 28, color: 0xa8e08a, color2: 0xf0ede4, speed: 4.2, speedMin: 0.7,
        life: 0.85, size: 0.3, gravity: 0.3, up: 1.5, radius: 0.7, drag: 1.5,
      });
      fx.flashLight(p, 0xa8e08a, 8, 0.44);
      fx.shake(0.14);
    } else if (formId === 'sloth') {
      fx.ring(p, { color: 0xffc07a, from: 0.45, to: 4.1, duration: 0.62, opacity: 0.9 });
      fx.ring(p, { color: 0xb08cff, from: 0.25, to: 2.7, duration: 0.5, opacity: 0.7 });
      fx.burst({ x: p.x, y: 1.0, z: p.z }, {
        count: 30, color: 0xffc07a, color2: 0x8d6cc9, speed: 3.6, speedMin: 0.6,
        life: 1.0, size: 0.32, gravity: 0.2, up: 1.2, radius: 0.8, drag: 1.2,
      });
      fx.flashLight(p, 0xffc07a, 8, 0.5);
      fx.shake(0.2);
    } else {
      fx.ring(p, { color: 0xb994ff, from: 0.4, to: 3.9, duration: 0.42, opacity: 0.85 });
      fx.burst({ x: p.x, y: 1.0, z: p.z }, {
        count: 26, color: 0xb994ff, color2: 0x4b2a8f, speed: 6.2, speedMin: 1.0,
        life: 0.6, size: 0.32, gravity: 0.5, up: 1.4, radius: 0.6, drag: 2.2,
      });
      fx.ghost({ x: p.x, z: p.z }, this.facing, 0xb994ff);
      fx.flashLight(p, 0xb994ff, 7, 0.36);
      fx.shake(0.16);
    }
    void prev;
    void form;
  }

  // ======================================================================
  // Combat
  // ======================================================================

  performAttack(input, cameraYaw, moveDir, moved) {
    const form = this.form;
    const g = this.game;
    const pos = this.group.position;

    // Swipe in the direction the bear is already facing. Attacking while
    // standing still must never snap the bear toward the camera.

    // Permanent hit-speed boons and the wolf's Pack Howl shorten the gap
    // between swipes.
    const hasteMult = g.hasteTimer > 0 ? (g.hasteMult || 1.28) : 1;
    const cd = form.attackCooldown / Math.max(0.2, this.attackSpeedMult * hasteMult);
    this.attackTimer = cd;
    this.attackAnimDur = Math.min(0.34, cd * 0.85);
    this.attackAnimT = this.attackAnimDur;

    g.audio.attack(this.formId);
    g.fx.slash(pos, this.facing, {
      color: form.glow,
      range: form.attackRange,
      arc: form.attackArc * 2,
      duration: 0.24,
    });

    const fxX = pos.x + Math.sin(this.facing) * form.attackRange * 0.55;
    const fxZ = pos.z + Math.cos(this.facing) * form.attackRange * 0.55;
    g.fx.burst({ x: fxX, y: 1.1, z: fxZ }, {
      count: 6, color: form.glow, color2: 0xffffff, speed: 2.6, speedMin: 0.5,
      life: 0.32, size: 0.22, gravity: -1.5, up: 0.6, radius: 0.35,
    });

    // The first 3 strikes after switching into an auto-cast form launch its
    // loaded projectile (frost shards / bamboo spears).
    if (form.autoOnSwitch && this.autoStrikes[form.id] > 0) {
      this.autoStrikes[form.id] -= 1;
      if (form.id === 'polar') {
        g.fireFrostShard(pos, this.facing, 12 * this.damageMult, 2.4 + this.polarFreezeBonus * 0.6);
      } else if (form.id === 'panda') {
        g.fireBambooShard(pos, this.facing, 15 * this.damageMult, 0.5);
      }
    }

    const dmg = form.attackDamage * this.damageMult;
    let hitAny = false;
    for (const e of g.enemies) {
      if (!e.alive) continue;
      const dx = e.x - pos.x;
      const dz = e.z - pos.z;
      const d = Math.hypot(dx, dz);
      if (d > form.attackRange + e.radius + 0.15) continue;
      const ang = Math.atan2(dx, dz);
      if (Math.abs(angleDiff(this.facing, ang)) > form.attackArc + 0.12) continue;
      e.takeDamage(dmg, {
        knockback: form.knockback,
        dirX: dx / (d || 1),
        dirZ: dz / (d || 1),
        stun: form.attackStun || 0,
      });
      hitAny = true;
    }

    if (hitAny) {
      g.audio.hit();
      g.fx.shake(this.formId === 'grizzly' ? 0.16 : 0.1);
    }
  }

  _comboToast(combo) {
    if (!combo) return;
    const g = this.game;
    g.ui.toast(`COMBO — ${combo.name}! ${combo.desc}`, 'gold', 3.4);
    g.audio.combo();
    const p = { x: this.group.position.x, z: this.group.position.z };
    g.fx.ring(p, { color: new THREE.Color(combo.color).getHex(), from: 0.5, to: 6.4, duration: 0.65, opacity: 0.9 });
    g.fx.ring(p, { color: 0xffffff, from: 0.2, to: 3.4, duration: 0.45, opacity: 0.65 });
    g.fx.flashLight(p, new THREE.Color(combo.color).getHex(), 12, 0.55);
    g.fx.shake(0.35);
  }

  performAbility(input, cameraYaw, moveDir, moved) {
    const g = this.game;
    const formId = this.formId;
    if (FORMS[formId]?.autoOnSwitch) {
      if (g.time - (this._autoAbilityToastAt ?? -99) > 4) {
        this._autoAbilityToastAt = g.time;
        const f = FORMS[formId];
        g.ui.toast(`${f.name} has no manual ability — ${f.abilityName} triggers when you switch into it.`, 'info', 2.4);
      }
      return;
    }
    if (this.abilityCharges <= 0) return;
    const pos = this.group.position;
    const p = { x: pos.x, z: pos.z };
    const sinceLast = g.time - this.lastAbilityAt;

    // Anti-spam: repeating the same form's ability quickly is strained.
    const strained = this.lastAbilityForm === formId && sinceLast <= SAME_FORM_STRAIN_WINDOW;
    // Rewarding: chaining a different form inside the combo window empowers it.
    const combo = (!strained && this.lastAbilityForm && this.lastAbilityForm !== formId && sinceLast <= this.getComboWindow())
      ? this.getActiveCombo(formId)
      : null;
    if (strained && g.time - this.strainedEchoToastAt > 2.5) {
      this.strainedEchoToastAt = g.time;
      g.ui.toast('Same-form echo: strained (weaker). Chain a different form for a Combo!', 'info', 2.8);
    }

    if (combo) {
      this.comboCount++;
      if (g.stats) g.stats.combos = (g.stats.combos || 0) + 1;
      combo.comboPower = 1 + this.comboPowerBonus;
      this._comboToast(combo);
    }

    const ctx = {
      pos, p, formId, strained, combo,
      comboPower: combo ? combo.comboPower : 1,
    };

    if (formId === 'grizzly') this._castGrizzly(ctx);
    else if (formId === 'panda') this._castPanda(ctx);
    else if (formId === 'sloth') this._castSloth(ctx);
    else this._castBlack(ctx, cameraYaw, moveDir, moved);

    this._consumeAbilityCharge(formId, strained ? 1.6 : 0);
    this.lastAbilityForm = formId;
    this.lastAbilityAt = g.time;
  }

  _castGrizzly({ pos, p, strained, combo }) {
    const g = this.game;
    const fx = g.fx;
    const form = FORMS.grizzly;
    let radius = 6.2 + this.grizzlyRadiusBonus;
    let dmg = (55 + this.grizzlyDamageBonus) * this.damageMult;
    let stun = 2.0;
    let color = form.glow;

    if (strained) {
      radius *= 0.86;
      dmg *= COMBO_STRAIN_MULT;
      stun *= 0.6;
    }
    if (combo) {
      color = new THREE.Color(combo.color).getHex();
      radius *= 1.35 * combo.comboPower;
      dmg *= 1.4 * combo.comboPower;
      stun += 0.5;
      if (combo.key === 'grizzly+polar') {
        radius *= 1.15;
        dmg *= 1.25;
      } else if (combo.key === 'grizzly+panda') {
        // reinforce any existing grove and raise a fresh ring around the impact
        g.reinforceBambooWalls(1.4, 2.0);
        g.createBambooRing(pos.x, pos.z, 5.4, 10, {
          hp: 70 + this.pandaWallHpBonus,
          duration: 5.5,
          color: 0xffca7a,
        });
        this.healQuiet(4);
      } else if (combo.key === 'black+grizzly') {
        dmg *= 1.15;
      }
    }

    fx.ring(p, { color, from: 0.5, to: radius, duration: 0.55, opacity: 0.95 });
    fx.ring(p, { color: 0xffe6b0, from: 0.25, to: radius * 0.64, duration: 0.4, opacity: 0.8 });
    fx.burst({ x: p.x, y: 0.35, z: p.z }, {
      count: 34, color, color2: 0x8f5a32, speed: 8.5, speedMin: 1.6,
      life: 0.75, size: 0.42, gravity: -2.8, up: 1.4, radius: 1.1, drag: 1.8,
    });
    fx.flashLight(p, color, 10, 0.5);
    fx.shake(0.72);
    g.audio.slam();

    for (const e of [...g.enemies]) {
      if (!e.alive) continue;
      const dx = e.x - pos.x;
      const dz = e.z - pos.z;
      const d = Math.hypot(dx, dz);
      if (d > radius + e.radius) continue;
      e.takeDamage(dmg, {
        stun,
        knockback: 3.6,
        dirX: dx / (d || 1),
        dirZ: dz / (d || 1),
      });
      if (!e.alive) continue;
      if (combo?.key === 'grizzly+polar') {
        e.freeze(1.8);
        fx.burst({ x: e.x, y: e.height * 0.5, z: e.z }, {
          count: 8, color: 0x9fe8ff, color2: 0xffffff, speed: 3.6, life: 0.5, size: 0.24, gravity: 0.6, up: 0.5, radius: e.radius,
        });
      } else if (combo?.key === 'grizzly+sloth' || combo?.key === 'black+grizzly') {
        e.applyDrowsy(5.0, 0.4);
      }
    }
  }

  _castPolar({ pos, p, strained, combo }) {
    const g = this.game;
    const fx = g.fx;
    const form = FORMS.polar;
    let radius = 8.2;
    let freezeDur = 3.6 + this.polarFreezeBonus;
    let dmg = 14 * this.damageMult;
    let color = form.glow;
    let stun = 0;
    let extraDrowsy = 0;
    let drowsyFactor = 0.42;

    if (strained) {
      radius *= 0.86;
      freezeDur *= 0.6;
      dmg *= COMBO_STRAIN_MULT;
    }
    if (combo) {
      color = new THREE.Color(combo.color).getHex();
      radius *= 1.28 * combo.comboPower;
      freezeDur += 1.0;
      dmg *= 1.25 * combo.comboPower;
      if (combo.key === 'grizzly+polar') {
        radius *= 1.12;
        dmg *= 1.4;
        stun = 1.1;
      } else if (combo.key === 'panda+polar') {
        g.createBambooRing(pos.x, pos.z, 4.8, 12, {
          hp: 75 + this.pandaWallHpBonus,
          duration: 6.5,
          color: 0xbfe9ff,
        });
        g.addBambooZone(pos.x, pos.z, 5.1, 3.8, 4.4 * this.pandaHealMult);
        this.healQuiet(4);
      } else if (combo.key === 'black+polar') {
        dmg *= 1.2;
        freezeDur += 0.9;
      }
    }
    if (combo?.key === 'polar+sloth') {
      extraDrowsy = 6.2;
      drowsyFactor = 0.35;
    }

    fx.ring(p, { color, from: 0.5, to: radius, duration: 0.7, opacity: 0.92 });
    fx.ring(p, { color: 0xe8fbff, from: 0.2, to: radius * 0.7, duration: 0.5, opacity: 0.8 });
    fx.burst({ x: p.x, y: 0.6, z: p.z }, {
      count: 40, color: 0x9fe8ff, color2: 0xffffff, speed: 9.0, speedMin: 1.5,
      life: 0.95, size: 0.34, gravity: -0.5, up: 1.8, radius: 1.2, drag: 1.35,
    });
    fx.flashLight(p, color, 11, 0.55);
    fx.shake(0.32);
    g.audio.roar();

    for (const e of [...g.enemies]) {
      if (!e.alive) continue;
      const dx = e.x - pos.x;
      const dz = e.z - pos.z;
      const d = Math.hypot(dx, dz);
      if (d > radius + e.radius) continue;
      e.takeDamage(dmg, {
        knockback: 0.9,
        dirX: dx / (d || 1),
        dirZ: dz / (d || 1),
        freezeBonus: false,
        stun,
      });
      if (!e.alive) continue;
      e.freeze(freezeDur);
      if (extraDrowsy > 0) e.applyDrowsy(extraDrowsy, drowsyFactor);
    }
  }

  _castBlack({ pos, p, formId, strained, combo }) {
    const g = this.game;
    const fx = g.fx;
    const form = FORMS.black;
    // Dash straight along the bear's facing.
    const dirX = Math.sin(this.facing);
    const dirZ = Math.cos(this.facing);

    let dist = 9 + this.blackDashBonus;
    let damage = (28 + this.blackDamageBonus) * this.damageMult;
    let color = form.glow;
    let hitRadiusBonus = 0;
    let freezeOnHit = 0;
    let drowsyOnHit = 0;
    let landing = null;

    if (strained) {
      dist *= 0.72;
      damage *= COMBO_STRAIN_MULT;
    }
    if (combo) {
      color = new THREE.Color(combo.color).getHex();
      damage *= 1.35 * combo.comboPower;
      if (combo.key === 'black+grizzly') {
        dist *= 1.08;
        damage *= 1.35;
        hitRadiusBonus = 0.6;
        landing = {
          radius: 4.8,
          damage: 42 * this.damageMult * combo.comboPower,
          stun: 1.6,
          knockback: 3.2,
          color: 0xffb45a,
        };
      } else if (combo.key === 'black+panda') {
        g.createBambooRing(pos.x, pos.z, 3.3, 8, {
          hp: 60 + this.pandaWallHpBonus,
          duration: 5.5,
          color: 0xa8e08a,
        });
        g.addBambooZone(pos.x, pos.z, 3.6, 3.6, 4.2 * this.pandaHealMult);
        this.healQuiet(5);
      } else if (combo.key === 'black+polar') {
        freezeOnHit = 2.4;
        landing = { radius: 3.6, damage: 18 * this.damageMult, freeze: 1.9, color: 0x8fe4ff };
      } else if (combo.key === 'black+sloth') {
        drowsyOnHit = 5.6;
        landing = { radius: 4.2, damage: 14 * this.damageMult, drowsy: 4.8, drowsyFactor: 0.36, color: 0xffc07a };
      }
    }

    let toX = pos.x + dirX * dist;
    let toZ = pos.z + dirZ * dist;
    const rr = Math.hypot(toX, toZ);
    if (rr > TERRITORY_RADIUS) {
      toX *= TERRITORY_RADIUS / rr;
      toZ *= TERRITORY_RADIUS / rr;
    }

    this.harpoonPull = null;
    this.dash = {
      t: 0,
      dur: 0.22,
      fromX: pos.x,
      fromZ: pos.z,
      toX,
      toZ,
      dirX,
      dirZ,
      damage,
      hit: new Set(),
      trailTimer: 0,
      active: true,
      color,
      hitRadiusBonus,
      freezeOnHit,
      drowsyOnHit,
      landing,
    };
    this.invuln = Math.max(this.invuln, 0.36);
    fx.ring(p, { color, from: 0.4, to: 2.7, duration: 0.34, opacity: 0.85 });
    fx.burst({ x: p.x, y: 1.0, z: p.z }, {
      count: 20, color, color2: 0x3c1f7a, speed: 6.5, speedMin: 1.0,
      life: 0.55, size: 0.3, gravity: 0.5, up: 1.2, radius: 0.6, drag: 2.2,
    });
    fx.ghost(p, this.facing, color);
    fx.shake(0.18);
    g.audio.dash();
    void formId;
  }

  _castPanda({ pos, p, strained, combo }) {
    const g = this.game;
    const fx = g.fx;
    const form = FORMS.panda;
    let radius = 4.2 + this.pandaRadiusBonus;
    let wallHp = 55 + this.pandaWallHpBonus;
    let wallDur = 7.5;
    // Healing is a slow mend inside the grove, not a full heal: roughly 21 HP
    // over its lifetime plus a small burst when the stalks first rise.
    let healRate = 4.2 * this.pandaHealMult;
    let healDur = 4.2;
    let selfHeal = 4;
    let color = form.glow;
    let shockStun = 0.8;
    let status = null;

    if (strained) {
      radius *= 0.85;
      wallHp *= 0.6;
      healRate *= COMBO_STRAIN_MULT;
      wallDur *= 0.65;
      healDur *= 0.65;
      selfHeal = 2;
    }
    if (combo) {
      color = new THREE.Color(combo.color).getHex();
      radius *= 1.15;
      wallHp *= 1.35;
      healRate *= 1.05 * combo.comboPower;
      if (combo.key === 'grizzly+panda') {
        wallHp *= 1.3;
        shockStun = 2.2;
      } else if (combo.key === 'panda+polar') {
        wallHp *= 1.1;
        healRate *= 1.12;
        healDur += 0.8;
        status = { type: 'freeze', duration: 2.2 };
      } else if (combo.key === 'panda+sloth') {
        healRate *= 1.1;
        healDur += 0.8;
        wallDur += 1.0;
        status = { type: 'drowsy', duration: 5.8, factor: 0.36 };
      } else if (combo.key === 'black+panda') {
        wallHp *= 1.15;
      }
    }

    g.createBambooGrove(pos.x, pos.z, radius, {
      wallCount: strained ? 10 : 14,
      wallHp,
      wallDuration: wallDur,
      healRate,
      healDuration: healDur,
      color,
    });
    this.healQuiet(selfHeal);

    fx.ring(p, { color, from: 0.5, to: radius + 0.8, duration: 0.6, opacity: 0.95 });
    fx.ring(p, { color: 0xf5f1e6, from: 0.25, to: Math.max(1.5, radius * 0.65), duration: 0.45, opacity: 0.75 });
    fx.burst({ x: p.x, y: 0.6, z: p.z }, {
      count: 34, color: 0xa8e08a, color2: 0xf0ede4, speed: 6.5, speedMin: 0.9,
      life: 0.85, size: 0.32, gravity: 0.4, up: 1.5, radius: 1.0, drag: 1.4,
    });
    fx.flashLight(p, color, 9, 0.5);
    fx.shake(0.22);
    g.audio.bamboo();

    // push enemies out of the new grove and apply combo status effects
    for (const e of [...g.enemies]) {
      if (!e.alive) continue;
      const dx = e.x - pos.x;
      const dz = e.z - pos.z;
      const d = Math.hypot(dx, dz);
      if (d > radius + e.radius + 0.5) continue;
      e.takeDamage((combo?.key === 'black+panda' ? 26 : 8) * this.damageMult, {
        stun: shockStun,
        knockback: 2.8,
        dirX: dx / (d || 1),
        dirZ: dz / (d || 1),
        freezeBonus: false,
      });
      if (!e.alive) continue;
      if (status?.type === 'freeze') e.freeze(status.duration);
      else if (status?.type === 'drowsy') e.applyDrowsy(status.duration, status.factor);
    }
  }

  _castSloth({ pos, p, strained, combo }) {
    const g = this.game;
    const fx = g.fx;
    const form = FORMS.sloth;
    let radius = 8.0 + this.slothRadiusBonus;
    let duration = 5.5 + this.slothDurationBonus;
    let factor = 0.42;
    let color = form.glow;
    let dmg = 8 * this.damageMult;
    let extraStun = 0;
    let extraFreeze = 0;

    if (strained) {
      radius *= 0.86;
      duration *= 0.6;
      dmg *= COMBO_STRAIN_MULT;
    }
    if (combo) {
      color = new THREE.Color(combo.color).getHex();
      radius *= 1.22 * combo.comboPower;
      duration += 1.0 * combo.comboPower;
      dmg *= 1.5 * combo.comboPower;
      if (combo.key === 'grizzly+sloth') {
        extraStun = 1.6;
        factor = 0.35;
      } else if (combo.key === 'polar+sloth') {
        extraFreeze = 2.4;
        factor = 0.33;
        duration += 1.1;
      } else if (combo.key === 'panda+sloth') {
        g.createBambooRing(pos.x, pos.z, 4.4, 12, {
          hp: 65 + this.pandaWallHpBonus,
          duration: 6.5,
          color: 0xa8e08a,
        });
        g.addBambooZone(pos.x, pos.z, 4.8, 3.8, 4.4 * this.pandaHealMult);
        factor = 0.36;
      } else if (combo.key === 'black+sloth') {
        factor = 0.33;
        dmg *= 1.15;
      }
    }

    fx.ring(p, { color, from: 0.5, to: radius, duration: 0.75, opacity: 0.9 });
    fx.ring(p, { color: 0xb08cff, from: 0.25, to: radius * 0.68, duration: 0.6, opacity: 0.75 });
    fx.burst({ x: p.x, y: 0.8, z: p.z }, {
      count: 42, color: 0xffc07a, color2: 0x8d6cc9, speed: 5.5, speedMin: 0.5,
      life: 1.2, size: 0.36, gravity: 0.15, up: 1.0, radius: 1.3, drag: 1.0,
    });
    fx.flashLight(p, color, 9, 0.55);
    fx.shake(0.22);
    g.audio.drowsy();

    for (const e of [...g.enemies]) {
      if (!e.alive) continue;
      const dx = e.x - pos.x;
      const dz = e.z - pos.z;
      const d = Math.hypot(dx, dz);
      if (d > radius + e.radius) continue;
      e.takeDamage(dmg, {
        knockback: 0.8,
        dirX: dx / (d || 1),
        dirZ: dz / (d || 1),
        stun: extraStun,
        freezeBonus: false,
      });
      if (!e.alive) continue;
      e.applyDrowsy(duration, factor);
      if (extraFreeze > 0) e.freeze(extraFreeze);
    }
  }

  // ======================================================================
  // Per-frame update
  // ======================================================================

  update(dt, time, input, cameraYaw, channelTarget) {
    if (!this.alive) {
      this.model.update(dt, time, {});
      return;
    }
    const g = this.game;
    const pos = this.group.position;

    // timers
    this.attackTimer = Math.max(0, this.attackTimer - dt);
    this.morphLock = Math.max(0, this.morphLock - dt);
    for (const id of Object.keys(this.switchTimers)) {
      if (this.switchTimers[id] > 0) this.switchTimers[id] = Math.max(0, this.switchTimers[id] - dt);
    }
    this.invuln = Math.max(0, this.invuln - dt);
    this.hurtSfxTimer = Math.max(0, this.hurtSfxTimer - dt);
    if (this.attackAnimT > 0) this.attackAnimT = Math.max(0, this.attackAnimT - dt);
    if (this.regen > 0 && this.hp < this.maxHp) {
      this.hp = Math.min(this.maxHp, this.hp + this.regen * dt);
    }
    if (this.healEvery > 0) {
      this.healEveryTimer -= dt;
      if (this.healEveryTimer <= 0) {
        this.healEveryTimer = this.healEvery;
        if (this.hp < this.maxHp) {
          this.heal(this.healEveryAmount);
          g.fx.sparkle({ x: pos.x, y: 1.25, z: pos.z }, 0x8c7bff, 3);
        }
      }
    }
    if (this.rootTimer > 0) this.rootTimer = Math.max(0, this.rootTimer - dt);
    if (this.rotTimer > 0) {
      this.rotTimer = Math.max(0, this.rotTimer - dt);
      this.hp = Math.max(0, this.hp - this.rotDps * dt);
      if (this.hp <= 0) {
        this.hp = 0;
        this.alive = false;
        this.targetable = false;
        this.die();
        this.model.update(dt, time, {});
        return;
      }
    }

    // ability charge recharge queue (sequential charges; unaffected by form)
    if (this.abilityRechargeQueue.length > 0) {
      const next = this.abilityRechargeQueue[0];
      next.remaining -= dt;
      if (next.remaining <= 0) {
        this.abilityRechargeQueue.shift();
        this.abilityCharges = Math.min(this.abilityMaxCharges, this.abilityCharges + 1);
      }
    }

    this.channeling = !!channelTarget;

    // ---- form switching among the three chosen forms
    if (input.wasPressed('Digit1')) this.setForm(this.activeForms[0]);
    else if (input.wasPressed('Digit2')) this.setForm(this.activeForms[1]);
    else if (input.wasPressed('Digit3')) this.setForm(this.activeForms[2]);
    else if (input.wasPressed('KeyQ')) {
      const i = this.activeForms.indexOf(this.formId);
      this.setForm(this.activeForms[(i + 1) % this.activeForms.length]);
    }

    // ---- WASD movement relative to the (stable) camera. The bear smoothly
    // turns toward its travel direction, so A/D strafes without whipping the
    // camera around; the camera simply follows the bear's position.
    const mv = input.moveVector();
    const forwardX = -Math.sin(cameraYaw);
    const forwardZ = -Math.cos(cameraYaw);
    const rightX = Math.cos(cameraYaw);
    const rightZ = -Math.sin(cameraYaw);
    let dirX = forwardX * mv.z + rightX * mv.x;
    let dirZ = forwardZ * mv.z + rightZ * mv.x;
    const dirLen = Math.hypot(dirX, dirZ);
    if (dirLen > 0.001) { dirX /= dirLen; dirZ /= dirLen; }

    let moving = false;
    let speedNorm = 0;

    // ---- shadow dash overrides normal motion
    if (this.dash && this.dash.active) {
      const d = this.dash;
      d.t += dt;
      const progress = clamp(d.t / d.dur, 0, 1);
      const e = easeOutCubic(progress);
      pos.x = lerp(d.fromX, d.toX, e);
      pos.z = lerp(d.fromZ, d.toZ, e);

      d.trailTimer -= dt;
      if (d.trailTimer <= 0) {
        d.trailTimer = 0.032;
        g.fx.ghost({ x: pos.x, z: pos.z }, this.facing, d.color || 0xb994ff);
        g.fx.burst({ x: pos.x, y: 1.0, z: pos.z }, {
          count: 2, color: d.color || 0xb994ff, color2: 0x5a33a8, speed: 1.6, life: 0.4, size: 0.24, gravity: 0.3, up: 0.5, radius: 0.4, drag: 1.5,
        });
      }

      for (const enemy of g.enemies) {
        if (!enemy.alive || d.hit.has(enemy)) continue;
        const zx = enemy.x - pos.x;
        const zz = enemy.z - pos.z;
        if (Math.hypot(zx, zz) < 1.5 + (d.hitRadiusBonus || 0) + enemy.radius) {
          d.hit.add(enemy);
          enemy.takeDamage(d.damage, {
            knockback: 1.4, dirX: d.dirX, dirZ: d.dirZ,
          });
          if (enemy.alive) {
            if (d.freezeOnHit > 0) enemy.freeze(d.freezeOnHit);
            if (d.drowsyOnHit > 0) enemy.applyDrowsy(d.drowsyOnHit, 0.36);
          }
          g.fx.shake(0.1);
          g.audio.hit();
        }
      }

      if (progress >= 1) {
        // lingering combo landing
        if (d.landing) {
          const l = d.landing;
          const lp = { x: pos.x, z: pos.z };
          g.fx.ring(lp, { color: l.color, from: 0.4, to: l.radius, duration: 0.5, opacity: 0.9 });
          g.fx.ring(lp, { color: 0xffffff, from: 0.2, to: l.radius * 0.6, duration: 0.4, opacity: 0.65 });
          g.fx.burst({ x: lp.x, y: 0.6, z: lp.z }, {
            count: 26, color: l.color, color2: 0xffffff, speed: 7.0, speedMin: 1.0,
            life: 0.65, size: 0.34, gravity: -1.4, up: 1.3, radius: 0.9, drag: 1.6,
          });
          g.fx.flashLight(lp, l.color, 10, 0.45);
          g.fx.shake(0.45);
          if (l.damage) g.audio.slam();
          for (const enemy of [...g.enemies]) {
            if (!enemy.alive) continue;
            const ex = enemy.x - pos.x;
            const ez = enemy.z - pos.z;
            const ed = Math.hypot(ex, ez);
            if (ed > l.radius + enemy.radius) continue;
            enemy.takeDamage(l.damage || 0, {
              stun: l.stun || 0,
              knockback: l.knockback || 1.2,
              dirX: ex / (ed || 1),
              dirZ: ez / (ed || 1),
              freezeBonus: false,
            });
            if (!enemy.alive) continue;
            if (l.freeze > 0) enemy.freeze(l.freeze);
            if (l.drowsy > 0) enemy.applyDrowsy(l.drowsy, l.drowsyFactor || 0.4);
          }
        }
        d.active = false;
        this.dash = null;
      }
    } else if (this.harpoonPull) {
      // ---- dragged toward a harpooner
      const hp = this.harpoonPull;
      hp.t += dt;
      const prog = clamp(hp.t / hp.dur, 0, 1);
      const e = easeOutCubic(prog);
      pos.x = lerp(hp.fromX, hp.toX, e);
      pos.z = lerp(hp.fromZ, hp.toZ, e);
      moving = false;
      if (prog >= 1) this.harpoonPull = null;
    } else {
      // ---- normal movement
      const speed = this.form.speed * this.speedMult;
      if (this.channeling && channelTarget) {
        const ax = channelTarget.x - pos.x;
        const az = channelTarget.z - pos.z;
        if (Math.hypot(ax, az) > 0.01) {
          this.facing = dampAngle(this.facing, Math.atan2(ax, az), 10, dt);
        }
      } else if (this.rootTimer > 0) {
        // snared by a hunter's net — can still swipe, morph, or dash free
      } else if (mv.any && dirLen > 0.001) {
        const attackSlow = this.attackAnimT > 0 ? 0.68 : 1;
        const sp = speed * attackSlow;
        pos.x += dirX * sp * dt;
        pos.z += dirZ * sp * dt;
        // Smooth body turn toward travel direction (camera does not rotate)
        this.facing = dampAngle(this.facing, Math.atan2(dirX, dirZ), 10, dt);
        moving = true;
        this.currentSpeed = sp;
        speedNorm = clamp(sp / 6.6, 0.4, 1.25);
      }
    }

    // ---- keep inside territory & out of rocks
    const r = Math.hypot(pos.x, pos.z);
    if (r > TERRITORY_RADIUS) {
      pos.x *= TERRITORY_RADIUS / r;
      pos.z *= TERRITORY_RADIUS / r;
    }
    for (const c of g.world.colliders) {
      const dx = pos.x - c.x;
      const dz = pos.z - c.z;
      const minD = c.r + 0.72;
      const d = Math.hypot(dx, dz);
      if (d < minD && d > 0.0001) {
        const push = (minD - d);
        pos.x += (dx / d) * push;
        pos.z += (dz / d) * push;
      }
    }
    this.group.position.y = 0;

    // ---- attacks & abilities (abilities use charges, not a global lockout)
    if (!(this.dash && this.dash.active)) {
      if (input.consumeAttack() && this.attackTimer <= 0) {
        this.performAttack(input, cameraYaw, { x: dirX, z: dirZ }, moving);
      }
      if (input.consumeAbility() && (this.abilityCharges > 0 || this.form?.autoOnSwitch)) {
        this.performAbility(input, cameraYaw, { x: dirX, z: dirZ }, moving);
      }
    }

    // ---- channeling sparkles
    this.channelFxTimer -= dt;
    if (this.channeling && channelTarget && this.channelFxTimer <= 0) {
      this.channelFxTimer = 0.06;
      g.fx.burst(
        { x: channelTarget.x + rand(-0.35, 0.35), y: rand(0.7, 1.7), z: channelTarget.z + rand(-0.35, 0.35) },
        { count: 1, color: 0xffe1a0, color2: 0xfff6d8, speed: 0.7, speedMin: 0.2, life: 0.85, size: 0.2, gravity: 0.5, up: 0.6, radius: 0.1, drag: 0.6 },
      );
    }

    // ---- form aura sparks
    this.auraTimer -= dt;
    if (this.auraTimer <= 0) {
      this.auraTimer = this.formId === 'grizzly' ? 0.09
        : this.formId === 'polar' ? 0.11
          : this.formId === 'panda' ? 0.12
            : this.formId === 'sloth' ? 0.14
              : 0.07;
      const ox = rand(-0.75, 0.75);
      const oz = rand(-0.75, 0.75);
      const oy = rand(0.35, 1.75);
      if (this.formId === 'grizzly') {
        g.fx.burst({ x: pos.x + ox, y: oy, z: pos.z + oz }, {
          count: 1, color: 0xffb45a, color2: 0xff7a35, speed: 0.35, speedMin: 0.1,
          life: 0.85, size: 0.16, gravity: 0.65, up: 0.75, radius: 0.1, drag: 0.6,
        });
      } else if (this.formId === 'polar') {
        g.fx.burst({ x: pos.x + ox * 1.15, y: oy + 0.2, z: pos.z + oz * 1.15 }, {
          count: 1, color: 0xbfefff, color2: 0xffffff, speed: 0.35, speedMin: 0.1,
          life: 1.15, size: 0.15, gravity: -0.35, up: 0.15, radius: 0.15, drag: 0.4,
        });
      } else if (this.formId === 'panda') {
        g.fx.burst({ x: pos.x + ox, y: oy * 0.75, z: pos.z + oz }, {
          count: 1, color: 0xa8e08a, color2: 0xf0ede4, speed: 0.35, speedMin: 0.1,
          life: 0.95, size: 0.2, gravity: 0.45, up: 0.55, radius: 0.1, drag: 0.6,
        });
      } else if (this.formId === 'sloth') {
        g.fx.burst({ x: pos.x + ox, y: oy * 0.8, z: pos.z + oz }, {
          count: 1, color: 0xffc07a, color2: 0x8d6cc9, speed: 0.32, speedMin: 0.08,
          life: 1.15, size: 0.18, gravity: 0.15, up: 0.35, radius: 0.1, drag: 0.5,
        });
      } else {
        g.fx.burst({ x: pos.x + ox, y: oy * 0.7, z: pos.z + oz }, {
          count: 1, color: 0x9b6bff, color2: 0x4b2a8f, speed: 0.4, speedMin: 0.1,
          life: 0.75, size: 0.19, gravity: 0.3, up: 0.35, radius: 0.1, drag: 0.8,
        });
      }
    }

    // ---- Pack Howl haste shimmer
    if (g.hasteTimer > 0) {
      this.hasteFxTimer -= dt;
      if (this.hasteFxTimer <= 0) {
        this.hasteFxTimer = 0.11;
        g.fx.burst(
          { x: pos.x + rand(-0.65, 0.65), y: rand(0.35, 1.75), z: pos.z + rand(-0.65, 0.65) },
          { count: 1, color: 0xffe08a, color2: 0xfff6d8, speed: 0.55, speedMin: 0.1, life: 0.55, size: 0.16, gravity: -0.3, up: 0.5, radius: 0.1, drag: 0.8 },
        );
      }
    } else {
      this.hasteFxTimer = 0;
    }

    // ---- polar aura ring
    const showAura = this.formId === 'polar';
    this.auraRing.visible = showAura;
    if (showAura) {
      const ar = this.getAuraRadius();
      this.auraRing.position.set(pos.x, 0.065, pos.z);
      this.auraRing.scale.setScalar(ar);
      this.auraRing.rotation.y = time * 0.18;
      this.auraMat.opacity = 0.13 + Math.sin(time * 2.1) * 0.035;
    }

    // ---- model animation
    this.movingAmt = damp(this.movingAmt, moving ? 1 : 0, 10, dt);
    this.group.rotation.y = this.facing;
    const attackP = this.attackAnimT > 0 ? 1 - this.attackAnimT / this.attackAnimDur : -1;
    this.model.update(dt, time, {
      moving,
      speedNorm,
      attackP,
      channeling: this.channeling,
      dashing: !!(this.dash && this.dash.active),
    });
    this.formLight.intensity = 0.65 + 0.15 * Math.sin(time * 2.3);
  }

  // Called by game while on the title screen
  updateIdle(dt, time) {
    this.model.update(dt, time, {});
  }
}
