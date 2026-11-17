// ── Ids de registro (Etapa 4) ─────────────────────────────────────────────────

/**
 * Id para um registro NOVO: UUID v4, único entre aparelhos sem combinar nada
 * entre eles (requisito da sincronização). Ids já gravados nunca são
 * trocados: as fábricas só chamam isto quando o registro não tem id.
 * - crypto.randomUUID() quando existe (contexto seguro: https, localhost);
 * - senão crypto.getRandomValues() — mesma qualidade, existe também em http
 *   comum (ex.: o app aberto pelo IP da rede local);
 * - sem Web Crypto nenhum (navegador muito antigo), Math.random: formato
 *   válido, unicidade mais fraca.
 * @returns {string}
 */
export function newId() {
  const c = globalThis.crypto;
  if (typeof c?.randomUUID === 'function') return c.randomUUID();
  const b = new Uint8Array(16);
  if (typeof c?.getRandomValues === 'function') c.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;   // versão 4
  b[8] = (b[8] & 0x3f) | 0x80;   // variante RFC 4122
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

// ── Contador global (Regra #11, compatibilidade) ──────────────────────────────
// Antes da Etapa 4 os ids de registro vinham daqui ("1", "2"…). Nenhum
// registro novo usa mais o contador; ele e setUidFloor/raiseUidFloor ficam
// para quem ainda o chame, e os ids numéricos antigos continuam válidos.
let _uid = 1;

/** Contador numérico em texto. NÃO use para ids de registro — use newId(). */
export const uid = () => String(_uid++);

/**
 * Eleva o contador global de IDs acima do maior valor numérico encontrado
 * numa lista de IDs — nunca abaixa o contador (Regra #11, anti-colisão).
 *
 * `setUidFloor()` cobre o estado principal (sched_v2). Qualquer outra fonte
 * de dados persistida numa chave separada (livros da Biblioteca, hábitos,
 * eventos do Calendário) também usa `uid()` e precisa chamar esta função
 * com seus próprios IDs no boot da aplicação — senão o contador pode
 * resetar baixo o suficiente, após um reload, para reemitir um ID já usado
 * por um registro existente nessas outras chaves.
 * @param {Array<string|number>} ids
 */
export function raiseUidFloor(ids) {
  const nums = [0];
  // Só ids puramente numéricos são valores do contador; um UUID que começa
  // com dígitos ("12345678-…") ou um "sem-id-5" não é.
  (ids || []).forEach((id) => { if (typeof id === 'number' ? Number.isSafeInteger(id) : /^\d+$/.test(String(id))) nums.push(Number(id)); });
  _uid = Math.max(_uid, ...nums) + 1;
}

/**
 * Eleva o contador de IDs para evitar colisão com IDs restaurados do localStorage.
 * Deve ser chamado com o objeto de estado deserializado logo após o load().
 * @param {Object} state - Estado restaurado do localStorage
 */
export function setUidFloor(state) {
  const ids = [];
  const push = (id) => ids.push(id);
  (state.tasks    || []).forEach(t => push(t.id));
  (state.routine  || []).forEach(r => push(r.id));
  (state.energy   || []).forEach(e => push(e.id));
  (state.schedule || []).forEach(d => (d.sessions || []).forEach(s => push(s.id)));
  (state.grades   || []).forEach(g => push(g.id));
  raiseUidFloor(ids);
}

// ── Utilitários de tempo ───────────────────────────────────────────────────────

/**
 * Formata um Date como string YYYY-MM-DD na data LOCAL do aparelho
 * (para inputs type="date" e para o "hoje" de hábitos, missões e calendário).
 * Não usar toISOString(): ela devolve a data em UTC, que no Brasil vira o dia
 * seguinte a partir das 21h (AUD-01).
 */
export function fmtD(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// ── Segurança HTML ─────────────────────────────────────────────────────────────

/**
 * Escapa caracteres especiais HTML para evitar XSS em innerHTML: texto e
 * valores de atributo entre aspas duplas ou simples (AUD-18).
 * NÃO basta para uma string JS dentro de um atributo de evento — use jsArg().
 */
export function esc(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * AUD-18 — valor dentro de uma string JS entre aspas simples num atributo de
 * evento:  onclick="fn('${jsArg(id)}')".
 * O navegador decodifica as entidades HTML do atributo ANTES de executar o
 * JavaScript, então esc() sozinho não protege (&#39; volta a ser ' e fecha a
 * string). Por isso escapa primeiro como string JS e depois como HTML.
 * Use só entre aspas simples, nunca fora delas.
 */
export function jsArg(value) {
  const js = String(value)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  return esc(js);
}

/**
 * Id estável para um registro antigo gravado SEM id (Etapa 2a). Vem do
 * conteúdo exatamente como está gravado, não da posição: inserir, remover ou
 * reordenar outros registros não muda o id deste, e qualquer aba ou aparelho
 * calcula o mesmo id para o mesmo registro. Registros idênticos ganham um
 * sufixo pela ordem (-1, -2…); como não se distinguem, tanto faz qual deles
 * uma ação atinge. O id passa a ser gravado na próxima gravação da lista.
 * Colisão de hash (dois conteúdos diferentes, mesmo hash de 53 bits; chance
 * da ordem de n²/2⁵⁴ para n registros sem id) cai no mesmo caso do sufixo:
 * os ids continuam distintos dentro da leitura, mas dependem da ordem.
 * @param {*} raw  o elemento como foi lido do armazenamento
 * @param {Map<string, number>} seen  um Map novo a cada leitura da lista
 * @param {(s: string) => number} [hash]  só para testes (forçar colisão)
 */
export function legacyIdFor(raw, seen, hash = _cyrb53) {
  const s = JSON.stringify(raw) ?? String(raw);
  // O hash em base 36 nunca contém "-", então um id com sufixo (base-1) nunca
  // coincide com o id base de outro registro.
  const base = `sem-id-${hash(s).toString(36)}`;
  const n = seen.get(base) ?? 0;
  seen.set(base, n + 1);
  return n === 0 ? base : `${base}-${n}`;
}

/** cyrb53: hash de 53 bits, determinístico, sem dependência. */
function _cyrb53(s) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/**
 * Garante um array — normaliza valores corrompidos/inesperados (null,
 * string, número, objeto solto) para array vazio, sem lançar exceção.
 * Usado pelos `_load()` dos use cases que persistem listas em localStorage
 * (livros, resenhas, logs de hábito) pra não deixar um formato inesperado
 * derrubar a tela inteira com um `.map`/`.filter` sobre algo que não é array.
 */
export function asArray(value) {
  return Array.isArray(value) ? value : [];
}

/**
 * Valida URL de capa de livro: precisa ser http(s) bem formada.
 * Rejeita esquemas como javascript:/data: antes de ir para o atributo src.
 */
export function isValidImageUrl(url) {
  if (!url || typeof url !== 'string') return false;
  try {
    const u = new URL(url.trim());
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}
