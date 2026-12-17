/**
 * Vercel Serverless 入口：把 Express app 交给 Vercel 的 Node 运行时
 * 本地开发仍走 `npm start`（server.js 自己 listen）
 */
module.exports = require('../server');
