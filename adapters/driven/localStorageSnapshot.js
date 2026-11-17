/**
 * Etapa 3 — retrato SÓ DE LEITURA das chaves pedidas, para o backup local.
 * Nunca grava. Com o armazenamento bloqueado pelo navegador (AUD-07), o
 * acesso lança — devolve `ok:false` em vez de um retrato vazio, para o backup
 * não sair "completo" sem dado nenhum.
 * @param {string[]} keys
 * @returns {{ ok: true, raw: Object<string, string|null> } | { ok: false }}
 */
export function readStorageSnapshot(keys) {
  try {
    const raw = {};
    for (const key of keys) raw[key] = localStorage.getItem(key);
    return { ok: true, raw };
  } catch {
    return { ok: false };
  }
}
