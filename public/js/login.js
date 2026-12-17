/* login.js —— 手机号免验证码登录（token 存 localStorage） */
const $ = (id) => document.getElementById(id);
const phoneEl = $('phone');
const nameEl = $('name');
const loginBtn = $('loginBtn');

const TOKEN_KEY = 'pet_token';
const USER_KEY = 'pet_user';

function toast(msg, isError = true) {
  const el = $('toast');
  el.textContent = msg;
  el.className = 'show' + (isError ? ' error' : '');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (el.className = ''), 2400);
}

/* 已有 token 且仍然有效，直接进入主页 */
(async function autoLogin() {
  const token = localStorage.getItem(TOKEN_KEY);
  if (!token) return;
  try {
    const res = await fetch('/api/auth/me', { headers: { Authorization: `Bearer ${token}` } });
    if (res.ok) location.replace('/app.html');
    else localStorage.removeItem(TOKEN_KEY);
  } catch (err) {
    /* 网络异常时留在登录页 */
  }
})();

async function doLogin() {
  const phone = phoneEl.value.trim();
  const name = nameEl.value.trim();
  if (!/^1[3-9]\d{9}$/.test(phone)) return toast('请输入正确的 11 位手机号');

  loginBtn.disabled = true;
  loginBtn.textContent = '登录中…';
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
    location.replace('/app.html');
  } catch (err) {
    toast(err.message);
    loginBtn.disabled = false;
    loginBtn.textContent = '登录并进入';
  }
}

loginBtn.addEventListener('click', doLogin);
[phoneEl, nameEl].forEach((el) =>
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') doLogin();
  })
);

phoneEl.addEventListener('input', () => {
  phoneEl.value = phoneEl.value.replace(/\D/g, '').slice(0, 11);
});
