import { isValidAccountId } from '../../domain/services/storageScope.js';

/**
 * Etapa 10 — autenticação no Supabase (Auth/GoTrue), com um cliente próprio e
 * mínimo (D10: sem supabase-js, sem dependência). É o provedor de sessão da
 * Regra #26: `getSession()` → `{ accountId }` | null, `onChange(cb)`.
 *
 * Só é carregado com o modo conta ativo (`?conta=1`, ver main.js): no modo
 * local este arquivo nem é importado, e o app não faz nenhuma requisição.
 *
 * Sessão: `tf_auth_v1` no localStorage, chave DO APARELHO (DEVICE_KEYS): nunca
 * tem prefixo de conta e nunca entra no backup (tem tokens). Não passa pelo
 * canWrite() (Regra #23): é lida antes do controle de aba existir, e gravar a
 * mesma sessão em duas abas não perde nada.
 *
 * Mensagens neutras: o app nunca diz se um e-mail tem conta ou não (cadastro e
 * "esqueci a senha" respondem igual nos dois casos).
 *
 * Links de e-mail (confirmação, recuperação) voltam SEMPRE para a própria
 * página com `?conta=1` (`redirectTo` não vem de entrada nenhuma).
 *
 * PKCE (contra login forjado por link): ao criar a conta ou pedir nova senha,
 * o app guarda um segredo aleatório (`code_verifier`) NESTE navegador
 * (`tf_auth_pkce_v1`, chave do aparelho) e envia só o resumo SHA-256. O link
 * volta com `?code=…`, e `consumeRedirect()` troca o código pela sessão
 * apresentando o segredo — um link que não foi pedido neste navegador não
 * funciona. Links no formato implícito (`#access_token=…`) são recusados.
 */
export const AUTH_KEY = 'tf_auth_v1';
export const PKCE_KEY = 'tf_auth_pkce_v1';
export const MIN_PASSWORD = 8;
const REFRESH_MARGIN_MS = 60_000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const AUTH_MESSAGES = Object.freeze({
  network:      'Não foi possível falar com o servidor. Confira sua conexão e tente de novo.',
  credentials:  'E-mail ou senha incorretos.',
  notConfirmed: 'Confirme seu e-mail pelo link que enviamos antes de entrar.',
  rate:         'Muitas tentativas seguidas. Aguarde alguns minutos e tente de novo.',
  weak:         `A senha precisa ter pelo menos ${MIN_PASSWORD} caracteres.`,
  samePassword: 'A nova senha precisa ser diferente da atual.',
  email:        'Digite um e-mail válido.',
  generic:      'Não foi possível concluir agora. Tente de novo em instantes.',
  storage:      'O navegador não deixou guardar a sessão neste aparelho.',
  expired:      'Sua sessão expirou. Entre de novo.',
  badLink:      'O link é inválido ou expirou. Peça um novo.',
  otherBrowser: 'Abra o link no mesmo navegador em que você criou a conta ou pediu a nova senha.',
});

/** Payload de um JWT (sem verificar assinatura: só para ler `sub`, `email`, `exp`). */
export function decodeJwtPayload(token) {
  const part = String(token ?? '').split('.')[1];
  if (!part) return null;
  try {
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const payload = JSON.parse(new TextDecoder().decode(bytes));
    return payload && typeof payload === 'object' ? payload : null;
  } catch { return null; }
}

const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Segredo PKCE (43 caracteres base64url, 256 bits). */
export function newCodeVerifier(cryptoObj = globalThis.crypto) {
  return b64url(cryptoObj.getRandomValues(new Uint8Array(32)));
}

/** Resumo S256 do segredo (o que vai para o servidor). */
export async function codeChallenge(verifier, cryptoObj = globalThis.crypto) {
  const digest = await cryptoObj.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return b64url(new Uint8Array(digest));
}

/** Sessão gravada com formato válido. */
export function isStoredSession(s) {
  return !!s && typeof s === 'object' && !Array.isArray(s)
    && s.v === 1
    && typeof s.access_token === 'string' && s.access_token.length > 0
    && typeof s.refresh_token === 'string' && s.refresh_token.length > 0
    && Number.isFinite(s.expires_at)
    && !!s.user && typeof s.user === 'object' && isValidAccountId(s.user.id)
    && (s.user.email === undefined || typeof s.user.email === 'string')
    && (s.expired === undefined || typeof s.expired === 'boolean');
}

const errorCode = (d) => d?.error_code ?? d?.error ?? (typeof d?.code === 'string' ? d.code : undefined);
const errorText = (d) => String(d?.msg ?? d?.message ?? d?.error_description ?? '');

/**
 * @param {{ url: string, anonKey: string, fetchFn?: typeof fetch, storage?: Storage,
 *           now?: () => number, location?: Location, history?: History, events?: EventTarget }} deps
 */
export function createSupabaseAuth({
  url, anonKey,
  fetchFn = (...a) => globalThis.fetch(...a),
  storage = globalThis.localStorage,
  now = () => Date.now(),
  location = globalThis.location,
  history = globalThis.history,
  events = globalThis,
}) {
  const base = String(url).replace(/\/+$/, '');
  const redirectTo = `${location.origin}${location.pathname}?conta=1`;

  // ── Sessão gravada ─────────────────────────────────────────────────────────
  /** Lê a sessão. Ausente → null. Ilegível → lança (o escopo fica `blocked`). */
  function _read() {
    const raw = storage.getItem(AUTH_KEY);
    if (raw === null) return null;
    let s;
    try { s = JSON.parse(raw); } catch { throw new Error('sessão ilegível'); }
    if (!isStoredSession(s)) throw new Error('sessão ilegível');
    return s;
  }
  function _readSafe() { try { return _read(); } catch { return null; } }
  function _save(s) {
    try { storage.setItem(AUTH_KEY, JSON.stringify(s)); return true; } catch { return false; }
  }
  // ── PKCE ───────────────────────────────────────────────────────────────────
  async function _pkceStart(type) {
    const verifier = newCodeVerifier();
    const challenge = await codeChallenge(verifier);
    try { storage.setItem(PKCE_KEY, JSON.stringify({ v: 1, verifier, type, createdAt: now() })); } catch { return null; }
    return { code_challenge: challenge, code_challenge_method: 's256' };
  }
  function _pkceRead() {
    try {
      const p = JSON.parse(storage.getItem(PKCE_KEY) ?? 'null');
      return p && p.v === 1 && typeof p.verifier === 'string' && p.verifier.length >= 43 ? p : null;
    } catch { return null; }
  }
  function _pkceClear() { try { storage.removeItem(PKCE_KEY); } catch { /* nada */ } }

  function _fromTokenResponse(d, fallbackUser) {
    const payload = decodeJwtPayload(d?.access_token);
    const id = d?.user?.id ?? fallbackUser?.id ?? payload?.sub;
    const email = d?.user?.email ?? fallbackUser?.email ?? payload?.email;
    const expiresAt = Number.isFinite(d?.expires_at) ? d.expires_at
      : Number.isFinite(Number(d?.expires_in)) ? Math.floor(now() / 1000) + Number(d.expires_in)
      : Number.isFinite(payload?.exp) ? payload.exp : NaN;
    const s = { v: 1, access_token: d?.access_token, refresh_token: d?.refresh_token, expires_at: expiresAt, user: { id, ...(typeof email === 'string' ? { email } : {}) } };
    return isStoredSession(s) ? s : null;
  }

  // ── Rede ───────────────────────────────────────────────────────────────────
  async function _call(path, { method = 'POST', body, token, query } = {}) {
    const u = new URL(base + path);
    for (const [k, v] of Object.entries(query ?? {})) u.searchParams.set(k, v);
    // A chave publicável (sb_publishable_…) vai só no `apikey` (não é JWT);
    // `Authorization` só leva o token do usuário logado.
    const headers = { apikey: anonKey };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let res;
    try {
      res = await fetchFn(u.toString(), { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    } catch { return { ok: false, network: true, status: 0, data: null }; }
    let data = null;
    try { data = await res.json(); } catch { /* corpo vazio */ }
    return { ok: res.ok, status: res.status, data };
  }
  const fail = (key) => ({ ok: false, message: AUTH_MESSAGES[key] });

  const validEmail = (e) => typeof e === 'string' && e.length <= 254 && EMAIL_RE.test(e.trim());
  const validPassword = (p) => typeof p === 'string' && p.length >= MIN_PASSWORD && p.length <= 72;

  // ── API ────────────────────────────────────────────────────────────────────
  return {
    redirectTo,

    /** Provedor da Regra #26 (síncrono). */
    getSession() {
      const s = _read();
      return s ? { accountId: s.user.id } : null;
    },

    /** Usuário da sessão gravada, para a tela (nunca lança). */
    user() {
      const s = _readSafe();
      return s ? { id: s.user.id, email: s.user.email ?? '', expired: s.expired === true } : null;
    },

    /** Outra aba entrou ou saiu. */
    onChange(cb) {
      events.addEventListener?.('storage', (e) => { if (e.key === AUTH_KEY || e.key === null) cb(); });
    },

    async signIn(email, password) {
      if (!validEmail(email)) return fail('email');
      if (typeof password !== 'string' || password.length === 0) return fail('credentials');
      const r = await _call('/auth/v1/token', { query: { grant_type: 'password' }, body: { email: email.trim(), password } });
      if (r.network) return fail('network');
      if (r.status === 429) return fail('rate');
      if (!r.ok) {
        const code = errorCode(r.data);
        if (code === 'email_not_confirmed' || /not confirmed/i.test(errorText(r.data))) return fail('notConfirmed');
        if (r.status === 400 || r.status === 401) return fail('credentials');
        return fail('generic');
      }
      const s = _fromTokenResponse(r.data);
      if (!s) return fail('generic');
      if (!_save(s)) return fail('storage');
      return { ok: true };
    },

    /** Cadastro. Resposta neutra: nunca revela se o e-mail já tinha conta. */
    async signUp(email, password) {
      if (!validEmail(email)) return fail('email');
      if (!validPassword(password)) return fail('weak');
      const pkce = await _pkceStart('signup');
      if (!pkce) return fail('storage');
      const r = await _call('/auth/v1/signup', { query: { redirect_to: redirectTo }, body: { email: email.trim(), password, ...pkce } });
      if (r.network) return fail('network');
      if (r.status === 429) return fail('rate');
      const code = errorCode(r.data);
      if (code === 'weak_password') return fail('weak');
      if (r.ok && r.data?.access_token) {          // projeto sem confirmação de e-mail
        const s = _fromTokenResponse(r.data);
        if (s && _save(s)) { _pkceClear(); return { ok: true, signedIn: true }; }
      }
      if (r.ok || code === 'user_already_exists' || code === 'email_exists') return { ok: true, signedIn: false };
      return fail('generic');
    },

    /** "Esqueci a senha". Resposta neutra. */
    async requestPasswordReset(email) {
      if (!validEmail(email)) return fail('email');
      const pkce = await _pkceStart('recovery');
      if (!pkce) return fail('storage');
      const r = await _call('/auth/v1/recover', { query: { redirect_to: redirectTo }, body: { email: email.trim(), ...pkce } });
      if (r.network) return fail('network');
      if (r.status === 429) return fail('rate');
      return { ok: true };
    },

    /** Nova senha (depois do link de recuperação, ou logado). */
    async updatePassword(password) {
      if (!validPassword(password)) return fail('weak');
      await this.refreshIfNeeded();
      const s = _readSafe();
      if (!s || s.expired) return fail('expired');
      const r = await _call('/auth/v1/user', { method: 'PUT', token: s.access_token, body: { password } });
      if (r.network) return fail('network');
      if (r.status === 429) return fail('rate');
      if (r.ok) return { ok: true };
      const code = errorCode(r.data);
      if (code === 'same_password') return fail('samePassword');
      if (code === 'weak_password') return fail('weak');
      if (r.status === 401 || r.status === 403) return fail('expired');
      return fail('generic');
    },

    /** Sai: apaga SÓ a sessão deste aparelho (os dados `acct:<id>:` ficam — D7). */
    async signOut() {
      const s = _readSafe();
      try { storage.removeItem(AUTH_KEY); } catch { return fail('storage'); }
      if (s && !s.expired) {
        // melhor esforço: invalida o token no servidor; sem rede, sai do mesmo jeito
        _call('/auth/v1/logout', { token: s.access_token }).catch(() => {});
      }
      return { ok: true };
    },

    /**
     * Renova o token perto de expirar. Sem rede: nada muda (o app segue com os
     * dados do aparelho). Renovação recusada: marca a sessão como expirada (a
     * conta e os dados continuam; a tela pede para entrar de novo).
     */
    async refreshIfNeeded() {
      const s = _readSafe();
      if (!s || s.expired) return { ok: false, expired: !!s?.expired };
      if (s.expires_at * 1000 - now() > REFRESH_MARGIN_MS) return { ok: true };
      const r = await _call('/auth/v1/token', { query: { grant_type: 'refresh_token' }, body: { refresh_token: s.refresh_token } });
      if (r.network) return { ok: false, offline: true };
      if (r.ok) {
        const next = _fromTokenResponse(r.data, s.user);
        if (next && next.user.id === s.user.id && _save(next)) return { ok: true, refreshed: true };
        return { ok: false };
      }
      if (r.status === 400 || r.status === 401 || r.status === 403) {
        _save({ ...s, expired: true });
        return { ok: false, expired: true };
      }
      return { ok: false };
    },

    /**
     * Volta de um link de e-mail (PKCE): `?code=…` → troca o código pela
     * sessão com o segredo guardado neste navegador. Erro do servidor
     * (`?error=…` ou `#error=…`) e o formato implícito (`#access_token=…`,
     * recusado) também são tratados. Sempre limpa a barra de endereço
     * (mantém `?conta=1`). Sem nada disso → null.
     * @returns {Promise<null | { type: 'signup'|'recovery'|'error', message?: string }>}
     */
    async consumeRedirect() {
      const q = new URLSearchParams(String(location.search ?? ''));
      const h = new URLSearchParams(String(location.hash ?? '').replace(/^#/, ''));
      const code = q.get('code');
      const hasError = q.has('error') || q.has('error_code') || h.has('error') || h.has('error_code');
      const implicit = h.has('access_token');
      if (!code && !hasError && !implicit) return null;
      for (const k of ['code', 'error', 'error_code', 'error_description', 'type']) q.delete(k);
      const qs = q.toString();
      try { history.replaceState(null, '', `${location.pathname}${qs ? `?${qs}` : ''}`); } catch { /* sem history */ }
      if (hasError || implicit) return { type: 'error', message: AUTH_MESSAGES.badLink };
      const pk = _pkceRead();
      if (!pk) return { type: 'error', message: AUTH_MESSAGES.otherBrowser };
      const r = await _call('/auth/v1/token', { query: { grant_type: 'pkce' }, body: { auth_code: code, code_verifier: pk.verifier } });
      if (r.network) return { type: 'error', message: AUTH_MESSAGES.network };
      if (!r.ok) return { type: 'error', message: AUTH_MESSAGES.badLink };
      const s = _fromTokenResponse(r.data);
      if (!s) return { type: 'error', message: AUTH_MESSAGES.badLink };
      if (!_save(s)) return { type: 'error', message: AUTH_MESSAGES.storage };
      _pkceClear();
      return { type: pk.type === 'recovery' ? 'recovery' : 'signup' };
    },
  };
}
