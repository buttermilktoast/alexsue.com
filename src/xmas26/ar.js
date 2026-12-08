// "See it in your room": the tree, standing on the visitor's floor. iPhones get AR Quick Look (iOS places
// a USDZ model with its own tracking; Safari has no WebXR), Android Chrome gets a WebXR session that draws
// this page's own renderer over the camera. Both show the same model, built here from the page's tree.
//
// The model is its own build rather than the page's tree: USDZ carries meshes with MeshStandardMaterial
// only, so the needle haze, glows and fairy-light sprites become cone tiers, a trunk and little bulbs.
// Photos are unlit (black diffuse, the photo as the emissive map) so they read the same in a dim living
// room as on the page, and Quick Look and three.js agree on how they look.
import * as THREE from "three";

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
 */
export function buildArModel({ shape, polaroids, polaroidSize, lights = [], star, card }) {
  const { bottom, top, rBottom, rTop, ground } = shape;
  const inner = new THREE.Group();
  const helixR = (y) => rBottom + (rTop - rBottom) * THREE.MathUtils.clamp((y - bottom) / (top - bottom), 0, 1);

  // Foliage: overlapping tiers, each a cone inside the photos' helix so no polaroid sinks into it.
  const leaf = new THREE.MeshStandardMaterial({ color: 0x235236, roughness: 0.9, emissive: 0x0a1f14 });
  const base = bottom - 0.15, apex = top + 0.2, TIERS = 5, tierH = (apex - base) * 0.42, step = (apex - base - tierH) / (TIERS - 1);
  for (let k = 0; k < TIERS; k++) {
    const yb = base + k * step, r = Math.max(0.15, helixR(yb) * 0.86);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(r, tierH, 32), leaf);
    cone.position.y = yb + tierH / 2;
    inner.add(cone);
  }
  const trunkH = base + 0.3 - ground;
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, trunkH, 16), new THREE.MeshStandardMaterial({ color: 0x5a3b22, roughness: 0.95 }));
  trunk.position.y = ground + trunkH / 2;
  inner.add(trunk);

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
    const bulb = new THREE.SphereGeometry(0.04, 10, 8), mats = new Map();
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
    inner.add(new THREE.Mesh(new THREE.TubeGeometry(curve, lights.length * 3, 0.008, 4), new THREE.MeshStandardMaterial({ color: 0x2c4a36, roughness: 0.8 })));
  }

  if (star) {
    const s = new THREE.Mesh(star.geometry, new THREE.MeshStandardMaterial({ color: 0xf6c768, emissive: 0xf2a83a, metalness: 0.5, roughness: 0.35 }));
    s.position.y = star.y;
    inner.add(s);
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
    o.material.dispose();
  });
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

const HINTS = {
  find: "Point your phone at the floor and move it slowly",
  place: "Tap to put the tree here",
  placed: "Walk around it. Tap the floor to move it.",
};

/**
 * Starts an immersive-ar session on the page's renderer. A ring follows the floor where the phone
 * points; a tap stands the tree there, turned to face you. `overlay` is shown over the camera (it
 * holds `hint` and a close button marked `[data-ar-close]`). Returns { update(xrFrame) } for the
 * render loop, which must run through renderer.setAnimationLoop.
 */
export async function startWebXR({ renderer, scene, model, overlay, hint, onEnd }) {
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
  // A tap on the overlay's own buttons isn't a tap on the floor.
  const keepTap = (e) => e.preventDefault();
  closeBtn?.addEventListener("beforexrselect", keepTap);
  const close = () => session.end();
  closeBtn?.addEventListener("click", close);

  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType("local");
  let space, hitSource;
  try {
    await renderer.xr.setSession(session);
    space = renderer.xr.getReferenceSpace();
    hitSource = await session.requestHitTestSource({ space: await session.requestReferenceSpace("viewer") });
  } catch (e) {
    // Started but can't find the floor: leave rather than strand the visitor in a camera view.
    closeBtn?.removeEventListener("beforexrselect", keepTap);
    closeBtn?.removeEventListener("click", close);
    await session.end().catch(() => {});
    renderer.xr.enabled = false;
    overlay.hidden = true;
    throw e;
  }

  const reticle = new THREE.Mesh(new THREE.RingGeometry(0.12, 0.15, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xf3b65b, transparent: true, opacity: 0.9 }));
  reticle.matrixAutoUpdate = false; reticle.visible = false;
  const shadow = contactShadow();
  const anchor = new THREE.Group();
  anchor.add(shadow, model); anchor.visible = false;
  scene.add(reticle, anchor);

  let placed = false;
  const say = (k) => { if (hint.dataset.state !== k) { hint.dataset.state = k; hint.textContent = HINTS[k]; } };
  say("find");

  const cam = new THREE.Vector3(), at = new THREE.Vector3();
  session.addEventListener("select", () => {
    if (!reticle.visible) return;
    at.setFromMatrixPosition(reticle.matrix);
    renderer.xr.getCamera().getWorldPosition(cam);
    anchor.position.copy(at);
    anchor.rotation.set(0, Math.atan2(cam.x - at.x, cam.z - at.z), 0);
    anchor.visible = true; placed = true;
    say("placed");
  });

  session.addEventListener("end", () => {
    hitSource.cancel?.();
    closeBtn?.removeEventListener("beforexrselect", keepTap);
    closeBtn?.removeEventListener("click", close);
    scene.remove(reticle, anchor);
    anchor.remove(model);
    reticle.geometry.dispose(); reticle.material.dispose();
    shadow.geometry.dispose(); shadow.material.map.dispose(); shadow.material.dispose();
    renderer.xr.enabled = false;
    overlay.hidden = true;
    onEnd?.();
  });

  return {
    update(xrFrame) {
      if (!xrFrame) return;
      const hit = xrFrame.getHitTestResults(hitSource)[0];
      const pose = hit?.getPose(space);
      reticle.visible = !!pose;
      if (pose) reticle.matrix.fromArray(pose.transform.matrix);
      if (!placed) say(pose ? "place" : "find");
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
