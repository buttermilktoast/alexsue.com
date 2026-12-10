// "In your room": the family's tree standing on the visitor's floor, the year's polaroids spiralling up
// a fir tree, with the page's fairy lights, star and card. Three looks were tried on a phone: a solid
// cone read as a plastic toy; the page's own tree (a haze of glowing needles) read as empty in a lit
// room, because the page's dark background does half its work; a tree of drooping branches is the one
// that stays. The branches are built the way games build trees: cards with needles painted on and cut
// out by alpha, around a needled core, on a trunk (buildFoliage).
//
// Android Chrome gets a WebXR session that draws this page's own renderer over the camera, so it carries
// the page's own tree (createArStage), intro and twinkling lights included, with the branches swapped in
// for its needle haze. iPhones get AR Quick Look: iOS places a USDZ file with its own tracking (Safari
// has no WebXR), and USDZ carries only meshes with MeshStandardMaterial, so buildArModel remakes the
// tree from those: the light sprites become bulbs on a wire. Photos are unlit (black diffuse, the photo
// as the emissive map) so they read in a dim living room as on the page.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/** Floor to the tip of the star, in metres, on Android (WebXR): a real tree's height, so it stands in the room. */
export const AR_HEIGHT = 1.8;
/**
 * The same on an iPhone (AR Quick Look): smaller, so it lands easily on a floor or a coffee table and the
 * whole tree fits the phone's view while it's being placed. Tried on a phone: 0.9 m looked a little small,
 * 1.2 m a little big. Quick Look lets people pinch it bigger.
 */
export const QUICK_LOOK_HEIGHT = 1;
/** Page units to metres: the scale that stands the page's tree from `ground` to `top` at AR_HEIGHT. */
export const arScale = (ground, top) => AR_HEIGHT / (top - ground);

/**
 * The size for one of the page's glowing points (three.js PointsMaterial) in AR. A point's size is in
 * screen terms, scaled by distance but not by its object's scale or the camera's field of view, so in
 * AR, where the tree is scaled down to metres and the phone's camera sees wider than the page's, the
 * page's sizes drew lights and needles about five times too big: they ran together into a white band
 * (seen on a phone). This keeps each point the same size against the tree as on the page.
 * `projection5` is the AR camera's projection matrix element [5], 1 / tan(half its vertical view).
 */
export function arPointSize(pageSize, { scale, pageTanHalf, projection5 }) {
  return pageSize * scale * pageTanHalf * projection5;
}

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

// ---------------------------------------------------------------------------------------------
// iPhone: the page's tree as a model for AR Quick Look
// ---------------------------------------------------------------------------------------------

/**
 * The tree's body, in the page's units, shared by both phones: a trunk from `ground` up into a needled
 * core, and whorls of drooping branches whose tips reach the photos' ring, so the photos hang on them.
 * `shape` is the page's helix cone: { bottom, top, rBottom, rTop, ground }. `branch` is branchTexture().
 */
export function buildFoliage(shape, branch) {
  const { bottom, top, rBottom, rTop, ground } = shape;
  const helixR = (y) => rBottom + (rTop - rBottom) * THREE.MathUtils.clamp((y - bottom) / (top - bottom), 0, 1);
  const g = new THREE.Group(), base = bottom - 0.15, apex = top + 0.2;
  // The core is needled too: branches pointing at you are seen end-on, and it shows between them.
  const core = new THREE.Mesh(new THREE.ConeGeometry(helixR(base) * 0.62, apex - base, 24), new THREE.MeshStandardMaterial({ map: branch.fill, roughness: 1 }));
  core.position.y = (base + apex) / 2;
  const leaves = new THREE.Mesh(branchGeometry(base, apex, helixR), new THREE.MeshStandardMaterial({ map: branch.card, alphaTest: 0.5, roughness: 0.85 }));
  const trunkH = base + 0.3 - ground;
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, trunkH, 16), new THREE.MeshStandardMaterial({ color: 0x5a3b22, roughness: 0.95 }));
  trunk.position.y = ground + trunkH / 2;
  g.add(core, leaves, trunk);
  return g;
}

/** Where the card stands in AR: on the floor at the front of the tree, under the lowest branches, leaning back a little. */
export const cardSpot = ({ ground, rBottom }, h) => ({ y: ground + h / 2 + 0.005, z: rBottom * 0.95, lean: -0.08 });

/**
 * The tree as a USDZ-ready model for Quick Look, in metres (QUICK_LOOK_HEIGHT tall), standing on y = 0 and facing +z (the card's
 * side). In the page's units:
 *   shape     { bottom, top, rBottom, rTop, ground }  the helix cone and the floor
 *   polaroids [{ texture, pos, quat, scale }]        each photo's resting pose
 *   polaroidSize [w, h]
 *   lights    [{ pos: [x, y, z], color: [r, g, b] }] the fairy lights, in order along the strand
 *   star      { geometry, y }
 *   card      { front, back, w, h }                  textures and size, or null
 *   branch    branchTexture()'s { card, fill }
 */
export function buildArModel({ shape, polaroids, polaroidSize, lights = [], star, card, branch }) {
  const inner = new THREE.Group();
  inner.add(buildFoliage(shape, branch));

  // Polaroids: a paper back with the photo face just in front of it.
  const [pw, ph] = polaroidSize;
  const back = new THREE.BoxGeometry(pw, ph, 0.006), face = new THREE.PlaneGeometry(pw, ph);
  const paper = new THREE.MeshStandardMaterial({ color: 0xe9e2d4, roughness: 0.9 });
  for (const p of polaroids) {
    const g = new THREE.Group();
    g.position.copy(p.pos); g.quaternion.copy(p.quat); g.scale.setScalar(p.scale);
    g.add(new THREE.Mesh(back, paper));
    const photo = new THREE.Mesh(face, unlit(p.texture));
    photo.position.z = 0.0035;
    g.add(photo);
    inner.add(g);
  }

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
      inner.add(m);
    });
    const curve = new THREE.CatmullRomCurve3(lights.map((l) => new THREE.Vector3(...l.pos)));
    inner.add(new THREE.Mesh(new THREE.TubeGeometry(curve, lights.length * 3, 0.006, 4), new THREE.MeshStandardMaterial({ color: 0x2c4a36, roughness: 0.8 })));
  }

  // The page's star is flat and spins; Quick Look can't spin it, and from the side it'd be a stick: two, crossed.
  if (star) {
    const gold = new THREE.MeshStandardMaterial({ color: 0xf6c768, emissive: 0xf2a83a, metalness: 0.5, roughness: 0.35 });
    for (const turn of [0, Math.PI / 2]) {
      const s = new THREE.Mesh(star.geometry, gold);
      s.position.y = star.y; s.rotation.y = turn;
      inner.add(s);
    }
  }

  // The card: a gold-edged slab with a picture each side, standing at the front.
  if (card) {
    const c = new THREE.Group(), spot = cardSpot(shape, card.h);
    c.add(new THREE.Mesh(new THREE.BoxGeometry(card.w, card.h, 0.02), new THREE.MeshStandardMaterial({ color: 0xd1b15a, roughness: 0.4, metalness: 0.3 })));
    const plane = new THREE.PlaneGeometry(card.w, card.h);
    const front = new THREE.Mesh(plane, unlit(card.front)); front.position.z = 0.011; c.add(front);
    if (card.back) { const b = new THREE.Mesh(plane, unlit(card.back)); b.position.z = -0.011; b.rotation.y = Math.PI; c.add(b); }
    c.position.set(0, spot.y, spot.z);
    c.rotation.x = spot.lean;
    inner.add(c);
  }

  // Into metres, with the floor at 0.
  const box = new THREE.Box3().setFromObject(inner);
  const s = QUICK_LOOK_HEIGHT / (box.max.y - shape.ground);
  inner.position.y = -shape.ground;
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

/**
 * Frees what buildArModel or buildFoliage made, and the branch textures if given. The photo and card
 * textures are the page's own and stay.
 */
export function disposeArModel(root, branch) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.geometry.dispose();
    o.material.dispose();
  });
  branch?.card.dispose(); branch?.fill.dispose();
}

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
 * The model's address with Quick Look's banner parameters, for a hint inside Quick Look. Apple documents
 * them for https: models; whether Quick Look reads them off a blob: address is untested.
 */
export const QUICK_LOOK_BANNER = { checkoutTitle: "The Sue family's tree", checkoutSubtitle: "Drag to move · Pinch to resize" };
export function quickLookUrl(url, banner = QUICK_LOOK_BANNER) {
  const hash = Object.entries(banner).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
  return hash ? `${url.split("#")[0]}#${hash}` : url;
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
// Android: the page's own tree, in the room, through WebXR
// ---------------------------------------------------------------------------------------------

/**
 * Carries the page's own objects (`content`: the tree and the card) into the room for an AR session:
 * { anchor, placed, place(position, yaw) → true the first time, update(now), pick(raycaster, photos),
 * dispose() }. Add `anchor` to the scene. The page's units become metres so that `ground` (the floor)
 * sits on the room's floor and `top` (the star's tip) is AR_HEIGHT up; `radius` bounds the tree, for
 * telling a tap on the tree from one on the floor. Snow falls round it. dispose() puts the objects back
 * where they were. Nothing here knows WebXR, so it can be looked at on a desktop.
 */
export function createArStage({ content, ground, top, radius, snow = true, reduce = false }) {
  const s = arScale(ground, top), anchor = new THREE.Group(), rig = new THREE.Group();
  rig.scale.setScalar(s);
  rig.position.y = -ground * s;
  const homes = content.map((o) => [o, o.parent]);
  for (const o of content) rig.add(o);
  anchor.add(rig);
  anchor.visible = false;
  const bounds = new THREE.Box3(new THREE.Vector3(-radius, ground, -radius), new THREE.Vector3(radius, top, radius));

  // Snow in a column round the tree, in metres.
  const r = seeded(5), dot = dotTexture(), N = 360, R = 1.6, TOP = 2.6, sPos = new Float32Array(N * 3), flakes = [];
  for (let i = 0; i < N; i++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * R;
    sPos.set([Math.cos(a) * d, r() * TOP, Math.sin(a) * d], i * 3);
    flakes.push({ v: (0.12 + r() * 0.22) * (reduce ? 0.3 : 1), ph: r() * Math.PI * 2 });
  }
  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute("position", new THREE.BufferAttribute(sPos, 3));
  const flakesMesh = new THREE.Points(snowGeo, new THREE.PointsMaterial({ size: 0.025, map: dot, color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false }));
  flakesMesh.visible = snow;
  anchor.add(flakesMesh);

  let placed = false, last = 0;
  return {
    anchor,
    get placed() { return placed; },
    place(position, yaw) {
      anchor.position.copy(position);
      anchor.rotation.set(0, yaw, 0);
      anchor.visible = true;
      const first = !placed;
      placed = true;
      return first;
    },
    update(now) {
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0, t = now / 1000;
      last = now;
      if (!placed || !flakesMesh.visible) return;
      for (let i = 0; i < N; i++) {
        const f = flakes[i];
        let y = sPos[i * 3 + 1] - f.v * dt;
        if (y < 0) y += TOP;
        sPos[i * 3 + 1] = y;
        sPos[i * 3] += Math.sin(t * 0.8 + f.ph) * 0.02 * dt;
      }
      snowGeo.attributes.position.needsUpdate = true;
    },
    pick(raycaster, photos) {
      anchor.updateMatrixWorld(true);
      return pickPhoto(photos, raycaster, { bounds: bounds.clone().applyMatrix4(rig.matrixWorld) });
    },
    dispose() {
      for (const [o, parent] of homes) parent ? parent.add(o) : rig.remove(o);
      snowGeo.dispose(); flakesMesh.material.dispose(); dot.dispose();
    },
  };
}

/**
 * What a tap means, given the photos (meshes, in the page's order) and the tap's ray: the index of the
 * photo it hit; for a tap into the tree (`bounds`) that missed them all, the photo facing the tap that's
 * closest to its line, within `near` metres of its middle (a polaroid is about 13 cm wide), as the page does for a near miss (the needle haze has
 * nothing to hit); -1 for a tap into the tree with no photo close; null for a tap that missed the tree,
 * which is one meant for the floor.
 */
export function pickPhoto(photos, raycaster, { near = 0.12, bounds = null } = {}) {
  // A photo on the far side shows its back through the haze; only one facing you can be tapped.
  const ray = raycaster.ray, facing = new THREE.Vector3();
  const towardYou = (m) => facing.set(0, 0, 1).transformDirection(m.matrixWorld).dot(ray.direction) < 0;
  const hit = raycaster.intersectObjects(photos.filter((m) => m.visible), false).find((h) => towardYou(h.object));
  if (hit) return photos.indexOf(hit.object);
  if (!bounds || !ray.intersectsBox(bounds)) return null;
  const v = new THREE.Vector3();
  let best = -1, bestD = near;
  photos.forEach((m, i) => {
    if (!m.visible || !towardYou(m)) return;
    const d = ray.distanceToPoint(m.getWorldPosition(v));
    if (d < bestD) { bestD = d; best = i; }
  });
  return best;
}

// A small seeded random, so the tree grows and the snow falls the same way every time.
function seeded(seed) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function dotTexture() {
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
 * points; a tap stands the tree there, turned to face you, and calls onPlace(first). After that a tap
 * on a photo calls onPhoto(index) and a tap on the floor moves the tree. `overlay` is shown over the
 * camera: it holds `hint`, a close button marked `[data-ar-close]`, and whatever else the page puts in it
 * (the photo viewer); a tap on anything in it is that thing's, not the floor's. Returns
 * { update(xrFrame, now) } for the render loop, which must run through renderer.setAnimationLoop.
 */
export async function startWebXR({ renderer, scene, stage, photos, overlay, hint, onPlace, onPhoto, onEnd }) {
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
        const picked = stage.pick(raycaster, photos);
        if (picked !== null) { if (picked >= 0) onPhoto?.(picked); return; }
      }
    }
    if (!reticle.visible) return;
    at.setFromMatrixPosition(reticle.matrix);
    renderer.xr.getCamera().getWorldPosition(cam);
    const first = stage.place(at, Math.atan2(cam.x - at.x, cam.z - at.z));
    say("placed");
    onPlace?.(first);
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
