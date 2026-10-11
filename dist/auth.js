import { pilotRequest } from './repair-api.js';
import { escapeHTML as esc } from './components.js';

// Passwords and CSRF are transient; no credential localStorage.
export function createAccountUI({ root = globalThis.document, request = pilotRequest, onIdentity, navigate, notify, isBusy = () => false }) {
  let loading = true, busy = false, username = '', error = '', version = 0;
  function loginHTML() {
    if (loading) return '<section class="auth-shell surface" role="status">正在确认登录状态…</section>';
    return `<section class="auth-shell"><div class="auth-heading"><span class="eyebrow">Welcome to SmartCampus</span><h1>校园事务，从这里开始。</h1><p>登录后，继续你的校园日常。</p></div><form id="account-login" class="surface auth-card" aria-busy="${busy}"><h2>登录 SmartCampus</h2><div class="field"><label for="account-username">账号</label><input class="input" id="account-username" name="username" autocomplete="username" required maxlength="40" value="${esc(username)}" aria-describedby="account-login-error"></div><div class="field"><label for="account-password">密码</label><input class="input" id="account-password" name="password" type="password" autocomplete="current-password" required maxlength="128" aria-describedby="account-login-error"></div><p class="field-message" id="account-login-error" role="alert">${esc(error)}</p><button class="btn primary" type="submit" ${busy ? 'disabled' : ''}>${busy ? '正在登录…' : '登录'}</button><p class="auth-caption">本地演示环境 · 非学校官方账户</p></form></section>`;
  }
  async function refresh() {
    const ticket = ++version;
    try {
      const identity = await request('/api/auth/session');
      if (ticket !== version) return;
      loading = false; error = ''; onIdentity(identity);
    } catch (e) {
      if (ticket !== version) return;
      loading = false;
      if (e.status === 401) onIdentity(null);
      else { error = '无法连接账户服务，请恢复连接后重试。'; onIdentity(undefined); }
    }
  }
  root.addEventListener('submit', async event => {
    if (event.target.id !== 'account-login') return;
    event.preventDefault(); if (busy) return;
    const form = event.target, data = Object.fromEntries(new FormData(form));
    username = String(data.username).trim();
    const button = form.querySelector('button[type="submit"]'), message = form.querySelector('[role="alert"]');
    const ticket = ++version;
    busy = true; button.disabled = true; button.textContent = '正在登录…'; message.textContent = '';
    try {
      const identity = await request('/api/auth/login',{body:{username,password:String(data.password)}});
      if (ticket !== version) return;
      error = ''; onIdentity(identity); navigate(identity.role === 'staff' ? 'staff-repair' : 'home'); notify('登录成功。');
    } catch (e) {
      error = e.status === 401 ? '账号或密码不正确' : e.status === 429 ? '登录尝试过多，请稍后重试。' : '暂时无法登录，请检查账号格式或网络后重试。';
      message.textContent = error; form.querySelector('[name="password"]').focus();
    } finally { busy = false; button.disabled = false; button.textContent = '登录'; }
  });
  root.addEventListener('click', async event => {
    const control = event.target.closest('[data-action="account-logout"], [data-action="account-switch"]');
    if (!control || busy) return;
    const switching = control.dataset?.action === 'account-switch';
    if (isBusy()) { notify(switching ? '请等待当前操作完成后再切换账号。' : '请等待当前操作完成后再退出。',true); return; }
    function signedOut() {
      version++; error = '';
      if (switching) username = '';
      onIdentity(null,true); navigate('login');
      notify(switching ? '当前账号已退出，请登录其他账号。' : '已退出登录。');
    }
    busy = true; control.disabled = true;
    try {
      await request('/api/auth/logout',{body:{}});
      signedOut();
    } catch (e) {
      if (e.status === 401) signedOut();
      else notify(switching ? '切换未完成，请恢复连接后重试。' : '退出未完成，请恢复连接后重试。',true);
    } finally { busy = false; control.disabled = false; }
  });
  const basicLoginHTML = loginHTML;
  return {refresh, loginHTML:() => basicLoginHTML().replace('<p class="auth-caption">', '<p class="auth-register-link"><a class="text-link" href="#register">还没有账户？注册学生账户</a></p><p class="auth-caption">')};
}
