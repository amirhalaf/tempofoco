-- TempoFoco — Etapa 9 (1/3): esquema da sincronização (Regra #27).
--
-- Rode no SQL Editor do Supabase, nesta ordem: 0001, 0002, 0003.
-- Depois rode supabase/tests/rls.sql (ele desfaz tudo o que cria).
--
-- Desenho: o servidor guarda cada registro como o motor de mesclagem o vê
-- (domain/services/syncMerge.js): tabela lógica + id + versão + exclusão
-- lógica + campos (jsonb). É o mesmo contrato do servidor falso dos testes
-- (tests/fakes/fakeSupabase.mjs), sem tabela por entidade — os campos de cada
-- entidade continuam sendo definidos só no app (domain/services/syncSchema.js).
--
-- Garantias deste arquivo (valem para QUALQUER caminho de escrita, inclusive
-- um cliente que tente escrever direto na tabela, sem as funções):
--  * cada linha pertence a um usuário (user_id = auth.uid(), RLS em 0002);
--  * a versão só cresce de 1 em 1, e o cursor (seq) só cresce;
--  * exclusão é sempre lógica (DELETE não existe para o cliente);
--  * logs de hábito e eventos de XP são só de inserção: nunca mudam;
--  * a mesma chave de XP nunca existe duas vezes para o mesmo usuário.

-- ── Tabelas lógicas aceitas ─────────────────────────────────────────────────
-- Espelha SYNC_TABLES (o teste unitário compara as duas listas).
-- 'cardio_activities' já é aceita aqui; o app só a envia quando a Etapa 11
-- ligar o Cardio ao motor.
create or replace function public.tf_sync_table_kind(tbl text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case tbl
    when 'exercises'         then 'row'
    when 'workout_plans'     then 'row'
    when 'workout_sessions'  then 'row'
    when 'books'             then 'row'
    when 'reviews'           then 'row'
    when 'notes'             then 'row'
    when 'calendar_events'   then 'row'
    when 'cardio_activities' then 'row'
    when 'habit_logs'        then 'append'
    when 'xp_events'         then 'append'
    else null
  end
$$;

-- Cursor global de leitura incremental (pull). As escritas de um mesmo usuário
-- são serializadas por uma trava (0003), então, para cada usuário, a ordem do
-- seq é a ordem de gravação — o pull nunca pula uma linha.
create sequence if not exists public.tf_sync_seq;

create table if not exists public.sync_rows (
  user_id    uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  tbl        text        not null check (public.tf_sync_table_kind(tbl) is not null),
  row_id     text        not null check (char_length(row_id) between 1 and 200),
  version    integer     not null default 1 check (version >= 1),
  deleted    boolean     not null default false,
  fields     jsonb       not null default '{}'::jsonb check (jsonb_typeof(fields) = 'object'),
  seq        bigint      not null default nextval('public.tf_sync_seq'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, tbl, row_id),
  -- tamanho máximo de um registro (protege a cota do usuário): 256 KB
  constraint sync_rows_fields_size check (pg_column_size(fields) <= 262144)
);

create unique index if not exists sync_rows_user_seq on public.sync_rows (user_id, seq);

-- A mesma chave de XP só uma vez por usuário (o XP nunca é pago duas vezes
-- entre aparelhos — Regra #24/#27).
create unique index if not exists sync_rows_xp_key
  on public.sync_rows (user_id, (fields ->> 'key'))
  where tbl = 'xp_events';

-- Registro de operações já aplicadas: reenviar o mesmo op_id devolve a resposta
-- da primeira vez, sem aplicar de novo.
create table if not exists public.sync_ops (
  user_id    uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  op_id      text        not null check (char_length(op_id) between 1 and 200),
  result     jsonb       not null,
  created_at timestamptz not null default now(),
  primary key (user_id, op_id)
);

-- ── Invariantes por gatilho (valem também para escrita direta) ──────────────
create or replace function public.tf_sync_rows_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    -- O cliente nunca apaga (exclusão é lógica). Apagar a conta em auth.users
    -- remove as linhas em cascata: isso roda como dono da tabela e é permitido.
    if current_user in ('anon', 'authenticated') then
      raise exception 'tf: exclusão é sempre lógica (deleted = true)' using errcode = '42501';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    new.version    := 1;
    new.seq        := nextval('public.tf_sync_seq');
    new.created_at := now();
    new.updated_at := now();
    if public.tf_sync_table_kind(new.tbl) = 'append' and new.deleted then
      raise exception 'tf: % é só de inserção', new.tbl using errcode = '42501';
    end if;
    return new;
  end if;

  -- UPDATE
  if public.tf_sync_table_kind(old.tbl) = 'append' then
    raise exception 'tf: % é só de inserção', old.tbl using errcode = '42501';
  end if;
  if new.user_id is distinct from old.user_id
     or new.tbl is distinct from old.tbl
     or new.row_id is distinct from old.row_id then
    raise exception 'tf: dono, tabela e id de um registro não mudam' using errcode = '42501';
  end if;
  new.version    := old.version + 1;
  new.seq        := nextval('public.tf_sync_seq');
  new.created_at := old.created_at;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists sync_rows_guard on public.sync_rows;
create trigger sync_rows_guard
  before insert or update or delete on public.sync_rows
  for each row execute function public.tf_sync_rows_guard();

create or replace function public.tf_sync_ops_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'tf: o registro de operações não muda' using errcode = '42501';
  end if;
  return coalesce(new, old);   -- só a cascata de exclusão da conta chega aqui
end;
$$;

drop trigger if exists sync_ops_guard on public.sync_ops;
create trigger sync_ops_guard
  before update or delete on public.sync_ops
  for each row execute function public.tf_sync_ops_guard();
