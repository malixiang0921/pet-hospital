/**
 * Vercel 构建步骤：把 public/ 静态资源复制到 dist/，作为静态输出目录
 * 与参考项目（Vite 构建到 dist）保持一致的部署结构
 */
const fs = require('fs');
const path = require('path');

const src = path.join(__dirname, '..', 'public');
const out = path.join(__dirname, '..', 'dist');

fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(src, out, { recursive: true });
console.log(`[build] 已复制静态资源：${src} → ${out}`);
