// Khóa kích hoạt bằng mã (dùng chung TaoMaKhoa.apk) cho app PC Electron.
// Dòng đầu main.js: require('./minhcell-unlock.js').install('TenApp');
// Chưa kích hoạt / hết hạn: mọi cửa sổ hiện màn hình nhập mã thay cho giao diện app.
'use strict';
const { app, BrowserWindow, clipboard, dialog } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PUBKEY = '__UNLOCKPUB__';
const HOST = 'https://minhcell-unlock.invalid/';
let NAME = 'app';
let TITLE = 'App';

function gateOn() { return PUBKEY.length > 20 && !PUBKEY.startsWith('__'); }

function file() {
  const d = path.join(process.env.APPDATA || app.getPath('appData'), 'MinhcellUnlock');
  try { fs.mkdirSync(d, { recursive: true }); } catch (e) { }
  return path.join(d, NAME + '.json');
}
function load() { try { return JSON.parse(fs.readFileSync(file(), 'utf8')); } catch (e) { return {}; } }
function save(s) { try { fs.writeFileSync(file(), JSON.stringify(s)); } catch (e) { } }
const sha = (t) => crypto.createHash('sha256').update(t, 'utf8').digest('hex');

let mid16 = null;
function machine16() {
  if (mid16) return mid16;
  let v = '';
  try {
    const out = require('child_process').execSync('reg query "HKLM\\SOFTWARE\\Microsoft\\Cryptography" /v MachineGuid /reg:64',
      { windowsHide: true, encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] });
    const m = out.match(/MachineGuid\s+REG_SZ\s+(\S+)/i);
    if (m) v = m[1];
  } catch (e) { }
  if (!v) {
    const s = load();
    v = s.mid || crypto.randomBytes(16).toString('hex');
    if (!s.mid) { s.mid = v; save(s); }
  }
  mid16 = sha('pc|' + v).slice(0, 16).toUpperCase();
  return mid16;
}

function deviceCode() {
  const s = load();
  let iid = s.installId;
  if (!iid || iid.length < 16) { iid = crypto.randomBytes(12).toString('hex').toUpperCase(); s.installId = iid; save(s); }
  const gen = parseInt(s.gen || 0, 10);
  const seed = 'dev2|' + iid + (gen > 0 ? '|' + gen : '');
  return sha(seed).slice(0, 12).toUpperCase() + machine16();
}
const show = (c) => c.match(/.{1,4}/g).join('-');

function now(s) {
  const seen = Number(s.maxSeen || 0);
  const n = Math.max(Date.now(), seen);
  if (n - seen > 30000) { s.maxSeen = n; save(s); }
  return n;
}

let pub = null;
function verify(msg, hex) {
  try {
    if (!pub) {
      const raw = Buffer.from(PUBKEY.replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, ''), 'base64url');
      if (raw.length !== 65 || raw[0] !== 4) return false;
      pub = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') }, format: 'jwk' });
    }
    const sig = Buffer.from(hex, 'hex');
    if (sig.length !== 64) return false;
    return crypto.verify('sha256', Buffer.from(msg, 'utf8'), { key: pub, dsaEncoding: 'ieee-p1363' }, sig);
  } catch (e) { return false; }
}

const cache = {};
function minutes(dev, hx) {
  const k = dev + '|' + hx;
  if (k in cache) return cache[k];
  let m = -1;
  if (hx.length === 128) { if (verify('unlock2|' + dev, hx)) m = 0; }
  else if (hx.length === 136) {
    const mm = parseInt(hx.slice(128), 16);
    if (mm > 0 && verify('unlock3|' + dev + '|' + mm, hx.slice(0, 128))) m = mm;
  }
  return (cache[k] = m);
}

/** -1 vĩnh viễn, 0 chưa kích hoạt/hết hạn, >0 còn lại (ms) */
function remaining() {
  if (!gateOn()) return -1;
  const s = load();
  if (!s.sig) return 0;
  const m = minutes(deviceCode(), s.sig);
  if (m < 0) return 0;
  if (m === 0) return -1;
  const left = Number(s.start || 0) + m * 60000 - now(s);
  if (left > 0) return left;
  const t = load();
  delete t.sig; delete t.start; t.gen = parseInt(t.gen || 0, 10) + 1; t.expired = true;
  save(t);
  return 0;
}
const activated = () => remaining() !== 0;

function tryActivate(text) {
  const hx = String(text || '').toUpperCase().replace(/[^0-9A-F]/g, '');
  const m = minutes(deviceCode(), hx);
  if (m < 0) return null;
  const s = load();
  s.sig = hx; s.start = now(s); s.expired = false;
  save(s);
  return m;
}

function durText(ms) {
  if (ms < 0) return 'Vĩnh viễn';
  const m = Math.floor(ms / 60000), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
  const t = [];
  if (d) t.push(d + ' ngày');
  if (h) t.push(h + ' giờ');
  if (!d) t.push(mm + ' phút');
  return t.join(' ');
}

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function page(msg, ok) {
  const exp = !!load().expired;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(TITLE)} – Kích hoạt</title>
<style>body{font-family:"Segoe UI",Arial,sans-serif;background:#eef2f7;margin:0;display:flex;align-items:center;justify-content:center;min-height:100vh}
.c{background:#fff;border-radius:14px;box-shadow:0 6px 24px rgba(0,0,0,.12);padding:28px 32px;width:520px;max-width:92vw}
h2{margin:0 0 6px}p{color:#555;margin:4px 0 14px}.code{font:600 20px Consolas,monospace;background:#f3f6fa;border:1px solid #d6dde6;border-radius:8px;padding:10px 12px;display:flex;justify-content:space-between;align-items:center;user-select:all}
textarea{width:100%;box-sizing:border-box;height:96px;font:14px Consolas,monospace;border:1px solid #c8d0da;border-radius:8px;padding:8px;margin-top:6px}
button{font-size:15px;padding:9px 18px;border-radius:8px;border:0;cursor:pointer}.p{background:#1565c0;color:#fff}.s{background:#e3e8ef}
.m{min-height:20px;margin:8px 0;color:${ok ? '#2e7d32' : '#c62828'}}.r{display:flex;gap:10px;justify-content:flex-end}</style></head>
<body><div class="c"><h2>${exp ? '⏰ Hết hạn sử dụng' : '🔒 Cần mã mở khóa'}</h2>
<p>${exp ? 'Thời hạn đã hết. Gửi mã máy mới bên dưới cho quản lý để gia hạn.' : 'Gửi mã máy cho quản lý để nhận mã mở khóa.'}</p>
<div class="code"><span>${show(deviceCode())}</span><button class="s" onclick="location.href='${HOST}copy'">Sao chép</button></div>
<p style="margin-top:14px">Nhập mã mở khóa:</p><textarea id="t" autofocus></textarea>
<div class="m">${esc(msg || '')}</div>
<div class="r"><button class="s" onclick="location.href='${HOST}quit'">Thoát</button>
<button class="p" onclick="location.href='${HOST}act?c='+encodeURIComponent(document.getElementById('t').value)">Mở khóa</button></div></div></body></html>`;
}

let origURL = null;
const pending = new WeakMap();
const hooked = new WeakSet();

function showLock(win, msg, ok) {
  return origURL.call(win, 'data:text/html;charset=utf-8,' + encodeURIComponent(page(msg, ok)));
}

function hook(win) {
  if (hooked.has(win)) return;
  hooked.add(win);
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(HOST)) {
      if (!activated()) { e.preventDefault(); }
      return;
    }
    e.preventDefault();
    const u = new URL(url);
    if (u.pathname === '/copy') { clipboard.writeText(deviceCode()); showLock(win, 'Đã sao chép mã máy.', true); }
    else if (u.pathname === '/quit') { app.quit(); }
    else if (u.pathname === '/act') {
      const m = tryActivate(u.searchParams.get('c'));
      if (m === null) { showLock(win, 'Mã không đúng với máy này.'); return; }
      try { dialog.showMessageBox(win, { type: 'info', title: 'Đã kích hoạt', message: 'Kích hoạt thành công. Thời hạn: ' + durText(m === 0 ? -1 : m * 60000) }); } catch (e) { }
      for (const w of BrowserWindow.getAllWindows()) {
        const go = pending.get(w);
        if (go) { pending.delete(w); go(); }
      }
    }
  });
}

function guardLoad(win, loader) {
  if (activated()) return loader();
  hook(win);
  pending.set(win, loader);
  return showLock(win);
}

function install(name, title) {
  NAME = String(name || 'app').replace(/[^0-9A-Za-z]/g, '') || 'app';
  TITLE = title || name || 'App';
  if (!gateOn()) return;
  origURL = BrowserWindow.prototype.loadURL;
  const origFile = BrowserWindow.prototype.loadFile;
  BrowserWindow.prototype.loadURL = function (u, o) {
    return guardLoad(this, () => origURL.call(this, u, o));
  };
  BrowserWindow.prototype.loadFile = function (f, o) {
    return guardLoad(this, () => origFile.call(this, f, o));
  };
  // đang mở mà hết hạn: khóa lại mọi cửa sổ
  setInterval(() => {
    if (activated()) return;
    for (const w of BrowserWindow.getAllWindows()) {
      if (w.isDestroyed() || pending.has(w)) continue;
      const cur = w.webContents.getURL();
      hook(w);
      pending.set(w, () => origURL.call(w, cur));
      showLock(w);
    }
  }, 30000);
}

module.exports = { install, activated, deviceCode, remaining, tryActivate, durText };
