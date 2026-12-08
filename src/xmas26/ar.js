// "See it in your room": the tree, standing on the visitor's floor. iPhones get AR Quick Look (iOS places
// a USDZ model with its own tracking; Safari has no WebXR), Android Chrome gets a WebXR session that draws
// this page's own renderer over the camera. Both show the same model, built here from the page's tree.
//
// The model is its own build rather than the page's tree: USDZ carries meshes with MeshStandardMaterial
// only, so the needle haze, glows and fairy-light sprites become fir branches, a trunk and little bulbs.
// A solid cone read as a plastic toy in a real room (the first try), so the tree is built the way games
// build trees: drooping branch cards with needles painted on and cut out by alpha, around a dark core.
// Photos are unlit (black diffuse, the photo as the emissive map) so they read the same in a dim living
// room as on the page, and Quick Look and three.js agree on how they look.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/** Ground to the tip of the star, in metres: a real tree's height, so it stands in the room. */
export const AR_HEIGHT = 1.8;

/**
 * Whether this browser opens a `rel="ar"` link in AR Quick Look. Safari says so through relList; the
 * other iOS browsers are WKWebView and may not, so the ones known to hand the link to Quick Look are
 * named, as Google's <model-viewer> does. In-app browsers match neither and get no button.
 */
export function quickLookCandidate({ userAgent = "", platform = "", maxTouchPoints = 0, relListAr = false } = {}) {
  const ios = /iPad|iPhone|iPod/.test(userAgent) || (platform === "MacIntel" && maxTouchPoints > 1);
  if (!ios) return false;
  return relListAr || /CriOS\/|EdgiOS\/|FxiOS\/|GSA\/|DuckDuckGo\//.test(userAgent);
}

/** "webxr", "quicklook", or null when this device can't put the tree in the room. */
export async function arMode(nav = globalThis.navigator, doc = globalThis.document) {
  try {
    if (nav?.xr && (await nav.xr.isSessionSupported("immersive-ar"))) return "webxr";
  } catch { /* a browser that blocks the check is one without AR */ }
  const a = doc?.createElement("a");
  const relListAr = !!a?.relList?.supports?.("ar");
  return quickLookCandidate({ userAgent: nav?.userAgent, platform: nav?.platform, maxTouchPoints: nav?.maxTouchPoints, relListAr }) ? "quicklook" : null;
}

/**
 * The tree as a model for AR, in metres, standing on y = 0 and facing +z (the card's side).
 *
 * In scene units, from the page:
 *   shape     { bottom, top, rBottom, rTop, ground }  the helix cone and the floor under the card
 *   polaroids [{ texture, pos, quat, scale }]        each photo's resting pose
 *   polaroidSize [w, h]
 *   lights    [{ pos: [x, y, z], color: [r, g, b] }] the fairy lights, in order along the strand
 *   star      { geometry, y }
 *   card      { front, back, w, h }                  textures and size, or null
 *   branch    { card, fill }: branchTexture()'s fir branch and needle fill, or null for a bare core
 */
export function buildArModel({ shape, polaroids, polaroidSize, lights = [], star, card, branch = null }) {
  const { bottom, top, rBottom, rTop, ground } = shape;
  const inner = new THREE.Group();
  const helixR = (y) => rBottom + (rTop - rBottom) * THREE.MathUtils.clamp((y - bottom) / (top - bottom), 0, 1);

  // Foliage: a dark core, so the tree is shadowy inside instead of see-through, and whorls of
  // drooping branches whose tips reach just short of the photos, so the photos hang in the tree.
  const base = bottom - 0.15, apex = top + 0.2;
  // The core is needled too: branches pointing at you are seen end-on, and it shows between them.
  const core = new THREE.Mesh(new THREE.ConeGeometry(helixR(base) * 0.62, apex - base, 24), new THREE.MeshStandardMaterial({ color: branch ? 0xffffff : 0x10261a, map: branch?.fill ?? null, roughness: 1 }));
  core.position.y = (base + apex) / 2;
  inner.add(core);
  if (branch) inner.add(new THREE.Mesh(branchGeometry(base, apex, helixR), new THREE.MeshStandardMaterial({ map: branch.card, alphaTest: 0.5, roughness: 0.85 })));
  const trunkH = base + 0.3 - ground;
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, trunkH, 16), new THREE.MeshStandardMaterial({ color: 0x5a3b22, roughness: 0.95 }));
  trunk.position.y = ground + trunkH / 2;
  inner.add(trunk);

  // Polaroids: a paper back with the photo face just in front of it.
  const [pw, ph] = polaroidSize;
  const back = new THREE.BoxGeometry(pw, ph, 0.006), face = new THREE.PlaneGeometry(pw, ph);
  const paper = new THREE.MeshStandardMaterial({ color: 0xe9e2d4, roughness: 0.9 });
  polaroids.forEach((p, i) => {
    const g = new THREE.Group();
    g.position.copy(p.pos); g.quaternion.copy(p.quat); g.scale.setScalar(p.scale);
    g.add(new THREE.Mesh(back, paper));
    const photo = new THREE.Mesh(face, unlit(p.texture));
    photo.position.z = 0.0035;
    photo.userData.photo = i;   // its place in the page's photo list, for tapping it in AR
    g.add(photo);
    inner.add(g);
  });

  // Fairy lights: a bulb at every other light, on a wire through all of them.
  if (lights.length > 1) {
    const bulb = new THREE.SphereGeometry(0.026, 10, 8), mats = new Map();
    lights.forEach((l, i) => {
      if (i % 2) return;
      const key = l.color.join();
      if (!mats.has(key)) {
        const c = new THREE.Color().setRGB(...l.color, THREE.SRGBColorSpace);
        mats.set(key, new THREE.MeshStandardMaterial({ color: c.clone().multiplyScalar(0.4), emissive: c, roughness: 0.3 }));
      }
      const m = new THREE.Mesh(bulb, mats.get(key));
      m.position.set(...l.pos);
      m.userData = { bulb: true, h: THREE.MathUtils.clamp((l.pos[1] - bottom) / (top - bottom), 0, 1) };
      inner.add(m);
    });
    const curve = new THREE.CatmullRomCurve3(lights.map((l) => new THREE.Vector3(...l.pos)));
    inner.add(new THREE.Mesh(new THREE.TubeGeometry(curve, lights.length * 3, 0.006, 4), new THREE.MeshStandardMaterial({ color: 0x2c4a36, roughness: 0.8 })));
  }

  // The page's star is flat, and from the side of a tree you walk around it's a stick: two, crossed.
  if (star) {
    const gold = new THREE.MeshStandardMaterial({ color: 0xf6c768, emissive: 0xf2a83a, metalness: 0.5, roughness: 0.35 });
    for (const turn of [0, Math.PI / 2]) {
      const s = new THREE.Mesh(star.geometry, gold);
      s.position.y = star.y; s.rotation.y = turn; s.userData.star = true;
      inner.add(s);
    }
  }

  // The card stands on the floor at the front of the tree, under the lowest branches, leaning back a little.
  if (card) {
    const c = new THREE.Group();
    c.add(new THREE.Mesh(new THREE.BoxGeometry(card.w, card.h, 0.02), new THREE.MeshStandardMaterial({ color: 0xd1b15a, roughness: 0.4, metalness: 0.3 })));
    const plane = new THREE.PlaneGeometry(card.w, card.h);
    const front = new THREE.Mesh(plane, unlit(card.front)); front.position.z = 0.011; c.add(front);
    if (card.back) { const b = new THREE.Mesh(plane, unlit(card.back)); b.position.z = -0.011; b.rotation.y = Math.PI; c.add(b); }
    c.position.set(0, ground + card.h / 2, rBottom * 0.95);
    c.rotation.x = -0.08;
    inner.add(c);
  }

  // Into metres, with the floor at 0.
  const box = new THREE.Box3().setFromObject(inner);
  const s = AR_HEIGHT / (box.max.y - ground);
  inner.position.y = -ground;
  const root = new THREE.Group();
  root.add(inner);
  root.scale.setScalar(s);
  root.updateMatrixWorld(true);
  return root;
}

// Every branch of the tree as one mesh. A branch is two cards crossed along it (so it has body from
// any side), each card both ways round (USDZ has no double-sided materials), pointing out from the
// trunk and drooping. Whorls every BRANCH_GAP up the trunk, each with as many branches as its width
// needs, twisted from the whorl below so they don't line up in columns.
const BRANCH_GAP = 0.15, BRANCH_PITCH = 0.42;
function branchGeometry(base, apex, helixR) {
  const card = new THREE.PlaneGeometry(1, 0.5).translate(0.5, 0, 0);
  const back = card.clone();
  back.index.array.reverse();   // the other winding faces the other way
  back.attributes.normal.array.forEach((v, i, a) => (a[i] = -v));
  const one = mergeGeometries([card, back]);
  const parts = [], m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), r = seeded(2026);
  for (let y = base + 0.05, w = 0; y < apex - 0.25; y += BRANCH_GAP, w++) {
    // A drooping tip ends lower down, where the tree is wider: reach for the photos' ring down there.
    const tipY = y - helixR(y) * 0.33, reach = helixR(tipY) * 0.97, n = Math.max(3, Math.round((2 * Math.PI * reach) / BRANCH_PITCH));
    for (let k = 0; k < n; k++) {
      const theta = ((k + (w % 2) * 0.5) / n) * Math.PI * 2 + (r() - 0.5) * 0.3;
      const droop = 0.22 + r() * 0.25, len = (reach / Math.cos(droop)) * (0.9 + r() * 0.12);
      for (const roll of [0.6, -0.6]) {
        e.set(roll + (r() - 0.5) * 0.3, theta, -droop, "YZX");
        m.compose(new THREE.Vector3(0, y + (r() - 0.5) * 0.06, 0), q.setFromEuler(e), new THREE.Vector3(len, len, 1));
        parts.push(one.clone().applyMatrix4(m));
      }
    }
  }
  return mergeGeometries(parts);
}

// A small seeded random, so the tree grows the same every time.
function seeded(seed) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/**
 * The tree's needles, painted: `card` is a fir branch (a stem from the left edge to the right with side
 * shoots, needles along both, shorter toward the tip) on a transparent ground for the alpha-cut branch
 * cards; `fill` is needles all over, tiled around the core.
 */
export function branchTexture() {
  return { card: branchCard(), fill: needleFill() };
}
function needleFill() {
  const S = 256, cv = document.createElement("canvas");
  cv.width = cv.height = S;
  const c = cv.getContext("2d"), r = seeded(11), greens = ["#173d24", "#1d4a2b", "#24573a", "#2d6a40", "#12301d"];
  c.fillStyle = "#132e1d"; c.fillRect(0, 0, S, S);
  c.lineCap = "round";
  for (let i = 0; i < 2600; i++) {
    const x = r() * S, y = r() * S, a = Math.PI / 2 + (r() - 0.5) * 2.2, l = 8 + r() * 12;
    c.strokeStyle = greens[Math.floor(r() * greens.length)]; c.lineWidth = 1.5 + r() * 1.5;
    // Drawn again past each edge so the tile wraps without a seam.
    for (const [dx, dy] of [[0, 0], [S, 0], [-S, 0], [0, S], [0, -S]]) {
      c.beginPath(); c.moveTo(x + dx, y + dy); c.lineTo(x + dx + Math.cos(a) * l, y + dy + Math.sin(a) * l); c.stroke();
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(8, 6);
  return t;
}
function branchCard() {
  const W = 512, H = 256, cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const c = cv.getContext("2d"), r = seeded(7), cy = H / 2;
  const greens = ["#1d4a2b", "#24573a", "#2d6a40", "#173d24", "#367a4a", "#2a5f37"];
  c.lineCap = "round";
  const tips = ["#4b8a55", "#5a9a5e", "#447f4c"];   // this year's growth, lighter, at the ends
  const needles = (x0, y0, x1, y1, size) => {
    const len = Math.hypot(x1 - x0, y1 - y0), ux = (x1 - x0) / len, uy = (y1 - y0) / len;
    for (let d = 0; d < len; d += 3) {
      const x = x0 + ux * d, y = y0 + uy * d, nl = size * (1 - 0.55 * (d / len)) * (0.75 + r() * 0.4);
      const pal = d / len > 0.78 && r() < 0.8 ? tips : greens;
      for (const side of [1, -1]) {
        const a = Math.atan2(uy, ux) + side * (0.75 + r() * 0.35);
        c.strokeStyle = pal[Math.floor(r() * pal.length)]; c.lineWidth = 2 + r() * 1.5;
        c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * nl, y + Math.sin(a) * nl); c.stroke();
      }
    }
  };
  // Side shoots first, so the main stem's needles lie over them.
  for (let t = 0.12, side = 1; t < 0.85; t += 0.09, side = -side) {
    const x = t * W, len = (1 - t) * H * 0.5 + 24, a = side * (0.6 + r() * 0.25);
    needles(x, cy, x + Math.cos(a) * len, cy + Math.sin(a) * len, 20);
  }
  needles(4, cy, W - 6, cy, 26);
  c.strokeStyle = "#3d2f1e"; c.lineWidth = 3; c.beginPath(); c.moveTo(0, cy); c.lineTo(W * 0.85, cy); c.stroke();
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// A picture that shows as itself whatever the room's light: Quick Look and three.js both add the
// emissive map at full strength over a black diffuse.
function unlit(map) {
  return new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: map, roughness: 1 });
}

/** Frees what buildArModel made. The photo and card textures are the page's own and stay. */
export function disposeArModel(root, branch) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.geometry.dispose();
    o.material.dispose();
  });
  branch?.card.dispose(); branch?.fill.dispose();
}

// ---------------------------------------------------------------------------------------------
// iPhone: AR Quick Look
// ---------------------------------------------------------------------------------------------

/** The model as a USDZ file, for a rel="ar" link. */
export async function usdzBlob(root) {
  const [{ USDZExporter }, fflate] = await Promise.all([import("three/addons/exporters/USDZExporter.js"), import("three/addons/libs/fflate.module.js")]);
  root.updateMatrixWorld(true);
  const bytes = await new USDZExporter().parse(root, { quickLookCompatible: true });
  return new Blob([fixUsdz(bytes, fflate)], { type: "model/vnd.usdz+zip" });
}

/**
 * three r160's exporter types two texture-reader inputs as `token` where USD's shader definitions say
 * `string` and `float2`, and Apple's `usdchecker --arkit` fails the file for it. Retyped here, then
 * re-packed as a USDZ must be: uncompressed, model.usda first, every file's data 64-byte aligned.
 */
export function fixUsda(text) {
  return text.replace(/token inputs:varname =/g, "string inputs:varname =").replace(/token inputs:in\.connect =/g, "float2 inputs:in.connect =");
}
function fixUsdz(bytes, { unzipSync, zipSync, strToU8, strFromU8 }) {
  const files = unzipSync(bytes);
  files["model.usda"] = strToU8(fixUsda(strFromU8(files["model.usda"])));
  // The exporter's alignment: pad each local header's extra field so the data after it starts on 64 bytes.
  let offset = 0;
  for (const name of Object.keys(files)) {
    const file = files[name];
    offset += 34 + name.length;
    const mod = offset & 63;
    if (mod !== 4) files[name] = [file, { extra: { 12345: new Uint8Array(64 - mod) } }];
    offset = file.length;
  }
  return zipSync(files, { level: 0 });
}

/**
 * Hands the file to Quick Look. Safari only does so for a rel="ar" link holding an image, and only
 * recognises a blob: address as a model when the link names a .usdz download.
 */
export function openQuickLook(url) {
  const a = document.createElement("a");
  a.rel = "ar"; a.href = url; a.download = "sue-family-2026.usdz"; a.style.display = "none";
  a.appendChild(document.createElement("img"));
  document.body.appendChild(a);
  a.click();
  setTimeout(() => a.remove(), 1000);
}

// ---------------------------------------------------------------------------------------------
// Android: WebXR
// ---------------------------------------------------------------------------------------------

// The tree comes alive in the room, as on the page: it grows up out of the floor turning, the lights
// come on from the bottom up and twinkle with a glow, the star shines, and snow falls around it. The
// stage owns all of that and knows nothing of WebXR, so it can be looked at without a phone.
const GROW_S = 2.4;
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const easeOut = (x) => 1 - Math.pow(1 - x, 3);
const easeBack = (x) => 1 + 2.2 * Math.pow(x - 1, 3) + 1.2 * Math.pow(x - 1, 2);

/**
 * The model, ready to stand in a room: { anchor, placed, place(position, yaw, now), update(now),
 * pick(raycaster), dispose() }. Add `anchor` to the scene; it's in metres with the floor at y = 0.
 * dispose() hands the model back as it was, so it can still be exported or staged again.
 */
export function createArStage({ model, snow = true, reduce = false }) {
  const anchor = new THREE.Group(), grow = new THREE.Group(), shadow = contactShadow();
  anchor.visible = false;
  grow.add(model);
  anchor.add(shadow, grow);
  const inner = model.children[0], meshes = [], bulbs = [];
  model.traverse((o) => { if (o.isMesh) meshes.push(o); if (o.userData.bulb) bulbs.push(o); });

  // Each bulb its own material while staged, so they twinkle apart; the shared ones come back after.
  const r = seeded(5), glowTex = glowTexture();
  const shared = bulbs.map((b) => { const m = b.material; b.material = m.clone(); return m; });
  const twinkle = bulbs.map(() => ({ phase: r() * Math.PI * 2, speed: 1.2 + r() * 2.4 }));
  const gPos = new Float32Array(bulbs.length * 3), gCol = new Float32Array(bulbs.length * 3);
  bulbs.forEach((b, i) => gPos.set([b.position.x, b.position.y, b.position.z], i * 3));
  const glowGeo = new THREE.BufferGeometry();
  glowGeo.setAttribute("position", new THREE.BufferAttribute(gPos, 3));
  glowGeo.setAttribute("color", new THREE.BufferAttribute(gCol, 3));
  const glow = new THREE.Points(glowGeo, new THREE.PointsMaterial({ size: 0.13, map: glowTex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  inner.add(glow);
  const star = meshes.find((m) => m.userData.star);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffc46b, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
  halo.scale.setScalar(1.6);
  if (star) { halo.position.copy(star.position); inner.add(halo); }

  // Snow in a column round the tree, in metres.
  const N = 360, R = 1.6, TOP = 2.6, sPos = new Float32Array(N * 3), flakes = [];
  for (let i = 0; i < N; i++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * R;
    sPos.set([Math.cos(a) * d, r() * TOP, Math.sin(a) * d], i * 3);
    flakes.push({ v: (0.12 + r() * 0.22) * (reduce ? 0.3 : 1), ph: r() * Math.PI * 2 });
  }
  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute("position", new THREE.BufferAttribute(sPos, 3));
  const flakesMesh = new THREE.Points(snowGeo, new THREE.PointsMaterial({ size: 0.025, map: glowTex, color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false }));
  flakesMesh.visible = snow;
  anchor.add(flakesMesh);

  let placedAt = -1, last = 0;
  const c = new THREE.Color();
  return {
    anchor,
    get placed() { return placedAt >= 0; },
    place(position, yaw, now) {
      anchor.position.copy(position);
      anchor.rotation.set(0, yaw, 0);
      anchor.visible = true;
      if (placedAt < 0) placedAt = now;   // it grows the first time; after that a tap just moves it
    },
    update(now) {
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0, t = now / 1000;
      last = now;
      if (placedAt < 0) return;
      const e = (now - placedAt) / 1000, g = reduce ? 1 : clamp01(e / GROW_S);
      const up = easeOut(g), wide = easeBack(clamp01(g * 1.1));
      grow.scale.set(0.3 + 0.7 * wide, Math.max(0.001, up), 0.3 + 0.7 * wide);
      grow.rotation.y = (1 - up) * -1.4;
      shadow.scale.setScalar(Math.max(0.01, wide));
      bulbs.forEach((b, i) => {
        const on = reduce ? 1 : clamp01((e - (GROW_S * 0.75 + b.userData.h * 1.2)) / 0.3);
        const tw = twinkle[i], k = on * (reduce ? 0.9 : 0.55 + 0.45 * Math.sin(t * tw.speed + tw.phase));
        b.material.emissiveIntensity = 0.25 + 0.75 * k;
        c.copy(b.material.emissive).multiplyScalar(k);
        gCol.set([c.r, c.g, c.b], i * 3);
      });
      glowGeo.attributes.color.needsUpdate = true;
      halo.material.opacity = 0.85 * clamp01((e - GROW_S) / 0.8) * (reduce ? 1 : 0.9 + 0.1 * Math.sin(t * 1.7));
      if (flakesMesh.visible) {
        for (let i = 0; i < N; i++) {
          const f = flakes[i];
          let y = sPos[i * 3 + 1] - f.v * dt;
          if (y < 0) y += TOP;
          sPos[i * 3 + 1] = y;
          sPos[i * 3] += Math.sin(t * 0.8 + f.ph) * 0.02 * dt;
        }
        snowGeo.attributes.position.needsUpdate = true;
      }
    },
    pick: (raycaster) => pickPhoto(meshes, raycaster),
    dispose() {
      bulbs.forEach((b, i) => { b.material.dispose(); b.material = shared[i]; });
      inner.remove(glow, halo);
      grow.remove(model);
      for (const o of [glow, flakesMesh, shadow]) { o.geometry.dispose(); o.material.dispose(); }
      halo.material.dispose(); shadow.material.map.dispose(); glowTex.dispose();
    },
  };
}

/**
 * What a tap on the tree means: the photo it hit (its index in the page's list), or for a tap that
 * lands on the branches, the photo closest to the line of the tap, within `near` metres of it and in
 * front of what it hit, as the page does for a near miss (a tap between photos can slip through the
 * needles to the core, so the distance to where it landed says little). -1 for the tree with no photo
 * close, null for a tap that missed the tree (one meant for the floor).
 */
export function pickPhoto(meshes, raycaster, near = 0.08) {
  const hit = raycaster.intersectObjects(meshes, false)[0];
  if (!hit) return null;
  if (hit.object.userData.photo !== undefined) return hit.object.userData.photo;
  const ray = raycaster.ray, v = new THREE.Vector3();
  let best = -1, bestD = near;
  for (const m of meshes) {
    if (m.userData.photo === undefined) continue;
    m.getWorldPosition(v);
    if (v.clone().sub(ray.origin).dot(ray.direction) > hit.distance + 0.02) continue;   // behind what the tap hit
    const d = ray.distanceToPoint(v);
    if (d < bestD) { bestD = d; best = m.userData.photo; }
  }
  return best;
}

function glowTexture() {
  const cv = document.createElement("canvas"); cv.width = cv.height = 64;
  const c = cv.getContext("2d"), g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.25, "rgba(255,255,255,0.75)"); g.addColorStop(1, "rgba(255,255,255,0)");
  c.fillStyle = g; c.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(cv);
}

const HINTS = {
  find: "Point your phone at the floor and move it slowly",
  place: "Tap to put the tree here",
  placed: "Tap a photo to see it. Tap the floor to move the tree.",
};

/**
 * Starts an immersive-ar session on the page's renderer. A ring follows the floor where the phone
 * points; a tap stands the tree there, turned to face you, and it grows. After that a tap on a photo
 * calls onPhoto(index) and a tap on the floor moves the tree. `overlay` is shown over the camera: it
 * holds `hint` and a close button marked `[data-ar-close]`, and whatever else the page puts in it (the
 * photo viewer); a tap on anything in it is that thing's, not the floor's. Returns
 * { update(xrFrame, now) } for the render loop, which must run through renderer.setAnimationLoop.
 */
export async function startWebXR({ renderer, scene, stage, overlay, hint, onPhoto, onEnd }) {
  overlay.hidden = false;
  let session;
  try {
    session = await navigator.xr.requestSession("immersive-ar", {
      requiredFeatures: ["hit-test"],
      optionalFeatures: ["dom-overlay"],
      domOverlay: { root: overlay },
    });
  } catch (e) {
    overlay.hidden = true;
    throw e;
  }
  const closeBtn = overlay.querySelector("[data-ar-close]");
  const keepTap = (e) => { if (e.target !== overlay) e.preventDefault(); };
  overlay.addEventListener("beforexrselect", keepTap);
  const close = () => session.end();
  closeBtn?.addEventListener("click", close);
  const unhook = () => { overlay.removeEventListener("beforexrselect", keepTap); closeBtn?.removeEventListener("click", close); };

  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType("local");
  let space, hitSource;
  try {
    await renderer.xr.setSession(session);
    space = renderer.xr.getReferenceSpace();
    hitSource = await session.requestHitTestSource({ space: await session.requestReferenceSpace("viewer") });
  } catch (e) {
    // Started but can't find the floor: leave rather than strand the visitor in a camera view.
    unhook();
    await session.end().catch(() => {});
    renderer.xr.enabled = false;
    overlay.hidden = true;
    throw e;
  }

  const reticle = new THREE.Mesh(new THREE.RingGeometry(0.12, 0.15, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xf3b65b, transparent: true, opacity: 0.9 }));
  reticle.matrixAutoUpdate = false; reticle.visible = false;
  scene.add(reticle, stage.anchor);

  const say = (k) => { if (hint.dataset.state !== k) { hint.dataset.state = k; hint.textContent = HINTS[k]; } };
  say("find");

  const cam = new THREE.Vector3(), at = new THREE.Vector3(), q = new THREE.Quaternion(), raycaster = new THREE.Raycaster();
  session.addEventListener("select", (ev) => {
    if (stage.placed) {
      const pose = ev.frame.getPose(ev.inputSource.targetRaySpace, space);
      if (pose) {
        const { position: o, orientation: d } = pose.transform;
        raycaster.ray.origin.set(o.x, o.y, o.z);
        raycaster.ray.direction.set(0, 0, -1).applyQuaternion(q.set(d.x, d.y, d.z, d.w));
        stage.anchor.updateMatrixWorld(true);
        const picked = stage.pick(raycaster);
        if (picked !== null) { if (picked >= 0) onPhoto?.(picked); return; }
      }
    }
    if (!reticle.visible) return;
    at.setFromMatrixPosition(reticle.matrix);
    renderer.xr.getCamera().getWorldPosition(cam);
    stage.place(at, Math.atan2(cam.x - at.x, cam.z - at.z), performance.now());
    say("placed");
  });

  session.addEventListener("end", () => {
    hitSource.cancel?.();
    unhook();
    scene.remove(reticle, stage.anchor);
    reticle.geometry.dispose(); reticle.material.dispose();
    renderer.xr.enabled = false;
    overlay.hidden = true;
    onEnd?.();
  });

  return {
    update(xrFrame, now) {
      stage.update(now);
      if (!xrFrame) return;
      const pose = xrFrame.getHitTestResults(hitSource)[0]?.getPose(space);
      reticle.visible = !!pose;
      if (pose) reticle.matrix.fromArray(pose.transform.matrix);
      if (!stage.placed) say(pose ? "place" : "find");
    },
  };
}
// A soft shadow on the floor, so the tree stands rather than floats. Quick Look draws its own.
function contactShadow() {
  const cv = document.createElement("canvas"); cv.width = cv.height = 128;
  const c = cv.getContext("2d"), g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, "rgba(0,0,0,0.45)"); g.addColorStop(0.6, "rgba(0,0,0,0.2)"); g.addColorStop(1, "rgba(0,0,0,0)");
  c.fillStyle = g; c.fillRect(0, 0, 128, 128);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false }));
  m.position.y = 0.002;
  return m;
}
