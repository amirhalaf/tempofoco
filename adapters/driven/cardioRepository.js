/**
 * Cardio V1 — repositório da chave `cardio_v1`.
 * Armazena: { version: 1, activities: CardioActivity[] }
 *
 * Diferente dos repositórios antigos, `read()` distingue os estados — um dado
 * ilegível nunca é confundido com "não existe":
 *   missing     — a chave não existe (primeiro uso): pode criar;
 *   ok          — documento no formato esperado (`data`);
 *   unreadable  — existe, mas não é JSON ou não tem o formato (inclusive
 *                 versão desconhecida, de um app mais novo): NUNCA é regravada;
 *   unavailable — armazenamento ou escopo inacessível: nada lido.
 *
 * `save()` confere de novo, no mesmo instante da gravação, que o que está
 * gravado não é ilegível — mesmo que quem chama não tenha lido antes. Recusa
 * sem o aviso central de falha (não é armazenamento cheio): quem chama
 * consulta `read()` e explica. Itens individuais NÃO são conferidos aqui:
 * o documento é gravado como recebido (os casos de uso preservam itens que
 * não reconhecem).
 */
export const CARDIO_STORAGE_KEY = 'cardio_v1';
export const CARDIO_DOC_VERSION = 1;

/** Documento no formato que esta versão sabe ler e regravar. */
export function isCardioDocument(doc) {
  return !!doc && typeof doc === 'object' && !Array.isArray(doc)
    && doc.version === CARDIO_DOC_VERSION && Array.isArray(doc.activities);
}

function parse(raw) {
  let doc;
  try { doc = JSON.parse(raw); } catch { return null; }
  return isCardioDocument(doc) ? doc : null;
}

export function createCardioRepository({ onSaveError, canWrite, keyFor } = {}) {
  // Etapa 7 (Regra #26): chave física do escopo desta página — no modo local é
  // a chave de sempre; numa conta, `acct:<id>:` + a chave. Resolvida a cada
  // acesso, dentro do try: escopo indisponível = nada é lido nem gravado.
  const key = () => (keyFor ? keyFor(CARDIO_STORAGE_KEY) : CARDIO_STORAGE_KEY);

  /** @returns {{ state:'missing' } | { state:'ok', data:object } | { state:'unreadable' } | { state:'unavailable' }} */
  function read() {
    let raw;
    try {
      raw = localStorage.getItem(key());
    } catch {
      return { state: 'unavailable' };
    }
    if (raw === null) return { state: 'missing' };
    const data = parse(raw);
    return data ? { state: 'ok', data } : { state: 'unreadable' };
  }

  /** Mesmo contrato dos outros repositórios: o documento, ou null (ausente, ilegível ou indisponível). */
  function load() {
    const r = read();
    return r.state === 'ok' ? r.data : null;
  }

  /**
   * @returns {boolean} false se não gravou: sem controle da aba (AUD-05), dado
   *   ilegível na chave (preservado), documento fora do formato, ou falha do
   *   navegador (esta última avisa onSaveError — AUD-06).
   */
  function save(doc) {
    if (canWrite && !canWrite()) return false;
    if (!isCardioDocument(doc)) return false;
    let k = CARDIO_STORAGE_KEY;
    try {
      const current = localStorage.getItem(k = key());
      if (current !== null && parse(current) === null) return false;   // ilegível: nunca por cima
      localStorage.setItem(k = key(), JSON.stringify(doc));
      return true;
    } catch {
      onSaveError?.(k);
      return false;
    }
  }

  return { read, load, save };
}
