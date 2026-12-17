/**
 * server.js —— 本地 / 容器启动入口（Docker、Render、pm2 都用它）
 * 注意：监听逻辑必须留在这里，不能写进 app.js，
 * 否则在 Serverless 环境（Vercel）被当作主模块加载时会 hang 住
 */
const app = require('./app');
const db = require('./db');

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  const store = db.info();
  console.log(`🐾 宠物就诊预约系统已启动：http://localhost:${PORT}`);
  console.log(`   鉴权方式：Bearer token（HMAC-SHA256 签名，7 天有效）`);
  console.log(`   数据存储：${store.driver}${store.dataFile ? ' → ' + store.dataFile : ' → ' + store.key}`);
});
