import { SYNC_TABLES } from '../../domain/services/syncSchema.js';

/**
 * Etapa 11b — porta `server` do motor de sincronização (Regra #27) no Supabase.
 *
 * `apply(ops)` → `rpc/tf_apply_changes`; `pull(since, limit)` → `rpc/tf_pull_changes`.
 * Qualquer falha LANÇA (`SyncTransportError`, com `reason`), e o motor trata
 * como "sem conexão": nada sai da fila. `lastError()` guarda o motivo para a
 * caixa da conta (11c).
 *
 * Antes de CADA requisição:
 *  - renova o token se preciso (`auth.refreshIfNeeded()`, do supabaseAuth);
 *  - lê a sessão gravada (`tf_auth_v1`, chave do aparelho) e confere que o
 *    usuário dela e o `sub` do token são a conta aberta. Diferente, ausente ou
 *    expirada → nenhuma requisição sai (a fila da conta A nunca vai com o
 *    token da conta B).
 * Cabeçalhos: só a chave publicável no `apikey` e o token do usuário no
 * `Authorization` — nunca uma chave de serviço.
 *
 * Respostas fora do formato são recusadas inteiras (`bad_response`): lista
 * de resultados com outro tamanho, linha sem versão inteira, cursor que volta.
 * Linhas de tabelas que esta versão não conhece (de um app mais novo) são
 * puladas no recebimento e contadas em `skipped()`.
 *
 * Segundo arquivo do app com rede (teste estático); carregado só por import
 * dinâmico, no modo conta (11c).
 */
export const SESSION_KEY = 'tf_auth_v1';

export class SyncTransportError extends Error {
  constructor(reason, { status = 0, message } = {}) {
    super(message ?? `sincronização: ${reason}`);
    this.name = 'SyncTransportError';
    this.reason = reason;      // 'no_session' | 'mismatch' | 'expired' | 'offline' | 'http' | 'bad_response'
    this.status = status;
  }
}

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/** Payload de um JWT (sem verificar a assinatura: isso é do servidor). Ilegível → null. */
export function jwtSub(token) {
  try {
    const part = String(token).split('.')[1];
    if (!part) return null;
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
    const json = decodeURIComponent(Array.from(atob(b64), (c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`).join(''));
    const p = JSON.parse(json);
    return isObj(p) && typeof p.sub === 'string' ? p.sub : null;
  } catch { return null; }
}

/** Linha no formato do motor: { table, id, version, deleted, fields }. */
export function isServerRow(r) {
  return isObj(r) && typeof r.table === 'string' && typeof r.id === 'string'
    && Number.isSafeInteger(r.version) && r.version >= 1
    && typeof r.deleted === 'boolean' && isObj(r.fields);
}

export function createSupabaseSync({
  url, anonKey, accountId, auth,
  storage = globalThis.localStorage,
  // 15 s sem resposta = sem conexão (nada sai da fila; tenta de novo depois)
  fetchFn = (u, init) => globalThis.fetch(u, { ...init, signal: AbortSignal.timeout(15000) }),
  tables = SYNC_TABLES,
} = {}) {
  if (!url || !anonKey) throw new Error('url e chave publicável são obrigatórias');
  if (typeof accountId !== 'string' || !accountId) throw new Error('conta aberta é obrigatória');
  if (!auth || typeof auth.refreshIfNeeded !== 'function') throw new Error('auth (refreshIfNeeded) é obrigatório');
  const base = String(url).replace(/\/+$/, '');
  const known = new Set(tables.map((t) => t.table));
  let _lastError = null;
  let _skipped = 0;

  const fail = (reason, extra) => { const e = new SyncTransportError(reason, extra); _lastError = { reason, status: e.status }; return e; };

  /** Token da conta aberta, ou lança sem fazer requisição. */
  function token() {
    let s = null;
    try { s = JSON.parse(storage.getItem(SESSION_KEY) ?? 'null'); } catch { s = null; }
    if (!isObj(s) || typeof s.access_token !== 'string' || !s.access_token || !isObj(s.user)) throw fail('no_session');
    if (s.user.id !== accountId || jwtSub(s.access_token) !== accountId) throw fail('mismatch');
    if (s.expired === true) throw fail('expired');
    return s.access_token;
  }

  async function rpc(name, body) {
    let r;
    try { r = await auth.refreshIfNeeded(); } catch { r = null; }
    if (r?.expired) throw fail('expired');
    if (r?.offline) throw fail('offline');
    const t = token();                                   // depois da renovação: o token atual
    let res;
    try {
      res = await fetchFn(`${base}/rest/v1/rpc/${name}`, {
        method: 'POST',
        headers: { apikey: anonKey, Authorization: `Bearer ${t}`, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(body),
      });
    } catch { throw fail('offline'); }
    if (res.status === 401) throw fail('expired', { status: 401 });
    if (!res.ok) throw fail('http', { status: res.status });
    let data;
    try { data = await res.json(); } catch { throw fail('bad_response', { status: res.status }); }
    _lastError = null;
    return data;
  }

  return {
    async apply(ops) {
      if (!Array.isArray(ops)) throw new TypeError('ops deve ser uma lista');
      const results = await rpc('tf_apply_changes', { ops });
      if (!Array.isArray(results) || results.length !== ops.length || !results.every(isObj)) throw fail('bad_response');
      return results;
    },

    async pull(since, limit = 500) {
      const page = await rpc('tf_pull_changes', { since, lim: limit });
      if (!isObj(page) || !Array.isArray(page.rows) || !Number.isSafeInteger(page.cursor) || page.cursor < since) throw fail('bad_response');
      if (!page.rows.every(isServerRow)) throw fail('bad_response');
      // Pular encurta a página: o motor pode parar antes e o resto vem na
      // próxima sincronização (o cursor do servidor já cobre as puladas).
      const rows = page.rows.filter((r) => known.has(r.table));
      _skipped += page.rows.length - rows.length;
      return { rows, cursor: page.cursor };
    },

    /** Último motivo de falha (null depois de uma resposta boa). */
    lastError: () => (_lastError ? { ..._lastError } : null),
    /** Linhas recebidas de tabelas desconhecidas, puladas. */
    skipped: () => _skipped,
  };
}
