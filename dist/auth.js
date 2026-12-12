import {t,copy,copyAttrs,copyBinding,dateCopy,formatDate,translateError,entityCopy,entityName} from './i18n.js';
import {copyId as studentCopyId} from './locales/student.js';
import { pilotRequest } from './repair-api.js';
import { escapeHTML as esc } from './components.js';

// Passwords and CSRF are transient; no credential localStorage.
export function createAccountUI({ root = globalThis.document, request = pilotRequest, onIdentity, navigate, notify, isBusy = () => false }) {
  localizeValidation(root,'#account-login');
  let loading = true, busy = false, username = '', error = '', version = 0;
  function loginHTML() {
    if (loading) return `<section class="auth-shell surface" role="status">${copy("student.auth.checking_sign_in")}</section>`;
    return `<section class="auth-shell"><div class="auth-heading"><span class="eyebrow">${copy("student.auth.welcome")}</span><h1>${copy("student.auth.campus_activities_start_here")}</h1><p>${copy("student.auth.sign_in_to_continue_your_campus_day")}</p></div><form id="account-login" class="surface auth-card" aria-busy="${busy}"><h2>${copy("student.auth.sign_in_to_smartcampus")}</h2><div class="field"><label for="account-username">${copy("student.auth.account")}</label><input class="input" id="account-username" name="username" autocomplete="username" required maxlength="40" value="${esc(username)}" aria-describedby="account-login-error"></div><div class="field"><label for="account-password">${copy("student.auth.password")}</label><input class="input" id="account-password" name="password" type="password" autocomplete="current-password" required maxlength="128" aria-describedby="account-login-error"></div><p class="field-message" id="account-login-error" role="alert">${systemHTML(error)}</p><button class="btn primary" type="submit" ${busy ? 'disabled' : ''}>${systemHTML(busy ? t("student.auth.signing_in") : t("student.auth.sign_in"))}</button><p class="auth-caption">${copy("student.auth.demo_environment_not_an_official_school_account")}</p></form></section>`;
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
      else { error = t("student.auth.the_account_service_is_unavailable_reconnect_and_retry"); onIdentity(undefined); }
    }
  }
  root.addEventListener('input',event=>event.target.setCustomValidity?.(''));
  root.addEventListener('submit', async event => {
    if (event.target.id !== 'account-login') return;
    event.preventDefault(); if (busy) return;
    const form = event.target, data = Object.fromEntries(new FormData(form));
    username = String(data.username).trim();
    const button = form.querySelector('button[type="submit"]'), message = form.querySelector('[role="alert"]');
    const ticket = ++version;
    busy = true; button.disabled = true; setSystem(button,t("student.auth.signing_in")); message.textContent = '';
    try {
      const identity = await request('/api/auth/login',{body:{username,password:String(data.password)}});
      if (ticket !== version) return;
      error = ''; onIdentity(identity); navigate(identity.role === 'staff' ? 'workspace' : 'home'); notify(t("student.auth.signed_in"));
    } catch (e) {
      error = e.status === 401 ? t("student.auth.incorrect_username_or_password") : e.status === 429 ? t("student.auth.too_many_sign_in_attempts_try_again_later") : t("student.auth.sign_in_is_unavailable_check_your_account_details_or_connection_and_retry");
      setSystem(message,error); form.querySelector('[name="password"]').focus();
    } finally { busy = false; button.disabled = false; setSystem(button,t("student.auth.sign_in")); }
  });
  root.addEventListener('click', async event => {
    const control = event.target.closest('[data-action="account-logout"], [data-action="account-switch"]');
    if (!control || busy) return;
    const switching = control.dataset?.action === 'account-switch';
    if (isBusy()) { notify(switching ? t("student.auth.wait_for_the_current_operation_before_switching_accounts") : t("student.auth.wait_for_the_current_operation_before_signing_out"),true); return; }
    function signedOut() {
      version++; error = '';
      if (switching) username = '';
      onIdentity(null,true); navigate('login');
      notify(switching ? t("student.auth.signed_out_sign_in_with_another_account") : t("student.auth.signed_out"));
    }
    busy = true; control.disabled = true;
    try {
      await request('/api/auth/logout',{body:{}});
      signedOut();
    } catch (e) {
      if (e.status === 401) signedOut();
      else notify(switching ? t("student.auth.account_switching_failed_reconnect_and_retry") : t("student.auth.sign_out_failed_reconnect_and_retry"),true);
    } finally { busy = false; control.disabled = false; }
  });
  const basicLoginHTML = loginHTML;
  return {refresh, loginHTML:() => basicLoginHTML().replace('<p class="auth-caption">', `<p class="auth-register-link"><a class="text-link" href="#register">${copy("student.auth.new_here_create_a_student_account")}</a></p><p class="auth-caption">`)};
}

const systemHTML=value=>{const id=studentCopyId(value);return id?copy(id):esc(value);};
const systemAttr=(attribute,value)=>{const id=studentCopyId(value);return id?copyAttrs(attribute,id):`${attribute}="${esc(value)}"`;};

const rawHTML=value=>`<span data-i18n-preserve>${esc(value)}</span>`;

function setSystem(node,value){if(!node)return;node.textContent=String(value??"");node.innerHTML=systemHTML(value);}

function localizeValidation(root,selector){
  root.addEventListener('invalid',event=>{const control=event.target;if(!control.closest?.(selector))return;const validity=control.validity||{};control.setCustomValidity?.(t(validity.valueMissing?'student.validation.required':validity.tooShort||validity.tooLong?'student.validation.length':'student.validation.format'));},true);
}
