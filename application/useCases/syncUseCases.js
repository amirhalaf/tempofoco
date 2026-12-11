import {
  buildOp, conflictId, isNewer, isPending, merge3, opFingerprint, rowKey, sameContent,
} from '../../domain/services/syncMerge.js';
import { SYNC_TABLES, tableOrder, tableSpec } from '../../domain/services/syncSchema.js';

/**
 * Etapa 8 — motor de sincronização (Regra #27): fila de envio, envio, recebimento.
 * Não é ligado ao app nesta etapa (Etapa 11); o modo local não o usa.
 *
 * Portas (todas assíncronas):
 *  - local:  { listKeys(): [{table,id}], getRow(table,id), putRow(table,row,{expected}?), discard(table,id) }
 *            — os dados que o aparelho mostra; exclusão é sempre lógica (`deleted:true`).
 *  - store:  { getBase, listBaseKeys, listOps, getMeta, listConflicts, listAdjustments,
 *              commit({ bases, ops, deleteOps, conflicts, adjustments, meta }) }
 *            — base (última versão conhecida do servidor), fila, conflitos e cursor.
 *              `commit` é atômico (uma transação do IndexedDB).
 *  - server: { apply(ops): results[], pull(since, limit): { rows, cursor } } — lança se não há rede.
 *
 * Garantias:
 *  - a fila deriva de `local ≠ base` (`rebuildOutbox`): fechar a aba entre uma
 *    gravação e outra nunca perde uma alteração; mesmo conteúdo mantém o mesmo
 *    `op_id`, então o reenvio é idempotente no servidor;
 *  - um item só sai da fila com a resposta do servidor (aplicado, já aplicado,
 *    conflito resolvido ou chave repetida); sem rede, nada sai;
 *  - dado recebido nunca vira envio: ele vira base e local ao mesmo tempo;
 *  - a linha local é gravada ANTES da base: interromper entre as duas só faz a
 *    mesclagem ser refeita, nunca transforma o dado remoto em "edição local";
 *  - versões monotônicas: resposta velha ou fora de ordem é ignorada.
 */
export function makeSyncUseCases({ store, local, server, tables = SYNC_TABLES, newId, now = () => new Date().toISOString(), pullLimit = 500, batchSize = 100 }) {
  const MAX_ATTEMPTS = 20;
  // Uma operação de sincronização por vez.
  let chain = Promise.resolve();
  const exclusive = (fn) => {
    const run = chain.then(fn, fn);
    chain = run.then(() => {}, () => {});
    return run;
  };

  const baseRecord = (row) => ({ key: rowKey(row.table, row.id), table: row.table, id: row.id, version: row.version, deleted: row.deleted === true, fields: row.fields ?? {} });
  const wire = (op) => ({ op_id: op.op_id, table: op.table, row_id: op.row_id, base_version: op.base_version, deleted: op.deleted, fields: op.fields });

  async function _rebuildOutbox() {
    const keys = new Map();
    for (const k of await local.listKeys()) keys.set(rowKey(k.table, k.id), k);
    for (const k of await store.listBaseKeys()) keys.set(rowKey(k.table, k.id), k);
    const existing = new Map((await store.listOps()).map((op) => [op.key, op]));
    const ops = [];
    const deleteOps = [];
    for (const [key, { table, id }] of keys) {
      const spec = tableSpec(tables, table);
      const l = await local.getRow(table, id);
      const b = await store.getBase(table, id);
      const old = existing.get(key);
      const pending = spec.kind === 'append' ? (l && !b) : isPending(b, l);
      if (!pending) { if (old) deleteOps.push(key); continue; }
      if (old && old.fingerprint === opFingerprint(table, id, b ? b.version : null, l)) continue;
      ops.push(buildOp({ table, local: l, base: b, opId: newId(), createdAt: now() }));
    }
    for (const key of existing.keys()) if (!keys.has(key)) deleteOps.push(key);
    if (ops.length || deleteOps.length) await store.commit({ ops, deleteOps });
    return { queued: ops.length, dropped: deleteOps.length };
  }

  /** Incorpora uma linha do servidor (recebida ou devolvida num conflito). */
  async function _absorb(remote) {
    const spec = tableSpec(tables, remote.table);
    const base = await store.getBase(remote.table, remote.id);
    if (!isNewer(base, remote)) return { stale: true, conflicts: 0 };
    // O usuário pode editar a linha entre a leitura e a gravação (cada `await`
    // devolve o controle ao navegador): `putRow` com `expected` só grava se ela
    // ainda é a que foi lida. Mudou → a mesclagem é refeita sobre a edição nova.
    let conflicts = [];
    let written = false;
    for (let attempt = 0; attempt < MAX_ATTEMPTS && !written; attempt++) {
      const l = await local.getRow(remote.table, remote.id);
      let row = { id: remote.id, deleted: remote.deleted === true, fields: remote.fields ?? {} };
      conflicts = [];
      if (spec.kind === 'row' && isPending(base, l)) {
        const m = merge3(spec, base, l, remote);
        row = m.row;
        conflicts = m.conflicts.map((c) => ({
          id: conflictId(remote.table, remote.id, remote.version, c),
          table: remote.table, row_id: remote.id, remote_version: remote.version, at: now(), ...c,
        }));
        // Ordem de gravação (aba fechada entre quaisquer duas não perde nada):
        //  1. o conflito — o lado que não prevaleceu fica guardado ANTES de sumir da linha;
        //  2. a linha local mesclada;
        //  3. a base (por último: até aqui, refazer só repete a mesclagem; o id do conflito não duplica).
        if (conflicts.length) await store.commit({ conflicts });
      }
      written = (await local.putRow(remote.table, row, { expected: l })) !== false;
    }
    // Muda sem parar: desiste sem gravar por cima. Base e cursor não avançam; a próxima sincronização refaz.
    if (!written) throw new Error('a linha local mudou durante a sincronização');
    await store.commit({ bases: [baseRecord(remote)] });
    return { stale: false, conflicts: conflicts.length };
  }

  async function _handle(op, res, pendingKeys, tally) {
    const status = res?.status;
    // Resposta que fala de outra linha é inválida: nunca vira base (volta a tentar).
    const wrongRow = (status === 'applied' || status === 'duplicate' || status === 'conflict')
      && (res.row?.table !== op.table || res.row?.id !== op.row_id || !Number.isSafeInteger(res.row?.version));
    if (wrongRow) res = { status: 'error', code: 'bad_response', permanent: false };
    if (!wrongRow && (status === 'applied' || status === 'duplicate')) {
      const base = await store.getBase(op.table, op.row_id);
      const newer = isNewer(base, res.row);
      // Etapa 11b: o servidor pode devolver a linha diferente do que foi
      // enviado (ex.: recorde de ofensiva que nunca diminui; reenvio de linha
      // só de inserção que já existia). Adota a do servidor — mas só se a
      // linha local ainda é exatamente a enviada: uma edição local mais nova
      // nunca é sobrescrita (continua pendente e sobe na próxima vez).
      // Linha local antes da base (mesma ordem do recebimento).
      if (newer && !sameContent(op, res.row)) {
        const l = await local.getRow(op.table, op.row_id);
        if (l && sameContent(l, op)) await local.putRow(op.table, { id: op.row_id, deleted: res.row.deleted === true, fields: res.row.fields ?? {} }, { expected: l });
      }
      await store.commit({ bases: newer ? [baseRecord(res.row)] : [], deleteOps: [op.key] });
      tally.applied++;
      return;
    }
    if (!wrongRow && status === 'conflict') {
      const r = await _absorb(res.row);
      await store.commit({ deleteOps: [op.key] });          // a fila é refeita sobre a versão nova
      tally.conflicts += r.conflicts; tally.rebased++;
      return;
    }
    if (!wrongRow && status === 'rejected' && res.reason === 'duplicate_key') {
      // Linha só de inserção com chave já usada (ex.: o mesmo XP recebido em outro aparelho):
      // a local sai e vale a do servidor. Fica registrado como ajuste visível.
      await local.discard(op.table, op.row_id);
      await store.commit({
        deleteOps: [op.key],
        adjustments: [{ id: `adj:${op.key}`, table: op.table, row_id: op.row_id, reason: 'duplicate_key', kept: res.row?.id ?? null, at: now() }],
      });
      if (res.row) await _absorb(res.row);
      tally.adjusted++;
      return;
    }
    // Erro: transitório (rede, pai ainda na fila) volta a tentar; permanente fica visível.
    const parent = tableSpec(tables, op.table).parent;
    const parentPending = res?.code === 'fk' && parent && pendingKeys.has(rowKey(parent.table, op.fields?.[parent.field]));
    const permanent = res && res.status === 'error' && res.permanent !== false && !parentPending;
    await store.commit({ ops: [{ ...op, attempts: op.attempts + 1, status: permanent ? 'failed' : 'pending', error: res ? { code: res.code ?? 'unknown', message: res.message ?? '' } : { code: 'no_response', message: '' } }] });
    if (permanent) tally.failed++; else tally.retry++;
  }

  async function _push() {
    await _rebuildOutbox();
    const all = await store.listOps();
    const pendingKeys = new Set(all.filter((op) => op.status === 'pending').map((op) => op.key));
    const ops = all.filter((op) => op.status === 'pending')
      .sort((a, b) => tableOrder(tables, a.table) - tableOrder(tables, b.table) || String(a.created_at).localeCompare(String(b.created_at)) || a.key.localeCompare(b.key));
    const tally = { ok: true, sent: 0, applied: 0, conflicts: 0, rebased: 0, adjusted: 0, failed: 0, retry: 0 };
    for (let i = 0; i < ops.length; i += batchSize) {
      const batch = ops.slice(i, i + batchSize);
      let results;
      try {
        results = await server.apply(batch.map(wire));
      } catch {
        // Sem rede ou resposta perdida: nada sai da fila; o reenvio usa os mesmos op_id.
        return { ...tally, ok: false, offline: true, retry: tally.retry + ops.length - i };
      }
      tally.sent += batch.length;
      for (let j = 0; j < batch.length; j++) await _handle(batch[j], results?.[j], pendingKeys, tally);
    }
    return tally;
  }

  async function _pull() {
    let cursor = (await store.getMeta('cursor')) ?? 0;
    let received = 0, conflicts = 0, stale = 0;
    for (;;) {
      let page;
      try { page = await server.pull(cursor, pullLimit); }
      catch { return { ok: false, offline: true, received, conflicts, stale }; }
      for (const row of page.rows) {
        const r = await _absorb(row);
        if (r.stale) stale++; else received++;
        conflicts += r.conflicts;
      }
      if (page.cursor > cursor) { cursor = page.cursor; await store.commit({ meta: { cursor } }); }
      if (page.rows.length < pullLimit) break;
    }
    return { ok: true, received, conflicts, stale };
  }

  return {
    /** Refaz a fila a partir de `local ≠ base` (ex.: ao abrir o app). */
    rebuildOutbox: () => exclusive(_rebuildOutbox),
    /** Envia a fila (pai antes de filho). */
    push: () => exclusive(_push),
    /** Recebe o que mudou no servidor desde o cursor. */
    pull: () => exclusive(_pull),
    /** Reconexão: envia, recebe e envia o que a mesclagem gerou. */
    sync: () => exclusive(async () => {
      const first = await _push();
      if (!first.ok) return { ok: false, offline: true, push: first };
      const received = await _pull();
      if (!received.ok) return { ok: false, offline: true, push: first, pull: received };
      const second = await _push();
      return { ok: second.ok, push: first, pull: received, again: second };
    }),
    /** Erros permanentes voltam a tentar (ação do usuário). */
    retryFailed: () => exclusive(async () => {
      const failed = (await store.listOps()).filter((op) => op.status === 'failed');
      if (failed.length) await store.commit({ ops: failed.map((op) => ({ ...op, status: 'pending', error: null })) });
      return failed.length;
    }),
    /** Pendências, erros visíveis, conflitos e ajustes. */
    getStatus: () => exclusive(async () => {
      const ops = await store.listOps();
      return {
        pending: ops.filter((op) => op.status === 'pending').length,
        failed: ops.filter((op) => op.status === 'failed').map(({ key, op_id, error }) => ({ key, op_id, error })),
        conflicts: (await store.listConflicts()).length,
        adjustments: (await store.listAdjustments()).length,
      };
    }),
  };
}
