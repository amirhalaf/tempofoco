// Etapa 8 (contas e sincronização) — motor e fila num navegador de verdade
// (Regra #27). Ainda não há tela de sincronização (Etapa 13) nem ligação com
// o app (Etapa 11): aqui o IndexedDB real e o motor são carregados como
// módulos na página; nenhum handler window.* do app é chamado. O servidor é o
// falso (tests/fakes/fakeSupabase.mjs), no Node, exposto às páginas — nada sai
// para a rede. Cada contexto do Playwright é um aparelho.
import assert from 'node:assert/strict';
import { open, test, waitForApp } from './harness.mjs';
import { CLOCK, fullProfile } from './fixtures/profiles.mjs';
import { createFakeSupabase } from '../fakes/fakeSupabase.mjs';

const ALL_VIEWS = ['calendario', 'missoes', 'saude', 'biblioteca', 'musculacao', 'perfil', 'anotacoes', 'config', 'dashboard'];
const syncDbs = page => page.evaluate(async () => (await indexedDB.databases()).map(d => d.name).filter(n => n.startsWith('tempofoco-sync')));

/** Liga o servidor falso (no Node) à página: window.__srvApply / __srvPull. */
async function connect(page, server) {
  await page.exposeBinding('__srvApply', (_src, ops) => server.apply(ops));
  await page.exposeBinding('__srvPull', (_src, since, limit) => server.pull(since, limit));
}

/**
 * Monta um "aparelho" na página: motor + IndexedDB da conta + dados locais de
 * teste em chaves `test-local:*` (persistem ao recarregar, como os dados do app).
 */
async function setupDevice(page, accountId) {
  await page.evaluate(async (accountId) => {
    const { createIndexedDbSyncStore } = await import('/adapters/driven/indexedDbSyncStore.js');
    const { makeSyncUseCases } = await import('/application/useCases/syncUseCases.js');
    const P = 'test-local:';
    const k = (t, id) => `${P}${t}|${id}`;
    const local = {
      async listKeys() { return Object.keys(localStorage).filter(x => x.startsWith(P)).map(x => { const [table, id] = x.slice(P.length).split('|'); return { table, id }; }); },
      async getRow(t, id) { const v = localStorage.getItem(k(t, id)); return v ? JSON.parse(v) : null; },
      async putRow(t, row) { localStorage.setItem(k(t, row.id), JSON.stringify(row)); },
      async discard(t, id) { localStorage.removeItem(k(t, id)); },
    };
    const server = { apply: ops => window.__srvApply(ops), pull: (since, limit) => window.__srvPull(since, limit) };
    const store = createIndexedDbSyncStore({ accountId });
    window.__dev = {
      store, local,
      engine: makeSyncUseCases({ store, local, server, newId: () => crypto.randomUUID() }),
      edit(t, id, fields, deleted = false) { localStorage.setItem(k(t, id), JSON.stringify({ id, deleted, fields })); },
      snapshot() {
        return Object.fromEntries(Object.keys(localStorage).filter(x => x.startsWith(P)).sort()
          .map(x => { const r = JSON.parse(localStorage.getItem(x)); return [x.slice(P.length).replace('|', ':'), { deleted: r.deleted === true, fields: r.fields }]; }));
      },
    };
  }, accountId);
}
const dev = (page, fn, arg) => page.evaluate(fn, arg);
const serverView = server => Object.fromEntries(server.rows().map(r => [`${r.table}:${r.id}`, { deleted: r.deleted, fields: r.fields }]).sort(([a], [b]) => a.localeCompare(b)));
async function reload(page, accountId) {
  await page.reload(); await waitForApp(page, 'ready');
  await setupDevice(page, accountId);
}

await test('modo local: navegar por todo o app não cria o banco de sincronização (IndexedDB) nem faz requisição externa', async () => {
  const o = await open({ storage: fullProfile(), clock: CLOCK });
  for (const view of ALL_VIEWS) await o.page.click(`#sidebar .nav-item[data-view="${view}"]`);
  await o.page.locator('#inicio-water-card .wh-preset-btn').first().click();
  assert.deepEqual(await syncDbs(o.page), []);
  assert.deepEqual(o.externalRequests(), []);
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('IndexedDB: gravação atômica, conflito repetido não sobrescreve, dados persistem ao recarregar, um banco por conta', async () => {
  const o = await open({ clock: CLOCK });
  const { page } = o;
  const r = await page.evaluate(async () => {
    const { createIndexedDbSyncStore } = await import('/adapters/driven/indexedDbSyncStore.js');
    const a = createIndexedDbSyncStore({ accountId: 'conta-a' });
    await a.commit({ bases: [{ key: 'notes:n1', table: 'notes', id: 'n1', version: 1, deleted: false, fields: { text: 'x' } }], conflicts: [{ id: 'c1', v: 'primeiro' }], meta: { cursor: 3 } });
    let atomic;
    try {   // lote com um registro inválido (sem chave): nada do lote entra
      await a.commit({ bases: [{ key: 'notes:n2', table: 'notes', id: 'n2', version: 1 }], ops: [{ sem: 'chave' }] });
      atomic = 'gravou';
    } catch { atomic = (await a.getBase('notes', 'n2')) === null ? 'nada entrou' : 'entrou pela metade'; }
    await a.commit({ conflicts: [{ id: 'c1', v: 'segundo' }] });
    let invalid = null;
    try { createIndexedDbSyncStore({ accountId: 'a:b' }); } catch (e) { invalid = e.message; }
    a.close();
    return { atomic, conflicts: await createIndexedDbSyncStore({ accountId: 'conta-a' }).listConflicts(), invalid,
      otherAccount: await createIndexedDbSyncStore({ accountId: 'conta-b' }).getBase('notes', 'n1') };
  });
  assert.equal(r.atomic, 'nada entrou');
  assert.deepEqual(r.conflicts, [{ id: 'c1', v: 'primeiro' }], 'o mesmo conflito não é sobrescrito');
  assert.equal(r.invalid, 'id de conta inválido');
  assert.equal(r.otherAccount, null, 'outra conta, outro banco');
  await page.reload(); await waitForApp(page, 'ready');
  const after = await page.evaluate(async () => {
    const { createIndexedDbSyncStore } = await import('/adapters/driven/indexedDbSyncStore.js');
    const a = createIndexedDbSyncStore({ accountId: 'conta-a' });
    return { base: await a.getBase('notes', 'n1'), cursor: await a.getMeta('cursor'), dbs: (await indexedDB.databases()).map(d => d.name).sort() };
  });
  assert.equal(after.base.fields.text, 'x', 'persistiu ao recarregar');
  assert.equal(after.cursor, 3);
  assert.deepEqual(after.dbs, ['tempofoco-sync:conta-a', 'tempofoco-sync:conta-b']);
  assert.deepEqual(o.externalRequests(), []);
  await o.ctx.close();
});

await test('dois aparelhos com IndexedDB: 20 alterações offline, aba fechada, resposta perdida e reconexão → nada perdido, nada duplicado, convergem', async () => {
  const server = createFakeSupabase();
  const A = await open({ clock: CLOCK }), B = await open({ clock: CLOCK });
  for (const o of [A, B]) { await connect(o.page, server); await setupDevice(o.page, 'u1'); }

  // A, offline: 20 anotações; a tentativa de envio falha e nada sai da fila.
  server.faults.offline = true;
  await dev(A.page, () => { for (let i = 0; i < 20; i++) window.__dev.edit('notes', `n${i}`, { text: `nota ${i}` }); });
  const off = await dev(A.page, () => window.__dev.engine.sync());
  assert.equal(off.ok, false);
  // Aba fechada: ao reabrir, a fila vem do IndexedDB e da diferença local ≠ base.
  await reload(A.page, 'u1');
  assert.equal((await dev(A.page, () => window.__dev.engine.getStatus())).pending, 20);

  // Volta a rede, mas a resposta do envio se perde; a aba fecha de novo.
  server.faults.offline = false; server.faults.afterApply = 1;
  assert.equal((await dev(A.page, () => window.__dev.engine.push())).ok, false);
  assert.equal(server.rows().length, 20, 'o servidor aplicou');
  await reload(A.page, 'u1');
  server.faults.afterApply = 0;
  const resend = await dev(A.page, () => window.__dev.engine.sync());
  assert.equal(resend.ok, true);
  assert.equal(server.maxApplyCount(), 1, 'reenvio pelo mesmo op_id: nada aplicado duas vezes');
  assert.ok(server.rows().every(r => r.version === 1), 'nenhuma versão extra');

  // B recebe; os dois editam a mesma anotação offline (D20) e convergem.
  await dev(B.page, () => window.__dev.engine.sync());
  await dev(A.page, () => window.__dev.edit('notes', 'n0', { text: 'do A' }));
  await dev(B.page, () => window.__dev.edit('notes', 'n0', { text: 'do B' }));
  for (const o of [A, B, A]) await dev(o.page, () => window.__dev.engine.sync());
  const [sa, sb] = [await dev(A.page, () => window.__dev.snapshot()), await dev(B.page, () => window.__dev.snapshot())];
  assert.deepEqual(sa, sb);
  assert.deepEqual(sa, serverView(server));
  assert.equal(sa['notes:n0'].fields.text, 'do B', 'a edição pendente de quem enviou por último prevalece (D20)');
  const conflicts = await dev(B.page, () => window.__dev.store.listConflicts());
  assert.equal(conflicts[0].remote, 'do A', 'o outro valor fica guardado como conflito (D15)');
  for (const o of [A, B]) { assert.deepEqual(o.externalRequests(), []); assert.deepEqual(o.errors, []); await o.ctx.close(); }
});
