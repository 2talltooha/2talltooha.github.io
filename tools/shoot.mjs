/*
  Headless screenshots of the site at set scroll positions.

  Used to check the zoom animation without clicking through it by hand. It
  starts Edge (or Chrome) with no window, opens the page, scrolls to each
  position, waits for the picture to settle and saves a PNG. Console errors
  from the page are printed, which is how shader mistakes show up.

    node tools/serve.mjs                       (in another terminal)
    node tools/shoot.mjs --scroll 0,1vh,2vh
    node tools/shoot.mjs --size 390x844 --mobile --dpr 3 --scroll 0,1vh
    node tools/shoot.mjs --reduced --scroll 0,2vh
    node tools/shoot.mjs --scroll 0,1.5vh --fps

  Options
    --url <address>     default http://127.0.0.1:8770/
    --out <folder>      default: a "portfolio-shots" folder in the temp directory
    --name <prefix>     file name prefix, default "shot"
    --size <WxH>        viewport in CSS pixels, default 1440x900
    --dpr <number>      device pixel ratio, default 1
    --mobile            emulate a touch device
    --reduced           emulate prefers-reduced-motion
    --scroll <list>     positions: pixels (800), screens (1.5vh) or share of the page (40%)
    --settle <ms>       wait after each scroll, default 1400
    --wait <ms>         how long to wait for the page to report its animation state, default 20000
    --fps               measure frame times at each position
    --eval <js>         run a snippet after the page is ready

  Not part of the live site.
*/
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BROWSERS = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
];

function readArgs(argv) {
  const options = {
    url: 'http://127.0.0.1:8770/',
    out: join(tmpdir(), 'portfolio-shots'),
    name: 'shot',
    size: '1440x900',
    dpr: 1,
    mobile: false,
    reduced: false,
    scroll: '0',
    settle: 1400,
    wait: 20000,
    fps: false,
    eval: '',
  };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i].replace(/^--/, '');
    if (!(key in options)) throw new Error(`Unknown option: ${argv[i]}`);
    if (typeof options[key] === 'boolean') options[key] = true;
    else options[key] = argv[++i];
  }
  options.dpr = Number(options.dpr) || 1;
  options.settle = Number(options.settle) || 0;
  options.wait = Number(options.wait) || 0;
  const [width, height] = String(options.size).split('x').map(Number);
  options.width = width;
  options.height = height;
  return options;
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function waitFor(check, timeout, step = 150) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const value = await check().catch(() => null);
    if (value) return value;
    await sleep(step);
  }
  return null;
}

class Session {
  constructor(socket) {
    this.socket = socket;
    this.nextId = 1;
    this.pending = new Map();
    this.handlers = new Map();
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) reject(new Error(message.error.message));
        else resolve(message.result);
      } else if (message.method && this.handlers.has(message.method)) {
        this.handlers.get(message.method)(message.params);
      }
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    this.socket.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }

  on(method, handler) {
    this.handlers.set(method, handler);
  }

  async evaluate(expression, awaitPromise = false) {
    const result = await this.send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true });
    if (result.exceptionDetails) {
      const detail = result.exceptionDetails;
      throw new Error((detail.exception && detail.exception.description) || detail.text);
    }
    return result.result.value;
  }
}

function scrollExpression(position) {
  const text = String(position).trim();
  if (text.endsWith('vh')) return `window.innerHeight * ${parseFloat(text)}`;
  if (text.endsWith('%')) {
    return `(document.documentElement.scrollHeight - window.innerHeight) * ${parseFloat(text) / 100}`;
  }
  return String(parseFloat(text) || 0);
}

const FRAME_PROBE = `new Promise((resolve) => {
  const gaps = [];
  let last = performance.now();
  function tick(now) {
    gaps.push(now - last);
    last = now;
    if (gaps.length < 150) requestAnimationFrame(tick);
    else {
      const sorted = gaps.slice(5).sort((a, b) => a - b);
      const mean = sorted.reduce((sum, gap) => sum + gap, 0) / sorted.length;
      resolve(JSON.stringify({
        meanMs: +mean.toFixed(2),
        p95Ms: +sorted[Math.floor(sorted.length * 0.95)].toFixed(2),
        worstMs: +sorted[sorted.length - 1].toFixed(2),
        fps: +(1000 / mean).toFixed(1),
      }));
    }
  }
  requestAnimationFrame(tick);
})`;

async function main() {
  const options = readArgs(process.argv.slice(2));
  const browserPath = BROWSERS.find((path) => existsSync(path));
  if (!browserPath) throw new Error('No Edge or Chrome found.');

  await mkdir(options.out, { recursive: true });
  const profile = await mkdtemp(join(tmpdir(), 'portfolio-shoot-'));
  const debugPort = 9300 + Math.floor(Math.random() * 500);

  const browser = spawn(browserPath, [
    '--headless=new',
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${profile}`,
    `--window-size=${options.width},${options.height}`,
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--mute-audio',
    'about:blank',
  ], { stdio: 'ignore' });

  const messages = [];
  let session = null;
  try {
    const target = await waitFor(async () => {
      const list = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
      return list.find((item) => item.type === 'page');
    }, 15000);
    if (!target) throw new Error('The browser did not start.');

    const socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true });
      socket.addEventListener('error', () => reject(new Error('Could not connect to the browser.')), { once: true });
    });
    session = new Session(socket);

    session.on('Runtime.consoleAPICalled', (params) => {
      const text = params.args.map((arg) => (arg.value !== undefined ? String(arg.value) : arg.description || arg.type)).join(' ');
      messages.push(`[console.${params.type}] ${text}`);
    });
    session.on('Runtime.exceptionThrown', (params) => {
      const detail = params.exceptionDetails;
      messages.push(`[exception] ${(detail.exception && detail.exception.description) || detail.text}`);
    });
    session.on('Log.entryAdded', (params) => {
      const entry = params.entry;
      if (entry.level === 'error' || entry.level === 'warning') {
        messages.push(`[${entry.level}] ${entry.text}${entry.url ? ' (' + entry.url + ')' : ''}`);
      }
    });

    await session.send('Page.enable');
    await session.send('Runtime.enable');
    await session.send('Log.enable');
    await session.send('Emulation.setDeviceMetricsOverride', {
      width: options.width,
      height: options.height,
      deviceScaleFactor: options.dpr,
      mobile: options.mobile,
    });
    if (options.mobile) {
      await session.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    }
    if (options.reduced) {
      await session.send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
      });
    }

    await session.send('Page.navigate', { url: options.url });
    await waitFor(() => session.evaluate('document.readyState === "complete"'), 20000);

    const state = await waitFor(async () => {
      const value = await session.evaluate('document.documentElement.getAttribute("data-journey") || ""');
      return value === 'on' || value === 'still' ? value : null;
    }, options.wait);
    console.log(`journey: ${state || 'no state reported'}`);
    if (state === 'on') await sleep(1200);

    if (options.eval) {
      const value = await session.evaluate(options.eval, true);
      if (value !== undefined) console.log(`eval: ${typeof value === 'string' ? value : JSON.stringify(value)}`);
    }

    const positions = String(options.scroll).split(',').filter((item) => item.trim() !== '');
    for (let index = 0; index < positions.length; index++) {
      const top = await session.evaluate(
        `(() => { const y = Math.round(${scrollExpression(positions[index])}); window.scrollTo({ top: y, behavior: 'instant' }); return window.scrollY; })()`,
      );
      await sleep(options.settle);
      const shot = await session.send('Page.captureScreenshot', { format: 'png' });
      const file = join(options.out, `${options.name}-${String(index + 1).padStart(2, '0')}.png`);
      await writeFile(file, Buffer.from(shot.data, 'base64'));
      const zoom = await session.evaluate("document.getElementById('stage') ? (document.getElementById('stage').dataset.zoom || '') : ''");
      const mag = await session.evaluate("document.getElementById('stage') ? (document.getElementById('stage').dataset.mag || '') : ''");
      let line = `${file}  scrollY=${Math.round(top)}`;
      if (zoom) line += `  zoom=${zoom}`;
      if (mag) line += `  mag=${mag}`;
      if (options.fps) line += `  frames=${await session.evaluate(FRAME_PROBE, true)}`;
      console.log(line);
    }
  } finally {
    if (messages.length) {
      console.log('--- page messages ---');
      [...new Set(messages)].slice(0, 60).forEach((message) => console.log(message));
    }
    try {
      if (session) await Promise.race([session.send('Browser.close'), sleep(1500)]);
    } catch { /* already closed */ }
    browser.kill();
    await sleep(400);
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch(() => {});
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
