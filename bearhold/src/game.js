import * as THREE from 'three';
import {
  MAX_DAYS, MAX_TRUST, ANIMALS, ALLY_NAMES, REWARDS, TERRITORY_RADIUS,
  dailyWildAnimals, FORMS, DEFAULT_FORMS, DNA_DROP_INFO, FACTIONS,
  HARPOON_FIRST_DAY, HARPOON_SECOND_DAY, DUSK_DURATION, MAX_FACTION_ROSTER,
  ALLY_EVOLVE_TRUST, MAX_XP, HUNTER_FAT_MAX, zombieTypePool, rollMarketOffers, DAWN_RECOVERY,
} from './config.js?v=20261222y';
import {
  clamp, damp, dampAngle, easeOutCubic, lerp, smoothstep, rand, randInt, dist2D, TAU, weighted,
} from './utils.js?v=20261222y';
import { World } from './world.js?v=20261222y';
import { FX } from './fx.js?v=20261222y';
import { AudioEngine } from './audio.js?v=20261222y';
import { Input } from './input.js?v=20261222y';
import { Player } from './bear.js?v=20261222y';
import {
  Zombie, Hunter, WildAnimal, Ally, Rabbit, Bird, NightDirector,
  Projectile, BambooWall, DnaPickup,
} from './entities.js?v=20261222y';
import { UI } from './ui.js?v=20261222y';

const DAY_TITLES = [
  'The First Night',
  'Eyes in the Pines',
  'Something Stirs',
  'The Long Dusk',
  'Heavy Footsteps',
  'Fangs of the Forest',
  'The Horde Wakes',
  'No Moon Tonight',
  'The Last Harvest',
  'Dawn Before Dawn',
];

export class Game {
  constructor(canvas) {
    this.canvas = canvas;

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 320);
    this.scene.add(this.camera);

    this.world = new World(this.scene, this.renderer);
    this.fx = new FX(this.scene, this.camera, this.renderer, document.getElementById('float-layer'));
    this.fx.resize(window.innerWidth, window.innerHeight);
    this.audio = new AudioEngine();
    this.input = new Input(canvas, {
      onPause: () => this.onPauseKey(),
      // Losing pointer lock mid-game (Esc) opens the pause overlay.
      onUnlock: () => this.onPointerUnlock(),
    });
    this.ui = new UI(this);
    this.player = new Player(this);

    // ---- run state
    this.state = 'title';
    this.day = 1;
    this.maxDays = MAX_DAYS;
    this.dayEnding = false;
    this.dawnTimer = 0;
    this.dawnRecovery = 0;
    this.pendingNight = 0;
    this.phaseLabel = 'Dusk';
    this.nightDirector = null;
    this.pendingNextDay = 1;
    this.lastSurvivorNotes = [];

    this.unlockedForms = [...DEFAULT_FORMS];
    this.selectedForms = [...DEFAULT_FORMS];

    this.enemies = [];
    this.wildAnimals = [];
    this.allies = [];
    this.rabbits = [];
    this.birds = [];
    this.projectiles = [];
    this.bambooWalls = [];
    this.bambooZones = [];
    this.pickups = [];

    this.factions = this._makeFactions();
    this.nextFactionId = 1;

    this.roster = [];
    this.allyBuff = 0;
    this.allyMode = 'aggression';
    this.allyNameIndex = 0;
    this.nextRosterId = 1;
    this.rewardsTaken = [];
    this.pendingReward = null;
    this.marketOffers = [];
    this.hasteTimer = 0;
    this.hasteMult = 1.28;
    this._howlToastAt = -99;
    this.stats = { kills: 0, zombiesKilled: 0, huntersKilled: 0, saved: 0, days: 0, combos: 0, dna: 0 };

    // ---- camera
    this.cameraYaw = 0;
    this.cameraPitch = 0.42;
    this.cameraDist = 9.6;
    this.cameraTarget = new THREE.Vector3(0, 1.35, 1.5);
    this.titleYaw = 0.45;
    this.cinematicYaw = 0;

    this.muted = false;
    this.time = 0;
    this.groanTimer = 3;
    this.hunterTimer = 5;
    this._harpoonToastAt = -999;

    // boss cutscene / cinematic camera
    this.activeBoss = null;
    this.cutscene = null;
    this.cameraReturn = 0;
    this.heartbeatTimer = 0.3;
    this._desiredCam = new THREE.Vector3();
    this._focusVec = new THREE.Vector3();
    this._camAngleVec = new THREE.Vector3();

    // title screen preview
    this.player.group.position.set(0, 0, 1.4);
    this.player.facing = 0.35;
    this.player.group.rotation.y = this.player.facing;
    this.world.setPalette('dusk', true);
    this.ui.showStart();
    this.updateCamera(0, 'title', true);

    window.addEventListener('resize', () => this.onResize());
  }

  _makeFactions() {
    const make = (id) => ({
      id,
      roster: [],
      harpoonUnlocked: false,
      harpoonLockUntil: 0,
      survivorsLastNight: 0,
    });
    return { zombie: make('zombie'), hunter: make('hunter') };
  }

  start() {
    this.clock = new THREE.Clock();
    const loop = () => {
      requestAnimationFrame(loop);
      const dt = Math.min(this.clock.getDelta(), 0.05);
      this.time += dt;
      this.update(dt);
      this.renderer.render(this.scene, this.camera);
    };
    requestAnimationFrame(loop);
  }

  // ======================================================================
  // UI hooks
  // ======================================================================

  uiClickStart() {
    this.audio.init();
    this.audio.click();
    this.startRun();
  }

  uiClickReward() {
    this.audio.click();
    this.continueAfterReward();
  }

  uiClickMarketOffer(index) {
    this.audio.init();
    this.chooseMarketOffer(index);
  }

  uiClickLoadoutConfirm(forms) {
    this.audio.init();
    this.audio.click();
    this.confirmLoadout(forms);
  }

  uiClickRestart() {
    this.audio.init();
    this.audio.click();
    this.startRun();
  }

  uiClickRestartNight() {
    if (this.state !== 'defeat') return;
    this.audio.init();
    this.audio.click();
    this.restartNight();
  }

  restartNight() {
    if (this.state !== 'defeat') return;
    const p = this.player;
    // Revive the bear with full health and put it back at the night's start,
    // keeping all permanent run progress (forms, boons, roster, day number).
    p.alive = true;
    p.targetable = true;
    p.hp = p.maxHp;
    p.channeling = false;
    p.attackAnimT = 0;
    p.hurtSfxTimer = 0;
    p.auraRing.visible = false;
    p.group.position.set(0, 0, 3.2);
    p.facing = Math.PI;
    p.group.rotation.y = p.facing;
    p.model.group.rotation.set(0, 0, 0);
    this.dayEnding = false;
    this.dawnTimer = 0;
    this.cutscene = null;
    this.activeBoss = null;
    this.cameraReturn = 0;
    this.ui.hideCutscene();
    this.ui.hideBossBar();
    this.ui.clearToasts();
    this.audio.duckMusic(1);
    this.releaseInputCapture();
    this.beginNight(this.day);
    p.invuln = Math.max(p.invuln, 1.0);
  }

  uiClickMenu() {
    this.returnToMenu();
  }

  toggleMute() {
    this.audio.init();
    this.muted = !this.muted;
    this.audio.setMuted(this.muted);
    this.ui.setMuted(this.muted);
  }

  setAllyMode(mode) {
    if (!['aggression', 'group', 'flee'].includes(mode) || this.allyMode === mode) return;
    this.allyMode = mode;
    this.audio.init();
    this.audio.click();
    const text = mode === 'aggression'
      ? 'Allies: Aggression — hunt nearby enemies.'
      : mode === 'group'
        ? 'Allies: Group — stay close to you and guard.'
        : 'Allies: Flee — pull back from nearby enemies.';
    this.ui.toast(text, mode === 'flee' ? 'info' : 'good', 2.2);
    for (const a of this.allies) {
      if (!a.alive) continue;
      const p = a.group.position;
      this.fx.ring({ x: p.x, z: p.z }, {
        color: mode === 'group' ? 0x8ed081 : mode === 'flee' ? 0x8fd3ef : 0xffdf8a,
        from: 0.25, to: 1.6, duration: 0.35, opacity: 0.55,
      });
    }
  }

  onPauseKey() {
    if (this.state === 'playing') this.pause();
    else if (this.state === 'paused') this.resume();
  }

  onPointerUnlock() {
    // Esc released the pointer while playing — show the pause overlay.
    if (this.state === 'playing' && !this.cutscene) this.pause();
  }

  // Whenever a clickable overlay appears (reward, defeat, victory, pause,
  // loadout, title), make sure the cursor is free and no mouse button/drag
  // state from gameplay is left hanging.
  releaseInputCapture() {
    const input = this.input;
    if (input) input.exitLock();
    if (!input) return;
    input.leftDown = false;
    input.dragging = false;
    input.attackQueued = false;
    input.abilityQueued = false;
    input.mouseDX = 0;
    input.mouseDY = 0;
    input.wheel = 0;
  }

  pause() {
    if (this.state !== 'playing' || this.cutscene) return;
    this.state = 'paused';
    this.input.enabled = false;
    this.releaseInputCapture();
    this.ui.updateChannelPrompt(null, this.player);
    this.ui.showPause();
  }

  resume() {
    if (this.state !== 'paused') return;
    this.audio.init();
    this.audio.click();
    this.state = 'playing';
    this.input.enabled = true;
    this.ui.hidePause();
    // Re-capture the mouse for gameplay (called from the Resume click/key).
    this.input.requestLock();
  }

  returnToMenu() {
    this.audio.init();
    this.audio.click();
    this.state = 'title';
    this.releaseInputCapture();
    this.dayEnding = false;
    this.pendingNight = 0;
    this.cutscene = null;
    this.activeBoss = null;
    this.cameraReturn = 0;
    this.marketOffers = [];
    this.pendingReward = null;
    this.hasteTimer = 0;
    this.ui.hideCutscene();
    this.ui.hideBossBar();
    this.audio.duckMusic(1);
    this.input.enabled = false;
    this.input.endFrame();
    this.ui.updateChannelPrompt(null, this.player);
    this.clearWorldEntities();
    this.fx.reset();
    this.ui.resetRunUi();
    this.ui.hideAllOverlays();
    this.ui.showHud(false);

    this.player.reset();
    this.player.group.position.set(0, 0, 1.4);
    this.player.facing = 0.35;
    this.player.group.rotation.y = this.player.facing;
    this.world.setPalette('dusk', true);

    this.cameraYaw = 0;
    this.cameraPitch = 0.42;
    this.cameraDist = 9.6;
    this.titleYaw = 0.45;
    this.cinematicYaw = 0;
    this.cameraTarget.set(0, 1.35, 1.5);
    this.ui.showStart();
    this.updateCamera(0, 'title', true);
  }

  // ======================================================================
  // Run / day lifecycle
  // ======================================================================

  clearWorldEntities() {
    for (const e of this.enemies) e.dispose();
    for (const w of this.wildAnimals) w.dispose();
    for (const a of this.allies) a.dispose();
    for (const r of this.rabbits) r.dispose();
    for (const b of this.birds) b.dispose();
    for (const p of this.projectiles) p.dispose();
    for (const w of this.bambooWalls) w.dispose();
    for (const p of this.pickups) p.dispose();
    this.enemies = [];
    this.wildAnimals = [];
    this.allies = [];
    this.rabbits = [];
    this.birds = [];
    this.projectiles = [];
    this.bambooWalls = [];
    this.bambooZones = [];
    this.pickups = [];
  }

  startRun() {
    this.audio.init();
    this.audio.startAmbient();
    this.audio.startMusic();
    this.ui.resetRunUi();
    this.ui.hideAllOverlays();
    this.fx.reset();
    this.clearWorldEntities();

    this.day = 1;
    this.maxDays = MAX_DAYS;
    this.unlockedForms = [...DEFAULT_FORMS];
    this.selectedForms = [...DEFAULT_FORMS];
    this.factions = this._makeFactions();
    this.nextFactionId = 1;
    this.roster = [];
    this.allyBuff = 0;
    this.allyMode = 'aggression';
    this.allyNameIndex = 0;
    this.nextRosterId = 1;
    this.rewardsTaken = [];
    this.pendingReward = null;
    this.marketOffers = [];
    this.hasteTimer = 0;
    this._howlToastAt = -99;
    this.lastSurvivorNotes = [];
    this.stats = { kills: 0, zombiesKilled: 0, huntersKilled: 0, saved: 0, days: 0, combos: 0, dna: 0 };
    this.dayEnding = false;
    this.dawnTimer = 0;
    this.dawnRecovery = 0;
    this.pendingNight = 0;
    this.nightDirector = null;
    this.groanTimer = 3;
    this.hunterTimer = 5;
    this._harpoonToastAt = -999;
    this.activeBoss = null;
    this.cutscene = null;
    this.cameraReturn = 0;
    this.heartbeatTimer = 0.3;
    this.ui.hideCutscene();
    this.ui.hideBossBar();
    this.audio.duckMusic(1);

    this.player.reset();
    this.player.hp = this.player.maxHp;
    this.player.setActiveForms(this.selectedForms);

    this.cameraYaw = 0;
    this.cameraPitch = 0.42;
    this.cameraDist = 9.6;
    this.cameraTarget.set(this.player.group.position.x, 1.35, this.player.group.position.z);

    this.input.enabled = false;
    this.state = 'loadout';
    this.ui.setMuted(this.muted);
    this.ui.showHud(false);
    if (this.unlockedForms.length > 3) {
      this.showLoadoutFor(1);
      this.updateCamera(0, 'follow', true);
    } else {
      // Only the three starting forms — there is nothing to choose, so skip
      // the loadout screen until a fourth form (Panda or Sloth) is unlocked.
      this.selectedForms = [...DEFAULT_FORMS];
      this.player.setActiveForms(this.selectedForms);
      this.beginNight(1);
    }
  }

  showLoadoutFor(day) {
    this.pendingNextDay = day;
    this.state = 'loadout';
    this.input.enabled = false;
    this.releaseInputCapture();
    this.ui.updateChannelPrompt(null, this.player);
    this.ui.showHud(false);
    this.ui.hideAllOverlays();
    this.ui.showLoadout(day, this);
    this.cinematicYaw = this.cameraYaw;
  }

  confirmLoadout(forms) {
    if (this.state !== 'loadout') return;
    const unique = [];
    for (const id of forms || []) {
      if (this.unlockedForms.includes(id) && FORMS[id] && !unique.includes(id)) unique.push(id);
    }
    if (unique.length !== 3) return;
    this.selectedForms = unique;
    this.player.setActiveForms(unique);
    this.beginNight(this.pendingNextDay || 1);
  }

  beginNight(day) {
    this.player.setActiveForms(this.selectedForms);
    this.ui.setActiveForms(this.selectedForms);
    this.ui.hideAllOverlays();
    this.ui.showHud(true);
    this.audio.init();
    this.audio.startAmbient();
    this.input.enabled = true;
    this.state = 'playing';
    // Called from a button click (Enter the Forest / Enter the Night /
    // Continue), so pointer lock is allowed to engage for gameplay.
    this.input.requestLock();
    this.startDay(day);
  }

  startDay(day) {
    this.day = day;
    this.dayEnding = false;
    this.dawnTimer = 0;
    this.dawnRecovery = 0;
    this.pendingNight = DUSK_DURATION;
    this.phaseLabel = 'Dusk';
    this.cutscene = null;
    this.activeBoss = null;
    this.cameraReturn = 0;
    this.heartbeatTimer = 0.3;
    this.hasteTimer = 0;
    this.cameraYaw = this.player.facing + Math.PI;
    this.ui.hideCutscene();
    this.ui.hideBossBar();
    this.audio.duckMusic(1);
    this.nightDirector = new NightDirector(this, day);
    this.world.setPalette('dusk', true);

    this.clearWorldEntities();

    // prep roster
    for (const entry of this.roster) {
      entry.downedToday = false;
      entry.entity = null;
      entry.spawnedToday = false;
    }

    // reset faction harpoon locks & last night's survivor counters
    for (const id of ['zombie', 'hunter']) {
      this.factions[id].harpoonLockUntil = 0;
    }

    const pp = this.player.group.position;

    // old allies return to fight
    let allyIdx = 0;
    for (const entry of this.roster) {
      if (entry.joinDay > day) continue;
      const a = (allyIdx / Math.max(1, this.roster.length)) * TAU + 0.6;
      const rr = 2.6 + (allyIdx % 3) * 0.8;
      let x = pp.x + Math.cos(a) * rr;
      let z = pp.z + Math.sin(a) * rr;
      const cr = Math.hypot(x, z);
      if (cr > TERRITORY_RADIUS - 1) {
        x *= (TERRITORY_RADIUS - 1) / cr;
        z *= (TERRITORY_RADIUS - 1) / cr;
      }
      const ally = new Ally(this, entry, x, z);
      entry.entity = ally;
      entry.spawnedToday = true;
      this.allies.push(ally);
      if (entry.joinDay === day) {
        this.ui.toast(`${entry.name} the ${ANIMALS[entry.species].name} answered your call.`, 'gold', 3.6);
        this.fx.ring({ x, z }, { color: 0xf6d47a, from: 0.3, to: 2.2, duration: 0.6, opacity: 0.7 });
      }
      allyIdx++;
    }

    // wild animals for the day
    const speciesList = dailyWildAnimals(day);
    for (const species of speciesList) {
      const pos = this._findWildSpawn();
      const animal = new WildAnimal(this, species, pos.x, pos.z);
      this.wildAnimals.push(animal);
      this.fx.ring({ x: pos.x, z: pos.z }, { color: 0x9ed58c, from: 0.3, to: 1.8, duration: 0.7, opacity: 0.4 });
    }

    // ambient life
    for (let i = 0; i < 3; i++) {
      const p = this._findOpenSpot(8, 27, 4);
      this.rabbits.push(new Rabbit(this, p.x, p.z));
    }
    for (let i = 0; i < 5; i++) {
      const a = Math.random() * TAU;
      const r = rand(2, 13);
      this.birds.push(new Bird(this, Math.cos(a) * r, Math.sin(a) * r));
    }

    this.player.prepareForNight();
    this.groanTimer = rand(2.5, 4);
    this.hunterTimer = rand(4, 7);
    this._harpoonToastAt = -999;

    this.ui.hideBanner();
    this.ui.banner(
      `Night ${day} of ${this.maxDays}`,
      DAY_TITLES[clamp(day - 1, 0, DAY_TITLES.length - 1)],
      'Survive until dawn — the infected and the hunters both want this territory.',
      3.2,
    );
    this.audio.dayStart();
    this._updateFactionDoctrines(day);
    this.updateCamera(0, 'follow', true);
  }

  _updateFactionDoctrines(day) {
    const newly = [];
    const locked = ['zombie', 'hunter'].filter((id) => !this.factions[id].harpoonUnlocked);
    if (day >= HARPOON_SECOND_DAY) {
      for (const id of locked) {
        this.factions[id].harpoonUnlocked = true;
        newly.push(id);
      }
    } else if (day >= HARPOON_FIRST_DAY && locked.length === 2) {
      const chosen = Math.random() < 0.5 ? 'zombie' : 'hunter';
      this.factions[chosen].harpoonUnlocked = true;
      newly.push(chosen);
    }
    for (const id of newly) {
      const msg = id === 'hunter'
        ? 'The hunters have rigged harpoons — they can reel you back into range!'
        : 'The infected have grown bone harpoons — they can drag you toward the horde!';
      this.ui.toast(msg, 'danger', 5.0);
    }
  }

  _findOpenSpot(minR, maxR, minFromPlayer = 5) {
    const pp = this.player.group.position;
    for (let attempt = 0; attempt < 40; attempt++) {
      const a = Math.random() * TAU;
      const r = rand(minR, maxR);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (dist2D(x, z, pp.x, pp.z) < minFromPlayer) continue;
      let ok = true;
      for (const c of this.world.colliders) {
        if (dist2D(x, z, c.x, c.z) < c.r + 1.0) { ok = false; break; }
      }
      if (ok) return { x, z };
    }
    return { x: rand(-maxR, maxR), z: rand(-maxR, maxR) };
  }

  _findWildSpawn() {
    const pp = this.player.group.position;
    for (let attempt = 0; attempt < 60; attempt++) {
      const a = Math.random() * TAU;
      const r = rand(11, 24);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (dist2D(x, z, pp.x, pp.z) < 8) continue;
      let ok = true;
      for (const w of this.wildAnimals) {
        if (dist2D(x, z, w.x, w.z) < 6) { ok = false; break; }
      }
      if (!ok) continue;
      for (const c of this.world.colliders) {
        if (dist2D(x, z, c.x, c.z) < c.r + 1.2) { ok = false; break; }
      }
      if (ok) return { x, z };
    }
    return { x: rand(-16, 16), z: rand(-16, 16) };
  }

  // ======================================================================
  // Spawning & entity events
  // ======================================================================

  spawnEnemyAt(faction, type, x, z, opts = {}) {
    const EnemyClass = faction === 'hunter' ? Hunter : Zombie;
    const enemy = new EnemyClass(this, type, x, z, { day: this.day, ...opts });
    this.enemies.push(enemy);
    if (enemy.isBoss) this.activeBoss = enemy;
    const isHunter = faction === 'hunter';
    const c1 = isHunter ? 0xffc06a : 0x8fbf6a;
    const c2 = isHunter ? 0xd98a55 : 0x7a4a8f;
    this.fx.burst(
      { x, y: 1.0, z },
      { count: 10, color: c1, color2: c2, speed: 2.8, life: 0.6, size: 0.3, gravity: 0.5, up: 0.9, radius: 0.5 },
    );
    this.fx.ring({ x, y: 0, z }, { color: isHunter ? 0xffb45a : 0x88aa66, from: 0.3, to: 1.9, duration: 0.5, opacity: 0.45 });
    return enemy;
  }

  spawnEnemy(faction, type, opts = {}) {
    const pp = this.player.group.position;
    let bestX = 0;
    let bestZ = 0;
    let bestD = -1;
    for (let k = 0; k < 8; k++) {
      const a = Math.random() * TAU;
      const r = rand(29.6, 30.8);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const d = dist2D(x, z, pp.x, pp.z);
      if (d > bestD) { bestD = d; bestX = x; bestZ = z; }
      if (d > 21) break;
    }
    return this.spawnEnemyAt(faction, type, bestX, bestZ, opts);
  }

  spawnZombie(type, opts = {}) {
    return this.spawnEnemy('zombie', type, opts);
  }

  onEnemyKilled(enemy) {
    this.stats.kills++;
    if (enemy.faction === 'hunter') this.stats.huntersKilled++;
    else this.stats.zombiesKilled++;
    if (enemy.isBoss) this.onBossDefeated(enemy);
    if (enemy.isMinion) {
      this.ui.toast("The Marshal's Executioner is slain!", 'good', 2.8);
    }

    if (enemy.dna) {
      const info = DNA_DROP_INFO[enemy.dna];
      if (info && !this.unlockedForms.includes(info.formId)) {
        const already = this.pickups.some((p) => p.alive && p.dna === enemy.dna);
        if (!already) {
          const p = enemy.group.position;
          this.pickups.push(new DnaPickup(this, enemy.dna, p.x, p.z));
          this.fx.flashLight({ x: p.x, z: p.z }, info.color, 10, 0.5);
          this.ui.toast(`A ${info.name} sample dropped — walk over to collect it!`, 'gold', 4.2);
        }
      }
    }
  }

  collectDna(pickup) {
    if (!pickup.alive) return;
    pickup.alive = false;
    const info = DNA_DROP_INFO[pickup.dna];
    if (!info) return;
    if (this.unlockedForms.includes(info.formId)) {
      this.player.healQuiet(12);
      this.ui.toast(`${info.name} already studied — health restored.`, 'info', 2.4);
      return;
    }
    const form = FORMS[info.formId];
    this.unlockedForms.push(info.formId);
    this.stats.dna = (this.stats.dna || 0) + 1;
    const p = { x: pickup.x, z: pickup.z };
    this.fx.ring(p, { color: info.color, from: 0.4, to: 4.4, duration: 0.7, opacity: 0.95 });
    this.fx.ring(p, { color: form.glow, from: 0.2, to: 2.6, duration: 0.5, opacity: 0.8 });
    this.fx.burst(
      { x: p.x, y: 1.2, z: p.z },
      { count: 34, color: info.color, color2: form.glow, speed: 5.2, life: 1.0, size: 0.32, gravity: 0.4, up: 1.8, radius: 0.7 },
    );
    this.fx.flashLight(p, form.glow, 12, 0.6);
    this.fx.shake(0.3);
    this.audio.unlock();
    this.player.healQuiet(15);
    this.ui.clearToasts();
    this.ui.toast(`${info.name} recovered — ${form.name} form unlocked! Pick it in the next loadout.`, 'gold', 5.2);
    this.ui.banner(
      'DNA recovered',
      `${form.name} unlocked`,
      `${form.title} — choose ${form.name} at the next night's loadout.`,
      4.4,
      true,
    );
  }

  onAllyDowned(ally) {
    const entry = ally.entry;
    if (entry) {
      entry.downedToday = true;
      entry.entity = null;
    }
    const p = ally.group.position;
    this.fx.burst(
      { x: p.x, y: 1.0, z: p.z },
      { count: 14, color: 0xf6d47a, color2: 0xffffff, speed: 3.2, life: 0.65, size: 0.28, gravity: 0.4, up: 1.2, radius: 0.5 },
    );
    this.ui.toast(`${ally.name} the ${ANIMALS[ally.species].name} fell back — returns at dawn.`, 'info', 3.2);
  }

  addRosterEntry(species, joinDay, trust = 1) {
    const base = ALLY_NAMES[this.allyNameIndex % ALLY_NAMES.length];
    const suffix = this.allyNameIndex >= ALLY_NAMES.length ? ` ${Math.floor(this.allyNameIndex / ALLY_NAMES.length) + 1}` : '';
    this.allyNameIndex++;
    const entry = {
      id: this.nextRosterId++,
      species,
      name: base + suffix,
      trust,
      joinDay,
      downedToday: false,
      spawnedToday: false,
      entity: null,
    };
    this.roster.push(entry);
    return entry;
  }

  infectAnimal(animal) {
    if (!animal.alive || animal.saved) return;
    const x = animal.x;
    const z = animal.z;
    const def = animal.def;
    animal.alive = false;
    animal.targetable = false;
    const idx = this.wildAnimals.indexOf(animal);
    if (idx >= 0) this.wildAnimals.splice(idx, 1);
    animal.dispose();
    this.spawnEnemyAt('zombie', def.zombieType, x, z, { fromAnimal: true });

    this.fx.ring({ x, z }, { color: 0xcf6dff, from: 0.4, to: 3.4, duration: 0.6, opacity: 0.85 });
    this.fx.burst(
      { x, y: 1.15, z },
      { count: 28, color: 0xcf6dff, color2: 0x7a1f3a, speed: 5.2, life: 0.85, size: 0.34, gravity: -1.5, up: 1.3, radius: 0.6 },
    );
    this.fx.flashLight({ x, z }, 0xc65b9f, 9, 0.45);
    this.fx.shake(0.3);
    this.audio.infect();
    this.ui.toast(`A ${def.name.toLowerCase()} has turned — it fights for the horde now!`, 'danger', 4.2);
  }

  poachAnimal(animal, hunter) {
    if (!animal.alive || animal.saved) return;
    const x = animal.x;
    const z = animal.z;
    const def = animal.def;
    animal.alive = false;
    animal.targetable = false;
    const idx = this.wildAnimals.indexOf(animal);
    if (idx >= 0) this.wildAnimals.splice(idx, 1);
    animal.dispose();

    let fatNow = 0;
    if (hunter && hunter.alive && hunter.faction === 'hunter') {
      hunter.fat = Math.min(HUNTER_FAT_MAX, (hunter.fat || 0) + 1);
      fatNow = hunter.fat;
    }

    this.fx.ring({ x, z }, { color: 0xff9a5a, from: 0.4, to: 3.0, duration: 0.55, opacity: 0.85 });
    this.fx.burst(
      { x, y: 1.0, z },
      { count: 22, color: 0xff9a5a, color2: 0xffe0b0, speed: 4.2, life: 0.75, size: 0.3, gravity: -2, up: 1.2, radius: 0.55 },
    );
    this.fx.flashLight({ x, z }, 0xff9a5a, 7, 0.4);
    this.fx.shake(0.2);
    this.audio.hit();
    const who = hunter && hunter.name ? `A ${hunter.name}` : 'A hunter';
    const prey = def.name.toLowerCase();
    const article = /^[aeiou]/.test(prey) ? 'an' : 'a';
    const fatNote = fatNow > 0
      ? `${who} poached ${article} ${prey} and will return well-fed tomorrow.`
      : `${who} poached ${article} ${prey}!`;
    this.ui.toast(fatNote, 'danger', 3.8);
  }

  infectRabbit(rabbit) {
    if (!rabbit.alive) return;
    const x = rabbit.x;
    const z = rabbit.z;
    rabbit.alive = false;
    rabbit.targetable = false;
    const idx = this.rabbits.indexOf(rabbit);
    if (idx >= 0) this.rabbits.splice(idx, 1);
    rabbit.dispose();

    this.spawnEnemyAt('zombie', 'z_rabbit', x, z, { fromAnimal: true });
    this.fx.burst(
      { x, y: 0.5, z },
      { count: 14, color: 0xcf6dff, color2: 0xff8a6a, speed: 3.4, life: 0.6, size: 0.26, gravity: -1, up: 1.0, radius: 0.3 },
    );
    this.audio.infect();
    this.ui.toast('A rabbit has turned! The infection spreads fast.', 'danger', 2.8);
  }

  saveAnimal(animal, { auto = false } = {}) {
    if (!animal.alive || animal.saved) return;
    animal.saved = true;
    animal.alive = false;
    animal.targetable = false;
    const x = animal.x;
    const z = animal.z;
    const { species } = animal;
    const { name } = animal;
    const idx = this.wildAnimals.indexOf(animal);
    if (idx >= 0) this.wildAnimals.splice(idx, 1);
    animal.dispose();

    this.fx.ring({ x, z }, { color: 0xf6d47a, from: 0.4, to: 4.2, duration: 0.7, opacity: 0.9 });
    this.fx.burst(
      { x, y: 1.2, z },
      { count: 28, color: 0xf6d47a, color2: 0xfff6d8, speed: 4.6, life: 0.95, size: 0.3, gravity: 0.5, up: 1.7, radius: 0.6 },
    );
    this.fx.flashLight({ x, z }, 0xf6d47a, 7, 0.5);
    this.audio.save();

    this.addRosterEntry(species, this.day + 1, 1);
    this.stats.saved++;

    if (auto) {
      this.ui.toast(`${name} the ${ANIMALS[species].name} survived the night — joins you tomorrow.`, 'gold', 4.0);
    } else {
      this.ui.toast(
        `${name} the ${ANIMALS[species].name} trusts you — joins your defence tomorrow!`,
        'gold',
        4.2,
      );
    }
  }

  getAllyFollowPoint(ally) {
    const i = Math.max(0, this.allies.indexOf(ally));
    const count = Math.max(1, this.allies.length);
    const p = this.player.group.position;
    const base = this.allyMode === 'group' ? 2.7 : this.allyMode === 'flee' ? 4.3 : 3.5;
    // Spread into staggered orbits as the pack grows so everyone has room.
    const radius = base
      + Math.min(2.8, Math.max(0, count - 4) * 0.42)
      + (i % 2) * 0.55;
    const a = (i / count) * TAU + Math.PI * 0.5 + (i % 3) * 0.14;
    return {
      x: clamp(p.x + Math.cos(a) * radius, -TERRITORY_RADIUS + 1, TERRITORY_RADIUS - 1),
      z: clamp(p.z + Math.sin(a) * radius, -TERRITORY_RADIUS + 1, TERRITORY_RADIUS - 1),
    };
  }

  // ======================================================================
  // Ally abilities (triggered by landing hits)
  // ======================================================================

  getHasteMult() {
    return this.hasteTimer > 0 ? this.hasteMult : 1;
  }

  fireFrostShard(origin, facing, damage, freezeDuration) {
    const dirX = Math.sin(facing);
    const dirZ = Math.cos(facing);
    const sx = origin.x + dirX * 1.1;
    const sz = origin.z + dirZ * 1.1;
    this.projectiles.push(new Projectile(this, {
      owner: this.player,
      x: sx,
      y: 1.05,
      z: sz,
      dirX,
      dirZ,
      speed: 23,
      damage,
      color: 0x9fe8ff,
      freeze: freezeDuration,
      pierce: true,
      life: 0.9,
      coneRadius: 1.85,
      shard: true,
      radius: 0.55,
      scale: 1.35,
    }));
    this.fx.ring({ x: sx, z: sz }, { color: 0x9fe8ff, from: 0.25, to: 2.2, duration: 0.28, opacity: 0.55 });
    this.fx.burst(
      { x: sx, y: 1.05, z: sz },
      { count: 10, color: 0x9fe8ff, color2: 0xffffff, speed: 3.2, life: 0.36, size: 0.3, gravity: -0.4, up: 0.5, radius: 0.3 },
    );
    this.audio.frostBolt();
  }

  fireBambooShard(origin, facing, damage, stunDuration) {
    const dirX = Math.sin(facing);
    const dirZ = Math.cos(facing);
    const sx = origin.x + dirX * 1.1;
    const sz = origin.z + dirZ * 1.1;
    this.projectiles.push(new Projectile(this, {
      owner: this.player,
      x: sx,
      y: 1.05,
      z: sz,
      dirX,
      dirZ,
      speed: 21,
      damage,
      color: 0xa8e08a,
      stun: stunDuration,
      pierce: true,
      life: 0.9,
      coneRadius: 1.7,
      shard: true,
      shardType: 'bamboo',
      radius: 0.55,
      scale: 1.3,
    }));
    this.fx.ring({ x: sx, z: sz }, { color: 0xa8e08a, from: 0.25, to: 2.0, duration: 0.28, opacity: 0.55 });
    this.fx.burst(
      { x: sx, y: 1.05, z: sz },
      { count: 10, color: 0xa8e08a, color2: 0xf0ede4, speed: 3.2, life: 0.36, size: 0.3, gravity: 0.2, up: 0.5, radius: 0.3 },
    );
    this.audio.bamboo();
  }

  triggerWolfHowl(ally) {
    this.hasteTimer = Math.max(this.hasteTimer, 4.5);
    this.hasteMult = 1.28;
    const ap = ally.group.position;
    const pp = this.player.group.position;
    this.fx.ring({ x: ap.x, z: ap.z }, { color: 0xffe08a, from: 0.4, to: 3.6, duration: 0.5, opacity: 0.85 });
    this.fx.ring({ x: pp.x, z: pp.z }, { color: 0xffe08a, from: 0.35, to: 3.2, duration: 0.55, opacity: 0.7 });
    this.fx.burst(
      { x: ap.x, y: ally.height * 0.8, z: ap.z },
      { count: 18, color: 0xffe08a, color2: 0xfff6d8, speed: 3.4, life: 0.6, size: 0.26, gravity: -0.4, up: 1.0, radius: 0.5 },
    );
    this.fx.damageText({ x: ap.x, y: ally.height + 0.55, z: ap.z }, 'HOWL!', 'crit', true);
    this.audio.wolfHowl();
    if (this.time - (this._howlToastAt ?? -99) > 4) {
      this._howlToastAt = this.time;
      this.ui.toast('Wolf howl — you and all allies strike 28% faster!', 'gold', 2.4);
    }
  }

  triggerBoarDash(ally, target) {
    const pos = ally.group.position;
    let tx = target?.group?.position?.x ?? null;
    let tz = target?.group?.position?.z ?? null;
    if (tx === null || tz === null) {
      let best = null;
      let bestD = 12;
      for (const e of this.enemies) {
        if (!e.alive) continue;
        const d = dist2D(pos.x, pos.z, e.x, e.z);
        if (d < bestD) { bestD = d; best = e; }
      }
      if (best) { tx = best.x; tz = best.z; }
    }
    let dx = tx === null ? Math.sin(ally.yaw) : tx - pos.x;
    let dz = tz === null ? Math.cos(ally.yaw) : tz - pos.z;
    let dist = Math.hypot(dx, dz);
    if (dist < 0.05) { dx = Math.sin(ally.yaw); dz = Math.cos(ally.yaw); dist = 1; }
    const nx = dx / dist;
    const nz = dz / dist;
    const travel = Math.min(7.5, Math.max(3.4, dist + 1.6));
    let toX = pos.x + nx * travel;
    let toZ = pos.z + nz * travel;
    const rr = Math.hypot(toX, toZ);
    const lim = TERRITORY_RADIUS - 1.5;
    if (rr > lim) { toX *= lim / rr; toZ *= lim / rr; }
    ally.dash = {
      t: 0,
      dur: Math.min(0.44, Math.max(0.22, travel / 22)),
      fromX: pos.x,
      fromZ: pos.z,
      toX,
      toZ,
      yaw: Math.atan2(nx, nz),
      damage: ally.damage * 1.35,
      hit: new Set(),
      trailTimer: 0,
    };
    ally.yaw = ally.dash.yaw;
    ally.attackAnimDur = 0.34;
    ally.attackAnim = 0.34;
    this.fx.ring({ x: pos.x, z: pos.z }, { color: 0xffcf8a, from: 0.35, to: 2.0, duration: 0.3, opacity: 0.85 });
    this.fx.burst(
      { x: pos.x, y: ally.height * 0.5, z: pos.z },
      { count: 12, color: 0xffcf8a, color2: 0xd9a05c, speed: 2.8, life: 0.45, size: 0.24, gravity: -1.2, up: 0.5, radius: 0.35 },
    );
    this.fx.damageText({ x: pos.x, y: ally.height + 0.45, z: pos.z }, 'DASH!', 'crit');
    this.audio.boarDash();
  }

  triggerElkSweep(ally, target) {
    const cx = target && target.alive ? target.x : ally.x;
    const cz = target && target.alive ? target.z : ally.z;
    this.fx.ring({ x: cx, z: cz }, { color: 0xffe0b0, from: 0.4, to: 3.1, duration: 0.4, opacity: 0.85 });
    this.fx.ring({ x: cx, z: cz }, { color: 0xffffff, from: 0.2, to: 1.8, duration: 0.32, opacity: 0.6 });
    this.fx.burst(
      { x: cx, y: 0.7, z: cz },
      { count: 20, color: 0xffe0b0, color2: 0xd9b07a, speed: 4.6, life: 0.5, size: 0.28, gravity: -1.2, up: 0.9, radius: 0.6 },
    );
    this.fx.shake(0.18);
    this.fx.damageText({ x: cx, y: 2.0, z: cz }, 'SWEEP!', 'crit');
    this.audio.elkSweep();
    for (const e of [...this.enemies]) {
      if (!e.alive) continue;
      const d = dist2D(cx, cz, e.x, e.z);
      if (d > 2.9 + (e.radius || 0.5)) continue;
      const dx = e.x - cx;
      const dz = e.z - cz;
      const dl = Math.hypot(dx, dz) || 1;
      e.takeDamage(ally.damage * 0.9, { knockback: 2.3, stun: 0.65, dirX: dx / dl, dirZ: dz / dl });
    }
  }

  // ======================================================================
  // Zombie Boss: The Harebinder
  // ======================================================================

  spawnBoss(type, faction = 'zombie') {
    const pp = this.player.group.position;
    let bestX = 0;
    let bestZ = 0;
    let bestD = -1;
    for (let k = 0; k < 12; k++) {
      const a = Math.random() * TAU;
      const r = rand(23, 27);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const d = dist2D(x, z, pp.x, pp.z);
      if (d > bestD) { bestD = d; bestX = x; bestZ = z; }
      if (d > 19) break;
    }
    const boss = this.spawnEnemyAt(faction, type, bestX, bestZ, { day: this.day });
    if (boss.def && boss.def.minionType) {
      const a = Math.atan2(pp.x - bestX, pp.z - bestZ) + 0.85;
      let mx = bestX + Math.sin(a) * 2.7;
      let mz = bestZ + Math.cos(a) * 2.7;
      const mr = Math.hypot(mx, mz);
      const lim = TERRITORY_RADIUS - 2.2;
      if (mr > lim) { mx *= lim / mr; mz *= lim / mr; }
      const minion = this.spawnEnemyAt('hunter', boss.def.minionType, mx, mz, { day: this.day });
      minion.spawnT = 1;
      minion.group.scale.setScalar(1);
      minion.bossOwner = boss;
      minion.yaw = Math.atan2(pp.x - mx, pp.z - mz);
      minion.group.rotation.y = minion.yaw;
      boss.minion = minion;
    }
    this.startBossCutscene(boss);
    return boss;
  }

  startBossCutscene(boss) {
    if (!boss || this.cutscene) return;
    if (boss.faction === 'hunter') {
      this.startHunterBossCutscene(boss);
      return;
    }
    const p = boss.group.position;
    const pp = this.player.group.position;
    const toPlayer = Math.atan2(pp.x - p.x, pp.z - p.z);
    const angle = (Math.abs(pp.x - p.x) + Math.abs(pp.z - p.z) < 0.5)
      ? Math.random() * TAU
      : toPlayer + 0.4;

    // Compel every live rabbit toward a staged spot in front of the boss so
    // the camera can show them being drawn in and transformed.
    const dirX = Math.sin(angle);
    const dirZ = Math.cos(angle);
    const rightX = Math.cos(angle);
    const rightZ = -Math.sin(angle);
    const liveRabbits = this.rabbits.filter((r) => r.alive);
    const sideSlots = [-2.55, 2.45, -1.3, 1.35, -3.3, 3.1];
    const frontSlots = [2.1, 2.2, 3.15, 3.1, 1.35, 1.3];
    const stages = liveRabbits.map((r, i) => {
      const side = sideSlots[i % sideSlots.length] * (i >= sideSlots.length ? 1.2 : 1);
      const front = frontSlots[i % frontSlots.length];
      let x = p.x + dirX * front + rightX * side;
      let z = p.z + dirZ * front + rightZ * side;
      const rr = Math.hypot(x, z);
      if (rr > 29.2) { x *= 29.2 / rr; z *= 29.2 / rr; }
      return { x, z };
    });

    this.cutscene = {
      t: 0,
      dur: 4.6,
      boss,
      angle,
      shriekAt: 2.0,
      shrieked: false,
      actionShown: false,
      converted: 0,
      rabbits: liveRabbits,
      rabbitFrom: liveRabbits.map((r) => ({ x: r.x, z: r.z })),
      stages,
      spawnedHares: [],
      fxTimer: 0,
      camStart: this.camera.position.clone(),
      focus: new THREE.Vector3(p.x, (boss.height || 4) * 0.58, p.z),
    };
    this.activeBoss = boss;
    boss.attackTimer = 2.0;
    boss.yaw = Math.atan2(pp.x - p.x, pp.z - p.z);
    boss.group.rotation.y = boss.yaw;
    this.input.enabled = false;
    this.input.endFrame();
    this.ui.updateChannelPrompt(null, this.player);
    this.ui.showCutscene({
      kicker: `Night ${this.day} · Zombie Boss`,
      title: boss.def.bossName || 'The Harebinder',
      sub: boss.def.bossTitle || 'Shepherd of the Warren',
    });
    this.audio.bossEntry();
    this.audio.duckMusic(0.22);
    this.fx.shake(0.25);
    const height = boss.height || 4;
    this.fx.burst(
      { x: p.x, y: height * 0.4, z: p.z },
      { count: 28, color: 0xa8ff6b, color2: 0xcf6dff, speed: 4.5, life: 0.9, size: 0.34, gravity: 0.4, up: 1.4, radius: 1.2 },
    );
  }

  updateBossCutscene(dt) {
    const c = this.cutscene;
    if (!c) return;
    if (c.kind === 'hunter') {
      this.updateHunterBossCutscene(dt);
      return;
    }
    c.t += dt;
    const boss = c.boss;
    const g = this;
    const p = boss.group.position;
    const height = boss.height || 4;
    const time = this.time;
    const dirX = Math.sin(c.angle);
    const dirZ = Math.cos(c.angle);

    this.world.update(dt, time);
    this.fx.update(dt, time);

    // Dramatic rise from the ground.
    if (boss.spawnT < 1) {
      boss.spawnT = Math.min(1, boss.spawnT + dt / 0.8);
      boss.group.scale.setScalar(0.3 + 0.7 * easeOutCubic(boss.spawnT));
    }
    if (boss.attackAnim > 0) boss.attackAnim = Math.max(0, boss.attackAnim - dt);

    // Camera: hero close-up on the boss, then pulls back and lowers its gaze
    // to frame the staged rabbits / newly risen hares in front of him.
    const intro = easeOutCubic(clamp(c.t / 0.8, 0, 1));
    const drift = clamp(c.t / c.dur, 0, 1);
    // Pull back early enough that the gathered rabbits are in frame before
    // the shriek transforms them.
    const shift = smoothstep(clamp((c.t - (c.shriekAt - 0.95)) / 0.8, 0, 1));
    const angle = c.angle + drift * 0.22;
    const pitch = 0.13;
    const introDist = 7.4 - 1.0 * easeOutCubic(clamp(c.t / 1.7, 0, 1));
    const dist = lerp(introDist, 8.9, shift);
    const focusMainY = Math.max(2.1, height * 0.54);
    const targetX = p.x + Math.sin(angle) * Math.cos(pitch) * dist;
    const targetY = lerp(focusMainY, 1.5, shift) + Math.sin(pitch) * dist;
    const targetZ = p.z + Math.cos(angle) * Math.cos(pitch) * dist;
    this._desiredCam.set(targetX, Math.max(1.3, targetY), targetZ);
    this.camera.position.lerpVectors(c.camStart, this._desiredCam, intro);
    c.focus.x = damp(c.focus.x, p.x + dirX * 1.5 * shift, 8, dt);
    c.focus.y = damp(c.focus.y, lerp(focusMainY, 1.45, shift), 8, dt);
    c.focus.z = damp(c.focus.z, p.z + dirZ * 1.5 * shift, 8, dt);
    this.camera.lookAt(c.focus);
    this.fx.applyShake(this.camera);

    // Boss turns to face the camera for the reveal.
    const camYaw = Math.atan2(this.camera.position.x - p.x, this.camera.position.z - p.z);
    boss.yaw = dampAngle(boss.yaw, camYaw, 5, dt);
    boss.group.rotation.y = boss.yaw;

    const bossAttackP = boss.attackAnim > 0 ? 1 - boss.attackAnim / boss.attackAnimDur : -1;
    boss.model.update(dt, time, { moving: false, attackP: bossAttackP });

    if (!c.shrieked) {
      // Rabbits are lured in a hopping arc to their staging spots around the boss.
      const stageP = clamp((c.t - 0.25) / 1.45, 0, 1);
      const ease = smoothstep(stageP);
      c.fxTimer -= dt;
      const emitMote = c.fxTimer <= 0;
      if (emitMote) c.fxTimer = 0.09;
      for (let i = 0; i < c.rabbits.length; i++) {
        const r = c.rabbits[i];
        if (!r.alive) continue;
        const from = c.rabbitFrom[i];
        const stage = c.stages[i];
        r.group.position.x = lerp(from.x, stage.x, ease);
        r.group.position.z = lerp(from.z, stage.z, ease);
        r.group.position.y = 0;
        const faceBossYaw = Math.atan2(p.x - r.group.position.x, p.z - r.group.position.z);
        r.group.rotation.y = dampAngle(r.group.rotation.y, faceBossYaw, 7, dt);
        r.yaw = r.group.rotation.y;
        const hopping = stageP > 0.005 && stageP < 0.995;
        r.model.update(dt, time, { moving: hopping });
        if (emitMote) {
          this.fx.burst(
            { x: r.group.position.x + rand(-0.25, 0.25), y: rand(0.35, 0.9), z: r.group.position.z + rand(-0.25, 0.25) },
            { count: 1, color: 0xcf6dff, color2: 0xa8ff6b, speed: 1.5, speedMin: 0.2, life: 0.7, size: 0.2, gravity: 0.3, up: 0.6, radius: 0.15, drag: 0.9 },
          );
        }
      }

      // Fade the title card out so the transformation is clearly visible.
      if (!c.actionShown && c.t >= 1.55) {
        c.actionShown = true;
        this.ui.setCutsceneAction(true);
      }

      if (c.t >= c.shriekAt) {
        c.shrieked = true;
        const before = new Set(this.enemies.filter((e) => e.type === 'z_rabbit'));
        c.converted = boss.performWarrenShriek(this, { fromCutscene: true });
        c.spawnedHares = this.enemies.filter((e) => e.type === 'z_rabbit' && e.alive && !before.has(e));
        for (const r of c.rabbits) {
          if (r.alive) r.group.position.y = 0;
        }
      }
    } else {
      // Show the newly infected hares popping up, shaking off the old fur and
      // baring their teeth toward the camera.
      const elapsed = c.t - c.shriekAt;
      for (const h of c.spawnedHares) {
        if (!h.alive) continue;
        const pop = easeOutCubic(clamp(elapsed / 0.5, 0, 1));
        h.group.scale.setScalar(0.2 + 0.8 * pop);
        h.group.position.y = Math.sin(clamp(elapsed / 0.55, 0, 1) * Math.PI) * 0.45;
        h.spawnT = 1;
        const lookYaw = Math.atan2(this.camera.position.x - h.x, this.camera.position.z - h.z);
        h.yaw = dampAngle(h.yaw, lookYaw, 6, dt);
        h.group.rotation.y = h.yaw;
        let attackP = -1;
        if (elapsed > 0.28 && elapsed < 0.82) attackP = (elapsed - 0.28) / 0.54;
        h.model.update(dt, time, { moving: false, attackP });
      }
      if (elapsed < 0.9) {
        c.fxTimer -= dt;
        if (c.fxTimer <= 0) {
          c.fxTimer = 0.12;
          for (const h of c.spawnedHares) {
            if (!h.alive) continue;
            this.fx.burst(
              { x: h.x + rand(-0.3, 0.3), y: rand(0.1, 0.6), z: h.z + rand(-0.3, 0.3) },
              { count: 1, color: 0xa8ff6b, color2: 0xcf6dff, speed: 1.2, speedMin: 0.1, life: 0.65, size: 0.22, gravity: 0.4, up: 0.6, radius: 0.15, drag: 1 },
            );
          }
        }
      }
    }

    if (c.t >= c.dur) {
      const converted = c.converted || 0;
      for (const h of c.spawnedHares) {
        if (!h.alive) continue;
        h.group.scale.setScalar(1);
        h.group.position.y = 0;
        h.spawnT = 1;
      }
      this.ui.hideCutscene();
      this.cutscene = null;
      this.cameraReturn = 0.9;
      this.input.enabled = true;
      this.input.endFrame();
      // Brief grace window after the cinematic: clear any roots/pulls that
      // lingered from before the cutscene so the bear can move immediately.
      this.player.rootTimer = 0;
      this.player.harpoonPull = null;
      this.player.invuln = Math.max(this.player.invuln, 1.0);
      for (const e of this.enemies) {
        if (e.harpoonCast) e.harpoonCast = null;
      }
      this.audio.duckMusic(1);
      const extra = converted > 0
        ? ` ${converted} rabbit${converted === 1 ? '' : 's'} now serve the horde.`
        : '';
      this.ui.toast(
        `${boss.def.bossName || 'The Harebinder'} has entered the territory!${extra}`,
        'danger',
        4.4,
      );
    } else {
      this.input.endFrame();
    }
  }

  startHunterBossCutscene(boss) {
    const p = boss.group.position;
    const pp = this.player.group.position;
    const toPlayer = Math.atan2(pp.x - p.x, pp.z - p.z);
    const angle = (Math.abs(pp.x - p.x) + Math.abs(pp.z - p.z) < 0.5)
      ? Math.random() * TAU
      : toPlayer + 0.95;
    const faceYaw = Math.atan2(pp.x - p.x, pp.z - p.z);
    this.cutscene = {
      kind: 'hunter',
      t: 0,
      dur: 4.2,
      boss,
      angle,
      faceYaw,
      actionShown: false,
      spinStarted: false,
      fxTimer: 0,
      camStart: this.camera.position.clone(),
      focus: new THREE.Vector3(p.x, 2.3, p.z),
    };
    this.activeBoss = boss;
    boss.attackTimer = 2.2;
    boss.yaw = faceYaw;
    boss.group.rotation.y = boss.yaw;
    if (boss.minion && boss.minion.alive) {
      boss.minion.yaw = faceYaw;
      boss.minion.group.rotation.y = faceYaw;
    }
    this.input.enabled = false;
    this.input.endFrame();
    this.ui.updateChannelPrompt(null, this.player);
    this.ui.showCutscene({
      kicker: `Night ${this.day} · Hunter Boss`,
      title: boss.def.bossName || 'The Iron Marshal',
      sub: boss.def.bossTitle || 'Cavalry Commander',
    });
    this.audio.hunterBossEntry();
    this.audio.duckMusic(0.25);
    this.fx.shake(0.36);
    this.fx.ring({ x: p.x, z: p.z }, { color: 0xffc56a, from: 0.6, to: 7.5, duration: 0.9, opacity: 0.9 });
    this.fx.ring({ x: p.x, z: p.z }, { color: 0xff6a4a, from: 0.3, to: 4.2, duration: 0.65, opacity: 0.8 });
    this.fx.burst(
      { x: p.x, y: 2.4, z: p.z },
      { count: 38, color: 0xffd27a, color2: 0xffffff, speed: 7.2, speedMin: 1.0, life: 0.95, size: 0.34, gravity: -1.4, up: 1.7, radius: 1.0 },
    );
    this.fx.flashLight({ x: p.x, z: p.z }, 0xffc56a, 13, 0.65);
  }

  updateHunterBossCutscene(dt) {
    const c = this.cutscene;
    if (!c) return;
    c.t += dt;
    const boss = c.boss;
    const p = boss.group.position;
    const height = boss.height || 4;
    const time = this.time;

    this.world.update(dt, time);
    this.fx.update(dt, time);

    if (boss.spawnT < 1) {
      boss.spawnT = Math.min(1, boss.spawnT + dt / 0.78);
      boss.group.scale.setScalar(0.3 + 0.7 * easeOutCubic(boss.spawnT));
    }
    if (boss.attackAnim > 0) boss.attackAnim = Math.max(0, boss.attackAnim - dt);

    const intro = easeOutCubic(clamp(c.t / 0.85, 0, 1));
    const drift = clamp(c.t / c.dur, 0, 1);
    const pull = smoothstep(clamp((c.t - 1.45) / 0.95, 0, 1));
    const angle = c.angle + drift * 0.22;
    const pitch = 0.14;
    const introDist = 8.2;
    const dist = lerp(introDist, 11.8, pull);
    const focusMainY = Math.max(2.8, height * 0.62);
    const camX = p.x + Math.sin(angle) * Math.cos(pitch) * dist;
    const camZ = p.z + Math.cos(angle) * Math.cos(pitch) * dist;
    const camY = lerp(focusMainY, 2.25, pull) + Math.sin(pitch) * dist;
    this._desiredCam.set(camX, Math.max(1.5, camY), camZ);
    this.camera.position.lerpVectors(c.camStart, this._desiredCam, intro);
    c.focus.x = damp(c.focus.x, p.x, 8, dt);
    c.focus.y = damp(c.focus.y, lerp(focusMainY, 2.2, pull), 8, dt);
    c.focus.z = damp(c.focus.z, p.z, 8, dt);
    this.camera.lookAt(c.focus);
    this.fx.applyShake(this.camera);

    // Keep the horse angled slightly toward the camera so the white horse,
    // rider and long minigun read in a 3/4 cinematic profile.
    boss.yaw = dampAngle(boss.yaw, c.faceYaw + 0.14, 4.5, dt);
    boss.group.rotation.y = boss.yaw;

    const rear = Math.sin(clamp(c.t / 1.15, 0, 1) * Math.PI);
    const spin = c.t > 1.55 ? Math.min(1, (c.t - 1.55) / 0.5) : 0;
    const firingRev = c.t > 2.28 ? 0.75 + Math.abs(Math.sin(time * 26)) * 0.25 : 0;
    boss.model.update(dt, time, {
      moving: false,
      spin,
      recoil: firingRev,
      rearing: rear,
      aiming: spin > 0.1,
    });

    if (boss.minion && boss.minion.alive) {
      boss.minion.yaw = dampAngle(boss.minion.yaw, c.faceYaw + 0.2, 5, dt);
      boss.minion.group.rotation.y = boss.minion.yaw;
      boss.minion.model.update(dt, time, { moving: false });
    }

    if (!c.actionShown && c.t >= 1.55) {
      c.actionShown = true;
      this.ui.setCutsceneAction(true);
    }
    if (spin > 0 && !c.spinStarted) {
      c.spinStarted = true;
      this.audio.minigunSpin();
    }
    if (spin > 0.2) {
      c.fxTimer -= dt;
      if (c.fxTimer <= 0) {
        c.fxTimer = 0.07;
        const mz = boss._getMuzzleOrigin();
        this.fx.burst(
          { x: mz.x, y: mz.y, z: mz.z },
          { count: 3, color: 0xffd27a, color2: 0xffffff, speed: 3.8, life: 0.22, size: 0.24, gravity: 0, up: 0.2, radius: 0.08 },
        );
        if (!c.recoilSfx) {
          c.recoilSfx = true;
          this.audio.minigunShot();
        }
      }
    }

    if (c.t >= c.dur) {
      if (boss.minion && boss.minion.alive) {
        boss.minion.spawnT = 1;
        boss.minion.group.scale.setScalar(1);
      }
      this.ui.hideCutscene();
      this.cutscene = null;
      this.cameraReturn = 0.9;
      this.input.enabled = true;
      this.input.endFrame();
      this.player.rootTimer = 0;
      this.player.harpoonPull = null;
      this.player.invuln = Math.max(this.player.invuln, 1.0);
      for (const e of this.enemies) {
        if (e.harpoonCast) e.harpoonCast = null;
      }
      this.audio.duckMusic(1);
      const minionLine = boss.minion && boss.minion.alive
        ? ' His Executioner is hunting your allies!'
        : '';
      this.ui.toast(
        `${boss.def.bossName || 'The Iron Marshal'} rides into the territory!${minionLine}`,
        'danger',
        4.4,
      );
    } else {
      this.input.endFrame();
    }
  }

  convertAllRabbits(boss) {
    let count = 0;
    for (const r of [...this.rabbits]) {
      if (!r.alive) continue;
      const x = r.x;
      const z = r.z;
      r.alive = false;
      r.targetable = false;
      const idx = this.rabbits.indexOf(r);
      if (idx >= 0) this.rabbits.splice(idx, 1);
      r.dispose();
      this.spawnEnemyAt('zombie', 'z_rabbit', x, z, { fromAnimal: true });
      this.fx.ring({ x, z }, { color: 0xcf6dff, from: 0.25, to: 1.9, duration: 0.5, opacity: 0.85 });
      this.fx.burst(
        { x, y: 0.5, z },
        { count: 16, color: 0xcf6dff, color2: 0xa8ff6b, speed: 4.2, life: 0.7, size: 0.28, gravity: -1.2, up: 1.2, radius: 0.3 },
      );
      this.fx.flashLight({ x, z }, 0xcf6dff, 4, 0.3);
      count++;
    }
    if (count > 0) this.audio.infect();
    return count;
  }

  throwBossHares(boss, count = 1) {
    if (!boss || !boss.alive) return;
    const bp = boss.group.position;
    const pp = this.player.group.position;
    const bossH = boss.height || 4;
    this.audio.bossThrow();
    this.fx.ring({ x: bp.x, z: bp.z }, { color: 0xa8ff6b, from: 0.4, to: 3.2, duration: 0.36, opacity: 0.8 });
    this.fx.burst(
      { x: bp.x, y: bossH * 0.62, z: bp.z },
      { count: 18, color: 0xcf6dff, color2: 0xa8ff6b, speed: 3.8, life: 0.55, size: 0.3, gravity: -1.2, up: 1.4, radius: 0.6 },
    );
    this.fx.flashLight({ x: bp.x, z: bp.z }, 0xcf6dff, 8, 0.35);

    for (let i = 0; i < count; i++) {
      let tx = pp.x + rand(-2.1, 2.1);
      let tz = pp.z + rand(-2.1, 2.1);
      const rr = Math.hypot(tx, tz);
      const lim = TERRITORY_RADIUS - 1.2;
      if (rr > lim) { tx *= lim / rr; tz *= lim / rr; }
      const hare = this.spawnEnemyAt('zombie', 'z_rabbit', bp.x, bp.z, { day: this.day });
      hare.spawnT = 1;
      hare.group.scale.setScalar(0.9);
      const fromY = bossH * 0.66;
      hare.launch = {
        t: 0,
        delay: i * 0.16,
        dur: 0.92 + i * 0.08,
        fromX: bp.x,
        fromY,
        fromZ: bp.z,
        toX: tx,
        toZ: tz,
        arc: 3.6 + i * 0.4,
        spin: i % 2 === 0 ? 1 : -1,
        yaw: Math.atan2(tx - bp.x, tz - bp.z),
        trailTimer: 0,
      };
      hare.group.position.set(bp.x, fromY, bp.z);
      hare.group.rotation.set(0, hare.launch.yaw, 0);
    }
  }

  despawnMinion(minion, { silent = false } = {}) {
    if (!minion || !minion.alive) return;
    minion.alive = false;
    minion.targetable = false;
    minion.retreatDone = true;
    minion.minionCast = null;
    const p = minion.group.position;
    this.fx.ring({ x: p.x, z: p.z }, { color: 0xffc56a, from: 0.4, to: 2.8, duration: 0.5, opacity: 0.8 });
    this.fx.burst(
      { x: p.x, y: 1.0, z: p.z },
      { count: 26, color: 0xffc56a, color2: 0xfff0d0, speed: 3.8, life: 0.75, size: 0.3, gravity: -1.5, up: 1.2, radius: 0.5 },
    );
    if (minion.label) minion.label.visible = false;
    if (minion.bar && minion.bar.group) minion.bar.group.visible = false;
    if (!silent) {
      this.ui.toast("The Marshal's Executioner vanishes — his work is done.", 'info', 2.8);
      this.audio.reward();
    }
  }

  onBossDefeated(boss) {
    const p = boss.group.position;
    const hunterBoss = boss.faction === 'hunter';
    const c1 = hunterBoss ? 0xffc56a : 0xa8ff6b;
    const c2 = hunterBoss ? 0xff6a4a : 0xcf6dff;
    this.fx.ring({ x: p.x, z: p.z }, { color: c1, from: 0.7, to: 10.5, duration: 0.9, opacity: 0.9 });
    this.fx.ring({ x: p.x, z: p.z }, { color: c2, from: 0.4, to: 7.2, duration: 0.7, opacity: 0.8 });
    this.fx.burst(
      { x: p.x, y: 2.0, z: p.z },
      { count: 64, color: c1, color2: c2, speed: 10, speedMin: 1.5, life: 1.2, size: 0.46, gravity: -1.0, up: 2.2, radius: 1.2 },
    );
    this.fx.flashLight(p, hunterBoss ? 0xffc56a : 0x9cff72, 18, 0.8);
    this.fx.shake(0.85);
    this.audio.bossDown();
    if (boss.minion && boss.minion.alive) this.despawnMinion(boss.minion, { silent: true });
    this.player.healQuiet(15);
    this.stats.bosses = (this.stats.bosses || 0) + 1;
    this.activeBoss = null;
    this.ui.hideBossBar();
    if (hunterBoss) {
      this.ui.toast(
        `${boss.def.bossName || 'The Iron Marshal'} is slain — his company scatters. (+15 health)`,
        'gold',
        4.4,
      );
      this.ui.banner('Hunter Boss slain', `${boss.def.bossName || 'The Iron Marshal'} falls`, 'The hunters lose their commander.', 2.8);
    } else {
      this.ui.toast('The Harebinder is slain — the warren falls silent. (+15 health)', 'gold', 4.4);
      this.ui.banner('Zombie Boss slain', 'The Harebinder falls', 'The infected lose their shepherd.', 2.8);
    }
  }

  // ======================================================================
  // Faction identity: zombie surges, hunter squad signals
  // ======================================================================

  spawnFactionSignal(angle, faction) {
    const r = 28.5;
    const x = Math.cos(angle) * r;
    const z = Math.sin(angle) * r;
    const color = faction === 'hunter' ? 0xffc06a : 0xa8ff6b;
    this.fx.ring({ x, z }, { color, from: 0.5, to: 4.6, duration: 1.0, opacity: 0.7 });
    this.fx.ring({ x, z }, { color, from: 0.3, to: 2.3, duration: 0.65, opacity: 0.85 });
    this.fx.burst(
      { x, y: 0.4, z },
      { count: 24, color, color2: 0xffffff, speed: 1.2, speedMin: 0.2, life: 1.6, size: 0.36, gravity: 0.35, up: 5.5, radius: 1.2, drag: 0.4 },
    );
    this.fx.flashLight({ x, z }, color, 7, 0.6);
  }

  triggerZombieSurge() {
    const fac = this.factions.zombie;
    fac.surgeUntil = this.time + 5.5;
    const angle = Math.random() * TAU;
    this.spawnFactionSignal(angle, 'zombie');
    const count = 2 + (this.day >= 5 ? 1 : 0);
    const director = this.nightDirector;
    for (let i = 0; i < count; i++) {
      const cap = (director ? director.maxActive() : 8) + 4;
      if (this.enemies.reduce((n, e) => n + (e.alive ? 1 : 0), 0) >= cap) break;
      const type = weighted(zombieTypePool(this.day));
      const a = angle + rand(-0.32, 0.32);
      const r = rand(28.8, 30.4);
      this.spawnEnemyAt('zombie', type, Math.cos(a) * r, Math.sin(a) * r, { day: this.day });
    }
    for (const e of this.enemies) {
      if (e.alive && e.faction === 'zombie') {
        this.fx.ring({ x: e.x, z: e.z }, { color: 0xa8ff6b, from: 0.3, to: 1.8, duration: 0.5, opacity: 0.55 });
      }
    }
    this.fx.shake(0.28);
    this.audio.zombieHowl();
    this.ui.toast('The infected surge from the treeline!', 'danger', 2.8);
  }

  // ======================================================================
  // Bamboo grove helpers
  // ======================================================================

  createBambooRing(x, z, radius, count, { hp = 55, duration = 7.5, color = 0xa8e08a } = {}) {
    const start = Math.random() * TAU;
    for (let i = 0; i < count; i++) {
      const a = start + (i / count) * TAU;
      let wx = x + Math.cos(a) * radius;
      let wz = z + Math.sin(a) * radius;
      const r = Math.hypot(wx, wz);
      if (r > TERRITORY_RADIUS + 0.8) {
        wx *= (TERRITORY_RADIUS + 0.8) / r;
        wz *= (TERRITORY_RADIUS + 0.8) / r;
      }
      const wall = new BambooWall(this, wx, wz, { hp, duration });
      this.bambooWalls.push(wall);
    }
    this.fx.ring({ x, z }, { color, from: Math.max(0.4, radius * 0.85), to: radius + 0.5, duration: 0.45, opacity: 0.55 });
  }

  createBambooGrove(x, z, radius, {
    wallCount = 14,
    wallHp = 55,
    wallDuration = 7.5,
    healRate = 4.2,
    healDuration = 4.2,
    color = 0xa8e08a,
  } = {}) {
    this.createBambooRing(x, z, radius, wallCount, { hp: wallHp, duration: wallDuration, color });
    this.addBambooZone(x, z, radius + 0.35, healDuration, healRate);
  }

  addBambooZone(x, z, radius, duration, healRate = 4.2) {
    this.bambooZones.push({
      x,
      z,
      radius,
      duration,
      lifetime: duration,
      healRate,
      tickTimer: 0,
      pulseTimer: 0,
      color: 0xa8e08a,
    });
  }

  reinforceBambooWalls(hpMult = 1.4, lifeBonus = 2.0) {
    for (const w of this.bambooWalls) {
      if (!w.alive) continue;
      w.maxHp = Math.round(w.maxHp * hpMult);
      w.hp = Math.max(w.hp, Math.round(w.maxHp * 0.85));
      w.lifetime += lifeBonus;
      w.maxLifetime += lifeBonus;
      this.fx.sparkle({ x: w.x, y: 1.2, z: w.z }, 0xffd27a, 3);
    }
  }

  // ======================================================================
  // Day end
  // ======================================================================

  finishDay() {
    if (this.dayEnding) return;
    this.dayEnding = true;
    this.dawnTimer = 2.3;
    this.phaseLabel = 'Dawn';
    this.pendingNight = 0;
    this.world.setPalette('dawn');
    this.ui.updateChannelPrompt(null, this.player);
    this.ui.hideBossBar();
    this.activeBoss = null;
    this.audio.duckMusic(1);
    this.audio.dawn();
    for (const e of [...this.enemies]) {
      if (e.alive && e.isMinion) this.despawnMinion(e, { silent: true });
    }

    // collect any DNA samples still lying around before the dawn roll
    for (const p of [...this.pickups]) {
      if (p.alive) this.collectDna(p);
    }

    // surviving faction members fall back and return tomorrow with more XP
    const survivorNotes = [];
    for (const facId of ['zombie', 'hunter']) {
      const faction = this.factions[facId];
      const alive = this.enemies.filter((e) => e.alive && e.faction === facId && !e.isMinion && !e.retreatDone);
      faction.survivorsLastNight = alive.length;

      const survivors = alive.map((e) => ({
        type: e.type,
        xp: Math.min(MAX_XP, e.xp + 1),
        harpoon: !!e.harpoon,
        dna: e.dna || null,
        fat: facId === 'hunter' ? Math.min(HUNTER_FAT_MAX, e.fat || 0) : 0,
      }));
      survivors.sort((a, b) => (
        (Number(!!b.dna) - Number(!!a.dna))
        || (Number(!!b.harpoon) - Number(!!a.harpoon))
        || (b.xp - a.xp)
        || (b.fat - a.fat)
      ));
      faction.roster = survivors.slice(0, MAX_FACTION_ROSTER).map((s) => ({
        id: this.nextFactionId++,
        ...s,
      }));

      for (const e of alive) {
        e.retreating = true;
        e.harpoonCast = null;
      }
      if (alive.length > 0) {
        const noun = facId === 'zombie' ? 'infected' : 'hunter';
        const kept = Math.min(alive.length, MAX_FACTION_ROSTER);
        const wellFedCount = survivors.slice(0, MAX_FACTION_ROSTER).filter((s) => s.fat > 0).length;
        survivorNotes.push(
          `${alive.length} ${noun} survivor${alive.length === 1 ? '' : 's'} fell back — ${kept} return tomorrow with more experience.`
          + (wellFedCount > 0
            ? ` ${wellFedCount} ${wellFedCount === 1 ? 'is well-fed and returns fatter' : 'are well-fed and return fatter'}.`
            : ''),
        );
      }
    }
    this.lastSurvivorNotes = survivorNotes;

    // no lingering shots after dawn
    for (const pr of this.projectiles) pr.alive = false;

    // standard dawn recovery: a flat amount of health every night (capped at max)
    const healthBeforeDawn = this.player.hp;
    this.player.heal(DAWN_RECOVERY);
    this.dawnRecovery = Math.max(0, Math.round(this.player.hp - healthBeforeDawn));

    // any wild animals still standing are considered saved by dawn
    for (const w of [...this.wildAnimals]) {
      if (w.alive && !w.saved) this.saveAnimal(w, { auto: true });
    }

    // allies that stayed on their feet grow closer to you
    for (const entry of this.roster) {
      if (entry.joinDay <= this.day && entry.entity && entry.entity.alive) {
        const before = entry.trust;
        entry.trust = Math.min(MAX_TRUST, entry.trust + 1);
        if (before < ALLY_EVOLVE_TRUST && entry.trust >= ALLY_EVOLVE_TRUST) {
          this.ui.toast(
            `${entry.name} has grown into a Guardian form — stronger, stranger and ready for tomorrow night!`,
            'gold',
            4.8,
          );
        }
      }
      entry.entity = null;
    }

    const remaining = this.enemies.filter((e) => e.alive).length;
    this.ui.banner(
      'Dawn breaks',
      'You survived the night',
      this.day >= this.maxDays
        ? 'Ten nights survived.'
        : `Night ${this.day} is survived — ${remaining} hostile${remaining === 1 ? '' : 's'} retreat into the dark.`,
      2.2,
    );
  }

  openDawnReward() {
    this.stats.days = this.day;
    const notes = [];
    for (const e of this.roster) {
      const def = ANIMALS[e.species];
      if (e.joinDay > this.day) {
        notes.push(`<b>${e.name} the ${def.name}</b> will join your defence tomorrow.`);
      } else {
        const guardian = e.trust >= ALLY_EVOLVE_TRUST ? ' · <b>Guardian form</b>' : '';
        notes.push(`<b>${e.name} the ${def.name}</b> stood beside you — trust ${'★'.repeat(e.trust)}${guardian}.`);
      }
    }
    for (const line of this.lastSurvivorNotes) notes.push(line);
    if (notes.length === 0) {
      notes.push('No animals joined your cause yet — protect them tonight and they may stand with you.');
    }

    this.ui.updateChannelPrompt(null, this.player);
    this.cinematicYaw = this.cameraYaw;

    if (this.day >= this.maxDays) {
      // Final night: one last gift of the forest, then the victory scroll.
      let pool = REWARDS.filter((r) => !this.rewardsTaken.includes(r.id));
      if (pool.length === 0) pool = REWARDS;
      const reward = pool[Math.floor(Math.random() * pool.length)];
      reward.apply(this);
      this.rewardsTaken.push(reward.id);
      this.pendingReward = reward;

      this.state = 'victory';
      this.input.enabled = false;
      this.releaseInputCapture();
      this.ui.showHud(false);
      this.audio.victory();
      const totalTrust = this.roster.reduce((s, e) => s + e.trust, 0);
      const unlockedCount = this.unlockedForms.length;
      this.ui.showVictory(
        [
          { label: 'Nights survived', value: this.day },
          { label: 'Enemies banished', value: this.stats.kills },
          { label: 'Animals saved', value: this.stats.saved },
          { label: 'Allies', value: this.roster.length },
          { label: 'Trust earned', value: totalTrust },
          { label: 'Forms unlocked', value: unlockedCount },
        ],
        reward,
      );
      return;
    }

    // Dawn: the Merchant arrives and offers three permanent boons.
    this.marketOffers = rollMarketOffers(this.day, 3);
    this.pendingReward = null;
    this.state = 'reward';
    this.input.enabled = false;
    this.releaseInputCapture();
    this.ui.showHud(false);
    this.audio.reward();
    this.ui.showMarket({
      day: this.day,
      offers: this.marketOffers,
      allyNotes: notes.slice(0, 8),
      recovery: { amount: DAWN_RECOVERY, healed: this.dawnRecovery },
    });
  }

  chooseMarketOffer(index) {
    if (this.state !== 'reward') return;
    const item = this.marketOffers?.[index];
    if (!item) return;
    // Preview only — the boon is applied when Continue is pressed, so the
    // player can switch between offers freely before confirming.
    this.pendingReward = item;
    this.audio.init();
    this.audio.click();
    this.ui.markMarketChosen(index);
  }

  continueAfterReward() {
    if (this.state !== 'reward' || !this.pendingReward) return;
    const chosen = this.pendingReward;
    const next = this.day + 1;
    chosen.apply(this);
    this.rewardsTaken.push(chosen.id);
    this.pendingReward = null;
    this.audio.init();
    this.audio.click();
    this.audio.reward();
    if (this.unlockedForms.length > 3) {
      this.showLoadoutFor(next);
      return;
    }
    this.selectedForms = [...DEFAULT_FORMS];
    this.player.setActiveForms(this.selectedForms);
    this.beginNight(next);
  }

  onPlayerDefeated() {
    if (this.state !== 'playing') return;
    this.state = 'defeat';
    this.dayEnding = false;
    this.cutscene = null;
    this.activeBoss = null;
    this.cameraReturn = 0;
    this.ui.hideCutscene();
    this.ui.hideBossBar();
    this.audio.duckMusic(1);
    this.input.enabled = false;
    this.releaseInputCapture();
    this.ui.updateChannelPrompt(null, this.player);
    this.ui.showHud(false);
    this.audio.defeat();
    const nights = Math.max(0, this.day - 1);
    this.ui.showDefeat(
      [
        { label: 'Nights endured', value: nights },
        { label: 'Enemies banished', value: this.stats.kills },
        { label: 'Animals saved', value: this.stats.saved },
      ],
      `The infected and the hunters swallowed the clearing on night ${this.day}. The forest remembers your stand.`,
    );
    this.cinematicYaw = this.cameraYaw;
  }

  // ======================================================================
  // Camera
  // ======================================================================

  updateCamera(dt, mode = 'follow', instant = false) {
    const pp = this.player.group.position;
    const target = this.cameraTarget;
    let lookAtX;
    let lookAtY;
    let lookAtZ;
    let camX;
    let camY;
    let camZ;

    if (mode === 'title') {
      const yaw = this.titleYaw;
      const pitch = 0.3;
      const dist = 10.8;
      const tX = pp.x;
      const tY = 1.15;
      const tZ = pp.z;
      const cosP = Math.cos(pitch);
      camX = tX + Math.sin(yaw) * cosP * dist;
      camY = tY + Math.sin(pitch) * dist;
      camZ = tZ + Math.cos(yaw) * cosP * dist;
      lookAtX = tX - Math.cos(yaw) * 2.5;
      lookAtY = tY + 0.15;
      lookAtZ = tZ + Math.sin(yaw) * 2.5;
      this.camera.position.set(camX, Math.max(0.8, camY), camZ);
      this.camera.lookAt(lookAtX, lookAtY, lookAtZ);
      return;
    }

    if (mode === 'cinematic') {
      const yaw = this.cinematicYaw;
      const pitch = 0.3;
      const dist = 11.5;
      const tX = pp.x;
      const tY = 1.2;
      const tZ = pp.z;
      const cosP = Math.cos(pitch);
      camX = tX + Math.sin(yaw) * cosP * dist;
      camY = tY + Math.sin(pitch) * dist;
      camZ = tZ + Math.cos(yaw) * cosP * dist;
      this.camera.position.set(camX, Math.max(0.8, camY), camZ);
      this.camera.lookAt(tX, tY + 0.1, tZ);
      return;
    }

    const desiredX = pp.x;
    const desiredY = 1.35;
    const desiredZ = pp.z;
    if (instant) {
      target.set(desiredX, desiredY, desiredZ);
    } else {
      target.x = damp(target.x, desiredX, 10, dt);
      target.y = damp(target.y, desiredY, 10, dt);
      target.z = damp(target.z, desiredZ, 10, dt);
    }

    const yaw = this.cameraYaw;
    const pitch = this.cameraPitch;
    const dist = this.cameraDist;
    const cosP = Math.cos(pitch);
    camX = target.x + Math.sin(yaw) * cosP * dist;
    camY = target.y + Math.sin(pitch) * dist;
    camZ = target.z + Math.cos(yaw) * cosP * dist;
    const minY = 0.9;
    const finalY = Math.max(minY, camY);
    if (this.cameraReturn > 0) {
      this._desiredCam.set(camX, finalY, camZ);
      this.camera.position.lerp(this._desiredCam, 1 - Math.exp(-5.2 * dt));
      this.cameraReturn = Math.max(0, this.cameraReturn - dt);
    } else {
      this.camera.position.set(camX, finalY, camZ);
    }
    this.fx.applyShake(this.camera);
    this.camera.lookAt(target.x, target.y, target.z);
  }

  onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.fx.resize(w, h);
  }

  // ======================================================================
  // Main update
  // ======================================================================

  update(dt) {
    switch (this.state) {
      case 'title':
        this.titleYaw += dt * 0.075;
        this.player.updateIdle(dt, this.time);
        this.world.update(dt, this.time);
        this.fx.update(dt, this.time);
        this.updateCamera(dt, 'title');
        this.input.endFrame();
        return;

      case 'paused':
        this.world.update(dt * 0.35, this.time);
        this.fx.update(dt * 0.2, this.time);
        this.input.endFrame();
        return;

      case 'loadout':
        this.cinematicYaw += dt * 0.04;
        this.player.updateIdle(dt, this.time);
        this.world.update(dt, this.time);
        this.fx.update(dt, this.time);
        this.updateCamera(dt, 'cinematic');
        this.input.endFrame();
        return;

      case 'reward':
      case 'victory':
        this.cinematicYaw += dt * 0.08;
        this.player.updateIdle(dt, this.time);
        this.world.update(dt, this.time);
        this.fx.update(dt, this.time);
        this.updateCamera(dt, 'cinematic');
        this.input.endFrame();
        return;

      case 'defeat':
        this.world.update(dt, this.time);
        this.fx.update(dt, this.time);
        this.updateCamera(dt, 'cinematic');
        this.input.endFrame();
        return;

      case 'playing':
        this.updatePlaying(dt);
        return;

      default:
        this.input.endFrame();
    }
  }

  updatePlaying(dt) {
    if (this.cutscene) {
      this.updateBossCutscene(dt);
      return;
    }
    if (this.hasteTimer > 0) this.hasteTimer = Math.max(0, this.hasteTimer - dt);
    const input = this.input;
    const player = this.player;
    const camera = this.camera;

    if (input.wasPressed('KeyM')) this.toggleMute();
    if (input.wasPressed('KeyZ')) this.setAllyMode('aggression');
    else if (input.wasPressed('KeyX')) this.setAllyMode('group');
    else if (input.wasPressed('KeyC')) this.setAllyMode('flee');

    // Optional mouse drag-orbit and wheel zoom (no pointer lock needed)
    const look = input.consumeLook();
    const sens = 0.0017;
    this.cameraYaw -= look.dx * sens;
    this.cameraPitch = clamp(this.cameraPitch + look.dy * sens, 0.12, 1.05);
    this.cameraDist = clamp(this.cameraDist + look.wheel * 0.0025, 6.5, 13.5);

    // dusk → night transition
    if (!this.dayEnding) {
      if (this.pendingNight > 0) {
        this.pendingNight -= dt;
        this.phaseLabel = 'Dusk';
        if (this.pendingNight <= 0) {
          this.world.setPalette('night');
          this.phaseLabel = 'Night';
        }
      } else {
        this.phaseLabel = 'Night';
      }
    } else {
      this.phaseLabel = 'Dawn';
    }

    // -------------------- soothe target
    const pp = player.group.position;
    let nearAnimal = null;
    let nearDist = 4.3;
    for (const w of this.wildAnimals) {
      if (!w.alive || w.saved) continue;
      const d = dist2D(pp.x, pp.z, w.x, w.z);
      if (d < nearDist) { nearDist = d; nearAnimal = w; }
    }
    // Moving cancels soothing so holding E can never pin the bear in place.
    const movingKeys = input.isDown('KeyW') || input.isDown('KeyS')
      || input.isDown('KeyA') || input.isDown('KeyD')
      || input.isDown('ArrowUp') || input.isDown('ArrowDown')
      || input.isDown('ArrowLeft') || input.isDown('ArrowRight');
    const wantChannel = !!(nearAnimal && input.isDown('KeyE') && player.alive && !movingKeys);
    for (const w of this.wildAnimals) w.beingSoothed = wantChannel && w === nearAnimal;
    this.ui.updateChannelPrompt(player.alive ? nearAnimal : null, player);

    // -------------------- player
    player.update(dt, this.time, input, this.cameraYaw, wantChannel ? nearAnimal : null);
    if (this.state !== 'playing') {
      input.endFrame();
      return;
    }
    if (wantChannel && nearAnimal && nearAnimal.alive) {
      nearAnimal.soothe(dt);
      if (nearAnimal.calm >= 100) this.saveAnimal(nearAnimal, { auto: false });
    }

    // -------------------- polar chill aura (works on both factions)
    const isPolar = player.formId === 'polar' && player.alive;
    const auraR = player.getAuraRadius() + 0.35;
    for (const e of this.enemies) {
      e.slowed = isPolar && e.alive && dist2D(e.x, e.z, pp.x, pp.z) <= auraR;
    }

    // -------------------- bamboo groves (healing zones)
    for (const w of this.wildAnimals) w.inGrove = false;
    for (const zone of [...this.bambooZones]) {
      zone.lifetime -= dt;
      if (zone.lifetime <= 0) continue;
      zone.pulseTimer -= dt;
      if (zone.pulseTimer <= 0) {
        zone.pulseTimer = 0.85;
        this.fx.ring(
          { x: zone.x, z: zone.z },
          { color: zone.color, from: Math.max(0.6, zone.radius * 0.62), to: zone.radius, duration: 0.75, opacity: 0.24 },
        );
        this.fx.burst(
          {
            x: zone.x + rand(-zone.radius * 0.7, zone.radius * 0.7),
            y: rand(0.35, 1.6),
            z: zone.z + rand(-zone.radius * 0.7, zone.radius * 0.7),
          },
          { count: 3, color: zone.color, color2: 0xfff6d8, speed: 1.2, speedMin: 0.2, life: 0.9, size: 0.22, gravity: 0.35, up: 0.6, radius: 0.2, drag: 1.2 },
        );
      }
      zone.tickTimer -= dt;
      if (zone.tickTimer <= 0) {
        zone.tickTimer = 0.25;
        const amt = zone.healRate * 0.25;
        if (player.alive && dist2D(pp.x, pp.z, zone.x, zone.z) <= zone.radius && player.hp < player.maxHp) {
          player.healQuiet(amt);
          this.fx.sparkle({ x: pp.x, y: 1.4, z: pp.z }, 0xa8e08a, 1);
        }
        for (const a of this.allies) {
          if (!a.alive) continue;
          if (dist2D(a.x, a.z, zone.x, zone.z) > zone.radius || a.hp >= a.maxHp) continue;
          a.hp = Math.min(a.maxHp, a.hp + amt);
          this.fx.sparkle({ x: a.x, y: a.height * 0.6, z: a.z }, 0xa8e08a, 1);
        }
      }
      for (const w of this.wildAnimals) {
        if (w.alive && dist2D(w.x, w.z, zone.x, zone.z) <= zone.radius) w.inGrove = true;
      }
    }

    // -------------------- enemies
    for (const e of [...this.enemies]) {
      if (e.alive) e.update(dt, this.time, camera);
    }

    // -------------------- projectiles
    for (const pr of [...this.projectiles]) {
      if (pr.alive) pr.update(dt);
    }

    // -------------------- bamboo walls
    for (const w of [...this.bambooWalls]) {
      if (w.alive) w.update(dt, this.time, camera);
    }

    // -------------------- DNA pickups
    for (const p of [...this.pickups]) {
      if (p.alive) p.update(dt, this.time);
    }

    // -------------------- allies
    for (const a of this.allies) {
      if (a.alive) a.update(dt, this.time, camera);
    }

    // -------------------- wildlife
    const playerPos = { x: pp.x, z: pp.z };
    for (const w of [...this.wildAnimals]) {
      if (w.alive) w.update(dt, this.time, camera, playerPos);
    }
    for (const r of [...this.rabbits]) {
      if (r.alive) r.update(dt, this.time);
    }
    for (const b of this.birds) {
      if (b.alive) b.update(dt, this.time);
    }

    // -------------------- cleanup dead entities
    this.enemies = this.enemies.filter((e) => {
      if (e.alive) return true;
      e.dispose();
      return false;
    });
    this.projectiles = this.projectiles.filter((p) => {
      if (p.alive) return true;
      p.dispose();
      return false;
    });
    this.bambooWalls = this.bambooWalls.filter((w) => {
      if (w.alive) return true;
      w.dispose();
      return false;
    });
    this.bambooZones = this.bambooZones.filter((z) => z.lifetime > 0);
    this.pickups = this.pickups.filter((p) => {
      if (p.alive) return true;
      p.dispose();
      return false;
    });
    this.allies = this.allies.filter((a) => {
      if (a.alive) return true;
      a.dispose();
      return false;
    });
    this.rabbits = this.rabbits.filter((r) => {
      if (r.alive) return true;
      r.dispose();
      return false;
    });
    this.birds = this.birds.filter((b) => {
      if (b.alive) return true;
      b.dispose();
      return false;
    });

    // -------------------- survival timer / dawn
    if (!this.dayEnding) {
      this.nightDirector.update(dt);
      if (this.nightDirector.timeLeft <= 0) {
        this.finishDay();
      }
    } else {
      this.dawnTimer -= dt;
      if (this.dawnTimer <= 0) {
        this.openDawnReward();
        input.endFrame();
        return;
      }
    }

    // ambient groans & hunter calls
    const zombieCount = this.enemies.reduce((n, e) => n + (e.alive && e.faction === 'zombie' ? 1 : 0), 0);
    const hunterCount = this.enemies.reduce((n, e) => n + (e.alive && e.faction === 'hunter' ? 1 : 0), 0);
    if (zombieCount > 0) {
      this.groanTimer -= dt;
      if (this.groanTimer <= 0) {
        this.groanTimer = rand(2.3, 5.2) / Math.max(1, Math.min(2.4, zombieCount * 0.35));
        this.audio.zombie();
      }
    }
    if (hunterCount > 0) {
      this.hunterTimer -= dt;
      if (this.hunterTimer <= 0) {
        this.hunterTimer = rand(4.5, 8.5);
        this.audio.hunter();
      }
    }

    // low-health heartbeat
    if (player.alive && !this.dayEnding && player.hp / player.maxHp < 0.3) {
      this.heartbeatTimer -= dt;
      if (this.heartbeatTimer <= 0) {
        this.heartbeatTimer = 0.9;
        this.audio.heartbeat();
      }
    } else {
      this.heartbeatTimer = 0.25;
    }

    // -------------------- world, fx, camera, hud
    this.world.update(dt, this.time);
    this.fx.update(dt, this.time);
    this.updateCamera(dt, 'follow');
    this.ui.updateHud();
    input.endFrame();
  }
}
