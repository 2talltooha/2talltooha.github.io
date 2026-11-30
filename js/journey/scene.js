/*
  The zoom, drawn with WebGL behind the text.

  One number, z, is the whole camera:
    0  the hand fills the hero
    1  the camera has settled on the base of the thumb (the tremor card)
    2  the camera has settled on the muscle and the nerve (the Stillwave card)
    3  the camera has settled on one neuron (the Aegis card)
    4  the camera has settled on the nucleus
    5  the camera has settled on the DNA helix (LocalJobScout and the RNA-seq card)

  z follows the page scroll in a straight line between those marks, so halfway
  down a section the camera is halfway through that move. The magnification
  slows as a card arrives, once, and ScrollTrigger scrub trails the scroll by
  a short amount. Nothing snaps to a whole level.

  The pictures are the same shapes as the still SVGs (shapes.js), so the
  drawing the canvas fades in over is the drawing it replaces. Line widths
  are in screen pixels and grow as the camera zooms, the way a stroke on the
  still picture grows when that picture is scaled.

  Called from boot.js. main.js never imports it.
*/
import {
  AddEquation,
  BufferAttribute,
  BufferGeometry,
  CustomBlending,
  Group,
  HalfFloatType,
  LinearFilter,
  LinearSRGBColorSpace,
  Mesh,
  NoToneMapping,
  OneFactor,
  OrthographicCamera,
  PerspectiveCamera,
  Points,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { LEVEL_BUILDERS, LINE_STYLES, NUCLEUS_ZOOM, makeRng } from './shapes.js';

const FOV = 30;
const CAMERA_Z = 1 / Math.tan((FOV * Math.PI) / 360);

// Magnification (as a natural log) at each z mark. 0.62 is ln(1.86), and
// 1.86 is the still picture's zoom on the palm, so the two match. The
// nucleus mark comes from shapes.js, where the nucleus is drawn to line up
// with the neuron's own nucleus at exactly that zoom.
const LN_NEURON = 7;
const LN_NUCLEUS = LN_NEURON + NUCLEUS_ZOOM;
const LN_DNA = LN_NUCLEUS + 2.2;
const LN_KEYS = [
  { z: 0, ln: 0 },
  { z: 1, ln: 0.62 },
  { z: 2, ln: 4.4 },
  { z: 3, ln: LN_NEURON },
  { z: 4, ln: LN_NUCLEUS },
  { z: 5, ln: LN_DNA },
];

const TEAL = [0.184, 0.827, 0.788];
const PALE = [0.835, 1.0, 0.973];
const HOT = [1, 0.345, 0.816];

const LINE_VERT = `
uniform vec2 uViewport;
uniform float uPxPerUnit;
uniform float uBlur;

attribute vec3 aPrev;
attribute vec3 aNext;
attribute float aSide;
attribute float aU;
attribute vec4 aParams;
attribute vec4 aPulse;
attribute float aAlpha;
attribute float aHot;

varying float vAcross;
varying float vWidth;
varying float vGlow;
varying float vTone;
varying float vSeed;
varying float vU;
varying float vAlpha;
varying vec4 vPulse;
varying float vHot;

vec2 toScreen(vec3 p) {
  vec4 clip = projectionMatrix * viewMatrix * modelMatrix * vec4(p, 1.0);
  return (clip.xy / clip.w * 0.5 + 0.5) * uViewport;
}

void main() {
  vec4 clip = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
  vec2 curr = (clip.xy / clip.w * 0.5 + 0.5) * uViewport;
  vec2 prev = toScreen(aPrev);
  vec2 next = toScreen(aNext);

  vec2 dirIn = curr - prev;
  vec2 dirOut = next - curr;
  float inLen = length(dirIn);
  float outLen = length(dirOut);
  vec2 n1 = inLen > 0.0001 ? vec2(-dirIn.y / inLen, dirIn.x / inLen) : vec2(0.0);
  vec2 n2 = outLen > 0.0001 ? vec2(-dirOut.y / outLen, dirOut.x / outLen) : vec2(0.0);
  vec2 miter = n1 + n2;
  if (length(miter) < 0.001) miter = outLen > 0.0001 ? n2 : vec2(0.0, 1.0);
  miter = normalize(miter);
  vec2 ref = outLen > 0.0001 ? n2 : n1;
  if (length(ref) < 0.001) ref = vec2(0.0, 1.0);
  float scale = clamp(1.0 / max(abs(dot(miter, ref)), 0.3), 0.0, 1.8);

  float widthPx = clamp(aParams.x * uPxPerUnit, 0.08, 3.1);
  float extent = widthPx * (0.5 + 6.0 * aParams.y) * (1.0 + uBlur * 2.2) * scale;
  float sidePx = aSide * extent;

  vAcross = sidePx;
  vWidth = widthPx;
  vGlow = aParams.y;
  vTone = aParams.z;
  vSeed = aParams.w;
  vU = aU;
  vAlpha = aAlpha;
  vPulse = aPulse;
  vHot = aHot;

  vec2 screen = curr + miter * sidePx;
  vec2 ndc = (screen / uViewport) * 2.0 - 1.0;
  gl_Position = vec4(ndc * clip.w, clip.z, clip.w);
}
`;

const LINE_FRAG = `
uniform float uTime;
uniform float uOpacity;
uniform float uBlur;
uniform vec3 uTeal;
uniform vec3 uPale;
uniform vec3 uHot;

varying float vAcross;
varying float vWidth;
varying float vGlow;
varying float vTone;
varying float vSeed;
varying float vU;
varying float vAlpha;
varying vec4 vPulse;
varying float vHot;

float pulsePeak(float distanceAlong, float tail, float lead) {
  return exp(-max(distanceAlong, 0.0) / tail) * exp(-max(-distanceAlong, 0.0) / lead);
}

void main() {
  float d = abs(vAcross);
  float aa = max(fwidth(d), 0.5);
  float core = 1.0 - smoothstep(vWidth * 0.5 - aa, vWidth * 0.5 + aa, d);
  float sigma = max(vWidth * (0.45 + 2.4 * vGlow), 0.8) * (1.0 + uBlur * 3.0);
  float halo = exp(-0.5 * (d * d) / (sigma * sigma)) * vGlow;
  float intensity = core * (0.35 + 0.65 * vGlow) + halo * 0.55;
  intensity *= mix(1.0, 0.4, uBlur);

  float bump = 0.0;
  if (vPulse.w > 0.0 && vPulse.z > 0.0 && vPulse.x > 0.0) {
    float span = vPulse.z * vPulse.x;
    float head = vPulse.z * mod(uTime + vPulse.y, vPulse.x);
    float tail = vHot > 0.5 ? 0.28 : 0.22;
    float lead = vHot > 0.5 ? 0.055 : 0.04;
    bump = max(pulsePeak(head - vU, tail, lead), pulsePeak(head + span - vU, tail, lead));
    intensity += bump * vPulse.w * (0.65 + 0.35 * core) * (1.0 - vHot);
  }

  float shimmer = 0.94 + 0.06 * sin(uTime * 0.6 + vSeed * 40.0);
  vec3 colour = mix(uTeal, uPale, clamp(vTone, 0.0, 1.0));
  vec3 rgb = colour * intensity * shimmer * vAlpha * uOpacity;
  rgb += uHot * bump * vPulse.w * vHot * shimmer * vAlpha * uOpacity * (0.9 + 0.45 * core);
  gl_FragColor = vec4(rgb * 2.4, 1.0);
}
`;

const BAND_VERT = `
attribute float aSide;
attribute float aAlong;
attribute float aAlpha;
attribute float aSeed;
attribute float aEndplate;
attribute float aPeriod;
attribute float aPhase;

varying float vSide;
varying float vAlong;
varying float vAlpha;
varying float vSeed;
varying float vEndplate;
varying float vPeriod;
varying float vPhase;

void main() {
  vSide = aSide;
  vAlong = aAlong;
  vAlpha = aAlpha;
  vSeed = aSeed;
  vEndplate = aEndplate;
  vPeriod = aPeriod;
  vPhase = aPhase;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
}
`;

const BAND_FRAG = `
uniform float uTime;
uniform float uOpacity;
uniform vec3 uTeal;
uniform vec3 uPale;

varying float vSide;
varying float vAlong;
varying float vAlpha;
varying float vSeed;
varying float vEndplate;
varying float vPeriod;
varying float vPhase;

void main() {
  float freq = vAlong / 0.016;
  float stripes = 0.5 + 0.5 * cos(6.2831853 * (freq + vSeed * 13.0));
  stripes = mix(stripes, 0.4, smoothstep(0.2, 0.7, fwidth(freq)));
  float body = pow(clamp(1.0 - vSide * vSide, 0.0, 1.0), 0.5);
  float wave = 0.0;
  if (vPeriod > 0.05) {
    float t = mod(uTime + vPhase, vPeriod);
    float reach = t * 0.62;
    float dist = abs(vAlong - vEndplate);
    wave = exp(-((dist - reach) * (dist - reach)) / 0.004);
    wave *= smoothstep(0.0, 0.06, t) * (1.0 - smoothstep(vPeriod * 0.42, vPeriod * 0.68, t));
  }
  vec3 colour = mix(uTeal, uPale, 0.12 + 0.4 * wave);
  float intensity = body * (0.025 + 0.07 * stripes) + wave * 0.28;
  gl_FragColor = vec4(colour * intensity * vAlpha * uOpacity * 1.15, 1.0);
}
`;

const DUST_VERT = `
uniform vec2 uAnchor;
uniform float uLn;
uniform float uTime;
uniform float uPixelRatio;

attribute vec3 aSeed;

varying float vAlpha;

void main() {
  float lane = fract(aSeed.x + uLn * (0.12 + 0.2 * aSeed.y));
  float radius = 0.05 * pow(40.0, lane);
  float angle = aSeed.z * 6.2831853 + uTime * (0.02 + 0.04 * aSeed.y);
  vec2 p = uAnchor + vec2(cos(angle), sin(angle)) * radius;
  vec4 clip = projectionMatrix * viewMatrix * vec4(p, 0.0, 1.0);
  gl_Position = clip;
  float fade = smoothstep(0.0, 0.14, lane) * (1.0 - smoothstep(0.78, 1.0, lane));
  vAlpha = fade * (0.35 + 0.65 * (1.0 - lane));
  gl_PointSize = (1.2 + lane * 4.5) * uPixelRatio;
}
`;

const DUST_FRAG = `
uniform vec3 uTeal;
uniform float uOpacity;

varying float vAlpha;

void main() {
  float d = length(gl_PointCoord - vec2(0.5));
  if (d > 0.5) discard;
  float alpha = exp(-d * d * 10.0) * vAlpha * uOpacity;
  gl_FragColor = vec4(uTeal * alpha * 1.6, 1.0);
}
`;

const PASS_VERT = `
varying vec2 vUv;

void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const DOWN_FRAG = `
uniform sampler2D uTexture;
uniform vec2 uTexel;
varying vec2 vUv;

void main() {
  vec4 colour = texture2D(uTexture, vUv) * 0.25;
  colour += texture2D(uTexture, vUv + vec2(uTexel.x, uTexel.y)) * 0.25;
  colour += texture2D(uTexture, vUv + vec2(-uTexel.x, uTexel.y)) * 0.25;
  colour += texture2D(uTexture, vUv + vec2(uTexel.x, -uTexel.y)) * 0.25;
  gl_FragColor = colour;
}
`;

const UP_FRAG = `
uniform sampler2D uLow;
uniform sampler2D uHigh;
varying vec2 vUv;

void main() {
  gl_FragColor = vec4(texture2D(uHigh, vUv).rgb + texture2D(uLow, vUv).rgb, 1.0);
}
`;

const FINAL_FRAG = `
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform float uBloomStrength;
uniform vec2 uFocus;
uniform float uAspect;
uniform float uTime;
varying vec2 vUv;

vec3 toLinear(vec3 colour) {
  return pow(max(colour, 0.0), vec3(2.2));
}

void main() {
  vec3 colour = texture2D(uScene, vUv).rgb + texture2D(uBloom, vUv).rgb * uBloomStrength;
  vec2 p = vUv - uFocus;
  p.x *= uAspect;
  float glow = exp(-dot(p, p) * 2.6);
  vec3 paper = toLinear(vec3(0.0235, 0.0392, 0.051));
  vec3 lift = toLinear(vec3(0.039, 0.098, 0.114));
  colour += mix(paper, lift, glow);
  float vignette = smoothstep(1.2, 0.25, length(p));
  colour *= mix(0.78, 1.0, vignette);
  colour = vec3(1.0) - exp(-colour * 1.15);
  float grain = fract(sin(dot(gl_FragCoord.xy + vec2(uTime * 17.0, uTime * 9.0), vec2(12.9898, 78.233))) * 43758.5453);
  colour += (grain - 0.5) / 255.0;
  colour = pow(max(colour, 0.0), vec3(1.0 / 2.2));
  gl_FragColor = vec4(colour, 1.0);
}
`;

const clamp = (value, low, high) => Math.min(Math.max(value, low), high);
const smoother = (value, from, to) => {
  const t = clamp((value - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
};

// Slows the zoom onto a card and away from it. The ends keep moving.
// Halfway in is halfway out. `straight` is how much of the step stays linear:
// a long step (palm into the fibres) rushes if the curve is allowed to peak.
function settle(t, straight) {
  const curved = t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t);
  const linear = straight == null ? 0.35 : straight;
  return curved * (1 - linear) + t * linear;
}

function lnOf(z) {
  if (z <= LN_KEYS[0].z) return LN_KEYS[0].ln;
  for (let i = 1; i < LN_KEYS.length; i++) {
    const a = LN_KEYS[i - 1];
    const b = LN_KEYS[i];
    if (z <= b.z) {
      const span = b.ln - a.ln;
      const t = settle((z - a.z) / (b.z - a.z), span > 2 ? 0.82 : 0.35);
      return a.ln + span * t;
    }
  }
  const last = LN_KEYS[LN_KEYS.length - 1];
  const prev = LN_KEYS[LN_KEYS.length - 2];
  const slope = (last.ln - prev.ln) / (last.z - prev.z);
  return last.ln + (z - last.z) * slope * 0.15;
}

function additiveMaterial(uniforms, vertexShader, fragmentShader) {
  return new ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: CustomBlending,
    blendEquation: AddEquation,
    blendSrc: OneFactor,
    blendDst: OneFactor,
    side: 2,
  });
}

function pushVertex(buffers, point, prev, next, side, arc, params, pulse, alpha, z, hot) {
  const depth = (p) => (p[2] || 0) + z;
  buffers.position.push(point[0], point[1], depth(point));
  buffers.prev.push(prev[0], prev[1], depth(prev));
  buffers.next.push(next[0], next[1], depth(next));
  buffers.side.push(side);
  buffers.arc.push(arc);
  buffers.params.push(params[0], params[1], params[2], params[3]);
  buffers.pulse.push(pulse.period, pulse.phase, pulse.speed, pulse.strength);
  buffers.alpha.push(alpha);
  buffers.hot.push(hot);
}

function ribbonGeometry(level) {
  const buffers = {
    position: [], prev: [], next: [], side: [], arc: [], params: [], pulse: [], alpha: [], hot: [], index: [],
  };
  const quiet = { period: 1, phase: 0, speed: 0, strength: 0 };

  level.lines.forEach((line, lineIndex) => {
    const points = line.points;
    if (line.stillOnly) return;
    if (!points || points.length < 2) return;
    if (!line.alpha.some((value) => value > 0.02)) return;
    const style = LINE_STYLES[line.kind] || LINE_STYLES.outline;
    const params = [style.width, style.glow, style.tone, (lineIndex % 97) / 97];
    const pulse = line.pulse || quiet;
    const count = points.length;
    const lengths = [0];
    for (let i = 1; i < count; i++) {
      lengths.push(lengths[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
    }
    const base = buffers.position.length / 3;
    for (let i = 0; i < count; i++) {
      const prev = line.closed ? points[(i - 1 + count) % count] : points[Math.max(i - 1, 0)];
      const next = line.closed ? points[(i + 1) % count] : points[Math.min(i + 1, count - 1)];
      for (const side of [-1, 1]) {
        pushVertex(buffers, points[i], prev, next, side, lengths[i], params, pulse, line.alpha[i], line.z || 0, line.hot ? 1 : 0);
      }
    }
    const segments = line.closed ? count : count - 1;
    for (let i = 0; i < segments; i++) {
      const a = base + i * 2;
      const b = base + ((i + 1) % count) * 2;
      buffers.index.push(a, a + 1, b, a + 1, b + 1, b);
    }
  });

  return geometryFrom(buffers);
}

function bandGeometry(level) {
  const buffers = {
    position: [], side: [], along: [], alpha: [], seed: [], endplate: [], period: [], phase: [], index: [],
  };
  level.bands.forEach((band) => {
    const count = band.left.length;
    if (count < 2) return;
    const base = buffers.position.length / 3;
    const endplate = band.endplate == null ? 0 : band.endplate;
    for (let i = 0; i < count; i++) {
      for (const [point, side] of [[band.left[i], -1], [band.right[i], 1]]) {
        buffers.position.push(point[0], point[1], 0);
        buffers.side.push(side);
        buffers.along.push(band.along[i]);
        buffers.alpha.push(band.alpha[i]);
        buffers.seed.push(band.seed);
        buffers.endplate.push(endplate);
        buffers.period.push(band.period || 0);
        buffers.phase.push(band.phase || 0);
      }
    }
    for (let i = 0; i < count - 1; i++) {
      const a = base + i * 2;
      buffers.index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  });
  if (!buffers.index.length) return null;
  const geometry = new BufferGeometry();
  const index = buffers.index;
  geometry.setIndex(index.length > 65535 ? new BufferAttribute(new Uint32Array(index), 1) : new BufferAttribute(new Uint16Array(index), 1));
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(buffers.position), 3));
  geometry.setAttribute('aSide', new BufferAttribute(new Float32Array(buffers.side), 1));
  geometry.setAttribute('aAlong', new BufferAttribute(new Float32Array(buffers.along), 1));
  geometry.setAttribute('aAlpha', new BufferAttribute(new Float32Array(buffers.alpha), 1));
  geometry.setAttribute('aSeed', new BufferAttribute(new Float32Array(buffers.seed), 1));
  geometry.setAttribute('aEndplate', new BufferAttribute(new Float32Array(buffers.endplate), 1));
  geometry.setAttribute('aPeriod', new BufferAttribute(new Float32Array(buffers.period), 1));
  geometry.setAttribute('aPhase', new BufferAttribute(new Float32Array(buffers.phase), 1));
  return geometry;
}

function geometryFrom(buffers) {
  if (!buffers.index.length) return null;
  const geometry = new BufferGeometry();
  const index = buffers.index;
  geometry.setIndex(index.length > 65535 ? new BufferAttribute(new Uint32Array(index), 1) : new BufferAttribute(new Uint16Array(index), 1));
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(buffers.position), 3));
  geometry.setAttribute('aPrev', new BufferAttribute(new Float32Array(buffers.prev), 3));
  geometry.setAttribute('aNext', new BufferAttribute(new Float32Array(buffers.next), 3));
  geometry.setAttribute('aSide', new BufferAttribute(new Float32Array(buffers.side), 1));
  geometry.setAttribute('aU', new BufferAttribute(new Float32Array(buffers.arc), 1));
  geometry.setAttribute('aParams', new BufferAttribute(new Float32Array(buffers.params), 4));
  geometry.setAttribute('aPulse', new BufferAttribute(new Float32Array(buffers.pulse), 4));
  geometry.setAttribute('aAlpha', new BufferAttribute(new Float32Array(buffers.alpha), 1));
  geometry.setAttribute('aHot', new BufferAttribute(new Float32Array(buffers.hot), 1));
  return geometry;
}

function target(width, height, type) {
  const renderTarget = new WebGLRenderTarget(Math.max(1, width), Math.max(1, height), {
    type,
    format: RGBAFormat,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: false,
    stencilBuffer: false,
  });
  renderTarget.texture.colorSpace = LinearSRGBColorSpace;
  return renderTarget;
}

function readTier() {
  const forced = /[?&]quality=(low|high)\b/.exec(location.search);
  if (forced) return forced[1] === 'low' ? 'phone' : 'desktop';
  const small = window.matchMedia('(max-width: 47.99rem), (pointer: coarse)').matches;
  return small ? 'phone' : 'desktop';
}

export function startScene({ gsap, ScrollTrigger, insist, onFail }) {
  const canvas = document.getElementById('stage-canvas');
  const stage = document.getElementById('stage');
  const journey = document.getElementById('journey');
  if (!canvas || !stage || !journey) throw new Error('load');

  let renderer;
  try {
    renderer = new WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
      premultipliedAlpha: false,
    });
  } catch (error) {
    throw new Error('webgl');
  }
  if (!renderer.getContext()) throw new Error('webgl');
  renderer.outputColorSpace = LinearSRGBColorSpace;
  renderer.toneMapping = NoToneMapping;
  renderer.setClearColor(0x000000, 0);
  renderer.autoClear = true;

  const tier = readTier();
  let pixelCap = tier === 'phone' ? 1.5 : 2;
  let bloomOn = tier === 'desktop';
  let userInsists = !!insist;
  // Phones: fewer particles, no bloom (allocateTargets), a lower pixel cap.
  const dustCount = tier === 'phone' ? 50 : 220;
  // Frames per check. A phone that cannot keep up is caught sooner.
  const sampleWindow = tier === 'phone' ? 60 : 90;

  const scene = new Scene();
  const camera = new PerspectiveCamera(FOV, 1, 0.05, 50);
  camera.position.set(0, 0, CAMERA_Z);

  const handLevel = LEVEL_BUILDERS.hand();
  const fibreLevel = LEVEL_BUILDERS.fibres();
  const neuronLevel = LEVEL_BUILDERS.neuron();
  const nucleusLevel = LEVEL_BUILDERS.nucleus();
  const dnaLevel = LEVEL_BUILDERS.dna();
  const handUnit = handLevel.still.unit / handLevel.still.height;

  const sharedColour = { uTeal: { value: TEAL }, uPale: { value: PALE }, uHot: { value: HOT } };

  function lineMaterial() {
    return additiveMaterial({
      uViewport: { value: new Vector2(1, 1) },
      uPxPerUnit: { value: 1 },
      uBlur: { value: 0 },
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uTeal: sharedColour.uTeal,
      uPale: sharedColour.uPale,
      uHot: sharedColour.uHot,
    }, LINE_VERT, LINE_FRAG);
  }

  function makeLines(level) {
    const geometry = ribbonGeometry(level);
    const material = lineMaterial();
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    return { mesh, material };
  }

  const hand = { group: new Group(), lines: makeLines(handLevel), bands: null, level: handLevel };
  hand.group.add(hand.lines.mesh);
  scene.add(hand.group);

  const fibres = { group: new Group(), lines: makeLines(fibreLevel), bands: null, level: fibreLevel };
  fibres.group.add(fibres.lines.mesh);
  const bandGeo = bandGeometry(fibreLevel);
  if (bandGeo) {
    const material = additiveMaterial({
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uTeal: sharedColour.uTeal,
      uPale: sharedColour.uPale,
    }, BAND_VERT, BAND_FRAG);
    const mesh = new Mesh(bandGeo, material);
    mesh.frustumCulled = false;
    fibres.group.add(mesh);
    fibres.bands = { mesh, material };
  }
  scene.add(fibres.group);

  const neuron = { group: new Group(), lines: makeLines(neuronLevel), bands: null, level: neuronLevel };
  neuron.group.add(neuron.lines.mesh);
  scene.add(neuron.group);

  const nucleus = { group: new Group(), lines: makeLines(nucleusLevel), level: nucleusLevel };
  nucleus.group.add(nucleus.lines.mesh);
  scene.add(nucleus.group);

  const dna = { group: new Group(), lines: makeLines(dnaLevel), level: dnaLevel };
  dna.group.add(dna.lines.mesh);
  scene.add(dna.group);

  const dustSeeds = new Float32Array(dustCount * 3);
  const dustRng = makeRng(71);
  for (let i = 0; i < dustSeeds.length; i++) dustSeeds[i] = dustRng();
  const dustGeo = new BufferGeometry();
  dustGeo.setAttribute('position', new BufferAttribute(new Float32Array(dustCount * 3), 3));
  dustGeo.setAttribute('aSeed', new BufferAttribute(dustSeeds, 3));
  const dustBase = tier === 'phone' ? 0.45 : 0.7;
  const dustMaterial = additiveMaterial({
    uAnchor: { value: new Vector2() },
    uLn: { value: 0 },
    uTime: { value: 0 },
    uPixelRatio: { value: 1 },
    uOpacity: { value: dustBase },
    uTeal: sharedColour.uTeal,
  }, DUST_VERT, DUST_FRAG);
  const dust = new Points(dustGeo, dustMaterial);
  dust.frustumCulled = false;
  scene.add(dust);

  const passScene = new Scene();
  const passCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const passGeo = new BufferGeometry();
  passGeo.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const passMesh = new Mesh(passGeo, new ShaderMaterial({
    vertexShader: PASS_VERT,
    fragmentShader: FINAL_FRAG,
    uniforms: {},
    depthTest: false,
    depthWrite: false,
  }));
  passScene.add(passMesh);

  const downMaterial = new ShaderMaterial({
    vertexShader: PASS_VERT,
    fragmentShader: DOWN_FRAG,
    uniforms: { uTexture: { value: null }, uTexel: { value: new Vector2() } },
    depthTest: false,
    depthWrite: false,
  });
  const upMaterial = new ShaderMaterial({
    vertexShader: PASS_VERT,
    fragmentShader: UP_FRAG,
    uniforms: { uLow: { value: null }, uHigh: { value: null } },
    depthTest: false,
    depthWrite: false,
  });
  const finalMaterial = new ShaderMaterial({
    vertexShader: PASS_VERT,
    fragmentShader: FINAL_FRAG,
    uniforms: {
      uScene: { value: null },
      uBloom: { value: null },
      uBloomStrength: { value: 0.2 },
      uFocus: { value: new Vector2(0.5, 0.5) },
      uAspect: { value: 1 },
      uTime: { value: 0 },
    },
    depthTest: false,
    depthWrite: false,
  });

  let sampleType = UnsignedByteType;
  const gl = renderer.getContext();
  if (gl.getExtension('EXT_color_buffer_half_float') || gl.getExtension('EXT_color_buffer_float')) {
    sampleType = HalfFloatType;
  }

  let sceneTarget = null;
  let bloomDown = [];
  let bloomUp = [];
  let drawing = { width: 1, height: 1, ratio: 1 };

  function disposeTargets() {
    if (sceneTarget) sceneTarget.dispose();
    bloomDown.forEach((item) => item.dispose());
    bloomUp.forEach((item) => item.dispose());
    sceneTarget = null;
    bloomDown = [];
    bloomUp = [];
  }

  function allocateTargets() {
    disposeTargets();
    sceneTarget = target(drawing.width, drawing.height, sampleType);
    if (tier === 'desktop') {
      let w = drawing.width;
      let h = drawing.height;
      for (let i = 0; i < 4; i++) {
        w = Math.max(1, Math.floor(w / 2));
        h = Math.max(1, Math.floor(h / 2));
        bloomDown.push(target(w, h, sampleType));
        if (i < 3) bloomUp.push(target(w, h, sampleType));
      }
    }
  }

  const frame = {
    s0: 0.7,
    anchorX: 0,
    anchorY: 0,
    focusX: 0.5,
    focusY: 0.5,
    width: 1,
    height: 1,
  };

  function measureFrame() {
    const stageRect = stage.getBoundingClientRect();
    const handStill = stage.querySelector('.still--hand');
    if (!stageRect.height || !handStill) return;
    const rect = handStill.getBoundingClientRect();
    const ax = (rect.left + rect.width / 2 - stageRect.left) / stageRect.width;
    const ay = (rect.top + rect.height / 2 - stageRect.top) / stageRect.height;
    frame.anchorX = (ax * 2 - 1) * camera.aspect;
    frame.anchorY = 1 - ay * 2;
    frame.focusX = ax;
    frame.focusY = 1 - ay;
    frame.s0 = 2 * handUnit * (rect.height / stageRect.height);
    frame.width = stageRect.width;
    frame.height = stageRect.height;
  }

  function resize() {
    const cssW = stage.clientWidth || window.innerWidth;
    const cssH = stage.clientHeight || window.innerHeight;
    if (!cssW || !cssH) return;
    let ratio = Math.min(window.devicePixelRatio || 1, pixelCap);
    const longest = Math.max(cssW, cssH);
    if (longest * ratio > 2048) ratio = Math.max(0.75, 2048 / longest);
    drawing.ratio = ratio;
    renderer.setPixelRatio(ratio);
    renderer.setSize(cssW, cssH, false);
    drawing.width = renderer.domElement.width;
    drawing.height = renderer.domElement.height;
    camera.aspect = cssW / cssH;
    camera.updateProjectionMatrix();
    allocateTargets();
    measureFrame();
    hand.lines.material.uniforms.uViewport.value.set(cssW, cssH);
    fibres.lines.material.uniforms.uViewport.value.set(cssW, cssH);
    neuron.lines.material.uniforms.uViewport.value.set(cssW, cssH);
    nucleus.lines.material.uniforms.uViewport.value.set(cssW, cssH);
    dna.lines.material.uniforms.uViewport.value.set(cssW, cssH);
    dustMaterial.uniforms.uPixelRatio.value = ratio;
    finalMaterial.uniforms.uAspect.value = cssW / cssH;
  }

  const state = { z: 0, handBack: 0 };
  let scrollKeys = [
    { y: 0, z: 0 },
    { y: 1, z: 1 },
    { y: 2, z: 2 },
    { y: 3, z: 3 },
    { y: 4, z: 4 },
    { y: 5, z: 5 },
    { y: 6, z: 5.12 },
  ];

  function measureScroll(bounds) {
    const top = bounds ? bounds.start : journey.getBoundingClientRect().top + window.scrollY;
    const end = bounds ? bounds.end : top + Math.max(1, journey.offsetHeight - (window.innerHeight || 1));
    const view = window.innerHeight || 1;
    const centre = (node) => {
      if (!node) return top;
      const rect = node.getBoundingClientRect();
      return rect.top + window.scrollY + rect.height / 2 - view / 2;
    };
    const handCard = document.querySelector('#level-hand .level-card') || document.getElementById('level-hand');
    const signalCard = document.querySelector('#level-signals .level-card') || document.getElementById('level-signals');
    const neuronCard = document.querySelector('#level-neuron .level-card') || document.getElementById('level-neuron');
    const nucleusSection = document.getElementById('level-nucleus');
    const dnaStack = document.querySelector('#level-dna .level-stack') || document.getElementById('level-dna');
    scrollKeys = [
      { y: top, z: 0 },
      { y: centre(handCard), z: 1 },
      { y: centre(signalCard), z: 2 },
      { y: centre(neuronCard), z: 3 },
      { y: centre(nucleusSection), z: 4 },
      { y: centre(dnaStack), z: 5 },
      { y: end, z: 5.12 },
    ];
  }

  // Straight line between the marks. The slowdown lives in the magnification,
  // not here, so this number is not rounded and not eased a second time.
  function zForScroll(y) {
    if (y <= scrollKeys[0].y) return scrollKeys[0].z;
    for (let i = 1; i < scrollKeys.length; i++) {
      const span = scrollKeys[i].y - scrollKeys[i - 1].y;
      if (y <= scrollKeys[i].y || i === scrollKeys.length - 1) {
        const t = span > 1 ? clamp((y - scrollKeys[i - 1].y) / span, 0, 1) : 0;
        return scrollKeys[i - 1].z + (scrollKeys[i].z - scrollKeys[i - 1].z) * t;
      }
    }
    return scrollKeys[scrollKeys.length - 1].z;
  }

  let playing = true;
  const cardTriggers = [];
  const panels = Array.prototype.slice.call(document.querySelectorAll('.level-panel'));

  function panelOpacity(panel) {
    const rect = panel.getBoundingClientRect();
    const view = window.innerHeight || 1;
    const fadeIn = smoother(view * 0.95 - rect.top, 0, view * 0.27);
    const fadeOut = 1 - smoother(view * 0.3 - rect.bottom, 0, view * 0.24);
    return clamp(Math.min(fadeIn, fadeOut), 0, 1);
  }

  function placeCards() {
    panels.forEach((panel) => {
      const opacity = panelOpacity(panel);
      panel.style.opacity = String(opacity);
      panel.style.transform = 'translateY(' + ((1 - opacity) * 14).toFixed(1) + 'px)';
    });
  }

  function clearCards() {
    panels.forEach((panel) => {
      panel.style.opacity = '';
      panel.style.transform = '';
    });
  }

  panels.forEach((panel) => {
    cardTriggers.push(ScrollTrigger.create({
      trigger: panel,
      start: 'top bottom',
      end: 'bottom top',
      onUpdate: placeCards,
    }));
  });

  let onScreen = true;
  // scrub: 1 follows the scroll and takes a second to catch up. The linked
  // value is linear; z is read off that, so reversing the scroll reverses the zoom.
  const scrubbed = { p: 0 };
  const journeyTween = gsap.to(scrubbed, {
    p: 1,
    ease: 'none',
    scrollTrigger: {
      trigger: journey,
      start: 'top top',
      end: 'bottom bottom',
      scrub: 1,
      invalidateOnRefresh: true,
      onToggle(self) {
        onScreen = self.isActive;
      },
      onRefresh(self) {
        measureScroll(self);
        measureFrame();
        const y = self.start + scrubbed.p * (self.end - self.start);
        state.z = zForScroll(y);
        if (playing) placeCards();
      },
    },
    onUpdate() {
      const trigger = this.scrollTrigger;
      if (!trigger) return;
      const y = trigger.start + scrubbed.p * (trigger.end - trigger.start);
      state.z = zForScroll(y);
    },
  });

  // Where the journey ends the drawing dims to the page colour, and the
  // animation stops (onToggle above). Linear in scroll, same scrub.
  const dim = { p: 0 };
  gsap.to(dim, {
    p: 1,
    ease: 'none',
    scrollTrigger: {
      trigger: journey,
      start: 'bottom 98%',
      end: 'bottom 45%',
      scrub: 1,
    },
    onUpdate() {
      if (playing) stage.style.setProperty('--journey-dim', (1 - dim.p).toFixed(3));
    },
  });

  // Past the journey the drawing is hidden. At Contact it eases back to a
  // faint whole hand. Linear in scroll, same scrub, no second zoom curve.
  const contact = document.getElementById('contact');
  const handBack = { p: 0 };
  if (contact) {
    gsap.to(handBack, {
      p: 1,
      ease: 'none',
      scrollTrigger: {
        trigger: contact,
        start: 'top 85%',
        // Contact is near the foot of the page and may never reach the middle.
        end: 'bottom bottom',
        scrub: 1,
      },
      onUpdate() {
        state.handBack = handBack.p;
        stage.classList.toggle('is-hand', handBack.p > 0.04);
      },
    });
  }

  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  const onPointer = (event) => {
    if (tier === 'phone') return;
    pointer.tx = (event.clientX / window.innerWidth) * 2 - 1;
    pointer.ty = (event.clientY / window.innerHeight) * 2 - 1;
  };
  window.addEventListener('pointermove', onPointer, { passive: true });

  let gaveUp = false;
  let badWindows = 0;
  const samples = [];
  let elapsed = 0;
  let lastNow = performance.now();
  let drawnHandBack = -1;

  function stepDown() {
    badWindows = 0;
    samples.length = 0;
    if (bloomOn) {
      bloomOn = false;
      return;
    }
    if (pixelCap > 1) {
      pixelCap = 1;
      resize();
      return;
    }
    // A phone goes to the still drawings rather than to a blurry canvas.
    if (pixelCap > 0.75 && tier !== 'phone') {
      pixelCap = 0.75;
      resize();
      return;
    }
    if (!userInsists && !gaveUp) {
      gaveUp = true;
      onFail('slow');
    }
  }

  function noteFrame(dt) {
    if (elapsed < 2.5 || document.hidden) return;
    samples.push(dt);
    if (samples.length < sampleWindow) return;
    const sorted = samples.slice().sort((a, b) => a - b);
    samples.length = 0;
    const p90 = sorted[Math.floor(sorted.length * 0.9)];
    if (p90 > 26) {
      badWindows += 1;
      if (badWindows >= 2) stepDown();
    } else {
      badWindows = 0;
    }
  }

  function placeGroup(group, scale, focusX, focusY, spin) {
    const breathe = elapsed > 1.5 ? 1 + Math.sin(elapsed * 0.8) * 0.003 : 1;
    const wobble = elapsed > 1.5 ? Math.sin(elapsed * 0.7) * 0.003 : 0;
    const s = scale * breathe;
    group.scale.setScalar(s);
    group.position.set(frame.anchorX - s * focusX, frame.anchorY - s * focusY + wobble, 0);
    group.rotation.set(spin ? -pointer.y * 0.05 : 0, spin ? pointer.x * 0.08 : 0, 0);
  }

  function renderPass(material, destination) {
    passMesh.material = material;
    renderer.setRenderTarget(destination);
    renderer.render(passScene, passCamera);
  }

  function renderBloom() {
    if (!bloomOn || bloomDown.length < 4) return null;
    let source = sceneTarget;
    bloomDown.forEach((destination) => {
      downMaterial.uniforms.uTexture.value = source.texture;
      downMaterial.uniforms.uTexel.value.set(1 / source.width, 1 / source.height);
      renderPass(downMaterial, destination);
      source = destination;
    });
    for (let i = bloomUp.length - 1; i >= 0; i--) {
      upMaterial.uniforms.uLow.value = source.texture;
      upMaterial.uniforms.uHigh.value = bloomDown[i].texture;
      renderPass(upMaterial, bloomUp[i]);
      source = bloomUp[i];
    }
    return bloomUp[0];
  }

  function draw() {
    const ln = lnOf(state.z);
    const handScale = frame.s0 * Math.exp(ln);
    const fibreScale = Math.exp(ln - 4.4);
    const neuronScale = Math.exp(ln - LN_NEURON);
    const handT = settle(clamp(state.z, 0, 1));
    const spin = tier === 'desktop';
    const nucleusScale = Math.exp(ln - LN_NUCLEUS);
    const dnaScale = Math.exp(ln - LN_DNA);
    // From the spike back to the nucleus, so the nucleus grows inside the cell
    // rather than on the axon. Keyed to z. Settled at the neuron card (z = 3).
    const intoCell = smoother(state.z, 3.02, 3.7);
    const axon = neuronLevel.target;
    const soma = neuronLevel.body || axon;
    const neuronFocusX = axon[0] + (soma[0] - axon[0]) * intoCell;
    const neuronFocusY = axon[1] + (soma[1] - axon[1]) * intoCell;
    // Keeps the nucleus level's origin on the neuron's nucleus while the camera turns.
    const stick = Math.exp(NUCLEUS_ZOOM) * (1 - intoCell);
    placeGroup(hand.group, handScale, handLevel.target[0] * handT, handLevel.target[1] * handT, spin);
    placeGroup(fibres.group, fibreScale, fibreLevel.target[0], fibreLevel.target[1], spin);
    placeGroup(neuron.group, neuronScale, neuronFocusX, neuronFocusY, spin);
    placeGroup(nucleus.group, nucleusScale, -(soma[0] - axon[0]) * stick, -(soma[1] - axon[1]) * stick, spin);
    placeGroup(dna.group, dnaScale, dnaLevel.target[0], dnaLevel.target[1], false);
    dna.group.rotation.x = elapsed * 0.45;

    const cssH = frame.height || 1;
    let handPx = (cssH * 0.5 * hand.group.scale.x) / handLevel.still.unit;
    const fibrePx = (cssH * 0.5 * fibres.group.scale.x) / fibreLevel.still.unit;
    const neuronPx = (cssH * 0.5 * neuron.group.scale.x) / neuronLevel.still.unit;
    const nucleusPx = (cssH * 0.5 * nucleus.group.scale.x) / nucleusLevel.still.unit;
    const dnaPx = (cssH * 0.5 * dna.group.scale.x) / dnaLevel.still.unit;
    // Every blend follows z. Magnification only drives size. The fibre-to-neuron
    // marks are the z values where the old magnification keys fell, so the
    // look is unchanged but the rule is the same everywhere.
    let handOpacity = 1 - smoother(state.z, 1.28, 2);
    let fibreOpacity = smoother(state.z, 1.15, 1.98) * (1 - smoother(state.z, 2.25, 2.87));
    let neuronOpacity = smoother(state.z, 2.13, 2.83) * (1 - smoother(state.z, 3.28, 3.94));
    let nucleusOpacity = smoother(state.z, 3.22, 3.88) * (1 - smoother(state.z, 4.15, 4.75));
    let dnaOpacity = smoother(state.z, 4.18, 4.88);
    let handBlur = smoother(state.z, 1.2, 1.85);
    const atContact = state.handBack > 0.04 && !onScreen;
    const time = atContact ? 0 : elapsed;
    if (atContact) {
      // The camera pulls back out of the palm to the whole hand. The same
      // single ease as the zoom in, linear in scroll underneath.
      const out = 1 - settle(state.handBack);
      placeGroup(hand.group, frame.s0 * Math.exp(LN_KEYS[1].ln * out), handLevel.target[0] * out, handLevel.target[1] * out, false);
      handPx = (cssH * 0.5 * hand.group.scale.x) / handLevel.still.unit;
      handOpacity = state.handBack * 0.85;
      handBlur = 0.15;
      fibreOpacity = 0;
      neuronOpacity = 0;
      nucleusOpacity = 0;
      dnaOpacity = 0;
    }
    stage.dataset.zoom = state.z.toFixed(2);
    stage.dataset.mag = ln.toFixed(2);

    hand.lines.material.uniforms.uPxPerUnit.value = handPx;
    hand.lines.material.uniforms.uBlur.value = handBlur;
    hand.lines.material.uniforms.uOpacity.value = handOpacity;
    hand.lines.material.uniforms.uTime.value = time;
    fibres.lines.material.uniforms.uPxPerUnit.value = fibrePx;
    fibres.lines.material.uniforms.uBlur.value = Math.max(1 - smoother(state.z, 1.3, 2), smoother(state.z, 2.29, 2.83));
    fibres.lines.material.uniforms.uOpacity.value = fibreOpacity;
    fibres.lines.material.uniforms.uTime.value = time;
    neuron.lines.material.uniforms.uPxPerUnit.value = neuronPx;
    neuron.lines.material.uniforms.uBlur.value = Math.max(1 - smoother(state.z, 2.21, 2.83), smoother(state.z, 3.25, 3.85));
    neuron.lines.material.uniforms.uOpacity.value = neuronOpacity;
    neuron.lines.material.uniforms.uTime.value = time;
    nucleus.lines.material.uniforms.uPxPerUnit.value = nucleusPx;
    nucleus.lines.material.uniforms.uBlur.value = Math.max(1 - smoother(state.z, 3.3, 3.95), smoother(state.z, 4.1, 4.7));
    nucleus.lines.material.uniforms.uOpacity.value = nucleusOpacity;
    nucleus.lines.material.uniforms.uTime.value = time;
    dna.lines.material.uniforms.uPxPerUnit.value = dnaPx;
    dna.lines.material.uniforms.uBlur.value = 1 - smoother(state.z, 4.25, 4.95);
    dna.lines.material.uniforms.uOpacity.value = dnaOpacity;
    dna.lines.material.uniforms.uTime.value = time;
    if (fibres.bands) {
      fibres.bands.material.uniforms.uOpacity.value = fibreOpacity;
      fibres.bands.material.uniforms.uTime.value = time;
    }
    dustMaterial.uniforms.uAnchor.value.set(frame.anchorX, frame.anchorY);
    dustMaterial.uniforms.uLn.value = ln;
    dustMaterial.uniforms.uTime.value = time;
    dustMaterial.uniforms.uOpacity.value = dustBase * (state.handBack > 0.04 && !onScreen ? 0.25 : 1);

    renderer.setRenderTarget(sceneTarget);
    renderer.clear();
    renderer.render(scene, camera);

    const bloom = renderBloom();
    finalMaterial.uniforms.uScene.value = sceneTarget.texture;
    finalMaterial.uniforms.uBloom.value = bloom ? bloom.texture : sceneTarget.texture;
    finalMaterial.uniforms.uBloomStrength.value = bloom ? 0.2 : 0;
    finalMaterial.uniforms.uFocus.value.set(frame.focusX, frame.focusY);
    finalMaterial.uniforms.uTime.value = time;
    renderPass(finalMaterial, null);
  }

  function tick() {
    const now = performance.now();
    const dt = Math.min(100, now - lastNow);
    lastNow = now;
    if (!playing) return;
    elapsed += dt / 1000;
    pointer.x += (pointer.tx - pointer.x) * 0.06;
    pointer.y += (pointer.ty - pointer.y) * 0.06;
    if (document.hidden) return;
    // A jump past the whole journey (a nav link) never toggles the trigger,
    // so read where the scroll actually is.
    const live = journeyTween.scrollTrigger;
    if (live) onScreen = live.isActive;
    if (!onScreen) {
      // Past the journey nothing moves. At Contact the hand is drawn only
      // while the scroll is still pulling the camera back.
      if (state.handBack < 0.04 || state.handBack === drawnHandBack) return;
      drawnHandBack = state.handBack;
      draw();
      return;
    }
    drawnHandBack = -1;
    noteFrame(dt);
    draw();
  }

  const onContextLost = (event) => {
    event.preventDefault();
    if (!gaveUp) {
      gaveUp = true;
      onFail('webgl');
    }
  };
  canvas.addEventListener('webglcontextlost', onContextLost);

  const onResize = () => resize();
  window.addEventListener('resize', onResize);
  const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
  if (observer) observer.observe(stage);

  resize();
  measureScroll(journeyTween.scrollTrigger);
  placeCards();
  draw();
  gsap.ticker.add(tick);
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      if (playing) ScrollTrigger.refresh();
    }).catch(() => {});
  }

  function pause() {
    playing = false;
    stage.style.removeProperty('--journey-dim');
    gsap.ticker.remove(tick);
    cardTriggers.forEach((trigger) => trigger.disable());
    clearCards();
  }

  function resume(nextInsist) {
    if (nextInsist) userInsists = true;
    gaveUp = false;
    badWindows = 0;
    samples.length = 0;
    playing = true;
    lastNow = performance.now();
    stage.style.setProperty('--journey-dim', (1 - dim.p).toFixed(3));
    cardTriggers.forEach((trigger) => trigger.enable());
    ScrollTrigger.refresh();
    gsap.ticker.remove(tick);
    gsap.ticker.add(tick);
  }

  return {
    pause,
    resume,
    z() {
      return state.z;
    },
    stop: journeyTween.scrollTrigger,
  };
}
