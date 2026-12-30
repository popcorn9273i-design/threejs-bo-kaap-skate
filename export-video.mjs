import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import os from 'node:os';
import { spawn } from 'node:child_process';

const ROOT_DIR = import.meta.dirname;
const FRAMES_DIR = path.join(ROOT_DIR, 'frames');
const CHROME_PATH = '/home/hatch/workspace/antigravity/browsers/chrome/linux-159.0.8154.112/chrome-linux64/chrome';

const TOTAL_FRAMES = 480;
const FPS = 30;
// Start directly at 1280x720: prior 1600x900 timing exceeded the 45-min projection
// before the checkpointed run was interrupted at frame 38.
const TARGET_WIDTH = 1280;
const TARGET_HEIGHT = 720;

function isValidFramePng(filePath, expectedWidth, expectedHeight) {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size < 10240) return false;
    const fd = fs.openSync(filePath, 'r');
    try {
      const hdr = Buffer.allocUnsafe(24);
      const tail = Buffer.allocUnsafe(12);
      if (fs.readSync(fd, hdr, 0, 24, 0) !== 24) return false;
      if (fs.readSync(fd, tail, 0, 12, stat.size - 12) !== 12) return false;
      const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      if (!hdr.subarray(0, 8).equals(pngSig)) return false;
      const w = hdr.readUInt32BE(16);
      const h = hdr.readUInt32BE(20);
      if (w !== expectedWidth || h !== expectedHeight) return false;
      if (tail.subarray(4, 8).toString('ascii') !== 'IEND') return false;
      return true;
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.hdr': 'application/octet-stream',
  '.svg': 'image/svg+xml'
};

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
    srv.on('error', reject);
  });
}

function startStaticServer(rootDir) {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    const relPath = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
    const filePath = path.resolve(rootDir, relPath);
    if (!filePath.startsWith(path.resolve(rootDir))) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    fs.stat(filePath, (err, stat) => {
      if (err || !stat.isFile()) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Content-Length': stat.size,
        'Cache-Control': 'no-store'
      });
      fs.createReadStream(filePath).pipe(res);
    });
  });

  return new Promise((resolve, reject) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, port: server.address().port });
    });
    server.on('error', reject);
  });
}

async function waitForCdpTarget(cdpPort, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
      if (res.ok) {
        const targets = await res.json();
        const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (page) return page;
      }
    } catch {
      // Chrome still starting up
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for CDP target on port ${cdpPort}`);
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 0;
    this.pending = new Map();
    this.errors = [];
  }

  async connect() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', (e) => reject(e.error || new Error('WebSocket error')), { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) {
          reject(new Error(`CDP ${msg.error.code}: ${msg.error.message}`));
        } else {
          resolve(msg.result);
        }
        return;
      }
      if (msg.method === 'Runtime.exceptionThrown') {
        const d = msg.params?.exceptionDetails;
        this.errors.push(`Runtime.exceptionThrown: ${d?.text || ''} ${d?.exception?.description || ''}`.trim());
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
        const args = (msg.params.args || []).map((a) => a.value ?? a.description ?? JSON.stringify(a)).join(' ');
        this.errors.push(`console.error: ${args}`);
      } else if (msg.method === 'Network.loadingFailed') {
        this.errors.push(`Network.loadingFailed: ${msg.params?.errorText || ''} (${msg.params?.type || ''})`);
      }
    });
  }

  send(method, params = {}) {
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression, awaitPromise = false) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise,
      returnByValue: true
    });
    if (res.exceptionDetails) {
      throw new Error(`Page eval exception: ${res.exceptionDetails.text} ${res.exceptionDetails.exception?.description || ''}`);
    }
    return res.result?.value;
  }

  close() {
    try {
      this.ws.close();
    } catch {
      // ignore
    }
  }
}

async function setViewport(cdp, width, height) {
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false
  });
  await cdp.evaluate('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))', true);
}

async function captureSingleFrame(cdp, frameIndex) {
  const t = frameIndex / FPS;
  // __setTime(t) synchronously executes updateSceneAtTime(t) + composer.render(),
  // then double rAF ensures the WebGL drawing buffer is presented to the compositor.
  await cdp.evaluate(
    `(() => {
      window.__setTime(${t});
      return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    })()`,
    true
  );

  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  const outPath = path.join(FRAMES_DIR, `frame-${String(frameIndex).padStart(4, '0')}.png`);
  const tmpPath = `${outPath}.tmp`;
  fs.writeFileSync(tmpPath, Buffer.from(data, 'base64'));
  fs.renameSync(tmpPath, outPath);
}

async function main() {
  fs.mkdirSync(FRAMES_DIR, { recursive: true });
  for (const name of fs.readdirSync(FRAMES_DIR)) {
    if (name.endsWith('.tmp')) fs.unlinkSync(path.join(FRAMES_DIR, name));
  }

  const width = TARGET_WIDTH;
  const height = TARGET_HEIGHT;

  const missingFrames = [];
  for (let i = 0; i < TOTAL_FRAMES; i++) {
    const outPath = path.join(FRAMES_DIR, `frame-${String(i).padStart(4, '0')}.png`);
    if (!isValidFramePng(outPath, width, height)) {
      missingFrames.push(i);
    }
  }
  const skippedCount = TOTAL_FRAMES - missingFrames.length;
  console.log(
    `Checkpoint check at ${width}x${height}: ${skippedCount}/${TOTAL_FRAMES} valid frames present, ` +
    `${missingFrames.length} remaining to render.`
  );
  if (missingFrames.length === 0) {
    console.log('All 480 frames already present and valid. Nothing to render.');
    return;
  }

  const { server, port: httpPort } = await startStaticServer(ROOT_DIR);
  const cdpPort = await getFreePort();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bokaap-chrome-'));

  let chrome = null;
  let cdp = null;
  let cleanedUp = false;

  const cleanup = async () => {
    if (cleanedUp) return;
    cleanedUp = true;
    if (cdp) cdp.close();
    if (chrome && chrome.exitCode === null) {
      chrome.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 400));
      if (chrome.exitCode === null) chrome.kill('SIGKILL');
    }
    server.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  };

  const onSignal = (sig) => {
    console.error(`Received ${sig}; cleaning up Chrome and server...`);
    cleanup().finally(() => process.exit(1));
  };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);

  try {
    const chromeArgs = [
      '--headless',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      `--window-size=${width},${height}`,
      `--user-data-dir=${userDataDir}`,
      `--remote-debugging-port=${cdpPort}`,
      'about:blank'
    ];
    chrome = spawn(CHROME_PATH, chromeArgs, { stdio: ['ignore', 'pipe', 'pipe'] });
    chrome.stderr.on('data', () => {});
    chrome.stdout.on('data', () => {});

    const target = await waitForCdpTarget(cdpPort);
    cdp = new CdpClient(target.webSocketDebuggerUrl);
    await cdp.connect();

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');
    await setViewport(cdp, width, height);

    const url = `http://127.0.0.1:${httpPort}/?hud=0`;
    console.log(`Navigating to ${url} at ${width}x${height}...`);
    await cdp.send('Page.navigate', { url });

    // Poll until assets loaded, first frame rendered, and __setTime exposed
    const readyDeadline = Date.now() + 120000;
    let isReady = false;
    while (Date.now() < readyDeadline) {
      isReady = await cdp.evaluate("Boolean(window.__ready && typeof window.__setTime === 'function')");
      if (isReady) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    if (!isReady) {
      throw new Error('Timed out waiting for window.__ready and window.__setTime');
    }

    // Settle delay after first frame render
    await cdp.evaluate('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))', true);
    await new Promise((r) => setTimeout(r, 300));

    // Verify HUD is hidden
    const hudDisplay = await cdp.evaluate("getComputedStyle(document.getElementById('hud')).display");
    if (hudDisplay !== 'none') {
      throw new Error(`Expected #hud display:none with ?hud=0, got ${hudDisplay}`);
    }

    const renderStartMs = performance.now();
    let renderedThisRun = 0;

    for (const i of missingFrames) {
      await captureSingleFrame(cdp, i);
      renderedThisRun++;
      if ((i + 1) % 30 === 0 || i === missingFrames[missingFrames.length - 1] || renderedThisRun === 1) {
        const elapsedS = (performance.now() - renderStartMs) / 1000;
        const msPerFrame = ((performance.now() - renderStartMs) / renderedThisRun).toFixed(0);
        const remaining = missingFrames.length - renderedThisRun;
        const etaMin = ((remaining * (performance.now() - renderStartMs) / renderedThisRun) / 60000).toFixed(1);
        console.log(
          `Progress: frame ${i + 1}/${TOTAL_FRAMES} ` +
          `(+${renderedThisRun}/${missingFrames.length} this run, ${elapsedS.toFixed(1)}s elapsed, ${msPerFrame} ms/frame, ETA ${etaMin}m)`
        );
      }
      if (cdp.errors.length > 0) {
        throw new Error(`Browser errors detected:\n${cdp.errors.join('\n')}`);
      }
    }

    const totalRenderSec = (performance.now() - renderStartMs) / 1000;
    console.log(
      `Capture complete: ${renderedThisRun} frames rendered (${skippedCount} resumed) at ${width}x${height} in ` +
      `${totalRenderSec.toFixed(2)}s (${(totalRenderSec / renderedThisRun * 1000).toFixed(1)} ms/frame), errors: ${cdp.errors.length}`
    );
  } finally {
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
    await cleanup();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
