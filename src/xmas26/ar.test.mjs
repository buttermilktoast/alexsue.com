// node --test src/xmas26/ar.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { AR_HEIGHT, quickLookCandidate, arMode, buildArModel, fixUsda, pickPhoto } from './ar.js'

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
function model({ withCard = true, n = 12 } = {}) {
  const tex = new THREE.Texture()
  const polaroids = Array.from({ length: n }, (_, i) => {
    const a = i * 1.3, y = -0.2 + (i / n) * 3.5, r = 1.95 - (i / n) * 1.75
    return { texture: tex, pos: new THREE.Vector3(r * Math.sin(a), y, r * Math.cos(a)), quat: new THREE.Quaternion(), scale: 0.8 }
  })
  const lights = Array.from({ length: 40 }, (_, k) => ({ pos: [Math.sin(k), -0.2 + k * 0.08, Math.cos(k)], color: [1, 0.72, 0.36] }))
  const star = { geometry: new THREE.BoxGeometry(0.48, 0.48, 0.09), y: 3.68 }
  const card = withCard ? { front: tex, back: tex, w: 1.54, h: 1.1 } : null
  return buildArModel({ shape: { bottom: -0.2, top: 3.3, rBottom: 1.95, rTop: 0.2, ground: -1.67 }, polaroids, polaroidSize: [0.42, 0.51], lights, star, card, branch: { card: new THREE.Texture(), fill: new THREE.Texture() } })
}

test('buildArModel: a real tree\'s height, standing on the floor', () => {
  for (const withCard of [true, false]) {
    const box = new THREE.Box3().setFromObject(model({ withCard }))
    assert.ok(Math.abs(box.max.y - AR_HEIGHT) < 1e-6, `top ${box.max.y}`)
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

test('buildArModel: photos show as themselves, unlit', () => {
  const faces = []
  model().traverse((o) => { if (o.isMesh && o.material.emissiveMap) faces.push(o.material) })
  assert.equal(faces.length, 12 + 2, 'every polaroid and both sides of the card')
  for (const m of faces) {
    assert.equal(m.map, null)
    assert.equal(m.color.getHex(), 0x000000)
    assert.equal(m.emissive.getHex(), 0xffffff)
  }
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

test('buildArModel: branches are one alpha-cut mesh, out to the photos\' ring with a fir\'s skirt, not a bush', () => {
  const cut = []
  model().traverse((o) => { if (o.isMesh && o.material.alphaTest > 0) cut.push(o) })
  assert.equal(cut.length, 1)
  const pos = cut[0].geometry.attributes.position
  let reach = 0
  for (let i = 0; i < pos.count; i++) reach = Math.max(reach, Math.hypot(pos.getX(i), pos.getZ(i)))
  assert.ok(reach > 1.95 * 0.95 && reach < 1.95 * 1.12, `branches reach ${reach}`)
})

test('pickPhoto: a tap on a photo opens it, a near miss on the branches opens the nearest, the floor is the floor', () => {
  const root = model()
  const meshes = []
  root.traverse((o) => { if (o.isMesh) meshes.push(o) })
  const ray = (from, dir) => new THREE.Raycaster(new THREE.Vector3(...from), new THREE.Vector3(...dir).normalize())
  const at = (i) => meshes.find((m) => m.userData.photo === i).getWorldPosition(new THREE.Vector3())

  // Straight at photo 0 and photo 3 from a metre out in front of each.
  const p0 = at(0)
  assert.equal(pickPhoto(meshes, ray([p0.x, p0.y, p0.z + 1], [0, 0, -1])), 0)
  const p3 = at(3), out = new THREE.Vector3(p3.x, 0, p3.z).normalize()
  assert.equal(pickPhoto(meshes, ray([p3.x + out.x, p3.y, p3.z + out.z], [-out.x, 0, -out.z])), 3)
  // A few centimetres off photo 0, onto the branches beside it.
  assert.equal(pickPhoto(meshes, ray([p0.x + 0.06, p0.y + 0.05, p0.z + 1], [0, 0, -1])), 0)
  // Down onto the star: the tree, but no photo within reach.
  assert.equal(pickPhoto(meshes, ray([0, AR_HEIGHT + 1, 0], [0, -1, 0])), -1)
  // Past the tree, at the floor beside it.
  assert.equal(pickPhoto(meshes, ray([2, 1, 2], [0, -1, 0])), null)
})
