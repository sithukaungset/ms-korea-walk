// The renderer, the camera, the sky and the light of a late morning in early November in Seoul.
import * as THREE from '../vendor/three.module.js';
import { D } from './data.js';
import { G, OPT, Settings, emit, clamp } from './core.js';

export const R = { renderer: null, scene: null, camera: null, sun: null, hemi: null, sky: null, env: null, cssW: 1, cssH: 1, q: null };

// What each quality level buys. Automatic starts high and steps down when frames take too long.
export const QUALITY = {
  low: { pixelRatio: 1, shadowMap: 1024, shadowRadius: 55, far: 4800, crowd: 'low', treeFar: 260, leaves: false },
  medium: { pixelRatio: 1.25, shadowMap: 2048, shadowRadius: 75, far: 4800, crowd: 'medium', treeFar: 420, leaves: true },
  high: { pixelRatio: 1.5, shadowMap: 4096, shadowRadius: 95, far: 4800, crowd: 'high', treeFar: 700, leaves: true },
  ultra: { pixelRatio: 2, shadowMap: 4096, shadowRadius: 120, far: 4800, crowd: 'ultra', treeFar: 900, leaves: true },
};
const ORDER = ['low', 'medium', 'high', 'ultra'];

export function initEngine(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = D.g.look.exposure;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  R.renderer = renderer;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(new THREE.Color(D.g.look.fog_color), D.g.look.fog_density);
  R.scene = scene;

  R.camera = new THREE.PerspectiveCamera(Settings.v.fov, 1, 0.25, 4800);
  R.camera.position.set(0, 2, 60);

  // ---- light
  const look = D.g.look;
  const sun = new THREE.DirectionalLight(new THREE.Color(look.sun_color), look.sun_intensity);
  sun.castShadow = true;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.06;
  scene.add(sun, sun.target);
  R.sun = sun;
  R.sunDir = new THREE.Vector3(D.sun.x, D.sun.y, D.sun.z).normalize();
  R.hemi = new THREE.HemisphereLight(new THREE.Color(look.sky_top).lerp(new THREE.Color('#ffffff'), 0.45), new THREE.Color(look.ground_bounce), 0.75 * look.sky_light);
  scene.add(R.hemi);

  // ---- sky: a dome with a gradient, the sun's glow and thin cloud, drawn behind everything
  R.sky = makeSky();
  scene.add(R.sky);
  // the same sky lights the glass: a small copy is rendered once into an environment map
  const pmrem = new THREE.PMREMGenerator(renderer);
  const skyScene = new THREE.Scene();
  const skyCopy = R.sky.clone();
  skyCopy.material = R.sky.material.clone();
  skyCopy.material.uniforms.uGround.value = 1; // below the horizon the map shows the street's grey, not more sky
  skyScene.add(skyCopy);
  R.env = pmrem.fromScene(skyScene, 0, 1, 3000).texture;
  scene.environment = R.env;
  scene.environmentIntensity = 0.55;
  pmrem.dispose();
  skyCopy.material.dispose();

  setQuality(resolveQuality());
  addEventListener('resize', resize);
  resize();
  return R;
}

function makeSky() {
  const look = D.g.look;
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    uniforms: {
      uTop: { value: new THREE.Color(look.sky_top) }, uHorizon: { value: new THREE.Color(look.sky_horizon) },
      uSun: { value: new THREE.Vector3(D.sun.x, D.sun.y, D.sun.z).normalize() }, uSunColor: { value: new THREE.Color(look.sun_color) },
      uCloud: { value: look.cloud_cover }, uTime: { value: 0 }, uGround: { value: 0 }, uGroundColor: { value: new THREE.Color(look.ground_bounce) },
    },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0); // the dome turns with the camera but never moves
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uTop, uHorizon, uSun, uSunColor, uGroundColor;
      uniform float uCloud, uTime, uGround;
      varying vec3 vDir;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + 17.0; a *= 0.5; } return s; }
      void main() {
        vec3 d = normalize(vDir);
        float h = max(d.y, 0.0);
        vec3 col = mix(uHorizon, uTop, pow(h, 0.42));
        float sd = max(dot(d, uSun), 0.0);
        col += uSunColor * (pow(sd, 6.0) * 0.12 + pow(sd, 60.0) * 0.35 + pow(sd, 2400.0) * 18.0); // haze, glow, disc
        // thin high cloud, stretched towards the horizon
        vec2 uv = d.xz / (d.y + 0.18) * 1.15 + vec2(uTime * 0.004, 0.0);
        float c = smoothstep(1.0 - uCloud * 1.25, 1.12 - uCloud * 0.5, fbm(uv) + 0.32 * fbm(uv * 3.1));
        c *= smoothstep(0.02, 0.22, d.y);
        col = mix(col, vec3(1.0, 0.99, 0.97) * (0.92 + 0.25 * sd), c * 0.82);
        col = mix(col, mix(uHorizon, uGroundColor, uGround), smoothstep(0.0, -0.06, d.y));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), mat);
  sky.renderOrder = -100;
  sky.frustumCulled = false;
  sky.name = 'sky';
  return sky;
}

export function resolveQuality() {
  const want = OPT.quality || Settings.v.quality;
  if (ORDER.includes(want)) return want;
  // Automatic: phones and small screens begin at medium
  return matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 700 ? 'medium' : 'high';
}

export function setQuality(name) {
  if (!QUALITY[name]) name = 'high';
  const q = QUALITY[name];
  G.quality = name;
  R.q = q;
  R.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, q.pixelRatio));
  const s = R.sun.shadow;
  if (s.mapSize.x !== q.shadowMap) { s.mapSize.set(q.shadowMap, q.shadowMap); if (s.map) { s.map.dispose(); s.map = null; } }
  const r = q.shadowRadius;
  Object.assign(s.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 620 });
  s.camera.updateProjectionMatrix();
  R.camera.far = q.far;
  R.camera.updateProjectionMatrix();
  resize();
  emit('quality', name, q);
}

// Automatic quality: called once a frame with the frame time. Steps down, never up, so that it settles.
const auto = { t: 0, slow: 0, frames: 0 };
export function watchFrameTime(dt) {
  if ((OPT.quality || Settings.v.quality) !== 'auto' && ORDER.includes(OPT.quality || Settings.v.quality)) return;
  if (G.mode !== 'play' || document.hidden || dt > 0.5) return;
  auto.t += dt; auto.frames++;
  if (dt > 1 / 28) auto.slow++;
  if (auto.t < 3) return;
  const share = auto.slow / auto.frames;
  auto.t = auto.slow = auto.frames = 0;
  const i = ORDER.indexOf(G.quality);
  if (share > 0.5 && i > 0) setQuality(ORDER[i - 1]);
}

export function resize() {
  const w = Math.max(1, innerWidth), h = Math.max(1, innerHeight);
  R.cssW = w; R.cssH = h;
  R.renderer.setSize(w, h, false);
  R.camera.aspect = w / h;
  R.camera.updateProjectionMatrix();
}

// The shadow map follows a point (the walker), in whole texels so that shadow edges do not crawl as he moves.
const right = new THREE.Vector3(), upv = new THREE.Vector3(), focus = new THREE.Vector3();
export function shadowFocus(x, y, z) {
  const L = R.sunDir, q = R.q;
  right.set(0, 1, 0).cross(L).normalize();
  upv.copy(L).cross(right).normalize();
  const texel = (2 * q.shadowRadius) / q.shadowMap;
  focus.set(x, y, z);
  const fr = focus.dot(right), fu = focus.dot(upv);
  focus.addScaledVector(right, Math.round(fr / texel) * texel - fr).addScaledVector(upv, Math.round(fu / texel) * texel - fu);
  R.sun.target.position.copy(focus);
  R.sun.position.copy(focus).addScaledVector(L, 320);
  R.sun.target.updateMatrixWorld();
}

export function render() {
  const cam = R.camera;
  R.sky.scale.setScalar(cam.far * 0.9);
  R.sky.material.uniforms.uTime.value = G.now;
  R.renderer.render(R.scene, cam);
}

export function setFov(fov) { R.camera.fov = clamp(fov, 30, 110); R.camera.updateProjectionMatrix(); }
