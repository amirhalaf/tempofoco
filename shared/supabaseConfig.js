/**
 * Etapa 10 — endereço e chave PÚBLICA do projeto Supabase.
 *
 * Só a Project URL e a chave anon/publishable entram aqui: elas são públicas
 * por natureza (vão para todo navegador que abre o app) e quem protege os
 * dados é a RLS (supabase/migrations/0002_rls.sql).
 *
 * NUNCA coloque aqui (nem em nenhum arquivo do projeto) a chave service_role /
 * secret nem a senha do banco: o teste "nenhum arquivo traz uma chave de
 * serviço" falha.
 *
 * Vazio = contas indisponíveis (o app segue só local). O modo conta também
 * exige `?conta=1` na URL até a Etapa 14.
 */
export const SUPABASE_URL = 'https://fzjktuscighpvcvieobv.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_9JfE253gYWVrId8Bw7CFpA_zvHgMhwm';

/** Parâmetro da URL que liga o modo conta (beta) até a liberação (Etapa 14). */
export const ACCOUNT_FLAG_PARAM = 'conta';
