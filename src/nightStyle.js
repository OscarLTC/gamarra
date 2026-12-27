import * as THREE from 'three'

/** Night colors of the city. LIGHT goes over 1 on purpose: that is what makes it glow. */
export const NIGHT = { sky: '#111114', ground: '#141417', street: '#212126', park: '#18231d', slab: '#303036', slabWithStores: '#6b5637', slabActive: '#45454d', metro: '#4a4a52', line: '#3b3b43', lineGallery: '#6a6a75', label: '#8b8b96', viewer: '#5b8cff' }
export const LIGHT = new THREE.Color().setRGB(1.75, 1.12, 0.58)

export const DIM = 2 ** 22 // there are points, but their floor is unknown
/** Per-building data read by the shader: r = lit floors (one bit per floor), g = number of floors, b = wall tone. */
export const encodeBuilding = (c, mask, floors, tone) => c.setRGB(mask, floors, tone)

/** Buildings material: computes the windows without textures and lights the floors that have points. */
export function buildingsMaterial() {
  const m = new THREE.MeshLambertMaterial()
  m.onBeforeCompile = s => {
    s.uniforms.uLight = { value: LIGHT }
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nflat out vec3 vData;\nout vec3 vPlace;\nout vec3 vFace;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvData = getBatchingColor(getIndirectIndex(gl_DrawID)).rgb;\nvPlace = position;\nvFace = normal;')
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        flat in vec3 vData;
        in vec3 vPlace;
        in vec3 vFace;
        uniform vec3 uLight;
        float random(vec2 p) { p = fract(p * vec2(.1031, .1130)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.13 + p.y); }
        float box(float v, float a, float b, float s) { return smoothstep(a - s, a + s, v) * (1. - smoothstep(b - s, b + s, v)); }`)
      .replace('#include <color_fragment>', `
        diffuseColor.rgb = vData.b * vec3(1., 1., 1.09);
        float lit = 0.;
        if (abs(vFace.y) < .5) {
          vec2 uv = vec2(dot(vPlace.xz, vec2(-vFace.z, vFace.x)) / 2.3, vPlace.y * vData.g);
          vec2 cell = floor(uv), f = fract(uv), aa = max(fwidth(uv), vec2(.001));
          bool street = cell.y < .5;
          float closeUp = clamp(1.6 - max(aa.x, aa.y) * 2.2, 0., 1.);
          float v = street ? box(f.x, .06, .94, aa.x) * box(f.y, .04, .74, aa.y) : box(f.x, .17, .83, aa.x) * box(f.y, .26, .80, aa.y);
          v = mix(.42, v, closeUp);
          float dim = step(${DIM}., vData.r), mask = vData.r - dim * ${DIM}.;
          float floorOn = mod(floor(mask / exp2(max(cell.y, 0.))), 2.);
          float h = random(cell + floor(vFace.xz * 7.) * 13. + vData.g);
          float scattered = mix(.34, step(h, .4) * (.55 + h), closeUp) * dim;
          lit = v * max(floorOn * mix(.9, .75 + .4 * h, closeUp), scattered);
          diffuseColor.rgb *= mix(1., .42, v);
        }`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += uLight * lit;')
  }
  return m
}

/** Pool of light that a lit building casts on the street. */
export function lightPoolMaterial() {
  const c = document.createElement('canvas'), x = c.getContext('2d')
  c.width = c.height = 128
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64)
  for (const [t, a] of [[0, 1], [0.35, 0.62], [0.7, 0.16], [1, 0]]) g.addColorStop(t, `rgba(255,255,255,${a})`)
  x.fillStyle = g; x.fillRect(0, 0, 128, 128)
  return new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), color: '#a8743c', transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false })
}
