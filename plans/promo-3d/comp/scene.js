// Draws one frame of the promo for a given time; render.cjs steps the time and saves each frame
import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { SHOTS } from './shots.js'

const params = new URLSearchParams(location.search)
const vertical = params.get('fmt') === 'v'
const pt = params.get('lang') === 'pt'
const shot = SHOTS[params.get('shot') ?? 'review']
const W = innerWidth
const H = innerHeight

// The driver's clock starts this long before the capture shows it
const OFFSET = 0.86
const loadJson = (url) => new Promise((resolve) => {
  const xhr = new XMLHttpRequest()
  xhr.open('GET', url)
  xhr.onload = () => resolve(xhr.responseText ? JSON.parse(xhr.responseText) : null)
  xhr.onerror = () => resolve(null)
  xhr.send()
})
const footageDir = (dir) => `${dir}${pt ? '-pt' : ''}`
shot.footage ??= []
const recordings = {}
for (const seg of shot.footage) {
  const dir = footageDir(seg.dir)
  if (!(dir in recordings)) recordings[dir] = await loadJson(`footage/${dir}/events.json`)
}
// A recording time: a plain number, or a named event (a.b.c path) plus seconds, shifted by OFFSET
function eventTime(dir, name, delta = 0) {
  const value = name.split('.').reduce((o, k) => o?.[k], recordings[dir])
  if (typeof value !== 'number') throw new Error(`invariant: no event ${name} in ${dir}`)
  return value + OFFSET + delta
}

// Monotone cubic through (output, recording) points, so the speed ramps instead of jumping
function monotone(points) {
  const n = points.length
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  const d = xs.slice(1).map((x, i) => (ys[i + 1] - ys[i]) / (x - xs[i]))
  const m = xs.map((_, i) => (i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i])))
  return (x) => {
    if (x <= xs[0]) return ys[0]
    if (x >= xs[n - 1]) return ys[n - 1]
    let i = 0
    while (x > xs[i + 1]) i++
    const h = xs[i + 1] - xs[i]
    const s = (x - xs[i]) / h
    const s2 = s * s
    const s3 = s2 * s
    return (2 * s3 - 3 * s2 + 1) * ys[i] + (s3 - 2 * s2 + s) * h * m[i] + (-2 * s3 + 3 * s2) * ys[i + 1] + (s3 - s2) * h * m[i + 1]
  }
}
for (const seg of shot.footage) {
  if (!seg.map) continue
  const dir = footageDir(seg.dir)
  seg.remap = monotone(seg.map.map(([o, ref, delta]) => [o, typeof ref === 'number' ? ref : eventTime(dir, ref, delta)]))
}
const aspect = W / H
const FOV = 28

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
renderer.setPixelRatio(1)
renderer.setSize(W, H)
renderer.setClearColor(0x000000, 0)
renderer.toneMapping = THREE.NoToneMapping
renderer.outputColorSpace = THREE.SRGBColorSpace
document.body.insertBefore(renderer.domElement, document.getElementById('hero'))

const scene = new THREE.Scene()
{
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d')
  const grad = g.createRadialGradient(W / 2, H * 0.38, 0, W / 2, H * 0.38, Math.max(W, H) * 0.75)
  grad.addColorStop(0, '#1f1f1f')
  grad.addColorStop(0.5, '#131313')
  grad.addColorStop(1, '#080808')
  g.fillStyle = grad
  g.fillRect(0, 0, W, H)
  const bg = new THREE.CanvasTexture(c)
  bg.colorSpace = THREE.SRGBColorSpace
  scene.background = bg
}
const pmrem = new THREE.PMREMGenerator(renderer)
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
const camera = new THREE.PerspectiveCamera(FOV, aspect, 0.5, 400)

// The cockpit window: a rounded slab whose face shows the footage
const SW = 16
const SH = 9
const R = 0.22
const DEPTH = 0.34
function rounded(w, h, r) {
  const s = new THREE.Shape()
  const x = -w / 2
  const y = -h / 2
  s.moveTo(x + r, y)
  s.lineTo(x + w - r, y)
  s.quadraticCurveTo(x + w, y, x + w, y + r)
  s.lineTo(x + w, y + h - r)
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  s.lineTo(x + r, y + h)
  s.quadraticCurveTo(x, y + h, x, y + h - r)
  s.lineTo(x, y + r)
  s.quadraticCurveTo(x, y, x + r, y)
  return s
}
const faceGeo = new THREE.ShapeGeometry(rounded(SW, SH, R), 12)
const uv = faceGeo.attributes.uv
const pos = faceGeo.attributes.position
for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / SW + 0.5, pos.getY(i) / SH + 0.5)

const loader = new THREE.TextureLoader()
const maxAniso = renderer.capabilities.getMaxAnisotropy()
const blank = new THREE.DataTexture(new Uint8Array([14, 14, 14, 255]), 1, 1)
blank.needsUpdate = true
const faceMat = new THREE.ShaderMaterial({
  uniforms: { mapA: { value: blank }, mapB: { value: blank }, mixB: { value: 0 }, dim: { value: 1 } },
  vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform sampler2D mapA; uniform sampler2D mapB; uniform float mixB; uniform float dim; varying vec2 vUv;
    void main() { vec4 a = texture2D(mapA, vUv); vec4 b = texture2D(mapB, vUv);
      gl_FragColor = vec4(mix(a.rgb, b.rgb, mixB) * dim, 1.0); }`,
})
const face = new THREE.Mesh(faceGeo, faceMat)
face.position.z = DEPTH / 2 + 0.052

const bodyGeo = new THREE.ExtrudeGeometry(rounded(SW, SH, R), {
  depth: DEPTH, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 4, curveSegments: 12,
})
bodyGeo.translate(0, 0, -DEPTH / 2)
const body = new THREE.Mesh(bodyGeo, new THREE.MeshStandardMaterial({ color: 0x2a2a2a, metalness: 0.6, roughness: 0.32 }))
const slab = new THREE.Group()
slab.add(body, face)
scene.add(slab)

// The cursor: a large arrow floating just above the face, with a soft shadow cast on it
const CURSOR_H = 0.36
const ARROW = [[0, 0], [0, 62], [14, 49], [24, 71], [33, 67], [23, 46], [42, 46]]
const ARROW_SCALE = 2.6
const ARROW_PAD = 24
function arrowTexture(shadow) {
  const c = document.createElement('canvas')
  c.width = 192
  c.height = 256
  const g = c.getContext('2d')
  g.translate(ARROW_PAD, ARROW_PAD)
  g.scale(ARROW_SCALE, ARROW_SCALE)
  g.beginPath()
  ARROW.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
  g.closePath()
  g.lineJoin = 'round'
  if (shadow) {
    g.filter = 'blur(3px)'
    g.fillStyle = 'rgba(0,0,0,0.5)'
    g.fill()
  } else {
    g.lineWidth = 4.5
    g.strokeStyle = '#0b0b0b'
    g.stroke()
    g.fillStyle = '#ffffff'
    g.fill()
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy()
  return tex
}
function arrowMesh(shadow) {
  const unit = CURSOR_H / (71 * ARROW_SCALE)
  const geo = new THREE.PlaneGeometry(192 * unit, 256 * unit)
  geo.translate(96 * unit - ARROW_PAD * unit, -(128 * unit - ARROW_PAD * unit), 0)
  return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: arrowTexture(shadow), transparent: true, depthWrite: false, toneMapped: false }))
}
const cursorArrow = arrowMesh(false)
const cursorShadow = arrowMesh(true)
cursorArrow.position.z = DEPTH / 2 + 0.16
cursorShadow.position.set(0.03, -0.05, DEPTH / 2 + 0.056)
cursorArrow.renderOrder = 2
cursorShadow.renderOrder = 1
slab.add(cursorShadow, cursorArrow)

scene.add(new THREE.AmbientLight(0xffffff, 0.25))
const key = new THREE.DirectionalLight(0xffffff, 1.4)
key.position.set(-6, 10, 12)
scene.add(key)

// A soft shadow under the slab, drawn as a blurred ellipse
const shadowCanvas = document.createElement('canvas')
shadowCanvas.width = shadowCanvas.height = 256
{
  const g = shadowCanvas.getContext('2d')
  const grad = g.createRadialGradient(128, 128, 10, 128, 128, 128)
  grad.addColorStop(0, 'rgba(0,0,0,0.55)')
  grad.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, 256, 256)
}
const shadow = new THREE.Mesh(
  new THREE.PlaneGeometry(SW * 1.25, 3.2),
  new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(shadowCanvas), transparent: true, depthWrite: false }),
)
shadow.rotation.x = -Math.PI / 2
shadow.position.set(0, -SH / 2 - 1.1, 0.4)
scene.add(shadow)

// Props for the cards: the app icon as a tile and a keycap, both lying in the slab's plane
const loadImage = (url) => new Promise((resolve) => {
  const img = new Image()
  img.onload = () => resolve(img)
  img.src = url
})
function faceTexture(size, draw) {
  const c = document.createElement('canvas')
  c.width = c.height = size
  draw(c.getContext('2d'), size)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = maxAniso
  return tex
}
function tile(size, radius, depth, bodyColor, faceMaterial) {
  const group = new THREE.Group()
  const geo = new THREE.ExtrudeGeometry(rounded(size, size, radius), {
    depth, bevelEnabled: true, bevelThickness: 0.06 * size, bevelSize: 0.04 * size, bevelSegments: 6, curveSegments: 16,
  })
  geo.translate(0, 0, -depth / 2)
  group.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: bodyColor, metalness: 0.45, roughness: 0.4 })))
  const faceGeo = new THREE.ShapeGeometry(rounded(size * 0.995, size * 0.995, radius), 16)
  const fuv = faceGeo.attributes.uv
  const fpos = faceGeo.attributes.position
  for (let i = 0; i < fuv.count; i++) fuv.setXY(i, fpos.getX(i) / size + 0.5, fpos.getY(i) / size + 0.5)
  const face = new THREE.Mesh(faceGeo, faceMaterial)
  face.position.z = depth / 2 + 0.06 * size + 0.002
  group.add(face)
  return group
}
const logo = shot.logo ? await (async () => {
  const img = await loadImage('cards/app-icon.svg')
  const map = faceTexture(1024, (g, n) => g.drawImage(img, 0, 0, n, n))
  const group = tile(1, 0.22, 0.16, 0x12171d, new THREE.MeshBasicMaterial({ map, toneMapped: false }))
  scene.add(group)
  return group
})() : null
const keycap = shot.keycap ? await (async () => {
  await document.fonts.load('600 100px Inter')
  const map = faceTexture(512, (g, n) => {
    const grad = g.createLinearGradient(0, 0, 0, n)
    grad.addColorStop(0, '#202020')
    grad.addColorStop(1, '#181818')
    g.fillStyle = grad
    g.fillRect(0, 0, n, n)
    g.fillStyle = '#ececec'
    g.font = `600 ${n * 0.3}px Inter`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(shot.keycap.label, n / 2, n / 2 + n * 0.01)
  })
  const group = tile(1, 0.16, 0.5, 0x1b1b1b, new THREE.MeshStandardMaterial({ map, metalness: 0.1, roughness: 0.6 }))
  scene.add(group)
  return group
})() : null
const black = document.getElementById('black')
const titleEl = document.getElementById('title')
function props(t) {
  if (logo) {
    const l = shot.logo
    const size = vertical ? (l.sizeV ?? l.size) : l.size
    logo.scale.setScalar(size)
    logo.position.set(vertical ? (l.xV ?? l.x) : l.x, vertical ? (l.yV ?? l.y) : l.y, l.z ?? 0)
  }
  if (keycap) {
    const k = shot.keycap
    const size = vertical ? (k.sizeV ?? k.size) : k.size
    // pressed quickly, released a little slower, like a real key
    let press = 0
    for (const p of k.presses) {
      const d = t - p
      if (d >= -0.05 && d < 0) press = Math.max(press, (d + 0.05) / 0.05)
      else if (d >= 0 && d < 0.18) press = Math.max(press, 1 - ease(d / 0.18))
    }
    keycap.scale.setScalar(size)
    keycap.position.set(vertical ? (k.xV ?? k.x) : k.x, vertical ? (k.yV ?? k.y) : k.y, (vertical ? (k.zV ?? k.z) : k.z) - press * 0.2 * size)
    keycap.rotation.set(THREE.MathUtils.degToRad(k.tilt ?? 0), 0, 0)
  }
}
// Lines of the title and end cards, each fading up at its own moment
function titleAt(t) {
  const spec = shot.title
  if (!titleEl.dataset.built) {
    titleEl.dataset.built = '1'
    titleEl.innerHTML = spec.lines.map((l) => `<div class="${l.cls}">${pt ? (l.textPt ?? l.text) : l.text}</div>`).join('')
    const scale = vertical ? W / 1080 : H / 1080
    titleEl.style.fontSize = `${(vertical ? 1.0 : 1.0) * scale * 100}px`
    titleEl.style.top = `${vertical ? (spec.topV ?? spec.top) : spec.top}%`
  }
  spec.lines.forEach((l, i) => {
    const k = Math.max(0, Math.min(1, (t - l.in) / 0.45))
    const e = ease(k)
    const el = titleEl.children[i]
    el.style.opacity = e
    el.style.transform = `translateY(${(1 - e) * 12}px)`
  })
}

const composer = new EffectComposer(renderer)
composer.addPass(new RenderPass(scene, camera))
const bokeh = new BokehPass(scene, camera, { focus: 20, aperture: 0, maxblur: 0.012 })
composer.addPass(bokeh)
composer.addPass(new OutputPass())

// ---------- timeline ----------
const ease = (k) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2)
const EASES = { inout: ease, out: (k) => 1 - (1 - k) ** 3, in: (k) => k * k * k, linear: (k) => k }
function sample(keys, t, field, fallback) {
  const list = keys.filter((k) => k[field] !== undefined)
  if (list.length === 0) return fallback
  if (t <= list[0].t) return list[0][field]
  for (let i = 1; i < list.length; i++) {
    const a = list[i - 1]
    const b = list[i]
    if (t <= b.t) {
      const k = (t - a.t) / (b.t - a.t)
      return a[field] + (b[field] - a[field]) * (b.hold ? 0 : EASES[b.ease ?? 'inout'](k))
    }
  }
  return list[list.length - 1][field]
}
const pick = (keys, t, field, fallback) =>
  sample(keys, t, vertical && keys.some((k) => k[`${field}V`] !== undefined) ? `${field}V` : field, fallback)

// Footage: output time to a frame of the recording, with a short blend at each joint
const cache = new Map()
function texture(dir, index) {
  const url = `footage/${footageDir(dir)}/${String(index).padStart(4, '0')}.jpg`
  if (!cache.has(url)) {
    cache.set(url, new Promise((resolve) => loader.load(url, (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace
      tex.anisotropy = maxAniso
      tex.minFilter = THREE.LinearMipmapLinearFilter
      resolve(tex)
    })))
    if (cache.size > 12) cache.delete(cache.keys().next().value)
  }
  return cache.get(url)
}
function footageAt(t) {
  const segs = shot.footage
  const lenOf = (s) => s.len ?? s.to - s.from
  let i = segs.findIndex((s) => t < s.at + lenOf(s))
  if (i < 0) i = segs.length - 1
  const seg = segs[i]
  if (seg.remap) return { seg, frame: Math.floor(seg.remap(t - seg.at) * 30) + 1, index: i, time: seg.remap(t - seg.at) }
  const k = Math.min(Math.max((t - seg.at) / lenOf(seg), 0), 1)
  const from = pt ? (seg.fromPt ?? seg.from) : seg.from
  const to = pt ? (seg.toPt ?? seg.to) : seg.to
  return { seg, frame: Math.floor((from + (to - from) * k) * 30) + 1, index: i }
}

// The cursor path from the recorded glides, in slab units and recording time. A glide to the corner is
// the driver parking the pointer, so the drawn cursor stays where it was instead
function cursorTrack(dir) {
  const rec = recordings[dir]
  if (!rec?.glides?.length) return null
  const { w, h } = rec.view
  const toSlab = (p) => ({ x: (p.x / w - 0.5) * SW, y: (0.5 - p.y / h) * SH })
  const moves = []
  let last = null
  const skip = shot.cursor?.skip ?? []
  for (const [i, g] of rec.glides.entries()) {
    if (skip.includes(i)) continue
    if (g.to.x >= w - 2 && g.to.y >= h - 2) continue
    const from = last ?? { x: g.to.x + 260, y: g.to.y + 170 }
    moves.push({ t: g.t + OFFSET, end: g.end + OFFSET, from: toSlab(from), to: toSlab(g.to) })
    last = g.to
  }
  const toggles = [
    ...moves.map((m) => ({ t: m.t, on: true })),
    ...(shot.cursor?.hide ?? []).map(([name, delta]) => ({ t: eventTime(dir, name, delta), on: false })),
  ].sort((a, b) => a.t - b.t)
  const clicks = rec.clicks.filter((_, i) => !skip.includes(i)).map((c) => c + OFFSET)
  return { moves, toggles, clicks }
}
const tracks = Object.fromEntries(Object.keys(recordings).map((dir) => [dir, cursorTrack(dir)]))
function cursorAt(track, f) {
  let move = null
  for (const m of track.moves) if (m.t <= f) move = m
  if (!move) return { ...track.moves[0].from }
  const k = Math.min(1, Math.max(0, (f - move.t) / (move.end - move.t)))
  const e = k * k * (3 - 2 * k)
  return { x: move.from.x + (move.to.x - move.from.x) * e, y: move.from.y + (move.to.y - move.from.y) * e }
}
function cursorOpacity(track, f) {
  let on = false
  let since = -Infinity
  for (const toggle of track.toggles) {
    if (toggle.t > f) break
    if (toggle.on !== on) {
      on = toggle.on
      since = toggle.t
    }
  }
  const k = Math.min(1, (f - since) / 0.15)
  return on ? k : 1 - k
}
function cursorPress(track, f) {
  const c = track.clicks.find((click) => f >= click - 0.06 && f < click + 0.24)
  return c === undefined ? 1 : 1 - 0.16 * Math.sin((Math.PI * (f - c + 0.06)) / 0.3)
}
// Where the camera leans: the cursor a moment ago, averaged, so the camera trails it smoothly
function cursorTrail(t) {
  let x = 0
  let y = 0
  let n = 0
  for (let i = 0; i < 8; i++) {
    const at = footageAt(Math.max(0, t - i * 0.05))
    const track = tracks[footageDir(at.seg.dir)]
    if (!track || at.time === undefined) continue
    const p = cursorAt(track, at.time)
    x += p.x
    y += p.y
    n++
  }
  return n ? { x: x / n, y: y / n } : null
}

const hero = document.getElementById('hero')
const kicker = document.getElementById('kicker')
function caption(el, spec, t) {
  const item = spec.find((c) => t >= c.in - 0.01 && t < c.out)
  if (!item) { el.style.opacity = 0; return }
  const fade = 0.35
  const k = Math.min(1, (t - item.in) / fade, (item.out - t) / fade)
  const e = ease(Math.max(0, k))
  el.style.opacity = e
  el.style.transform = `translateY(${(1 - e) * 14}px)`
  const text = pt ? item.textPt : item.text
  const sub = pt ? item.subPt : item.sub
  if (el.dataset.text !== text) {
    el.dataset.text = text
    el.innerHTML = `<span class="box">${text}${sub ? `<span class="sub">${sub}</span>` : ''}</span>`
  }
}
function layoutCaptions() {
  const scale = vertical ? W / 1080 : H / 1080
  hero.style.fontSize = `${(vertical ? 92 : 104) * scale}px`
  hero.style.lineHeight = '1.08'
  hero.style.top = vertical ? '41%' : '40%'
  hero.style.padding = `0 ${60 * scale}px`
  kicker.style.fontSize = `${(vertical ? 58 : 50) * scale}px`
  kicker.style.lineHeight = '1.15'
  if (vertical) kicker.style.top = `${170 * scale}px`
  else kicker.style.bottom = `${70 * scale}px`
  kicker.style.padding = `0 ${60 * scale}px`
}

function cameraAt(t) {
  const cam = shot.camera
  let tx = pick(cam, t, 'x', 0)
  let ty = pick(cam, t, 'y', 0)
  const follow = pick(cam, t, 'follow', 0)
  const trail = follow > 0 ? cursorTrail(t) : null
  if (trail) {
    tx += (trail.x - tx) * follow
    ty += (trail.y - ty) * follow
  }
  const w = pick(cam, t, 'w', 18)
  const yaw = THREE.MathUtils.degToRad(pick(cam, t, 'yaw', 0))
  const pitch = THREE.MathUtils.degToRad(pick(cam, t, 'pitch', 0))
  const roll = THREE.MathUtils.degToRad(pick(cam, t, 'roll', 0))
  return { tx, ty, w, yaw, pitch, roll }
}
// How fast the picture moves at each step: pan and zoom relative to the framed width, plus turning
window.cameraMotion = (step = 0.01) => {
  const out = []
  let prev = cameraAt(0)
  for (let t = step; t <= shot.duration + 1e-6; t += step) {
    const c = cameraAt(t)
    const pan = Math.hypot(c.tx - prev.tx, c.ty - prev.ty) / c.w
    const zoom = Math.abs(Math.log(c.w / prev.w))
    const turn = Math.abs(c.yaw - prev.yaw) + Math.abs(c.pitch - prev.pitch) + Math.abs(c.roll - prev.roll)
    const drop = Math.abs(pick(shot.camera, t, 'slabY', 0) - pick(shot.camera, t - step, 'slabY', 0)) / c.w
    out.push((pan + zoom + turn + drop) / step)
    prev = c
  }
  return out
}

window.renderAt = async (t) => {
  layoutCaptions()
  const { tx, ty, w, yaw, pitch, roll } = cameraAt(t)
  const dist = w / (2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * aspect)
  const target = new THREE.Vector3(tx, ty, 0)
  camera.position.set(
    tx + dist * Math.sin(yaw) * Math.cos(pitch),
    ty + dist * Math.sin(pitch),
    dist * Math.cos(yaw) * Math.cos(pitch),
  )
  camera.up.set(Math.sin(roll), Math.cos(roll), 0)
  camera.lookAt(target)
  bokeh.uniforms.focus.value = camera.position.distanceTo(target)
  bokeh.uniforms.aperture.value = 0
  const cam = shot.camera
  renderer.domElement.style.filter = `blur(${pick(cam, t, 'blur', 0) * (vertical ? W : H) / 1080}px)`
  bokeh.uniforms.maxblur.value = 0.02
  faceMat.uniforms.dim.value = pick(cam, t, 'dim', 1)

  slab.visible = shot.footage.length > 0
  slab.position.y = pick(cam, t, 'slabY', 0)
  shadow.visible = slab.visible
  shadow.material.opacity = Math.max(0, 1 - Math.abs(slab.position.y) / 6)
  props(t)
  black.style.opacity = pick(cam, t, 'black', 0)
  if (shot.title) titleAt(t)
  if (!slab.visible) {
    caption(hero, shot.hero ?? [], t)
    caption(kicker, shot.kicker ?? [], t)
    document.getElementById('scrim').style.opacity = 0
    composer.render()
    await document.fonts.ready
    return true
  }
  const { seg, frame, index, time } = footageAt(t)
  faceMat.uniforms.mapA.value = await texture(seg.dir, frame)
  const track = tracks[footageDir(seg.dir)]
  const opacity = track && time !== undefined ? cursorOpacity(track, time) : 0
  cursorArrow.visible = cursorShadow.visible = opacity > 0.001
  if (cursorArrow.visible) {
    const p = cursorAt(track, time)
    const s = cursorPress(track, time)
    cursorArrow.position.x = p.x
    cursorArrow.position.y = p.y
    cursorShadow.position.x = p.x + 0.03
    cursorShadow.position.y = p.y - 0.05
    cursorArrow.scale.setScalar(s)
    cursorShadow.scale.setScalar(s)
    cursorArrow.material.opacity = opacity
    cursorShadow.material.opacity = opacity
  }
  const prev = shot.footage[index - 1]
  const blend = 0.2
  if (prev && t - seg.at < blend) {
    faceMat.uniforms.mapB.value = await texture(prev.dir, Math.floor((pt ? (prev.toPt ?? prev.to) : prev.to) * 30))
    faceMat.uniforms.mixB.value = 1 - (t - seg.at) / blend
  } else faceMat.uniforms.mixB.value = 0

  caption(hero, shot.hero ?? [], t)
  caption(kicker, shot.kicker ?? [], t)
  document.getElementById('scrim').style.opacity = vertical ? 0 : kicker.style.opacity
  composer.render()
  await document.fonts.ready
  return true
}
// Output time of a recording time, by bisection on the monotone remap
function outputOf(seg, f) {
  let lo = 0
  let hi = seg.len
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2
    if (seg.remap(mid) < f) lo = mid
    else hi = mid
  }
  return seg.at + (lo + hi) / 2
}
// The sound cues in output time, for the audio track built outside the page
window.soundCues = () => {
  const seg = shot.footage.find((s) => s.remap)
  const dir = seg && footageDir(seg.dir)
  const at = ([name, delta]) => outputOf(seg, eventTime(dir, name, delta))
  const cues = (shot.keycap?.presses ?? []).map((p) => ({ kind: 'key', t: p, gain: shot.keycap.gain ?? 1 }))
  for (const sound of shot.sounds ?? []) {
    if (sound.kind === 'clicks') {
      const skip = shot.cursor?.skip ?? []
      for (const click of recordings[dir].clicks.filter((_, i) => !skip.includes(i))) cues.push({ kind: 'click', t: outputOf(seg, click + OFFSET) })
    } else if (sound.kind === 'keys') {
      const from = eventTime(dir, ...sound.from)
      const to = eventTime(dir, ...sound.to)
      const count = pt ? (sound.countPt ?? sound.count) : sound.count
      for (let i = 0; i < count; i++) cues.push({ kind: 'key', t: outputOf(seg, from + ((to - from) * i) / count) })
    } else cues.push({ ...sound, t: sound.at ? at(sound.at) : sound.t })
  }
  return cues.filter((c) => c.t >= 0 && c.t < shot.duration).sort((a, b) => a.t - b.t)
}
window.duration = shot.duration
window.ready = true
