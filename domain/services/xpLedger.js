import { XP_CONFIG } from '../../shared/constants.js';

/**
 * Etapa 5 (contas e sincronização) — livro-razão local de XP (Regra #24).
 *
 * Puro: nada aqui lê ou grava armazenamento. O XP do jogador passa a ser a
 * SOMA dos eventos do livro-razão; nível e XP do nível são derivados dessa
 * soma (`fromTotal`). Cada evento tem uma chave (`key`) que identifica a
 * recompensa — a mesma chave nunca é contada duas vezes.
 *
 * Conversão (prova na Etapa 5 do planejamento):
 *   N = XP_PER_LEVEL; B(L) = N·L(L−1)/2 = XP necessário para CHEGAR ao nível L.
 *   Estado válido (L, x): L inteiro ≥ 1, x inteiro, 0 ≤ x < N·L.
 *   Total T = B(L) + x. Os intervalos [B(L), B(L+1)) cobrem [0, ∞) sem
 *   sobreposição, então todo T ≥ 0 volta a exatamente um (L, x) — e somar
 *   ganhos ao total dá o mesmo resultado do laço de `applyXp`, em qualquer ordem.
 */

export const LEDGER_FORMAT  = 'tempofoco-xp-ledger';
export const LEDGER_VERSION = 1;
export const MIGRATION_KEY  = 'migration:initial';

/** Origens de evento conhecidas. `reconcile` é a única que aceita valor negativo. */
export const XP_EVENT_SOURCES = Object.freeze([
  'migration',        // total do jogador no momento da migração (uma vez)
  'reconcile',        // ajuste confirmado pelo usuário quando sched_v2 mudou por fora
  'marker',           // valor 0: recompensa já paga antes do livro-razão — bloqueia pagar de novo
  'habit_progress',   // pacote de progresso diário de um hábito
  'habit_claim',      // bônus da missão diária de um hábito (inclui a Academia de um dia passado)
  'book_completion',  // bônus único de conclusão de livro (Regra #12)
  'unkeyed',          // concessão sem chave informada (só fora do app; nunca idempotente)
]);

const N = XP_CONFIG.XP_PER_LEVEL;

// ── Chaves das recompensas ───────────────────────────────────────────────────
export const xpKeys = Object.freeze({
  habitProgress: (habitId, date, pkg) => `habit:${habitId}:progress:${date}:${pkg}`,
  habitClaim:    (habitId, date)      => `habit:${habitId}:claim:${date}`,
  bookCompletion: (bookId)            => `book:${bookId}:completion`,
});

// ── Conversão nível/XP ↔ total ───────────────────────────────────────────────

/** XP total necessário para chegar ao nível `level` (B(L)). */
export function levelBase(level) {
  return (level * (level - 1) / 2) * N;      // L(L−1) é sempre par: divisão exata
}

/** Nível em que B(L+1) ainda é um inteiro seguro (o total cabe sem arredondar). */
export function isSafeLevel(level) {
  return Number.isSafeInteger(level) && level >= 1 && Number.isSafeInteger(levelBase(level + 1));
}

/** Estado (nível, XP do nível) válido, com números de verdade? */
export function isValidProgress(p) {
  return !!p && isSafeLevel(p.level) && Number.isSafeInteger(p.xp) && p.xp >= 0 && p.xp < p.level * N;
}

/** @param {{level:number, xp:number}} p estado VÁLIDO @returns {number} */
export function toTotal(p) {
  if (!isValidProgress(p)) throw new RangeError('estado de XP inválido');
  return levelBase(p.level) + p.xp;
}

/** @param {number} total inteiro seguro ≥ 0 @returns {{level:number, xp:number}} */
export function fromTotal(total) {
  if (!Number.isSafeInteger(total) || total < 0) throw new RangeError('total de XP inválido');
  // Estimativa pela raiz de L² − L − 2T/N = 0, corrigida com inteiros.
  let level = Math.max(1, Math.floor((1 + Math.sqrt(1 + (8 * total) / N)) / 2));
  while (level > 1 && levelBase(level) > total) level--;
  while (levelBase(level + 1) <= total) level++;
  return { level, xp: total - levelBase(level) };
}

/** Mesmo nível e XP, comparando números estritamente ("7" ≠ 7). */
export function sameProgress(a, b) {
  return !!a && !!b && a.level === b.level && a.xp === b.xp;
}

// ── Documento do livro-razão ────────────────────────────────────────────────

export function createEmptyLedger(createdAt) {
  return { format: LEDGER_FORMAT, version: LEDGER_VERSION, createdAt, events: [], migrations: [] };
}

/** Soma dos eventos (inteiro). */
export function ledgerTotal(ledger) {
  return ledger.events.reduce((sum, e) => sum + e.amount, 0);
}

/**
 * Lê o texto gravado. Qualquer coisa fora do formato é recusada inteira —
 * quem chama nunca regrava um livro-razão ilegível (fica como está, para
 * recuperação).
 * @param {string} text
 * @returns {{ ok: true, ledger: object } | { ok: false, reason: string }}
 */
export function parseLedger(text) {
  let doc;
  try { doc = JSON.parse(text); } catch { return { ok: false, reason: 'json' }; }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return { ok: false, reason: 'not_object' };
  if (doc.format !== LEDGER_FORMAT)   return { ok: false, reason: 'format' };
  if (doc.version !== LEDGER_VERSION) return { ok: false, reason: 'version' };
  if (!Array.isArray(doc.events) || !Array.isArray(doc.migrations)) return { ok: false, reason: 'shape' };
  const keys = new Set();
  let total = 0;
  for (const e of doc.events) {
    if (!isValidEvent(e)) return { ok: false, reason: 'event' };
    if (keys.has(e.key))  return { ok: false, reason: 'duplicate_key' };
    keys.add(e.key);
    total += e.amount;
    if (!Number.isSafeInteger(total)) return { ok: false, reason: 'total' };
  }
  if (total < 0) return { ok: false, reason: 'total' };
  if (doc.migrations.some((m) => !m || typeof m !== 'object' || Array.isArray(m))) return { ok: false, reason: 'migrations' };
  return { ok: true, ledger: doc };
}

export function isValidEvent(e) {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return false;
  if (typeof e.id !== 'string' || !e.id) return false;
  if (typeof e.key !== 'string' || !e.key) return false;
  if (typeof e.createdAt !== 'string') return false;
  if (!XP_EVENT_SOURCES.includes(e.source)) return false;
  if (!Number.isSafeInteger(e.amount)) return false;
  return e.source === 'reconcile' || e.amount >= 0;
}

/**
 * Acrescenta eventos sem repetir chave (idempotência). Puro.
 * @param {object} ledger
 * @param {{ key:string, amount:number, source:string, date?:string, ref?:string }[]} entries
 * @param {{ createdAt:string, newId:() => string }} ctx
 * @returns {{ ledger: object, added: object[], duplicates: string[] }}
 * @throws {TypeError} entrada fora do formato (erro de programação, nunca dado do usuário)
 */
export function appendEvents(ledger, entries, { createdAt, newId }) {
  const seen = new Set(ledger.events.map((e) => e.key));
  const added = [];
  const duplicates = [];
  for (const entry of entries) {
    if (seen.has(entry.key)) { duplicates.push(entry.key); continue; }
    const event = { id: newId(), key: entry.key, amount: entry.amount, source: entry.source, createdAt };
    if (entry.date !== undefined) event.date = entry.date;
    if (entry.ref  !== undefined) event.ref  = entry.ref;
    if (!isValidEvent(event)) throw new TypeError(`evento de XP inválido: ${entry.key}`);
    seen.add(entry.key);
    added.push(event);
  }
  const next = added.length ? { ...ledger, events: [...ledger.events, ...added] } : ledger;
  if (!Number.isSafeInteger(ledgerTotal(next)) || ledgerTotal(next) < 0) throw new RangeError('total de XP inválido');
  return { ledger: next, added, duplicates };
}

/**
 * Situação da cópia em `sched_v2.player` frente ao livro-razão.
 *  - 'in_sync'     — a cópia mostra o que o livro-razão diz.
 *  - 'copy_behind' — a cópia parou num total que o livro-razão já teve
 *                    (a gravação da cópia falhou depois do evento): pode ser
 *                    corrigida a partir do livro-razão, sem perder nada.
 *  - 'diverged'    — a cópia mudou por fora (versão anterior do app, edição
 *                    manual): nada é sobrescrito sem a confirmação do usuário.
 * @param {object} ledger
 * @param {{level:*, xp:*}} shown  nível/XP como o app os mostra (padrões de createPlayer aplicados)
 */
export function assessCopy(ledger, shown) {
  const derived = fromTotal(ledgerTotal(ledger));
  if (sameProgress(shown, derived)) return { state: 'in_sync', derived };
  if (isValidProgress(shown)) {
    // Totais pelos quais o livro-razão passou desde o último ponto de partida.
    const start = _lastBaselineIndex(ledger);
    const shownTotal = toTotal(shown);
    let running = ledger.events.slice(0, start).reduce((s, e) => s + e.amount, 0);
    for (let i = start; i < ledger.events.length; i++) {
      running += ledger.events[i].amount;
      if (running === shownTotal) return { state: 'copy_behind', derived };
    }
  }
  return { state: 'diverged', derived };
}

function _lastBaselineIndex(ledger) {
  for (let i = ledger.events.length - 1; i >= 0; i--) {
    if (ledger.events[i].source === 'migration' || ledger.events[i].source === 'reconcile') return i;
  }
  return 0;
}

// ── Prévia da migração (D14) ─────────────────────────────────────────────────

/**
 * Propõe nível/XP a partir do `sched_v2.player` gravado, sem alterar nada.
 *
 * Política (D14 e condição 5 da Etapa 5, com a correção da Etapa 5): XP
 * negativo vira 0 mantendo o nível; XP positivo acima do limite do nível é
 * convertido pelo total B(L) + xp (o nível sobe, nenhum XP se perde); nível
 * inválido vira 1 com 0 XP.
 * Texto numérico ("7") vira número. Campo ausente usa o padrão de
 * createPlayer() (nível 1, 0 XP) — é o que o app já mostra.
 * Toda mudança de valor é listada em `changes`; `requiresAck` = alguma
 * mudança que não seja só "campo ausente".
 *
 * @param {*} raw sched_v2.player como foi lido (pode faltar)
 * @returns {{ current:{level:*, xp:*}, target:{level:number, xp:number, total:number},
 *             currentTotal:number|null, changes:object[], requiresAck:boolean }}
 */
export function proposeMigration(raw) {
  const changes = [];
  const isObj = raw !== null && typeof raw === 'object' && !Array.isArray(raw);
  if (raw !== undefined && raw !== null && !isObj) {
    changes.push({ field: 'player', code: 'not_object', from: raw, to: null });
  }
  const p = isObj ? raw : {};
  const has = (k) => Object.prototype.hasOwnProperty.call(p, k) && p[k] !== undefined;
  const current = { level: has('level') ? p.level : 1, xp: has('xp') ? p.xp : 0 };

  // Nível
  let level = 1;
  let levelReset = false;
  if (!has('level')) {
    changes.push({ field: 'level', code: 'missing', from: undefined, to: 1 });
  } else {
    const r = _readInt(p.level);
    if (r.ok && isSafeLevel(r.value)) {
      level = r.value;
      if (r.fromText) changes.push({ field: 'level', code: 'numeric_string', from: p.level, to: level });
    } else {
      levelReset = true;
      const code = r.ok ? (r.value < 1 ? 'below_minimum' : 'too_high') : r.code;
      changes.push({ field: 'level', code, from: p.level, to: 1 });
    }
  }

  // XP do nível
  let xp = 0;
  if (!has('xp')) {
    changes.push({ field: 'xp', code: 'missing', from: undefined, to: 0 });
  } else if (levelReset) {
    if (p.xp !== 0) changes.push({ field: 'xp', code: 'level_reset', from: p.xp, to: 0 });
  } else {
    const r = _readInt(p.xp);
    if (!r.ok)                  changes.push({ field: 'xp', code: r.code, from: p.xp, to: 0 });
    else if (r.value < 0)       changes.push({ field: 'xp', code: 'negative', from: p.xp, to: 0 });
    else if (r.value >= level * N) {
      // Correção da Etapa 5: XP positivo acima do limite é progresso legítimo.
      // Converte pelo total (como os ganhos normais fariam), sem perder XP.
      const total = levelBase(level) + r.value;
      if (!Number.isSafeInteger(total)) {
        changes.push({ field: 'xp', code: 'unsafe', from: p.xp, to: 0 });
      } else {
        const t = fromTotal(total);
        changes.push({ field: 'xp', code: 'overflow', from: p.xp, to: t.xp, levelFrom: level, levelTo: t.level, limit: level * N - 1, total });
        level = t.level;
        xp = t.xp;
      }
    } else {
      xp = r.value;
      if (r.fromText) changes.push({ field: 'xp', code: 'numeric_string', from: p.xp, to: xp });
    }
  }

  const target = { level, xp, total: toTotal({ level, xp }) };
  // Total acumulado do estado atual, quando nível e XP são inteiros legíveis
  // (inclui texto numérico e XP acima do limite); null se não houver total.
  const lv = has('level') ? _readInt(p.level) : { ok: true, value: 1 };
  const xv = has('xp') ? _readInt(p.xp) : { ok: true, value: 0 };
  const acc = lv.ok && xv.ok && isSafeLevel(lv.value) && xv.value >= 0 ? levelBase(lv.value) + xv.value : null;
  const currentTotal = acc !== null && Number.isSafeInteger(acc) ? acc : null;
  return {
    current,
    target,
    currentTotal,
    changes,
    requiresAck: changes.some((c) => c.code !== 'missing'),
  };
}

/** Inteiro seguro, em número ou em texto só com dígitos. */
function _readInt(v) {
  if (typeof v === 'string') {
    if (!/^\s*-?\d+\s*$/.test(v)) return { ok: false, code: /^\s*-?\d+(\.\d+)?\s*$/.test(v) ? 'not_integer' : 'not_number' };
    const n = Number(v);
    return Number.isSafeInteger(n) ? { ok: true, value: n, fromText: true } : { ok: false, code: 'unsafe' };
  }
  if (typeof v !== 'number')    return { ok: false, code: 'not_number' };
  if (!Number.isFinite(v))      return { ok: false, code: 'not_finite' };
  if (!Number.isInteger(v))     return { ok: false, code: 'not_integer' };
  if (!Number.isSafeInteger(v)) return { ok: false, code: 'unsafe' };
  return { ok: true, value: v, fromText: false };
}

/**
 * Marcadores de valor 0 para recompensas que já foram pagas antes do
 * livro-razão existir: o XP delas já está dentro do total migrado, e o
 * marcador impede que a mesma chave pague de novo (aqui ou, mais tarde,
 * vinda de outro aparelho).
 * @param {{ habits: {id:string, data:object}[], books: object[] }} sources
 * @returns {{ entries: object[], summary: { claims:number, progress:number, books:number } }}
 */
export function collectPaidMarkers({ habits = [], books = [] }) {
  const entries = [];
  const keys = new Set();
  const summary = { claims: 0, progress: 0, books: 0 };
  const push = (key, kind, extra) => {
    if (keys.has(key)) return;
    keys.add(key);
    summary[kind]++;
    entries.push({ key, amount: 0, source: 'marker', ...extra });
  };
  for (const { id, data } of habits) {
    if (!data) continue;
    for (const d of Array.isArray(data.completedDates) ? data.completedDates : []) {
      if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)) push(xpKeys.habitClaim(id, d), 'claims', { date: d });
    }
    const day = data.progressCheckpointDate;
    const cp  = data.progressCheckpoint;
    if (typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isSafeInteger(cp) && cp > 0) {
      for (let n = 1; n <= Math.min(cp, 1000); n++) push(xpKeys.habitProgress(id, day, n), 'progress', { date: day });
    }
  }
  for (const b of books) {
    const id = typeof b?.id === 'number' ? String(b.id) : b?.id;   // mesma chave que a concessão monta
    if (b && b.xpBonusClaimed === true && typeof id === 'string' && id) push(xpKeys.bookCompletion(id), 'books', { ref: id });
  }
  return { entries, summary };
}
