/**
 * db.js —— 极简数据层（本地 JSON 文件 / 云端 KV 双模式）
 *
 * 1) 本地：data/db.json，写入采用「串行队列 + 临时文件原子替换」
 * 2) 云端（Vercel 等只读文件系统）：自动退回 os.tmpdir()；
 *    若配置了 Upstash / Vercel KV 的 REST 环境变量，则走 KV 持久化：
 *    KV_REST_API_URL + KV_REST_API_TOKEN（或 UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN）
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const EMPTY = { meta: { petSeq: 0 }, users: [], pets: [], appointments: [] };

const REDIS_URL = (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '').replace(/\/+$/, '');
const REDIS_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
const USE_KV = Boolean(REDIS_URL && REDIS_TOKEN);
const KEY = process.env.STORE_KEY || 'pet-hospital:db';

const clone = (v) => JSON.parse(JSON.stringify(v));

let cache = null; // 仅文件模式使用
let chain = Promise.resolve(); // 写入串行队列
let FILE = null;
let TMP = null;
let STORE_KIND = 'file';

/** 依次尝试：自定义目录 → 项目 data 目录 → 系统临时目录 */
function resolveFile() {
  if (FILE) return FILE;
  const candidates = [
    process.env.DATA_DIR,
    path.join(__dirname, 'data'),
    path.join(os.tmpdir(), 'pet-hospital-data')
  ].filter(Boolean);

  for (const dir of candidates) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      const probe = path.join(dir, '.write-probe');
      fs.writeFileSync(probe, '1');
      fs.unlinkSync(probe);
      FILE = path.join(dir, 'db.json');
      TMP = path.join(dir, 'db.tmp.json');
      STORE_KIND = dir === candidates[0] || dir === path.join(__dirname, 'data') ? 'file' : 'tmp';
      return FILE;
    } catch {
      /* 只读目录，继续试下一个 */
    }
  }
  throw new Error('找不到可写的数据目录');
}

function normalize(parsed) {
  return { ...EMPTY, ...parsed, meta: { ...EMPTY.meta, ...(parsed.meta || {}) } };
}

async function kvGet() {
  const r = await fetch(`${REDIS_URL}/get/${encodeURIComponent(KEY)}`, {
    headers: { Authorization: `Bearer ${REDIS_TOKEN}` }
  });
  if (!r.ok) throw new Error(`KV GET ${r.status}`);
  const j = await r.json();
  if (!j || j.result === null || j.result === undefined) return null;
  return typeof j.result === 'string' ? JSON.parse(j.result) : j.result;
}

async function kvSet(state) {
  const r = await fetch(`${REDIS_URL}/set/${encodeURIComponent(KEY)}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${REDIS_TOKEN}` },
    body: JSON.stringify(state)
  });
  if (!r.ok) throw new Error(`KV SET ${r.status}`);
}

/** 读取（异步）：KV 模式每次取最新，文件模式读内存缓存 */
async function load() {
  if (USE_KV) {
    try {
      const remote = await kvGet();
      return normalize(remote || clone(EMPTY));
    } catch (err) {
      console.error('[db] KV 读取失败，降级为内存：', err.message);
    }
  }

  if (cache) return cache;

  const file = resolveFile();
  if (fs.existsSync(file)) {
    try {
      cache = normalize(JSON.parse(fs.readFileSync(file, 'utf8')));
    } catch (err) {
      console.error('[db] 数据文件解析失败，已重置：', err.message);
      cache = clone(EMPTY);
    }
  } else {
    cache = clone(EMPTY);
  }
  return cache;
}

async function persist(state) {
  if (USE_KV) {
    await kvSet(state);
    return;
  }
  const file = resolveFile();
  const snapshot = JSON.stringify(state, null, 2);
  fs.writeFileSync(TMP, snapshot, 'utf8');
  fs.renameSync(TMP, file);
  cache = state;
}

/** 修改数据：fn 内直接改集合，结束后落盘 */
function update(fn) {
  const run = async () => {
    const state = await load();
    const result = fn(state);
    await persist(state);
    return result;
  };
  chain = chain.then(run, run);
  return chain;
}

function id(prefix) {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/** 生成递增档案号：PET0001、PET0002…（全局序号，删除不回收） */
function nextPetNo(state) {
  state.meta.petSeq = (state.meta.petSeq || 0) + 1;
  return `PET${String(state.meta.petSeq).padStart(4, '0')}`;
}

function info() {
  return {
    driver: USE_KV ? 'kv' : STORE_KIND,
    key: USE_KV ? KEY : null,
    dataFile: USE_KV ? null : FILE || resolveFile()
  };
}

module.exports = { load, update, persist, id, nextPetNo, info, EMPTY };
