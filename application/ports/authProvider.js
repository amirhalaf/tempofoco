/**
 * Port de saída: Provedor de autenticação (Etapa 10, Regra #26).
 *
 * O escopo do armazenamento (local × conta) é decidido no boot a partir de
 * `getSession()`, de forma síncrona. O adapter concreto é
 * `adapters/driven/supabaseAuth.js`; nos testes, um objeto injetado em
 * `globalThis.__TEMPOFOCO_TEST_AUTH__` cumpre a mesma parte síncrona.
 *
 * @typedef {Object} AuthProvider
 * @property {() => ({ accountId: string } | null)} getSession  - Sessão gravada neste aparelho; lança se estiver ilegível (escopo `blocked`)
 * @property {(cb: () => void) => void} [onChange]              - Outra aba entrou ou saiu
 *
 * @typedef {{ ok: true } | { ok: false, message: string }} AuthResult
 *
 * @typedef {AuthProvider & {
 *   user(): ({ id: string, email: string, expired: boolean } | null),
 *   signIn(email: string, password: string): Promise<AuthResult>,
 *   signUp(email: string, password: string): Promise<AuthResult & { signedIn?: boolean }>,
 *   requestPasswordReset(email: string): Promise<AuthResult>,
 *   updatePassword(password: string): Promise<AuthResult>,
 *   signOut(): Promise<AuthResult>,
 *   refreshIfNeeded(): Promise<{ ok: boolean, expired?: boolean, offline?: boolean }>,
 *   consumeRedirect(): (null | { type: 'signup'|'recovery'|'error', message?: string }),
 * }} AccountAuth
 */
export {};
