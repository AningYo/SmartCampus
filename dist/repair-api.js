// API adapter owns no localStorage and never falls back to Mock writes.
import {t,translateError} from './i18n.js';
let csrfToken = '';
let sessionGeneration = 0;
export function clearSessionToken() { csrfToken = ''; sessionGeneration++; }
export async function pilotRequest(path, { body, fetcher = globalThis.fetch, signal } = {}) {
  // Login/logout establish a new generation at request time. Late old reads/errors
  // must never overwrite or clear the token of the next account.
  if (['/api/auth/login','/api/auth/logout'].includes(path) && body !== undefined) sessionGeneration++;
  const generation = sessionGeneration;
  let response;
  try {
    response = await fetcher(path, {
      method: body === undefined ? 'GET' : 'POST', credentials: 'same-origin', cache: 'no-store', signal,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json', 'X-SmartCampus-Client': 'web', ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
  } catch {
    throw Object.assign(new Error(t('app.error.connection')),{code:'request.network',status:0,fields:[]});
  }
  let data;
  try { data = await response.json(); } catch { throw Object.assign(new Error(t('app.error.response')),{code:'request.bad_response',status:502,fields:[]}); }
  if (!response.ok) {
    if (response.status === 401 && path !== '/api/auth/login' && generation === sessionGeneration) {
      clearSessionToken();
      globalThis.dispatchEvent?.(new CustomEvent('smartcampus:session-expired'));
    }
    const code = data.code || data.detail?.code || ({401:'auth.session_expired',403:'http.forbidden',404:'http.not_found',409:'http.conflict',422:'request.invalid',429:'request.rate_limited'}[response.status]) || 'request.unavailable';
    const params = data.params || data.detail?.params || {};
    const error = new Error(translateError({code,params}));
    error.status = response.status;
    error.fields = Array.isArray(data.detail) ? data.detail.map(e => e.loc?.at(-1)).filter(Boolean) : [];
    error.detail = data.detail;
    error.code = code;
    error.params = params;
    error.conflicts = Array.isArray(data.detail?.conflicts) ? data.detail.conflicts : [];
    throw error;
  }
  if (generation === sessionGeneration) {
    if (['/api/auth/login','/api/auth/session'].includes(path) && typeof data.csrf_token === 'string') csrfToken = data.csrf_token;
    if (path === '/api/auth/logout') clearSessionToken();
  }
  return data;
}
