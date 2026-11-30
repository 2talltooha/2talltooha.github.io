/*
  Shapes for the zoom journey.

  Everything here is plain geometry: lists of points that describe line
  drawings. No browser or library code, so the same file feeds two things:

    - js/journey/scene.js, which draws the lines with WebGL, and
    - tools/make-stills.mjs, which writes the still SVG pictures that show
      before the animation loads, with motion switched off, or on a slow phone.

  Units: 1 unit is half the height of the screen when a level sits at its
  normal size. Each level is drawn around its own (0, 0).

  The drawings are illustrative. Proportions follow real anatomy where that is
  cheap to get right (bone counts, which nerve serves which finger, where the
  hand muscles sit), but nothing here is to scale or traced from a scan.
*/

/* ------------------------------------------------------------------------
   Small maths helpers
   ------------------------------------------------------------------------ */

const TAU = Math.PI * 2;
const rad = (degrees) => (degrees * Math.PI) / 180;
const clamp = (value, low, high) => Math.min(Math.max(value, low), high);
const mix = (a, b, t) => a + (b - a) * t;
const smoothstep = (edge0, edge1, x) => {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

// Repeatable random numbers, so the drawing is the same on every visit.
export function makeRng(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const scale = (a, s) => [a[0] * s, a[1] * s];
const lerp2 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t)];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const normalize = (a) => {
  const length = Math.hypot(a[0], a[1]) || 1;
  return [a[0] / length, a[1] / length];
};
const perp = (a) => [a[1], -a[0]];

function pathLength(points) {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += dist(points[i - 1], points[i]);
  return total;
}

// Evenly spaced points along a polyline.
function resample(points, spacing, closed = false) {
  const source = closed ? points.concat([points[0]]) : points;
  const total = pathLength(source);
  if (total === 0) return source.slice();
  const count = Math.max(2, Math.round(total / spacing));
  const step = total / count;
  const out = [source[0]];
  let walked = 0;
  let target = step;
  for (let i = 1; i < source.length; i++) {
    const a = source[i - 1];
    const b = source[i];
    const segment = dist(a, b);
    while (segment > 0 && walked + segment >= target - 1e-9 && out.length < count) {
      out.push(lerp2(a, b, (target - walked) / segment));
      target += step;
    }
    walked += segment;
  }
  if (!closed) out.push(source[source.length - 1]);
  return out;
}

// Averages each point with its neighbours. Rounds off the staircase left by
// the grid the hand outline is traced on.
function relax(points, passes, closed = false) {
  let current = points;
  for (let pass = 0; pass < passes; pass++) {
    const next = current.map((point, i) => {
      const last = current.length - 1;
      if (!closed && (i === 0 || i === last)) return point;
      const before = current[i === 0 ? last : i - 1];
      const after = current[i === last ? 0 : i + 1];
      return [(before[0] + 2 * point[0] + after[0]) / 4, (before[1] + 2 * point[1] + after[1]) / 4];
    });
    current = next;
  }
  return current;
}

// A smooth curve through the given points (Catmull-Rom), evenly resampled.
function spline(control, spacing) {
  if (control.length < 3) return resample(control, spacing);
  const dense = [];
  const at = (i) => control[clamp(i, 0, control.length - 1)];
  for (let i = 0; i < control.length - 1; i++) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    const steps = Math.max(4, Math.ceil(dist(p1, p2) / (spacing * 0.5)));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      dense.push([
        0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  dense.push(control[control.length - 1]);
  return resample(dense, spacing);
}

function ellipse(centre, a, b, turn, count, wobble = null) {
  const out = [];
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * TAU;
    const r = wobble ? 1 + wobble[0] * Math.sin(2 * angle + wobble[1]) + wobble[2] * Math.sin(3 * angle + wobble[3]) : 1;
    const x = Math.cos(angle) * a * r;
    const y = Math.sin(angle) * b * r;
    out.push([centre[0] + x * c - y * s, centre[1] + x * s + y * c]);
  }
  return out;
}

/* ------------------------------------------------------------------------
   Distance fields: used once, to trace the outline of the hand
   ------------------------------------------------------------------------ */

// Smooth union of two distances, so touching shapes blend like skin.
function smoothMin(a, b, k) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

// Distance to a capsule whose two ends have different radii.
function capsuleDistance(px, py, c) {
  const bx = c.bx - c.ax;
  const by = c.by - c.ay;
  const x = px - c.ax;
  const y = py - c.ay;
  const h = bx * bx + by * by;
  const qx = Math.abs(x * by - y * bx) / h;
  const qy = (x * bx + y * by) / h;
  const b = c.ra - c.rb;
  const cx = Math.sqrt(Math.max(h - b * b, 0));
  const k = cx * qy - b * qx;
  const n = qx * qx + qy * qy;
  if (k < 0) return Math.sqrt(h * n) - c.ra;
  if (k > cx) return Math.sqrt(h * (n + 1 - 2 * qy)) - c.rb;
  return cx * qx + b * qy - c.ra;
}

function polygonDistance(px, py, vertices) {
  let d = (px - vertices[0][0]) ** 2 + (py - vertices[0][1]) ** 2;
  let sign = 1;
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i, i++) {
    const ex = vertices[j][0] - vertices[i][0];
    const ey = vertices[j][1] - vertices[i][1];
    const wx = px - vertices[i][0];
    const wy = py - vertices[i][1];
    const t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey), 0, 1);
    const bx = wx - ex * t;
    const by = wy - ey * t;
    d = Math.min(d, bx * bx + by * by);
    const c1 = py >= vertices[i][1];
    const c2 = py < vertices[j][1];
    const c3 = ex * wy > ey * wx;
    if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) sign = -sign;
  }
  return sign * Math.sqrt(d);
}

// Marching squares: the zero line of a field sampled on a grid, as polylines.
const SQUARE_CASES = [
  [], [[3, 0]], [[0, 1]], [[3, 1]], [[1, 2]], [[3, 2], [0, 1]], [[0, 2]], [[3, 2]],
  [[2, 3]], [[0, 2]], [[0, 3], [1, 2]], [[1, 2]], [[1, 3]], [[0, 1]], [[3, 0]], [],
];

function traceZeroLine(field, nx, ny, x0, y0, cell) {
  const value = (i, j) => field[j * nx + i];
  const cross = (a, b) => a / (a - b);
  const points = new Map();
  const links = new Map();

  const link = (a, b) => {
    if (!links.has(a)) links.set(a, []);
    if (!links.has(b)) links.set(b, []);
    links.get(a).push(b);
    links.get(b).push(a);
  };

  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = value(i, j);
      const b = value(i + 1, j);
      const c = value(i + 1, j + 1);
      const d = value(i, j + 1);
      const index = (a < 0 ? 1 : 0) | (b < 0 ? 2 : 0) | (c < 0 ? 4 : 0) | (d < 0 ? 8 : 0);
      const pairs = SQUARE_CASES[index];
      if (!pairs.length) continue;

      // Each grid edge has one key, shared by the two squares that touch it.
      const edge = (which) => {
        let key;
        let point;
        if (which === 0) {
          key = 2 * (j * nx + i);
          point = [x0 + (i + cross(a, b)) * cell, y0 + j * cell];
        } else if (which === 1) {
          key = 2 * (j * nx + i + 1) + 1;
          point = [x0 + (i + 1) * cell, y0 + (j + cross(b, c)) * cell];
        } else if (which === 2) {
          key = 2 * ((j + 1) * nx + i);
          point = [x0 + (i + cross(d, c)) * cell, y0 + (j + 1) * cell];
        } else {
          key = 2 * (j * nx + i) + 1;
          point = [x0 + i * cell, y0 + (j + cross(a, d)) * cell];
        }
        if (!points.has(key)) points.set(key, point);
        return key;
      };

      pairs.forEach(([from, to]) => link(edge(from), edge(to)));
    }
  }

  const used = new Set();
  const lines = [];
  const walk = (start, first) => {
    const keys = [start];
    let previous = start;
    let current = first;
    while (current !== undefined && !used.has(current)) {
      used.add(current);
      keys.push(current);
      const options = links.get(current).filter((key) => key !== previous && !used.has(key));
      previous = current;
      current = options[0];
    }
    return keys;
  };

  // Open lines first (they start on an edge with one neighbour), then loops.
  const starts = [...links.keys()].sort((a, b) => links.get(a).length - links.get(b).length);
  starts.forEach((key) => {
    if (used.has(key)) return;
    used.add(key);
    const forward = walk(key, links.get(key)[0]);
    const back = links.get(key).length > 1 ? walk(key, links.get(key)[1]).slice(1).reverse() : [];
    lines.push(back.concat(forward).map((k) => points.get(k)));
  });
  return lines;
}

/* ------------------------------------------------------------------------
   LEVEL 0: THE HAND
   A left hand seen from the palm, fingers up, thumb on the left.
   Worked out in centimetres from the middle of the wrist crease, then moved
   and shrunk into scene units at the end.
   ------------------------------------------------------------------------ */

const HAND_ORIGIN = [-1.9, 8.2];
const HAND_TILT = rad(7);
const HAND_UNIT = 0.1;
// The layout below came out a little narrow for its length, so the whole
// hand is widened by this much when it is placed in the scene.
const HAND_STRETCH = 1.1;

// angle: degrees from straight up, positive leans toward the little finger.
const FINGERS = [
  { name: 'index', cmc: [-1.45, 2.3], mcp: [-2.6, 8.6], angle: -7, bend: [1, 1.5], len: [4.0, 2.3, 1.9], rad: [0.98, 0.9, 0.8, 0.68], size: 1 },
  { name: 'middle', cmc: [-0.35, 2.4], mcp: [-0.55, 9.0], angle: -1, bend: [0.5, 0.5], len: [4.5, 2.7, 2.0], rad: [1.0, 0.92, 0.82, 0.7], size: 1.03 },
  { name: 'ring', cmc: [0.65, 2.25], mcp: [1.35, 8.4], angle: 6, bend: [-0.5, -1], len: [4.2, 2.6, 2.0], rad: [0.93, 0.86, 0.77, 0.66], size: 0.95 },
  { name: 'little', cmc: [1.55, 2.0], mcp: [2.95, 7.5], angle: 15, bend: [-1.5, -2], len: [3.3, 1.9, 1.8], rad: [0.82, 0.74, 0.67, 0.58], size: 0.82 },
];

const THUMB = { cmc: [-2.3, 1.7], angle: [-40, -31, -22], len: [4.4, 3.1, 2.5], rad: [1.5, 1.24, 1.1, 0.93] };

const direction = (degrees) => [Math.sin(rad(degrees)), Math.cos(rad(degrees))];

function fingerFrame(finger) {
  const joints = [finger.mcp];
  const directions = [];
  let angle = finger.angle;
  for (let i = 0; i < 3; i++) {
    const d = direction(angle);
    directions.push(d);
    joints.push(add(joints[i], scale(d, finger.len[i])));
    if (i < 2) angle += finger.bend[i];
  }
  // The skin ends one tip-radius past the centre of the last capsule.
  const tipCentre = sub(joints[3], scale(directions[2], finger.rad[3]));
  return { joints, directions, tipCentre };
}

function thumbFrame() {
  const joints = [THUMB.cmc];
  const directions = [];
  for (let i = 0; i < 3; i++) {
    const d = direction(THUMB.angle[i]);
    directions.push(d);
    joints.push(add(joints[i], scale(d, THUMB.len[i])));
  }
  const tipCentre = sub(joints[3], scale(directions[2], THUMB.rad[3]));
  return { joints, directions, tipCentre };
}

function handToScene(point) {
  const x = (point[0] - HAND_ORIGIN[0]) * HAND_UNIT * HAND_STRETCH;
  const y = (point[1] - HAND_ORIGIN[1]) * HAND_UNIT;
  const c = Math.cos(HAND_TILT);
  const s = Math.sin(HAND_TILT);
  return [x * c - y * s, x * s + y * c];
}

// The forearm fades out instead of ending in a cut.
const forearmFade = (point) => smoothstep(-4.3, -1.6, point[1]);

function handOutline(frames, thumb) {
  const parts = [];
  const capsule = (a, b, ra, rb, k) => parts.push({ ax: a[0], ay: a[1], bx: b[0], by: b[1], ra, rb, k });

  frames.forEach((frame, index) => {
    const r = FINGERS[index].rad;
    capsule(frame.joints[0], frame.joints[1], r[0], r[1], 0.3);
    capsule(frame.joints[1], frame.joints[2], r[1], r[2], 0.3);
    capsule(frame.joints[2], frame.tipCentre, r[2], r[3], 0.3);
  });
  capsule(thumb.joints[0], thumb.joints[1], THUMB.rad[0], THUMB.rad[1], 0.5);
  capsule(thumb.joints[1], thumb.joints[2], THUMB.rad[1], THUMB.rad[2], 0.35);
  capsule(thumb.joints[2], thumb.tipCentre, THUMB.rad[2], THUMB.rad[3], 0.35);

  capsule([-1.7, 1.3], [-4.35, 4.7], 1.55, 1.25, 0.6);    // thenar eminence, the pad at the base of the thumb
  capsule([-3.1, 5.0], [-3.0, 7.3], 1.25, 0.85, 0.7);     // web between thumb and index
  capsule([2.35, 1.4], [2.95, 6.3], 1.2, 0.95, 0.9);      // hypothenar eminence, under the little finger
  capsule([0.1, 1.0], [0.2, -9.0], 2.95, 3.2, 1.2);       // wrist and forearm

  const palm = [[-2.3, 0.6], [-2.6, 8.4], [2.75, 7.2], [2.6, 0.6]];
  const palmRound = 0.95;

  const x0 = -9.4;
  const y0 = -5.0;
  const cell = 0.08;
  const nx = Math.round((5.8 - x0) / cell) + 1;
  const ny = Math.round((19.8 - y0) / cell) + 1;
  const field = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) {
    const py = y0 + j * cell;
    for (let i = 0; i < nx; i++) {
      const px = x0 + i * cell;
      let d = polygonDistance(px, py, palm) - palmRound;
      for (let p = 0; p < parts.length; p++) d = smoothMin(d, capsuleDistance(px, py, parts[p]), parts[p].k);
      field[j * nx + i] = d;
    }
  }

  const lines = traceZeroLine(field, nx, ny, x0, y0, cell);
  lines.sort((a, b) => pathLength(b) - pathLength(a));
  return resample(relax(resample(lines[0], 0.1), 6), 0.11);
}

// A long bone: wider at both ends than in the shaft, with rounded ends.
function longBone(from, to, base, shaft, head, count = 22) {
  const axis = sub(to, from);
  const length = Math.hypot(axis[0], axis[1]);
  const d = scale(axis, 1 / length);
  const side = perp(d);
  const width = (t) => {
    const flareBase = Math.exp(-((t / 0.2) ** 2));
    const flareHead = Math.exp(-(((1 - t) / 0.17) ** 2));
    const body = shaft + (base - shaft) * flareBase + (head - shaft) * flareHead;
    const cap = Math.sqrt(Math.max(1 - (1 - Math.min(t, 1 - t) / 0.09) ** 2, 0));
    return body * (Math.min(t, 1 - t) < 0.09 ? cap : 1);
  };
  const left = [];
  const right = [];
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const centre = add(from, scale(d, length * t));
    const w = width(t);
    left.push(add(centre, scale(side, w)));
    right.push(sub(centre, scale(side, w)));
  }
  return left.concat(right.reverse());
}

function handBones(frames, thumb) {
  const bones = [];
  const between = (a, b, startGap, endGap) => {
    const d = normalize(sub(b, a));
    return [add(a, scale(d, startGap)), sub(b, scale(d, endGap))];
  };

  frames.forEach((frame, index) => {
    const finger = FINGERS[index];
    const k = finger.size;
    const [m0, m1] = between(finger.cmc, frame.joints[0], 0.12, 0.16);
    bones.push(longBone(m0, m1, 0.58 * k, 0.33 * k, 0.6 * k));                        // metacarpal
    const [p0, p1] = between(frame.joints[0], frame.joints[1], 0.16, 0.12);
    bones.push(longBone(p0, p1, 0.6 * k, 0.35 * k, 0.48 * k));                        // proximal phalanx
    const [q0, q1] = between(frame.joints[1], frame.joints[2], 0.12, 0.1);
    bones.push(longBone(q0, q1, 0.5 * k, 0.3 * k, 0.4 * k));                          // middle phalanx
    const tip = sub(frame.joints[3], scale(frame.directions[2], 0.48));
    const [r0, r1] = between(frame.joints[2], tip, 0.1, 0);
    bones.push(longBone(r0, r1, 0.44 * k, 0.23 * k, 0.3 * k, 16));                    // distal phalanx
  });

  const [t0, t1] = between(thumb.joints[0], thumb.joints[1], 0.14, 0.16);
  bones.push(longBone(t0, t1, 0.7, 0.42, 0.64));                                      // first metacarpal
  const [u0, u1] = between(thumb.joints[1], thumb.joints[2], 0.16, 0.12);
  bones.push(longBone(u0, u1, 0.62, 0.38, 0.5));                                      // thumb proximal phalanx
  const thumbTip = sub(thumb.joints[3], scale(thumb.directions[2], 0.55));
  const [v0, v1] = between(thumb.joints[2], thumbTip, 0.12, 0);
  bones.push(longBone(v0, v1, 0.52, 0.28, 0.37, 16));                                 // thumb distal phalanx

  // Eight carpal bones in two rows. [x, y, half-width, half-height, turn in degrees]
  const carpals = [
    [-1.42, 0.95, 0.84, 0.5, -38],   // scaphoid
    [-0.27, 0.72, 0.58, 0.54, 0],    // lunate
    [0.83, 0.86, 0.54, 0.48, 20],    // triquetrum
    [1.42, 0.7, 0.34, 0.34, 0],      // pisiform
    [-2.02, 1.56, 0.56, 0.48, -20],  // trapezium
    [-1.27, 1.86, 0.41, 0.41, 0],    // trapezoid
    [-0.3, 1.8, 0.53, 0.76, 0],      // capitate
    [0.7, 1.74, 0.58, 0.66, 10],     // hamate
  ];
  carpals.forEach(([x, y, a, b, turn], i) => {
    bones.push(ellipse([x, y], a * 0.84, b * 0.84, rad(turn), 22, [0.07, i * 1.7, 0.045, i * 2.3]));
  });

  bones.push(longBone([-0.75, -5.2], [-0.75, 0.22], 0.82, 0.8, 1.42, 26));            // radius
  bones.push(longBone([1.5, -5.2], [1.5, 0.08], 0.52, 0.5, 0.62, 26));                // ulna
  return bones;
}

// A point beside a finger, on the thumb side (-1) or the little-finger side (+1).
function besideFinger(frame, radii, segment, t, side, inset = 0.62) {
  const centre = lerp2(frame.joints[segment], frame.joints[segment + 1], t);
  const radius = mix(radii[segment], radii[segment + 1], t);
  const across = perp(frame.directions[segment]);
  return add(centre, scale(across, side * radius * inset));
}

function fingerNervePath(frame, radii, side) {
  return [
    besideFinger(frame, radii, 0, 0.3, side),
    besideFinger(frame, radii, 0, 0.75, side),
    besideFinger(frame, radii, 1, 0.5, side),
    besideFinger(frame, radii, 2, 0.3, side),
    add(frame.tipCentre, add(scale(perp(frame.directions[2]), side * radii[3] * 0.34), scale(frame.directions[2], radii[3] * 0.2))),
  ];
}

// The thumb has one bone fewer than a finger, and its nerves reach it by
// crossing the pad at its base, so it gets its own path.
function thumbNervePath(thumb, side) {
  return [
    besideFinger(thumb, THUMB.rad, 0, 0.3, side, 0.26),
    besideFinger(thumb, THUMB.rad, 0, 0.64, side, 0.44),
    besideFinger(thumb, THUMB.rad, 0, 0.94, side),
    besideFinger(thumb, THUMB.rad, 1, 0.5, side),
    besideFinger(thumb, THUMB.rad, 2, 0.3, side),
    add(thumb.tipCentre, add(scale(perp(thumb.directions[2]), side * THUMB.rad[3] * 0.34), scale(thumb.directions[2], THUMB.rad[3] * 0.2))),
  ];
}

function handNerves(frames, thumb) {
  const index = frames[0];
  const middle = frames[1];
  const ring = frames[2];
  const little = frames[3];
  const radii = FINGERS.map((finger) => finger.rad);

  // Each entry is one fibre, listed from the wrist to where it ends. Fibres
  // that share a trunk run side by side, a little apart.
  const median = [
    { kind: 'sensory', via: [], end: thumbNervePath(thumb, -1) },
    { kind: 'motor', via: [[-1.45, 2.85], [-2.2, 2.7]], end: [[-2.75, 3.0], [-3.1, 3.5]] },
    { kind: 'sensory', via: [], end: thumbNervePath(thumb, 1) },
    { kind: 'sensory', via: [[-1.75, 4.3], [-2.75, 6.6]], end: fingerNervePath(index, radii[0], -1) },
    { kind: 'sensory', via: [[-1.32, 5.0], [-1.6, 7.6]], end: fingerNervePath(index, radii[0], 1) },
    { kind: 'sensory', via: [[-1.2, 5.0], [-1.48, 7.6]], end: fingerNervePath(middle, radii[1], -1) },
    { kind: 'sensory', via: [[-0.28, 5.0], [0.36, 7.6]], end: fingerNervePath(middle, radii[1], 1) },
    { kind: 'sensory', via: [[-0.16, 5.0], [0.48, 7.6]], end: fingerNervePath(ring, radii[2], -1) },
  ];
  const ulnar = [
    { kind: 'motor', via: [[1.35, 2.9], [0.2, 3.45], [-1.2, 3.6]], end: [[-2.3, 4.05], [-2.9, 4.6]] },
    { kind: 'sensory', via: [[1.86, 4.4], [2.1, 6.8]], end: fingerNervePath(ring, radii[2], 1) },
    { kind: 'sensory', via: [[1.98, 4.4], [2.22, 6.8]], end: fingerNervePath(little, radii[3], -1) },
    { kind: 'sensory', via: [[2.75, 3.6], [3.45, 6.3]], end: fingerNervePath(little, radii[3], 1) },
  ];

  const trunks = [
    { fibres: median, line: [[-0.3, -5.2], [-0.35, -1.6], [-0.46, 0.6], [-0.62, 2.1]], gap: 0.062 },
    { fibres: ulnar, line: [[2.08, -5.2], [1.97, -1.6], [1.76, 0.7], [1.86, 1.85]], gap: 0.062 },
  ];

  const wiggle = (point) => [
    point[0] + 0.05 * Math.sin(0.9 * point[0] + 1.3 * point[1] + 0.4),
    point[1] + 0.05 * Math.sin(1.1 * point[1] - 0.8 * point[0] + 2.2),
  ];

  const nerves = [];
  trunks.forEach((trunk) => {
    trunk.fibres.forEach((fibre, i) => {
      const lane = (i - (trunk.fibres.length - 1) / 2) * trunk.gap;
      const start = trunk.line.map((point, j) => {
        const a = trunk.line[Math.max(j - 1, 0)];
        const b = trunk.line[Math.min(j + 1, trunk.line.length - 1)];
        return add(point, scale(perp(normalize(sub(b, a))), lane));
      });
      const path = spline(start.concat(fibre.via, fibre.end), 0.14).map(wiggle);
      nerves.push({ kind: fibre.kind, points: path });

      // Each fibre ends in a small spray of twigs.
      const last = path[path.length - 1];
      const heading = normalize(sub(last, path[path.length - 4]));
      [-0.6, 0, 0.6].forEach((turn, twig) => {
        const c = Math.cos(turn);
        const s = Math.sin(turn);
        const d = [heading[0] * c - heading[1] * s, heading[0] * s + heading[1] * c];
        const reach = fibre.kind === 'motor' ? 0.5 : 0.2;
        nerves.push({
          kind: fibre.kind,
          twig: true,
          points: resample([last, add(last, scale(d, reach * (twig === 1 ? 1.15 : 0.9)))], 0.1),
        });
      });
    });
  });
  return nerves;
}

// Muscle drawn as a fan of fibres between where it starts and where it attaches.
function muscleFan(originA, originB, insertA, insertB, count, bow) {
  const fibres = [];
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    const from = lerp2(originA, originB, t);
    const to = lerp2(insertA, insertB, t);
    const middle = add(lerp2(from, to, 0.5), scale(perp(normalize(sub(to, from))), bow * (0.4 + 0.6 * Math.sin(t * Math.PI))));
    fibres.push(spline([from, middle, to], 0.16));
  }
  return fibres;
}

function handMuscles() {
  return [
    ...muscleFan([-1.05, 1.2], [-1.8, 2.4], [-3.4, 2.75], [-4.95, 5.0], 13, 0.22),    // thenar group
    ...muscleFan([-0.62, 3.7], [-0.78, 6.8], [-4.35, 5.25], [-4.6, 5.75], 10, -0.2),  // adductor pollicis
    ...muscleFan([1.55, 1.4], [1.95, 2.35], [2.8, 3.5], [3.3, 6.8], 9, -0.14),        // hypothenar group
  ];
}

// The spot the camera pushes into: the middle of the thenar muscles.
const HAND_TARGET = [-3.05, 3.5];

export function buildHand() {
  const frames = FINGERS.map(fingerFrame);
  const thumb = thumbFrame();
  const lines = [];

  const push = (kind, points, options = {}) => {
    lines.push({
      kind,
      closed: !!options.closed,
      z: options.z || 0,
      alpha: points.map(forearmFade).map((fade, i) => fade * (options.taper ? options.taper(i / (points.length - 1)) : 1)),
      points: points.map(handToScene),
      pulse: options.pulse || null,
    });
  };

  push('outline', handOutline(frames, thumb), { z: 0 });

  handBones(frames, thumb).forEach((bone) => push('bone', resample(bone, 0.13, true), { closed: true, z: -0.05 }));

  const endFade = (t) => smoothstep(0, 0.12, t) * smoothstep(1, 0.86, t);
  handMuscles().forEach((fibre) => push('muscle', fibre, { z: -0.022, taper: endFade }));

  const rng = makeRng(11);
  handNerves(frames, thumb).forEach((nerve) => {
    const sensory = nerve.kind === 'sensory';
    // Touch signals run from the fingertip to the wrist; motor signals run
    // the other way. The pulse always travels from the first point listed.
    const points = sensory && !nerve.twig ? nerve.points.slice().reverse() : nerve.points;
    push(nerve.twig ? 'twig' : 'nerve', points, {
      z: -0.012,
      taper: nerve.twig ? (t) => 1 - 0.75 * t : null,
      pulse: nerve.twig ? null : { period: 5.5 + rng() * 5, phase: rng() * 9, speed: 0.42, strength: 0.75 },
    });
  });

  return {
    id: 'hand',
    lines,
    bands: [],
    target: handToScene(HAND_TARGET),
    // The still picture fades along this line, the same way the forearm does.
    fade: { from: handToScene([0.15, -4.3]), to: handToScene([0.15, -1.6]) },
    // How the still picture is framed: size in pixels, where (0, 0) lands,
    // and how many pixels one unit takes.
    still: { width: 1000, height: 1000, centre: [500, 500], unit: 363 },
  };
}

/* ------------------------------------------------------------------------
   LEVEL 1: MUSCLE AND NERVE
   Striped muscle fibres lying side by side, and a small motor nerve crossing
   them. Each nerve fibre ends on one muscle fibre (a neuromuscular junction).
   ------------------------------------------------------------------------ */

const FIBRE_ANGLE = rad(146);
const ALONG = [Math.cos(FIBRE_ANGLE), Math.sin(FIBRE_ANGLE)];
const ACROSS = [-Math.sin(FIBRE_ANGLE), Math.cos(FIBRE_ANGLE)];
// The patch of muscle is an ellipse this wide and tall, soft at the edge. It
// has to be bigger than the screen at full size and still look like a small
// bundle when the zoom first reaches it.
const FIELD = { x: 4.2, y: 2.3 };

// Neighbouring fibres share the same gentle wave, so they never cross.
const fibreWave = (t, o) => 0.045 * Math.sin(0.85 * t + 0.55 * o + 0.7) + 0.022 * Math.sin(2.2 * t - 1.3 * o + 2.1);
const fibrePoint = (t, o) => {
  const shift = o + fibreWave(t, o);
  return [ALONG[0] * t + ACROSS[0] * shift, ALONG[1] * t + ACROSS[1] * shift];
};
const fieldFade = (point) => 1 - smoothstep(0.76, 1, Math.hypot(point[0] / FIELD.x, point[1] / FIELD.y));

export function buildFibres() {
  const rng = makeRng(23);
  const lines = [];
  const bands = [];
  const step = 0.07;
  const reach = 4.0;

  const push = (kind, points, options = {}) => {
    lines.push({
      kind,
      closed: !!options.closed,
      z: options.z || 0,
      alpha: points.map((point, i) => fieldFade(point) * (options.taper ? options.taper(i / (points.length - 1)) : 1)),
      points,
      pulse: options.pulse || null,
    });
  };

  // The part of a fibre that falls inside the picture.
  const visibleSpan = (o) => {
    let first = null;
    let last = null;
    for (let t = -reach; t <= reach; t += step) {
      if (fieldFade(fibrePoint(t, o)) > 0) {
        if (first === null) first = t;
        last = t;
      }
    }
    return first === null ? null : [first - step, last + step];
  };

  const edges = [];
  for (let o = -3.15; o < 3.15; o += 0.135 + 0.075 * rng()) edges.push(o);

  edges.forEach((o) => {
    const span = visibleSpan(o);
    if (!span) return;
    const points = [];
    for (let t = span[0]; t <= span[1]; t += step) points.push(fibrePoint(t, o));
    push('membrane', points, { z: 0 });
  });

  const fibres = [];
  for (let i = 0; i < edges.length - 1; i++) {
    const o0 = edges[i] + 0.012;
    const o1 = edges[i + 1] - 0.012;
    const span = visibleSpan((o0 + o1) / 2);
    if (!span) continue;
    const fibre = { index: i, o0, o1, centre: (o0 + o1) / 2, span, endplate: null, period: 0, phase: 0, seed: rng() };
    fibres.push(fibre);

    // Muscle fibres have many nuclei, pressed against the edge of the cell.
    const count = 2 + Math.floor(rng() * 2);
    for (let n = 0; n < count; n++) {
      const t = mix(span[0], span[1], (n + 0.2 + 0.6 * rng()) / count);
      const nearTop = rng() > 0.5;
      const o = nearTop ? o1 - 0.014 : o0 + 0.014;
      const centre = fibrePoint(t, o);
      if (fieldFade(centre) <= 0) continue;
      const heading = normalize(sub(fibrePoint(t + 0.05, o), fibrePoint(t - 0.05, o)));
      push('nucleus', ellipse(centre, 0.042 + 0.022 * rng(), 0.011, Math.atan2(heading[1], heading[0]), 14), { closed: true, z: 0.004 });
    }
  }

  /* The nerve: a trunk running across the fibres, shedding one fibre at a time. */
  const trunkAlong = scale(ACROSS, -1);
  const trunkCentre = [0.42, -0.02];
  const meander = (s) => 0.09 * Math.sin(1.4 * s + 0.5) + 0.04 * Math.sin(3.1 * s + 1.7);
  const trunkPoint = (s, lane) => add(add(trunkCentre, scale(trunkAlong, s)), scale(ALONG, meander(s) + lane));
  const laneGap = 0.013;
  const speed = 0.9;

  // side: +1 leaves toward ALONG, -1 the other way. Listed from the bottom up.
  const exits = [
    { s: -2.4, side: 1, reach: 0.58 },
    { s: -2.0, side: -1, reach: 0.5 },
    { s: -1.65, side: 1, reach: 0.7 },
    { s: -1.32, side: -1, reach: 0.56 },
    { s: -1.02, side: 1, reach: 0.52 },
    { s: -0.74, side: -1, reach: 0.46 },
    { s: -0.43, side: 1, reach: 0.74 },
    { s: -0.12, side: -1, reach: 0.62 },
    { s: 0.2, side: 1, reach: 0.44 },
    { s: 0.5, side: -1, reach: 0.78 },
    { s: 0.83, side: 1, reach: 0.6 },
    { s: 1.15, side: -1, reach: 0.5 },
    { s: 1.5, side: 1, reach: 0.68 },
    { s: 1.9, side: -1, reach: 0.56 },
    { s: 2.3, side: 1, reach: 0.6 },
  ];
  const through = 2;
  const total = exits.length + through;

  // Fibres that leave first travel on the outside of the trunk, so none cross.
  const laneOf = new Map();
  let outerPlus = (total - 1) / 2;
  let outerMinus = -(total - 1) / 2;
  exits.forEach((exit) => {
    if (exit.side > 0) laneOf.set(exit, outerPlus--);
    else laneOf.set(exit, outerMinus++);
  });

  const trunkStart = -3.25;
  const trunkEnd = 3.25;
  const widthAt = (s) => {
    const inside = through + exits.filter((exit) => exit.s > s).length;
    return inside * laneGap;
  };

  exits.forEach((exit) => {
    const lane = laneOf.get(exit) * laneGap;
    const inTrunk = [];
    for (let s = trunkStart; s < exit.s - 0.04; s += 0.07) inTrunk.push(trunkPoint(s, lane));

    // Aim for the middle of whichever muscle fibre lies at the end of the branch.
    const rough = add(trunkPoint(exit.s + 0.16, 0), scale(ALONG, exit.side * exit.reach));
    const across = rough[0] * ACROSS[0] + rough[1] * ACROSS[1];
    const along = rough[0] * ALONG[0] + rough[1] * ALONG[1];
    const fibre = fibres.reduce((best, item) => (Math.abs(item.centre - across) < Math.abs(best.centre - across) ? item : best), fibres[0]);
    const plate = fibrePoint(along, fibre.centre);

    const leave = add(trunkPoint(exit.s + 0.05, lane), scale(ALONG, exit.side * 0.05));
    const bend = add(lerp2(leave, plate, 0.55), scale(trunkAlong, 0.07));
    const path = spline(inTrunk.concat([trunkPoint(exit.s, lane), leave, bend, plate]), 0.035);

    const period = 3.4 + rng() * 3.4;
    const phase = rng() * period;
    push('axon', path, { z: 0.012, pulse: { period, phase, speed, strength: 1 } });

    // The junction: short twigs along the muscle fibre, each ending in a bouton.
    const heading = normalize(sub(fibrePoint(along + 0.05, fibre.centre), fibrePoint(along - 0.05, fibre.centre)));
    [[1, 0.35], [1, -0.4], [-1, 0.3], [-1, -0.45]].forEach(([way, lean]) => {
      const d = normalize(add(scale(heading, way), scale(perp(heading), lean)));
      const tip = add(plate, scale(d, 0.05 + 0.035 * rng()));
      push('terminal', resample([plate, tip], 0.02), { z: 0.014 });
      push('bouton', ellipse(tip, 0.0105, 0.0105, 0, 10), { closed: true, z: 0.014 });
    });

    // The muscle fibre answers after the signal has travelled down the nerve.
    fibre.endplate = along;
    fibre.period = period;
    fibre.phase = phase - pathLength(path) / speed;
  });

  for (let i = 0; i < through; i++) {
    const lane = (i - (through - 1) / 2) * laneGap;
    const points = [];
    for (let s = trunkStart; s <= trunkEnd; s += 0.07) points.push(trunkPoint(s, lane));
    const period = 4 + rng() * 3;
    push('axon', points, { z: 0.012, pulse: { period, phase: rng() * period, speed, strength: 1 } });
  }

  [-1, 1].forEach((side) => {
    const points = [];
    for (let s = trunkStart; s <= trunkEnd; s += 0.07) points.push(trunkPoint(s, side * (widthAt(s) / 2 + 0.02)));
    push('sheath', points, { z: 0.008 });
  });

  fibres.forEach((fibre) => {
    const left = [];
    const right = [];
    const along = [];
    for (let t = fibre.span[0]; t <= fibre.span[1]; t += step) {
      left.push(fibrePoint(t, fibre.o0));
      right.push(fibrePoint(t, fibre.o1));
      along.push(t);
    }
    bands.push({
      left,
      right,
      along,
      alpha: left.map((point, i) => fieldFade(lerp2(point, right[i], 0.5))),
      seed: fibre.seed,
      endplate: fibre.endplate,
      period: fibre.period,
      phase: fibre.phase,
    });
  });

  return {
    id: 'fibres',
    lines,
    bands,
    target: trunkPoint(0.12, 0),
    fade: null,
    still: { width: 1600, height: 1000, centre: [992, 500], unit: 500 },
  };
}

/* ------------------------------------------------------------------------
   LEVEL 2: ONE NEURON
   A soma and its dendrites, then an axon running to a synapse. The action
   potential travels from the soma to the axon terminal and crosses the gap.
   The next cell is only hinted at, and it does not fire: magenta is the
   signal of this neuron alone.
   ------------------------------------------------------------------------ */

// The cell body and its nucleus, shared by the neuron and the nucleus level
// so the nucleus the camera flies into is the one drawn in the neuron.
const SOMA = [-1.22, 0.04];
const SOMA_RX = 0.4;
const SOMA_RY = 0.33;
const NUCLEUS_CENTRE = [SOMA[0] - 0.03, SOMA[1] + 0.015];
const somaOutline = (count) => ellipse(SOMA, SOMA_RX, SOMA_RY, 0.2, count, [0.035, 0.6, 0.025, 1.4]);
const nuclearOutline = (count, grow = 1) => ellipse(NUCLEUS_CENTRE, 0.125 * grow, 0.105 * grow, 0.5, count);
const nucleolusOutline = (count, grow = 1) => ellipse([SOMA[0] + 0.02, SOMA[1] + 0.04], 0.032 * grow, 0.028 * grow, 0, count);
const compactNeuron = (point) => [point[0] * 0.36, point[1] * 0.44];

// How much further the camera zooms from the neuron to the nucleus, as a
// natural log. At this zoom the nucleus fills most of the screen height.
export const NUCLEUS_ZOOM = 2.85;

export function buildNeuron() {
  const rng = makeRng(41);
  const lines = [];

  const push = (kind, points, options = {}) => {
    if (!points || points.length < 2) return;
    const fade = options.alpha == null ? 1 : options.alpha;
    lines.push({
      kind,
      closed: !!options.closed,
      z: options.z || 0,
      alpha: points.map(() => fade),
      points,
      pulse: options.pulse || null,
      hot: !!options.hot,
      stillOnly: !!options.stillOnly,
    });
  };

  const somaRx = SOMA_RX;
  const somaRy = SOMA_RY;
  push('soma', somaOutline(52), { closed: true, z: 0.01 });
  push('nucleus', nuclearOutline(28), { closed: true, z: 0.02 });
  push('nucleus', nucleolusOutline(12), { closed: true, z: 0.03 });

  // Dendrites leave the cell body and split. They stay off the axon, which
  // runs out of the right side.
  const grow = (origin, angle, length, depth) => {
    const steps = 6;
    const raw = [origin];
    let x = origin[0];
    let y = origin[1];
    let ang = angle;
    for (let i = 1; i <= steps; i++) {
      ang += (rng() - 0.5) * 0.4;
      x += Math.cos(ang) * (length / steps);
      y += Math.sin(ang) * (length / steps);
      raw.push([x, y]);
    }
    const curve = spline(raw, 0.03);
    push('dendrite', curve, { z: 0.004 });
    if (depth <= 0 || length < 0.28) return;
    const tip = curve[curve.length - 1];
    grow(tip, ang - 0.55, length * 0.62, depth - 1);
    if (rng() > 0.22) grow(tip, ang + 0.5, length * 0.54, depth - 1);
  };

  [
    { angle: Math.PI * 0.72, length: 0.7, depth: 2 },
    { angle: Math.PI * 0.96, length: 0.78, depth: 2 },
    { angle: Math.PI * 1.18, length: 0.66, depth: 2 },
    { angle: Math.PI * 0.5, length: 0.42, depth: 1 },
    { angle: Math.PI * 1.4, length: 0.46, depth: 1 },
  ].forEach((root) => {
    grow(
      [SOMA[0] + Math.cos(root.angle) * somaRx * 0.9, SOMA[1] + Math.sin(root.angle) * somaRy * 0.9],
      root.angle,
      root.length,
      root.depth,
    );
  });

  // Axon, listed from the hillock toward the terminal so the pulse runs that way.
  const axon = spline([
    [-0.8, 0.02],
    [-0.38, 0.16],
    [0.08, -0.12],
    [0.55, 0.12],
    [1.02, -0.04],
    [1.42, 0.1],
    [1.78, 0.0],
  ], 0.035);
  const axonLength = pathLength(axon);
  const period = 2.7;
  const speed = axonLength / 1.15;
  const phase = 0.35;
  push('axon', axon, { z: 0.02, hot: true, pulse: { period, phase, speed, strength: 1 } });

  // A frozen magenta segment for the still picture. The animation draws the
  // traveling pulse instead, so this line is not sent to the canvas.
  const spike = subpath(axon, 0.4, 0.56);
  push('spike', spike, { z: 0.03, stillOnly: true });

  // Myelin: short sheaths with gaps where the membrane is bare.
  const spans = [];
  let cursor = axonLength * 0.12;
  while (cursor < axonLength * 0.86) {
    const end = Math.min(cursor + 0.34, axonLength * 0.86);
    if (end - cursor > 0.1) spans.push([cursor, end]);
    cursor += 0.46;
  }
  spans.forEach(([from, to]) => {
    const piece = subpath(axon, from / axonLength, to / axonLength);
    push('sheath', offsetCurve(piece, 0.05), { z: 0.015 });
    push('sheath', offsetCurve(piece, -0.05), { z: 0.015 });
  });

  const tip = axon[axon.length - 1];
  const heading = normalize(sub(tip, axon[axon.length - 5]));
  const baseAngle = Math.atan2(heading[1], heading[0]);
  const arrive = phase - axonLength / speed;
  const boutons = [];

  [[-0.62, 0.26], [-0.05, 0.3], [0.52, 0.24]].forEach(([turn, reach]) => {
    const ang = baseAngle + turn;
    const mid = add(tip, [Math.cos(ang) * reach * 0.45, Math.sin(ang) * reach * 0.45]);
    const end = add(tip, [Math.cos(ang) * reach, Math.sin(ang) * reach]);
    const branch = spline([tip, mid, end], 0.025);
    const flash = { period, phase: arrive, speed: 0.22, strength: 1 };
    push('terminal', branch, { z: 0.03, hot: true, pulse: flash });
    push('bouton', ellipse(end, 0.042, 0.034, ang, 14), { closed: true, z: 0.04, hot: true, pulse: flash });
    const across = add(end, [Math.cos(ang) * 0.07, Math.sin(ang) * 0.07]);
    push('terminal', [end, across], { z: 0.04, hot: true, pulse: { period, phase: arrive - 0.08, speed: 0.2, strength: 0.9 } });
    boutons.push({ end, across, ang });
  });

  // The next cell: one dendrite with a spine aimed at each bouton, teal only.
  const far = [2.35, 0.05];
  push('post', spline([[2.15, 0.72], [2.02, 0.28], far, [2.08, -0.28], [2.22, -0.7]], 0.04), { z: 0 });
  boutons.forEach((bouton) => {
    const spine = add(bouton.across, [Math.cos(bouton.ang) * 0.05, Math.sin(bouton.ang) * 0.05]);
    push('post', spline([spine, lerp2(spine, far, 0.55), far], 0.03), { z: 0.005 });
  });

  // Pull the whole cell in so the soma, the axon and the synapse fit beside the card.
  const compact = compactNeuron;
  lines.forEach((line) => {
    line.points = line.points.map(compact);
  });

  // The pulse speed is a length, so measure it on the drawing the screen actually shows.
  const drawnAxon = lines.find((line) => line.kind === 'axon');
  const travel = 1.45;
  drawnAxon.pulse.speed = pathLength(drawnAxon.points) / travel;
  const flashAt = drawnAxon.pulse.phase - travel;
  lines.forEach((line) => {
    if (!line.hot || !line.pulse || line === drawnAxon) return;
    line.pulse.phase = flashAt - (line.points.length < 4 ? 0.08 : 0);
    line.pulse.period = drawnAxon.pulse.period;
  });

  const target = compact(pointAt(axon, 0.52));
  const unit = 460;
  return {
    id: 'neuron',
    lines,
    bands: [],
    target,
    // Where the nucleus sits, so the camera can turn from the axon into it.
    body: compact(NUCLEUS_CENTRE),
    fade: null,
    still: {
      width: 1600,
      height: 1000,
      centre: [1184 - target[0] * unit, 500 + target[1] * unit],
      unit,
    },
  };
}

// The part of a curve between two fractions of its length, 0 to 1.
function subpath(points, from, to) {
  const total = pathLength(points) || 1;
  const start = total * from;
  const end = total * to;
  const out = [];
  let walked = 0;
  for (let i = 1; i < points.length; i++) {
    const seg = dist(points[i - 1], points[i]);
    const next = walked + seg;
    if (next >= start && walked <= end && seg > 0) {
      if (!out.length) out.push(lerp2(points[i - 1], points[i], Math.max(0, (start - walked) / seg)));
      if (next <= end) out.push(points[i]);
      else {
        out.push(lerp2(points[i - 1], points[i], (end - walked) / seg));
        break;
      }
    }
    walked = next;
  }
  return out;
}

function pointAt(points, fraction) {
  const piece = subpath(points, fraction, Math.min(fraction + 0.002, 1));
  return piece[0] || points[0];
}

function offsetCurve(points, distance) {
  return points.map((point, i) => {
    const prev = points[Math.max(i - 1, 0)];
    const next = points[Math.min(i + 1, points.length - 1)];
    return add(point, scale(perp(normalize(sub(next, prev))), distance));
  });
}

/* ------------------------------------------------------------------------
   LEVEL 3: THE NUCLEUS
   Inside the cell. An envelope, pores, a nucleolus, and chromatin that is
   not yet a helix. The helix is the next level.
   ------------------------------------------------------------------------ */

export function buildNucleus() {
  const rng = makeRng(19);
  const lines = [];
  const push = (kind, points, options = {}) => {
    if (!points || points.length < 2) return;
    const fade = options.alpha == null ? 1 : options.alpha;
    lines.push({
      kind,
      closed: !!options.closed,
      z: options.z || 0,
      alpha: points.map(() => fade),
      points,
      pulse: null,
      hot: false,
      stillOnly: !!options.stillOnly,
    });
  };

  // The neuron's own outlines, moved so the nucleus is at the origin and
  // enlarged by the zoom between the two levels. At the hand-over the two
  // drawings sit on top of each other.
  const grow = Math.exp(NUCLEUS_ZOOM);
  const middle = compactNeuron(NUCLEUS_CENTRE);
  const local = (points) => points.map((point) => {
    const p = compactNeuron(point);
    return [(p[0] - middle[0]) * grow, (p[1] - middle[1]) * grow];
  });

  // The cell membrane is far outside the frame here. The still keeps a trace of it.
  push('membrane', local(somaOutline(96)), { closed: true, z: -0.02, alpha: 0.45, stillOnly: true });
  const outer = local(nuclearOutline(96));
  push('envelope', outer, { closed: true, z: 0.02 });
  push('envelope', local(nuclearOutline(88, 0.9)), { closed: true, z: 0.015, alpha: 0.7 });

  // Pores sit in the envelope, between the two membranes.
  for (let i = 0; i < 12; i++) {
    const index = Math.round((i / 12) * outer.length + 3) % outer.length;
    const at = outer[index].map((v) => v * 0.95);
    const ang = Math.atan2(at[1], at[0]);
    push('pore', ellipse(at, 0.022, 0.034, ang, 12), { closed: true, z: 0.03 });
  }

  push('nucleolus', local(nucleolusOutline(36)), { closed: true, z: 0.04 });
  push('nucleolus', local(nucleolusOutline(16, 0.38)), { closed: true, z: 0.05, alpha: 0.8 });

  // One strand runs through the middle: the helix of the next level grows out of it.
  push('chromatin', spline([[-0.42, -0.2], [-0.2, 0.04], [0, 0], [0.18, -0.06], [0.36, 0.1]], 0.008), { z: 0.01 });

  // Loose chromatin: slow, looping threads that stay inside the envelope and
  // clear of the nucleolus. The spacing is fine because the camera gets close.
  const nucleolus = local([[SOMA[0] + 0.02, SOMA[1] + 0.04]])[0];
  for (let n = 0; n < 8; n++) {
    const raw = [];
    const start = (n / 8) * Math.PI * 2 + rng() * 0.6;
    let x = Math.cos(start) * (0.2 + rng() * 0.3);
    let y = Math.sin(start) * (0.2 + rng() * 0.3);
    let heading = rng() * Math.PI * 2;
    for (let i = 0; i < 14; i++) {
      raw.push([x, y]);
      heading += (rng() - 0.5) * 1.1;
      // Turn back toward the middle near the envelope or the nucleolus.
      const r = Math.hypot(x, y);
      const near = Math.hypot(x - nucleolus[0], y - nucleolus[1]);
      let want = null;
      if (r > 0.5) want = Math.atan2(-y, -x);
      else if (near < 0.3) want = Math.atan2(y - nucleolus[1], x - nucleolus[0]);
      if (want != null) {
        const off = Math.atan2(Math.sin(want - heading), Math.cos(want - heading));
        heading += clamp(off, -0.7, 0.7);
      }
      x += Math.cos(heading) * 0.075;
      y += Math.sin(heading) * 0.075;
    }
    push('chromatin', spline(raw, 0.008), { z: 0.01, alpha: 0.85 });
  }

  return {
    id: 'nucleus',
    lines,
    bands: [],
    target: [0, 0],
    fade: null,
    still: { width: 1600, height: 1000, centre: [1184, 500], unit: 460 },
  };
}

/* ------------------------------------------------------------------------
   LEVEL 4: DNA
   A short double helix. The scene spins it around its axis. The still is
   one frozen turn of the same drawing.
   ------------------------------------------------------------------------ */

export function buildDNA() {
  const lines = [];
  const push = (kind, points, options = {}) => {
    if (!points || points.length < 2) return;
    const fade = options.alpha == null ? 1 : options.alpha;
    lines.push({
      kind,
      closed: false,
      z: options.z || 0,
      alpha: points.map(() => fade),
      points,
      pulse: null,
      hot: false,
      stillOnly: false,
    });
  };

  const length = 1.15;
  const radius = 0.24;
  const turns = 2.75;
  const steps = Math.round(turns * 28);
  const strand = (phase) => {
    const points = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const ang = phase + t * turns * Math.PI * 2;
      points.push([(t - 0.5) * length, Math.cos(ang) * radius, Math.sin(ang) * radius]);
    }
    return points;
  };

  const front = strand(0.4);
  const back = strand(0.4 + Math.PI);
  push('helix', front, { z: 0.02 });
  push('helix', back, { z: 0.02, alpha: 0.72 });
  for (let i = 2; i < steps - 1; i += 4) {
    push('rung', [front[i], back[i]], { alpha: 0.8 });
  }

  return {
    id: 'dna',
    lines,
    bands: [],
    target: [0, 0],
    fade: null,
    still: { width: 1600, height: 1000, centre: [1184, 500], unit: 460 },
  };
}

/* ------------------------------------------------------------------------
   How each kind of line is drawn. Shared by the animation and the stills.
     width: core width in CSS pixels      glow: brightness, 0 to 1
     tone:  0 = teal, 1 = pale cyan-white
   ------------------------------------------------------------------------ */

export const COLOURS = {
  teal: '#2FD3C9',
  pale: '#D5FFF8',
  hot: '#FF58D0',
};

export const LINE_STYLES = {
  outline: { width: 1.5, glow: 1.0, tone: 0.15 },
  bone: { width: 1.0, glow: 0.36, tone: 0 },
  muscle: { width: 0.9, glow: 0.3, tone: 0 },
  nerve: { width: 1.15, glow: 0.85, tone: 0.6 },
  twig: { width: 0.9, glow: 0.55, tone: 0.6 },
  membrane: { width: 1.15, glow: 0.5, tone: 0.05 },
  nucleus: { width: 0.9, glow: 0.42, tone: 0.1 },
  sheath: { width: 0.9, glow: 0.3, tone: 0.2 },
  axon: { width: 1.3, glow: 0.95, tone: 0.65 },
  terminal: { width: 1.1, glow: 0.9, tone: 0.65 },
  bouton: { width: 1.1, glow: 1.0, tone: 0.8 },
  soma: { width: 1.35, glow: 0.72, tone: 0.22 },
  dendrite: { width: 1.05, glow: 0.5, tone: 0.3 },
  spike: { width: 2.4, glow: 1, tone: 0, colour: '#FF58D0' },
  post: { width: 1.05, glow: 0.4, tone: 0.12 },
  envelope: { width: 1.35, glow: 0.65, tone: 0.18 },
  chromatin: { width: 0.85, glow: 0.4, tone: 0.32 },
  pore: { width: 1.0, glow: 0.55, tone: 0.5 },
  nucleolus: { width: 1.15, glow: 0.6, tone: 0.25 },
  helix: { width: 1.3, glow: 0.9, tone: 0.55 },
  rung: { width: 0.75, glow: 0.4, tone: 0.12 },
};

export const LEVEL_BUILDERS = {
  hand: buildHand,
  fibres: buildFibres,
  neuron: buildNeuron,
  nucleus: buildNucleus,
  dna: buildDNA,
};
