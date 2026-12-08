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
  const haze = { positions: new Float32Array([0, 0, 0, 0.5, 1, 0.2, -0.3, 2.5, 0.1]), colors: new Float32Array([0.03, 0.14, 0.08, 0.05, 0.22, 0.13, 0.07, 0.3, 0.18]) }
  const star = { geometry: new THREE.BoxGeometry(0.48, 0.48, 0.09), y: 3.68 }
  const card = withCard ? { front: tex, back: tex, w: 1.54, h: 1.1, y: -1.12 } : null
  return buildArModel({ ground: -1.75, polaroids, polaroidSize: [0.42, 0.51], haze, lights, star, card })
}

test('buildArModel: a real tree\'s height, on the floor', () => {
  for (const withCard of [true, false]) {
    const box = new THREE.Box3().setFromObject(model({ withCard }))
    assert.ok(Math.abs(box.max.y - AR_HEIGHT) < 1e-6, `top ${box.max.y}`)
    assert.ok(box.min.y >= 0 && box.min.y < (withCard ? 0.05 : 1), `bottom ${box.min.y}`)
  }
})

test('buildArModel: the page\'s tree, not a solid one: no trunk, no branches, nothing big and green', () => {
  model().traverse((o) => {
    if (!o.isMesh || o.userData.haze || o.geometry.type === 'TubeGeometry') return   // the haze and the light strand's wire run the tree's length
    o.geometry.computeBoundingSphere()
    const r = o.geometry.boundingSphere.radius
    assert.ok(r < 1, `${o.geometry.type} of radius ${r}`)
  })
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

test('buildArModel: photos, the card and the needle haze show as themselves, unlit', () => {
  const lit = []
  model().traverse((o) => { if (o.isMesh && o.material.emissiveMap) lit.push(o.material) })
  assert.equal(lit.length, 12 + 2 + 1, 'every polaroid, both sides of the card, the haze')
  for (const m of lit) {
    assert.equal(m.map, null)
    assert.equal(m.color.getHex(), 0x000000)
    assert.equal(m.emissive.getHex(), 0xffffff)
  }
})

test('buildArModel: the haze is one mesh, a speck at each of the page\'s needle points, darker points darker', () => {
  const specks = []
  model().traverse((o) => { if (o.userData.haze) specks.push(o) })
  assert.equal(specks.length, 1)
  const g = specks[0].geometry, pos = g.attributes.position, uv = g.attributes.uv
  assert.equal(pos.count, 3 * 6)
  assert.equal(g.index.count, 3 * 24)
  const centre = (i) => [0, 1, 2].map((c) => { let t = 0; for (let v = 0; v < 6; v++) t += pos.array[(i * 6 + v) * 3 + c]; return t / 6 })
  assert.deepEqual(centre(1).map((x) => +x.toFixed(4)), [0.5, 1, 0.2])
  assert.ok(uv.getX(0) < uv.getX(6) && uv.getX(6) < uv.getX(12), 'the strip runs dark to bright')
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
