/* app.js —— 宠物档案 / 预约挂号 / 我的预约（Bearer token + 数据隔离） */
const $ = (id) => document.getElementById(id);

const TOKEN_KEY = 'pet_token';
const USER_KEY = 'pet_user';
const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const SPECIES_CHAR = { 犬: '犬', 猫: '猫', 兔: '兔', 仓鼠: '鼠', 鸟: '鸟', 爬宠: '爬', 其他: '宠' };

const state = {
  user: null,
  pets: [],
  departments: [],
  date: '',
  selection: { petId: '', departmentId: '', doctorId: '', time: '' },
  editingPetId: null,
  gender: '',
  pickAfterSave: false
};

/* ------------------------------ 基础工具 ------------------------------ */

function toast(msg, isError = true) {
  const el = $('toast');
  el.textContent = msg;
  el.className = 'show' + (isError ? ' error' : '');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (el.className = ''), 2600);
}

function clearLocalAuth() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

function openLoginModal(message = '登录状态已失效，请重新登录') {
  $('loginSub').textContent = message;
  $('loginModal').classList.add('show');
  setTimeout(() => $('loginPhone').focus(), 80);
}

/** 统一请求：带 Bearer token；401 清本地登录态并弹登录框 */
async function api(path, options = {}) {
  const token = localStorage.getItem(TOKEN_KEY);
  const res = await fetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {})
    }
  });
  const body = await res.json().catch(() => ({}));

  if (res.status === 401) {
    clearLocalAuth();
    openLoginModal('登录状态已失效，请重新登录');
    throw new Error(body.message || '登录状态已失效');
  }
  if (!res.ok || body.success === false) {
    const err = new Error(body.message || '请求失败，请稍后重试');
    err.status = res.status;
    throw err;
  }
  return body.data;
}

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const ymd = (d) => {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

/* ------------------------------ 初始化 ------------------------------ */

async function init() {
  if (!localStorage.getItem(TOKEN_KEY)) {
    openLoginModal('登录后即可管理宠物档案与预约');
    renderPets();
    renderDates();
    return;
  }
  try {
    const me = await api('/api/auth/me');
    state.user = me.user;
    renderUser();
    await loadPets();
    await loadDepartments();
    renderDates();
    await loadAppointments();
  } catch (err) {
    if (err.status !== 401) toast(err.message);
  }
}

function renderUser() {
  const u = state.user;
  if (!u) return;
  const display = u.name || '铲屎官';
  $('userName').textContent = display;
  $('userName').classList.add('user-name');
  $('userPhone').textContent = u.phone.replace(/(\d{3})\d{4}(\d{4})/, '$1****$2');
  $('avatar').textContent = display.slice(0, 1);
}

/* ------------------------------ 宠物档案 ------------------------------ */

async function loadPets() {
  const data = await api('/api/pets');
  state.pets = data.pets;
  renderPets();
  renderPetPicker();
  renderSummary();
}

function renderPets() {
  const grid = $('petGrid');
  if (!state.pets.length) {
    grid.innerHTML = `
      <div class="empty" style="grid-column: 1 / -1;">
        <div class="big"><svg class="icon"><use href="#i-paw" /></svg></div>
        还没有宠物档案<br />先给毛孩子建一份，预约时就能一键选择
      </div>
      <button class="add-card" id="addCardBtn"><div><span class="plus">＋</span>新建宠物档案</div></button>`;
  } else {
    const cards = state.pets.map((p) => {
      const genderChip =
        p.gender && p.gender !== '未知'
          ? `<span class="chip gender">${esc(p.gender)}</span>`
          : '<span class="chip blank">性别未知</span>';
      return `
        <article class="pet-card">
          <div class="pet-top">
            <div class="thumb ${p.species === '猫' ? 'cat' : p.species === '犬' ? 'dog' : 'small'}">${SPECIES_CHAR[p.species] || '宠'}</div>
            <div>
              <div class="pet-name">${esc(p.name)}<span class="pet-no">${esc(p.petNo)}</span></div>
              <div class="pet-sub">${esc(p.species)} · 建档于 ${new Date(p.createdAt).toLocaleDateString('zh-CN')}</div>
            </div>
          </div>
          <div class="pet-meta">
            <span class="chip">${esc(p.breed)}</span>
            <span class="chip">${esc(p.ageText)}</span>
            ${genderChip}
            ${p.weight ? `<span class="chip">${esc(p.weight)} kg</span>` : ''}
            ${p.neutered && p.neutered !== '未知' ? `<span class="chip">${p.neutered === '是' ? '已绝育' : '未绝育'}</span>` : ''}
          </div>
          ${p.note ? `<p class="pet-note">备注：${esc(p.note)}</p>` : ''}
          <div class="pet-actions">
            <button class="btn btn-line" data-edit="${p.id}">编辑档案</button>
            <button class="btn btn-danger-line" data-remove="${p.id}">删除</button>
          </div>
        </article>`;
    });
    cards.push(`<button class="add-card" id="addCardBtn"><div><span class="plus">＋</span>新建宠物档案</div></button>`);
    grid.innerHTML = cards.join('');
  }

  grid.querySelectorAll('[data-edit]').forEach((btn) =>
    btn.addEventListener('click', () => openPetModal(btn.dataset.edit))
  );
  grid.querySelectorAll('[data-remove]').forEach((btn) =>
    btn.addEventListener('click', () => removePet(btn.dataset.remove))
  );
  const addBtn = $('addCardBtn');
  if (addBtn) addBtn.addEventListener('click', () => openPetModal(null));
}

function renderPetPicker() {
  const box = $('petPick');
  if (!state.pets.length) {
    box.innerHTML = '<div class="chip">暂无档案，点右侧「新建宠物档案」现场创建</div>';
    return;
  }
  box.innerHTML = state.pets
    .map(
      (p) => `
      <button class="option ${state.selection.petId === p.id ? 'selected' : ''}" data-pet="${p.id}">
        <div class="t1"><span class="mini-badge">${SPECIES_CHAR[p.species] || '宠'}</span> ${esc(p.name)}</div>
        <div class="t2">${esc(p.breed)} · ${esc(p.ageText)} · ${esc(p.gender)}</div>
        <div class="t3">${esc(p.petNo)}</div>
      </button>`
    )
    .join('');

  box.querySelectorAll('[data-pet]').forEach((btn) =>
    btn.addEventListener('click', () => {
      state.selection.petId = btn.dataset.pet;
      renderPetPicker();
      renderSummary();
    })
  );
}

async function removePet(id) {
  if (!confirm('删除该档案后不可恢复，历史预约单仍会保留宠物信息快照。确定删除？')) return;
  try {
    await api(`/api/pets/${id}`, { method: 'DELETE' });
    if (state.selection.petId === id) state.selection.petId = '';
    toast('档案已删除', false);
    await loadPets();
    await loadAppointments();
  } catch (err) {
    toast(err.message);
  }
}

/* --- 档案弹窗 --- */

function setGender(value) {
  state.gender = value;
  document.querySelectorAll('#genderSeg button').forEach((b) => {
    b.classList.toggle('selected', b.dataset.value === value);
  });
}

function openPetModal(petId = null, fromBooking = false) {
  state.editingPetId = petId;
  state.pickAfterSave = fromBooking;
  const pet = state.pets.find((p) => p.id === petId);

  $('petModalTitle').textContent = pet ? '编辑宠物档案' : '新建宠物档案';
  $('petNoHint').textContent = pet ? `档案号 ${pet.petNo}` : '档案号保存后自动生成（PET0001 起）';

  $('petName').value = pet ? pet.name : '';
  $('petSpecies').value = pet ? pet.species : '';
  $('petBreed').value = pet ? pet.breed : '';
  $('petAgeY').value = pet ? Math.floor(pet.ageMonths / 12) : '';
  $('petAgeM').value = pet ? pet.ageMonths % 12 : '';
  $('petWeight').value = pet && pet.weight !== null ? pet.weight : '';
  $('petNeuter').value = pet && pet.neutered !== '未知' ? pet.neutered : '';
  $('petNote').value = pet ? pet.note || '' : '';
  setGender(pet && pet.gender !== '未知' ? pet.gender : '');

  $('petModal').classList.add('show');
  setTimeout(() => $('petName').focus(), 60);
}

function closePetModal() {
  $('petModal').classList.remove('show');
  state.pickAfterSave = false;
}

async function savePet() {
  const payload = {
    name: $('petName').value.trim(),
    species: $('petSpecies').value,
    breed: $('petBreed').value.trim(),
    ageYears: $('petAgeY').value,
    ageMonths: $('petAgeM').value,
    gender: state.gender,
    weight: $('petWeight').value,
    neutered: $('petNeuter').value,
    note: $('petNote').value.trim()
  };

  if (!payload.name) return toast('请填写宠物昵称');
  if (!payload.species) return toast('请选择宠物类型');
  if (!payload.breed) return toast('请填写宠物品种');
  if (payload.ageYears === '' && payload.ageMonths === '') return toast('请填写宠物年龄');

  const btn = $('savePet');
  btn.disabled = true;
  try {
    if (state.editingPetId) {
      await api(`/api/pets/${state.editingPetId}`, { method: 'PUT', body: JSON.stringify(payload) });
      toast('档案已更新（历史预约单不受影响）', false);
    } else {
      const data = await api('/api/pets', { method: 'POST', body: JSON.stringify(payload) });
      if (state.pickAfterSave) {
        state.selection.petId = data.pet.id;
        toast(`已保存档案 ${data.pet.petNo} 并选中`, false);
      } else {
        toast(`已保存到宠物档案（${data.pet.petNo}）`, false);
      }
    }
    closePetModal();
    await loadPets();
  } catch (err) {
    toast(err.message);
  } finally {
    btn.disabled = false;
  }
}

/* ------------------------------ 预约挂号 ------------------------------ */

async function loadDepartments() {
  const data = await api(`/api/departments?date=${state.date}`);
  state.departments = data.departments;
  state.date = data.date;
  renderDepartments();
}

function renderDates() {
  const row = $('dateRow');
  const today = new Date();
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(today.getTime() + i * 86400000);
    return { value: ymd(d), label: WEEK[d.getDay()], day: `${d.getMonth() + 1}/${d.getDate()}`, isToday: i === 0 };
  });
  if (!state.date) state.date = days[0].value;

  row.innerHTML = days
    .map(
      (d) => `
      <button class="date-chip ${state.date === d.value ? 'selected' : ''}" data-date="${d.value}">
        <div class="d1">${d.isToday ? '今天' : d.label}</div>
        <div class="d2">${d.day}</div>
      </button>`
    )
    .join('');

  row.querySelectorAll('[data-date]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      state.date = btn.dataset.date;
      state.selection.time = '';
      document.querySelectorAll('[data-date]').forEach((b) => b.classList.toggle('selected', b === btn));
      if (state.departments.length) await loadDepartments();
      renderDoctors();
      renderSlots();
      renderSummary();
    })
  );
}

function renderDepartments() {
  const box = $('deptGrid');
  box.innerHTML = state.departments
    .map(
      (d) => `
      <button class="option ${state.selection.departmentId === d.id ? 'selected' : ''}" data-dept="${d.id}">
        <div class="t1"><span class="mini-badge">${esc(d.name.slice(0, 1))}</span> ${esc(d.name)}</div>
        <div class="t2">${esc(d.desc)}</div>
      </button>`
    )
    .join('');

  box.querySelectorAll('[data-dept]').forEach((btn) =>
    btn.addEventListener('click', () => {
      if (state.selection.departmentId !== btn.dataset.dept) {
        state.selection.doctorId = '';
        state.selection.time = '';
      }
      state.selection.departmentId = btn.dataset.dept;
      renderDepartments();
      renderDoctors();
      renderSlots();
      renderSummary();
    })
  );
}

const currentDept = () => state.departments.find((d) => d.id === state.selection.departmentId);
const currentDoctor = () => {
  const dept = currentDept();
  return dept && dept.doctors.find((d) => d.id === state.selection.doctorId);
};

function renderDoctors() {
  const box = $('doctorGrid');
  const dept = currentDept();
  if (!dept) {
    box.innerHTML = '<div class="chip">请先选择科室</div>';
    return;
  }
  box.innerHTML = dept.doctors
    .map(
      (doc) => `
      <button class="option ${state.selection.doctorId === doc.id ? 'selected' : ''}" data-doc="${doc.id}">
        <div class="t1">${esc(doc.name)} <span style="font-weight:400;color:var(--ink-3);font-size:12px;">${esc(doc.title)}</span></div>
        <div class="t2">从业 ${doc.years} 年 · 今日可约 ${doc.slots.filter((s) => s.left > 0).length} 个时段</div>
      </button>`
    )
    .join('');

  box.querySelectorAll('[data-doc]').forEach((btn) =>
    btn.addEventListener('click', () => {
      state.selection.doctorId = btn.dataset.doc;
      state.selection.time = '';
      renderDoctors();
      renderSlots();
      renderSummary();
    })
  );
}

function renderSlots() {
  const box = $('slotGrid');
  const doc = currentDoctor();
  if (!doc) {
    box.innerHTML = '<div class="chip">请先选择医生</div>';
    return;
  }
  box.innerHTML = doc.slots
    .map(
      (s) => `
      <button class="slot ${state.selection.time === s.time ? 'selected' : ''}" data-time="${s.time}" ${s.left === 0 ? 'disabled' : ''}>
        ${s.time}
        <small>${s.left === 0 ? '已约满' : `余 ${s.left} 号`}</small>
      </button>`
    )
    .join('');

  box.querySelectorAll('[data-time]').forEach((btn) =>
    btn.addEventListener('click', () => {
      state.selection.time = btn.dataset.time;
      renderSlots();
      renderSummary();
    })
  );
}

function renderSummary() {
  const pet = state.pets.find((p) => p.id === state.selection.petId);
  const dept = currentDept();
  const doc = currentDoctor();
  const s = state.selection;

  $('sumPet').textContent = pet ? `${pet.petNo} ${pet.name}` : '未选择';
  $('sumDept').textContent = dept ? dept.name : '未选择';
  $('sumDoctor').textContent = doc ? `${doc.name} ${doc.title}` : '未选择';
  $('sumTime').textContent = s.time ? `${state.date} ${s.time}` : '未选择';
  $('sumFee').textContent = dept ? dept.fee : 0;
}

async function submitBooking() {
  const s = state.selection;
  if (!s.departmentId) return toast('请选择就诊科室');
  if (!s.doctorId) return toast('请选择医生');
  if (!s.time) return toast('请选择就诊时段');
  if (!s.petId) return toast('请选择宠物档案，或先新建一份');

  const btn = $('submitBooking');
  btn.disabled = true;
  btn.textContent = '提交中…';
  try {
    const data = await api('/api/appointments', {
      method: 'POST',
      body: JSON.stringify({
        petId: s.petId,
        departmentId: s.departmentId,
        doctorId: s.doctorId,
        date: state.date,
        time: s.time,
        symptom: $('symptom').value.trim()
      })
    });
    toast(`预约成功，取号 ${data.appointment.no}`, false);
    $('symptom').value = '';
    state.selection.time = '';
    await loadDepartments();
    renderDoctors();
    renderSlots();
    renderSummary();
    await loadAppointments();
    switchTab('orders');
  } catch (err) {
    toast(err.message);
    await loadDepartments();
    renderDoctors();
    renderSlots();
  } finally {
    btn.disabled = false;
    btn.textContent = '提交预约';
  }
}

/* ------------------------------ 我的预约 ------------------------------ */

async function loadAppointments() {
  if (!state.user) return;
  const data = await api('/api/appointments');
  renderAppointments(data.appointments);
}

function renderAppointments(list) {
  const box = $('orderList');
  if (!list.length) {
    box.innerHTML = `
      <div class="empty">
        <div class="big"><svg class="icon"><use href="#i-calendar" /></svg></div>
        还没有预约记录，去「预约挂号」为毛孩子约个号吧
      </div>`;
    return;
  }

  box.innerHTML = list
    .map((a) => {
      const d = new Date(`${a.date}T00:00:00`);
      const pet = a.petSnapshot || {};
      const active = a.status === 'booked';
      return `
      <div class="appt">
        <div class="appt-date">
          <div class="m">${d.getMonth() + 1} 月</div>
          <div class="d">${d.getDate()}</div>
          <div class="w">${WEEK[d.getDay()]} ${esc(a.time)}</div>
        </div>
        <div class="appt-main">
          <h4>
            ${esc(a.departmentName)} · ${esc(a.doctorName)}
            <span class="tag ${a.status}">${active ? '待就诊' : '已取消'}</span>
            <small>取号 ${esc(a.no)}</small>
          </h4>
          <div class="appt-info">
            就诊宠物：<b>${esc(pet.name || '—')}${pet.petNo ? `（${esc(pet.petNo)}）` : ''}</b>
            ${pet.breed ? ` · ${esc(pet.breed)} · ${esc(pet.ageText || '')} · ${esc(pet.gender || '未知')}` : ''}<br />
            ${a.symptom ? `症状描述：${esc(a.symptom)}` : '症状描述：无'}
          </div>
        </div>
        <div class="appt-side">
          ${active ? `<button class="btn btn-danger-line" data-cancel="${a.id}">取消预约</button>` : ''}
          <button class="btn btn-line" data-again="${a.id}">再约一次</button>
        </div>
      </div>`;
    })
    .join('');

  box.querySelectorAll('[data-cancel]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      if (!confirm('确定取消该预约？号源将释放给其他患者。')) return;
      try {
        await api(`/api/appointments/${btn.dataset.cancel}/cancel`, { method: 'PATCH' });
        toast('预约已取消', false);
        await loadAppointments();
        await loadDepartments();
        renderDoctors();
        renderSlots();
      } catch (err) {
        toast(err.message);
      }
    })
  );

  box.querySelectorAll('[data-again]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const a = list.find((x) => x.id === btn.dataset.again);
      if (!a) return;
      state.selection.departmentId = a.departmentId;
      state.selection.doctorId = '';
      state.selection.time = '';
      state.selection.petId = state.pets.some((p) => p.id === a.petId) ? a.petId : '';
      renderPetPicker();
      renderDepartments();
      renderDoctors();
      renderSlots();
      renderSummary();
      switchTab('booking');
      toast('已带入上次的科室，请重新选择时段', false);
    })
  );
}

/* ------------------------------ 交互绑定 ------------------------------ */

function switchTab(name) {
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('active', p.id === `panel-${name}`));
}

document.querySelectorAll('.tab').forEach((btn) =>
  btn.addEventListener('click', () => switchTab(btn.dataset.tab))
);

$('addPetTop').addEventListener('click', () => openPetModal(null));
$('addPetInline').addEventListener('click', () => openPetModal(null, true));
$('closePetModal').addEventListener('click', closePetModal);
$('cancelPet').addEventListener('click', closePetModal);
$('savePet').addEventListener('click', savePet);
$('petModal').addEventListener('click', (e) => {
  if (e.target.id === 'petModal') closePetModal();
});
document.querySelectorAll('#genderSeg button').forEach((btn) =>
  btn.addEventListener('click', () => setGender(btn.dataset.value))
);
$('submitBooking').addEventListener('click', submitBooking);
$('refreshOrders').addEventListener('click', loadAppointments);

/* 登录弹窗：token 失效或未登录时使用 */
$('modalLoginBtn').addEventListener('click', async () => {
  const phone = $('loginPhone').value.trim();
  const name = $('loginName').value.trim();
  if (!/^1[3-9]\d{9}$/.test(phone)) return toast('请输入正确的 11 位手机号');

  const btn = $('modalLoginBtn');
  btn.disabled = true;
  btn.textContent = '登录中…';
  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, name })
    });
    const body = await res.json();
    if (!res.ok || !body.success) throw new Error(body.message || '登录失败');

    localStorage.setItem(TOKEN_KEY, body.data.token);
    localStorage.setItem(USER_KEY, JSON.stringify(body.data.user));
    $('loginModal').classList.remove('show');
    $('loginPhone').value = '';
    $('loginName').value = '';
    toast('登录成功', false);
    await init();
  } catch (err) {
    toast(err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = '登录';
  }
});

$('loginPhone').addEventListener('input', (e) => {
  e.target.value = e.target.value.replace(/\D/g, '').slice(0, 11);
});
$('loginPhone').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') $('modalLoginBtn').click();
});

/* 退出 */
$('logoutBtn').addEventListener('click', () => {
  clearLocalAuth();
  state.user = null;
  state.pets = [];
  location.replace('/index.html');
});

init();
