/**
 * db.js —— 极简 JSON 文件数据库
 * 无原生依赖；写入采用「串行队列 + 临时文件原子替换」，避免并发写坏数据。
 */
const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const TMP_FILE = path.join(DATA_DIR, 'db.tmp.json');

const EMPTY = { meta: { petSeq: 0 }, users: [], pets: [], appointments: [] };

let state = null;
let writeChain = Promise.resolve();

function load() {
  if (state) return state;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(DB_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
      state = { ...EMPTY, ...parsed, meta: { ...EMPTY.meta, ...(parsed.meta || {}) } };
    } catch (err) {
      console.error('[db] 数据文件解析失败，已重置：', err.message);
      state = JSON.parse(JSON.stringify(EMPTY));
    }
  } else {
    state = JSON.parse(JSON.stringify(EMPTY));
  }
  return state;
}

function persist() {
  const snapshot = JSON.stringify(load(), null, 2);
  writeChain = writeChain.then(
    () =>
      new Promise((resolve, reject) => {
        try {
          fs.writeFileSync(TMP_FILE, snapshot, 'utf8');
          fs.renameSync(TMP_FILE, DB_FILE);
          resolve();
        } catch (err) {
          reject(err);
        }
      })
  );
  return writeChain;
}

/** 读取（返回引用，只读使用） */
function read() {
  return load();
}

/** 修改数据：fn 内直接改集合，结束后落盘 */
async function update(fn) {
  const result = fn(load());
  await persist();
  return result;
}

function id(prefix) {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/** 生成递增档案号：PET0001、PET0002…（全局序号，删除不回收） */
function nextPetNo(state) {
  state.meta.petSeq = (state.meta.petSeq || 0) + 1;
  return `PET${String(state.meta.petSeq).padStart(4, '0')}`;
}

module.exports = { read, update, persist, id, nextPetNo, DB_FILE };
