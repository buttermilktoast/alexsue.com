// node --test src/xmas26/ar.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { QUICK_LOOK_HEIGHT, quickLookUrl, quickLookCandidate, arMode, buildArModel, buildFoliage, cardSpot, fixUsda, pickPhoto, arScale, arPointSize } from './ar.js'

const SAFARI_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1'
const CHROME_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/142.0 Mobile/15E148 Safari/604.1'
const INSTAGRAM_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 400.0'
const IPAD_DESKTOP_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15'
const PIXEL = 'Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0 Mobile Safari/537.36'

test('quickLookCandidate: iOS browsers that hand rel="ar" links to Quick Look, nothing else', () => {
  assert.equal(quickLookCandidate({ userAgent: SAFARI_IPHONE, relListAr: true }), true)
  assert.equal(quickLookCandidate({ userAgent: CHROME_IPHONE }), true, 'Chrome on iOS, even if relList says no')
  assert.equal(quickLookCandidate({ userAgent: INSTAGRAM_IPHONE }), false, 'an in-app browser')
  assert.equal(quickLookCandidate({ userAgent: IPAD_DESKTOP_UA, platform: 'MacIntel', maxTouchPoints: 5, relListAr: true }), true, 'an iPad asking for the desktop site')
  assert.equal(quickLookCandidate({ userAgent: IPAD_DESKTOP_UA, platform: 'MacIntel', maxTouchPoints: 0, relListAr: true }), false, 'a Mac')
  assert.equal(quickLookCandidate({ userAgent: PIXEL, relListAr: true }), false)
  assert.equal(quickLookCandidate(), false)
})

const doc = (ar) => ({ createElement: () => ({ relList: { supports: (t) => ar && t === 'ar' } }) })

test('arMode: WebXR first, then Quick Look, else none', async () => {
  const xr = (ok) => ({ isSessionSupported: async (m) => ok && m === 'immersive-ar' })
  assert.equal(await arMode({ userAgent: PIXEL, xr: xr(true) }, doc(false)), 'webxr')
  assert.equal(await arMode({ userAgent: PIXEL, xr: xr(false) }, doc(false)), null, 'Android without ARCore')
  assert.equal(await arMode({ userAgent: SAFARI_IPHONE }, doc(true)), 'quicklook')
  assert.equal(await arMode({ userAgent: PIXEL, xr: { isSessionSupported: async () => { throw new Error('blocked') } } }, doc(false)), null)
  assert.equal(await arMode({ userAgent: IPAD_DESKTOP_UA, platform: 'MacIntel', maxTouchPoints: 0 }, doc(true)), null, 'desktop')
})

// The page's tree in miniature: the same shape constants as main.js.
const SHAPE = { bottom: -0.2, top: 3.3, rBottom: 1.95, rTop: 0.2, ground: -1.75 }
function model({ withCard = true, n = 12 } = {}) {
  const tex = new THREE.Texture()
  const polaroids = Array.from({ length: n }, (_, i) => {
    const a = i * 1.3, y = -0.2 + (i / n) * 3.5, r = 1.95 - (i / n) * 1.75
    return { texture: tex, pos: new THREE.Vector3(r * Math.sin(a), y, r * Math.cos(a)), quat: new THREE.Quaternion(), scale: 0.8 }
  })
  const lights = Array.from({ length: 40 }, (_, k) => ({ pos: [Math.sin(k), -0.2 + k * 0.08, Math.cos(k)], color: [1, 0.72, 0.36] }))
  const star = { geometry: new THREE.BoxGeometry(0.48, 0.48, 0.09), y: 3.68 }
  const card = withCard ? { front: tex, back: tex, w: 1.54, h: 1.1 } : null
  return buildArModel({ shape: SHAPE, polaroids, polaroidSize: [0.42, 0.51], lights, star, card, branch: { card: new THREE.Texture(), fill: new THREE.Texture() } })
}

test('buildArModel: Quick Look\'s height (a floor or a coffee table), standing on the floor', () => {
  for (const withCard of [true, false]) {
    const box = new THREE.Box3().setFromObject(model({ withCard }))
    assert.ok(Math.abs(box.max.y - QUICK_LOOK_HEIGHT) < 1e-6, `top ${box.max.y}`)
    assert.ok(Math.abs(box.min.y) < 0.01, `bottom ${box.min.y}`)
  }
})

test('buildArModel: everything Quick Look can show (single-sided MeshStandardMaterial meshes, no sprites or points)', () => {
  let meshes = 0
  model().traverse((o) => {
    assert.ok(!o.isPoints && !o.isSprite && !o.isLine, o.type)
    if (!o.isMesh) return
    meshes++
    assert.equal(Array.isArray(o.material), false)
    assert.equal(o.material.isMeshStandardMaterial, true, o.material.type)
    assert.equal(o.material.side, THREE.FrontSide)
    assert.ok(o.matrixWorld.determinant() > 0, 'no mirrored meshes')
  })
  assert.ok(meshes > 12 * 2)
})

test('buildArModel: photos and the card show as themselves, unlit', () => {
  const faces = []
  model().traverse((o) => { if (o.isMesh && o.material.emissiveMap) faces.push(o.material) })
  assert.equal(faces.length, 12 + 2, 'every polaroid and both sides of the card')
  for (const m of faces) {
    assert.equal(m.map, null)
    assert.equal(m.color.getHex(), 0x000000)
    assert.equal(m.emissive.getHex(), 0xffffff)
  }
})

test('buildFoliage: a trunk on the floor, and branches as one alpha-cut mesh out to the photos\' ring with a fir\'s skirt', () => {
  const f = buildFoliage(SHAPE, { card: new THREE.Texture(), fill: new THREE.Texture() })
  f.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(f)
  assert.ok(Math.abs(box.min.y - SHAPE.ground) < 1e-6, 'the trunk stands on the floor')
  const cut = f.children.filter((o) => o.material.alphaTest > 0)
  assert.equal(cut.length, 1)
  const pos = cut[0].geometry.attributes.position
  let reach = 0
  for (let i = 0; i < pos.count; i++) reach = Math.max(reach, Math.hypot(pos.getX(i), pos.getZ(i)))
  assert.ok(reach > 1.95 * 0.95 && reach < 1.95 * 1.12, `branches reach ${reach}`)
})

test('cardSpot: the card stands on the floor in front of the branches', () => {
  const spot = cardSpot(SHAPE, 1.1)
  assert.ok(Math.abs(spot.y - 1.1 / 2 - SHAPE.ground) < 0.01)
  assert.ok(spot.z > 1.95 * 0.9)
})

test('fixUsda: retypes the texture reader inputs that fail usdchecker --arkit, and nothing else', () => {
  const usda = [
    'uniform token info:id = "UsdPrimvarReader_float2"',
    'token inputs:varname = "st"',
    'token inputs:in.connect = </Materials/Material_1/PrimvarReader_emissive.outputs:result>',
    'token inputs:sourceColorSpace = "sRGB"',
    'token outputs:surface',
  ].join('\n')
  assert.equal(fixUsda(usda), [
    'uniform token info:id = "UsdPrimvarReader_float2"',
    'string inputs:varname = "st"',
    'float2 inputs:in.connect = </Materials/Material_1/PrimvarReader_emissive.outputs:result>',
    'token inputs:sourceColorSpace = "sRGB"',
    'token outputs:surface',
  ].join('\n'))
})

test('pickPhoto: a photo hit, a near miss into the tree, a miss into the tree, and the floor', () => {
  // Three polaroids facing out from a tree of radius 1 (metres here): front, right, back.
  const photos = [[0, 1, 1, 0], [1, 1, 0, Math.PI / 2], [0, 1, -1, Math.PI]].map(([x, y, z, turn]) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.16, 0.002))
    m.position.set(x, y, z); m.rotation.y = turn; m.updateMatrixWorld()
    return m
  })
  const bounds = new THREE.Box3(new THREE.Vector3(-1.1, 0, -1.1), new THREE.Vector3(1.1, 2, 1.1))
  const tap = (from, dir) => pickPhoto(photos, new THREE.Raycaster(new THREE.Vector3(...from), new THREE.Vector3(...dir).normalize()), { bounds })

  assert.equal(tap([0, 1, 3], [0, 0, -1]), 0, 'straight at the front one')
  assert.equal(tap([3, 1, 0], [-1, 0, 0]), 1, 'straight at the right one')
  assert.equal(tap([0.1, 1.03, 3], [0, 0, -1]), 0, 'just off the front one')
  assert.equal(tap([0, 1.5, 3], [0, 0, -1]), -1, 'into the needles, no photo near (the back one faces away)')
  assert.equal(tap([0, 1, -3], [0, 0, 1]), 2, 'straight at the back one, from behind')
  assert.equal(tap([3, 0.5, 3], [0, -1, 0]), null, 'the floor beside the tree')
  photos[0].visible = false
  assert.equal(tap([0, 1, 3], [0, 0, -1]), -1, 'a photo not yet hung (mid-intro) can\'t be tapped, nor the back of the one behind it')
})

test('arPointSize: a glowing point keeps its size against the tree, however the tree is scaled and the camera sees', () => {
  const tan = (deg) => Math.tan((deg / 2) * Math.PI / 180)
  // The page itself: no scaling, the page's own camera.
  assert.ok(Math.abs(arPointSize(0.13, { scale: 1, pageTanHalf: tan(42), projection5: 1 / tan(42) }) - 0.13) < 1e-12)
  // In AR: the tree a third the size, a phone camera seeing 65° high. Point and tree shrink alike on screen.
  const scale = arScale(-1.75, 3.94), size = arPointSize(0.13, { scale, pageTanHalf: tan(42), projection5: 1 / tan(65) })
  const onScreen = (worldOrPointSize, isPoint, fov) => isPoint ? worldOrPointSize : worldOrPointSize / tan(fov)   // relative to screen height at a set distance
  assert.ok(Math.abs(onScreen(size, true, 65) / onScreen(0.42 * scale, false, 65) - onScreen(0.13, true, 42) / onScreen(0.42, false, 42)) < 1e-9, 'a light beside a polaroid looks as it does on the page')
  assert.ok(size < 0.13 / 4, `${size}: the page's size would be over four times too big`)
})

test('quickLookUrl: the banner parameters go in the fragment, encoded, replacing any there', () => {
  const url = quickLookUrl('blob:https://alexsue.com/abc#old', { checkoutTitle: "The Sue family's tree", checkoutSubtitle: 'Drag to move · Pinch to resize' })
  assert.equal(url, "blob:https://alexsue.com/abc#checkoutTitle=The%20Sue%20family's%20tree&checkoutSubtitle=Drag%20to%20move%20%C2%B7%20Pinch%20to%20resize")
  assert.equal(quickLookUrl('blob:x', {}), 'blob:x')
})
