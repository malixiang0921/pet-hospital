/**
 * server.js —— 宠物就诊预约挂号系统（Node.js + Express）
 * 鉴权：手机号免验证码登录，服务端签发 HMAC token，前端用 Authorization: Bearer <token>
 * 数据隔离：宠物档案、预约、取消预约只能操作本人数据，越权 403，token 失效 401
 */
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const SECRET = process.env.AUTH_SECRET || 'pet-clinic-dev-secret-please-change';
const TOKEN_TTL = 7 * 24 * 60 * 60 * 1000; // 7 天
const SLOT_CAPACITY = 3; // 每位医生每时段号源数

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

/* ------------------------------- 常量与工具 ------------------------------- */

const PHONE_RE = /^1[3-9]\d{9}$/;
const SPECIES = ['犬', '猫', '兔', '仓鼠', '鸟', '爬宠', '其他'];
const GENDERS = ['公', '母']; // 留空存「未知」
const NEUTER = ['是', '否', '未知'];

const DEPARTMENTS = [
  {
    id: 'internal', name: '内科', desc: '呕吐腹泻、发热咳嗽、食欲不振等',
    doctors: [
      { id: 'd1', name: '林知远', title: '主治医师', years: 8, slots: ['09:00', '10:00', '14:00', '16:00'] },
      { id: 'd2', name: '周雨桐', title: '副主任医师', years: 12, slots: ['09:30', '11:00', '15:00'] }
    ]
  },
  {
    id: 'surgery', name: '外科', desc: '绝育手术、外伤处理、骨科与软组织',
    doctors: [
      { id: 'd3', name: '陈立川', title: '主任医师', years: 15, slots: ['09:00', '14:30'] },
      { id: 'd4', name: '许言', title: '主治医师', years: 6, slots: ['10:30', '15:30'] }
    ]
  },
  {
    id: 'vaccine', name: '免疫接种', desc: '狂犬疫苗、猫三联、犬四联、驱虫',
    doctors: [
      { id: 'd5', name: '苏梦洁', title: '主治医师', years: 7, slots: ['09:00', '10:00', '11:00', '14:00', '15:00', '16:00'] }
    ]
  },
  {
    id: 'derma', name: '皮肤科', desc: '瘙痒掉毛、真菌螨虫、耳道与过敏',
    doctors: [{ id: 'd6', name: '何嘉言', title: '副主任医师', years: 10, slots: ['09:30', '14:00', '16:30'] }]
  },
  {
    id: 'dental', name: '口腔科', desc: '牙结石、口臭、牙龈炎与洗牙',
    doctors: [{ id: 'd7', name: '赵沐', title: '主治医师', years: 5, slots: ['10:00', '15:00'] }]
  },
  {
    id: 'imaging', name: '影像检查', desc: 'B 超、X 光、CT 与体检套餐',
    doctors: [{ id: 'd8', name: '沈括', title: '影像技师', years: 9, slots: ['09:00', '10:30', '13:30', '15:00'] }]
  }
];

const FEE = { internal: 30, surgery: 50, vaccine: 20, derma: 40, dental: 35, imaging: 60 };

const ok = (res, data = {}) => res.json({ success: true, data });
const fail = (res, message, status = 400) => res.status(status).json({ success: false, message, status });

function todayStr() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/* ------------------------------- token 签发/校验 ------------------------------- */

function signToken(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyToken(token) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const expect = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expect);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!payload.exp || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

/** 必须登录：缺失/伪造/过期 token 一律 401，前端据此清本地登录态并弹登录框 */
async function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const payload = token && verifyToken(token);
  if (!payload) return fail(res, '登录状态已失效，请重新登录', 401);

  const state = await db.load();
  const user = state.users.find((u) => u.id === payload.uid);
  if (!user) return fail(res, '账号不存在，请重新登录', 401);

  req.user = user;
  next();
}

/* ------------------------------- 登录 ------------------------------- */

/** 手机号直接登录；首次登录自动建号，姓名选填 */
app.post('/api/auth/login', async (req, res) => {
  const phone = String(req.body.phone || '').trim();
  const nameInput = String(req.body.name || '').trim();
  if (!PHONE_RE.test(phone)) return fail(res, '请输入正确的 11 位手机号');
  if (nameInput.length > 20) return fail(res, '姓名不超过 20 个字');

  const result = await db.update((state) => {
    let user = state.users.find((u) => u.phone === phone);
    let isNew = false;
    if (!user) {
      isNew = true;
      user = {
        id: db.id('u'),
        phone,
        name: nameInput || '',
        createdAt: new Date().toISOString()
      };
      state.users.push(user);
    } else if (nameInput && !user.name) {
      user.name = nameInput; // 老账号首次补填姓名
    }
    const token = signToken({ uid: user.id, phone: user.phone, exp: Date.now() + TOKEN_TTL });
    return { user, isNew, token };
  });

  ok(res, {
    token: result.token,
    expiresAt: Date.now() + TOKEN_TTL,
    isNew: result.isNew,
    user: result.user
  });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  ok(res, { user: req.user });
});

/* ------------------------------- 宠物档案 ------------------------------- */

/** 年龄转「X 岁 Y 个月」文本，同时保留结构化月数 */
function buildAge(rawYears, rawMonths) {
  const years = Number(rawYears === '' || rawYears === undefined ? NaN : rawYears);
  const months = Number(rawMonths === '' || rawMonths === undefined ? 0 : rawMonths);
  if (Number.isNaN(years) && Number.isNaN(months)) return { error: '请填写宠物年龄' };
  const y = Number.isNaN(years) ? 0 : years;
  if (!Number.isFinite(y) || y < 0 || y > 40) return { error: '宠物年龄（岁）需在 0 ~ 40 之间' };
  if (!Number.isFinite(months) || months < 0 || months > 11) return { error: '月份需在 0 ~ 11 之间' };
  if (y === 0 && months === 0) return { error: '请填写宠物年龄' };
  const ageText = y > 0 && months > 0 ? `${y} 岁 ${months} 个月` : y > 0 ? `${y} 岁` : `${months} 个月`;
  return { ageText, ageMonths: y * 12 + months };
}

function validatePet(body) {
  const errors = [];
  const name = String(body.name || '').trim();
  const species = String(body.species || '').trim();
  const breed = String(body.breed || '').trim();
  const genderRaw = String(body.gender || '').trim();
  const neuterRaw = String(body.neutered || '').trim();
  const weightRaw = body.weight;

  if (!name) errors.push('宠物昵称必填');
  else if (name.length > 12) errors.push('宠物昵称不超过 12 个字');
  if (!SPECIES.includes(species)) errors.push('请选择宠物类型');
  if (!breed) errors.push('宠物品种必填');
  else if (breed.length > 20) errors.push('品种不超过 20 个字');

  const age = buildAge(body.ageYears, body.ageMonths);
  if (age.error) errors.push(age.error);

  // 性别选填：留空存「未知」
  if (genderRaw && !GENDERS.includes(genderRaw)) errors.push('性别选项不合法');

  let weight = null;
  if (weightRaw !== '' && weightRaw !== undefined && weightRaw !== null) {
    weight = Number(weightRaw);
    if (!Number.isFinite(weight) || weight <= 0 || weight > 120) errors.push('体重需在 0 ~ 120 kg 之间');
  }

  if (neuterRaw && !NEUTER.includes(neuterRaw)) errors.push('绝育状态不合法');

  return {
    errors,
    value: {
      name,
      species,
      breed,
      ageText: age.ageText,
      ageMonths: age.ageMonths,
      gender: genderRaw || '未知',
      weight,
      neutered: neuterRaw || '未知',
      note: String(body.note || '').slice(0, 100)
    }
  };
}

const publicPet = (pet) => ({ ...pet });

app.get('/api/pets', requireAuth, async (req, res) => {
  const state = await db.load();
  const pets = state.pets
    .filter((p) => p.userId === req.user.id)
    .sort((a, b) => (a.createdAt > b.createdAt ? -1 : 1));
  ok(res, { pets: pets.map(publicPet) });
});

app.post('/api/pets', requireAuth, async (req, res) => {
  const { errors, value } = validatePet(req.body);
  if (errors.length) return fail(res, errors[0]);

  const pet = await db.update((state) => {
    const created = {
      id: db.id('p'),
      petNo: db.nextPetNo(state),
      userId: req.user.id,
      ...value,
      createdAt: new Date().toISOString()
    };
    state.pets.push(created);
    return created;
  });
  ok(res, { pet });
});

app.put('/api/pets/:id', requireAuth, async (req, res) => {
  const stateBefore = await db.load();
  const existing = stateBefore.pets.find((p) => p.id === req.params.id);
  if (!existing) return fail(res, '宠物档案不存在', 404);
  if (existing.userId !== req.user.id) return fail(res, '无权操作该宠物档案', 403);

  const { errors, value } = validatePet(req.body);
  if (errors.length) return fail(res, errors[0]);

  const pet = await db.update((state) => {
    const target = state.pets.find((p) => p.id === existing.id);
    Object.assign(target, value, { updatedAt: new Date().toISOString() });
    return target;
  });
  ok(res, { pet });
});

/** 删除档案：历史预约单保留（靠快照展示），仅解除关联 */
app.delete('/api/pets/:id', requireAuth, async (req, res) => {
  const stateBefore = await db.load();
  const existing = stateBefore.pets.find((p) => p.id === req.params.id);
  if (!existing) return fail(res, '宠物档案不存在', 404);
  if (existing.userId !== req.user.id) return fail(res, '无权操作该宠物档案', 403);

  await db.update((state) => {
    state.pets = state.pets.filter((p) => p.id !== existing.id);
    state.appointments.forEach((a) => {
      if (a.petId === existing.id) a.petId = null;
    });
  });
  ok(res, {});
});

/* ------------------------------- 预约挂号 ------------------------------- */

app.get('/api/departments', async (req, res) => {
  const date = String(req.query.date || todayStr());
  const { appointments } = await db.load();
  const departments = DEPARTMENTS.map((d) => ({
    ...d,
    fee: FEE[d.id] || 30,
    doctors: d.doctors.map((doc) => ({
      ...doc,
      slots: doc.slots.map((time) => {
        const used = appointments.filter(
          (a) => a.doctorId === doc.id && a.date === date && a.time === time && a.status === 'booked'
        ).length;
        return { time, left: Math.max(0, SLOT_CAPACITY - used) };
      })
    }))
  }));
  ok(res, { date, departments });
});

app.get('/api/appointments', requireAuth, async (req, res) => {
  const state = await db.load();
  const mine = state.appointments
    .filter((a) => a.userId === req.user.id)
    .sort((a, b) => (a.date + a.time < b.date + b.time ? 1 : -1));
  ok(res, { appointments: mine });
});

app.post('/api/appointments', requireAuth, async (req, res) => {
  const { petId, departmentId, doctorId, date, time, symptom } = req.body;

  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return fail(res, '预约日期格式不正确');
  if (date < todayStr()) return fail(res, '不能预约过去的日期');

  const dept = DEPARTMENTS.find((d) => d.id === departmentId);
  if (!dept) return fail(res, '请选择就诊科室');
  const doctor = dept.doctors.find((d) => d.id === doctorId);
  if (!doctor) return fail(res, '请选择出诊医生');
  if (!doctor.slots.includes(time)) return fail(res, '该时段医生不出诊，请重新选择');

  const petState = await db.load();
  const pet = petState.pets.find((p) => p.id === petId);
  if (!pet) return fail(res, '请选择就诊宠物档案');
  if (pet.userId !== req.user.id) return fail(res, '无权使用他人的宠物档案', 403);

  // 预约瞬间固化宠物信息，之后改档案不影响历史单
  const snapshot = {
    petNo: pet.petNo,
    name: pet.name,
    species: pet.species,
    breed: pet.breed,
    ageText: pet.ageText,
    gender: pet.gender
  };

  const created = await db.update((state) => {
    const used = state.appointments.filter(
      (a) => a.doctorId === doctorId && a.date === date && a.time === time && a.status === 'booked'
    ).length;
    if (used >= SLOT_CAPACITY) return { error: '该时段号源已约满，请换一个时段' };

    const dup = state.appointments.find(
      (a) => a.userId === req.user.id && a.petId === petId && a.date === date && a.time === time && a.status === 'booked'
    );
    if (dup) return { error: '该宠物在这个时段已有预约' };

    const appointment = {
      id: db.id('a'),
      no: `GH${date.replace(/-/g, '')}${String(Math.floor(Math.random() * 900) + 100)}`,
      userId: req.user.id,
      petId,
      petSnapshot: snapshot,
      departmentId,
      departmentName: dept.name,
      doctorId,
      doctorName: doctor.name,
      doctorTitle: doctor.title,
      fee: FEE[dept.id] || 30,
      date,
      time,
      symptom: String(symptom || '').slice(0, 100),
      status: 'booked',
      createdAt: new Date().toISOString()
    };
    state.appointments.push(appointment);
    return { appointment };
  });

  if (created.error) return fail(res, created.error);
  ok(res, created);
});

app.patch('/api/appointments/:id/cancel', requireAuth, async (req, res) => {
  const stateBefore = await db.load();
  const existing = stateBefore.appointments.find((a) => a.id === req.params.id);
  if (!existing) return fail(res, '预约不存在', 404);
  if (existing.userId !== req.user.id) return fail(res, '无权操作该预约', 403);
  if (existing.status === 'cancelled') return fail(res, '该预约已取消');

  const appointment = await db.update((state) => {
    const target = state.appointments.find((a) => a.id === existing.id);
    target.status = 'cancelled';
    target.cancelledAt = new Date().toISOString();
    return target;
  });
  ok(res, { appointment });
});

/* ------------------------------- 兜底与启动 ------------------------------- */

app.use('/api', (req, res) => fail(res, '接口不存在', 404));

module.exports = app;

// 本地 / 容器（Docker、Render 等）直接监听；Vercel 由 api/index.js 作为 Serverless 函数调用
if (require.main === module) {
  app.listen(PORT, () => {
    const store = db.info();
    console.log(`🐾 宠物就诊预约系统已启动：http://localhost:${PORT}`);
    console.log(`   鉴权方式：Bearer token（HMAC-SHA256 签名，7 天有效）`);
    console.log(`   数据存储：${store.driver}${store.dataFile ? ' → ' + store.dataFile : ' → ' + store.key}`);
  });
}
