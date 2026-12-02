/**
 * Etapa 8 — motor de mesclagem da sincronização (Regra #27). Puro: sem DOM,
 * sem armazenamento, sem rede, sem relógio.
 *
 * Modelo de linha (uma por registro sincronizável):
 *   local:   { id, deleted: boolean, fields: {...} }               (o que o aparelho mostra)
 *   base:    { id, version, deleted, fields }                      (última versão do servidor que este aparelho conhece)
 *   remota:  { id, version, deleted, fields }                      (versão atual do servidor)
 *
 * `version` é dada SÓ pelo servidor (inteiro que sobe a cada alteração aceita);
 * nunca se usa o relógio dos aparelhos. Uma alteração local é "pendente"
 * enquanto `local ≠ base` — a fila de envio deriva dessa diferença.
 *
 * Mesclagem de 3 vias, campo a campo (`merge3`):
 *  - só um lado mudou o campo → vale a mudança;
 *  - os dois mudaram para o mesmo valor → esse valor;
 *  - os dois mudaram para valores diferentes:
 *      · escalar (D20): a edição local pendente prevalece; o valor do outro
 *        aparelho vai para a lista de conflitos ("usar este valor");
 *      · texto livre (D15): idem, e o conflito guarda a CÓPIA integral do texto
 *        do outro aparelho — nunca é descartado;
 *      · coleção com ids (séries do treino): união pelos ids, item a item.
 *  - exclusão × edição (D16): a exclusão vence (`deleted` é mesclado à parte),
 *    mas os campos continuam mesclados dentro da linha excluída (o conteúdo
 *    fica recuperável) e o lado que editou ganha um registro de conflito.
 */

export const FIELD = Object.freeze({ SCALAR: 'scalar', TEXT: 'text', COLLECTION: 'collection' });

// ── Igualdade estável (JSON com chaves ordenadas) ────────────────────────────
export function canonical(value) {
  if (value === undefined) return 'undefined';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  return `{${Object.keys(value).sort().filter((k) => value[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
}
export const same = (a, b) => canonical(a) === canonical(b);

/** Conteúdo comparável de uma linha (sem id nem versão). null = linha ausente. */
export function rowContent(row) {
  if (!row) return null;
  return { deleted: row.deleted === true, fields: row.fields ?? {} };
}
export const sameContent = (a, b) => same(rowContent(a), rowContent(b));

/** Há alteração local ainda não aceita pelo servidor? (`local ≠ base`) */
export function isPending(base, local) {
  if (!local) return false;                 // sem linha local: nada a enviar (exclusão é sempre lógica)
  return !base || !sameContent(base, local);
}

/** Monotonicidade: só se aplica uma versão remota mais nova que a conhecida. */
export function isNewer(base, remote) {
  return !base || (Number.isSafeInteger(remote?.version) && remote.version > base.version);
}

// ── Especificação de tabela ──────────────────────────────────────────────────
/**
 * spec: { table, kind: 'row'|'append', parent?: { table, field }, uniqueKey?: string,
 *         fields: { nome: 'scalar' | 'text' | { kind: 'collection', item: { fields } } } }
 * Campo fora da especificação é tratado como escalar.
 */
function fieldKind(fields, name) {
  const f = fields?.[name];
  if (!f) return { kind: FIELD.SCALAR };
  return typeof f === 'string' ? { kind: f } : f;
}

const hasIds = (arr) => Array.isArray(arr) && arr.every((it) => it && typeof it === 'object' && typeof it.id === 'string' && it.id);

// ── Mesclagem ────────────────────────────────────────────────────────────────
function mergeValue(desc, b, l, r, path, out) {
  if (same(l, r)) return l;
  if (same(b, l)) return r;
  if (same(b, r)) return l;
  if (desc.kind === FIELD.COLLECTION && hasIds(l) && hasIds(r) && (b === undefined || b === null || hasIds(b))) {
    return mergeCollection(desc.item ?? {}, Array.isArray(b) ? b : [], l, r, path, out);
  }
  out.push({ kind: desc.kind === FIELD.TEXT ? 'text_copy' : 'scalar', path, base: b, local: l, remote: r });
  return l;                                 // D20 / D15: a edição local pendente prevalece
}

function mergeFields(spec, b, l, r, path, out) {
  const names = new Set([...Object.keys(b ?? {}), ...Object.keys(l ?? {}), ...Object.keys(r ?? {})]);
  const merged = {};
  for (const name of [...names].sort()) {
    const v = mergeValue(fieldKind(spec.fields, name), b?.[name], l?.[name], r?.[name], [...path, name], out);
    if (v !== undefined) merged[name] = v;
  }
  return merged;
}

/** Coleção de objetos com `id`: união pelos ids; remoção vence edição (D16). */
function mergeCollection(itemSpec, b, l, r, path, out) {
  const B = new Map(b.map((it) => [it.id, it]));
  const L = new Map(l.map((it) => [it.id, it]));
  const R = new Map(r.map((it) => [it.id, it]));
  const order = [...r.map((it) => it.id), ...l.map((it) => it.id).filter((id) => !R.has(id))];
  const result = [];
  for (const id of order) {
    const bi = B.get(id), li = L.get(id), ri = R.get(id);
    const p = [...path, id];
    if (!bi) {                                       // criado depois da base
      if (li && ri) result.push(mergeItem(itemSpec, null, li, ri, p, out));
      else result.push(li ?? ri);
      continue;
    }
    if (!li || !ri) {                                // removido de um lado: a remoção vence
      const survivor = li ?? ri;
      if (survivor && !same(bi, survivor)) {
        out.push({ kind: 'item_deleted', path: p, deletedBy: li ? 'remote' : 'local', content: survivor });
      }
      continue;
    }
    result.push(mergeItem(itemSpec, bi, li, ri, p, out));
  }
  return result;
}

function mergeItem(itemSpec, b, l, r, path, out) {
  const { id, ...bf } = b ?? {};
  const { id: lid, ...lf } = l;
  const { ...rf } = r; delete rf.id;
  return { id: lid, ...mergeFields(itemSpec, b ? bf : {}, lf, rf, path, out) };
}

/**
 * Mesclagem de 3 vias de uma linha.
 * @returns {{ row: { id, deleted, fields }, conflicts: Array<Object> }}
 *   Cada conflito traz `kind` ('scalar' | 'text_copy' | 'item_deleted' | 'deleted_edit'),
 *   `path` e os valores necessários para recuperar o lado que não prevaleceu.
 */
export function merge3(spec, base, local, remote) {
  const out = [];
  const b = rowContent(base) ?? { deleted: false, fields: {} };
  const l = rowContent(local);
  const r = rowContent(remote);
  const fields = mergeFields(spec, b.fields, l.fields, r.fields, [], out);
  // `deleted` é mesclado à parte dos campos, por isso a exclusão vence a edição
  // (D16): editar campos nunca desfaz uma exclusão do outro lado. Booleano em 3
  // vias: se os dois lados mudaram, mudaram para o mesmo valor.
  const deleted = same(b.deleted, l.deleted) ? r.deleted : l.deleted;
  // Exclusão de um lado com edição do outro: o conteúdo editado fica na linha
  // excluída (recuperável) e o conflito registra quem editou o quê.
  if (deleted && !b.deleted) {
    if (l.deleted && !r.deleted && !same(b.fields, r.fields)) out.push({ kind: 'deleted_edit', path: [], deletedBy: 'local', content: r.fields });
    if (r.deleted && !l.deleted && !same(b.fields, l.fields)) out.push({ kind: 'deleted_edit', path: [], deletedBy: 'remote', content: l.fields });
  }
  return { row: { id: remote.id, deleted, fields }, conflicts: out };
}

// ── Operações da fila ────────────────────────────────────────────────────────
export const rowKey = (table, id) => `${table}:${id}`;

/** Impressão digital do conteúdo de uma operação (mesmo conteúdo ⇒ mesmo op_id). */
export function opFingerprint(table, id, baseVersion, local) {
  return canonical({ table, id, baseVersion, content: rowContent(local) });
}

/**
 * Operação da fila (outbox): uma por linha pendente, com o conteúdo inteiro e a
 * versão em que se baseou (o servidor só aceita se ainda for a atual).
 */
export function buildOp({ table, local, base, opId, createdAt }) {
  const baseVersion = base ? base.version : null;
  return {
    key: rowKey(table, local.id),
    op_id: opId,
    table,
    row_id: local.id,
    base_version: baseVersion,
    deleted: local.deleted === true,
    fields: local.fields ?? {},
    fingerprint: opFingerprint(table, local.id, baseVersion, local),
    created_at: createdAt,
    attempts: 0,
    status: 'pending',               // 'pending' | 'failed' (erro permanente, visível)
    error: null,
  };
}

/** Id estável de um conflito: o mesmo conflito, registrado de novo, não duplica. */
export function conflictId(table, rowId, remoteVersion, c) {
  return `${table}:${rowId}:v${remoteVersion}:${c.kind}:${c.path.join('/')}`;
}
