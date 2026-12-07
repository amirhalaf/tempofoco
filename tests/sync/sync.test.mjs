// Etapa 8 — testes do motor de mesclagem e da fila (Regra #27). Exporta
// [nome, fn] para o placar de tests/domain.test.js. Sem rede, sem navegador.
import assert from 'node:assert/strict';
import { merge3, isNewer, isPending, canonical, same } from '../../domain/services/syncMerge.js';
import { SYNC_TABLES, tableSpec } from '../../domain/services/syncSchema.js';
import { makeSyncUseCases } from '../../application/useCases/syncUseCases.js';
import { createFakeSupabase } from '../fakes/fakeSupabase.mjs';
import { createMemoryLocal, createMemoryStore } from '../fakes/memorySync.mjs';

export const syncTests = [];
const t = (name, fn) => syncTests.push([name, fn]);
const spec = (name) => tableSpec(SYNC_TABLES, name);
const row = (id, fields, extra = {}) => ({ id, deleted: false, fields, ...extra });
const ver = (id, version, fields, deleted = false) => ({ id, version, deleted, fields });

/** PRNG determinístico (mulberry32): o mesmo `seed` repete o mesmo caso. */
function prng(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let x = Math.imul(a ^ (a >>> 15), 1 | a); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
}

function device(server, name, rng = Math.random) {
  const local = createMemoryLocal();
  const store = createMemoryStore();
  let n = 0;
  const engine = makeSyncUseCases({ store, local, server, newId: () => `${name}-op-${++n}-${Math.floor(rng() * 1e9)}`, now: () => `2026-12-02T00:00:${String(n % 60).padStart(2, '0')}.000Z`, pullLimit: 7, batchSize: 5 });
  return { local, store, engine, name };
}
const serverView = (server) => Object.fromEntries(server.rows().map((r) => [`${r.table}:${r.id}`, { deleted: r.deleted, fields: r.fields }]).sort(([a], [b]) => a.localeCompare(b)));

// ═══════════════════════════════ Mesclagem (puro) ═══════════════════════════
t('mesclagem: campos diferentes editados em cada aparelho → os dois ficam, sem conflito', () => {
  const base = ver('b1', 3, { title: 'Duna', author: 'Herbert' });
  const r = merge3(spec('books'), base, row('b1', { title: 'Duna I', author: 'Herbert' }), ver('b1', 4, { title: 'Duna', author: 'F. Herbert' }));
  assert.deepEqual(r.row, { id: 'b1', deleted: false, fields: { author: 'F. Herbert', title: 'Duna I' } });
  assert.deepEqual(r.conflicts, []);
});

t('D20: mesmo campo escalar alterado nos dois → a edição local pendente prevalece; o valor remoto vai para os conflitos', () => {
  const r = merge3(spec('books'), ver('b1', 1, { title: 'A' }), row('b1', { title: 'Local' }), ver('b1', 2, { title: 'Remoto' }));
  assert.equal(r.row.fields.title, 'Local');
  assert.deepEqual(r.conflicts, [{ kind: 'scalar', path: ['title'], base: 'A', local: 'Local', remote: 'Remoto' }]);
});

t('D15: texto livre alterado nos dois → o local fica e o conflito guarda a cópia integral do texto remoto', () => {
  const longo = 'Remoto '.repeat(200);
  const r = merge3(spec('notes'), ver('n1', 1, { text: 'x' }), row('n1', { text: 'meu texto' }), ver('n1', 2, { text: longo }));
  assert.equal(r.row.fields.text, 'meu texto');
  assert.equal(r.conflicts[0].kind, 'text_copy');
  assert.equal(r.conflicts[0].remote, longo, 'nada do texto remoto é descartado');
});

t('mesma alteração nos dois lados, ou só de um lado → sem conflito; mesclar consigo mesmo não muda nada', () => {
  const base = ver('b1', 1, { title: 'A', author: 'X' });
  assert.deepEqual(merge3(spec('books'), base, row('b1', { title: 'B', author: 'X' }), ver('b1', 2, { title: 'B', author: 'X' })).conflicts, []);
  assert.equal(merge3(spec('books'), base, row('b1', { title: 'A', author: 'X' }), ver('b1', 2, { title: 'A', author: 'Y' })).row.fields.author, 'Y');
  const l = row('b1', { title: 'Z', author: 'W' });
  assert.deepEqual(merge3(spec('books'), base, l, { ...l, version: 9 }), { row: l, conflicts: [] });
});

t('D16: excluir aqui × editar lá → a exclusão vence e a edição remota fica guardada na linha excluída', () => {
  const r = merge3(spec('books'), ver('b1', 1, { title: 'A' }), { id: 'b1', deleted: true, fields: { title: 'A' } }, ver('b1', 2, { title: 'Editado' }));
  assert.equal(r.row.deleted, true);
  assert.equal(r.row.fields.title, 'Editado', 'conteúdo recuperável');
  assert.deepEqual(r.conflicts, [{ kind: 'deleted_edit', path: [], deletedBy: 'local', content: { title: 'Editado' } }]);
});

t('D16: editar aqui × excluído lá → excluído, com a edição local preservada e registrada', () => {
  const r = merge3(spec('notes'), ver('n1', 1, { text: 'a' }), row('n1', { text: 'minha edição' }), ver('n1', 2, { text: 'a' }, true));
  assert.equal(r.row.deleted, true);
  assert.equal(r.row.fields.text, 'minha edição');
  assert.equal(r.conflicts[0].kind, 'deleted_edit');
  assert.equal(r.conflicts[0].deletedBy, 'remote');
});

t('séries do treino: união pelos ids; remoção vence edição com conflito; campos diferentes da mesma série se somam', () => {
  const s = (id, reps, load) => ({ id, reps, load });
  const entries = (sets) => [{ id: 'e1', exerciseId: 'x', sets }];
  const base = ver('w1', 1, { notes: '', entries: entries([s('s1', 5, 10), s('s2', 5, 10)]) });
  const local = row('w1', { notes: '', entries: entries([s('s2', 8, 10), s('s3', 5, 10)]) });      // removeu s1, mudou reps de s2, criou s3
  const remote = ver('w1', 2, { notes: '', entries: entries([s('s1', 6, 10), s('s2', 5, 12), s('s4', 1, 1)]) }); // editou s1, mudou carga de s2, criou s4
  const r = merge3(spec('workout_sessions'), base, local, remote);
  assert.deepEqual(r.row.fields.entries[0].sets, [s('s2', 8, 12), s('s4', 1, 1), s('s3', 5, 10)]);
  assert.deepEqual(r.conflicts, [{ kind: 'item_deleted', path: ['entries', 'e1', 'sets', 's1'], deletedBy: 'local', content: s('s1', 6, 10) }]);
});

t('ordem dos exercícios da ficha (array sem ids) alterada nos dois → vale a local, com conflito visível', () => {
  const r = merge3(spec('workout_plans'), ver('p1', 1, { exercises: ['a', 'b'] }), row('p1', { exercises: ['b', 'a'] }), ver('p1', 2, { exercises: ['a', 'b', 'c'] }));
  assert.deepEqual(r.row.fields.exercises, ['b', 'a']);
  assert.equal(r.conflicts[0].kind, 'scalar');
});

t('versões monotônicas e pendência: versão velha nunca é aplicada; local ≠ base é pendente; ordem de chaves não importa', () => {
  assert.equal(isNewer(null, { version: 1 }), true);
  assert.equal(isNewer({ version: 5 }, { version: 5 }), false);
  assert.equal(isNewer({ version: 5 }, { version: 4 }), false);
  assert.equal(isNewer({ version: 5 }, { version: 6 }), true);
  assert.equal(isPending(null, row('x', {})), true);
  assert.equal(isPending(ver('x', 1, { a: 1 }), row('x', { a: 1 })), false);
  assert.equal(isPending(ver('x', 1, { a: 1 }), null), false, 'sem linha local não há o que enviar');
  assert.equal(canonical({ b: 1, a: [2, { d: 1, c: 2 }] }), canonical({ a: [2, { c: 2, d: 1 }], b: 1 }));
});

// ═══════════════════════ Fila e servidor falso (cenários) ═══════════════════
t('offline: 50 alterações ficam na fila sem perda; na reconexão tudo chega ao servidor e a fila esvazia', async () => {
  const server = createFakeSupabase();
  const a = device(server, 'A');
  for (let i = 0; i < 50; i++) a.local.edit('notes', `n${i}`, (r) => { r.fields.text = `nota ${i}`; });
  server.faults.offline = true;
  const off = await a.engine.sync();
  assert.equal(off.ok, false);
  assert.equal((await a.store.listOps()).length, 50, 'nada sai da fila sem o servidor');
  assert.equal(server.rows().length, 0);
  server.faults.offline = false;
  assert.equal((await a.engine.sync()).ok, true);
  assert.equal((await a.store.listOps()).length, 0);
  assert.deepEqual(serverView(server), a.local.snapshot());
});

t('resposta perdida: o reenvio usa o mesmo op_id e o servidor não aplica de novo', async () => {
  const server = createFakeSupabase();
  const a = device(server, 'A');
  a.local.edit('books', 'b1', (r) => { r.fields.title = 'Duna'; });
  server.faults.afterApply = 1;                         // aplica e "perde" a resposta
  assert.equal((await a.engine.push()).ok, false);
  const [op] = await a.store.listOps();
  assert.ok(op, 'o item continua na fila sem confirmação');
  assert.equal(server.row('books', 'b1').version, 1, 'o servidor aplicou uma vez');
  server.faults.afterApply = 0;
  const again = await a.engine.push();
  assert.equal(again.applied, 1);
  assert.equal((await a.store.listOps()).length, 0);
  assert.equal(server.row('books', 'b1').version, 1, 'o reenvio não criou versão nova');
  assert.equal(server.maxApplyCount(), 1);
});

t('fila reconstruída pela diferença: aba fechada entre a gravação local e a fila não perde a alteração', async () => {
  const server = createFakeSupabase();
  const a = device(server, 'A');
  a.local.edit('books', 'b1', (r) => { r.fields.title = 'Duna'; });
  a.store.crashAfter(1);                                // a primeira gravação da fila falha (aba fechada)
  await assert.rejects(a.engine.rebuildOutbox());
  assert.equal((await a.store.listOps()).length, 0);
  assert.deepEqual(await a.engine.rebuildOutbox(), { queued: 1, dropped: 0 }, 'ao reabrir, a diferença local ≠ base refaz a fila');
  assert.equal((await a.engine.sync()).ok, true);
  assert.equal(server.row('books', 'b1').fields.title, 'Duna');
});

t('dado recebido nunca é reenfileirado', async () => {
  const server = createFakeSupabase();
  const a = device(server, 'A'), b = device(server, 'B');
  for (let i = 0; i < 12; i++) a.local.edit('books', `b${i}`, (r) => { r.fields.title = `T${i}`; });
  await a.engine.sync();
  const got = await b.engine.pull();
  assert.equal(got.received, 12);
  assert.deepEqual(await b.engine.rebuildOutbox(), { queued: 0, dropped: 0 });
  assert.deepEqual(b.local.snapshot(), a.local.snapshot());
});

t('pai antes do filho e falha parcial: livro e resenha juntos entram; resenha órfã fica com erro permanente visível', async () => {
  const server = createFakeSupabase();
  const a = device(server, 'A');
  a.local.edit('reviews', 'r1', (r) => { r.fields = { bookId: 'b1', text: 'ótimo' }; });   // criada antes do livro
  a.local.edit('books', 'b1', (r) => { r.fields.title = 'Duna'; });
  a.local.edit('reviews', 'r2', (r) => { r.fields = { bookId: 'nao-existe', text: 'órfã' }; });
  const res = await a.engine.push();
  assert.equal(res.applied, 2, 'livro e resenha válida');
  assert.equal(res.failed, 1);
  const st = await a.engine.getStatus();
  assert.deepEqual(st.failed.map((f) => [f.key, f.error.code]), [['reviews:r2', 'fk']], 'erro permanente visível');
  assert.equal(st.pending, 0);
  assert.ok(server.row('reviews', 'r1') && !server.row('reviews', 'r2'));
  assert.equal((await a.engine.push()).sent, 0, 'erro permanente não é reenviado sozinho');
  a.local.edit('books', 'nao-existe', (r) => { r.fields.title = 'Achado'; });
  assert.equal(await a.engine.retryFailed(), 1);
  await a.engine.sync();
  assert.ok(server.row('reviews', 'r2'), 'depois de corrigido e reenviado pelo usuário, entra');
});

t('filho cujo pai ainda está na fila (falha transitória do pai) volta a tentar, sem virar erro permanente', async () => {
  const real = createFakeSupabase();
  let busy = true;
  const server = { ...real, async apply(ops) {
    const res = await real.apply(ops.filter((op) => !(busy && op.table === 'books')));
    return ops.map((op) => (busy && op.table === 'books' ? { status: 'error', code: 'busy', permanent: false } : res.shift()));
  } };
  const a = device(server, 'A');
  a.local.edit('books', 'b1', (r) => { r.fields.title = 'Duna'; });
  a.local.edit('reviews', 'r1', (r) => { r.fields = { bookId: 'b1', text: 'ótimo' }; });
  const first = await a.engine.push();
  assert.equal(first.failed, 0, 'nada vira erro permanente');
  assert.equal(first.retry, 2);
  assert.equal((await a.engine.getStatus()).pending, 2);
  busy = false;
  assert.equal((await a.engine.push()).applied, 2);
  assert.ok(real.row('reviews', 'r1'));
});

t('resposta do servidor sobre outra linha é inválida: não vira base e o item continua na fila', async () => {
  const real = createFakeSupabase();
  const server = { ...real, async apply(ops) { return ops.map(() => ({ status: 'applied', row: { table: 'books', id: 'outro', version: 7, deleted: false, fields: {} } })); } };
  const a = device(server, 'A');
  a.local.edit('books', 'b1', (r) => { r.fields.title = 'Duna'; });
  const res = await a.engine.push();
  assert.equal(res.applied, 0);
  assert.equal(res.retry, 1);
  assert.equal(await a.store.getBase('books', 'outro'), null);
  assert.equal(await a.store.getBase('books', 'b1'), null);
  assert.equal((await a.engine.getStatus()).pending, 1);
});

t('erro de validação permanente fica na fila, visível, e não sai sem confirmação', async () => {
  const server = createFakeSupabase({ validate: (op) => (op.fields?.title === '' ? 'título vazio' : null) });
  const a = device(server, 'A');
  a.local.edit('books', 'b1', (r) => { r.fields.title = ''; });
  await a.engine.sync();
  const st = await a.engine.getStatus();
  assert.equal(st.failed.length, 1);
  assert.equal(st.failed[0].error.code, 'invalid');
  a.local.edit('books', 'b1', (r) => { r.fields.title = 'Corrigido'; });   // conteúdo novo = operação nova
  await a.engine.sync();
  assert.equal((await a.engine.getStatus()).failed.length, 0);
  assert.equal(server.row('books', 'b1').fields.title, 'Corrigido');
});

t('D20 entre dois aparelhos: quem tem a edição pendente prevalece, o outro valor fica no conflito, e os dois convergem', async () => {
  const server = createFakeSupabase();
  const a = device(server, 'A'), b = device(server, 'B');
  a.local.edit('books', 'b1', (r) => { r.fields.title = 'Base'; });
  await a.engine.sync(); await b.engine.sync();
  a.local.edit('books', 'b1', (r) => { r.fields.title = 'Do A'; });
  b.local.edit('books', 'b1', (r) => { r.fields.title = 'Do B'; });
  await a.engine.sync();                       // A chega primeiro
  await b.engine.sync();                       // B tinha edição pendente: prevalece no B
  await a.engine.sync();
  assert.equal((await b.store.listConflicts())[0].remote, 'Do A', 'o valor do A não some: fica nos conflitos do B');
  assert.deepEqual(a.local.snapshot(), b.local.snapshot());
  assert.deepEqual(serverView(server), a.local.snapshot());
  assert.equal(server.row('books', 'b1').fields.title, 'Do B');
});

t('D16 entre dois aparelhos: A exclui e B edita offline → excluído nos dois, com a edição do B recuperável no servidor', async () => {
  const server = createFakeSupabase();
  const a = device(server, 'A'), b = device(server, 'B');
  a.local.edit('notes', 'n1', (r) => { r.fields.text = 'original'; });
  await a.engine.sync(); await b.engine.sync();
  a.local.edit('notes', 'n1', (r) => { r.deleted = true; });
  b.local.edit('notes', 'n1', (r) => { r.fields.text = 'editada no B'; });
  await a.engine.sync(); await b.engine.sync(); await a.engine.sync();
  assert.equal(server.row('notes', 'n1').deleted, true);
  assert.equal(server.row('notes', 'n1').fields.text, 'editada no B', 'conteúdo guardado na exclusão lógica');
  assert.equal((await b.store.listConflicts())[0].kind, 'deleted_edit');
  assert.deepEqual(a.local.snapshot(), b.local.snapshot());
});

t('XP duplicado: o mesmo evento (mesma chave) criado nos dois aparelhos é pago uma vez; o outro vira ajuste visível', async () => {
  const server = createFakeSupabase();
  const a = device(server, 'A'), b = device(server, 'B');
  a.local.edit('xp_events', 'ev-a', (r) => { r.fields = { key: 'habit:water:claim:2026-12-02', amount: 20 }; });
  b.local.edit('xp_events', 'ev-b', (r) => { r.fields = { key: 'habit:water:claim:2026-12-02', amount: 20 }; });
  await a.engine.sync(); await b.engine.sync(); await a.engine.sync();
  const events = server.rows().filter((r) => r.table === 'xp_events');
  assert.equal(events.length, 1, 'uma só linha com a chave');
  assert.equal((await b.engine.getStatus()).adjustments, 1, 'XP ajustado: já recebido em outro aparelho');
  assert.deepEqual(a.local.snapshot(), b.local.snapshot());
  assert.ok(!b.local.snapshot()['xp_events:ev-b'], 'o evento repetido do B saiu');
});

t('aba fechada ao gravar a linha local, ao receber: a base não avança sozinha e nada é revertido nem perdido', async () => {
  const server = createFakeSupabase();
  const a = device(server, 'A'), b = device(server, 'B');
  a.local.edit('books', 'b1', (r) => { r.fields = { title: 'X', author: 'Y' }; });
  await a.engine.sync(); await b.engine.sync();
  a.local.edit('books', 'b1', (r) => { r.fields.author = 'Autor A'; });
  b.local.edit('books', 'b1', (r) => { r.fields.title = 'Título B'; });
  await a.engine.sync();
  b.local.crashAfter(1);                               // a gravação da linha mesclada falha
  await assert.rejects(b.engine.pull());
  assert.equal((await b.store.getBase('books', 'b1')).version, 1, 'a base só avança depois da linha local');
  await b.engine.sync(); await a.engine.sync();
  assert.deepEqual(server.row('books', 'b1').fields, { author: 'Autor A', title: 'Título B' });
  assert.deepEqual(a.local.snapshot(), b.local.snapshot());
});

t('aba fechada depois da mesclagem e antes de registrar o conflito: a série editada aqui e excluída lá continua recuperável', async () => {
  const server = createFakeSupabase();
  const a = device(server, 'A'), b = device(server, 'B');
  a.local.edit('workout_sessions', 'w1', (r) => { r.fields = { notes: '', entries: [{ id: 'e1', sets: [{ id: 's1', reps: 1 }, { id: 's2', reps: 1 }] }] }; });
  await a.engine.sync(); await b.engine.sync();
  a.local.edit('workout_sessions', 'w1', (r) => { r.fields.entries[0].sets.pop(); });           // A exclui s2
  b.local.edit('workout_sessions', 'w1', (r) => { r.fields.entries[0].sets[1].reps = 3; });     // B edita s2
  await a.engine.sync();
  b.store.crashAfter(2);                               // grava o conflito, a linha, e fecha antes da base
  await assert.rejects(b.engine.pull());
  await b.engine.sync(); await a.engine.sync();
  const lost = (await b.store.listConflicts()).filter((c) => c.kind === 'item_deleted');
  assert.equal(lost.length, 1);
  assert.deepEqual(lost[0].content, { id: 's2', reps: 3 }, 'a edição do B está guardada');
  assert.deepEqual(a.local.snapshot(), b.local.snapshot());
});

t('respostas fora de ordem e recebimento repetido: versão velha é ignorada, nada muda', async () => {
  const server = createFakeSupabase();
  const a = device(server, 'A'), b = device(server, 'B');
  for (let i = 0; i < 5; i++) a.local.edit('books', `b${i}`, (r) => { r.fields.title = `T${i}`; });
  await a.engine.sync(); await b.engine.sync();
  const before = b.local.snapshot();
  await b.store.commit({ meta: { cursor: 0 } });       // recebe tudo de novo
  const again = await b.engine.pull();
  assert.equal(again.received, 0);
  assert.equal(again.stale, 5);
  assert.deepEqual(b.local.snapshot(), before);
  assert.deepEqual(await b.engine.rebuildOutbox(), { queued: 0, dropped: 0 });
});

t('aba fechada entre a linha local e a base, ao receber: refazer não reverte o dado remoto nem duplica o conflito', async () => {
  const server = createFakeSupabase();
  const a = device(server, 'A'), b = device(server, 'B');
  a.local.edit('books', 'b1', (r) => { r.fields = { title: 'X', author: 'Y' }; });
  await a.engine.sync(); await b.engine.sync();
  a.local.edit('books', 'b1', (r) => { r.fields.author = 'Autor A'; r.fields.title = 'Título A'; });
  b.local.edit('books', 'b1', (r) => { r.fields.title = 'Título B'; });
  await a.engine.sync();
  b.store.crashAfter(2);                               // grava o conflito e a linha mesclada, e "fecha" antes da base
  await assert.rejects(b.engine.pull());
  await b.engine.sync(); await a.engine.sync();
  assert.equal(server.row('books', 'b1').fields.author, 'Autor A', 'a mudança remota não virou "edição local" revertida');
  assert.equal(server.row('books', 'b1').fields.title, 'Título B');
  assert.equal((await b.store.listConflicts()).length, 1, 'o mesmo conflito não é registrado duas vezes');
  assert.deepEqual(a.local.snapshot(), b.local.snapshot());
});

// ═════════════════════ Propriedade: 10.000 casos aleatórios ═════════════════
const TITLES = ['a', 'b', 'c'];
export async function runCase(seed) {
  const rng = prng(seed);
  const pick = (arr) => arr[Math.floor(rng() * arr.length)];
  const server = createFakeSupabase({ rng });
  const devs = [device(server, `A${seed}`, rng), device(server, `B${seed}`, rng)];
  let uid = 0;
  // Só se edita, exclui ou referencia o que existe (e não está excluído) NAQUELE aparelho.
  const present = (d, table) => Object.entries(d.local.snapshot()).filter(([k, r]) => k.startsWith(table + ':') && !r.deleted).map(([k]) => k.slice(table.length + 1));
  // Base comum: um livro, uma nota e uma sessão com séries, já nos dois aparelhos.
  devs[0].local.edit('books', 'bk0', (r) => { r.fields = { title: 'a', author: 'a' }; });
  devs[0].local.edit('notes', 'nt0', (r) => { r.fields = { text: 'x' }; });
  devs[0].local.edit('workout_sessions', 'ws0', (r) => { r.fields = { notes: '', entries: [{ id: 'e1', sets: [{ id: 's1', reps: 1 }, { id: 's2', reps: 1 }] }] }; });
  await devs[0].engine.sync(); await devs[1].engine.sync();

  const steps = 6 + Math.floor(rng() * 14);
  for (let s = 0; s < steps; s++) {
    const d = pick(devs);
    const roll = rng();
    const books = present(d, 'books'), notes = present(d, 'notes');
    if (roll < 0.15) { if (books.length) d.local.edit('books', pick(books), (r) => { if (rng() < 0.5) r.fields.title = pick(TITLES); else r.fields.author = pick(TITLES); }); }
    else if (roll < 0.25) { if (notes.length) d.local.edit('notes', pick(notes), (r) => { r.fields.text = `${pick(TITLES)}${Math.floor(rng() * 3)}`; }); }
    else if (roll < 0.32) { const tb = rng() < 0.5 ? 'books' : 'notes'; const ids = tb === 'books' ? books : notes; if (ids.length) d.local.edit(tb, pick(ids), (r) => { r.deleted = true; }); }
    else if (roll < 0.40) d.local.edit('books', `bk${++uid}-${seed}`, (r) => { r.fields = { title: pick(TITLES) }; });
    else if (roll < 0.47) { if (books.length) { const bookId = pick(books); d.local.edit('reviews', `rv${++uid}-${seed}`, (r) => { r.fields = { bookId, text: pick(TITLES) }; }); } }
    else if (roll < 0.57) d.local.edit('workout_sessions', 'ws0', (r) => {
      const sets = r.fields.entries[0].sets; const k = rng();
      if (k < 0.4) sets.push({ id: `s${++uid}-${seed}`, reps: 1 });
      else if (k < 0.7 && sets.length) sets.splice(Math.floor(rng() * sets.length), 1);
      else if (sets.length) sets[Math.floor(rng() * sets.length)].reps = 1 + Math.floor(rng() * 3);
    });
    else if (roll < 0.63) d.local.edit('xp_events', `ev${++uid}-${seed}`, (r) => { r.fields = { key: `k${Math.floor(rng() * 2)}`, amount: 5 }; });
    else {
      // Sincronização parcial, com falhas de rede, respostas perdidas e aba fechada no meio.
      server.faults.beforeApply = rng() < 0.3 ? 0.4 : 0;
      server.faults.afterApply = rng() < 0.3 ? 0.4 : 0;
      server.faults.beforePull = rng() < 0.2 ? 0.4 : 0;
      if (rng() < 0.15) d.store.crashAfter(1 + Math.floor(rng() * 4));
      if (rng() < 0.10) d.local.crashAfter(1 + Math.floor(rng() * 3));
      const pendingBefore = await pendingSnapshot(d);
      const action = pick(['push', 'pull', 'sync']);
      try { await d.engine[action](); } catch { /* aba fechada: o próximo passo continua */ }
      d.store.crashAfter(Infinity); d.local.crashAfter(Infinity);
      await checkRequirement6(d, pendingBefore, seed, server);
    }
  }
  // Fim: rede boa, sincroniza até parar; os dois aparelhos e o servidor têm de ser iguais.
  Object.assign(server.faults, { beforeApply: 0, afterApply: 0, beforePull: 0, offline: false });
  for (const d of devs) { d.store.crashAfter(Infinity); d.local.crashAfter(Infinity); }
  for (let round = 0; round < 6; round++) {
    for (const d of devs) await d.engine.sync();
    const done = await Promise.all(devs.map(async (d) => (await d.store.listOps()).length === 0));
    if (done.every(Boolean) && same(devs[0].local.snapshot(), devs[1].local.snapshot()) && same(devs[0].local.snapshot(), serverView(server))) break;
  }
  const view = serverView(server);
  assert.deepEqual(devs[0].local.snapshot(), view, `seed ${seed}: A ≠ servidor`);
  assert.deepEqual(devs[1].local.snapshot(), view, `seed ${seed}: B ≠ servidor`);
  for (const d of devs) {
    assert.equal((await d.store.listOps()).length, 0, `seed ${seed}: fila de ${d.name} não esvaziou`);
  }
  assert.ok(server.maxApplyCount() <= 1, `seed ${seed}: um op_id foi aplicado duas vezes`);
  const keys = server.rows().filter((r) => r.table === 'xp_events').map((r) => r.fields.key);
  assert.equal(new Set(keys).size, keys.length, `seed ${seed}: chave de XP repetida no servidor`);
}

/** Estado de cada linha pendente antes de uma sincronização (Requisito 6). */
async function pendingSnapshot(d) {
  const out = new Map();
  for (const { table, id } of await d.local.listKeys()) {
    const l = await d.local.getRow(table, id);
    const b = await d.store.getBase(table, id);
    if (tableSpec(SYNC_TABLES, table).kind === 'row' && isPending(b, l)) out.set(`${table}:${id}`, { table, id, l, b });
  }
  return out;
}

/**
 * Requisito 6: um dado recebido sobre uma edição pendente nunca a substitui sem
 * deixar um conflito visível. Para cada campo pendente no início da ação, o
 * valor local continua o mesmo (D20/D15), ou o item de coleção removido lá
 * está nos conflitos (D16). Única exceção legítima: a própria edição JÁ FOI
 * ACEITA pelo servidor nesta ação (ex.: resposta perdida antes, reenvio
 * confirmado como "já aplicado") e depois foi sucedida por uma versão mais nova
 * — aí ela não era mais pendente quando o dado chegou. Isso é conferido no
 * histórico do servidor, nunca presumido.
 */
async function checkRequirement6(d, before, seed, server) {
  const conflicts = await d.store.listConflicts();
  for (const { table, id, l, b } of before.values()) {
    const now = await d.local.getRow(table, id);
    assert.ok(now, `seed ${seed}: linha pendente ${table}:${id} sumiu`);
    const accepted = server.history(table, id).filter((h) => h.version > (b?.version ?? 0));
    const delivered = (pred) => accepted.some(pred);
    for (const [f, v] of Object.entries(l.fields)) {
      if (same(v, b?.fields?.[f])) continue;                 // não era pendente
      if (tableSpec(SYNC_TABLES, table).fields?.[f]?.kind === 'collection') {
        const baseItems = new Map((b?.fields?.[f]?.[0]?.sets ?? []).map((x) => [x.id, x]));
        for (const item of v?.[0]?.sets ?? []) {
          const mine = !baseItems.has(item.id) || !same(baseItems.get(item.id), item);
          const kept = (now.fields[f]?.[0]?.sets ?? []).some((x) => x.id === item.id);
          const recorded = conflicts.some((c) => c.row_id === id && c.kind === 'item_deleted' && c.path.at(-1) === item.id);
          const wasAccepted = delivered((h) => (h.fields?.[f]?.[0]?.sets ?? []).some((x) => same(x, item)));
          if (mine) assert.ok(kept || recorded || wasAccepted, `seed ${seed}: série ${item.id} editada aqui sumiu sem conflito`);
        }
        continue;
      }
      const ok = same(now.fields[f], v) || delivered((h) => same(h.fields?.[f], v));
      assert.ok(ok, `seed ${seed}: ${table}:${id}.${f} pendente foi substituído sem conflito (${JSON.stringify(v)} → ${JSON.stringify(now.fields[f])})`);
    }
    if (l.deleted) assert.ok(now.deleted === true || delivered((h) => h.deleted === true), `seed ${seed}: exclusão pendente foi desfeita`);
  }
}

t('propriedade (10.000 casos): dois aparelhos, operações aleatórias, falhas e abas fechadas → convergem; nada pendente some sem conflito; nenhum op_id aplicado duas vezes; nenhuma chave de XP repetida', async () => {
  for (let seed = 1; seed <= 10000; seed++) await runCase(seed);
});

t('volume: 300 linhas em comum e 2.000 alterações offline nos dois aparelhos, sincronizadas com 30% de falhas → tudo converge', async () => {
  const rng = prng(424242);
  const server = createFakeSupabase({ rng });
  const a = device(server, 'VA', rng), b = device(server, 'VB', rng);
  const ids = Array.from({ length: 300 }, (_, i) => `v${i}`);
  for (const id of ids) (id.slice(1) % 2 ? a : b).local.edit('notes', id, (r) => { r.fields.text = 'inicial'; });
  Object.assign(server.faults, { beforeApply: 0.3, afterApply: 0.3, beforePull: 0.3 });
  for (let i = 0; i < 30; i++) { await a.engine.sync(); await b.engine.sync(); }
  Object.assign(server.faults, { beforeApply: 0, afterApply: 0, beforePull: 0 });
  await a.engine.sync(); await b.engine.sync();
  assert.equal(server.rows().length, 300, 'as 300 linhas chegaram ao servidor');
  for (let i = 0; i < 2000; i++) {
    const d = i % 2 ? a : b;
    d.local.edit('notes', ids[Math.floor(rng() * ids.length)], (r) => { r.fields.text = `t${Math.floor(rng() * 50)}`; if (rng() < 0.02) r.deleted = true; });
  }
  Object.assign(server.faults, { beforeApply: 0.3, afterApply: 0.3, beforePull: 0.3 });
  for (let i = 0; i < 40; i++) { await a.engine.sync(); await b.engine.sync(); }
  Object.assign(server.faults, { beforeApply: 0, afterApply: 0, beforePull: 0 });
  for (let i = 0; i < 4; i++) { await a.engine.sync(); await b.engine.sync(); }
  assert.deepEqual(a.local.snapshot(), serverView(server));
  assert.deepEqual(b.local.snapshot(), serverView(server));
  assert.ok(server.maxApplyCount() <= 1);
  assert.equal((await a.store.listOps()).length + (await b.store.listOps()).length, 0);
});
