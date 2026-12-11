/**
 * Etapa 7 — espaços de nomes do armazenamento (Regra #26). Puro.
 *
 * Cada página aberta usa UM escopo, fixo do boot até recarregar:
 *  - `local`: o modo de sempre, sem conta. As chaves são exatamente as de
 *    hoje (`sched_v2`, `biblioteca_v1`...), lidas e gravadas como sempre.
 *  - `account`: dados associados a uma conta. Toda chave ganha o prefixo
 *    `acct:<accountId>:` (`acct:<id>:biblioteca_v1`). Nenhuma chave local e
 *    nenhuma chave de outra conta é resolvida por este escopo.
 *  - `blocked`: havia uma sessão de conta, mas ilegível (id inválido, provedor
 *    com erro). Nenhuma chave é resolvida (falha fechada): o app não abre, em
 *    vez de cair no modo local e misturar os dados.
 *
 * Chaves do aparelho (`DEVICE_KEYS`) valem para todos os escopos e nunca têm
 * prefixo: a trava de aba, o tema (D8 pendente: proposta "por aparelho") e,
 * desde a Etapa 10, a sessão de login (`tf_auth_v1`), que decide o escopo e
 * por isso não pode depender dele, e o segredo PKCE do link de e-mail
 * (`tf_auth_pkce_v1`).
 */

export const ACCOUNT_PREFIX = 'acct:';

/** Chaves por aparelho, fora de qualquer escopo. */
export const DEVICE_KEYS = Object.freeze(['tf_owner', 'theme', 'tf_auth_v1', 'tf_auth_pkce_v1']);

export const LOCAL_SCOPE = Object.freeze({ mode: 'local' });

/**
 * Id de conta aceito: 1–64 caracteres entre letras, dígitos, `-` e `_`
 * (cobre o UUID do Supabase). Sem `:` — assim `acct:<id>:` nunca é ambíguo
 * e uma conta nunca alcança o prefixo de outra.
 */
const ACCOUNT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
export function isValidAccountId(id) {
  return typeof id === 'string' && ACCOUNT_ID_RE.test(id);
}

/** Prefixo físico de uma conta (`acct:<id>:`). Lança com id inválido. */
export function accountPrefix(accountId) {
  if (!isValidAccountId(accountId)) throw new Error('id de conta inválido');
  return `${ACCOUNT_PREFIX}${accountId}:`;
}

/**
 * Chave física de uma chave lógica no escopo dado. Chave do aparelho
 * (`DEVICE_KEYS`) volta igual em qualquer escopo válido.
 * Lança no escopo `blocked` ou desconhecido: nenhuma chave é resolvida.
 * @param {{ mode: 'local'|'account'|'blocked', accountId?: string }} scope
 * @param {string} logicalKey
 */
export function scopedKey(scope, logicalKey) {
  if (typeof logicalKey !== 'string' || !logicalKey) throw new Error('chave lógica inválida');
  if (scope?.mode !== 'local' && scope?.mode !== 'account') throw new Error('escopo de armazenamento indisponível');
  const prefix = scope.mode === 'account' ? accountPrefix(scope.accountId) : '';   // valida o escopo inteiro antes
  if (DEVICE_KEYS.includes(logicalKey)) return logicalKey;   // do aparelho: a mesma em todo escopo
  return prefix + logicalKey;
}

/**
 * A que escopo pertence uma chave física (para auditoria e testes).
 * @returns {{ mode: 'device'|'local'|'account', accountId?: string, key: string }}
 */
export function classifyKey(physicalKey) {
  if (DEVICE_KEYS.includes(physicalKey)) return { mode: 'device', key: physicalKey };
  if (physicalKey.startsWith(ACCOUNT_PREFIX)) {
    const rest = physicalKey.slice(ACCOUNT_PREFIX.length);
    const i = rest.indexOf(':');
    const accountId = i < 0 ? '' : rest.slice(0, i);
    if (isValidAccountId(accountId)) return { mode: 'account', accountId, key: rest.slice(i + 1) };
  }
  return { mode: 'local', key: physicalKey };
}

/**
 * Escopo a partir da sessão informada pelo provedor de autenticação.
 *  - sem provedor (o normal nesta etapa) ou sessão `null` → `local`;
 *  - `{ accountId }` válido → `account`;
 *  - qualquer outra coisa, ou o provedor lançou → `blocked`, com o motivo.
 * @param {{ enabled: boolean, read: () => unknown }} auth
 * @returns {{ mode: 'local' } | { mode: 'account', accountId: string } | { mode: 'blocked', reason: string }}
 */
export function resolveScope(auth) {
  if (!auth?.enabled) return LOCAL_SCOPE;
  let session;
  try { session = auth.read(); } catch { return { mode: 'blocked', reason: 'provider' }; }
  if (session === null || session === undefined) return LOCAL_SCOPE;
  if (typeof session !== 'object' || Array.isArray(session)) return { mode: 'blocked', reason: 'shape' };
  if (!isValidAccountId(session.accountId)) return { mode: 'blocked', reason: 'account_id' };
  return Object.freeze({ mode: 'account', accountId: session.accountId });
}
