// Etapa 8 — servidor falso em memória, com as regras que o Supabase terá na
// Etapa 9 (Regra #27). Nenhuma rede: só objetos JS.
//  - cada linha tem `version`, dada pelo servidor, e `seq` global (cursor);
//  - comparar e trocar: só aplica se `base_version` é a versão atual;
//  - `op_id` já visto devolve o resultado de antes, sem aplicar de novo;
//  - FK do filho para o pai (o pai pode estar excluído logicamente);
//  - tabelas só de inserção, com chave única (`uniqueKey`);
//  - exclusão sempre lógica: o conteúdo continua guardado;
//  - falhas injetáveis: sem rede antes de aplicar, resposta perdida depois de
//    aplicar, erro permanente por validação.
import { SYNC_TABLES, tableSpec } from '../../domain/services/syncSchema.js';

const clone = (v) => JSON.parse(JSON.stringify(v));

export function createFakeSupabase({ tables = SYNC_TABLES, rng = Math.random, validate = () => null } = {}) {
  const rows = new Map();          // "tabela:id" → { table, id, version, deleted, fields, seq }
  const history = new Map();       // "tabela:id" → todas as versões aceitas (para os testes)
  const opLog = new Map();         // op_id → resultado devolvido na primeira vez
  const applyCount = new Map();    // op_id → quantas vezes foi aplicado (tem de ser ≤ 1)
  let seq = 0;
  const faults = { offline: false, beforeApply: 0, afterApply: 0, beforePull: 0 };
  const stats = { applyCalls: 0, pullCalls: 0, networkErrors: 0 };

  const k = (t, id) => `${t}:${id}`;
  const snapshot = (r) => clone({ table: r.table, id: r.id, version: r.version, deleted: r.deleted, fields: r.fields });

  function write(table, id, deleted, fields) {
    const cur = rows.get(k(table, id));
    const next = { table, id, version: (cur?.version ?? 0) + 1, deleted: deleted === true, fields: clone(fields ?? {}), seq: ++seq };
    rows.set(k(table, id), next);
    if (!history.has(k(table, id))) history.set(k(table, id), []);
    history.get(k(table, id)).push(snapshot(next));
    return snapshot(next);
  }

  function applyOne(op) {
    // Reenvio de um op_id já visto: repete a resposta original ("aplicado" vira
    // "duplicate", com a MESMA linha; "recusado" continua "recusado").
    if (opLog.has(op.op_id)) {
      const first = clone(opLog.get(op.op_id));
      return first.status === 'applied' ? { ...first, status: 'duplicate' } : first;
    }
    const spec = tableSpec(tables, op.table);
    const cur = rows.get(k(op.table, op.row_id));
    let result;
    const invalid = validate(op);
    if (invalid) {
      result = { status: 'error', code: 'invalid', permanent: true, message: invalid };
    } else if (spec.kind === 'append') {
      const key = spec.uniqueKey ? op.fields?.[spec.uniqueKey] : undefined;
      const owner = key === undefined ? null : [...rows.values()].find((r) => r.table === op.table && r.fields?.[spec.uniqueKey] === key && r.id !== op.row_id);
      if (cur) result = { status: 'applied', row: snapshot(cur) };
      else if (owner) result = { status: 'rejected', reason: 'duplicate_key', row: snapshot(owner) };
      else result = { status: 'applied', row: write(op.table, op.row_id, false, op.fields) };
    } else if (cur ? cur.version !== op.base_version : op.base_version !== null) {
      result = cur ? { status: 'conflict', row: snapshot(cur) } : { status: 'error', code: 'missing', permanent: true };
    } else if (spec.parent && !rows.has(k(spec.parent.table, op.fields?.[spec.parent.field]))) {
      result = { status: 'error', code: 'fk', permanent: true, message: `${spec.parent.table} ausente` };
    } else {
      result = { status: 'applied', row: write(op.table, op.row_id, op.deleted, op.fields) };
    }
    if (result.status === 'applied' || result.status === 'rejected') {
      opLog.set(op.op_id, result);
      if (result.status === 'applied') applyCount.set(op.op_id, (applyCount.get(op.op_id) ?? 0) + 1);
    }
    return clone(result);
  }

  const offline = () => { stats.networkErrors++; return new Error('sem rede'); };

  return {
    faults, stats,
    async apply(ops) {
      stats.applyCalls++;
      if (faults.offline || rng() < faults.beforeApply) throw offline();
      const results = ops.map(applyOne);                 // cada operação vale sozinha (falha parcial possível)
      if (rng() < faults.afterApply) throw offline();     // aplicou, mas a resposta se perdeu
      return results;
    },
    async pull(since, limit = 500) {
      stats.pullCalls++;
      if (faults.offline || rng() < faults.beforePull) throw offline();
      const page = [...rows.values()].filter((r) => r.seq > since).sort((a, b) => a.seq - b.seq).slice(0, limit);
      return { rows: page.map(snapshot), cursor: page.length ? page[page.length - 1].seq : since };
    },
    // ── Inspeção pelos testes ───────────────────────────────────────────────
    rows: () => [...rows.values()].map(snapshot),
    row: (table, id) => (rows.has(k(table, id)) ? snapshot(rows.get(k(table, id))) : null),
    maxApplyCount: () => Math.max(0, ...applyCount.values()),
    /** Versões aceitas de uma linha, da primeira à atual. */
    history: (table, id) => clone(history.get(k(table, id)) ?? []),
    /** Escrita direta, como se outro aparelho tivesse enviado (para cenários de teste). */
    serverWrite: (table, id, deleted, fields) => write(table, id, deleted, fields),
  };
}
