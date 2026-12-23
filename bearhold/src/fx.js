import * as THREE from 'three';
import { clamp, rand } from './utils.js?v=20261222x';

// ---------------------------------------------------------------------------
// Pooled additive particles (one draw call), shockwave rings, swipe arcs,
// dash afterimages, light flashes, floating damage numbers, camera shake.
// ---------------------------------------------------------------------------

const MAX_PARTICLES = 1100;

function toXYZ(pos) {
  if (pos.isVector3) return { x: pos.x, y: pos.y, z: pos.z };
  return { x: pos.x || 0, y: pos.y || 0, z: pos.z || 0 };
}

export class FX {
  constructor(scene, camera, renderer, floatLayer) {
    this.scene = scene;
    this.camera = camera;
    this.renderer = renderer;
    this.floatLayer = floatLayer;
    this.time = 0;
    this.trauma = 0;

    // ---------------- particles
    const positions = new Float32Array(MAX_PARTICLES * 3);
    const colors = new Float32Array(MAX_PARTICLES * 3);
    const sizes = new Float32Array(MAX_PARTICLES);
    const alphas = new Float32Array(MAX_PARTICLES);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));
    geo.setDrawRange(0, MAX_PARTICLES);

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uPixelScale: { value: 700 },
      },
      vertexShader: `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aAlpha;
        varying vec3 vColor;
        varying float vAlpha;
        uniform float uPixelScale;
        void main() {
          vColor = aColor;
          vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * uPixelScale / max(0.5, -mv.z);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec2 uv = gl_PointCoord - 0.5;
          float d = length(uv);
          if (d > 0.5) discard;
          float core = smoothstep(0.5, 0.0, d);
          float a = core * core * vAlpha;
          gl_FragColor = vec4(vColor * (0.6 + 0.4 * core), a);
        }
      `,
    });

    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);

    this.pGeo = geo;
    this.pMat = mat;
    this.particles = [];
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
        life: 0, maxLife: 1, sizeStart: 0.3, sizeEnd: 0.05,
        r: 1, g: 1, b: 1, gravity: 0, drag: 0, fadeIn: false,
      });
    }
    this.pCursor = 0;

    this.rings = [];
    this.slashes = [];
    this.ghosts = [];
    this.beams = [];
    this.texts = [];
    this.lights = [];
    this._color = new THREE.Color();
    this._v = new THREE.Vector3();

    this._canvasSize = { w: window.innerWidth, h: window.innerHeight };
  }

  // ---------------------------------------------------------------- particles

  _spawnParticle(x, y, z, vx, vy, vz, r, g, b, life, sizeStart, sizeEnd, gravity, drag) {
    // find a free slot near the cursor
    let p = null;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const idx = (this.pCursor + i) % MAX_PARTICLES;
      if (!this.particles[idx].active) {
        this.pCursor = idx + 1;
        p = this.particles[idx];
        break;
      }
    }
    if (!p) return;
    p.active = true;
    p.x = x; p.y = y; p.z = z;
    p.vx = vx; p.vy = vy; p.vz = vz;
    p.r = r; p.g = g; p.b = b;
    p.life = life;
    p.maxLife = life;
    p.sizeStart = sizeStart;
    p.sizeEnd = sizeEnd;
    p.gravity = gravity;
    p.drag = drag;
  }

  burst(pos, {
    count = 12,
    color = 0xffffff,
    color2 = null,
    speed = 4,
    speedMin = 0.25,
    life = 0.6,
    lifeVar = 0.35,
    size = 0.32,
    sizeEnd = 0.04,
    gravity = -2.5,
    up = 1.0,
    radius = 0.25,
    spread = 1,
    drag = 1.6,
    yOffset = 0,
  } = {}) {
    const xyz = toXYZ(pos);
    const c1 = new THREE.Color(color);
    const c2 = color2 == null ? c1 : new THREE.Color(color2);
    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(rand(-1, 1));
      const sx = Math.sin(phi) * Math.cos(theta);
      const sy = Math.cos(phi) * spread + 0.35;
      const sz = Math.sin(phi) * Math.sin(theta);
      const sp = rand(speedMin, speed);
      const ox = rand(-1, 1) * radius;
      const oy = rand(-0.5, 0.5) * radius * 0.6;
      const oz = rand(-1, 1) * radius;
      const t = Math.random();
      const r = c1.r + (c2.r - c1.r) * t;
      const g = c1.g + (c2.g - c1.g) * t;
      const b = c1.b + (c2.b - c1.b) * t;
      this._spawnParticle(
        xyz.x + ox, xyz.y + oy + yOffset, xyz.z + oz,
        sx * sp, sy * sp + up, sz * sp,
        r, g, b,
        life * rand(1 - lifeVar * 0.5, 1 + lifeVar * 0.5),
        size * rand(0.65, 1.25), sizeEnd,
        gravity, drag,
      );
    }
  }

  sparkle(pos, color = 0xffd27a, count = 3, opts = {}) {
    this.burst(pos, {
      count, color, speed: 1.4, speedMin: 0.2, life: 0.7, size: 0.22,
      gravity: 0.6, up: 0.5, radius: 0.15, spread: 1.6, ...opts,
    });
  }

  // -------------------------------------------------------------------- rings

  ring(pos, {
    color = 0xffb45a,
    from = 0.6,
    to = 5.5,
    duration = 0.5,
    y = 0.07,
    thickness = 1,
    opacity = 0.9,
  } = {}) {
    const xyz = toXYZ(pos);
    const geo = new THREE.RingGeometry(0.88, 1.0, 56);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    const baseY = xyz.y + y;
    mesh.position.set(xyz.x, baseY, xyz.z);
    mesh.scale.setScalar(from);
    mesh.renderOrder = 4;
    this.scene.add(mesh);
    this.rings.push({ mesh, t: 0, dur: duration, from, to, opacity, baseY, thickness });
  }

  // -------------------------------------------------------------------- beam

  beam(from, to, { color = 0xff6a4a, duration = 0.35, radius = 0.045, opacity = 0.9 } = {}) {
    const a = toXYZ(from);
    const b = toXYZ(to);
    const start = new THREE.Vector3(a.x, (a.y || 0) + 1.05, a.z);
    const end = new THREE.Vector3(b.x, (b.y || 0) + 1.05, b.z);
    const dir = end.clone().sub(start);
    const len = dir.length();
    if (len < 0.05) return;
    const geo = new THREE.CylinderGeometry(radius, radius * 0.55, len, 6);
    geo.translate(0, len / 2, 0);
    const mat = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity, blending: THREE.AdditiveBlending,
      depthWrite: false, toneMapped: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(start);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    mesh.renderOrder = 8;
    this.scene.add(mesh);
    this.beams.push({ mesh, t: 0, dur: duration, opacity, grow: 0.06 });
  }

  // ------------------------------------------------------------------- slash

  slash(pos, yaw, { color = 0xffd27a, range = 3.2, arc = 2.1, duration = 0.24 } = {}) {
    const xyz = toXYZ(pos);
    const inner = range * 0.52;
    const outer = range * 0.98;
    const geo = new THREE.RingGeometry(inner, outer, 22, 1, Math.PI / 2 - arc / 2, arc);
    geo.rotateX(Math.PI / 2);

    const mat = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.95, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 6;

    const holder = new THREE.Group();
    holder.position.set(xyz.x + Math.sin(yaw) * range * 0.16, (xyz.y || 0) + 1.0, xyz.z + Math.cos(yaw) * range * 0.16);
    holder.rotation.y = yaw;
    holder.add(mesh);
    mesh.scale.setScalar(0.72);
    this.scene.add(holder);

    // thin trailing arc
    const geo2 = new THREE.RingGeometry(outer - 0.08, outer, 22, 1, Math.PI / 2 - arc / 2, arc);
    geo2.rotateX(Math.PI / 2);
    const mesh2 = new THREE.Mesh(geo2, mat.clone());
    mesh2.renderOrder = 7;
    mesh2.scale.setScalar(0.8);
    holder.add(mesh2);

    this.slashes.push({ holder, mesh, mesh2, t: 0, dur: duration, arc });
  }

  // ------------------------------------------------------------------ ghosts

  ghost(pos, yaw, color = 0xb994ff) {
    const xyz = toXYZ(pos);
    const geo = new THREE.SphereGeometry(1, 8, 6);
    const mat = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.3, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.scale.set(0.82, 0.86, 1.18);
    mesh.position.set(xyz.x, (xyz.y || 0) + 1.08, xyz.z);
    mesh.rotation.y = yaw;
    mesh.renderOrder = 3;
    this.scene.add(mesh);
    this.ghosts.push({ mesh, t: 0, dur: 0.34, opacity: 0.3 });
  }

  // ------------------------------------------------------------------ lights

  flashLight(pos, color = 0xffffff, intensity = 9, duration = 0.4) {
    const xyz = toXYZ(pos);
    const light = new THREE.PointLight(color, intensity, 16, 2);
    light.position.set(xyz.x, (xyz.y || 0) + 1.6, xyz.z);
    this.scene.add(light);
    this.lights.push({ light, t: 0, dur: duration, intensity });
  }

  // ------------------------------------------------------------- damage text

  damageText(pos, text, kind = '', big = false) {
    if (!this.floatLayer) return;
    const xyz = toXYZ(pos);
    const el = document.createElement('div');
    el.className = `dmg ${kind} ${big ? 'big' : ''}`.trim();
    el.textContent = text;
    this.floatLayer.appendChild(el);
    this.texts.push({
      el,
      x: xyz.x + rand(-0.3, 0.3),
      y: (xyz.y || 0) + rand(0, 0.2),
      z: xyz.z + rand(-0.3, 0.3),
      age: 0,
      life: big ? 1.0 : 0.8,
      drift: rand(-22, 22),
    });
  }

  // ------------------------------------------------------------------- shake

  shake(amount) {
    this.trauma = Math.min(1.3, this.trauma + amount);
  }

  applyShake(camera) {
    if (this.trauma <= 0.001) return;
    const s = this.trauma * this.trauma;
    const t = this.time;
    camera.position.x += Math.sin(t * 47.3) * 0.24 * s;
    camera.position.y += Math.cos(t * 39.1) * 0.19 * s;
    camera.position.z += Math.sin(t * 31.7) * 0.16 * s;
  }

  // ------------------------------------------------------------------ update

  update(dt, time) {
    this.time = time;

    // particles
    const pos = this.pGeo.attributes.position.array;
    const col = this.pGeo.attributes.aColor.array;
    const size = this.pGeo.attributes.aSize.array;
    const alpha = this.pGeo.attributes.aAlpha.array;

    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) {
        alpha[i] = 0;
        continue;
      }
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        alpha[i] = 0;
        continue;
      }
      const dragK = Math.exp(-p.drag * dt);
      p.vx *= dragK;
      p.vz *= dragK;
      p.vy = (p.vy + p.gravity * dt) * dragK;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const t = 1 - p.life / p.maxLife;
      const fade = Math.pow(1 - t, 1.4);
      pos[i * 3] = p.x;
      pos[i * 3 + 1] = p.y;
      pos[i * 3 + 2] = p.z;
      col[i * 3] = p.r;
      col[i * 3 + 1] = p.g;
      col[i * 3 + 2] = p.b;
      size[i] = p.sizeStart + (p.sizeEnd - p.sizeStart) * t;
      alpha[i] = fade;
    }
    this.pGeo.attributes.position.needsUpdate = true;
    this.pGeo.attributes.aColor.needsUpdate = true;
    this.pGeo.attributes.aSize.needsUpdate = true;
    this.pGeo.attributes.aAlpha.needsUpdate = true;

    // rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.t += dt;
      const p = clamp(r.t / r.dur, 0, 1);
      const e = 1 - Math.pow(1 - p, 2.4);
      const scale = r.from + (r.to - r.from) * e;
      r.mesh.scale.set(scale, 1, scale);
      r.mesh.position.y = r.baseY + p * 0.15;
      r.mesh.material.opacity = r.opacity * Math.pow(1 - p, 1.6);
      if (p >= 1) {
        this.scene.remove(r.mesh);
        r.mesh.geometry.dispose();
        r.mesh.material.dispose();
        this.rings.splice(i, 1);
      }
    }

    // slashes
    for (let i = this.slashes.length - 1; i >= 0; i--) {
      const s = this.slashes[i];
      s.t += dt;
      const p = clamp(s.t / s.dur, 0, 1);
      const e = 1 - Math.pow(1 - p, 2);
      const sc = 0.72 + 0.38 * e;
      s.mesh.scale.setScalar(sc);
      s.mesh2.scale.setScalar(sc * 1.06);
      s.mesh.material.opacity = 0.95 * (1 - p);
      s.mesh2.material.opacity = 0.7 * (1 - p);
      s.holder.rotation.y += dt * 1.4;
      if (p >= 1) {
        this.scene.remove(s.holder);
        s.mesh.geometry.dispose();
        s.mesh.material.dispose();
        s.mesh2.geometry.dispose();
        s.mesh2.material.dispose();
        this.slashes.splice(i, 1);
      }
    }

    // ghosts
    for (let i = this.ghosts.length - 1; i >= 0; i--) {
      const g = this.ghosts[i];
      g.t += dt;
      const p = clamp(g.t / g.dur, 0, 1);
      g.mesh.material.opacity = g.opacity * (1 - p);
      const sc = 1 + p * 0.16;
      g.mesh.scale.set(0.82 * sc, 0.86 * sc, 1.18 * sc);
      if (p >= 1) {
        this.scene.remove(g.mesh);
        g.mesh.geometry.dispose();
        g.mesh.material.dispose();
        this.ghosts.splice(i, 1);
      }
    }

    // beams (harpoon lines, projectile streaks)
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.t += dt;
      const p = clamp(b.t / b.dur, 0, 1);
      b.mesh.material.opacity = b.opacity * (1 - p);
      const w = 1 + p * 0.6;
      b.mesh.scale.set(w, 1, w);
      if (p >= 1) {
        this.scene.remove(b.mesh);
        b.mesh.geometry.dispose();
        b.mesh.material.dispose();
        this.beams.splice(i, 1);
      }
    }

    // lights
    for (let i = this.lights.length - 1; i >= 0; i--) {
      const l = this.lights[i];
      l.t += dt;
      const p = clamp(l.t / l.dur, 0, 1);
      l.light.intensity = l.intensity * Math.pow(1 - p, 2);
      if (p >= 1) {
        this.scene.remove(l.light);
        this.lights.splice(i, 1);
      }
    }

    // floating texts
    const w = this.renderer.domElement.clientWidth || window.innerWidth;
    const h = this.renderer.domElement.clientHeight || window.innerHeight;
    for (let i = this.texts.length - 1; i >= 0; i--) {
      const t = this.texts[i];
      t.age += dt;
      const p = clamp(t.age / t.life, 0, 1);
      if (p >= 1) {
        t.el.remove();
        this.texts.splice(i, 1);
        continue;
      }
      this._v.set(t.x, t.y + 0.35 + p * 1.25, t.z);
      this._v.project(this.camera);
      const visible = this._v.z < 1 && this._v.z > -1;
      if (!visible) {
        t.el.style.opacity = '0';
        continue;
      }
      const px = (this._v.x * 0.5 + 0.5) * w + t.drift * p;
      const py = (-this._v.y * 0.5 + 0.5) * h;
      const scale = 0.85 + 0.25 * Math.min(1, p * 4) + (1 - p) * 0.1;
      t.el.style.left = `${px}px`;
      t.el.style.top = `${py}px`;
      t.el.style.opacity = `${Math.pow(1 - p, 0.8)}`;
      t.el.style.transform = `translate(-50%, -50%) scale(${scale})`;
    }

    // trauma decay
    this.trauma = Math.max(0, this.trauma - dt * 1.7);
  }

  resize(w, h) {
    this._canvasSize = { w, h };
    const fov = this.camera.fov * Math.PI / 180;
    this.pMat.uniforms.uPixelScale.value = (h * 0.9) / (2 * Math.tan(fov / 2));
  }

  reset() {
    for (const p of this.particles) p.active = false;
    for (const r of this.rings) {
      this.scene.remove(r.mesh);
      r.mesh.geometry.dispose();
      r.mesh.material.dispose();
    }
    this.rings = [];
    for (const s of this.slashes) {
      this.scene.remove(s.holder);
      s.mesh.geometry.dispose();
      s.mesh.material.dispose();
      s.mesh2.geometry.dispose();
      s.mesh2.material.dispose();
    }
    this.slashes = [];
    for (const g of this.ghosts) {
      this.scene.remove(g.mesh);
      g.mesh.geometry.dispose();
      g.mesh.material.dispose();
    }
    this.ghosts = [];
    for (const b of this.beams) {
      this.scene.remove(b.mesh);
      b.mesh.geometry.dispose();
      b.mesh.material.dispose();
    }
    this.beams = [];
    for (const l of this.lights) this.scene.remove(l.light);
    this.lights = [];
    for (const t of this.texts) t.el.remove();
    this.texts = [];
    this.trauma = 0;
  }
}
