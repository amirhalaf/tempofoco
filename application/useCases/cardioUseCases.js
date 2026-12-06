import { fmtD } from '../../shared/utils.js';
import { createCardioActivity } from '../../domain/entities/cardioActivity.js';
import { validateCardioInput, isValidStoredActivity } from '../../domain/services/cardioValidator.js';
import { splitActivities, sortHistory } from '../../domain/services/cardioProgressAnalyzer.js';

/**
 * Cardio V1 — casos de uso (registrar, editar, excluir, listar).
 *
 * Não recebe playerUC, hábitos nem livro-razão: o Cardio V1 não concede XP e
 * não marca hábito nenhum.
 *
 * Preservação: cada operação lê o armazenamento de novo (nada fica em cache)
 * e mexe SÓ no item com o id certo. Itens que não passam em
 * isValidStoredActivity e campos desconhecidos (do documento ou de um item)
 * são regravados exatamente como estavam. Chave ilegível ou armazenamento
 * indisponível: nada é gravado.
 *
 * Resultado das operações:
 *   { ok:true, activity }                       — gravado
 *   { ok:true, activity, duplicate:true }       — `add` repetido com o mesmo id: nada gravado
 *   { ok:false, reason:'invalid', errors }      — entrada recusada pelo validador
 *   { ok:false, reason:'unreadable' }           — chave ilegível, preservada
 *   { ok:false, reason:'unavailable' }          — armazenamento inacessível
 *   { ok:false, reason:'not_found' }            — id inexistente (ou registro ilegível)
 *   { ok:false, reason:'save' }                 — gravação recusada (aba sem controle ou navegador)
 */
export function makeCardioUseCases({ repository, now = () => new Date() }) {

  /** Documento atual para gravar, ou o motivo para não gravar. */
  function _doc() {
    const r = repository.read();
    if (r.state === 'ok')      return { doc: r.data };
    if (r.state === 'missing') return { doc: { version: 1, activities: [] } };
    return { error: { ok: false, reason: r.state } };   // unreadable | unavailable
  }

  const _indexOf = (doc, id) =>
    doc.activities.findIndex((a) => isValidStoredActivity(a) && a.id === id);

  /**
   * Histórico (mais recente primeiro) e quantos registros não puderam ser lidos.
   * @returns {{ status:'ok'|'unreadable'|'unavailable', activities:object[], invalidCount:number }}
   */
  function list() {
    const r = repository.read();
    if (r.state === 'unreadable' || r.state === 'unavailable') return { status: r.state, activities: [], invalidCount: 0 };
    const { valid, invalidCount } = splitActivities(r.state === 'ok' ? r.data.activities : []);
    return { status: 'ok', activities: sortHistory(valid), invalidCount };
  }

  /** Um registro válido pelo id, ou null. */
  function get(id) {
    const r = repository.read();
    if (r.state !== 'ok') return null;
    return r.data.activities.find((a) => isValidStoredActivity(a) && a.id === id) ?? null;
  }

  /**
   * @param {object} input  campos do formulário (ver validateCardioInput)
   * @param {{ id?:string }} [opts]  id gerado uma vez por formulário: repetir o
   *   envio com o mesmo id não cria um segundo registro.
   */
  function add(input, { id } = {}) {
    const v = validateCardioInput(input, { today: fmtD(now()) });
    if (!v.ok) return { ok: false, reason: 'invalid', errors: v.errors };
    const { doc, error } = _doc();
    if (error) return error;
    if (id !== undefined) {
      const i = _indexOf(doc, id);
      if (i !== -1) return { ok: true, activity: doc.activities[i], duplicate: true };
    }
    const activity = createCardioActivity({ ...v.value, id, createdAt: now().toISOString() });
    const next = { ...doc, activities: [...doc.activities, activity] };
    if (repository.save(next) === false) return { ok: false, reason: 'save' };
    return { ok: true, activity };
  }

  /** Edita no lugar: mantém id, createdAt e campos desconhecidos do item; atualiza updatedAt. */
  function update(id, input) {
    const v = validateCardioInput(input, { today: fmtD(now()) });
    if (!v.ok) return { ok: false, reason: 'invalid', errors: v.errors };
    const { doc, error } = _doc();
    if (error) return error;
    const i = _indexOf(doc, id);
    if (i === -1) return { ok: false, reason: 'not_found' };
    const old = doc.activities[i];
    const activity = {
      ...old,
      ...createCardioActivity({ ...v.value, id: old.id, createdAt: old.createdAt, updatedAt: now().toISOString() }),
    };
    const activities = [...doc.activities];
    activities[i] = activity;
    if (repository.save({ ...doc, activities }) === false) return { ok: false, reason: 'save' };
    return { ok: true, activity };
  }

  /** Exclui só o registro com esse id (o primeiro válido, se houver repetição). */
  function remove(id) {
    const { doc, error } = _doc();
    if (error) return error;
    const i = _indexOf(doc, id);
    if (i === -1) return { ok: false, reason: 'not_found' };
    const activity = doc.activities[i];
    const activities = doc.activities.filter((_, j) => j !== i);
    if (repository.save({ ...doc, activities }) === false) return { ok: false, reason: 'save' };
    return { ok: true, activity };
  }

  return { list, get, add, update, remove };
}
