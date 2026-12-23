import * as THREE from 'three';
import { rand, randInt, choice, clamp, smoothstep } from './utils.js?v=20261222y';
import { TERRITORY_RADIUS } from './config.js?v=20261222y';

// ---------------------------------------------------------------------------
// Sky / light palettes
// ---------------------------------------------------------------------------

const PALETTE_DEFS = {
  dusk: {
    top: 0x2d2b62, horizon: 0xf08d62, fog: 0x7d5868, fogDensity: 0.0088,
    light: 0xffc08f, lightIntensity: 3.0, hemiSky: 0xc09ac0, hemiGround: 0x554f3e, hemiIntensity: 1.7,
    stars: 0.2, fireflies: 0.45,
    celestial: 0xffc58a, celestialPos: [-68, 36, -88], celestialSize: 5.6,
    exposure: 1.56,
  },
  night: {
    top: 0x0e1f42, horizon: 0x31568a, fog: 0x1b3558, fogDensity: 0.0098,
    light: 0xc4d8ff, lightIntensity: 2.85, hemiSky: 0x88a4d4, hemiGround: 0x3a5044, hemiIntensity: 1.65,
    stars: 0.9, fireflies: 1.0,
    celestial: 0xe8f1ff, celestialPos: [48, 70, -48], celestialSize: 4.4,
    exposure: 1.54,
  },
  dawn: {
    top: 0x4a7dbb, horizon: 0xffd6a4, fog: 0xae98a2, fogDensity: 0.008,
    light: 0xffe5c6, lightIntensity: 3.1, hemiSky: 0xd2ddf4, hemiGround: 0x626046, hemiIntensity: 1.72,
    stars: 0.0, fireflies: 0.1,
    celestial: 0xffe8c4, celestialPos: [78, 32, -82], celestialSize: 6.4,
    exposure: 1.6,
  },
};

function paletteState(name) {
  const p = PALETTE_DEFS[name];
  return {
    top: new THREE.Color(p.top),
    horizon: new THREE.Color(p.horizon),
    fog: new THREE.Color(p.fog),
    fogDensity: p.fogDensity,
    light: new THREE.Color(p.light),
    lightIntensity: p.lightIntensity,
    hemiSky: new THREE.Color(p.hemiSky),
    hemiGround: new THREE.Color(p.hemiGround),
    hemiIntensity: p.hemiIntensity,
    stars: p.stars,
    fireflies: p.fireflies,
    celestial: new THREE.Color(p.celestial),
    celestialPos: new THREE.Vector3(...p.celestialPos),
    celestialSize: p.celestialSize,
    exposure: p.exposure,
  };
}

function cloneState(s) {
  return {
    top: s.top.clone(), horizon: s.horizon.clone(), fog: s.fog.clone(),
    fogDensity: s.fogDensity, light: s.light.clone(), lightIntensity: s.lightIntensity,
    hemiSky: s.hemiSky.clone(), hemiGround: s.hemiGround.clone(), hemiIntensity: s.hemiIntensity,
    stars: s.stars, fireflies: s.fireflies, celestial: s.celestial.clone(),
    celestialPos: s.celestialPos.clone(), celestialSize: s.celestialSize, exposure: s.exposure,
  };
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.7)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeGroundTexture() {
  const size = 1024;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');

  // deeper forest floor base
  g.fillStyle = '#40592f';
  g.fillRect(0, 0, size, size);

  // mottled moss patches
  const patchCols = [
    'rgba(92, 124, 62, 0.34)', 'rgba(40, 60, 34, 0.3)', 'rgba(108, 136, 70, 0.26)',
    'rgba(64, 88, 48, 0.38)', 'rgba(120, 102, 60, 0.2)', 'rgba(76, 108, 56, 0.3)',
  ];
  for (let i = 0; i < 1100; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 8 + Math.random() * 52;
    g.fillStyle = patchCols[i % patchCols.length];
    g.beginPath();
    g.ellipse(x, y, r, r * (0.35 + Math.random() * 0.6), Math.random() * Math.PI, 0, Math.PI * 2);
    g.fill();
  }

  // central clearing: worn earth and softer moss
  const clearR = 215;
  const grad = g.createRadialGradient(512, 512, 20, 512, 512, clearR * 1.5);
  grad.addColorStop(0, 'rgba(146, 124, 82, 0.75)');
  grad.addColorStop(0.36, 'rgba(116, 114, 72, 0.58)');
  grad.addColorStop(0.68, 'rgba(82, 104, 60, 0.3)');
  grad.addColorStop(1, 'rgba(64, 89, 47, 0)');
  g.fillStyle = grad;
  g.beginPath();
  g.arc(512, 512, clearR * 1.5, 0, Math.PI * 2);
  g.fill();

  // dirt scuffs & paths
  for (let i = 0; i < 120; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 25 + Math.random() * 180;
    g.fillStyle = `rgba(${92 + randInt(0, 20)}, ${76 + randInt(0, 16)}, ${48 + randInt(0, 12)}, ${0.1 + Math.random() * 0.12})`;
    g.beginPath();
    g.ellipse(512 + Math.cos(a) * r, 512 + Math.sin(a) * r, 8 + Math.random() * 26, 4 + Math.random() * 12, a, 0, Math.PI * 2);
    g.fill();
  }

  // grass flecks & blades
  for (let i = 0; i < 9000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const shade = randInt(0, 3);
    g.strokeStyle = shade === 0 ? 'rgba(112, 142, 70, 0.28)' : shade === 1 ? 'rgba(42, 64, 32, 0.4)' : shade === 2 ? 'rgba(138, 158, 82, 0.2)' : 'rgba(80, 108, 50, 0.24)';
    g.lineWidth = 1 + Math.random();
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + rand(-2, 2), y - 2 - Math.random() * 4);
    g.stroke();
  }

  // soft darkening toward the tree wall
  const edge = g.createRadialGradient(512, 512, 340, 512, 512, 730);
  edge.addColorStop(0, 'rgba(0,0,0,0)');
  edge.addColorStop(1, 'rgba(3, 8, 5, 0.5)');
  g.fillStyle = edge;
  g.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// ===========================================================================

export class World {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.colliders = [];
    this.time = 0;

    this.current = paletteState('dusk');
    this.target = paletteState('dusk');

    this._buildSky();
    this._buildLights();
    this._buildGround();
    this._buildForest();
    this._buildDetails();
    this._buildFireflies();

    this._applyState();
  }

  // ------------------------------------------------------------------ sky
  _buildSky() {
    const geo = new THREE.SphereGeometry(190, 24, 14);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        topColor: { value: this.current.top.clone() },
        horizonColor: { value: this.current.horizon.clone() },
      },
      vertexShader: `
        varying vec3 vPos;
        void main() {
          vPos = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 horizonColor;
        varying vec3 vPos;
        void main() {
          vec3 dir = normalize(vPos);
          float h = clamp(dir.y * 1.35 + 0.06, 0.0, 1.0);
          float t = pow(h, 0.62);
          vec3 col = mix(horizonColor, topColor, t);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.sky = new THREE.Mesh(geo, mat);
    this.sky.renderOrder = -10;
    this.scene.add(this.sky);

    // stars
    const starCount = 320;
    const pos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const y = 0.08 + Math.random() * 0.9;
      const r = Math.sqrt(Math.max(0, 1 - y * y)) * 176;
      pos[i * 3] = Math.cos(theta) * r;
      pos[i * 3 + 1] = y * 176;
      pos[i * 3 + 2] = Math.sin(theta) * r;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.starMat = new THREE.PointsMaterial({
      color: 0xdfe8ff, size: 1.8, sizeAttenuation: false, transparent: true, opacity: 0.8,
      depthWrite: false, fog: false, toneMapped: false,
    });
    this.stars = new THREE.Points(starGeo, this.starMat);
    this.stars.renderOrder = -9;
    this.scene.add(this.stars);

    // sun / moon disc
    this.celestialMat = new THREE.MeshBasicMaterial({ color: 0xffb072, fog: false, toneMapped: false });
    this.celestial = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), this.celestialMat);
    this.scene.add(this.celestial);
  }

  _buildLights() {
    this.hemi = new THREE.HemisphereLight(0x805c7c, 0x2d2a22, 0.78);
    this.scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight(0xff9c6b, 1.3);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.left = -44;
    this.sun.shadow.camera.right = 44;
    this.sun.shadow.camera.top = 44;
    this.sun.shadow.camera.bottom = -44;
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 160;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.03;
    this.sun.target.position.set(0, 0, 0);
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);

    // warm fill so the clearing center never goes pitch black
    this.fill = new THREE.PointLight(0xffd2a4, 30, 52, 1.45);
    this.fill.position.set(0, 9, 3);
    this.scene.add(this.fill);
  }

  _buildGround() {
    const tex = makeGroundTexture();
    tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    const geo = new THREE.PlaneGeometry(160, 160);
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 1, metalness: 0 });
    this.ground = new THREE.Mesh(geo, mat);
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.receiveShadow = true;
    this.scene.add(this.ground);
  }

  _buildForest() {
    const trees = [];

    // hand-placed clearing gate trees for a deliberate silhouette
    const gateAngles = [0.35, 2.4, 4.1, 5.35];
    for (const a of gateAngles) {
      trees.push({
        x: Math.cos(a) * 35.6, z: Math.sin(a) * 35.6,
        type: 'pine', h: 8.6 + Math.random() * 1.8, trunkR: 0.46 + Math.random() * 0.1,
        tint: rand(0, 1),
      });
    }

    // dense encircling forest
    let attempts = 0;
    while (trees.length < 128 && attempts < 1600) {
      attempts++;
      const a = Math.random() * Math.PI * 2;
      const r = 36.5 + Math.pow(Math.random(), 0.72) * 36;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      let ok = true;
      for (const t of trees) {
        if ((t.x - x) ** 2 + (t.z - z) ** 2 < 9.5) { ok = false; break; }
      }
      if (!ok) continue;
      const type = Math.random() < 0.68 ? 'pine' : 'broad';
      trees.push({
        x, z, type,
        h: type === 'pine' ? rand(6.6, 11.8) : rand(5.4, 8.4),
        trunkR: rand(0.3, 0.55),
        tint: Math.random(),
      });
    }

    // ---- trunks
    const trunkGeo = new THREE.CylinderGeometry(0.72, 1.0, 1, 6);
    trunkGeo.translate(0, 0.5, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5a4330, roughness: 0.95, flatShading: true });
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, trees.length);
    trunks.castShadow = true;
    trunks.receiveShadow = true;

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();

    trees.forEach((t, i) => {
      const trunkH = t.h * (t.type === 'pine' ? 0.34 : 0.46);
      dummy.position.set(t.x, 0, t.z);
      dummy.rotation.set(0, Math.random() * Math.PI * 2, 0);
      dummy.scale.set(t.trunkR, trunkH, t.trunkR);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      col.set(t.tint < 0.5 ? 0x5a4330 : t.tint < 0.8 ? 0x4b382a : 0x644a34);
      trunks.setColorAt(i, col);
    });
    trunks.instanceMatrix.needsUpdate = true;
    if (trunks.instanceColor) trunks.instanceColor.needsUpdate = true;
    this.scene.add(trunks);

    // ---- pine foliage
    const pines = trees.filter((t) => t.type === 'pine');
    const coneGeo = new THREE.ConeGeometry(1, 1, 7);
    const foliageMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true });
    const pineMesh = new THREE.InstancedMesh(coneGeo, foliageMat, pines.length * 3);
    pineMesh.castShadow = true;
    pineMesh.receiveShadow = true;
    const pineCols = [0x23513a, 0x1d4633, 0x2b5c40, 0x1a3d2f, 0x2e6242, 0x214b38];

    let pi = 0;
    for (const t of pines) {
      const trunkH = t.h * 0.34;
      const baseR = t.h * 0.27;
      for (let layer = 0; layer < 3; layer++) {
        const layerH = t.h * (0.36 - layer * 0.04);
        const layerR = baseR * (1 - layer * 0.24);
        const y = trunkH + t.h * 0.06 + layer * t.h * 0.19 + layerH / 2;
        dummy.position.set(t.x, y, t.z);
        dummy.rotation.set(0, Math.random() * Math.PI, 0);
        dummy.scale.set(layerR, layerH, layerR);
        dummy.updateMatrix();
        pineMesh.setMatrixAt(pi, dummy.matrix);
        col.set(pineCols[(Math.floor(t.tint * 100) + layer) % pineCols.length]);
        if (t.tint > 0.9) col.set(0x3b5c34); // occasional lighter crown
        pineMesh.setColorAt(pi, col);
        pi++;
      }
    }
    pineMesh.instanceMatrix.needsUpdate = true;
    if (pineMesh.instanceColor) pineMesh.instanceColor.needsUpdate = true;
    this.scene.add(pineMesh);

    // ---- broadleaf canopies
    const broads = trees.filter((t) => t.type === 'broad');
    const blobGeo = new THREE.IcosahedronGeometry(1, 0);
    const broadMesh = new THREE.InstancedMesh(blobGeo, foliageMat, broads.length * 3);
    broadMesh.castShadow = true;
    broadMesh.receiveShadow = true;
    const broadCols = [0x3b6332, 0x33592e, 0x456e36, 0x2e512c, 0x6d5a2a, 0x7a4f2a];
    let bi = 0;
    for (const t of broads) {
      const trunkH = t.h * 0.46;
      for (let b = 0; b < 3; b++) {
        const a = (b / 3) * Math.PI * 2 + t.tint * 3;
        const r = t.h * (0.17 + (b === 0 ? 0.05 : 0));
        dummy.position.set(
          t.x + Math.cos(a) * (b === 0 ? 0 : t.h * 0.1),
          trunkH + t.h * (0.2 + (b === 0 ? 0.14 : 0.02)),
          t.z + Math.sin(a) * (b === 0 ? 0 : t.h * 0.1),
        );
        dummy.rotation.set(t.tint * 2 + b, t.tint * 4 + b * 1.7, 0);
        dummy.scale.set(r * 1.15, r * 0.92, r * 1.1);
        dummy.updateMatrix();
        broadMesh.setMatrixAt(bi, dummy.matrix);
        col.set(broadCols[(Math.floor(t.tint * 100) + b) % broadCols.length]);
        broadMesh.setColorAt(bi, col);
        bi++;
      }
    }
    broadMesh.instanceMatrix.needsUpdate = true;
    if (broadMesh.instanceColor) broadMesh.instanceColor.needsUpdate = true;
    this.scene.add(broadMesh);
  }

  _buildDetails() {
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();

    // ---- bushes
    const bushCount = 62;
    const bushGeo = new THREE.IcosahedronGeometry(1, 0);
    const bushMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true });
    const bushes = new THREE.InstancedMesh(bushGeo, bushMat, bushCount);
    bushes.castShadow = true;
    bushes.receiveShadow = true;
    const bushCols = [0x2f532d, 0x3a6233, 0x274629, 0x456b34, 0x345c31];
    const bushData = [];
    for (let i = 0; i < bushCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 8 + Math.random() * 20;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const s = rand(0.4, 0.88);
      bushData.push({ x, z, s });
      dummy.position.set(x, s * 0.52, z);
      dummy.rotation.set(0, Math.random() * Math.PI * 2, 0);
      dummy.scale.set(s * 1.15, s * 0.78, s * 1.1);
      dummy.updateMatrix();
      bushes.setMatrixAt(i, dummy.matrix);
      col.set(choice(bushCols));
      bushes.setColorAt(i, col);
    }
    bushes.instanceMatrix.needsUpdate = true;
    if (bushes.instanceColor) bushes.instanceColor.needsUpdate = true;
    this.scene.add(bushes);

    // berries on some bushes
    const berryGeo = new THREE.SphereGeometry(0.075, 5, 4);
    const berryMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, flatShading: true });
    const berryPositions = [];
    for (let i = 0; i < 18; i++) {
      const b = bushData[Math.floor(Math.random() * bushData.length)];
      const n = randInt(3, 6);
      for (let k = 0; k < n; k++) {
        const a = Math.random() * Math.PI * 2;
        const rr = b.s * rand(0.7, 1.05);
        berryPositions.push({
          x: b.x + Math.cos(a) * rr * 0.9,
          y: b.s * rand(0.55, 0.95),
          z: b.z + Math.sin(a) * rr * 0.8,
          c: Math.random() < 0.65 ? 0xc84a44 : 0xdca24a,
        });
      }
    }
    const berries = new THREE.InstancedMesh(berryGeo, berryMat, berryPositions.length);
    berryPositions.forEach((bp, i) => {
      dummy.position.set(bp.x, bp.y, bp.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(rand(0.7, 1.15));
      dummy.updateMatrix();
      berries.setMatrixAt(i, dummy.matrix);
      berries.setColorAt(i, col.set(bp.c));
    });
    berries.instanceMatrix.needsUpdate = true;
    if (berries.instanceColor) berries.instanceColor.needsUpdate = true;
    this.scene.add(berries);

    // ---- grass tufts
    const tuftCount = 520;
    const tuftGeo = new THREE.ConeGeometry(0.055, 0.55, 3);
    tuftGeo.translate(0, 0.275, 0);
    const tuftMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true });
    const tufts = new THREE.InstancedMesh(tuftGeo, tuftMat, tuftCount);
    const tuftCols = [0x4a6b34, 0x5c7e3c, 0x3d5c2e, 0x748c44, 0x53733a];
    for (let i = 0; i < tuftCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 3 + Math.pow(Math.random(), 0.7) * 44;
      dummy.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
      dummy.rotation.set(rand(-0.12, 0.12), Math.random() * Math.PI * 2, rand(-0.12, 0.12));
      const s = rand(0.6, 1.45);
      dummy.scale.set(s, s * rand(0.8, 1.4), s);
      dummy.updateMatrix();
      tufts.setMatrixAt(i, dummy.matrix);
      tufts.setColorAt(i, col.set(choice(tuftCols)));
    }
    tufts.instanceMatrix.needsUpdate = true;
    if (tufts.instanceColor) tufts.instanceColor.needsUpdate = true;
    this.scene.add(tufts);

    // ---- rocks (a few inside the clearing have colliders)
    const rockCount = 26;
    const rockGeo = new THREE.DodecahedronGeometry(1, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true });
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
    rocks.castShadow = true;
    rocks.receiveShadow = true;
    const rockCols = [0x6c6f72, 0x5b5e62, 0x7b7d7a, 0x60646a];
    for (let i = 0; i < rockCount; i++) {
      const inside = i < 6;
      const a = Math.random() * Math.PI * 2;
      const r = inside ? rand(11, 27) : rand(29, 45);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      // Clearing rocks are low decorative stones — they never block the bear.
      const s = inside ? rand(0.26, 0.52) : rand(0.5, 1.6);
      dummy.position.set(x, s * (inside ? 0.16 : 0.28), z);
      dummy.rotation.set(Math.random() * 0.5, Math.random() * Math.PI * 2, Math.random() * 0.4);
      dummy.scale.set(
        s * rand(0.9, 1.35),
        s * (inside ? 0.44 : 0.62),
        s * rand(0.9, 1.25),
      );
      dummy.updateMatrix();
      rocks.setMatrixAt(i, dummy.matrix);
      rocks.setColorAt(i, col.set(choice(rockCols)));
    }
    rocks.instanceMatrix.needsUpdate = true;
    if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
    this.scene.add(rocks);

    // ---- mushrooms
    const shroomCount = 38;
    const stemGeo = new THREE.CylinderGeometry(0.035, 0.055, 0.2, 5);
    const capGeo = new THREE.SphereGeometry(0.13, 7, 5, 0, Math.PI * 2, 0, Math.PI / 2);
    const stemMat = new THREE.MeshStandardMaterial({ color: 0xd9cdb5, roughness: 0.9, flatShading: true });
    const capMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, flatShading: true });
    const stems = new THREE.InstancedMesh(stemGeo, stemMat, shroomCount);
    const caps = new THREE.InstancedMesh(capGeo, capMat, shroomCount);
    const capCols = [0xba3e38, 0xc96b3a, 0xd6a15a, 0x9c4c3a];
    for (let i = 0; i < shroomCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = rand(5, 29);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const s = rand(0.7, 1.7);
      const rot = Math.random() * Math.PI * 2;
      dummy.position.set(x, 0.1 * s, z);
      dummy.rotation.set(0, rot, 0);
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      stems.setMatrixAt(i, dummy.matrix);
      dummy.position.set(x, 0.21 * s, z);
      dummy.updateMatrix();
      caps.setMatrixAt(i, dummy.matrix);
      caps.setColorAt(i, col.set(choice(capCols)));
    }
    stems.instanceMatrix.needsUpdate = true;
    caps.instanceMatrix.needsUpdate = true;
    if (caps.instanceColor) caps.instanceColor.needsUpdate = true;
    this.scene.add(stems);
    this.scene.add(caps);
  }

  _buildFireflies() {
    const count = 85;
    const positions = new Float32Array(count * 3);
    this.fireflySeeds = [];
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * 33;
      const bx = Math.cos(a) * r;
      const bz = Math.sin(a) * r;
      const by = rand(0.5, 3.2);
      this.fireflySeeds.push({
        bx, by, bz,
        phase: Math.random() * Math.PI * 2,
        speed: rand(0.35, 0.95),
        amp: rand(0.35, 1.0),
      });
      positions[i * 3] = bx;
      positions[i * 3 + 1] = by;
      positions[i * 3 + 2] = bz;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.fireflyMat = new THREE.PointsMaterial({
      color: 0xd9ff8a, size: 0.42, map: glowTexture(), transparent: true, opacity: 0.6,
      blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true, toneMapped: false,
    });
    this.fireflies = new THREE.Points(geo, this.fireflyMat);
    this.fireflies.frustumCulled = false;
    this.scene.add(this.fireflies);
  }

  // --------------------------------------------------------------- palette
  setPalette(name, instant = false) {
    this.target = paletteState(name);
    if (instant) {
      this.current = cloneState(this.target);
      this._applyState();
    }
  }

  _applyState() {
    const s = this.current;
    this.sky.material.uniforms.topColor.value.copy(s.top);
    this.sky.material.uniforms.horizonColor.value.copy(s.horizon);

    this.scene.fog = this.scene.fog || new THREE.FogExp2(0x000000, s.fogDensity);
    this.scene.fog.color.copy(s.fog);
    this.scene.fog.density = s.fogDensity;

    this.hemi.color.copy(s.hemiSky);
    this.hemi.groundColor.copy(s.hemiGround);
    this.hemi.intensity = s.hemiIntensity;

    this.sun.color.copy(s.light);
    this.sun.intensity = s.lightIntensity;
    const dir = s.celestialPos.clone().normalize();
    this.sun.position.copy(dir.multiplyScalar(62));
    this.sun.target.position.set(0, 0, 0);

    this.starMat.opacity = s.stars;
    this.stars.visible = s.stars > 0.01;

    this.fireflyMat.opacity = s.fireflies;
    this.fireflies.visible = s.fireflies > 0.01;

    this.celestialMat.color.copy(s.celestial);
    this.celestial.position.copy(s.celestialPos);
    this.celestial.scale.setScalar(s.celestialSize);

    this.renderer.toneMappingExposure = s.exposure;

    // warm center glow keeps the clearing readable at every hour
    this.fill.intensity = 32 + (1 - s.stars) * 28;

    if (this.ground && this.scene.fog) {
      this.ground.material.needsUpdate = false;
    }
  }

  update(dt, time) {
    this.time = time;
    // ease current toward target palette
    const k = 1 - Math.exp(-1.35 * dt);
    const c = this.current;
    const t = this.target;
    c.top.lerp(t.top, k);
    c.horizon.lerp(t.horizon, k);
    c.fog.lerp(t.fog, k);
    c.fogDensity += (t.fogDensity - c.fogDensity) * k;
    c.light.lerp(t.light, k);
    c.lightIntensity += (t.lightIntensity - c.lightIntensity) * k;
    c.hemiSky.lerp(t.hemiSky, k);
    c.hemiGround.lerp(t.hemiGround, k);
    c.hemiIntensity += (t.hemiIntensity - c.hemiIntensity) * k;
    c.stars += (t.stars - c.stars) * k;
    c.fireflies += (t.fireflies - c.fireflies) * k;
    c.celestial.lerp(t.celestial, k);
    c.celestialPos.lerp(t.celestialPos, k);
    c.celestialSize += (t.celestialSize - c.celestialSize) * k;
    c.exposure += (t.exposure - c.exposure) * k;
    this._applyState();

    // fireflies drift
    if (this.fireflies.visible) {
      const arr = this.fireflies.geometry.attributes.position.array;
      for (let i = 0; i < this.fireflySeeds.length; i++) {
        const f = this.fireflySeeds[i];
        const tt = time * f.speed + f.phase;
        arr[i * 3] = f.bx + Math.sin(tt * 0.7) * f.amp + Math.sin(tt * 1.9) * 0.2;
        arr[i * 3 + 1] = f.by + Math.sin(tt * 1.1) * 0.45;
        arr[i * 3 + 2] = f.bz + Math.cos(tt * 0.6) * f.amp;
      }
      this.fireflies.geometry.attributes.position.needsUpdate = true;
    }
  }
}
