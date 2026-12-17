/**
 * Vercel Serverless 入口：/api/* 全部交给 Express 应用处理
 * 与参考项目 task-manager 的 api/[...slug].js 保持一致
 */
module.exports = require('../app');
