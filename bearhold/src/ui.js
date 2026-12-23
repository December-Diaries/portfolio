import {
  FORMS, FORM_ORDER, DEFAULT_FORMS, MAX_DAYS, ANIMALS, MAX_TRUST,
  ALLY_EVOLVE_TRUST, TERRITORY_RADIUS,
  RARITIES, ALLY_ABILITIES,
} from './config.js?v=20261222z';
import { clamp } from './utils.js?v=20261222z';

function $(id) {
  return document.getElementById(id);
}

function hexToRgba(hex, a) {
  const n = typeof hex === 'number' ? hex : parseInt(String(hex).replace('#', ''), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

function fmtTime(sec) {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

const REWARD_TAGS = {
  honey: 'Gift of Health',
  thickhide: 'Gift of Health',
  salmon: 'Gift of Health',
  regen: 'Gift of Health',
  claws: 'Gift of the Hunt',
  stride: 'Gift of the Hunt',
  breath: 'Gift of the Hunt',
  pelt: 'Gift of Health',
  quake: 'Gift of the Grizzly',
  frost: 'Gift of the Polar',
  shadow: 'Gift of the Black Bear',
  bamboo: 'Gift of the Panda',
  lullaby: 'Gift of the Sloth Bear',
  harmony: 'Gift of Harmony',
  blessing: 'Gift of Alliance',
  apple: 'Gift of Health',
  bread: 'Gift of the Hunt',
  lollipop: 'Gift of the Hunt',
  sunglasses: 'Gift of Health',
  trailmix: 'Gift of Alliance',
  goldenlollipop: 'Legendary Gift',
  moonstone: 'Legendary Gift',
};

const TOAST_COLORS = {
  info: '#f0b565',
  good: '#9ed58c',
  gold: '#f6d47a',
  danger: '#e2695a',
};

// Inline line-art icons so rewards never depend on system emoji fonts.
const REWARD_ICONS = {
  honey: '<path d="M8 10h12l-1.4 10h-9.2L8 10z"/><path d="M10 10V8a4 4 0 018 0v2"/><path d="M10 15h8"/>',
  thickhide: '<path d="M12 3l8 3v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6l8-3z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
  claws: '<path d="M7 5c-1 5 0 9 2 13"/><path d="M12 4c-1 5 0 10 2 14"/><path d="M17 5c-1 4 0 8 2 12"/>',
  stride: '<path d="M3 8h10a3 3 0 10-3-3"/><path d="M3 13h16a3 3 0 11-3 3"/><path d="M3 18h7"/>',
  breath: '<path d="M5 16a4 4 0 012-7 5 5 0 019-1 4 4 0 011 8H5z"/><path d="M12 16v4"/><path d="M9 20h6"/>',
  harmony: '<path d="M4 9h11a3 3 0 013 3"/><path d="M15 6l3 3-3 3"/><path d="M20 15H9a3 3 0 01-3-3"/><path d="M9 18l-3-3 3-3"/>',
  quake: '<path d="M3 20l7-12 4 7 2-3 5 8H3z"/><path d="M11 14l-2 3 3 1-2 2"/>',
  frost: '<path d="M12 3v18"/><path d="M4 7.5l16 9"/><path d="M20 7.5l-16 9"/><path d="M9.5 5L12 7l2.5-2M9.5 19l2.5-2 2.5 2"/>',
  shadow: '<path d="M20 15.5A8.5 8.5 0 019.5 4.8a8.5 8.5 0 1010.5 10.7z"/>',
  bamboo: '<path d="M8 21V4"/><path d="M16 21V5"/><path d="M8 9h8M8 14h8"/><path d="M8 6L5 3M16 8l3-3M8 13l-3 2M16 15l3 2"/>',
  lullaby: '<path d="M19 14.5A7.5 7.5 0 0111.5 7a7.5 7.5 0 108.7 8.7z"/><path d="M16 4h4l-4 4h4"/>',
  blessing: '<path d="M5 20c0-8 5.5-14 15-14 0 8.5-5.5 14-15 14z"/><path d="M5 20c3.5-5.5 7.5-8.5 11-10"/>',
  pelt: '<rect x="5" y="4" width="14" height="16" rx="4"/><path d="M9 9h6M9 13h6M9 17h4"/>',
  regen: '<path d="M12 21v-8"/><path d="M12 13C6 13 4 9 4 6c4 0 8 2 8 7z"/><path d="M12 15c0-4 3-7 8-7 0 4-3 7-8 7z"/>',
  salmon: '<path d="M3 12c3-4 7-6 11-5 3 1 5 3 6 5-1 2-3 4-6 5-4 1-8-1-11-5z"/><path d="M5 12L2 16M5 12L2 8"/><circle cx="16" cy="11.2" r="0.8"/>',
  apple: '<path d="M12 7c2-3 5-2 5-2 0 3-2 4-4 4"/><path d="M12 8c-1.5-2-5-2-6.5.5C3.8 11.5 6 19 12 20c6-1 8.2-8.5 6.5-11.5C17 6 13.5 6 12 8z"/>',
  bread: '<path d="M4 12c0-4 3.5-6 8-6s8 2 8 6c0 2-1.5 3-3 3v4H7v-4c-1.5 0-3-1-3-3z"/><path d="M8 9l1 2M12 8l1 2M16 9l1 2"/>',
  lollipop: '<circle cx="12" cy="9" r="5"/><path d="M12 14v7"/><path d="M9 7c2-2 5-2 6 1"/><path d="M10 11c2 1 4 0 4-2"/>',
  sunglasses: '<path d="M3 10h18"/><path d="M4 10l2 6h4l2-6"/><path d="M20 10l-2 6h-4l-2-6"/><path d="M9 13h6"/>',
  trailmix: '<path d="M5 8l4-3 3 2 3-2 4 3-1 10H6L5 8z"/><path d="M8 12c1 1 2 1 3 0M14 13c1 1 2 1 3 0"/><circle cx="10" cy="15" r="0.7"/><circle cx="14" cy="9" r="0.7"/>',
  goldenlollipop: '<circle cx="12" cy="9" r="5.2"/><path d="M12 14v7"/><path d="M9 7.5c2-2 5-2 6 1"/><path d="M10 11c2 1 4 0 4-2"/><path d="M18 4l.8 2.2L21 7l-2.2.8L18 10l-.8-2.2L15 7l2.2-.8z"/>',
  moonstone: '<path d="M15 4a7.5 7.5 0 100 15 6 6 0 010-15z"/><path d="M18 8l1 2 2 1-2 1-1 2-1-2-2-1 2-1z"/>',
};

function marketSvg() {
  return `<svg viewBox="0 0 64 64" width="58" height="58" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M14 24c3-11 33-11 36 0"/>
    <path d="M20 23c0-8 24-8 24 0"/>
    <path d="M20 24c0 13 24 13 24 0"/>
    <circle cx="26" cy="29" r="1.2" fill="currentColor" stroke="none"/>
    <circle cx="38" cy="29" r="1.2" fill="currentColor" stroke="none"/>
    <path d="M27 35c2.5 2.5 7.5 2.5 10 0"/>
    <path d="M12 56c2-8 12-11 20-11s18 3 20 11"/>
    <path d="M8 56h48"/>
    <path d="M48 31c4 0 6 3 6 7l-4 9h-7"/>
    <path d="M47 31c-2 2-3 5-2 8"/>
    <path d="M12 12l4 2-2 4-4-2z"/>
  </svg>`;
}

function iconSvg(id) {
  const inner = REWARD_ICONS[id] || REWARD_ICONS.blessing;
  return `<svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
}

export class UI {
  constructor(game) {
    this.game = game;
    this.el = {
      hud: $('hud'),
      day: $('hud-day'),
      phase: $('hud-phase'),
      timer: $('hud-timer'),
      enemies: $('hud-enemies'),
      zombies: $('hud-zombies'),
      hunters: $('hud-hunters'),
      zombiesLabel: $('hud-zombies-label'),
      huntersLabel: $('hud-hunters-label'),
      zHarpoon: $('hud-z-harpoon'),
      zSurge: $('hud-z-surge'),
      hHarpoon: $('hud-h-harpoon'),
      bossBar: $('boss-bar'),
      bossKicker: $('boss-kicker'),
      bossName: $('boss-name'),
      bossHpText: $('boss-hp-text'),
      bossHpFill: $('boss-hp-fill'),
      bossSub: $('boss-sub'),
      cutscene: $('cutscene'),
      cutsceneKicker: $('cutscene-kicker'),
      cutsceneTitle: $('cutscene-title'),
      cutsceneSub: $('cutscene-sub'),
      rotFlash: $('rot-flash'),
      hudStatus: $('hud-status'),
      vignette: $('vignette'),
      minimap: $('minimap'),
      nightFill: $('hud-night-fill'),
      formCards: $('form-cards'),
      comboHint: $('combo-hint'),
      hpText: $('hud-hp-text'),
      hpFill: $('hud-hp-fill'),
      hpBar: document.querySelector('.hp-bar'),
      regen: $('hud-regen'),
      alliesPanel: $('allies-panel'),
      alliesList: $('allies-list'),
      toasts: $('toasts'),
      banner: $('banner'),
      bannerKicker: $('banner-kicker'),
      bannerTitle: $('banner-title'),
      bannerSub: $('banner-sub'),
      channelPrompt: $('channel-prompt'),
      snareAlert: $('snare-alert'),
      snareAlertTime: $('snare-alert-time'),
      channelAnimal: $('channel-animal'),
      channelCalm: $('channel-calm'),
      channelCorrupt: $('channel-corrupt'),
      damageFlash: $('damage-flash'),
      btnMute: $('btn-mute'),
      start: $('overlay-start'),
      help: $('overlay-help'),
      btnHowto: $('btn-howto'),
      btnHelpClose: $('btn-help-close'),
      btnHelpBack: $('btn-help-back'),
      loadout: $('overlay-loadout'),
      loadoutEyebrow: $('loadout-eyebrow'),
      loadoutTitle: $('loadout-title'),
      loadoutSub: $('loadout-sub'),
      loadoutGrid: $('loadout-grid'),
      loadoutLocked: $('loadout-locked'),
      loadoutCount: $('loadout-count'),
      btnLoadoutConfirm: $('btn-loadout-confirm'),
      reward: $('overlay-reward'),
      rewardEyebrow: $('reward-eyebrow'),
      marketAvatar: $('market-avatar'),
      marketOffers: $('market-offers'),
      marketTitle: $('market-title'),
      marketSub: $('market-sub'),
      marketRecovery: $('market-recovery'),
      rewardAllies: $('reward-allies'),
      btnReward: $('btn-reward'),
      pause: $('overlay-pause'),
      defeat: $('overlay-defeat'),
      defeatStats: $('defeat-stats'),
      defeatLore: $('defeat-lore'),
      victory: $('overlay-victory'),
      victoryStats: $('victory-stats'),
      victoryGift: $('victory-gift'),
      victoryGiftIcon: $('victory-gift-icon'),
      victoryGiftTitle: $('victory-gift-title'),
      victoryGiftDesc: $('victory-gift-desc'),
    };

    this.cardEls = new Map();
    this.alliesSig = '';
    this.bannerTimer = null;
    this.bannerPriority = false;
    this.damageTimer = null;
    this.lastDayText = '';
    this.lastPhase = '';
    this.lastTimer = '';
    this.lastEnemies = '';
    this.lastHpText = '';
    this.lastZC = -1;
    this.lastHC = -1;
    this.channelKey = '';
    this.toasts = [];
    this.comboSig = '';
    this.comboBar = null;
    this.lastAllyMode = '';
    this.packBtns = [...document.querySelectorAll('.pack-btn')];
    this.mapCanvas = $('minimap');
    this.mapCtx = this.mapCanvas ? this.mapCanvas.getContext('2d') : null;
    this.cutsceneTimer = null;
    this.lastStatus = '';
    this.lastBossHp = '';

    this.activeForms = [...DEFAULT_FORMS];
    this.loadoutSlots = [...DEFAULT_FORMS];
    this.loadoutPending = null;
    this.loadoutUnlocked = new Set(DEFAULT_FORMS);
    this.loadoutDay = 1;

    this._buildFormCards(this.activeForms);
    this._bind();
  }

  _bind() {
    const g = this.game;
    $('btn-start').addEventListener('click', () => g.uiClickStart());
    this.el.btnHowto.addEventListener('click', () => {
      g.audio.init();
      g.audio.click();
      this.showHelp();
    });
    this.el.btnHelpClose.addEventListener('click', () => {
      g.audio.click();
      this.hideHelp();
    });
    this.el.btnHelpBack.addEventListener('click', () => {
      g.audio.click();
      this.hideHelp();
    });
    this.el.btnReward.addEventListener('click', () => g.uiClickReward());
    this.el.btnLoadoutConfirm.addEventListener('click', () => {
      const picked = this.loadoutSlots.filter((id) => this.loadoutUnlocked.has(id));
      if (picked.length < 3) return;
      g.uiClickLoadoutConfirm(picked.slice(0, 3));
    });
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && this.game.state === 'title' && !this.el.help.classList.contains('hidden')) {
        e.preventDefault();
        g.audio.click();
        this.hideHelp();
        return;
      }
      if (this.game.state !== 'loadout' || !this.loadoutPending) return;
      const slotIndex = ['Digit1', 'Digit2', 'Digit3'].indexOf(e.code);
      if (slotIndex >= 0) {
        e.preventDefault();
        this._assignLoadoutSlot(this.loadoutPending, slotIndex);
      }
    });
    for (const btn of this.packBtns) {
      btn.addEventListener('click', () => g.setAllyMode(btn.dataset.mode));
    }
    $('btn-resume').addEventListener('click', () => g.resume());
    $('btn-pause').addEventListener('click', () => g.pause());
    $('btn-pause-restart').addEventListener('click', () => g.uiClickRestart());
    $('btn-pause-menu').addEventListener('click', () => g.uiClickMenu());
    $('btn-defeat-night').addEventListener('click', () => g.uiClickRestartNight());
    $('btn-defeat-restart').addEventListener('click', () => g.uiClickRestart());
    $('btn-defeat-menu').addEventListener('click', () => g.uiClickMenu());
    $('btn-victory-restart').addEventListener('click', () => g.uiClickRestart());
    $('btn-victory-menu').addEventListener('click', () => g.uiClickMenu());
    this.el.btnMute.addEventListener('click', () => g.toggleMute());
  }

  _buildFormCards(forms) {
    this.activeForms = forms.slice(0, 3);
    this.el.formCards.innerHTML = '';
    this.cardEls.clear();
    this.activeForms.forEach((id, index) => {
      const form = FORMS[id];
      if (!form) return;
      const autoOnSwitch = !!form.autoOnSwitch;
      const card = document.createElement('div');
      card.className = `form-card${autoOnSwitch ? ' auto-cast' : ''}`;
      card.dataset.form = id;
      card.style.setProperty('--form-color', form.css);
      card.style.setProperty('--form-glow', hexToRgba(form.glow, 0.36));
      const chargeCount = autoOnSwitch ? 3 : 2;
      const chargeTitle = autoOnSwitch
        ? (form.id === 'panda' ? 'Bamboo spears' : 'Frost shards')
        : 'Ability charges';
      card.innerHTML = `
        <div class="fc-top">
          <span class="fc-key">${index + 1}</span>
          <span class="fc-swatch"></span>
          <span class="fc-name">${form.name}</span>
          <span class="fc-charges" title="${chargeTitle}">${'<i></i>'.repeat(chargeCount)}</span>
        </div>
        <div class="fc-title">${form.title}</div>
        <div class="fc-ability">
          <div class="fc-ability-name">${form.abilityName}</div>
          <div class="fc-ability-desc">${form.abilityDesc}</div>
          <div class="fc-cd ready"><i></i></div>
        </div>
      `;
      card.addEventListener('click', () => {
        if (this.game.state === 'playing' && this.game.player.alive) {
          this.game.player.setForm(id);
        }
      });
      this.el.formCards.appendChild(card);
      this.cardEls.set(id, {
        card,
        cdFill: card.querySelector('.fc-cd i'),
        cd: card.querySelector('.fc-cd'),
        chargeEls: [...card.querySelectorAll('.fc-charges i')],
      });
    });
  }

  setActiveForms(forms) {
    this._buildFormCards(forms);
  }

  // ------------------------------------------------------------------ overlays

  hideAllOverlays() {
    for (const key of ['start', 'help', 'loadout', 'reward', 'pause', 'defeat', 'victory']) {
      this.el[key].classList.add('hidden');
    }
  }

  showStart() {
    this.hideAllOverlays();
    this.el.start.classList.remove('hidden');
    this.el.hud.classList.add('hidden');
  }

  showHelp() {
    this.hideAllOverlays();
    this.el.help.classList.remove('hidden');
    this.el.hud.classList.add('hidden');
  }

  hideHelp() {
    this.el.help.classList.add('hidden');
    this.el.start.classList.remove('hidden');
    this.el.hud.classList.add('hidden');
  }

  showHud(show = true) {
    this.el.hud.classList.toggle('hidden', !show);
  }

  showPause() {
    this.el.pause.classList.remove('hidden');
  }

  hidePause() {
    this.el.pause.classList.add('hidden');
  }

  // --------------------------------------------------------------- cutscene

  showCutscene({ kicker = '', title = '', sub = '' } = {}) {
    this.el.cutsceneKicker.textContent = kicker;
    this.el.cutsceneTitle.textContent = title;
    this.el.cutsceneSub.textContent = sub;
    this.el.hud.classList.add('cinematic');
    this.el.bossBar.classList.add('hidden');
    clearTimeout(this.cutsceneTimer);
    this.el.cutscene.classList.remove('hidden');
    this.el.cutscene.classList.remove('active');
    this.el.cutscene.classList.remove('action');
    void this.el.cutscene.offsetWidth;
    requestAnimationFrame(() => this.el.cutscene.classList.add('active'));
  }

  setCutsceneAction(on) {
    this.el.cutscene.classList.toggle('action', !!on);
  }

  hideCutscene() {
    clearTimeout(this.cutsceneTimer);
    this.el.cutscene.classList.remove('active');
    this.el.cutscene.classList.remove('action');
    this.el.hud.classList.remove('cinematic');
    this.cutsceneTimer = setTimeout(() => {
      if (!this.el.cutscene.classList.contains('active')) {
        this.el.cutscene.classList.add('hidden');
      }
    }, 520);
  }

  hideBossBar() {
    this.el.bossBar.classList.add('hidden');
  }

  _updateBossBar(g) {
    const boss = g.activeBoss;
    const show = !!(boss && boss.alive && g.state === 'playing' && !g.cutscene && !g.dayEnding);
    this.el.bossBar.classList.toggle('hidden', !show);
    if (!show) return;
    const def = boss.def || {};
    const kicker = boss.faction === 'hunter' ? 'Hunter Boss' : 'Zombie Boss';
    if (this.el.bossKicker.textContent !== kicker) this.el.bossKicker.textContent = kicker;
    const name = def.bossName || 'Zombie Boss';
    if (this.el.bossName.textContent !== name) this.el.bossName.textContent = name;
    const sub = def.bossTitle || '';
    if (this.el.bossSub.textContent !== sub) this.el.bossSub.textContent = sub;
    const frac = clamp(boss.hp / boss.maxHp, 0, 1);
    this.el.bossHpFill.style.width = `${frac * 100}%`;
    const hpText = `${Math.ceil(boss.hp)} / ${Math.round(boss.maxHp)}`;
    if (hpText !== this.lastBossHp) {
      this.lastBossHp = hpText;
      this.el.bossHpText.textContent = hpText;
    }
  }

  // ------------------------------------------------------------------ loadout

  showLoadout(day, game) {
    this.hideAllOverlays();
    this.loadoutDay = day;
    this.loadoutUnlocked = new Set(game.unlockedForms);
    this.loadoutPending = null;
    const slots = [];
    for (const id of game.selectedForms || []) {
      if (this.loadoutUnlocked.has(id) && !slots.includes(id) && slots.length < 3) slots.push(id);
    }
    for (const id of FORM_ORDER) {
      if (slots.length >= 3) break;
      if (this.loadoutUnlocked.has(id) && !slots.includes(id)) slots.push(id);
    }
    for (const id of DEFAULT_FORMS) {
      if (slots.length >= 3) break;
      if (!slots.includes(id)) slots.push(id);
    }
    this.loadoutSlots = slots.slice(0, 3);

    this.el.loadoutEyebrow.textContent = `Prepare for Night ${day} of ${MAX_DAYS}`;
    this.el.loadoutTitle.textContent = day === 1 ? 'Choose three forms' : 'Choose tonight\'s three forms';
    this.el.loadoutSub.textContent = 'Click a form, then press 1, 2 or 3 to place it in that slot (or use the slot buttons on the card). In battle, 1, 2 and 3 switch to those same slots — chain different forms for Combos.';
    this._renderLoadout();
    this.el.loadout.classList.remove('hidden');
  }

  _renderLoadout() {
    const slots = this.loadoutSlots;
    const unlockedIds = FORM_ORDER.filter((id) => this.loadoutUnlocked.has(id));
    const lockedIds = FORM_ORDER.filter((id) => !this.loadoutUnlocked.has(id));
    const grid = this.el.loadoutGrid;
    grid.innerHTML = '';
    grid.className = `loadout-grid count-${Math.min(5, Math.max(3, unlockedIds.length))}`;
    const wrap = this.el.loadout.querySelector('.loadout-wrap');
    if (wrap) wrap.classList.toggle('compact', unlockedIds.length <= 3);

    // Only unlocked forms appear as cards; locked ones live in a quiet hint
    // pill below the grid so the screen stays airy with the starting three.
    for (const id of unlockedIds) {
      const form = FORMS[id];
      const order = slots.indexOf(id);
      const selected = order >= 0;
      const pending = this.loadoutPending === id;
      const card = document.createElement('div');
      card.dataset.form = id;
      card.className = `loadout-card${selected ? ' selected' : ''}${pending ? ' pending' : ''}`;
      card.style.setProperty('--form-color', form.css);
      card.style.setProperty('--form-glow', hexToRgba(form.glow, 0.42));
      const pickLabel = pending ? (selected ? 'Move to slot:' : 'Place in slot:') : '';
      card.innerHTML = `
        <div class="lc-head">
          <span class="lc-swatch"></span>
          <span class="lc-name">${form.name}</span>
          <span class="lc-badge">${selected ? `Slot ${order + 1}` : 'Unassigned'}</span>
        </div>
        <div class="lc-title">${form.title}</div>
        <div class="lc-line"><b>Passive</b> ${form.passives}</div>
        <div class="lc-ability"><b>${form.abilityName}${form.autoOnSwitch ? ' (auto on switch)' : ''}</b> — ${form.abilityDesc}</div>
        <div class="lc-meta">${form.autoOnSwitch
          ? `Switch cooldown ${form.abilityCooldown}s · auto-cast + 3 ${form.id === 'panda' ? 'bamboo spears' : 'frost shards'}`
          : `Cooldown ${form.abilityCooldown}s · 2 charges`}</div>
        <div class="lc-slot-pick">
          <span>${pickLabel}</span>
          <button type="button" data-slot="0" title="Assign to Slot 1 (key 1)">1</button>
          <button type="button" data-slot="1" title="Assign to Slot 2 (key 2)">2</button>
          <button type="button" data-slot="2" title="Assign to Slot 3 (key 3)">3</button>
        </div>
      `;
      card.addEventListener('click', () => {
        this.loadoutPending = this.loadoutPending === id ? null : id;
        this._renderLoadout();
      });
      card.querySelectorAll('.lc-slot-pick button').forEach((btn) => {
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          this._assignLoadoutSlot(id, Number(btn.dataset.slot));
        });
      });
      grid.appendChild(card);
    }

    if (lockedIds.length > 0) {
      const names = lockedIds.map((id) => FORMS[id].name).join(' · ');
      this.el.loadoutLocked.classList.remove('hidden');
      this.el.loadoutLocked.innerHTML = `
        <span class="locked-dot"></span>
        <span><b>${lockedIds.length} form${lockedIds.length === 1 ? '' : 's'} still hidden:</b> ${names} — recover DNA from Poachers during a night.</span>
      `;
    } else {
      this.el.loadoutLocked.classList.add('hidden');
      this.el.loadoutLocked.innerHTML = '';
    }

    if (this.loadoutPending && FORMS[this.loadoutPending]) {
      const pendingName = FORMS[this.loadoutPending].name;
      const inSlots = this.loadoutSlots.includes(this.loadoutPending);
      this.el.loadoutCount.textContent = `${inSlots ? 'Move' : 'Place'} ${pendingName}: press 1, 2 or 3`;
    } else {
      this.el.loadoutCount.textContent = `Slots: ${this.loadoutSlots
        .map((id, i) => `${i + 1} ${FORMS[id]?.name || '?'}`)
        .join(' · ')}`;
    }
    this.el.btnLoadoutConfirm.disabled = this.loadoutSlots.filter((id) => this.loadoutUnlocked.has(id)).length < 3;
  }

  _assignLoadoutSlot(id, slotIndex) {
    if (!this.loadoutUnlocked.has(id)) return;
    if (slotIndex < 0 || slotIndex > 2) return;
    const slots = this.loadoutSlots;
    const existing = slots.indexOf(id);
    if (existing === slotIndex) {
      this.loadoutPending = null;
      this._renderLoadout();
      return;
    }
    if (existing >= 0) {
      // already slotted elsewhere: swap the two slots
      const other = slots[slotIndex];
      slots[slotIndex] = id;
      slots[existing] = other;
    } else {
      // unassigned form replaces whoever sits in the target slot
      slots[slotIndex] = id;
    }
    this.loadoutPending = null;
    this._renderLoadout();
  }

  showMarket({ day, offers, allyNotes = [], recovery = null }) {
    this.hideAllOverlays();
    this.marketDay = day;
    this.marketChosen = -1;
    this.el.rewardEyebrow.textContent = `Dawn breaks — Night ${day} survived`;
    if (this.el.marketRecovery) {
      if (recovery) {
        this.el.marketRecovery.textContent = recovery.healed > 0
          ? `Dawn rest: +${recovery.healed} health  ·  standard +${recovery.amount} each night`
          : `Dawn rest: health already full  ·  standard +${recovery.amount} each night`;
        this.el.marketRecovery.classList.remove('hidden');
      } else {
        this.el.marketRecovery.classList.add('hidden');
      }
    }
    this.el.marketSub.textContent = day >= 9
      ? '"Last dawn before the final night. Pick one — you can change your pick until you press Continue."'
      : '"Dawn\'s wares, fresh for the road. Pick one — you can change your pick until you press Continue."';
    if (this.el.marketAvatar) this.el.marketAvatar.innerHTML = marketSvg();
    this.el.rewardAllies.innerHTML = allyNotes
      .map((line) => `<div class="reward-ally-line">${line}</div>`)
      .join('');
    this.el.btnReward.disabled = true;
    this.el.btnReward.textContent = `Choose a boon to continue to Night ${day + 1}`;

    const grid = this.el.marketOffers;
    grid.innerHTML = '';
    offers.forEach((item, index) => {
      const rarity = RARITIES[item.rarity] || RARITIES.common;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'market-card';
      card.dataset.rarity = rarity.id;
      card.dataset.index = String(index);
      card.style.setProperty('--reward-color', item.color || rarity.color);
      card.style.setProperty('--rarity-color', rarity.color);
      card.innerHTML = `
        <div class="mc-top">
          <span class="mc-icon">${iconSvg(item.id)}</span>
          <span class="mc-rarity">${rarity.name}</span>
        </div>
        <div class="mc-title">${item.title}</div>
        <div class="mc-desc">${item.desc}</div>
        <div class="mc-foot">${REWARD_TAGS[item.id] || 'Dawn boon'}</div>
      `;
      card.addEventListener('click', () => this.game.uiClickMarketOffer(index));
      grid.appendChild(card);
    });

    this.el.reward.classList.remove('hidden');
  }

  markMarketChosen(index) {
    this.marketChosen = index;
    const cards = [...this.el.marketOffers.querySelectorAll('.market-card')];
    cards.forEach((card, i) => {
      const chosen = i === index;
      card.classList.toggle('chosen', chosen);
      card.classList.remove('passed');
      card.disabled = false;
      card.setAttribute('aria-pressed', chosen ? 'true' : 'false');
    });
    const title = cards[index]?.querySelector('.mc-title')?.textContent || 'boon';
    this.el.btnReward.disabled = false;
    this.el.btnReward.textContent = `Continue to Night ${(this.marketDay || 1) + 1}`;
    this.el.marketSub.textContent = `"${title} selected — click another boon to change your pick; it is kept when you continue."`;
  }

  showVictory(stats, finalReward) {
    this.hideAllOverlays();
    this.el.victoryStats.innerHTML = this._statsHtml(stats);
    this.el.victoryGiftIcon.innerHTML = iconSvg(finalReward.id);
    this.el.victoryGiftTitle.textContent = finalReward.title;
    this.el.victoryGiftDesc.textContent = finalReward.desc;
    this.el.victoryGift.style.setProperty('--reward-color', finalReward.color);
    this.el.victory.classList.remove('hidden');
  }

  showDefeat(stats, lore) {
    this.hideAllOverlays();
    this.el.defeatStats.innerHTML = this._statsHtml(stats);
    if (lore) this.el.defeatLore.textContent = lore;
    this.el.defeat.classList.remove('hidden');
  }

  _statsHtml(stats) {
    return stats
      .map((s) => `<div class="stat"><b>${s.value}</b><span>${s.label}</span></div>`)
      .join('');
  }

  // -------------------------------------------------------------------- toasts

  toast(text, kind = 'info', duration = 3.4) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.style.setProperty('--toast-color', TOAST_COLORS[kind] || TOAST_COLORS.info);
    el.textContent = text;
    this.el.toasts.appendChild(el);
    while (this.el.toasts.children.length > 4) {
      this.el.toasts.firstChild.remove();
    }
    const timer = setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 420);
    }, duration * 1000);
    this.toasts.push({ el, timer });
  }

  clearToasts() {
    for (const t of this.toasts) {
      clearTimeout(t.timer);
      t.el.remove();
    }
    this.toasts = [];
  }

  // -------------------------------------------------------------------- banner

  banner(kicker, title, sub = '', duration = 3.2, priority = false) {
    // Priority banners (like a newly unlocked bear) stay on top and are not
    // overwritten by regular pop-up banners while they are on screen.
    if (this.bannerPriority && !priority) return;
    this.el.bannerKicker.textContent = kicker;
    this.el.bannerTitle.textContent = title;
    this.el.bannerSub.textContent = sub;
    this.bannerPriority = !!priority;
    this.el.banner.classList.toggle('priority', !!priority);
    this.el.banner.classList.remove('hidden');
    requestAnimationFrame(() => this.el.banner.classList.add('show'));
    clearTimeout(this.bannerTimer);
    if (duration > 0) {
      this.bannerTimer = setTimeout(() => this.hideBanner(), duration * 1000);
    }
  }

  hideBanner() {
    clearTimeout(this.bannerTimer);
    this.bannerPriority = false;
    this.el.banner.classList.remove('show');
    this.el.banner.classList.remove('priority');
    setTimeout(() => {
      if (!this.el.banner.classList.contains('show')) this.el.banner.classList.add('hidden');
    }, 500);
  }

  // -------------------------------------------------------------- small things

  onFormChanged(formId) {
    const entry = this.cardEls.get(formId);
    if (!entry) return;
    entry.card.classList.remove('morphing');
    void entry.card.offsetWidth;
    entry.card.classList.add('morphing');
    setTimeout(() => entry.card.classList.remove('morphing'), 560);
  }

  flashDamage(strength) {
    this.el.damageFlash.style.opacity = String(strength);
    clearTimeout(this.damageTimer);
    this.damageTimer = setTimeout(() => {
      this.el.damageFlash.style.opacity = '0';
    }, 130);
  }

  spawnFloat(pos, text, kind = '') {
    this.game.fx.damageText(pos, text, kind);
  }

  setMuted(muted) {
    this.el.btnMute.classList.toggle('muted', muted);
    this.el.btnMute.title = muted ? 'Unmute (M)' : 'Mute (M)';
  }

  updateChannelPrompt(target, player) {
    if (!target) {
      if (this.channelKey !== '') {
        this.el.channelPrompt.classList.add('hidden');
        this.channelKey = '';
      }
      return;
    }
    const key = `${target.name}`;
    if (key !== this.channelKey) {
      this.channelKey = key;
      this.el.channelAnimal.textContent = target.name;
    }
    this.el.channelPrompt.classList.remove('hidden');
    this.el.channelCalm.style.width = `${clamp(target.calm / 100, 0, 1) * 100}%`;
    this.el.channelCorrupt.style.width = `${clamp(target.corruption / 100, 0, 1) * 100}%`;
  }

  // --------------------------------------------------------------- hud refresh

  updateHud() {
    const g = this.game;
    const p = g.player;
    const dir = g.nightDirector;

    // day
    const dayText = `Day ${g.day}`;
    if (dayText !== this.lastDayText) {
      this.lastDayText = dayText;
      this.el.day.textContent = dayText;
    }

    // phase
    const phaseText = g.phaseLabel || 'Night';
    if (phaseText !== this.lastPhase) {
      this.lastPhase = phaseText;
      this.el.phase.textContent = phaseText;
    }

    // survival timer + progress
    const duration = dir ? dir.duration : 0;
    const left = g.dayEnding || !dir ? 0 : Math.max(0, dir.timeLeft);
    const timerText = g.dayEnding ? 'Dawn' : fmtTime(left);
    if (timerText !== this.lastTimer) {
      this.lastTimer = timerText;
      this.el.timer.textContent = timerText;
    }
    const progress = duration > 0 ? clamp(1 - left / duration, 0, 1) : 0;
    this.el.nightFill.style.width = `${progress * 100}%`;

    // faction counts / threats
    let zCount = 0;
    let hCount = 0;
    for (const e of g.enemies) {
      if (!e.alive) continue;
      if (e.faction === 'hunter') hCount++;
      else zCount++;
    }
    const total = zCount + hCount;
    let enemyText;
    if (g.dayEnding) enemyText = 'The factions fall back';
    else if (g.phaseLabel === 'Dusk') enemyText = 'The factions are gathering';
    else enemyText = `${total} threat${total === 1 ? '' : 's'} remain`;
    if (enemyText !== this.lastEnemies) {
      this.lastEnemies = enemyText;
      this.el.enemies.textContent = enemyText;
    }
    if (zCount !== this.lastZC) {
      this.lastZC = zCount;
      this.el.zombies.textContent = String(zCount);
      this.el.zombiesLabel.textContent = zCount === 1 ? 'infected' : 'infected';
    }
    if (hCount !== this.lastHC) {
      this.lastHC = hCount;
      this.el.hunters.textContent = String(hCount);
      this.el.huntersLabel.textContent = hCount === 1 ? 'hunter' : 'hunters';
    }
    this.el.zHarpoon.classList.toggle('hidden', !g.factions.zombie.harpoonUnlocked);
    this.el.hHarpoon.classList.toggle('hidden', !g.factions.hunter.harpoonUnlocked);
    this.el.zSurge.classList.toggle('hidden', !(g.factions.zombie.surgeUntil > g.time));

    this._updateBossBar(g);

    // health
    const ratio = clamp(p.hp / p.maxHp, 0, 1);
    this.el.hpFill.style.width = `${ratio * 100}%`;
    const hpText = `${Math.ceil(p.hp)} / ${Math.round(p.maxHp)}`;
    if (hpText !== this.lastHpText) {
      this.lastHpText = hpText;
      this.el.hpText.textContent = hpText;
    }
    this.el.hpBar.classList.toggle('low', ratio < 0.3);
    this.el.vignette.classList.toggle('danger', ratio < 0.3 && p.alive && g.state === 'playing');
    const regenParts = [];
    if (p.regen > 0) regenParts.push(`Regrowth +${p.regen.toFixed(1)}/s`);
    if (p.healEvery > 0) regenParts.push(`Boon heal +${p.healEveryAmount}/${p.healEvery}s`);
    if (regenParts.length > 0) {
      this.el.regen.classList.remove('hidden');
      this.el.regen.textContent = regenParts.join(' · ');
    } else {
      this.el.regen.classList.add('hidden');
    }

    // rot / snare feedback
    const rotRatio = clamp((p.rotTimer || 0) / 4.5, 0, 1);
    this.el.rotFlash.style.opacity = String(rotRatio * 0.45);
    let status = '';
    if (p.rootTimer > 0) status += `Snared ${p.rootTimer.toFixed(1)}s`;
    const trapped = p.alive && g.state === 'playing' && p.rootTimer > 0;
    this.el.snareAlert.classList.toggle('hidden', !trapped);
    if (trapped) this.el.snareAlertTime.textContent = `${p.rootTimer.toFixed(1)}s`;
    if (p.rotTimer > 0) status += `${status ? ' · ' : ''}Rot ${p.rotTimer.toFixed(1)}s`;
    if (g.hasteTimer > 0) status += `${status ? ' · ' : ''}Pack Howl +28% hit speed ${g.hasteTimer.toFixed(1)}s`;
    const activeFormDef = FORMS[p.formId];
    const autoStrikesLeft = p.getAutoStrikes(p.formId);
    if (activeFormDef && activeFormDef.autoOnSwitch && autoStrikesLeft > 0) {
      status += `${status ? ' · ' : ''}${p.formId === 'panda' ? 'Bamboo spears' : 'Frost shards'} ${autoStrikesLeft}`;
    }
    if (status !== this.lastStatus) {
      this.lastStatus = status;
      this.el.hudStatus.textContent = status;
      this.el.hudStatus.classList.toggle('hidden', !status);
    }

    // form cards, charges and combo readiness
    const info = p.getRechargeInfo();
    for (const [id, entry] of this.cardEls) {
      const active = id === p.formId;
      entry.card.classList.toggle('active', active);
      const formDef = FORMS[id];
      if (formDef && formDef.autoOnSwitch) {
        const ps = p.getSwitchInfo(id);
        entry.cdFill.style.width = `${ps.progress * 100}%`;
        entry.cd.classList.toggle('ready', ps.ready);
        const shards = active ? p.getAutoStrikes(id) : (ps.ready ? 3 : 0);
        entry.chargeEls.forEach((el, i) => {
          el.classList.toggle('filled', i < shards);
        });
        const combo = !active && ps.ready ? p.getActiveCombo(id) : null;
        entry.card.classList.toggle('combo-ready', !!combo);
        entry.card.classList.toggle('cooling', !active && !ps.ready);
      } else {
        entry.cdFill.style.width = `${info.progress * 100}%`;
        entry.cd.classList.toggle('ready', info.charges > 0);
        entry.chargeEls.forEach((el, i) => {
          el.classList.toggle('filled', i < info.charges);
        });
        const combo = !active && p.abilityCharges > 0 ? p.getActiveCombo(id) : null;
        entry.card.classList.toggle('combo-ready', !!combo);
        entry.card.classList.remove('cooling');
      }
    }

    this._updateComboHint(g);

    // allies panel + pack command
    this._updateAllies(g);
    this._updatePackCommand(g);

    this._drawMinimap(g);
  }

  _drawMinimap(g) {
    const ctx = this.mapCtx;
    if (!ctx) return;
    const canvas = this.mapCanvas;
    const W = canvas.width;
    const H = canvas.height;
    const cx = W / 2;
    const cy = H / 2;
    const R = 68;
    const scale = R / TERRITORY_RADIUS;
    const px = (x) => cx + x * scale;
    const py = (z) => cy + z * scale;

    ctx.clearRect(0, 0, W, H);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.clip();

    const bg = ctx.createRadialGradient(cx, cy, 4, cx, cy, R);
    bg.addColorStop(0, '#17281b');
    bg.addColorStop(0.72, '#101c14');
    bg.addColorStop(1, '#0a110d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // range rings + cardinal cross (North is up = -Z)
    ctx.strokeStyle = 'rgba(255,235,200,0.08)';
    ctx.lineWidth = 1;
    for (const rr of [R * 0.5, R * 0.78]) {
      ctx.beginPath();
      ctx.arc(cx, cy, rr, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy);
    ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R);
    ctx.stroke();

    // bamboo groves and walls
    for (const zone of g.bambooZones) {
      if (zone.lifetime <= 0) continue;
      ctx.fillStyle = 'rgba(168,224,138,0.10)';
      ctx.beginPath();
      ctx.arc(px(zone.x), py(zone.z), zone.radius * scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(168,224,138,0.42)';
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(168,224,138,0.6)';
    for (const w of g.bambooWalls) {
      if (!w.alive) continue;
      ctx.fillRect(px(w.x) - 1, py(w.z) - 1, 2, 2);
    }

    // DNA pickups
    for (const p of g.pickups) {
      if (!p.alive) continue;
      const x = px(p.x);
      const y = py(p.z);
      ctx.fillStyle = '#fff4d8';
      ctx.beginPath();
      ctx.moveTo(x, y - 3.4); ctx.lineTo(x + 3.4, y); ctx.lineTo(x, y + 3.4); ctx.lineTo(x - 3.4, y);
      ctx.closePath();
      ctx.fill();
    }

    // wild animals + rabbits
    ctx.fillStyle = 'rgba(236,222,196,0.8)';
    for (const w of g.wildAnimals) {
      if (!w.alive) continue;
      ctx.beginPath();
      ctx.arc(px(w.x), py(w.z), 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    for (const r of g.rabbits) {
      if (!r.alive) continue;
      ctx.fillRect(px(r.x) - 0.9, py(r.z) - 0.9, 1.8, 1.8);
    }

    // allies
    for (const a of g.allies) {
      if (!a.alive) continue;
      ctx.fillStyle = a.evolved ? '#ffe6a3' : '#8ed081';
      ctx.beginPath();
      ctx.arc(px(a.x), py(a.z), 2.7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }

    // enemies: zombies green circles, hunters orange triangles, boss ringed
    for (const e of g.enemies) {
      if (!e.alive) continue;
      const x = px(e.x);
      const y = py(e.z);
      if (e.isBoss) {
        const hunterBoss = e.faction === 'hunter';
        ctx.fillStyle = hunterBoss ? '#ffd27a' : '#c9b6ff';
        ctx.beginPath();
        ctx.arc(x, y, 5.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = hunterBoss ? '#ff6a4a' : '#a8ff6b';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(x, y, 7.4, 0, Math.PI * 2);
        ctx.stroke();
      } else if (e.faction === 'hunter') {
        ctx.fillStyle = '#ffb45a';
        ctx.beginPath();
        ctx.moveTo(x, y - 3.4);
        ctx.lineTo(x + 3.1, y + 2.4);
        ctx.lineTo(x - 3.1, y + 2.4);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillStyle = '#9ed36a';
        ctx.beginPath();
        ctx.arc(x, y, 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    // territory ring
    ctx.strokeStyle = 'rgba(240,181,101,0.4)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.stroke();

    // compass ticks + four directions
    ctx.strokeStyle = 'rgba(255,235,200,0.25)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const x1 = cx + Math.cos(a) * R;
      const y1 = cy + Math.sin(a) * R;
      const x2 = cx + Math.cos(a) * (R + 4);
      const y2 = cy + Math.sin(a) * (R + 4);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
    const dirs = [
      ['N', 0, -1, '#ffd393'],
      ['E', 1, 0, '#d8d2c4'],
      ['S', 0, 1, '#d8d2c4'],
      ['W', -1, 0, '#d8d2c4'],
    ];
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 11px "Segoe UI", system-ui, sans-serif';
    for (const [label, dx, dy, color] of dirs) {
      ctx.fillStyle = color;
      ctx.fillText(label, cx + dx * 80, cy + dy * 80);
    }

    // player arrow (always on top; direction matches world facing)
    const p = g.player;
    if (p && p.alive) {
      const x = px(p.group.position.x);
      const y = py(p.group.position.z);
      const fx = Math.sin(p.facing);
      const fz = Math.cos(p.facing);
      const rx = -fz;
      const rz = fx;
      ctx.fillStyle = '#fff4d6';
      ctx.strokeStyle = 'rgba(0,0,0,0.65)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x + fx * 6.5, y + fz * 6.5);
      ctx.lineTo(x - fx * 3.6 + rx * 3.8, y - fz * 3.6 + rz * 3.8);
      ctx.lineTo(x - fx * 3.6 - rx * 3.8, y - fz * 3.6 - rz * 3.8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  _updatePackCommand(g) {
    const mode = g.allyMode || 'aggression';
    if (mode === this.lastAllyMode) return;
    this.lastAllyMode = mode;
    for (const btn of this.packBtns) {
      btn.classList.toggle('active', btn.dataset.mode === mode);
    }
  }

  _updateComboHint(g) {
    const p = g.player;
    const autoEntryReady = p.activeForms.some((id) => FORMS[id]?.autoOnSwitch
      && p.formId !== id
      && p.getSwitchInfo(id).ready);
    const active = g.state === 'playing' && !g.dayEnding && p.alive
      && p.lastAbilityForm
      && (g.time - p.lastAbilityAt) <= p.getComboWindow()
      && (p.abilityCharges > 0 || autoEntryReady);
    if (!active) {
      if (this.comboSig !== '') {
        this.comboSig = '';
        this.comboBar = null;
        this.el.comboHint.classList.add('hidden');
      }
      return;
    }
    const pairs = [];
    for (const id of p.activeForms) {
      if (id === p.lastAbilityForm || !FORMS[id]) continue;
      const formDef = FORMS[id];
      if (formDef?.autoOnSwitch) {
        if (p.formId === id || !p.getSwitchInfo(id).ready) continue;
      } else if (p.abilityCharges <= 0) {
        continue;
      }
      const c = p.getActiveCombo(id);
      if (c) pairs.push(`${FORMS[id].name}: ${c.name}`);
    }
    if (pairs.length === 0) {
      this.el.comboHint.classList.add('hidden');
      this.comboSig = '';
      return;
    }
    const remaining = Math.max(0, p.getComboWindow() - (g.time - p.lastAbilityAt));
    const sig = `${p.lastAbilityForm}|${p.activeForms.join(',')}|${pairs.join(';')}`;
    if (sig !== this.comboSig) {
      this.comboSig = sig;
      this.el.comboHint.innerHTML = `
        <span class="combo-kicker">Combo window</span>
        <span class="combo-paths">${FORMS[p.lastAbilityForm].name} → ${pairs.join(' · ')}</span>
        <span class="combo-bar"><i></i></span>
      `;
      this.comboBar = this.el.comboHint.querySelector('.combo-bar i');
    }
    this.el.comboHint.classList.remove('hidden');
    if (this.comboBar) {
      this.comboBar.style.width = `${clamp(remaining / p.getComboWindow(), 0, 1) * 100}%`;
    }
  }

  _updateAllies(g) {
    const roster = g.roster;
    if (!roster || roster.length === 0) {
      if (this.alliesSig !== 'empty') {
        this.alliesSig = 'empty';
        this.el.alliesPanel.classList.add('hidden');
      }
      return;
    }
    const sig = roster
      .map((e) => `${e.id}:${e.trust}:${e.joinDay}:${e.downedToday ? 1 : 0}`)
      .join('|') + `|d${g.day}`;
    if (sig === this.alliesSig) return;
    this.alliesSig = sig;

    this.el.alliesPanel.classList.remove('hidden');
    const rows = roster.map((e) => {
      const def = ANIMALS[e.species];
      const pending = e.joinDay > g.day;
      const down = !!e.downedToday;
      const evolved = e.trust >= ALLY_EVOLVE_TRUST;
      const cls = [pending ? 'pending' : down ? 'down' : '', evolved ? 'evolved' : ''].filter(Boolean).join(' ');
      const speciesText = pending
        ? `${def.name} · joins next night`
        : down
          ? `${def.name} · returns at dawn`
          : `${def.name}${evolved ? ' · Guardian' : ''}`;
      const trust = '★'.repeat(clamp(e.trust, 1, MAX_TRUST));
      const ability = ALLY_ABILITIES[e.species];
      const abilityTitle = ability ? `${ability.name}: ${ability.desc}` : '';
      const abilityTag = ability
        ? `<span class="ally-ability" title="${abilityTitle}">${ability.name}</span>`
        : '';
      return `<div class="ally-row ${cls}" style="--ally-color:${def.css}" title="${abilityTitle}">
        <span class="ally-dot"></span>
        <span class="ally-name">${e.name}</span>
        <span class="ally-species">${speciesText}</span>
        ${abilityTag}
        <span class="ally-trust">${trust}</span>
      </div>`;
    }).join('');
    this.el.alliesList.innerHTML = rows;
  }

  resetRunUi() {
    this.clearToasts();
    this.hideBanner();
    this.alliesSig = '';
    this.lastDayText = '';
    this.lastPhase = '';
    this.lastTimer = '';
    this.lastEnemies = '';
    this.lastHpText = '';
    this.lastZC = -1;
    this.lastHC = -1;
    this.channelKey = '';
    this.comboSig = '';
    this.comboBar = null;
    this.lastAllyMode = '';
    this.lastStatus = '';
    this.lastBossHp = '';
    this.el.channelPrompt.classList.add('hidden');
    this.el.snareAlert.classList.add('hidden');
    this.el.comboHint.classList.add('hidden');
    this.el.comboHint.innerHTML = '';
    this.el.bossBar.classList.add('hidden');
    this.el.hudStatus.classList.add('hidden');
    this.el.rotFlash.style.opacity = '0';
    this.el.vignette.classList.remove('danger');
    clearTimeout(this.cutsceneTimer);
    this.el.cutscene.classList.remove('active');
    this.el.cutscene.classList.remove('action');
    this.el.cutscene.classList.add('hidden');
    this.el.hud.classList.remove('cinematic');
  }
}
