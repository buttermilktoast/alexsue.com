// "In your room": the tree from the page, standing on the visitor's floor, looking as it does on the page:
// no trunk and no branches, a haze of green needles with the year's polaroids spiralling up it, a strand
// of fairy lights, the star, and the card underneath. (A solid tree, then a branched one, were tried
// first; the family wanted the page's tree.)
//
// Android Chrome gets a WebXR session that draws this page's own renderer over the camera, so it shows
// the page's own tree, intro and twinkling included (createArStage carries it into the room). iPhones get
// AR Quick Look: iOS places a USDZ file with its own tracking (Safari has no WebXR), and USDZ carries only
// meshes with MeshStandardMaterial, so buildArModel remakes the tree from those: the glowing needle points
// become tiny solid specks, the light sprites become bulbs on a wire. Photos are unlit (black diffuse, the
// photo as the emissive map) so they read in a dim living room as on the page.
import * as THREE from "three";

/** Floor to the tip of the star, in metres: a real tree's height, so it stands in the room. */
export const AR_HEIGHT = 1.8;
/**
 * How much brighter the needle haze is in AR. The page draws it as faint additive glows, which show on
 * the page's dark green and vanish against a lit room, so in AR it's drawn solid and lifted.
 */
export const HAZE_BOOST = 1.8;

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
 * The page's tree as a USDZ-ready model, in metres, standing on y = 0 and facing +z (the card's side).
 * Everything is placed where the page has it. In scene units, from the page:
 *   ground    the floor's height (the warm pool under the card)
 *   polaroids [{ texture, pos, quat, scale }]        each photo's resting pose
 *   polaroidSize [w, h]
 *   haze      { positions, colors }                  the needle points (Float32Arrays, xyz and linear rgb)
 *   lights    [{ pos: [x, y, z], color: [r, g, b] }] the fairy lights, in order along the strand
 *   star      { geometry, y }
 *   card      { front, back, w, h, y }               textures, size and height, or null
 */
export function buildArModel({ ground, polaroids, polaroidSize, haze = null, lights = [], star, card }) {
  const inner = new THREE.Group();

  if (haze) inner.add(hazeMesh(haze));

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

  // Fairy lights: a bulb at every other light, on a wire through all of them, as the page's thin line.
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

  // The card under the tree, where the page has it: a gold-edged slab with a picture each side.
  if (card) {
    const c = new THREE.Group();
    c.add(new THREE.Mesh(new THREE.BoxGeometry(card.w, card.h, 0.02), new THREE.MeshStandardMaterial({ color: 0xd1b15a, roughness: 0.4, metalness: 0.3 })));
    const plane = new THREE.PlaneGeometry(card.w, card.h);
    const front = new THREE.Mesh(plane, unlit(card.front)); front.position.z = 0.011; c.add(front);
    if (card.back) { const b = new THREE.Mesh(plane, unlit(card.back)); b.position.z = -0.011; b.rotation.y = Math.PI; c.add(b); }
    c.position.y = card.y;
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

// The needle haze as one mesh: a tiny octahedron at each of the page's points, coloured from a strip of
// greens by how bright the page's point is (USDZ from three carries no vertex colours, but it does UVs).
const HAZE_LEVELS = 8, SPECK = 0.016;
function hazeMesh({ positions, colors }) {
  const n = positions.length / 3;
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < n; i++) { lo = Math.min(lo, colors[i * 3 + 1]); hi = Math.max(hi, colors[i * 3 + 1]); }
  // The strip: the page's darkest and brightest needle colours and the steps between, lifted.
  const strip = paletteTexture(HAZE_LEVELS, (k) => {
    const pick = (lvl) => { let best = 0, bd = Infinity; for (let i = 0; i < n; i++) { const d = Math.abs(colors[i * 3 + 1] - lvl); if (d < bd) { bd = d; best = i; } } return best; };
    const i = pick(lo + ((hi - lo) * k) / (HAZE_LEVELS - 1));
    return new THREE.Color(colors[i * 3], colors[i * 3 + 1], colors[i * 3 + 2]).multiplyScalar(HAZE_BOOST);
  });
  const dirs = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  const faces = [[0, 2, 4], [2, 1, 4], [1, 3, 4], [3, 0, 4], [2, 0, 5], [1, 2, 5], [3, 1, 5], [0, 3, 5]];   // outward, counter-clockwise
  const pos = new Float32Array(n * 18), nor = new Float32Array(n * 18), uv = new Float32Array(n * 12), idx = new Uint32Array(n * 24);
  for (let i = 0; i < n; i++) {
    const k = hi > lo ? Math.round(((colors[i * 3 + 1] - lo) / (hi - lo)) * (HAZE_LEVELS - 1)) : 0, u = (k + 0.5) / HAZE_LEVELS;
    dirs.forEach((d, j) => {
      const at = i * 6 + j;
      pos.set([positions[i * 3] + d[0] * SPECK, positions[i * 3 + 1] + d[1] * SPECK, positions[i * 3 + 2] + d[2] * SPECK], at * 3);
      nor.set(d, at * 3);
      uv.set([u, 0.5], at * 2);
    });
    faces.forEach((f, j) => idx.set(f.map((v) => i * 6 + v), i * 24 + j * 3));
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  const mesh = new THREE.Mesh(geo, unlit(strip));
  mesh.userData.haze = true;
  return mesh;
}

// A strip of `count` colour blocks, 8 pixels each, for UVs to point at the middle of. Drawn on a canvas
// in the browser; in node (the tests) it's a texture with nothing to draw on.
function paletteTexture(count, colorAt) {
  const cv = globalThis.document?.createElement("canvas");
  if (!cv) return Object.assign(new THREE.Texture(), { userData: { own: true } });
  cv.width = count * 8; cv.height = 8;
  const c = cv.getContext("2d");
  for (let k = 0; k < count; k++) { c.fillStyle = colorAt(k).getStyle(); c.fillRect(k * 8, 0, 8, 8); }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.userData.own = true;
  return t;
}

// A picture that shows as itself whatever the room's light: Quick Look and three.js both add the
// emissive map at full strength over a black diffuse.
function unlit(map) {
  return new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: map, roughness: 1 });
}

/** Frees what buildArModel made. The photo and card textures are the page's own and stay. */
export function disposeArModel(root) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.geometry.dispose();
    if (o.material.emissiveMap?.userData.own) o.material.emissiveMap.dispose();
    o.material.dispose();
  });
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
  const s = AR_HEIGHT / (top - ground), anchor = new THREE.Group(), rig = new THREE.Group();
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

// A small seeded random, so the snow falls the same way every time.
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
