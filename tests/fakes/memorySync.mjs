// Etapa 8 — memórias de um aparelho para os testes do motor (Regra #27):
//  - createMemoryLocal(): os dados que o aparelho mostra (a porta `local`);
//  - createMemoryStore(): base/fila/conflitos, com a mesma interface do
//    indexedDbSyncStore e `commit` atômico; `crashAfter(n)` faz a n-ésima
//    gravação lançar ANTES de gravar (aba fechada no meio).
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const key = (t, id) => `${t}:${id}`;

export function createMemoryLocal() {
  const rows = new Map();
  let crashIn = Infinity;
  const crash = () => { if (--crashIn <= 0) { crashIn = Infinity; throw new Error('aba fechada'); } };
  return {
    /** A n-ésima gravação do motor na linha local lança ANTES de gravar. */
    crashAfter(n) { crashIn = n; },
    async listKeys() { return [...rows.values()].map(({ table, row }) => ({ table, id: row.id })); },
    async getRow(table, id) { return clone(rows.get(key(table, id))?.row ?? null); },
    async putRow(table, row) { crash(); rows.set(key(table, row.id), { table, row: clone(row) }); },
    async discard(table, id) { crash(); rows.delete(key(table, id)); },
    // ── uso direto pelos testes (o "app") ───────────────────────────────────
    edit(table, id, mutate) {
      const cur = rows.get(key(table, id))?.row ?? { id, deleted: false, fields: {} };
      const next = clone(cur);
      mutate(next);
      rows.set(key(table, id), { table, row: next });
    },
    snapshot() {
      return Object.fromEntries([...rows.entries()].sort().map(([k, { row }]) => [k, { deleted: row.deleted === true, fields: row.fields }]));
    },
  };
}

export function createMemoryStore() {
  const data = { base: new Map(), outbox: new Map(), conflicts: new Map(), adjustments: new Map(), meta: new Map() };
  let crashIn = Infinity;
  return {
    crashAfter(n) { crashIn = n; },
    async getBase(table, id) { return clone(data.base.get(key(table, id)) ?? null); },
    async listBaseKeys() { return [...data.base.values()].map(({ table, id }) => ({ table, id })); },
    async listOps() { return clone([...data.outbox.values()]); },
    async listConflicts() { return clone([...data.conflicts.values()]); },
    async listAdjustments() { return clone([...data.adjustments.values()]); },
    async getMeta(name) { return clone(data.meta.get(name)); },
    async commit({ bases = [], ops = [], deleteOps = [], conflicts = [], adjustments = [], meta = {} } = {}) {
      if (--crashIn <= 0) { crashIn = Infinity; throw new Error('aba fechada'); }
      for (const b of bases) data.base.set(b.key, clone(b));
      for (const op of ops) data.outbox.set(op.key, clone(op));
      for (const k of deleteOps) data.outbox.delete(k);
      for (const c of conflicts) if (!data.conflicts.has(c.id)) data.conflicts.set(c.id, clone(c));
      for (const a of adjustments) data.adjustments.set(a.id, clone(a));
      for (const [k, v] of Object.entries(meta)) data.meta.set(k, clone(v));
    },
    _data: data,
  };
}
