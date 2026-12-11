// Etapa 11b — testes da porta local (adapters/driven/localSyncSource.js) e do
// motor com ela, contra o servidor falso com as regras da 11a (formato dos ids
// e ofensiva histórica). Exporta [nome, fn] para o placar de
// tests/domain.test.js. Sem rede, sem navegador: um localStorage em memória
// que registra toda chave acessada.
import assert from 'node:assert/strict';
import { createLocalSyncSource } from '../../adapters/driven/localSyncSource.js';
import { makeSyncUseCases } from '../../application/useCases/syncUseCases.js';
import { scopedKey, LOCAL_SCOPE } from '../../domain/services/storageScope.js';
import { createEmptyLedger, parseLedger, assessCopy, fromTotal } from '../../domain/services/xpLedger.js';
import { createFakeSupabase } from '../fakes/fakeSupabase.mjs';
import { createMemoryLocal, createMemoryStore } from '../fakes/memorySync.mjs';

export const localSyncTests = [];
const t = (name, fn) => localSyncTests.push([name, fn]);

const ACC = '11111111-2222-4333-8444-555555555555';
const OTHER = '99999999-2222-4333-8444-555555555555';
const TODAY = '2026-12-09';
const keyFor = (k) => scopedKey({ mode: 'account', accountId: ACC }, k);
const AT = '2026-12-09T10:00:00.000Z';

function memStorage(init = {}) {
  const map = new Map(Object.entries(init));
  const log = [];
  return {
    map, log,
    getItem(k) { log.push(['get', k]); return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { log.push(['set', k]); map.set(k, String(v)); },
    removeItem(k) { log.push(['remove', k]); map.delete(k); },
  };
}
const ev = (id, key, amount, source = 'habit_claim', extra = {}) => ({ id, key, amount, source, createdAt: AT, ...extra });
function ledger(events, migrations = [{ kind: 'initial', at: AT, auto: true, original: { level: 1, xp: 0 } }]) {
  return { ...createEmptyLedger(AT), events, migrations };
}

/** Uma conta com um pouco de tudo (inclusive o que precisa ser preservado). */
function seed() {
  return {
    sched_v2: {
      player: { name: 'Ana', playerClass: 'mago', level: 2, xp: 15, hasChosenClass: true, focusPath: 'inteligencia' },
      // campos do sistema acadêmico removido: nunca sobem e nunca somem
      tasks: [{ id: 't1', name: 'Prova' }], schedule: { a: 1 }, grades: [9], cfg: { x: 1 }, xpAwarded: { s1: true },
    },
    habit_water_v1: {
      logs: [{ id: 'l1', date: '2026-12-08', amount: 250, createdAt: AT, sourceBookId: null }, { semId: true }],
      streak: 3, bestStreak: 5, lastCompletedDate: '2026-12-08', claimedDate: '2026-12-08',
      completedDates: ['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-08', 'lixo'],
      progressCheckpointDate: '2026-12-08', progressCheckpoint: 2, settings: { enabled: true, goalAmount: 2500 },
    },
    habit_leitura_v1: { logs: [{ id: 'l2', date: '2026-12-08', amount: 20, createdAt: AT, sourceBookId: 'b1' }], streak: 0, bestStreak: 0, lastCompletedDate: null, completedDates: [] },
    biblioteca_v1: {
      books: [{ id: 'b1', title: 'Duna', author: 'Herbert', totalPages: 600, pagesRead: 20, extraDoFuturo: { a: 1 } }, 'item ilegível', { id: 'b2', title: 'Outro' }],
      annualGoal: 12, goalBooksByYear: { 2025: ['b2'], 2026: ['b1'] }, campoDesconhecido: 'fica',
    },
    biblioteca_resenhas_v1: { reviews: [{ id: 'r1', bookId: 'b1', text: '<img src=x onerror=alert(1)>', page: null }] },
    musculacao_exercicios_v1: { custom: [{ id: 'x1', name: 'Remada', muscleGroups: ['costas'], isCustom: true }] },
    musculacao_fichas_v1: { plans: [{ id: 'p1', name: 'A', exercises: [{ exerciseId: 'x1', targetSets: 3, targetReps: 10 }] }] },
    musculacao_sessoes_v1: { sessions: [{ id: 's1', planId: 'p1', status: 'finalizado', entries: [{ id: 'e1', sets: [{ id: 'z1', reps: 10 }] }], notes: '' }] },
    calendar_v1: [{ id: 57, title: 'Evento antigo com id numérico' }, { id: 'c2', title: 'Novo' }],
    diary_v1: [{ id: 'n1', text: 'oi', createdAt: AT }],
    cardio_v1: { version: 1, activities: [{ id: 'k1', type: 'corrida', date: '2026-12-08', distanceM: 5000, durationS: 1800, notes: '' }] },
    xp_ledger_v1: ledger([ev('e0', 'migration:initial', 115, 'migration')]),
  };
}
function account(docs = seed(), extra = {}) {
  const init = { ...extra };
  for (const [k, v] of Object.entries(docs)) init[keyFor(k)] = typeof v === 'string' ? v : JSON.stringify(v);
  return memStorage(init);
}
function source(storage, { store = createMemoryStore(), canWrite = () => true, today = () => TODAY } = {}) {
  return createLocalSyncSource({ keyFor, canWrite, store, storage, today });
}
const docOf = (storage, k) => JSON.parse(storage.map.get(keyFor(k)) ?? 'null');
async function allRows(local) {
  const out = {};
  for (const { table, id } of await local.listKeys()) out[`${table}:${id}`] = await local.getRow(table, id);
  return out;
}

// ═══════════════════════════ Escopo e portões ══════════════════════════════
t('porta local: só existe no escopo de conta (modo local e escopo bloqueado recusam)', () => {
  const store = createMemoryStore();
  assert.throws(() => createLocalSyncSource({ keyFor: (k) => scopedKey(LOCAL_SCOPE, k), canWrite: () => true, store, storage: memStorage() }), /escopo de conta/);
  assert.throws(() => createLocalSyncSource({ keyFor: (k) => scopedKey({ mode: 'blocked' }, k), canWrite: () => true, store, storage: memStorage() }));
  assert.throws(() => createLocalSyncSource({ keyFor, store, storage: memStorage() }), /canWrite/);
});

t('porta local: nunca lê nem grava chave local, de outra conta ou do aparelho', async () => {
  const docs = seed();
  const extra = {};
  for (const [k, v] of Object.entries(docs)) {
    extra[k] = JSON.stringify(v);                                                  // modo local
    extra[scopedKey({ mode: 'account', accountId: OTHER }, k)] = JSON.stringify(v); // outra conta
  }
  extra.theme = 'dark'; extra.tf_owner = 'x'; extra.tf_auth_v1 = '{}';
  const storage = account(docs, extra);
  const before = new Map(storage.map);
  const local = source(storage);
  const rows = await allRows(local);
  for (const [k, row] of Object.entries(rows)) await local.putRow(k.slice(0, k.indexOf(':')), { ...row, fields: { ...row.fields } });
  await local.putRow('books', { id: 'novo', deleted: false, fields: { title: 'Novo' } });
  const touched = [...new Set(storage.log.map(([, k]) => k))];
  assert.ok(touched.length > 0);
  for (const k of touched) assert.ok(k.startsWith(`acct:${ACC}:`), `acessou ${k}`);
  for (const [k, v] of before) if (!k.startsWith(`acct:${ACC}:`)) assert.equal(storage.map.get(k), v, `${k} mudou`);
});

t('porta local: gravação recusada pelo controle de aba lança e não muda nada', async () => {
  const storage = account();
  const before = new Map(storage.map);
  const local = source(storage, { canWrite: () => false });
  for (const [table, row] of [
    ['books', { id: 'b9', deleted: false, fields: { title: 'X' } }],
    ['profile', { id: 'me', deleted: false, fields: { name: 'Bia' } }],
    ['habit_days', { id: 'water:2026-12-09', deleted: false, fields: {} }],
    ['xp_events', { id: 'e9', deleted: false, fields: { key: 'k9', amount: 5, source: 'habit_claim', createdAt: AT } }],
    ['reading_goals', { id: '2026', deleted: false, fields: { goal: 30, bookIds: [] } }],
  ]) await assert.rejects(() => local.putRow(table, row), /controle/, table);
  assert.deepEqual(storage.map, before);
});

// ═══════════════════════════ Ida e volta ═══════════════════════════════════
t('ida e volta: reler e regravar todas as linhas não muda um byte (nenhuma gravação)', async () => {
  const storage = account();
  const before = new Map(storage.map);
  const local = source(storage);
  const rows = await allRows(local);
  storage.log.length = 0;
  for (const [k, row] of Object.entries(rows)) await local.putRow(k.slice(0, k.indexOf(':')), row);
  assert.equal(storage.log.filter(([op]) => op === 'set').length, 0);
  assert.deepEqual(storage.map, before);
});

t('ida e volta: cada tabela aparece com o id e os campos esperados', async () => {
  const rows = await allRows(source(account()));
  const ids = Object.keys(rows).sort();
  assert.deepEqual(ids, [
    'books:b1', 'books:b2', 'calendar_events:57', 'calendar_events:c2', 'cardio_activities:k1',
    'exercises:x1',
    'habit_days:water:2026-12-06', 'habit_days:water:2026-12-07', 'habit_days:water:2026-12-08',
    'habit_logs:l1', 'habit_logs:l2',
    'habit_settings:academia', 'habit_settings:creatina', 'habit_settings:leitura', 'habit_settings:water',
    'notes:n1', 'profile:me', 'reading_goals:2025', 'reading_goals:2026', 'reviews:r1',
    'workout_plans:p1', 'workout_sessions:s1', 'xp_events:e0',
  ].filter((k) => !/habit_settings:(academia|creatina)/.test(k)));   // sem documento, sem linha
  assert.deepEqual(rows['profile:me'].fields, { name: 'Ana', playerClass: 'mago', hasChosenClass: true, focusPath: 'inteligencia' });
  assert.deepEqual(rows['habit_settings:water'].fields, { settings: { enabled: true, goalAmount: 2500 }, streak: 3, bestStreak: 5, lastCompletedDate: '2026-12-08' });
  assert.deepEqual(rows['habit_logs:l1'].fields, { date: '2026-12-08', amount: 250, createdAt: AT, sourceBookId: null, habit: 'water' });
  assert.deepEqual(rows['xp_events:e0'].fields, { key: 'migration:initial', amount: 115, source: 'migration', createdAt: AT });
  assert.deepEqual(rows['reading_goals:2026'].fields, { bookIds: ['b1'], goal: 12 });
  assert.deepEqual(rows['reading_goals:2025'].fields, { bookIds: ['b2'] });
  assert.deepEqual(rows['books:b1'].fields, { title: 'Duna', author: 'Herbert', totalPages: 600, pagesRead: 20, extraDoFuturo: { a: 1 } });
  assert.equal(rows['reviews:r1'].fields.text, '<img src=x onerror=alert(1)>', 'o texto vai como está (o escape é da tela)');
});

t('privacidade: o perfil sobe só nome, classe, escolha da classe e caminho — nunca nível, XP ou campos acadêmicos', async () => {
  const rows = await allRows(source(account()));
  const all = JSON.stringify(rows);
  for (const banned of ['tasks', 'schedule', 'grades', 'cfg', 'xpAwarded', 'Prova', '"level"', '"xp"', 'claimedDate', 'progressCheckpoint']) {
    assert.ok(!all.includes(banned), `${banned} subiria`);
  }
});

t('ida e volta: um aparelho vazio que recebe as linhas fica com os mesmos dados', async () => {
  const a = account();
  const rows = await allRows(source(a));
  const b = account({ xp_ledger_v1: ledger([]) });
  const lb = source(b);
  for (const [k, row] of Object.entries(rows)) await lb.putRow(k.slice(0, k.indexOf(':')), row);
  assert.deepEqual(await allRows(lb), rows);
  // coleções: os mesmos itens válidos, na mesma ordem
  assert.deepEqual(docOf(b, 'calendar_v1'), docOf(a, 'calendar_v1').map((e) => ({ ...e, id: String(e.id) })));
  assert.deepEqual(docOf(b, 'musculacao_sessoes_v1'), docOf(a, 'musculacao_sessoes_v1'));
  assert.deepEqual(docOf(b, 'cardio_v1'), docOf(a, 'cardio_v1'));
  // item 1: o XP recebido (115) também acerta a cópia de nível/XP, que estava coerente (padrão 1/0, livro-razão vazio)
  assert.deepEqual(docOf(b, 'sched_v2'), { player: { name: 'Ana', playerClass: 'mago', hasChosenClass: true, focusPath: 'inteligencia', level: 2, xp: 15 } });
  assert.deepEqual(docOf(b, 'habit_water_v1').completedDates, ['2026-12-06', '2026-12-07', '2026-12-08']);
  assert.deepEqual(docOf(b, 'biblioteca_v1').goalBooksByYear, { 2025: ['b2'], 2026: ['b1'] });
  assert.equal(docOf(b, 'biblioteca_v1').annualGoal, 12);
  assert.ok(parseLedger(b.map.get(keyFor('xp_ledger_v1'))).ok);
});

// ═══════════════════════════ Preservação ═══════════════════════════════════
t('preservação: perfil recebido só troca os 4 campos — nível, XP e campos acadêmicos ficam', async () => {
  const s = account();
  const before = docOf(s, 'sched_v2');
  await source(s).putRow('profile', { id: 'me', deleted: false, fields: { name: 'Bia', playerClass: 'guerreiro', hasChosenClass: true, level: 99, xp: 5, tasks: 'hack' } });
  const after = docOf(s, 'sched_v2');
  // focusPath ausente na linha = caminho não escolhido na conta; nível/XP e o resto ficam
  assert.deepEqual(after.player, { name: 'Bia', playerClass: 'guerreiro', level: 2, xp: 15, hasChosenClass: true });
  for (const k of ['tasks', 'schedule', 'grades', 'cfg', 'xpAwarded']) assert.deepEqual(after[k], before[k], k);
  // exclusão de perfil nunca apaga nada
  const text = s.map.get(keyFor('sched_v2'));
  await source(s).putRow('profile', { id: 'me', deleted: true, fields: {} });
  assert.equal(s.map.get(keyFor('sched_v2')), text);
});

t('preservação: campos que só o servidor conhece voltam como estão (nunca apagados por este aparelho)', async () => {
  const s = account();
  const store = createMemoryStore();
  await store.commit({ bases: [{ key: 'profile:me', table: 'profile', id: 'me', version: 3, deleted: false, fields: { name: 'Ana', avatar: 'novo' } }] });
  const row = await source(s, { store }).getRow('profile', 'me');
  assert.equal(row.fields.avatar, 'novo');
  assert.equal(row.fields.name, 'Ana', 'o valor local prevalece nos campos permitidos');
});

t('preservação: item recebido mantém o resto do documento (itens ilegíveis, campos desconhecidos, meta e estante)', async () => {
  const s = account();
  await source(s).putRow('books', { id: 'b2', deleted: false, fields: { title: 'Outro (editado)', novo: 1 } });
  const d = docOf(s, 'biblioteca_v1');
  assert.deepEqual(d.books, [seed().biblioteca_v1.books[0], 'item ilegível', { id: 'b2', title: 'Outro (editado)', novo: 1 }]);
  assert.equal(d.campoDesconhecido, 'fica');
  assert.equal(d.annualGoal, 12);
  assert.deepEqual(d.goalBooksByYear, seed().biblioteca_v1.goalBooksByYear);
});

t('preservação: configuração de hábito recebida não mexe em logs, dias, resgate nem checkpoint', async () => {
  const s = account();
  await source(s).putRow('habit_settings', { id: 'water', deleted: false, fields: { settings: { enabled: false }, streak: 4, bestStreak: 9, lastCompletedDate: '2026-12-09' } });
  const d = docOf(s, 'habit_water_v1');
  const old = seed().habit_water_v1;
  assert.deepEqual({ ...d }, { ...old, settings: { enabled: false }, streak: 4, bestStreak: 9, lastCompletedDate: '2026-12-09' });
});

t('preservação: documento ilegível não gera linhas, não vira exclusão e nunca é regravado', async () => {
  const docs = seed();
  docs.biblioteca_v1 = '{quebrado';
  docs.calendar_v1 = '{"nao":"lista"}';
  const s = account(docs);
  const store = createMemoryStore();
  await store.commit({ bases: [{ key: 'books:b1', table: 'books', id: 'b1', version: 1, deleted: false, fields: { title: 'Duna' } }] });
  const local = source(s, { store });
  const keys = (await local.listKeys()).map((k) => k.table);
  for (const tb of ['books', 'reading_goals', 'calendar_events']) assert.ok(!keys.includes(tb), tb);
  assert.equal(await local.getRow('books', 'b1'), null, 'sem exclusão a partir da base');
  await assert.rejects(() => local.putRow('books', { id: 'b3', deleted: false, fields: {} }), /ilegível/);
  await assert.rejects(() => local.putRow('reading_goals', { id: '2026', deleted: false, fields: { goal: 3 } }), /ilegível/);
  await assert.rejects(() => local.putRow('calendar_events', { id: 'c9', deleted: false, fields: {} }), /ilegível/);
  assert.equal(s.map.get(keyFor('biblioteca_v1')), '{quebrado');
  assert.equal(s.map.get(keyFor('calendar_v1')), '{"nao":"lista"}');
});

t('exclusão: item apagado no app vira exclusão lógica com o conteúdo da base; documento ausente nunca apaga', async () => {
  const s = account();
  const store = createMemoryStore();
  const fields = { title: 'Apagado', author: 'X' };
  await store.commit({ bases: [
    { key: 'books:b7', table: 'books', id: 'b7', version: 4, deleted: false, fields },
    { key: 'notes:n7', table: 'notes', id: 'n7', version: 1, deleted: false, fields: { text: 'x' } },
    { key: 'habit_logs:l7', table: 'habit_logs', id: 'l7', version: 1, deleted: false, fields: { amount: 1, habit: 'water' } },
  ] });
  s.map.delete(keyFor('diary_v1'));
  const local = source(s, { store });
  assert.deepEqual(await local.getRow('books', 'b7'), { id: 'b7', deleted: true, fields });
  assert.equal(await local.getRow('notes', 'n7'), null, 'documento ausente');
  assert.equal(await local.getRow('habit_logs', 'l7'), null, 'só de inserção: nunca exclusão');
  await local.putRow('books', { id: 'b1', deleted: true, fields: {} });
  assert.ok(!docOf(s, 'biblioteca_v1').books.some((b) => b?.id === 'b1'));
});

t('ids repetidos no documento ficam fora da sincronização e intactos', async () => {
  const docs = seed();
  docs.diary_v1 = [{ id: 'd', text: 'um' }, { id: 'd', text: 'dois' }, { id: 'ok', text: 'três' }];
  const s = account(docs);
  const local = source(s);
  assert.deepEqual((await local.listKeys()).filter((k) => k.table === 'notes').map((k) => k.id), ['ok']);
  assert.equal(await local.getRow('notes', 'd'), null);
  await local.putRow('notes', { id: 'd', deleted: false, fields: { text: 'remoto' } });
  assert.deepEqual(docOf(s, 'diary_v1'), docs.diary_v1);
  assert.deepEqual(local.issues(), [{ table: 'notes', id: 'd', reason: 'duplicate_local_id' }]);
});

// ═══════════════════════════ Metas de leitura ══════════════════════════════
t('meta de leitura: só a linha do ano atual muda a meta; linha histórica nunca; meta inválida é ignorada', async () => {
  const s = account();
  const local = source(s);
  await local.putRow('reading_goals', { id: '2025', deleted: false, fields: { goal: 99, bookIds: ['b2', 'b1'] } });
  let d = docOf(s, 'biblioteca_v1');
  assert.equal(d.annualGoal, 12, 'linha histórica não muda a meta');
  assert.deepEqual(d.goalBooksByYear['2025'], ['b2', 'b1']);
  await local.putRow('reading_goals', { id: '2026', deleted: false, fields: { goal: 0, bookIds: ['b1'] } });
  assert.equal(docOf(s, 'biblioteca_v1').annualGoal, 12, 'meta inválida fica a local');
  await local.putRow('reading_goals', { id: '2026', deleted: false, fields: { goal: 20, bookIds: ['b1', 'b2'] } });
  d = docOf(s, 'biblioteca_v1');
  assert.equal(d.annualGoal, 20);
  assert.deepEqual(d.goalBooksByYear['2026'], ['b1', 'b2']);
  // a linha histórica guardada com meta não perde a meta no servidor
  const store = createMemoryStore();
  await store.commit({ bases: [{ key: 'reading_goals:2025', table: 'reading_goals', id: '2025', version: 2, deleted: false, fields: { goal: 99, bookIds: ['b2', 'b1'] } }] });
  assert.deepEqual((await source(s, { store }).getRow('reading_goals', '2025')).fields, { goal: 99, bookIds: ['b2', 'b1'] });
});

t('meta de leitura: sem linha do ano atual a meta local fica; num ano novo a meta vai na linha nova', async () => {
  const s = account();
  await source(s).putRow('reading_goals', { id: '2024', deleted: false, fields: { bookIds: ['b9'] } });
  assert.equal(docOf(s, 'biblioteca_v1').annualGoal, 12);
  const next = source(s, { today: () => '2027-01-01' });
  assert.deepEqual((await next.getRow('reading_goals', '2027')).fields, { goal: 12 });
  assert.deepEqual((await next.getRow('reading_goals', '2026')).fields, { bookIds: ['b1'] }, '2026 virou histórico: sem meta');
});

// ═══════════════════════════ Hábitos ═══════════════════════════════════════
t('hábitos: dia concluído recebido entra uma vez; id fora do formato e hábito desconhecido não gravam', async () => {
  const s = account();
  const local = source(s);
  await local.putRow('habit_days', { id: 'water:2026-12-09', deleted: false, fields: {} });
  await local.putRow('habit_days', { id: 'water:2026-12-09', deleted: false, fields: {} });
  assert.deepEqual(docOf(s, 'habit_water_v1').completedDates.filter((d) => d === '2026-12-09'), ['2026-12-09']);
  await local.putRow('habit_days', { id: 'creatina:2026-12-09', deleted: false, fields: {} });
  assert.deepEqual(docOf(s, 'habit_creatina_v1'), { completedDates: ['2026-12-09'], claimedDate: '2026-12-09' }, 'documento novo só com o dia (o app completa o padrão ao ler)');
  // concluído em outro aparelho = resgatado: só anda para a frente
  await local.putRow('habit_days', { id: 'creatina:2026-12-01', deleted: false, fields: {} });
  assert.equal(docOf(s, 'habit_creatina_v1').claimedDate, '2026-12-09', 'um dia antigo não volta o resgate');
  const before = new Map(s.map);
  await local.putRow('habit_days', { id: 'natacao:2026-12-09', deleted: false, fields: {} });
  await local.putRow('habit_logs', { id: 'l9', deleted: false, fields: { habit: 'natacao', amount: 1 } });
  assert.deepEqual(s.map, before);
  assert.deepEqual(local.issues().map((i) => i.reason), ['unknown_habit_or_date', 'unknown_habit']);
});

t('hábitos: log recebido vai para o hábito certo, sem o campo `habit` e sem tocar no resto', async () => {
  const s = account();
  await source(s).putRow('habit_logs', { id: 'l3', deleted: false, fields: { habit: 'leitura', date: '2026-12-09', amount: 10, createdAt: AT, sourceBookId: 'b1' } });
  const d = docOf(s, 'habit_leitura_v1');
  assert.deepEqual(d.logs.at(-1), { id: 'l3', date: '2026-12-09', amount: 10, createdAt: AT, sourceBookId: 'b1' });
  assert.equal(d.logs.length, 2);
  assert.deepEqual(docOf(s, 'habit_water_v1'), seed().habit_water_v1);
});

// ═══════════════════════════ XP ════════════════════════════════════════════
t('XP recebido: entra no livro-razão (válido) e a cópia coerente acompanha (item 1); o resto de sched_v2 fica', async () => {
  const s = account();
  const schedBefore = s.map.get(keyFor('sched_v2'));
  await source(s).putRow('xp_events', { id: 'e5', deleted: false, fields: { key: 'habit:water:claim:2026-12-09', amount: 20, source: 'habit_claim', createdAt: AT, date: TODAY } });
  const L = parseLedger(s.map.get(keyFor('xp_ledger_v1')));
  assert.ok(L.ok);
  assert.equal(L.ledger.events.length, 2);
  assert.deepEqual(L.ledger.migrations, seed().xp_ledger_v1.migrations, 'registro da migração intacto');
  const after = JSON.parse(s.map.get(keyFor('sched_v2')));
  assert.deepEqual({ ...after, player: { ...after.player, xp: 15 } }, JSON.parse(schedBefore), 'só o XP da cópia mudou (2/15 → 2/35)');
  const a = assessCopy(L.ledger, { level: after.player.level, xp: after.player.xp });
  assert.equal(a.state, 'in_sync');
  assert.deepEqual(a.derived, { level: 2, xp: 35 });
});

t('XP recebido: a mesma chave com outro id fica a do servidor (nunca conta duas vezes); evento inválido não entra', async () => {
  const docs = seed();
  docs.xp_ledger_v1 = ledger([ev('e0', 'migration:initial', 115, 'migration'), ev('local', 'habit:water:claim:2026-12-09', 20)]);
  const s = account(docs);
  const local = source(s);
  await local.putRow('xp_events', { id: 'remoto', deleted: false, fields: { key: 'habit:water:claim:2026-12-09', amount: 20, source: 'habit_claim', createdAt: AT } });
  const L = parseLedger(s.map.get(keyFor('xp_ledger_v1'))).ledger;
  assert.deepEqual(L.events.map((e) => e.id), ['e0', 'remoto']);
  const before = s.map.get(keyFor('xp_ledger_v1'));
  await local.putRow('xp_events', { id: 'ruim', deleted: false, fields: { key: 'k', amount: -5, source: 'habit_claim', createdAt: AT } });
  await local.putRow('xp_events', { id: 'ruim2', deleted: false, fields: { key: 'k2', amount: 1, source: 'inventada', createdAt: AT } });
  assert.equal(s.map.get(keyFor('xp_ledger_v1')), before);
  assert.deepEqual(local.issues().map((i) => i.reason), ['invalid_event', 'invalid_event']);
});

t('XP recebido: sem livro-razão (ou ilegível) a gravação falha fechada e nada é criado', async () => {
  const docs = seed();
  delete docs.xp_ledger_v1;
  const s = account(docs);
  await assert.rejects(() => source(s).putRow('xp_events', { id: 'e5', deleted: false, fields: { key: 'k', amount: 1, source: 'habit_claim', createdAt: AT } }), /livro-razão/);
  assert.equal(s.map.has(keyFor('xp_ledger_v1')), false);
  const docs2 = seed();
  docs2.xp_ledger_v1 = '{"format":"outro"}';
  const s2 = account(docs2);
  await assert.rejects(() => source(s2).putRow('xp_events', { id: 'e5', deleted: false, fields: { key: 'k', amount: 1, source: 'habit_claim', createdAt: AT } }), /livro-razão/);
  assert.equal(s2.map.get(keyFor('xp_ledger_v1')), '{"format":"outro"}');
});

// ═══════════════════════ Motor + porta local + servidor (regras da 11a) ═════
const HABIT_ID = /^[a-z][a-z0-9_]{0,31}$/;
const idOk = (tb, id) => (tb === 'profile' ? id === 'me'
  : tb === 'habit_settings' ? HABIT_ID.test(id)
  : tb === 'habit_days' ? /^[a-z][a-z0-9_]{0,31}:[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(id)
  : tb === 'reading_goals' ? /^[0-9]{4}$/.test(id) : true);
/** O gatilho de 0004 (ofensiva histórica), em JS. */
function streakGuard(old, inc) {
  if (!old) return inc;
  const num = (v) => (typeof v === 'number' && v >= 0 ? v : null);
  const day = (v) => (typeof v === 'string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(v) ? v : null);
  const oS = num(old.streak), iS = num(inc.streak), oB = num(old.bestStreak), nB = num(inc.bestStreak);
  const oD = day(old.lastCompletedDate), nD = day(inc.lastCompletedDate);
  const f = { ...inc };
  if (oS !== null && (iS === null || (oD !== null && (nD === null || nD < oD)) || (nD === oD && iS < oS) || (oD === null && nD === null && 'lastCompletedDate' in inc))) {
    f.streak = old.streak;
    if ('lastCompletedDate' in old) f.lastCompletedDate = old.lastCompletedDate; else delete f.lastCompletedDate;
  }
  const best = [oB, nB, iS, oS].filter((x) => x !== null);
  if (best.length) f.bestStreak = Math.max(...best);
  return f;
}
function server11a() {
  const fake = createFakeSupabase({ validate: (op) => (idOk(op.table, op.row_id) ? null : 'id inválido') });
  return {
    ...fake,
    async apply(ops) {
      return fake.apply(ops.map((op) => (op.table === 'habit_settings' && fake.row('habit_settings', op.row_id)?.version === op.base_version
        ? { ...op, fields: streakGuard(fake.row('habit_settings', op.row_id).fields, op.fields) } : op)));
    },
  };
}
function device(server, name, docs) {
  const storage = account(docs);
  const store = createMemoryStore();
  const local = source(storage, { store });
  let n = 0;
  const engine = makeSyncUseCases({ store, local, server, newId: () => `${name}-op-${++n}`, now: () => AT, pullLimit: 5, batchSize: 4 });
  return { storage, store, local, engine, doc: (k) => docOf(storage, k) };
}
const freshAccount = (migId) => ({ xp_ledger_v1: ledger([ev(migId, 'migration:initial', 0, 'migration')]), sched_v2: { player: { name: 'Aventureiro', playerClass: 'mago', level: 1, xp: 0, hasChosenClass: false } } });

t('motor + porta local: um aparelho novo recebe tudo de outro e os dois convergem', async () => {
  const server = server11a();
  const docsA = seed();
  docsA.xp_ledger_v1 = ledger([ev('a-mig', 'migration:initial', 115, 'migration')]);
  const A = device(server, 'A', docsA);
  const B = device(server, 'B', freshAccount('b-mig'));
  const ra = await A.engine.sync();
  assert.equal(ra.push.failed, 0, JSON.stringify(ra));
  const rb = await B.engine.sync();
  assert.equal(rb.ok, true, JSON.stringify(rb));
  await A.engine.sync();
  assert.deepEqual(await allRows(B.local), await allRows(A.local));
  for (const k of ['biblioteca_resenhas_v1', 'musculacao_fichas_v1', 'musculacao_sessoes_v1', 'diary_v1', 'cardio_v1']) assert.deepEqual(B.doc(k), A.doc(k), k);
  assert.deepEqual(B.doc('biblioteca_v1').goalBooksByYear, A.doc('biblioteca_v1').goalBooksByYear);
  assert.equal(B.doc('biblioteca_v1').annualGoal, 12);
  // XP: a migração de B (mesma chave) foi trocada pela de A — uma só no servidor
  assert.equal(server.rows().filter((r) => r.table === 'xp_events').length, 1);
  assert.deepEqual(parseLedger(B.storage.map.get(keyFor('xp_ledger_v1'))).ledger.events.map((e) => e.id), ['a-mig']);
  assert.equal((await B.store.listAdjustments()).length, 1);
  // B: perfil de A, mas nível/XP e o resto de sched_v2 de B
  // perfil de A; nível/XP recalculados do livro-razão (o XP de A, 115) — item 1
  assert.deepEqual(B.doc('sched_v2').player, { name: 'Ana', playerClass: 'mago', level: 2, xp: 15, hasChosenClass: true, focusPath: 'inteligencia' });
  // nenhuma pendência e nenhum op_id aplicado duas vezes
  assert.equal((await A.engine.getStatus()).pending + (await B.engine.getStatus()).pending, 0);
  assert.equal(server.maxApplyCount(), 1);
  // nada acadêmico chegou ao servidor
  const all = JSON.stringify(server.rows());
  for (const banned of ['tasks', 'Prova', 'xpAwarded', 'claimedDate', 'progressCheckpoint']) assert.ok(!all.includes(banned), banned);
});

t('motor + porta local: o mesmo dia marcado nos dois aparelhos vira uma linha só', async () => {
  const server = server11a();
  const docs = () => ({ ...freshAccount('m'), habit_water_v1: { completedDates: ['2026-12-09'] } });
  const A = device(server, 'A', docs());
  const B = device(server, 'B', docs());
  await A.engine.sync(); await B.engine.sync(); await A.engine.sync();
  assert.equal(server.rows().filter((r) => r.table === 'habit_days').length, 1);
  assert.deepEqual(B.doc('habit_water_v1').completedDates, ['2026-12-09']);
  assert.equal((await B.engine.getStatus()).pending, 0);
});

t('motor + porta local: recorde maior de outro aparelho é adotado; a ofensiva nunca cai', async () => {
  const server = server11a();
  const A = device(server, 'A', { ...freshAccount('m'), habit_water_v1: { streak: 6, bestStreak: 10, lastCompletedDate: '2026-12-09', completedDates: [] } });
  const B = device(server, 'B', { ...freshAccount('m'), habit_water_v1: { streak: 2, bestStreak: 2, lastCompletedDate: '2026-12-08', completedDates: [] } });
  await A.engine.sync(); await B.engine.sync(); await A.engine.sync(); await B.engine.sync();
  const srv = server.row('habit_settings', 'water').fields;
  assert.equal(srv.bestStreak, 10);
  assert.equal(srv.streak, 6);
  for (const D of [A, B]) {
    const d = D.doc('habit_water_v1');
    assert.ok(d.bestStreak >= 10, `${JSON.stringify(d)}`);
    assert.equal(d.streak, 6);
  }
  assert.equal((await A.engine.getStatus()).pending + (await B.engine.getStatus()).pending, 0);
});

t('decisão 4 da 11b: edição contra exclusão — fica excluído nos dois; a edição fica só nos conflitos de quem editou, e não some', async () => {
  const server = server11a();
  const docs = () => ({ ...freshAccount('m'), biblioteca_v1: { books: [{ id: 'b1', title: 'Duna' }], annualGoal: 5 } });
  const A = device(server, 'A', docs());
  const B = device(server, 'B', docs());
  await A.engine.sync(); await B.engine.sync();
  const da = A.doc('biblioteca_v1'); da.books = []; A.storage.map.set(keyFor('biblioteca_v1'), JSON.stringify(da));
  const db = B.doc('biblioteca_v1'); db.books[0].title = 'Duna (editado)'; B.storage.map.set(keyFor('biblioteca_v1'), JSON.stringify(db));
  await A.engine.sync(); await B.engine.sync(); await A.engine.sync();
  const r = server.row('books', 'b1');
  assert.equal(r.deleted, true);
  // Limitação aceita: a exclusão lógica no servidor guarda o conteúdo de antes
  // (a porta local deriva a exclusão da base); a edição NÃO é sincronizada.
  assert.equal(r.fields.title, 'Duna');
  assert.deepEqual(A.doc('biblioteca_v1').books, []);
  assert.deepEqual(B.doc('biblioteca_v1').books, []);
  // ...mas continua recuperável nos conflitos de B, também depois de outras sincronizações.
  for (let i = 0; i < 3; i++) await B.engine.sync();
  const kept = (await B.store.listConflicts()).filter((c) => c.kind === 'deleted_edit' && c.row_id === 'b1');
  assert.equal(kept.length, 1);
  assert.deepEqual(kept[0].content, { title: 'Duna (editado)' });
  assert.equal((await B.engine.getStatus()).pending, 0, 'nada fica pendente fingindo que a edição vai subir');
});

t('decisão 3 da 11b: perfil sem classe escolhida não sobe; o aparelho só recebe', async () => {
  const s = account({ sched_v2: { player: { name: 'Aventureiro', playerClass: 'mago', hasChosenClass: false } } });
  const local = source(s);
  assert.ok(!(await local.listKeys()).some((k) => k.table === 'profile'));
  assert.equal(await local.getRow('profile', 'me'), null);
  await local.putRow('profile', { id: 'me', deleted: false, fields: { name: 'Ana', playerClass: 'arqueiro', hasChosenClass: true } });
  assert.deepEqual(docOf(s, 'sched_v2').player, { name: 'Ana', playerClass: 'arqueiro', hasChosenClass: true });
  assert.deepEqual((await local.getRow('profile', 'me')).fields, { name: 'Ana', playerClass: 'arqueiro', hasChosenClass: true });
});

t('decisão 3 da 11b: aparelho novo (sem classe) não sobrescreve o perfil da conta', async () => {
  const server = server11a();
  const A = device(server, 'A', { ...freshAccount('a-mig'), sched_v2: { player: { name: 'Ana', playerClass: 'arqueiro', hasChosenClass: true, focusPath: 'saude' } } });
  const B = device(server, 'B', freshAccount('b-mig'));
  await A.engine.sync(); await B.engine.sync(); await A.engine.sync();
  assert.deepEqual(server.row('profile', 'me').fields, { name: 'Ana', playerClass: 'arqueiro', hasChosenClass: true, focusPath: 'saude' });
  assert.equal(server.row('profile', 'me').version, 1, 'B nunca enviou o perfil padrão');
  assert.equal(B.doc('sched_v2').player.name, 'Ana');
});

// ═══════════════ Motor: adotar a linha que o servidor devolve alterada ══════
// Servidor que altera o que recebe (como o gatilho da ofensiva): `bump` soma 1 a `n`.
function alteringServer(onApply) {
  const fake = createFakeSupabase();
  return {
    ...fake,
    async apply(ops) {
      const res = await fake.apply(ops.map((op) => (op.table === 'notes' && op.fields.bump ? { ...op, fields: { ...op.fields, n: (op.fields.n ?? 0) + 1 } } : op)));
      if (onApply) await onApply(ops, res);
      return res;
    },
  };
}
function memDevice(server, name) {
  const local = createMemoryLocal();
  const store = createMemoryStore();
  let n = 0;
  const engine = makeSyncUseCases({ store, local, server, newId: () => `${name}-op-${++n}`, now: () => AT });
  return { local, store, engine };
}

t('motor (11b): linha corrigida pelo servidor é gravada localmente e vira a base', async () => {
  const server = alteringServer();
  const D = memDevice(server, 'D');
  D.local.edit('notes', 'n1', (r) => { r.fields = { text: 'oi', bump: true, n: 1 }; });
  const r = await D.engine.sync();
  assert.equal(r.push.applied, 1);
  assert.deepEqual((await D.local.getRow('notes', 'n1')).fields, { text: 'oi', bump: true, n: 2 }, 'local = servidor');
  const base = await D.store.getBase('notes', 'n1');
  assert.deepEqual({ version: base.version, fields: base.fields }, { version: 1, fields: { text: 'oi', bump: true, n: 2 } });
});

t('motor (11b): a mesma operação não fica sendo reenviada depois da correção do servidor', async () => {
  const server = alteringServer();
  const D = memDevice(server, 'D');
  D.local.edit('notes', 'n1', (r) => { r.fields = { text: 'oi', bump: true }; });
  await D.engine.sync();
  const calls = server.stats.applyCalls;
  for (let i = 0; i < 3; i++) {
    const r = await D.engine.sync();
    assert.equal(r.push.sent, 0);
    assert.equal(r.again.sent, 0);
  }
  assert.equal(server.stats.applyCalls, calls, 'nenhum envio a mais');
  assert.equal((await D.engine.getStatus()).pending, 0);
});

t('motor (11b): edição local feita durante o envio não é sobrescrita pela linha do servidor', async () => {
  let D;
  const server = alteringServer(async () => { D.local.edit('notes', 'n1', (r) => { r.fields = { ...r.fields, text: 'editado no meio' }; }); });
  D = memDevice(server, 'D');
  D.local.edit('notes', 'n1', (r) => { r.fields = { text: 'oi', bump: true }; });
  await D.engine.push();
  assert.equal((await D.local.getRow('notes', 'n1')).fields.text, 'editado no meio', 'a edição concorrente fica');
  assert.equal((await D.store.getBase('notes', 'n1')).fields.n, 1, 'a base é a do servidor');
  await D.engine.rebuildOutbox();
  assert.equal((await D.engine.getStatus()).pending, 1, 'continua pendente para subir');
});

t('motor (11b): o recorde corrigido pelo servidor aparece no aparelho que mandou o menor', async () => {
  const server = server11a();
  const A = device(server, 'A', { ...freshAccount('m'), habit_water_v1: { streak: 3, bestStreak: 8, lastCompletedDate: '2026-12-09' } });
  await A.engine.sync();
  const d = A.doc('habit_water_v1'); d.bestStreak = 1; A.storage.map.set(keyFor('habit_water_v1'), JSON.stringify(d));
  const r = await A.engine.sync();
  assert.equal(r.push.applied, 1);
  assert.equal(A.doc('habit_water_v1').bestStreak, 8, 'o servidor nunca deixa o recorde cair, e o aparelho adota');
  assert.equal((await A.engine.sync()).push.sent, 0);
});

t('motor + porta local: resenha criada junto com o livro sobe depois dele (pai antes de filho)', async () => {
  const server = server11a();
  const A = device(server, 'A', { ...freshAccount('m'), biblioteca_v1: { books: [{ id: 'b1', title: 'X' }] }, biblioteca_resenhas_v1: { reviews: [{ id: 'r1', bookId: 'b1', text: 'boa' }] } });
  const r = await A.engine.sync();
  assert.equal(r.push.failed, 0);
  assert.ok(server.row('reviews', 'r1'));
});

t('decisão 2 da 11b: log de hábito apagado num aparelho NÃO sai do servidor nem do outro aparelho (documentado)', async () => {
  const server = server11a();
  const docs = () => ({ ...freshAccount('m'), habit_water_v1: { logs: [{ id: 'l1', date: TODAY, amount: 250, createdAt: AT }] } });
  const A = device(server, 'A', docs());
  const B = device(server, 'B', { ...freshAccount('m') });
  await A.engine.sync(); await B.engine.sync();
  const d = A.doc('habit_water_v1'); d.logs = []; A.storage.map.set(keyFor('habit_water_v1'), JSON.stringify(d));
  const r = await A.engine.sync();
  assert.equal(r.push.sent, 0, 'nada a enviar: a exclusão não sobe');
  assert.equal(server.row('habit_logs', 'l1').deleted, false);
  await B.engine.sync();
  assert.equal(B.doc('habit_water_v1').logs.length, 1);
  assert.deepEqual(A.doc('habit_water_v1').logs, [], 'e não volta para A');
});

t('motor + porta local: gravação local recusada no meio do recebimento não perde nada (tenta de novo depois)', async () => {
  const server = server11a();
  const A = device(server, 'A', { ...freshAccount('m'), diary_v1: [{ id: 'n1', text: 'oi' }] });
  await A.engine.sync();
  let writable = false;
  const storage = account(freshAccount('m'));
  const store = createMemoryStore();
  const local = createLocalSyncSource({ keyFor, canWrite: () => writable, store, storage, today: () => TODAY });
  let n = 0;
  const engine = makeSyncUseCases({ store, local, server, newId: () => `B-op-${++n}`, now: () => AT });
  await assert.rejects(() => engine.sync());
  assert.equal(await store.getBase('notes', 'n1'), null, 'sem a linha local, a base não avança');
  writable = true;
  const r = await engine.sync();
  assert.equal(r.ok, true);
  assert.deepEqual(docOf(storage, 'diary_v1'), [{ id: 'n1', text: 'oi' }]);
});

// ── XP entre aparelhos: o caso que pode deixar a cópia do jogador divergente ──
t('XP entre aparelhos, mesmo valor: a recompensa paga nos dois vira uma só e a cópia continua coerente', async () => {
  const server = server11a();
  const claim = (id) => ev(id, 'habit:water:claim:2026-12-09', 15);
  const A = device(server, 'A', { ...freshAccount('a-mig'), xp_ledger_v1: ledger([ev('a-mig', 'migration:initial', 0, 'migration'), claim('a1')]) });
  const B = device(server, 'B', { ...freshAccount('b-mig'), sched_v2: { player: { name: 'B', playerClass: 'mago', level: 1, xp: 15, hasChosenClass: true } }, xp_ledger_v1: ledger([ev('b-mig', 'migration:initial', 0, 'migration'), claim('b1')]) });
  await A.engine.sync(); await B.engine.sync();
  const L = parseLedger(B.storage.map.get(keyFor('xp_ledger_v1'))).ledger;
  assert.deepEqual(L.events.map((e) => e.id).sort(), ['a-mig', 'a1']);
  const p = B.doc('sched_v2').player;
  assert.notEqual(assessCopy(L, { level: p.level ?? 1, xp: p.xp ?? 0 }).state, 'diverged');
});

t('XP entre aparelhos, valores diferentes para a mesma chave: a cópia do jogador não pode ficar divergente', async () => {
  const server = server11a();
  const K = 'habit:water:claim:2026-12-09';
  const A = device(server, 'A', { ...freshAccount('a-mig'), xp_ledger_v1: ledger([ev('a-mig', 'migration:initial', 0, 'migration'), ev('a1', K, 15)]) });
  const B = device(server, 'B', { ...freshAccount('b-mig'), sched_v2: { player: { name: 'B', playerClass: 'mago', level: 1, xp: 20, hasChosenClass: true } }, xp_ledger_v1: ledger([ev('b-mig', 'migration:initial', 0, 'migration'), ev('b1', K, 20)]) });
  await A.engine.sync(); await B.engine.sync();
  const L = parseLedger(B.storage.map.get(keyFor('xp_ledger_v1'))).ledger;
  const p = B.doc('sched_v2').player;
  const a = assessCopy(L, { level: p.level ?? 1, xp: p.xp ?? 0 });
  assert.notEqual(a.state, 'diverged', `livro-razão de B: ${JSON.stringify(L.events.map((e) => [e.id, e.amount]))}; cópia ${p.level}/${p.xp} → ${a.state}`);
});

// ═══════════ Item 1 da 11b: cópia de nível/XP e recuperação após interrupção ═══
const CLAIM = (id, amount) => ({ id, deleted: false, fields: { key: 'habit:water:claim:2026-12-09', amount, source: 'habit_claim', createdAt: AT } });
const ledgerOf = (s) => parseLedger(s.map.get(keyFor('xp_ledger_v1'))).ledger;
const copyOf = (s) => { const p = docOf(s, 'sched_v2').player; return { level: p.level ?? 1, xp: p.xp ?? 0 }; };
/** O armazenamento lança UMA vez ao gravar a chave dada (aba fechada no meio). */
function failOnce(storage, logical) {
  const set = storage.setItem.bind(storage);
  let armed = true;
  storage.setItem = (k, v) => { if (armed && k === keyFor(logical)) { armed = false; throw new Error('aba fechada'); } return set(k, v); };
}
const journalOf = async (store) => (await store.getMeta('xp_copy_fix')) ?? null;

t('XP (item 1): cópia coerente → livro-razão e cópia mudam juntos; só nível/XP mudam em sched_v2; diário não fica', async () => {
  const s = account();                                   // total 115 = nível 2, 15 XP (coerente)
  const store = createMemoryStore();
  const before = docOf(s, 'sched_v2');
  await source(s, { store }).putRow('xp_events', CLAIM('e5', 20));
  assert.deepEqual(copyOf(s), { level: 2, xp: 35 });
  assert.equal(assessCopy(ledgerOf(s), copyOf(s)).state, 'in_sync');
  const after = docOf(s, 'sched_v2');
  assert.deepEqual({ ...after, player: { ...after.player, level: 2, xp: 15 } }, before, 'o resto de sched_v2 fica igual');
  assert.equal(await journalOf(store), null);
});

t('XP (item 1): cópia já divergente → só o livro-razão muda; sched_v2 fica byte a byte; sem diário (a Regra #24 decide)', async () => {
  const docs = seed();
  docs.sched_v2.player.level = 7; docs.sched_v2.player.xp = 3;   // alterada por fora
  const s = account(docs);
  const store = createMemoryStore();
  const text = s.map.get(keyFor('sched_v2'));
  await source(s, { store }).putRow('xp_events', CLAIM('e5', 20));
  assert.equal(s.map.get(keyFor('sched_v2')), text);
  assert.equal(ledgerOf(s).events.length, 2);
  assert.equal(assessCopy(ledgerOf(s), copyOf(s)).state, 'diverged');
  assert.equal(await journalOf(store), null);
});

/** Monta o caso 15 × 20 já dentro do livro-razão de B: descartar b1 e receber a1. */
async function runInterrupted(point) {
  const docs = { ...freshAccount('mig'), sched_v2: { player: { name: 'B', playerClass: 'mago', level: 1, xp: 20, hasChosenClass: true }, tasks: ['legado'] }, xp_ledger_v1: ledger([ev('mig', 'migration:initial', 0, 'migration'), { ...CLAIM('b1', 20).fields, id: 'b1' }]) };
  const s = account(docs);
  const store = createMemoryStore();
  const local = source(s, { store });
  if (point === 'ledger') failOnce(s, 'xp_ledger_v1');                    // depois do diário, antes do livro-razão
  if (point === 'copy') failOnce(s, 'sched_v2');                          // depois do livro-razão, antes da cópia
  if (point === 'clear') store.crashAfter(2);                             // depois da cópia, antes de apagar o diário
  await assert.rejects(() => local.discard('xp_events', 'b1'));
  return { s, store };
}

for (const [point, expected] of [['ledger', 'not_started'], ['copy', 'completed'], ['clear', 'already_done']]) {
  t(`XP (item 1): interrupção ${point === 'ledger' ? 'antes do livro-razão' : point === 'copy' ? 'entre o livro-razão e a cópia' : 'antes de apagar o diário'} → o boot recupera (${expected}) e assessCopy nunca dá diverged`, async () => {
    const { s, store } = await runInterrupted(point);
    assert.ok(await journalOf(store), 'o diário ficou');
    // boot simulado: porta nova sobre o mesmo armazenamento e o mesmo IndexedDB
    const boot = source(s, { store });
    const r = await boot.recoverXpCopy();
    assert.equal(r.state, expected);
    assert.equal(await journalOf(store), null);
    assert.notEqual(assessCopy(ledgerOf(s), copyOf(s)).state, 'diverged');
    assert.deepEqual(docOf(s, 'sched_v2').tasks, ['legado']);
    // a sincronização refaz o que faltava (o motor reenvia a operação) e termina coerente
    await boot.discard('xp_events', 'b1');
    await boot.putRow('xp_events', CLAIM('a1', 15));
    assert.deepEqual(ledgerOf(s).events.map((e) => e.id), ['mig', 'a1']);
    assert.deepEqual(copyOf(s), { level: 1, xp: 15 });
    assert.equal(assessCopy(ledgerOf(s), copyOf(s)).state, 'in_sync');
    assert.equal(await journalOf(store), null);
  });
}

t('XP (item 1): estado alterado por outro caminho antes da recuperação → nada é sobrescrito; a Regra #24 decide', async () => {
  // a) a cópia mudou por fora depois da interrupção
  {
    const { s, store } = await runInterrupted('copy');
    const d = docOf(s, 'sched_v2'); d.player.xp = 50; s.map.set(keyFor('sched_v2'), JSON.stringify(d));
    const snap = new Map(s.map);
    const boot = source(s, { store });
    assert.equal((await boot.recoverXpCopy()).state, 'ambiguous');
    assert.deepEqual(s.map, snap, 'nada foi gravado');
    assert.equal(await journalOf(store), null);
    assert.deepEqual(boot.issues().map((i) => i.reason), ['xp_copy_fix_ambiguous']);
  }
  // b) o livro-razão ganhou um evento por outro caminho (o app) depois da interrupção
  {
    const { s, store } = await runInterrupted('copy');
    const L = ledgerOf(s); L.events.push(ev('app', 'habit:water:progress:2026-12-09:1', 5, 'habit_progress'));
    s.map.set(keyFor('xp_ledger_v1'), JSON.stringify(L));
    const snap = new Map(s.map);
    assert.equal((await source(s, { store }).recoverXpCopy()).state, 'ambiguous');
    assert.deepEqual(s.map, snap);
  }
  // c) aba sem controle: a recuperação não grava e o diário fica para depois
  {
    const { s, store } = await runInterrupted('copy');
    const snap = new Map(s.map);
    await assert.rejects(() => source(s, { store, canWrite: () => false }).recoverXpCopy(), /controle/);
    assert.deepEqual(s.map, snap);
    assert.ok(await journalOf(store));
  }
});

t('XP (item 1): sincronizar de novo várias vezes não cria divergência, duplicação nem diário pendente', async () => {
  const server = server11a();
  const K = 'habit:water:claim:2026-12-09';
  const A = device(server, 'A', { ...freshAccount('a-mig'), sched_v2: { player: { name: 'A', playerClass: 'mago', level: 1, xp: 15, hasChosenClass: true } }, xp_ledger_v1: ledger([ev('a-mig', 'migration:initial', 0, 'migration'), ev('a1', K, 15)]) });
  const B = device(server, 'B', { ...freshAccount('b-mig'), sched_v2: { player: { name: 'B', playerClass: 'mago', level: 1, xp: 20, hasChosenClass: true } }, xp_ledger_v1: ledger([ev('b-mig', 'migration:initial', 0, 'migration'), ev('b1', K, 20)]) });
  await A.engine.sync(); await B.engine.sync();
  const calls = server.stats.applyCalls;
  for (let i = 0; i < 4; i++) { await A.engine.sync(); await B.engine.sync(); }
  for (const D of [A, B]) {
    const L = ledgerOf(D.storage);
    assert.deepEqual(L.events.map((e) => e.id), ['a-mig', 'a1']);
    assert.equal(assessCopy(L, copyOf(D.storage)).state, 'in_sync');
    assert.equal(await journalOf(D.store), null);
    assert.equal((await D.engine.getStatus()).pending, 0);
  }
  assert.equal(server.stats.applyCalls, calls, 'nenhum envio a mais');
  assert.equal(server.rows().filter((r) => r.table === 'xp_events').length, 2);
  assert.equal((await B.store.listAdjustments()).length, 2, 'os dois descartes de B ficam visíveis como ajustes');
});

t('XP (item 1): aparelho novo SEM sched_v2 (sincronização inicial antes do onboarding) recebe o XP da conta sem ficar divergente', async () => {
  const server = server11a();
  const A = device(server, 'A', { sched_v2: { player: { name: 'Ana', playerClass: 'mago', level: 2, xp: 15, hasChosenClass: true } }, xp_ledger_v1: ledger([ev('a-mig', 'migration:initial', 115, 'migration')]) });
  const B = device(server, 'B', { xp_ledger_v1: ledger([ev('b-mig', 'migration:initial', 0, 'migration')]) });   // boot F5, sem sched_v2
  await A.engine.sync(); await B.engine.sync();
  const p = B.doc('sched_v2')?.player ?? {};
  const shown = { level: p.level ?? 1, xp: p.xp ?? 0 };          // o que o app mostra (padrões de createPlayer)
  assert.notEqual(assessCopy(ledgerOf(B.storage), shown).state, 'diverged', `cópia ${JSON.stringify(shown)} × livro-razão ${ledgerOf(B.storage).events.map((e) => e.amount)}`);
});

// ── Item 1, complemento: sched_v2 ausente ou sem `player` = jogador padrão (1/0) ──
const XP115 = { id: 'a-claim', deleted: false, fields: { key: 'book:b1:completion', amount: 115, source: 'book_completion', createdAt: AT } };
const zeroLedger = () => ledger([ev('b-mig', 'migration:initial', 0, 'migration')]);

t('XP (item 1): sched_v2 ausente → cria só { player: { level, xp } }, sem hasChosenClass; cópia coerente', async () => {
  const s = account({ xp_ledger_v1: zeroLedger() });
  const store = createMemoryStore();
  await source(s, { store }).putRow('xp_events', XP115);
  assert.deepEqual(docOf(s, 'sched_v2'), { player: { level: 2, xp: 15 } });
  assert.equal(assessCopy(ledgerOf(s), copyOf(s)).state, 'in_sync');
  assert.equal(await journalOf(store), null);
});

t('XP (item 1): sched_v2 sem `player` → acrescenta só player.level/xp e preserva todo o resto', async () => {
  const legacy = { tasks: [{ id: 't1' }], schedule: { a: 1 }, cfg: { x: 1 }, currentStep: 3 };
  const s = account({ xp_ledger_v1: zeroLedger(), sched_v2: legacy });
  await source(s).putRow('xp_events', XP115);
  assert.deepEqual(docOf(s, 'sched_v2'), { ...legacy, player: { level: 2, xp: 15 } });
});

t('XP (item 1): perfil recebido depois mantém nível/XP; sem perfil o onboarding continua (hasChosenClass ausente)', async () => {
  const s = account({ xp_ledger_v1: zeroLedger() });
  const local = source(s);
  await local.putRow('xp_events', XP115);
  assert.ok(!('hasChosenClass' in docOf(s, 'sched_v2').player));
  assert.equal(await local.getRow('profile', 'me'), null, 'sem classe escolhida o perfil não sobe');
  await local.putRow('profile', { id: 'me', deleted: false, fields: { name: 'Ana', playerClass: 'arqueiro', hasChosenClass: true, focusPath: 'saude' } });
  assert.deepEqual(docOf(s, 'sched_v2').player, { level: 2, xp: 15, name: 'Ana', playerClass: 'arqueiro', hasChosenClass: true, focusPath: 'saude' });
  assert.equal(assessCopy(ledgerOf(s), copyOf(s)).state, 'in_sync');
});

t('XP (item 1): sched_v2 ausente + interrupção → o boot recupera com o mesmo diário (antes e entre as gravações)', async () => {
  for (const [point, expected, sched] of [['xp_ledger_v1', 'not_started', null], ['sched_v2', 'completed', { player: { level: 2, xp: 15 } }]]) {
    const s = account({ xp_ledger_v1: zeroLedger() });
    const store = createMemoryStore();
    failOnce(s, point);
    await assert.rejects(() => source(s, { store }).putRow('xp_events', XP115));
    assert.ok(await journalOf(store));
    const boot = source(s, { store });
    assert.equal((await boot.recoverXpCopy()).state, expected, point);
    assert.deepEqual(docOf(s, 'sched_v2'), sched, point);
    const shown = sched ? copyOf(s) : { level: 1, xp: 0 };
    assert.notEqual(assessCopy(ledgerOf(s), shown).state, 'diverged', point);
    assert.equal(await journalOf(store), null);
    if (expected === 'not_started') {                    // o motor refaz a operação
      await boot.putRow('xp_events', XP115);
      assert.deepEqual(docOf(s, 'sched_v2'), { player: { level: 2, xp: 15 } });
    }
  }
});

t('XP (item 1): sched_v2 ilegível ou `player` que não é objeto → nunca regravado; só o livro-razão muda', async () => {
  for (const bad of ['{ilegível', JSON.stringify({ player: 'x', tasks: [1] }), JSON.stringify({ player: [1, 2] })]) {
    const s = account({ xp_ledger_v1: zeroLedger(), sched_v2: bad });
    const store = createMemoryStore();
    await source(s, { store }).putRow('xp_events', XP115);
    assert.equal(s.map.get(keyFor('sched_v2')), bad);
    assert.equal(ledgerOf(s).events.length, 2);
    assert.equal(await journalOf(store), null);
  }
});

// ═══════ Concorrência: o usuário mexe no app NO MEIO de uma sincronização ═══════
// Cada acesso ao IndexedDB e à rede devolve o controle ao navegador, e é aí que
// um clique do usuário entra. Estes testes põem a ação do usuário em CADA um
// desses pontos, um por um, e conferem que nada do que ele fez se perde.
const imm = () => new Promise((r) => setImmediate(r));
/** Todo método assíncrono de `obj` passa a devolver o controle antes e depois. */
function yielding(obj, hook) {
  const out = { ...obj };
  for (const [k, f] of Object.entries(obj)) {
    if (typeof f !== 'function' || k === 'crashAfter') continue;
    if (f.constructor.name !== 'AsyncFunction') continue;
    out[k] = async (...a) => { await imm(); hook(); const r = await f(...a); await imm(); hook(); return r; };
  }
  return out;
}
/** O que o app faz ao conceder XP: livro-razão e cópia, no mesmo instante. */
function userGainsXp(storage, id, key, amount) {
  const L = ledgerOf(storage);
  L.events.push(ev(id, key, amount));
  storage.setItem(keyFor('xp_ledger_v1'), JSON.stringify(L));
  const total = L.events.reduce((s, e) => s + e.amount, 0);
  userEdits(storage, 'sched_v2', (d) => { d.player.level = fromTotal(total).level; d.player.xp = fromTotal(total).xp; });
}
/** O usuário altera um documento: lê o atual e grava, no mesmo instante. */
function userEdits(storage, key, mutate) {
  const d = docOf(storage, key);
  mutate(d);
  storage.setItem(keyFor(key), JSON.stringify(d));
}
const PLAYER_B = () => ({ sched_v2: { player: { name: 'Ana', playerClass: 'mago', level: 1, xp: 0, hasChosenClass: true } } });

for (const op of ['receber', 'descartar']) {
  t(`concorrência: XP e nome alterados enquanto a sincronização grava (${op} XP) → nada se perde`, async () => {
    const s = account({ ...PLAYER_B(), xp_ledger_v1: ledger([ev('mig', 'migration:initial', 0, 'migration'), ev('velho', 'habit:water:claim:2026-12-08', 20)]) });
    userEdits(s, 'sched_v2', (d) => { d.player.xp = 20; });
    const store = createMemoryStore();
    let done = false;
    const local = source(s, { store: yielding(store, () => {
      if (done || !store._data.meta.get('xp_copy_fix')) return;        // diário gravado, livro-razão ainda não
      done = true;
      userGainsXp(s, 'usuario', 'habit:water:claim:2026-12-09', 10);
      userEdits(s, 'sched_v2', (d) => { d.player.name = 'Bia'; d.tasks = ['legado']; });
    }) });
    if (op === 'receber') await local.putRow('xp_events', { id: 'remoto', deleted: false, fields: { key: 'book:b1:completion', amount: 15, source: 'book_completion', createdAt: AT } });
    else await local.discard('xp_events', 'velho');
    assert.ok(done, 'a ação do usuário aconteceu no meio');
    const ids = ledgerOf(s).events.map((e) => e.id);
    assert.deepEqual(ids, op === 'receber' ? ['mig', 'velho', 'usuario', 'remoto'] : ['mig', 'usuario']);
    const d = docOf(s, 'sched_v2');
    assert.equal(d.player.name, 'Bia', 'a edição do jogador fica');
    assert.deepEqual(d.tasks, ['legado']);
    assert.equal(d.player.xp, op === 'receber' ? 45 : 10);
    assert.equal(assessCopy(ledgerOf(s), copyOf(s)).state, 'in_sync');
    assert.equal(await journalOf(store), null, 'nenhum diário sobrando');
  });
}

/** Ações do usuário em B e o que tem de valer, em B, em A e no servidor, no fim. */
const USER_ACTIONS = {
  'XP ganho': {
    run: (s) => userGainsXp(s, 'usuario', 'habit:leitura:claim:2026-12-09', 10),
    check: ({ A, B, server }) => {
      for (const D of [A, B]) assert.ok(ledgerOf(D.storage).events.some((e) => e.id === 'usuario'), 'o XP do usuário sumiu');
      assert.equal(server.row('xp_events', 'usuario').fields.amount, 10);
    },
  },
  'nome do jogador': {
    run: (s) => userEdits(s, 'sched_v2', (d) => { d.player.name = 'Bia'; }),
    check: ({ A, B, server }) => {
      for (const D of [A, B]) assert.equal(D.doc('sched_v2').player.name, 'Bia');
      assert.equal(server.row('profile', 'me').fields.name, 'Bia');
    },
  },
  'livro editado (o mesmo que chega)': {
    run: (s) => userEdits(s, 'biblioteca_v1', (d) => { d.books.find((b) => b.id === 'b1').title = 'Editado em B'; }),
    check: ({ A, B, server }) => {
      for (const D of [A, B]) assert.equal(D.doc('biblioteca_v1').books.find((b) => b.id === 'b1').title, 'Editado em B');
      assert.equal(server.row('books', 'b1').fields.title, 'Editado em B');
    },
  },
  'livro novo': {
    run: (s) => userEdits(s, 'biblioteca_v1', (d) => { d.books.push({ id: 'b-novo', title: 'Novo' }); }),
    check: ({ A, B, server }) => {
      for (const D of [A, B]) assert.ok(D.doc('biblioteca_v1').books.some((b) => b.id === 'b-novo'));
      assert.equal(server.row('books', 'b-novo').deleted, false);
    },
  },
  'água registrada': {
    run: (s) => userEdits(s, 'habit_water_v1', (d) => { d.logs.push({ id: 'l-b', date: TODAY, amount: 500, createdAt: AT }); d.completedDates.push(TODAY); }),
    check: ({ A, B }) => {
      for (const D of [A, B]) {
        assert.deepEqual(D.doc('habit_water_v1').logs.map((l) => l.id).sort(), ['l-a', 'l-b', 'l0']);
        assert.ok(D.doc('habit_water_v1').completedDates.includes(TODAY));
      }
    },
  },
  'meta de água': {
    run: (s) => userEdits(s, 'habit_water_v1', (d) => { d.settings = { enabled: true, goalAmount: 3333 }; }),
    check: ({ A, B }) => { for (const D of [A, B]) assert.equal(D.doc('habit_water_v1').settings.goalAmount, 3333); },
  },
};

/** Dois aparelhos em dia; A altera tudo e envia; B vai receber enquanto `hook` roda em cada ponto. */
async function concurrentPair(hook) {
  const base = server11a();
  let live = false;
  const tick = () => { if (live) hook(B.storage); };
  const docs = (mig) => ({
    ...PLAYER_B(),
    xp_ledger_v1: ledger([ev(mig, 'migration:initial', 0, 'migration')]),
    biblioteca_v1: { books: [{ id: 'b1', title: 'Duna' }], annualGoal: 5 },
    habit_water_v1: { logs: [{ id: 'l0', date: '2026-12-08', amount: 250, createdAt: AT }], completedDates: ['2026-12-08'], streak: 1, bestStreak: 1, lastCompletedDate: '2026-12-08', settings: { enabled: true, goalAmount: 2000 } },
    habit_leitura_v1: { logs: [], completedDates: [], streak: 0, bestStreak: 0, lastCompletedDate: null },
  });
  const server = base;
  const A = device(base, 'A', docs('mig'));
  const storage = account(docs('mig'));
  const store = createMemoryStore();
  const local = source(storage, { store: yielding(store, tick) });
  let n = 0;
  const engine = makeSyncUseCases({ store: yielding(store, tick), local, server: yielding(base, tick), newId: () => `B-op-${++n}`, now: () => AT, pullLimit: 5, batchSize: 4 });
  const B = { storage, store, local, engine, doc: (k) => docOf(storage, k) };
  await A.engine.sync(); await B.engine.sync(); await A.engine.sync();
  // o que chega em B: XP, nome, livro, água — e uma recompensa que B também tem, com outro valor
  userGainsXp(A.storage, 'x-a', 'habit:water:claim:2026-12-09', 15);
  userEdits(A.storage, 'sched_v2', (d) => { d.player.name = 'Nome de A'; });
  userEdits(A.storage, 'biblioteca_v1', (d) => { d.books[0].title = 'Editado em A'; });
  userEdits(A.storage, 'habit_water_v1', (d) => { d.logs.push({ id: 'l-a', date: TODAY, amount: 100, createdAt: AT }); d.streak = 2; d.bestStreak = 2; d.lastCompletedDate = TODAY; });
  await A.engine.sync();
  userGainsXp(B.storage, 'x-b', 'habit:water:claim:2026-12-09', 20);
  userEdits(B.storage, 'biblioteca_v1', (d) => { d.books[0].title = 'Pendente em B'; });   // já pendente: força o conflito
  return { A, B, server, go: async () => { live = true; try { await B.engine.sync(); } finally { live = false; } } };
}

for (const [name, { run, check }] of Object.entries(USER_ACTIONS)) {
  t(`concorrência: "${name}" em cada ponto da sincronização → nada se perde e os aparelhos convergem`, async () => {
    let points = 0;
    for (let at = 1; ; at++) {
      let n = 0, acted = false;
      const P = await concurrentPair((storage) => { if (++n === at) { acted = true; run(storage); } });
      try { await P.go(); } catch (e) { if (!/mudou durante a sincronização/.test(e.message)) throw e; }
      if (!acted) break;                              // passou por todos os pontos
      points++;
      for (let i = 0; i < 2; i++) { await P.B.engine.sync(); await P.A.engine.sync(); }
      try {
        check(P);
        for (const D of [P.A, P.B]) {
          const L = ledgerOf(D.storage);
          assert.ok(L.events.some((e) => e.id === 'x-a') && !L.events.some((e) => e.id === 'x-b'), 'recompensa repetida: só a do servidor');
          assert.notEqual(assessCopy(L, copyOf(D.storage)).state, 'diverged', 'nível/XP divergente');
          assert.equal(await journalOf(D.store), null, 'diário sobrando');
          assert.equal((await D.engine.getStatus()).pending, 0);
        }
        assert.deepEqual(await allRows(P.A.local), await allRows(P.B.local));
        assert.equal(P.server.maxApplyCount(), 1);
      } catch (e) { e.message = `ponto ${at}: ${e.message}`; throw e; }
    }
    assert.ok(points > 50, `só ${points} pontos exercitados`);
  });
}

t('concorrência: 200 sequências aleatórias de ações durante a sincronização → nada se perde, tudo converge', async () => {
  for (let seed = 1; seed <= 200; seed++) {
    let a = seed;
    const rnd = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
    const gained = []; const books = []; let name = 'Nome de A'; let k = 0;
    const P = await concurrentPair((s) => {
      if (rnd() > 0.12) return;
      const r = rnd(); k++;
      if (r < 0.4) { userGainsXp(s, `u${k}`, `chave:${k}`, 1 + Math.floor(rnd() * 9)); gained.push(`u${k}`); }
      else if (r < 0.7) { name = `Nome ${k}`; userEdits(s, 'sched_v2', (d) => { d.player.name = name; }); }
      else { books.push(`bk${k}`); userEdits(s, 'biblioteca_v1', (d) => { d.books.push({ id: `bk${k}`, title: 'x' }); }); }
    });
    try { await P.go(); } catch (e) { if (!/mudou durante a sincronização/.test(e.message)) throw e; }
    for (let i = 0; i < 2; i++) { await P.B.engine.sync(); await P.A.engine.sync(); }
    for (const D of [P.A, P.B]) {
      const ids = ledgerOf(D.storage).events.map((e) => e.id);
      assert.deepEqual(gained.filter((g) => !ids.includes(g)), [], `semente ${seed}: XP perdido`);
      assert.equal(D.doc('sched_v2').player.name, name, `semente ${seed}: nome perdido`);
      const bk = D.doc('biblioteca_v1').books.map((b) => b.id);
      assert.deepEqual(books.filter((b) => !bk.includes(b)), [], `semente ${seed}: livro perdido`);
      assert.notEqual(assessCopy(ledgerOf(D.storage), copyOf(D.storage)).state, 'diverged', `semente ${seed}`);
      assert.equal(await journalOf(D.store), null);
    }
  }
});

t('concorrência: se a linha muda sem parar, a sincronização desiste sem gravar por cima (e a próxima termina)', async () => {
  let k = 0;
  const P = await concurrentPair((s) => userEdits(s, 'sched_v2', (d) => { d.player.name = `muda ${++k}`; }));
  try { await P.go(); } catch (e) { assert.match(e.message, /mudou durante a sincronização/); }
  const last = `muda ${k}`;
  assert.equal(P.B.doc('sched_v2').player.name, last);
  for (let i = 0; i < 2; i++) { await P.B.engine.sync(); await P.A.engine.sync(); }
  for (const D of [P.A, P.B]) assert.equal(D.doc('sched_v2').player.name, last);
});
