import { HABIT_CONFIGS } from '../../shared/constants.js';
import { fmtD } from '../../shared/utils.js';
import { classifyKey } from '../../domain/services/storageScope.js';
import { SYNC_TABLES, tableSpec } from '../../domain/services/syncSchema.js';
import { parseLedger, isValidEvent, assessCopy, fromTotal, ledgerTotal } from '../../domain/services/xpLedger.js';
import { canonical, sameContent } from '../../domain/services/syncMerge.js';
import { isCardioDocument, CARDIO_DOC_VERSION } from './cardioRepository.js';

/**
 * Etapa 11b — porta `local` do motor de sincronização (Regra #27).
 *
 * Traduz os documentos de UMA conta (`acct:<id>:<chave>`) em linhas
 * `{ id, deleted, fields }` e grava de volta as linhas recebidas. Interface:
 * `listKeys()`, `getRow(table, id)`, `putRow(table, row)`, `discard(table, id)`
 * (todas assíncronas) e `issues()` (o que foi ignorado, para a tela da 11c).
 *
 * Garantias:
 *  - só a conta aberta: toda chave passa por `keyFor`, que precisa resolver
 *    para o escopo de conta (senão a porta nem é criada). Nunca lê chave
 *    local, de outra conta ou do aparelho;
 *  - toda gravação passa por `canWrite()` (Regra #23) — recusada, lança e
 *    nada muda;
 *  - nada se perde ao gravar: o resto do documento (campos que o app não
 *    conhece, itens ilegíveis, campos acadêmicos antigos de `sched_v2`, nível
 *    e XP do jogador, estado do resgate do hábito) continua como estava;
 *  - documento ilegível nunca é regravado (`putRow` lança, o motor não grava a
 *    base) e nunca gera exclusão: as linhas dele simplesmente não aparecem;
 *  - exclusão: um item apagado no app aparece como exclusão lógica a partir da
 *    última versão conhecida do servidor (a base), com o conteúdo dela (D16).
 *    Só para tabelas editáveis e só com o documento legível e presente — um
 *    documento ausente nunca apaga nada no servidor;
 *  - concorrência: o usuário pode mexer no app a cada `await` (IndexedDB, rede).
 *    Por isso nada lido ANTES de um `await` é usado para gravar depois dele:
 *    `getRow` lê o documento por último, `putRow(…, { expected })` só grava se a
 *    linha ainda é a que o motor leu (senão devolve `false` e o motor refaz a
 *    mesclagem), e a mudança de XP relê tudo depois de gravar o diário;
 *  - id repetido dentro de um documento (dado antigo) fica fora da
 *    sincronização, intacto;
 *  - o que o app não sabe representar e é só de inserção (log de hábito de um
 *    hábito desconhecido, evento de XP fora do formato) não é gravado e vai
 *    para `issues()`; continua no servidor.
 *
 * Limites conhecidos (documentados):
 *  - `habit_logs` e `xp_events` são só de inserção no servidor: um registro de
 *    hábito apagado neste aparelho NÃO sai do servidor nem dos outros
 *    aparelhos (decisão 2 da 11b; resolver na Etapa 13);
 *  - `claimedDate`/checkpoint de progresso do hábito ficam só no aparelho;
 *  - eventos de XP recebidos entram no livro-razão sem mexer na cópia de
 *    nível/XP em `sched_v2`: o boot a corrige (`copy_behind`, Regra #24).
 */

const PROFILE_KEYS = ['name', 'playerClass', 'hasChosenClass', 'focusPath'];
const HABIT_SETTING_KEYS = ['settings', 'streak', 'bestStreak', 'lastCompletedDate'];
const DATE_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const YEAR_RE = /^[0-9]{4}$/;
const MAX_ID = 200;
const MAX_ATTEMPTS = 20;   // linha que muda sem parar: desiste sem gravar (a próxima sincronização refaz)

const COLLECTIONS = Object.freeze({
  books:             { key: 'biblioteca_v1',            path: 'books',      empty: () => ({ books: [] }) },
  reviews:           { key: 'biblioteca_resenhas_v1',   path: 'reviews',    empty: () => ({ reviews: [] }) },
  exercises:         { key: 'musculacao_exercicios_v1', path: 'custom',     empty: () => ({ custom: [] }) },
  workout_plans:     { key: 'musculacao_fichas_v1',     path: 'plans',      empty: () => ({ plans: [] }) },
  workout_sessions:  { key: 'musculacao_sessoes_v1',    path: 'sessions',   empty: () => ({ sessions: [] }) },
  calendar_events:   { key: 'calendar_v1',              path: null,         empty: () => [] },
  notes:             { key: 'diary_v1',                 path: null,         empty: () => [] },
  cardio_activities: { key: 'cardio_v1',                path: 'activities', empty: () => ({ version: CARDIO_DOC_VERSION, activities: [] }), valid: isCardioDocument },
});

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const omit = (o, key) => { const { [key]: _drop, ...rest } = o; return rest; };
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));

/** Id de item sincronizável: texto (ou número) com 1–200 caracteres. */
function idOf(item) {
  if (!isObj(item)) return null;
  const id = typeof item.id === 'string' ? item.id : (typeof item.id === 'number' && Number.isFinite(item.id) ? String(item.id) : null);
  return id && id.length <= MAX_ID ? id : null;
}

export function createLocalSyncSource({ keyFor, canWrite, store, storage = globalThis.localStorage, today = () => fmtD(new Date()), tables = SYNC_TABLES, onWrite = () => {} } = {}) {
  if (typeof keyFor !== 'function' || typeof canWrite !== 'function') throw new Error('keyFor e canWrite são obrigatórios');
  if (!store || typeof store.getBase !== 'function' || typeof store.getMeta !== 'function' || typeof store.commit !== 'function') throw new Error('store (base e meta) é obrigatório');
  // Só o escopo de conta: no modo local (ou com escopo indisponível) a porta nem existe.
  if (classifyKey(keyFor('sched_v2')).mode !== 'account') throw new Error('a sincronização só existe no escopo de conta');

  const HABITS = Object.keys(HABIT_CONFIGS);
  const _issues = [];
  const issue = (table, id, reason) => { if (!_issues.some((i) => i.table === table && i.id === id && i.reason === reason)) _issues.push({ table, id, reason }); };

  // ── Leitura e gravação de um documento ────────────────────────────────────
  /** { state: 'missing' } | { state: 'ok', doc } | { state: 'unreadable' }. Armazenamento indisponível lança. */
  function read(logical, valid = () => true) {
    const raw = storage.getItem(keyFor(logical));
    if (raw === null) return { state: 'missing' };
    let doc;
    try { doc = JSON.parse(raw); } catch { return { state: 'unreadable' }; }
    return valid(doc) ? { state: 'ok', doc } : { state: 'unreadable' };
  }
  function write(logical, doc) {
    if (!canWrite()) throw new Error('tf: esta aba não tem o controle da gravação');
    storage.setItem(keyFor(logical), JSON.stringify(doc));
    // No mesmo instante (sem await): quem guarda cópia em memória (o jogador, em
    // main.js) relê já, antes que um clique grave o valor velho por cima.
    onWrite(logical);
  }
  /** Documento para gravar: o atual, ou um novo se não existe; ilegível lança. */
  function forWrite(logical, valid, empty) {
    const r = read(logical, valid);
    if (r.state === 'unreadable') throw new Error(`tf: ${logical} ilegível — não é regravado`);
    return r.state === 'ok' ? r.doc : empty();
  }

  // ── Coleções simples (um item = uma linha) ────────────────────────────────
  const collValid = (c) => (doc) => (c.valid ? c.valid(doc)
    : c.path === null ? Array.isArray(doc)
    : isObj(doc) && (doc[c.path] === undefined || Array.isArray(doc[c.path])));
  const itemsOf = (c, doc) => (c.path === null ? doc : (doc[c.path] ?? []));

  /** Itens por id; ids repetidos ficam em `dup` (fora da sincronização). */
  function indexItems(items) {
    const byId = new Map();
    const dup = new Set();
    items.forEach((item, index) => {
      const id = idOf(item);
      if (id === null) return;
      if (byId.has(id)) dup.add(id); else byId.set(id, { index, item });
    });
    for (const id of dup) byId.delete(id);
    return { byId, dup };
  }
  const itemRow = (id, item) => ({ id, deleted: false, fields: clone(omit(item, 'id')) });

  /** Exclusão lógica derivada da base (só tabelas editáveis). */
  async function tombstone(table, id) {
    if (tableSpec(tables, table).kind !== 'row') return null;
    const base = await store.getBase(table, id);
    return base ? { id, deleted: true, fields: clone(base.fields ?? {}) } : null;
  }
  /** Campos que só o servidor conhece (fora da lista permitida) voltam como estão na base. */
  async function serverExtras(table, id, allowed) {
    const base = await store.getBase(table, id);
    const out = {};
    if (base && isObj(base.fields)) for (const [k, v] of Object.entries(base.fields)) if (!allowed.includes(k)) out[k] = clone(v);
    return out;
  }

  // Perfil só sobe depois da escolha da classe (decisão 3 da 11b): antes disso,
  // o jogador padrão de um aparelho novo nunca sobrescreve o perfil da conta
  // — o aparelho só recebe.
  const hasProfile = (doc) => isObj(doc.player) && doc.player.hasChosenClass === true;

  // ── Hábitos ───────────────────────────────────────────────────────────────
  const habitKey = (h) => HABIT_CONFIGS[h].storageKey;
  const habitDoc = (h) => read(habitKey(h), isObj);
  const habitForWrite = (h) => forWrite(habitKey(h), isObj, () => ({}));
  const isHabit = (h) => typeof h === 'string' && Object.prototype.hasOwnProperty.call(HABIT_CONFIGS, h);
  function parseDayId(id) {
    const i = typeof id === 'string' ? id.indexOf(':') : -1;
    if (i < 0) return null;
    const h = id.slice(0, i), d = id.slice(i + 1);
    return isHabit(h) && DATE_RE.test(d) ? { h, d } : null;
  }
  const daysOf = (doc) => (Array.isArray(doc.completedDates) ? doc.completedDates.filter((d) => typeof d === 'string' && DATE_RE.test(d)) : []);
  /** Logs de todos os hábitos por id (id repetido entre hábitos fica fora). */
  function indexLogs() {
    const byId = new Map();
    const dup = new Set();
    for (const h of HABITS) {
      const r = habitDoc(h);
      if (r.state !== 'ok' || !Array.isArray(r.doc.logs)) continue;
      r.doc.logs.forEach((log, index) => {
        const id = idOf(log);
        if (id === null) return;
        if (byId.has(id)) dup.add(id); else byId.set(id, { h, index, log });
      });
    }
    for (const id of dup) byId.delete(id);
    return { byId, dup };
  }

  // ── Livro-razão de XP ─────────────────────────────────────────────────────
  function readLedger() {
    const raw = storage.getItem(keyFor('xp_ledger_v1'));
    if (raw === null) return { state: 'missing' };
    const p = parseLedger(raw);
    return p.ok ? { state: 'ok', doc: p.ledger } : { state: 'unreadable' };
  }

  // ── Cópia de nível/XP depois de uma mudança de XP vinda da sincronização ──
  // (item 1 da 11b). Receber ou descartar um evento muda o total do
  // livro-razão; se a cópia em sched_v2 estava coerente (assessCopy ≠
  // 'diverged'), ela é recalculada a partir do livro-razão — senão o boot a
  // veria como alterada por fora. São duas gravações (livro-razão, cópia):
  // antes delas um diário vai para o IndexedDB da conta (meta
  // `xp_copy_fix`), e `recoverXpCopy()` termina ou descarta a operação
  // interrompida. Cópia já divergente: só o livro-razão muda e a Regra #24
  // decide no boot. A 11c chama recoverXpCopy() no boot, ANTES da
  // verificação do livro-razão.
  const sameC = (a, b) => canonical(a) === canonical(b);   // sem depender da ordem das chaves
  const JOURNAL = 'xp_copy_fix';
  /** Impressão do livro-razão inteiro (não só o total): hash do JSON canônico + total + nº de eventos. */
  function ledgerPrint(L) {
    const text = canonical(L);
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    const hash = ((h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0'));
    return { hash, length: text.length, total: ledgerTotal(L), events: L.events.length };
  }
  const rawCopy = (player) => ({ level: player.level ?? null, xp: player.xp ?? null });
  /**
   * Cópia do jogador para acertar nível/XP. `sched_v2` ausente ou sem
   * `player` = o jogador padrão que o app já mostra (nível 1, 0 XP: main.js
   * mescla com createPlayer) — a gravação cria só a estrutura mínima
   * `{ player: { level, xp } }`, sem `hasChosenClass` (o onboarding continua).
   * Ilegível, ou `player` que não é objeto → null: nunca regravado.
   */
  function readPlayer() {
    const s = read('sched_v2', isObj);
    if (s.state === 'missing') return { doc: {}, player: {} };
    if (s.state !== 'ok') return null;
    if (s.doc.player === undefined) return { doc: s.doc, player: {} };
    return isObj(s.doc.player) ? { doc: s.doc, player: s.doc.player } : null;
  }
  function writeCopy(doc, to) {
    write('sched_v2', { ...doc, player: { ...doc.player, level: to.level, xp: to.xp } });
  }
  const rawXp = () => [storage.getItem(keyFor('xp_ledger_v1')), storage.getItem(keyFor('sched_v2'))];
  /**
   * Muda o livro-razão (`change(livro) → novo livro`, ou null = nada a fazer) e
   * a cópia. Gravar o diário devolve o controle ao navegador: se nesse meio o
   * usuário ganhou XP ou editou o jogador, o que foi lido antes está velho —
   * nada é gravado e tudo é refeito sobre o estado atual. Depois da conferência
   * não há mais `await` até as duas gravações, então nada entra no meio.
   */
  async function changeLedger(change) {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const [rawLedger, rawSched] = rawXp();
      const L = readLedger();
      // Sem livro-razão legível não há onde pôr o evento: falha fechada (a
      // conta cria o livro-razão no boot, antes de sincronizar — 11c).
      if (L.state !== 'ok') throw new Error('tf: livro-razão de XP ausente ou ilegível');
      const before = L.doc;
      const next = change(before);
      if (!next) return;
      const p = readPlayer();
      const shown = p ? { level: p.player.level ?? 1, xp: p.player.xp ?? 0 } : null;   // padrões de createPlayer
      const coherent = !!shown && assessCopy(before, shown).state !== 'diverged';
      const to = fromTotal(ledgerTotal(next));
      if (!coherent || sameC(rawCopy(p.player), to)) { write('xp_ledger_v1', next); return; }
      const journal = { v: 1, at: new Date().toISOString(), ledgerBefore: ledgerPrint(before), ledgerAfter: ledgerPrint(next), copyBefore: rawCopy(p.player), copyAfter: { level: to.level, xp: to.xp } };
      await store.commit({ meta: { [JOURNAL]: journal } });
      const now = rawXp();
      if (now[0] === rawLedger && now[1] === rawSched) {
        write('xp_ledger_v1', next);
        writeCopy(p.doc, to);
        await store.commit({ meta: { [JOURNAL]: null } });
        return;
      }
      await store.commit({ meta: { [JOURNAL]: null } });
    }
    throw new Error('tf: o XP mudou durante a sincronização — nada foi gravado por cima');
  }
  /**
   * Termina (ou descarta) uma mudança de XP interrompida. Só age quando o que
   * está gravado bate EXATAMENTE com um dos pontos da operação; qualquer outra
   * coisa (alteração por outro caminho) → nada é sobrescrito, o diário sai e a
   * Regra #24 decide no boot.
   * @returns {Promise<{ state: 'none'|'completed'|'already_done'|'not_started'|'ambiguous' }>}
   */
  async function recoverXpCopy() {
    const j = await store.getMeta(JOURNAL);
    if (!j) return { state: 'none' };
    const L = readLedger();
    const p = readPlayer();
    const cur = L.state === 'ok' ? ledgerPrint(L.doc) : null;
    const copy = p ? rawCopy(p.player) : null;
    let state = 'ambiguous';
    if (cur && copy && sameC(cur, j.ledgerAfter) && sameC(copy, j.copyBefore)) {
      writeCopy(p.doc, j.copyAfter);
      state = 'completed';
    } else if (cur && copy && sameC(cur, j.ledgerAfter) && sameC(copy, j.copyAfter)) state = 'already_done';
    else if (cur && copy && sameC(cur, j.ledgerBefore) && sameC(copy, j.copyBefore)) state = 'not_started';
    if (state === 'ambiguous') issue('xp_events', '', 'xp_copy_fix_ambiguous');
    await store.commit({ meta: { [JOURNAL]: null } });
    return { state };
  }

  // ── Metas de leitura ──────────────────────────────────────────────────────
  const bibValid = (doc) => isObj(doc) && (doc.goalBooksByYear === undefined || isObj(doc.goalBooksByYear));
  const year = () => String(today()).slice(0, 4);
  const validGoal = (g) => Number.isSafeInteger(g) && g >= 1;
  const goalKeys = (y) => (y === year() ? ['bookIds', 'goal'] : ['bookIds']);

  // ── Porta ─────────────────────────────────────────────────────────────────
  async function listKeys() {
    const out = [];
    const add = (table, id) => out.push({ table, id });
    for (const [table, c] of Object.entries(COLLECTIONS)) {
      const r = read(c.key, collValid(c));
      if (r.state !== 'ok') continue;
      for (const id of indexItems(itemsOf(c, r.doc)).byId.keys()) add(table, id);
    }
    const s = read('sched_v2', isObj);
    if (s.state === 'ok' && hasProfile(s.doc)) add('profile', 'me');
    for (const h of HABITS) {
      const r = habitDoc(h);
      if (r.state !== 'ok') continue;
      add('habit_settings', h);
      for (const d of new Set(daysOf(r.doc))) add('habit_days', `${h}:${d}`);
    }
    for (const id of indexLogs().byId.keys()) add('habit_logs', id);
    const L = readLedger();
    if (L.state === 'ok') for (const e of L.doc.events) add('xp_events', e.id);
    const b = read('biblioteca_v1', bibValid);
    if (b.state === 'ok') {
      const years = new Set(Object.entries(b.doc.goalBooksByYear ?? {}).filter(([y, v]) => YEAR_RE.test(y) && Array.isArray(v)).map(([y]) => y));
      if (validGoal(b.doc.annualGoal)) years.add(year());
      for (const y of years) add('reading_goals', y);
    }
    return out.filter((k) => tables.some((t) => t.table === k.table));
  }

  async function getRow(table, id) {
    tableSpec(tables, table);
    const c = COLLECTIONS[table];
    if (c) {
      const r = read(c.key, collValid(c));
      if (r.state !== 'ok') return null;                                   // ausente/ilegível: nunca vira exclusão
      const { byId, dup } = indexItems(itemsOf(c, r.doc));
      if (dup.has(id)) return null;
      const hit = byId.get(id);
      if (hit) return itemRow(id, hit.item);
      const gone = await tombstone(table, id);
      // O documento pode ter mudado enquanto a base era lida: vale o de agora.
      const again = read(c.key, collValid(c));
      if (again.state !== 'ok') return null;
      const ix = indexItems(itemsOf(c, again.doc));
      if (ix.dup.has(id)) return null;
      return ix.byId.has(id) ? itemRow(id, ix.byId.get(id).item) : gone;
    }
    if (table === 'profile') {
      if (id !== 'me') return null;
      const extras = await serverExtras(table, id, PROFILE_KEYS);           // antes: a leitura local é a última
      const r = read('sched_v2', isObj);
      if (r.state !== 'ok' || !hasProfile(r.doc)) return null;
      return { id, deleted: false, fields: { ...extras, ...clone(pick(r.doc.player, PROFILE_KEYS)) } };
    }
    if (table === 'habit_settings') {
      if (!isHabit(id)) return null;
      const extras = await serverExtras(table, id, HABIT_SETTING_KEYS);
      const r = habitDoc(id);
      if (r.state !== 'ok') return null;
      return { id, deleted: false, fields: { ...extras, ...clone(pick(r.doc, HABIT_SETTING_KEYS)) } };
    }
    if (table === 'habit_days') {
      const p = parseDayId(id);
      if (!p) return null;
      const r = habitDoc(p.h);
      return r.state === 'ok' && daysOf(r.doc).includes(p.d) ? { id, deleted: false, fields: {} } : null;
    }
    if (table === 'habit_logs') {
      const hit = indexLogs().byId.get(id);
      return hit ? { id, deleted: false, fields: { ...clone(omit(hit.log, 'id')), habit: hit.h } } : null;
    }
    if (table === 'xp_events') {
      const L = readLedger();
      const e = L.state === 'ok' ? L.doc.events.find((ev) => ev.id === id) : null;
      return e ? { id, deleted: false, fields: clone(omit(e, 'id')) } : null;
    }
    if (table === 'reading_goals') {
      if (!YEAR_RE.test(id)) return null;
      const extras = await serverExtras(table, id, goalKeys(id));
      const gone = await tombstone(table, id);
      const r = read('biblioteca_v1', bibValid);
      if (r.state !== 'ok') return null;
      const shelf = (r.doc.goalBooksByYear ?? {})[id];
      const fields = {};
      if (Array.isArray(shelf)) fields.bookIds = clone(shelf);
      if (id === year() && validGoal(r.doc.annualGoal)) fields.goal = r.doc.annualGoal;
      if (!Object.keys(fields).length) return gone;
      return { id, deleted: false, fields: { ...extras, ...fields } };
    }
    return null;
  }

  /**
   * Grava uma linha. Com `expected` (a linha que o motor leu, ou null), só
   * grava se ela ainda é a mesma: devolve `false`, sem gravar, se o usuário a
   * mudou nesse meio. Entre a conferência e a gravação não há `await` real.
   */
  async function putRow(table, row, { expected } = {}) {
    if (expected !== undefined && !sameContent(await getRow(table, row?.id), expected)) return false;
    await applyRow(table, row);
    return true;
  }

  async function applyRow(table, row) {
    tableSpec(tables, table);
    if (!row || typeof row.id !== 'string' || !isObj(row.fields)) throw new Error(`tf: linha inválida para ${table}`);
    const { id } = row;
    const deleted = row.deleted === true;
    const c = COLLECTIONS[table];
    if (c) {
      const doc = forWrite(c.key, collValid(c), c.empty);
      const items = itemsOf(c, doc);
      const { byId, dup } = indexItems(items);
      if (dup.has(id)) { issue(table, id, 'duplicate_local_id'); return; }   // ambíguo: não mexe
      const hit = byId.get(id);
      let next;
      if (deleted) {
        if (!hit) return;
        next = items.filter((_, i) => i !== hit.index);
      } else {
        const fields = omit(clone(row.fields), 'id');
        const item = { id: hit ? hit.item.id : id, ...fields };                // o id guardado mantém o tipo
        if (hit && same(hit.item, item)) return;
        next = hit ? items.map((it, i) => (i === hit.index ? item : it)) : [...items, item];
      }
      write(c.key, c.path === null ? next : { ...doc, [c.path]: next });
      return;
    }
    if (table === 'profile') {
      if (id !== 'me') throw new Error('tf: perfil só com id me');
      if (deleted) return;                                                  // o perfil nunca é apagado
      const doc = forWrite('sched_v2', isObj, () => ({}));
      const player = isObj(doc.player) ? doc.player : {};
      // Só os 4 campos (nunca nível/XP nem outro), na ordem em que já estavam.
      const nextPlayer = { ...player };
      for (const k of PROFILE_KEYS) {
        if (row.fields[k] !== undefined) nextPlayer[k] = clone(row.fields[k]); else delete nextPlayer[k];
      }
      if (same(player, nextPlayer)) return;
      write('sched_v2', { ...doc, player: nextPlayer });
      return;
    }
    if (table === 'habit_settings') {
      if (!isHabit(id)) throw new Error(`tf: hábito desconhecido: ${id}`);
      if (deleted) return;
      const doc = habitForWrite(id);
      const next = { ...doc };
      for (const k of HABIT_SETTING_KEYS) {
        if (row.fields[k] !== undefined) next[k] = clone(row.fields[k]); else delete next[k];
      }
      if (!same(doc, next)) write(habitKey(id), next);
      return;
    }
    if (table === 'habit_days') {
      const p = parseDayId(id);
      if (!p) { issue(table, id, 'unknown_habit_or_date'); return; }
      if (deleted) return;
      const doc = habitForWrite(p.h);
      if (doc.completedDates !== undefined && !Array.isArray(doc.completedDates)) throw new Error(`tf: ${habitKey(p.h)}.completedDates ilegível`);
      const days = doc.completedDates ?? [];
      if (days.includes(p.d)) return;
      // Dia concluído em outro aparelho = missão já resgatada nesse dia: sem isto
      // a tela daqui a mostraria pendente (o XP não pagaria de novo, mas confunde).
      // `claimedDate` só anda para a frente e nunca é enviado.
      const claimed = typeof doc.claimedDate === 'string' && DATE_RE.test(doc.claimedDate) && doc.claimedDate > p.d ? doc.claimedDate : p.d;
      write(habitKey(p.h), { ...doc, completedDates: [...days, p.d], claimedDate: claimed });
      return;
    }
    if (table === 'habit_logs') {
      if (deleted) return;
      const h = row.fields.habit;
      if (!isHabit(h)) { issue(table, id, 'unknown_habit'); return; }
      const { byId, dup } = indexLogs();
      if (dup.has(id)) { issue(table, id, 'duplicate_local_id'); return; }
      const log = { id, ...omit(omit(clone(row.fields), 'habit'), 'id') };
      const hit = byId.get(id);
      if (hit && hit.h !== h) { issue(table, id, 'log_in_other_habit'); return; }
      const doc = habitForWrite(h);
      if (doc.logs !== undefined && !Array.isArray(doc.logs)) throw new Error(`tf: ${habitKey(h)}.logs ilegível`);
      const logs = doc.logs ?? [];
      if (hit && same(hit.log, { ...log, id: hit.log.id })) return;
      const next = hit ? logs.map((l, i) => (i === hit.index ? { ...log, id: hit.log.id } : l)) : [...logs, log];
      write(habitKey(h), { ...doc, logs: next });
      return;
    }
    if (table === 'xp_events') {
      if (deleted) return;
      await recoverXpCopy();
      const event = { id, ...omit(clone(row.fields), 'id') };
      await changeLedger((doc) => {
        if (!isValidEvent(event)) { issue(table, id, 'invalid_event'); return null; }
        // A mesma chave com outro id (o mesmo XP registrado em outro aparelho):
        // vale a do servidor — o XP nunca é contado duas vezes.
        const events = doc.events.filter((e) => e.id !== id && e.key !== event.key);
        const at = doc.events.findIndex((e) => e.id === id);
        if (at >= 0 && same(doc.events[at], event)) return null;
        const nextEvents = at >= 0 ? doc.events.map((e) => (e.id === id ? event : e)).filter((e) => e.id === id || e.key !== event.key) : [...events, event];
        const next = { ...doc, events: nextEvents };
        if (!parseLedger(JSON.stringify(next)).ok) { issue(table, id, 'invalid_total'); return null; }
        return next;
      });
      return;
    }
    if (table === 'reading_goals') {
      if (!YEAR_RE.test(id)) throw new Error(`tf: ano inválido: ${id}`);
      const doc = forWrite('biblioteca_v1', bibValid, () => ({}));
      const shelves = { ...(doc.goalBooksByYear ?? {}) };
      const next = { ...doc };
      if (deleted || !Array.isArray(row.fields.bookIds)) delete shelves[id];
      else shelves[id] = clone(row.fields.bookIds);
      if (Object.keys(shelves).length || doc.goalBooksByYear !== undefined) next.goalBooksByYear = shelves;
      // Só a linha do ano atual muda a meta; linha histórica nunca. Sem meta válida, fica a local.
      if (!deleted && id === year() && validGoal(row.fields.goal)) next.annualGoal = row.fields.goal;
      if (!same(doc, next)) write('biblioteca_v1', next);
      return;
    }
    throw new Error(`tf: tabela sem tradução local: ${table}`);
  }

  async function discard(table, id) {
    tableSpec(tables, table);
    const c = COLLECTIONS[table];
    if (c) return putRow(table, { id, deleted: true, fields: {} });
    if (table === 'xp_events') {
      await recoverXpCopy();
      await changeLedger((doc) => (doc.events.some((e) => e.id === id) ? { ...doc, events: doc.events.filter((e) => e.id !== id) } : null));
      return;
    }
    if (table === 'habit_logs') {
      const hit = indexLogs().byId.get(id);
      if (!hit) return;
      const doc = habitForWrite(hit.h);
      write(habitKey(hit.h), { ...doc, logs: doc.logs.filter((_, i) => i !== hit.index) });
      return;
    }
    if (table === 'habit_days') {
      const p = parseDayId(id);
      if (!p) return;
      const doc = habitForWrite(p.h);
      if (!Array.isArray(doc.completedDates) || !doc.completedDates.includes(p.d)) return;
      write(habitKey(p.h), { ...doc, completedDates: doc.completedDates.filter((d) => d !== p.d) });
      return;
    }
    throw new Error(`tf: ${table} não se descarta`);
  }

  return { listKeys, getRow, putRow, discard, recoverXpCopy, issues: () => clone(_issues) };
}
