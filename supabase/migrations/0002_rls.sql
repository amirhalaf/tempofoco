-- TempoFoco — Etapa 9 (2/3): Row Level Security.
--
-- Regra: cada usuário logado só enxerga e só grava as PRÓPRIAS linhas.
-- O papel `anon` (sem login) não tem acesso nenhum. Ninguém apaga linhas
-- pelo cliente (exclusão é lógica). Logs de hábito e eventos de XP nunca
-- mudam depois de gravados (o gatilho de 0001 garante; a política de UPDATE
-- abaixo nem os alcança).
--
-- A chave `service_role` ignora RLS: ela NUNCA vai para o app nem para o
-- repositório.

alter table public.sync_rows enable row level security;
alter table public.sync_ops  enable row level security;
alter table public.sync_rows force row level security;
alter table public.sync_ops  force row level security;

-- Sem acesso para quem não está logado.
revoke all on public.sync_rows from anon;
revoke all on public.sync_ops  from anon;
revoke all on sequence public.tf_sync_seq from anon;
-- tf_sync_table_kind (0001) é usada pela restrição, pelo gatilho e pela
-- política de UPDATE — só precisa ser executável por quem grava (`authenticated`).
revoke all on function public.tf_sync_table_kind(text) from public, anon;
grant execute on function public.tf_sync_table_kind(text) to authenticated;

-- Usuário logado: ler, inserir e atualizar (nunca apagar).
revoke all on public.sync_rows from authenticated;
revoke all on public.sync_ops  from authenticated;
grant select, insert, update on public.sync_rows to authenticated;
grant select, insert         on public.sync_ops  to authenticated;
grant usage on sequence public.tf_sync_seq to authenticated;

-- ── sync_rows ───────────────────────────────────────────────────────────────
drop policy if exists sync_rows_select on public.sync_rows;
create policy sync_rows_select on public.sync_rows
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists sync_rows_insert on public.sync_rows;
create policy sync_rows_insert on public.sync_rows
  for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists sync_rows_update on public.sync_rows;
create policy sync_rows_update on public.sync_rows
  for update to authenticated
  using (user_id = (select auth.uid()) and public.tf_sync_table_kind(tbl) = 'row')
  with check (user_id = (select auth.uid()));

-- (sem política de DELETE: o cliente não apaga nada)

-- ── sync_ops ────────────────────────────────────────────────────────────────
drop policy if exists sync_ops_select on public.sync_ops;
create policy sync_ops_select on public.sync_ops
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists sync_ops_insert on public.sync_ops;
create policy sync_ops_insert on public.sync_ops
  for insert to authenticated
  with check (user_id = (select auth.uid()));
