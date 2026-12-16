// Gắn khóa mã kích hoạt vào app Electron ngay trước khi đóng gói exe.
// Dùng: node tools/unlockpc/inject-electron.js <thư mục electron> <TenApp> [Tiêu đề]
'use strict';
const fs = require('fs');
const path = require('path');
const [dir, name, title] = process.argv.slice(2);
const pub = String(process.env.PUB || process.env.PUB_DEFAULT || '').replace(/\s/g, '');
const pkgFile = path.join(dir, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
const mainRel = pkg.main || 'main.js';
const mainFile = path.join(dir, mainRel);

let src = fs.readFileSync(path.join(__dirname, 'minhcell-unlock.js'), 'utf8');
if (pub) src = src.replace('__UNLOCKPUB__', pub);
const modRel = path.join(path.dirname(mainRel), 'minhcell-unlock.js').replace(/\\/g, '/');
fs.writeFileSync(path.join(dir, modRel), src);

let m = fs.readFileSync(mainFile, 'utf8');
if (!m.includes('minhcell-unlock.js')) {
  m = `require('./minhcell-unlock.js').install(${JSON.stringify(name)}, ${JSON.stringify(title || name)}); // khóa mã kích hoạt\n` + m;
  fs.writeFileSync(mainFile, m);
}
if (pkg.build && Array.isArray(pkg.build.files) && !pkg.build.files.includes(modRel)) {
  pkg.build.files.push(modRel);
  fs.writeFileSync(pkgFile, JSON.stringify(pkg, null, 2));
}
console.log(pub ? `Kich hoat: BAT (${name})` : `Kich hoat: TAT - chua co khoa (${name})`);
