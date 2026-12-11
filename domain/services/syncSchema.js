/**
 * Etapa 8 — tabelas sincronizáveis e o tipo de cada campo (Regra #27). Puro.
 *
 * A ordem da lista é a ordem de envio: pai antes de filho (exercícios antes de
 * fichas e sessões; livros antes de resenhas). `kind`:
 *  - 'row'    — registro editável: versão do servidor, mesclagem campo a campo;
 *  - 'append' — só criação (logs de hábito, eventos de XP): nunca conflita, se
 *               soma; `uniqueKey` faz o servidor recusar a mesma chave com
 *               outro id (o mesmo XP nunca é pago duas vezes entre aparelhos).
 * Campo ausente da lista = escalar. A tradução das chaves do aparelho em
 * linhas fica em adapters/driven/localSyncSource.js (Etapa 11b); a ligação ao
 * app é da Etapa 11c — nada aqui é lido pelo app hoje.
 */
import { FIELD } from './syncMerge.js';

const SETS = { kind: FIELD.COLLECTION, item: { fields: {} } };
const ENTRIES = { kind: FIELD.COLLECTION, item: { fields: { sets: SETS } } };

export const SYNC_TABLES = Object.freeze([
  // Etapa 11b: perfil (só nome, classe e caminho), configuração e ofensiva de
  // cada hábito, dias concluídos (só criação, id "<hábito>:AAAA-MM-DD"), metas
  // de leitura por ano e atividades de cardio.
  { table: 'profile',         kind: 'row',    fields: {} },
  { table: 'habit_settings',  kind: 'row',    fields: {} },
  { table: 'habit_days',      kind: 'append', fields: {} },
  { table: 'exercises',       kind: 'row',    fields: { name: FIELD.SCALAR } },
  { table: 'workout_plans',   kind: 'row',    fields: { name: FIELD.SCALAR, exercises: FIELD.SCALAR } },   // ordem da ficha: o array inteiro, com conflito visível
  { table: 'workout_sessions', kind: 'row',   fields: { notes: FIELD.TEXT, entries: ENTRIES } },
  { table: 'books',           kind: 'row',    fields: { title: FIELD.SCALAR, author: FIELD.SCALAR } },
  { table: 'reviews',         kind: 'row',    parent: { table: 'books', field: 'bookId' }, fields: { text: FIELD.TEXT } },
  { table: 'notes',           kind: 'row',    fields: { text: FIELD.TEXT } },
  { table: 'reading_goals',   kind: 'row',    fields: {} },
  { table: 'calendar_events', kind: 'row',    fields: { title: FIELD.SCALAR, notes: FIELD.TEXT } },
  { table: 'cardio_activities', kind: 'row',  fields: { notes: FIELD.TEXT } },
  { table: 'habit_logs',      kind: 'append', fields: {} },
  { table: 'xp_events',       kind: 'append', uniqueKey: 'key', fields: {} },
].map(Object.freeze));

/** Especificação por nome de tabela. */
export function tableSpec(tables, name) {
  const spec = tables.find((t) => t.table === name);
  if (!spec) throw new Error(`tabela não sincronizável: ${name}`);
  return spec;
}

/** Posição de envio (pai antes de filho). */
export const tableOrder = (tables, name) => tables.findIndex((t) => t.table === name);
