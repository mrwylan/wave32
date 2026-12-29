import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const rootDir = process.cwd();
const publicDir = path.join(rootDir, 'public');
const svgPath = path.join(publicDir, 'favicon.svg');
const svgRaw = fs.readFileSync(svgPath, 'utf8');

// Optical-size tuned variant for tiny 16x16 / 32x32 browser tabs (bolder strokes for razor legibility)
const svgSmall = svgRaw
  .replace('stroke-width="10.5"', 'stroke-width="15"')
  .replace('stroke-width="9.5"', 'stroke-width="14"')
  .replace('stroke-width="7.2"', 'stroke-width="10.5"')
  .replace('stroke-width="7.2"', 'stroke-width="10.5"')
  .replace('stroke-width="6.8"', 'stroke-width="10"')
  .replace('stroke-width="6.5"', 'stroke-width="9.5"')
  .replaceAll('stroke-width="11"', 'stroke-width="14.5"')
  .replace('stroke-width="10.5"', 'stroke-width="13.5"');

// Apple Touch Icon (180x180): full-bleed opaque gradient (iOS applies its own squircle mask)
const svgApple = svgRaw
  .replace('clip-path="url(#squircleClip)"', '')
  .replaceAll('x="16" y="16" width="480" height="480"', 'x="0" y="0" width="512" height="512"')
  .replace(/<!-- Crisp Squircle Outer Hardware Bezel -->[\s\S]*?<\/svg>/, '</svg>');

const browserCandidates = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
];
const browserExe = browserCandidates.find((p) => fs.existsSync(p));
if (!browserExe) {
  throw new Error('Could not locate msedge.exe or chrome.exe for SVG rasterization.');
}

const port = 9333;
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wave32-icons-'));

const proc = spawn(
  browserExe,
  [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    'about:blank',
  ],
  { stdio: 'ignore' }
);

async function waitForTarget() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      const targets = await res.json();
      const pageTarget = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (pageTarget) return pageTarget.webSocketDebuggerUrl;
    } catch {
      // keep waiting
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Timed out waiting for headless browser DevTools target.');
}

class CdpClient {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
}

function buildMultiResIco(entries) {
  const headerSize = 6 + entries.length * 16;
  const totalSize = headerSize + entries.reduce((sum, e) => sum + e.data.length, 0);
  const ico = Buffer.alloc(totalSize);
  ico.writeUInt16LE(0, 0); // reserved
  ico.writeUInt16LE(1, 2); // type 1 = ICO
  ico.writeUInt16LE(entries.length, 4);

  let dataOffset = headerSize;
  entries.forEach((entry, idx) => {
    const dirOff = 6 + idx * 16;
    ico.writeUInt8(entry.size >= 256 ? 0 : entry.size, dirOff);
    ico.writeUInt8(entry.size >= 256 ? 0 : entry.size, dirOff + 1);
    ico.writeUInt8(0, dirOff + 2);
    ico.writeUInt8(0, dirOff + 3);
    ico.writeUInt16LE(1, dirOff + 4);
    ico.writeUInt16LE(32, dirOff + 6);
    ico.writeUInt32LE(entry.data.length, dirOff + 8);
    ico.writeUInt32LE(dataOffset, dirOff + 12);
    entry.data.copy(ico, dataOffset);
    dataOffset += entry.data.length;
  });
  return ico;
}

try {
  const wsUrl = await waitForTarget();
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', reject);
  });

  const cdp = new CdpClient(ws);
  await cdp.send('Page.enable');

  async function renderPng(svgMarkup, size, omitBackground) {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: size,
      height: size,
      deviceScaleFactor: 1,
      mobile: false,
    });
    if (omitBackground) {
      await cdp.send('Emulation.setDefaultBackgroundColorOverride', {
        color: { r: 0, g: 0, b: 0, a: 0 },
      });
    } else {
      await cdp.send('Emulation.setDefaultBackgroundColorOverride', {
        color: { r: 13, g: 18, b: 27, a: 1 },
      });
    }
    const html = `<!doctype html><html><head><style>
      html,body{margin:0;padding:0;width:${size}px;height:${size}px;overflow:hidden;background:transparent;}
      svg{display:block;width:${size}px;height:${size}px;}
    </style></head><body>${svgMarkup}</body></html>`;
    const dataUrl = `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
    await cdp.send('Page.navigate', { url: dataUrl });
    await new Promise((r) => setTimeout(r, 120));
    const shot = await cdp.send('Page.captureScreenshot', {
      format: 'png',
      clip: { x: 0, y: 0, width: size, height: size, scale: 1 },
      fromSurface: true,
    });
    return Buffer.from(shot.data, 'base64');
  }

  const targets = [
    { file: 'icon-512x512.png', size: 512, svg: svgRaw, transparent: true },
    { file: 'icon-192x192.png', size: 192, svg: svgRaw, transparent: true },
    { file: 'apple-touch-icon.png', size: 180, svg: svgApple, transparent: false },
    { file: 'favicon-48x48.png', size: 48, svg: svgRaw, transparent: true },
    { file: 'favicon-32x32.png', size: 32, svg: svgSmall, transparent: true },
    { file: 'favicon-16x16.png', size: 16, svg: svgSmall, transparent: true },
  ];

  const buffers = {};
  for (const t of targets) {
    const buf = await renderPng(t.svg, t.size, t.transparent);
    fs.writeFileSync(path.join(publicDir, t.file), buf);
    buffers[t.size] = buf;
    console.log(`Generated public/${t.file} (${t.size}x${t.size}, ${buf.length} bytes)`);
  }

  const icoBuf = buildMultiResIco([
    { size: 16, data: buffers[16] },
    { size: 32, data: buffers[32] },
    { size: 48, data: buffers[48] },
  ]);
  fs.writeFileSync(path.join(publicDir, 'favicon.ico'), icoBuf);
  console.log(`Generated public/favicon.ico (16/32/48px multi-res, ${icoBuf.length} bytes)`);

  // Also save a QA contact sheet in scratch if requested via env
  const sheetOut = process.env.FAVICON_SHEET_OUT;
  if (sheetOut) {
    const b64 = (sz) => `data:image/png;base64,${buffers[sz].toString('base64')}`;
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1080,
      height: 420,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await cdp.send('Emulation.setDefaultBackgroundColorOverride', {
      color: { r: 12, g: 16, b: 23, a: 1 },
    });
    const sheetHtml = `<!doctype html><html><head><style>
      body{margin:0;padding:28px;background:#0c1017;color:#dbe5f4;font-family:system-ui,sans-serif;display:flex;align-items:flex-end;gap:26px;}
      .card{display:flex;flex-direction:column;align-items:center;gap:8px;}
      .label{font-size:12px;color:#8da0be;font-family:monospace;}
      .tab{display:flex;align-items:center;gap:8px;padding:9px 14px;background:#1d222c;border:1px solid #313a4c;border-radius:8px;font-size:12px;color:#eef2f8;}
    </style></head><body>
      <div class="card"><img src="${b64(512)}" width="300" height="300"/><div class="label">512×512</div></div>
      <div class="card"><img src="${b64(192)}" width="192" height="192"/><div class="label">192×192</div></div>
      <div class="card"><img src="${b64(180)}" width="180" height="180" style="border-radius:38px"/><div class="label">180×180 Apple</div></div>
      <div style="display:flex;flex-direction:column;gap:22px;align-items:flex-start;">
        <div style="display:flex;gap:22px;align-items:flex-end;">
          <div class="card"><img src="${b64(48)}" width="48" height="48"/><div class="label">48px</div></div>
          <div class="card"><img src="${b64(32)}" width="32" height="32"/><div class="label">32px</div></div>
          <div class="card"><img src="${b64(16)}" width="16" height="16"/><div class="label">16px</div></div>
        </div>
        <div class="tab"><img src="${b64(16)}" width="16" height="16"/><span>Wave32 — Unofficial Wavetable Editor</span></div>
      </div>
    </body></html>`;
    await cdp.send('Page.navigate', {
      url: `data:text/html;charset=utf-8,${encodeURIComponent(sheetHtml)}`,
    });
    await new Promise((r) => setTimeout(r, 120));
    const sheet = await cdp.send('Page.captureScreenshot', { format: 'png' });
    fs.mkdirSync(path.dirname(sheetOut), { recursive: true });
    fs.writeFileSync(sheetOut, Buffer.from(sheet.data, 'base64'));
    console.log(`Saved QA sheet to ${sheetOut}`);
  }

  ws.close();
} finally {
  proc.kill();
  try {
    fs.rmSync(userDataDir, { recursive: true, force: true });
  } catch {
    // ignore cleanup lock
  }
}
