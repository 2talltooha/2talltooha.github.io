/*
  Writes the still pictures for the zoom journey: assets/img/stills/*.svg

    node tools/make-stills.mjs

  The stills are drawn from the same shapes as the animation
  (js/journey/shapes.js), so run this again after changing that file.

  They are what a visitor sees before the animation has loaded, with motion
  switched off, with "reduce motion" set on their device, or on a phone that
  cannot keep up. The glow is faked with a few wide, faint strokes under each
  line, which costs the browser far less than a blur filter.

  Not part of the live site: only the SVG files it writes are.
*/
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COLOURS, LEVEL_BUILDERS, LINE_STYLES, makeRng } from '../js/journey/shapes.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'assets', 'img', 'stills');

// Wide and faint first, thin and bright last.
const GLOW = [
  { times: 13, opacity: 0.03 },
  { times: 6, opacity: 0.075 },
  { times: 2.6, opacity: 0.2 },
  { times: 1, opacity: 1 },
];

const hexToRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const rgbToHex = (rgb) => '#' + rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase();
const toneColour = (tone) => {
  const a = hexToRgb(COLOURS.teal);
  const b = hexToRgb(COLOURS.pale);
  return rgbToHex(a.map((v, i) => v + (b[i] - v) * tone));
};

const round1 = (value) => Math.round(value * 10) / 10;
const num = (value) => {
  let text = String(round1(value));
  if (text.startsWith('0.')) text = text.slice(1);
  else if (text.startsWith('-0.')) text = '-' + text.slice(2);
  return text;
};
const pair = (x, y) => {
  const a = num(x);
  const b = num(y);
  return a + (b.startsWith('-') ? '' : ' ') + b;
};

// Drops points that sit on a nearly straight run (Ramer-Douglas-Peucker).
function simplify(points, tolerance) {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop();
    const a = points[first];
    const b = points[last];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const length = Math.hypot(dx, dy) || 1;
    let worst = 0;
    let index = -1;
    for (let i = first + 1; i < last; i++) {
      const d = Math.abs((points[i][0] - a[0]) * dy - (points[i][1] - a[1]) * dx) / length;
      if (d > worst) {
        worst = d;
        index = i;
      }
    }
    if (worst > tolerance && index > 0) {
      keep[index] = 1;
      stack.push([first, index], [index, last]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

// A closed shape has no ends to hold on to, so split it at the point
// farthest from where it starts and simplify the two halves.
function simplifyClosed(points, tolerance) {
  let far = 0;
  let best = -1;
  points.forEach((point, i) => {
    const d = Math.hypot(point[0] - points[0][0], point[1] - points[0][1]);
    if (d > best) {
      best = d;
      far = i;
    }
  });
  const first = simplify(points.slice(0, far + 1), tolerance);
  const second = simplify(points.slice(far).concat([points[0]]), tolerance);
  return first.concat(second.slice(1, -1));
}

function pathData(points, closed) {
  let d = '';
  let px = 0;
  let py = 0;
  points.forEach((point, i) => {
    const x = round1(point[0]);
    const y = round1(point[1]);
    d += i === 0 ? 'M' + pair(x, y) : 'l' + pair(x - px, y - py);
    px = x;
    py = y;
  });
  return d + (closed ? 'z' : '');
}

function buildStill(level) {
  const { width, height, centre, unit } = level.still;
  const toPixel = (point) => [centre[0] + point[0] * unit, centre[1] - point[1] * unit];
  const inView = (points) => points.some((p) => p[0] > -40 && p[0] < width + 40 && p[1] > -40 && p[1] < height + 40);

  // One path per kind of line: every line of that kind shares a style.
  const kinds = new Map();
  level.lines.forEach((line) => {
    // Lines that the level fades out along their whole length are left out.
    const visible = line.alpha.some((a) => a > 0.02);
    if (!visible) return;
    let pixels = line.points.map(toPixel);
    if (!inView(pixels)) return;
    pixels = line.closed ? simplifyClosed(pixels, 0.22) : simplify(pixels, 0.22);
    if (!kinds.has(line.kind)) kinds.set(line.kind, []);
    kinds.get(line.kind).push(pathData(pixels, line.closed));
  });

  const defs = [];
  const body = [];

  // Colours. With a fade, each colour becomes a gradient that goes clear.
  const paints = new Map();
  const paintFor = (tone) => {
    const colour = toneColour(tone);
    if (!level.fade) return colour;
    if (!paints.has(colour)) {
      const id = 'p' + paints.size;
      const from = toPixel(level.fade.from);
      const to = toPixel(level.fade.to);
      const stops = [[0, 0], [0.25, 0.16], [0.5, 0.5], [0.75, 0.84], [1, 1]]
        .map(([offset, opacity]) => `<stop offset="${offset}" stop-color="${colour}" stop-opacity="${opacity}"/>`)
        .join('');
      defs.push(`<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${num(from[0])}" y1="${num(from[1])}" x2="${num(to[0])}" y2="${num(to[1])}">${stops}</linearGradient>`);
      paints.set(colour, `url(#${id})`);
    }
    return paints.get(colour);
  };

  // Muscle fibres: a faint body with cross stripes, drawn as one wide dashed stroke each.
  if (level.bands.length) {
    const rng = makeRng(5);
    const stripes = [];
    const bodies = [];
    level.bands.forEach((band) => {
      const middle = band.left.map((point, i) => toPixel([(point[0] + band.right[i][0]) / 2, (point[1] + band.right[i][1]) / 2]));
      if (!inView(middle)) return;
      let across = 0;
      band.left.forEach((point, i) => {
        across += Math.hypot(point[0] - band.right[i][0], point[1] - band.right[i][1]);
      });
      const thickness = round1((across / band.left.length) * unit);
      const d = pathData(simplify(middle, 0.25), false);
      bodies.push(`<path d="${d}" stroke-width="${thickness}"/>`);
      stripes.push(`<path d="${d}" stroke-width="${thickness}" stroke-dashoffset="${round1(rng() * 5)}"/>`);
    });
    const colour = toneColour(0);
    body.push(`<g stroke="${colour}" stroke-linecap="butt" opacity=".045">${bodies.join('')}</g>`);
    body.push(`<g stroke="${colour}" stroke-linecap="butt" stroke-dasharray="1.6 3.1" opacity=".16">${stripes.join('')}</g>`);
  }

  // Faint out-of-focus specks, like dust in a microscope image.
  const dustRng = makeRng(level.id.length * 97 + 3);
  const dust = [];
  for (let i = 0; i < 46; i++) {
    const r = 0.8 + dustRng() ** 2 * 5.5;
    const opacity = (0.34 / (1 + r)) * (0.5 + dustRng());
    dust.push(`<circle cx="${round1(dustRng() * width)}" cy="${round1(dustRng() * height)}" r="${round1(r)}" opacity="${opacity.toFixed(2)}"/>`);
  }
  body.push(`<g fill="${toneColour(0.2)}" stroke="none">${dust.join('')}</g>`);

  // Dim kinds first so the bright lines sit on top.
  const order = [...kinds.keys()].sort((a, b) => LINE_STYLES[a].glow - LINE_STYLES[b].glow);
  order.forEach((kind) => {
    const style = LINE_STYLES[kind];
    const id = 'k-' + kind;
    defs.push(`<path id="${id}" d="${kinds.get(kind).join('')}"/>`);
    const paint = paintFor(style.tone);
    const layers = GLOW.map((layer) => {
      const strokeWidth = round1(style.width * layer.times);
      const opacity = Math.min(1, layer.opacity * (layer.times === 1 ? 0.25 + 0.75 * style.glow : style.glow));
      return `<use href="#${id}" stroke-width="${strokeWidth}" opacity="${opacity.toFixed(3)}"/>`;
    });
    body.push(`<g stroke="${paint}">${layers.join('')}</g>`);
  });

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" fill="none" stroke-linecap="round" stroke-linejoin="round">`,
    `<defs>${defs.join('')}</defs>`,
    body.join('\n'),
    '</svg>',
    '',
  ].join('\n');
}

await mkdir(OUT, { recursive: true });
for (const [name, build] of Object.entries(LEVEL_BUILDERS)) {
  const started = Date.now();
  const level = build();
  const svg = buildStill(level);
  const file = join(OUT, `${name}.svg`);
  await writeFile(file, svg, 'utf8');
  console.log(`${file}  ${(svg.length / 1024).toFixed(1)} KB  (${level.lines.length} lines, ${level.bands.length} bands, ${Date.now() - started} ms)`);

  // Where the zoom is aimed, as a share of the picture. The still version of
  // the page needs these two numbers: .still--palm in css/style.css.
  if (name === 'hand') {
    const { width, height, centre, unit } = level.still;
    const x = ((centre[0] + level.target[0] * unit) / width) * 100;
    const y = ((centre[1] - level.target[1] * unit) / height) * 100;
    console.log(`  for css/style.css:  --palm-x: ${x.toFixed(1)}%;  --palm-y: ${y.toFixed(1)}%;`);
  }
}
