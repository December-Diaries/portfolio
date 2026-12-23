// Keyboard + mouse input.
// During gameplay the pointer is locked to the canvas: the cursor disappears
// and raw mouse movement rotates the camera. When overlays open, the game
// releases pointer lock so the cursor is free to click buttons. If pointer
// lock is unavailable, dragging with the left button orbits the camera.

export class Input {
  constructor(canvas, { onPause, onUnlock } = {}) {
    this.canvas = canvas;
    this.onPause = onPause || (() => {});
    this.onUnlock = onUnlock || (() => {});
    this.enabled = false;

    this.keys = new Set();
    this.pressed = new Set();

    this.mouseDX = 0;
    this.mouseDY = 0;
    this.wheel = 0;

    this.locked = false;
    this.leftDown = false;
    this.dragging = false;
    this.dragDist = 0;
    this.lastX = 0;
    this.lastY = 0;

    this.attackQueued = false;
    this.abilityQueued = false;

    this._bind();
  }

  _bind() {
    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyP' && !e.repeat) {
        this.onPause();
        return;
      }
      if (e.code === 'Escape' && !this.locked) {
        if (!e.repeat) this.onPause();
        return;
      }
      if (!this.enabled) {
        // Keep held movement keys tracked across cutscenes/overlays so the
        // player never has to release and re-press W/A/S/D after an overlay.
        this.keys.add(e.code);
        return;
      }
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) {
        e.preventDefault();
      }
      if (!e.repeat) this.pressed.add(e.code);
      this.keys.add(e.code);
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      this.leftDown = false;
      this.dragging = false;
    });

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    this.canvas.addEventListener('mousedown', (e) => {
      if (!this.enabled) return;
      if (e.button === 0) {
        if (this.locked) {
          this.attackQueued = true;
        } else {
          this.leftDown = true;
          this.dragging = false;
          this.dragDist = 0;
          this.lastX = e.clientX;
          this.lastY = e.clientY;
        }
      } else if (e.button === 2) {
        this.abilityQueued = true;
        e.preventDefault();
      }
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.enabled) return;
      if (this.locked) {
        // Pointer-locked mouse-look: no cursor, raw movement rotates camera.
        this.mouseDX += e.movementX || 0;
        this.mouseDY += e.movementY || 0;
      } else if (this.leftDown) {
        // Fallback when pointer lock is unavailable: drag to orbit.
        const dx = e.clientX - this.lastX;
        const dy = e.clientY - this.lastY;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
        this.dragDist += Math.abs(dx) + Math.abs(dy);
        if (this.dragDist > 5) this.dragging = true;
        if (this.dragging) {
          this.mouseDX += dx;
          this.mouseDY += dy;
        }
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0 && !this.locked && this.leftDown) {
        this.leftDown = false;
        if (this.enabled && !this.dragging) this.attackQueued = true;
        this.dragging = false;
      }
    });

    this.canvas.addEventListener('wheel', (e) => {
      if (!this.enabled) return;
      this.wheel += e.deltaY;
      e.preventDefault();
    }, { passive: false });

    this.canvas.addEventListener('click', () => {
      if (this.enabled && !this.locked) this.requestLock();
    });

    document.addEventListener('pointerlockchange', () => {
      const wasLocked = this.locked;
      this.locked = document.pointerLockElement === this.canvas;
      // A pending lock request can resolve after an overlay has already
      // opened (e.g. boss cutscene/dawn). Never hold the cursor over a menu.
      if (this.locked && !this.enabled) {
        try { document.exitPointerLock(); } catch { /* ignore */ }
        this.locked = false;
      }
      this.canvas.style.cursor = this.locked ? 'none' : 'crosshair';
      if (wasLocked && !this.locked) this.onUnlock();
    });
  }

  requestLock() {
    if (!this.enabled || this.locked) return;
    try {
      const res = this.canvas.requestPointerLock?.();
      if (res && typeof res.catch === 'function') res.catch(() => {});
    } catch { /* pointer lock may be unavailable */ }
  }

  exitLock() {
    try {
      if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    } catch { /* ignore */ }
    this.locked = false;
    this.canvas.style.cursor = 'crosshair';
  }

  isDown(code) {
    return this.keys.has(code);
  }

  wasPressed(code) {
    return this.pressed.has(code);
  }

  consumeAttack() {
    if (this.attackQueued || this.wasPressed('Space') || this.wasPressed('KeyJ')) {
      this.attackQueued = false;
      return true;
    }
    return false;
  }

  consumeAbility() {
    if (this.abilityQueued || this.wasPressed('KeyF') || this.wasPressed('KeyK')) {
      this.abilityQueued = false;
      return true;
    }
    return false;
  }

  consumeLook() {
    const out = { dx: this.mouseDX, dy: this.mouseDY, wheel: this.wheel };
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.wheel = 0;
    return out;
  }

  moveVector() {
    let x = 0;
    let z = 0;
    if (this.isDown('KeyW') || this.isDown('ArrowUp')) z += 1;
    if (this.isDown('KeyS') || this.isDown('ArrowDown')) z -= 1;
    if (this.isDown('KeyD') || this.isDown('ArrowRight')) x += 1;
    if (this.isDown('KeyA') || this.isDown('ArrowLeft')) x -= 1;
    const len = Math.hypot(x, z);
    if (len > 1) { x /= len; z /= len; }
    return { x, z, any: len > 0 };
  }

  endFrame() {
    this.pressed.clear();
    this.attackQueued = false;
    this.abilityQueued = false;
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.wheel = 0;
  }
}
