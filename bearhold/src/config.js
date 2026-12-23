import { clamp, weighted, shuffle } from './utils.js?v=20261222z';

export const MAX_DAYS = 10;
export const TERRITORY_RADIUS = 31.5;
export const SPAWN_RADIUS = 32.5;
export const WORLD_LIMIT = 38;

// ---------------------------------------------------------------------------
// Forms. Each night the player picks three of their unlocked forms. The
// starting three are always available; Panda and Sloth Bear are recovered
// from hunters carrying DNA samples.
// ---------------------------------------------------------------------------

export const DEFAULT_FORMS = ['grizzly', 'polar', 'black'];
export const FORM_ORDER = ['grizzly', 'polar', 'black', 'panda', 'sloth'];

export const FORM_UNLOCKS = {
  panda: {
    dna: 'panda',
    badge: 'Panda DNA',
    hint: 'Defeat the Poacher carrying Panda DNA (appears from Night 2).',
  },
  sloth: {
    dna: 'sloth',
    badge: 'Sloth Bear DNA',
    hint: 'Defeat the Poacher carrying Sloth Bear DNA (appears from Night 3).',
  },
};

export const DNA_DROP_INFO = {
  panda: {
    formId: 'panda',
    name: 'Panda DNA',
    color: 0xf0eadc,
    css: '#f0eadc',
    desc: 'A viable panda gene sample. Recover it to unlock the Panda form.',
  },
  sloth: {
    formId: 'sloth',
    name: 'Sloth Bear DNA',
    color: 0xffcf8f,
    css: '#ffcf8f',
    desc: 'A viable sloth bear gene sample. Recover it to unlock the Sloth Bear form.',
  },
};

export const ABILITY_MAX_CHARGES = 2;
export const COMBO_WINDOW = 4.5;
export const SAME_FORM_STRAIN_WINDOW = 4.5;
export const COMBO_STRAIN_MULT = 0.55;

export const FORMS = {
  grizzly: {
    id: 'grizzly',
    name: 'Grizzly',
    title: 'Earthshaker',
    css: '#d68a45',
    glow: 0xffb45a,
    auraCss: '#ffb45a',
    speed: 5.15,
    attackDamage: 38,
    attackCooldown: 0.8,
    attackRange: 3.35,
    attackArc: 1.12,
    knockback: 2.6,
    attackStun: 0.28,
    resist: 0.25,
    passives: 'Sturdy hide: takes 25% less damage.',
    abilityName: 'Quake Slam',
    abilityDesc: 'Slam the earth, damaging and stunning every enemy nearby.',
    abilityCooldown: 5.5,
    morphDuration: 0.55,
    aura: 'ember',
    claws: 1.55,
    scale: 1.1,
    hump: 1.0,
    legThick: 1.12,
    colors: {
      body: 0x7d4b23,
      bodyDark: 0x523017,
      belly: 0xa06d3f,
      muzzle: 0xc49a63,
      earInner: 0x8c5a4a,
      eye: 0xffd27a,
    },
  },
  polar: {
    id: 'polar',
    name: 'Polar',
    title: "Winter's Breath",
    css: '#8fd3ef',
    glow: 0x8fe4ff,
    auraCss: '#8fe4ff',
    speed: 5.55,
    attackDamage: 28,
    attackCooldown: 0.55,
    attackRange: 3.05,
    attackArc: 1.04,
    knockback: 1.5,
    attackStun: 0,
    resist: 0.1,
    passives: 'Chill aura: slows nearby enemies.',
    abilityName: 'Glacial Roar',
    abilityDesc: 'Auto-casts when you switch into Polar: freezes nearby enemies, and your next 3 strikes fire freezing frost shards. Re-entry cooldown.',
    abilityCooldown: 9,
    autoOnSwitch: true,
    morphDuration: 0.55,
    aura: 'frost',
    auraRadius: 5,
    slowFactor: 0.78,
    claws: 1.05,
    scale: 1.05,
    hump: 0.22,
    legThick: 1.0,
    colors: {
      body: 0xe9f2f8,
      bodyDark: 0xbdd3e4,
      belly: 0xf8fcff,
      muzzle: 0xd8e7f3,
      earInner: 0xb3c8dc,
      eye: 0x7fe0ff,
    },
  },
  black: {
    id: 'black',
    name: 'Black Bear',
    title: 'Nightstep',
    css: '#b595e8',
    glow: 0xb994ff,
    auraCss: '#b994ff',
    speed: 6.75,
    attackDamage: 22,
    attackCooldown: 0.42,
    attackRange: 2.85,
    attackArc: 1.0,
    knockback: 1.0,
    attackStun: 0,
    resist: 0.05,
    passives: 'Fastest paws and quickest swipes.',
    abilityName: 'Shadow Dash',
    abilityDesc: 'Dash through enemies, striking them while passing unharmed.',
    abilityCooldown: 3,
    morphDuration: 0.42,
    aura: 'shadow',
    claws: 0.85,
    scale: 0.95,
    hump: 0.12,
    legThick: 0.9,
    colors: {
      body: 0x30273b,
      bodyDark: 0x1a1424,
      belly: 0x4e3e60,
      muzzle: 0x9a7862,
      earInner: 0x5a476b,
      eye: 0xcba6ff,
    },
  },
  panda: {
    id: 'panda',
    name: 'Panda',
    title: 'Bamboo Warden',
    css: '#cfe6c1',
    glow: 0xa8e08a,
    auraCss: '#a8e08a',
    speed: 4.85,
    attackDamage: 31,
    attackCooldown: 0.72,
    attackRange: 3.1,
    attackArc: 1.08,
    knockback: 2.1,
    attackStun: 0.12,
    resist: 0.18,
    passives: 'Balanced guard: takes 18% less damage and swipes shove harder.',
    abilityName: 'Bamboo Grove',
    abilityDesc: 'Auto-casts on switch: raises the healing Bamboo Grove; next 3 strikes hurl wide-cone bamboo spears. Re-entry cooldown.',
    abilityCooldown: 16,
    autoOnSwitch: true,
    morphDuration: 0.58,
    aura: 'bamboo',
    claws: 0.95,
    scale: 1.03,
    hump: 0.18,
    legThick: 1.08,
    colors: {
      body: 0xf0ede4,
      bodyDark: 0x25242a,
      belly: 0xf8f5ec,
      muzzle: 0xe4dfd2,
      earInner: 0x2d2b32,
      eye: 0x26252c,
    },
  },
  sloth: {
    id: 'sloth',
    name: 'Sloth Bear',
    title: 'Drowsebringer',
    css: '#d2a070',
    glow: 0xffc07a,
    auraCss: '#ffc07a',
    speed: 4.95,
    attackDamage: 34,
    attackCooldown: 0.86,
    attackRange: 3.25,
    attackArc: 1.1,
    knockback: 2.3,
    attackStun: 0.34,
    resist: 0.12,
    passives: 'Heavy paws: swipes briefly stun enemies.',
    abilityName: 'Drowsy Haze',
    abilityDesc: 'A heavy haze makes nearby enemies drowsy, slowing movement and attacks.',
    abilityCooldown: 7,
    morphDuration: 0.58,
    aura: 'drowsy',
    claws: 2.1,
    scale: 1.04,
    hump: 0.34,
    legThick: 1.14,
    colors: {
      body: 0x3d2b22,
      bodyDark: 0x1f1612,
      belly: 0xd7b48a,
      muzzle: 0xdcc3a4,
      earInner: 0x5e4034,
      eye: 0xffd27a,
    },
  },
};

export function comboKey(a, b) {
  return [a, b].sort().join('+');
}

export const COMBOS = {
  'black+grizzly': {
    name: 'Meteor Pounce',
    desc: 'A quake-charged dash that hits wider, hits harder and detonates on landing.',
    color: '#ffb45a',
  },
  'black+panda': {
    name: 'Thornstep',
    desc: 'The dash leaves a ring of regenerating bamboo and mends you as you pass.',
    color: '#cfe6c1',
  },
  'black+polar': {
    name: 'Frostfang Dash',
    desc: 'The dash freezes every enemy it crosses and leaves a chilling wake.',
    color: '#8fd3ef',
  },
  'black+sloth': {
    name: 'Nightmare Step',
    desc: 'The dash drags every enemy it passes into a deep, drowsy haze.',
    color: '#d2a070',
  },
  'grizzly+panda': {
    name: 'Ironroot Bulwark',
    desc: 'Bamboo walls grow iron-hard and burst outward, stunning nearby enemies.',
    color: '#d68a45',
  },
  'grizzly+polar': {
    name: 'Shatterquake',
    desc: 'Ice and stone erupt together: wider blast, bonus damage, freeze and stun.',
    color: '#bfe9ff',
  },
  'grizzly+sloth': {
    name: 'Weighted Haze',
    desc: 'The haze stuns enemies and crushes their will to move.',
    color: '#ffc07a',
  },
  'panda+polar': {
    name: 'Winter Grove',
    desc: 'The grove freezes enemies at its edge and heals friends far faster.',
    color: '#a8e08a',
  },
  'panda+sloth': {
    name: 'Lullaby Grove',
    desc: 'The grove makes every enemy inside drowsy while its healing surges.',
    color: '#d2a070',
  },
  'polar+sloth': {
    name: 'Winter Slumber',
    desc: 'A freezing haze locks enemies in place, then leaves them deeply drowsy.',
    color: '#9fe4ff',
  },
};

// ---------------------------------------------------------------------------
// Enemy factions
// ---------------------------------------------------------------------------

export const FACTIONS = {
  zombie: { id: 'zombie', name: 'The Infected', singular: 'infected', css: '#9ed36a', glow: 0x9ed36a },
  hunter: { id: 'hunter', name: 'The Hunters', singular: 'hunter', css: '#ffb45a', glow: 0xffb45a },
};

// ---------------------------------------------------------------------------
// Zombies
// ---------------------------------------------------------------------------

export const ZOMBIE_TYPES = {
  walker: {
    name: 'Infected', model: 'humanoid', hp: 36, speed: 1.82, damage: 9, infect: 18,
    attackCooldown: 1.15, range: 1.35, radius: 0.55, scale: 1, knockRes: 0, stunRes: 0,
  },
  runner: {
    name: 'Runner', model: 'humanoid', hp: 24, speed: 3.55, damage: 6, infect: 12,
    attackCooldown: 0.85, range: 1.25, radius: 0.44, scale: 0.9, knockRes: 0, stunRes: 0,
  },
  brute: {
    name: 'Brute', model: 'humanoid', hp: 112, speed: 1.16, damage: 17, infect: 28,
    attackCooldown: 1.7, range: 1.65, radius: 0.86, scale: 1.46, knockRes: 0.65, stunRes: 0.35,
  },
  z_wolf: {
    name: 'Infected Wolf', model: 'z_wolf', hp: 88, speed: 3.85, damage: 12, infect: 22,
    attackCooldown: 0.85, range: 1.55, radius: 0.6, scale: 1.0, knockRes: 0.08, stunRes: 0,
  },
  z_boar: {
    name: 'Infected Boar', model: 'z_boar', hp: 132, speed: 2.95, damage: 17, infect: 26,
    attackCooldown: 1.2, range: 1.65, radius: 0.72, scale: 1.05, knockRes: 0.45, stunRes: 0.1,
  },
  z_elk: {
    name: 'Infected Elk', model: 'z_elk', hp: 168, speed: 2.45, damage: 22, infect: 30,
    attackCooldown: 1.35, range: 1.95, radius: 0.82, scale: 1.08, knockRes: 0.5, stunRes: 0.3,
  },
  z_rabbit: {
    name: 'Infected Hare', model: 'z_rabbit', hp: 30, speed: 4.2, damage: 8, infect: 12,
    attackCooldown: 0.6, range: 1.05, radius: 0.44, scale: 1.5, knockRes: 0.05, stunRes: 0.15,
  },
  harebinder: {
    name: 'Harebinder', model: 'boss', boss: true,
    bossName: 'The Harebinder', bossTitle: 'Shepherd of the Warren',
    hp: 560, speed: 1.55, damage: 22, infect: 40,
    attackCooldown: 1.75, range: 2.45, radius: 1.2, scale: 1, knockRes: 0.8, stunRes: 0.65,
    ranged: false, summonInterval: 13,
  },
};

// ---------------------------------------------------------------------------
// Hunters — ranged scouts and poachers, tough trappers and wardens.
// Shooters are deliberately lighter than the melee bruisers: their bolts fly
// straight now, so a moving bear can sidestep them.
// ---------------------------------------------------------------------------

export const HUNTER_TYPES = {
  scout: {
    name: 'Scout', model: 'hunter_scout', hp: 42, speed: 3.0, damage: 5,
    attackCooldown: 1.7, range: 9.5, preferredRange: 7.0, radius: 0.48, scale: 0.96,
    knockRes: 0.05, stunRes: 0, ranged: true, projectileSpeed: 12.5, projectileColor: 0xffc56a,
    minDay: 1,
  },
  trapper: {
    name: 'Trapper', model: 'hunter_trapper', hp: 74, speed: 2.45, damage: 10,
    attackCooldown: 1.6, range: 2.05, radius: 0.58, scale: 1.05,
    knockRes: 0.2, stunRes: 0.08, ranged: false, minDay: 2,
    snare: true, snareCooldown: 9.5,
  },
  warden: {
    name: 'Warden', model: 'hunter_warden', hp: 126, speed: 1.6, damage: 14,
    attackCooldown: 1.8, range: 1.85, radius: 0.78, scale: 1.34,
    knockRes: 0.45, stunRes: 0.25, ranged: false, minDay: 4,
  },
  poacher: {
    name: 'Poacher', model: 'hunter_poacher', hp: 82, speed: 2.65, damage: 6,
    attackCooldown: 1.55, range: 8.5, preferredRange: 6.8, radius: 0.54, scale: 1.04,
    knockRes: 0.1, stunRes: 0.05, ranged: true, projectileSpeed: 11.5, projectileColor: 0x9be08a,
    dnaCarrier: true, minDay: 2,
  },
  marshal: {
    name: 'Iron Marshal', model: 'hunter_boss', boss: true,
    bossName: 'The Iron Marshal', bossTitle: 'Cavalry Commander',
    hp: 680, speed: 3.35, damage: 6, attackCooldown: 0.11, range: 14, preferredRange: 8.5,
    radius: 1.25, scale: 1, knockRes: 0.72, stunRes: 0.55,
    ranged: true, projectileSpeed: 18, projectileColor: 0xffd27a,
    minigun: true, minionType: 'executioner',
  },
  executioner: {
    name: "Marshal's Executioner", model: 'hunter_executioner',
    hp: 150, speed: 4.3, damage: 9999, attackCooldown: 0.9, range: 2.35,
    radius: 0.62, scale: 1.0, knockRes: 0.45, stunRes: 0.25,
    ranged: false, bossMinion: true,
  },
};

// Hunters that poach wildlife grow fat on the meat. Each poached animal adds
// one "well-fed" level, carried on the survivor roster into the next night:
// bulkier (and larger) next day, tougher, a little heavier on their feet.
export const HUNTER_FAT_MAX = 4;
export const HUNTER_FAT_HP_MULT = 0.16;
export const HUNTER_FAT_DMG_MULT = 0.07;
export const HUNTER_FAT_SPEED_MULT = 0.05;
export const HUNTER_FAT_SCALE_MULT = 0.045;

// Difficulty comes mostly from new mechanics and veterancy rather than huge
// stat inflation. These scales are intentionally gentle.
export const DAY_HP_SCALE = (day) => 1 + (day - 1) * 0.06;
export const DAY_DMG_SCALE = (day) => 1 + (day - 1) * 0.036;
export const DAY_SPEED_SCALE = (day) => 1 + (day - 1) * 0.012;
export const MAX_XP = 6;
export const XP_HP_SCALE = (xp) => 1 + xp * 0.11;
export const XP_DMG_SCALE = (xp) => 1 + xp * 0.065;
export const XP_SPEED_SCALE = (xp) => 1 + Math.min(xp, 4) * 0.022;
export const XP_STUN_RES = (xp) => Math.min(0.4, xp * 0.045);
export const XP_KNOCK_RES = (xp) => Math.min(0.35, xp * 0.035);

// Harpoons are introduced on Night 4. One faction arms itself first; the
// other catches up on Night 7.
export const HARPOON_FIRST_DAY = 4;
export const HARPOON_SECOND_DAY = 7;
export const HARPOON_COOLDOWN = 15;
export const HARPOON_RANGE = 15.5;
export const HARPOON_MIN_RANGE = 4.2;
export const HARPOON_PULL_DURATION = 0.55;
export const HARPOON_CARRIER_CHANCE = 0.38;

// Survival timer: the night ends at dawn, not when the last enemy falls.
export const NIGHT_DURATION = (day) => 30 + Math.min(day - 1, 9) * 2; // shorter nights: 30s to 48s
// Standard flat health restored every dawn after surviving a night.
export const DAWN_RECOVERY = 30;
export const DUSK_DURATION = 1.6;
export const MAX_FACTION_ROSTER = 9;

export function zombieTypePool(day) {
  const pool = [['walker', 6]];
  if (day >= 2) pool.push(['runner', 2.2 + (day - 2) * 0.35]);
  if (day >= 4) pool.push(['brute', 1.2 + (day - 4) * 0.35]);
  return pool;
}

export function hunterTypePool(day) {
  const pool = [];
  if (day >= 1) pool.push(['scout', 3.6]);
  if (day >= 2) pool.push(['trapper', 2.4 + (day - 2) * 0.3]);
  if (day >= 4) pool.push(['warden', 1.0 + (day - 4) * 0.35]);
  return pool;
}

// ---------------------------------------------------------------------------
// Wild animals (can be infected or saved)
// ---------------------------------------------------------------------------

export const ANIMALS = {
  wolf: {
    name: 'Wolf', css: '#9aa4b5', hp: 70, speed: 5.3, damage: 12, cooldown: 0.85, range: 1.75,
    radius: 0.58, zombieType: 'z_wolf', bodyCss: '#9aa4b5',
  },
  boar: {
    name: 'Boar', css: '#c08b5c', hp: 105, speed: 4.5, damage: 18, cooldown: 1.1, range: 1.9,
    radius: 0.66, zombieType: 'z_boar', bodyCss: '#b07a4e',
  },
  elk: {
    name: 'Elk', css: '#d3aa6f', hp: 150, speed: 4.2, damage: 22, cooldown: 1.3, range: 2.15,
    radius: 0.78, zombieType: 'z_elk', bodyCss: '#d3aa6f',
  },
};

export const ALLY_NAMES = [
  'Bramble', 'Moss', 'Juniper', 'Ash', 'Hazel', 'Flint', 'Rowan',
  'Willow', 'Thistle', 'Sorrel', 'Bracken', 'Pebble', 'Cedar', 'Ember',
];

export const MAX_TRUST = 5;
export const ALLY_EVOLVE_TRUST = 3;
export const ALLY_GUARDIAN_STAT_MULT = 1.32;
export const TRUST_COLORS = ['#f0b565', '#f6d47a', '#ffe7a3', '#fff1c9', '#fff9e6'];

// ---------------------------------------------------------------------------
// Dawn Merchant — choose one permanent boon each dawn, with rarities.
// ---------------------------------------------------------------------------

export const RARITIES = {
  common: { id: 'common', name: 'Common', color: '#cfc8b8', weight: 56 },
  rare: { id: 'rare', name: 'Rare', color: '#6fb7ff', weight: 28 },
  epic: { id: 'epic', name: 'Epic', color: '#c58bff', weight: 12 },
  legendary: { id: 'legendary', name: 'Legendary', color: '#ffc85c', weight: 4 },
};

export const RARITY_ORDER = ['common', 'rare', 'epic', 'legendary'];

export const ALLY_ABILITIES = {
  wolf: {
    name: 'Pack Howl',
    desc: 'Every 3 hits, howls: you and all allies gain +28% hit speed for 4.5s.',
  },
  boar: {
    name: 'Boar Dash',
    desc: 'Every 3 hits, charges through enemies, damaging and stunning everything in the path.',
  },
  elk: {
    name: 'Antler Sweep',
    desc: 'Every 4 hits, sweeps nearby enemies, stunning and knocking them back.',
  },
};

export const REWARDS = [
  // ---- Common
  {
    id: 'honey', title: 'Wild Honey', rarity: 'common', color: '#f2be5c',
    desc: 'Gift of Health: +10 max health and a full heal. Sticky, golden, worth it.',
    apply: (game) => {
      game.player.maxHp += 10;
      game.player.hp = game.player.maxHp;
    },
  },
  {
    id: 'thickhide', title: 'Thick Hide', rarity: 'common', color: '#c79a6b',
    desc: 'Gift of Health: +20 max health and recover 25 health.',
    apply: (game) => {
      game.player.maxHp += 20;
      game.player.hp = Math.min(game.player.maxHp, game.player.hp + 25);
    },
  },
  {
    id: 'stride', title: 'Forest Stride', rarity: 'common', color: '#a8d98a',
    desc: 'Gift of the Hunt: +8% movement speed in every form.',
    apply: (game) => { game.player.speedMult += 0.08; },
  },
  {
    id: 'apple', title: 'Crisp Apple', rarity: 'common', color: '#e86a5c',
    desc: 'Gift of Health: +10 max health and heal 25 health.',
    apply: (game) => {
      game.player.maxHp += 10;
      game.player.heal(25);
    },
  },
  {
    id: 'bread', title: 'Warm Bread', rarity: 'common', color: '#d9a45f',
    desc: 'Gift of the Hunt: +14 max health and +5% swipe damage.',
    apply: (game) => {
      game.player.maxHp += 14;
      game.player.damageMult += 0.05;
    },
  },

  // ---- Rare
  {
    id: 'claws', title: 'Honed Claws', rarity: 'rare', color: '#e9a45c',
    desc: 'Gift of the Hunt: +12% swipe damage in every form.',
    apply: (game) => { game.player.damageMult += 0.12; },
  },
  {
    id: 'harmony', title: 'Forest Harmony', rarity: 'rare', color: '#bfe9ff',
    desc: 'Gift of Harmony: Combo window lasts 1.5s longer and Combos are 15% stronger.',
    apply: (game) => {
      game.player.comboWindowBonus += 1.5;
      game.player.comboPowerBonus += 0.15;
    },
  },
  {
    id: 'pelt', title: 'Iron Pelt', rarity: 'rare', color: '#b99a7a',
    desc: 'Gift of Health: take 10% less damage from every source.',
    apply: (game) => { game.player.resistBonus = Math.min(0.35, game.player.resistBonus + 0.1); },
  },
  {
    id: 'regen', title: 'Slow Regrowth', rarity: 'rare', color: '#9ed58c',
    desc: 'Gift of Health: regenerate 1.1 health per second through the night.',
    apply: (game) => { game.player.regen += 1.1; },
  },
  {
    id: 'salmon', title: 'Moonlit Salmon', rarity: 'rare', color: '#7fc7e8',
    desc: 'Gift of Health: +5 max health and recover 60% of your maximum health.',
    apply: (game) => {
      game.player.maxHp += 5;
      game.player.heal(Math.ceil(game.player.maxHp * 0.6));
    },
  },
  {
    id: 'lollipop', title: 'Swirl Lollipop', rarity: 'rare', color: '#f08bb8',
    desc: 'Gift of the Hunt: +10% hit speed and +5% movement speed. Sweet and permanent.',
    apply: (game) => {
      game.player.attackSpeedMult += 0.10;
      game.player.speedMult += 0.05;
    },
  },
  {
    id: 'trailmix', title: 'Trail Mix', rarity: 'rare', color: '#c9a56b',
    desc: "Gift of Alliance: +10% ally damage and health, and heal 15 health.",
    apply: (game) => {
      game.allyBuff += 0.10;
      game.player.heal(15);
    },
  },

  // ---- Epic
  {
    id: 'breath', title: 'Deep Breath', rarity: 'epic', color: '#9ad7c8',
    desc: 'Gift of the Hunt: all form abilities recharge 15% faster.',
    apply: (game) => { game.player.abilityCdMult = Math.max(0.45, game.player.abilityCdMult * 0.85); },
  },
  {
    id: 'quake', title: "Earthshaker's Fury", rarity: 'epic', color: '#d68a45',
    desc: 'Gift of the Grizzly: Quake Slam reaches 1.2m further and deals +18 damage.',
    apply: (game) => {
      game.player.grizzlyRadiusBonus += 1.2;
      game.player.grizzlyDamageBonus += 18;
    },
  },
  {
    id: 'frost', title: "Winter's Heart", rarity: 'epic', color: '#8fd3ef',
    desc: "Gift of the Polar: Glacial Roar and frost shards freeze longer (+1.2s effect) and its chill aura reaches 1.6m further.",
    apply: (game) => {
      game.player.polarFreezeBonus += 1.2;
      game.player.polarAuraBonus += 1.6;
    },
  },
  {
    id: 'shadow', title: 'Nightstep', rarity: 'epic', color: '#b595e8',
    desc: 'Gift of the Black Bear: Shadow Dash travels 2.5m further, strikes for +10, and recovers faster.',
    apply: (game) => {
      game.player.blackDashBonus += 2.5;
      game.player.blackDamageBonus += 10;
      game.player.blackCdBonus += 1.2;
    },
  },
  {
    id: 'bamboo', title: 'Bamboo Heart', rarity: 'epic', color: '#a8e08a',
    desc: 'Gift of the Panda: Bamboo Grove reaches 0.8m further, heals 25% more and its stalks are tougher.',
    apply: (game) => {
      game.player.pandaRadiusBonus += 0.8;
      game.player.pandaHealMult += 0.25;
      game.player.pandaWallHpBonus += 25;
    },
  },
  {
    id: 'lullaby', title: 'Lullaby', rarity: 'epic', color: '#ffc07a',
    desc: "Gift of the Sloth Bear: Drowsy Haze lasts 1.5s longer and reaches 1.2m further.",
    apply: (game) => {
      game.player.slothDurationBonus += 1.5;
      game.player.slothRadiusBonus += 1.2;
    },
  },
  {
    id: 'blessing', title: "Forest's Blessing", rarity: 'epic', color: '#93cf86',
    desc: 'Gift of Alliance: all animal allies gain +20% damage and +15% health.',
    apply: (game) => { game.allyBuff += 0.2; },
  },
  {
    id: 'sunglasses', title: 'Cool Sunglasses', rarity: 'epic', color: '#8c7bff',
    desc: 'Epic boon: heal 10 health every 10 seconds, permanently.',
    apply: (game) => {
      const p = game.player;
      p.healEvery = 10;
      p.healEveryAmount += 10;
      if (p.healEveryTimer <= 0) p.healEveryTimer = 10;
    },
  },

  // ---- Legendary
  {
    id: 'goldenlollipop', title: 'Golden Lollipop', rarity: 'legendary', color: '#ffd166',
    desc: 'Legendary boon: +18% hit speed, +12% swipe damage and +10 max health.',
    apply: (game) => {
      const p = game.player;
      p.attackSpeedMult += 0.18;
      p.damageMult += 0.12;
      p.maxHp += 10;
      p.heal(10);
    },
  },
  {
    id: 'moonstone', title: 'Moonstone Charm', rarity: 'legendary', color: '#9fe4ff',
    desc: 'Legendary boon: all form abilities recharge 25% faster and +20 max health.',
    apply: (game) => {
      const p = game.player;
      p.abilityCdMult = Math.max(0.4, p.abilityCdMult * 0.75);
      p.maxHp += 20;
      p.heal(20);
    },
  },
];

/**
 * Roll three distinct items for the dawn Merchant, weighted by rarity
 * (better odds as the nights go on).
 */
export function rollMarketOffers(day = 1, count = 3) {
  const luck = 1 + Math.max(0, day - 1) * 0.055;
  const weightFor = (item) => {
    const r = RARITIES[item.rarity] || RARITIES.common;
    if (item.rarity === 'common') return r.weight;
    return r.weight * luck;
  };
  const pool = [...REWARDS];
  const offers = [];
  while (offers.length < count && pool.length > 0) {
    const item = weighted(pool.map((it) => [it, weightFor(it)]));
    offers.push(item);
    pool.splice(pool.indexOf(item), 1);
  }
  return offers;
}

export function rollReward() {
  return REWARDS[Math.floor(Math.random() * REWARDS.length)];
}

// ---------------------------------------------------------------------------
// Wild animal spawning
// ---------------------------------------------------------------------------

export function dailyWildAnimals(day) {
  const list = [];
  const firstChance = clamp(1.02 - (day - 1) * 0.065, 0.45, 1);
  if (Math.random() > firstChance) return list;

  const pool = [
    ['wolf', 4],
    ['boar', 4],
    ['elk', day >= 2 ? 2 + day * 0.25 : 0],
  ];
  list.push(weighted(pool));

  const secondChance = day <= 2 ? 0.5 : clamp(0.46 - (day - 2) * 0.045, 0.1, 0.46);
  if (Math.random() < secondChance) list.push(weighted(pool));
  return list;
}
