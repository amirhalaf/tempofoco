/**
 * Etapa 7 — fonte da sessão de conta (Regra #26). SEM autenticação real e sem
 * rede: o Supabase só entra na Etapa 10.
 *
 * A flag do modo conta é a presença de um provedor injetado ANTES do boot em
 * `globalThis.__TEMPOFOCO_TEST_AUTH__` (os testes fazem isso por
 * `addInitScript`, simulando o serviço de autenticação). No app publicado não
 * existe provedor: `enabled` é false, a sessão é sempre "nenhuma" e o app fica
 * no modo local, exatamente como antes.
 *
 * Provedor: `{ getSession(): { accountId } | null, onChange?(cb) }`.
 * @returns {{ enabled: boolean, read(): unknown, onChange(cb: () => void): void }}
 */
export function createAuthSession(provider = globalThis.__TEMPOFOCO_TEST_AUTH__) {
  const usable = !!provider && typeof provider.getSession === 'function';
  return {
    enabled: usable,
    read() { return usable ? provider.getSession() : null; },
    onChange(cb) {
      if (usable && typeof provider.onChange === 'function') provider.onChange(cb);
    },
  };
}
