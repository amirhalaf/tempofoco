/**
 * Etapa 3 — retrato SÓ DE LEITURA das chaves pedidas, para o backup local.
 * Nunca grava. Com o armazenamento bloqueado pelo navegador (AUD-07), o
 * acesso lança — devolve `ok:false` em vez de um retrato vazio, para o backup
 * não sair "completo" sem dado nenhum.
 *
 * Etapa 7 (Regra #26): `keyFor` traduz cada chave lógica para a chave física
 * do escopo da página (local = a mesma; conta = `acct:<id>:` + chave). O
 * retrato volta indexado pela chave LÓGICA, então o backup tem sempre o mesmo
 * formato; numa conta ele só contém os dados dela.
 * @param {string[]} keys
 * @param {(logicalKey: string) => string} [keyFor]
 * @returns {{ ok: true, raw: Object<string, string|null> } | { ok: false }}
 */
export function readStorageSnapshot(keys, keyFor) {
  try {
    const raw = {};
    for (const key of keys) raw[key] = localStorage.getItem(keyFor ? keyFor(key) : key);
    return { ok: true, raw };
  } catch {
    return { ok: false };
  }
}
