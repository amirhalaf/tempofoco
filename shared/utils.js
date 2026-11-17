// ── Contador global de IDs únicos ─────────────────────────────────────────────
let _uid = 1;

/** Gera um ID único como string numérica */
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
  (ids || []).forEach((id) => { const n = parseInt(id, 10); if (!isNaN(n)) nums.push(n); });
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
