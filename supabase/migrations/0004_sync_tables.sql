-- TempoFoco — Etapa 11a: tabelas novas e gravação só pelas funções (Regra #27).
--
-- Rode no SQL Editor do Supabase DEPOIS de 0001–0003 (projeto já com a
-- Etapa 9). Pode ser rodado de novo sem efeito colateral. Depois rode
-- supabase/tests/rls.sql: todas as linhas devem estar com ✅.
--
-- O que muda:
--  1. Quatro tabelas lógicas novas (mesma tabela física sync_rows):
--       profile         registro editável — o jogador da conta (id 'me')
--       habit_settings  registro editável — configuração e recorde de
--                       ofensiva de cada hábito (id = chave do hábito)
--       habit_days      só criação — um dia concluído de um hábito
--                       (id '<hábito>:AAAA-MM-DD'; o mesmo dia marcado em
--                       dois aparelhos vira UMA linha)
--       reading_goals   registro editável — meta de leitura de um ano (id 'AAAA')
--  2. Achado 5 da auditoria da Etapa 9: o usuário logado deixa de gravar
--     direto em sync_rows / sync_ops. Toda gravação passa por
--     tf_apply_changes, que valida identidade, versão e concorrência (trava
--     por usuário). Para isso ela passa a ser `security definer` (roda com o
--     dono das tabelas) — com search_path `pg_catalog, pg_temp`, checagem
--     explícita de auth.uid() e cada linha filtrada pelo usuário.
--     tf_apply_one deixa de ser chamável pelo cliente (rodava sem a trava).
--  3. Ofensiva histórica (habit_settings): `bestStreak` nunca diminui, e
--     `streak` só é trocado por um menor quando vem com um dia concluído mais
--     recente (`lastCompletedDate`) — vale para qualquer caminho de escrita.
--     Valores inválidos (ofensiva/recorde não numérico ou negativo, dia fora
--     de AAAA-MM-DD) contam como ausentes e nunca substituem um válido.

-- ── 1. Tabelas lógicas aceitas (substitui a lista de 0001) ──────────────────
-- Espelha SYNC_TABLES (o teste unitário compara as duas listas).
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
    when 'profile'           then 'row'
    when 'habit_settings'    then 'row'
    when 'reading_goals'     then 'row'
    when 'habit_logs'        then 'append'
    when 'xp_events'         then 'append'
    when 'habit_days'        then 'append'
    else null
  end
$$;

-- Formato do id nas tabelas novas (as antigas aceitam qualquer id de 1 a 200
-- caracteres, como antes).
create or replace function public.tf_sync_row_id_ok(tbl text, row_id text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case tbl
    when 'profile'        then row_id = 'me'
    when 'habit_settings' then row_id ~ '^[a-z][a-z0-9_]{0,31}$'
    when 'habit_days'     then row_id ~ '^[a-z][a-z0-9_]{0,31}:[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    when 'reading_goals'  then row_id ~ '^[0-9]{4}$'
    else true
  end
$$;

-- ── Gatilho de sync_rows (substitui o de 0001; mesmas garantias + as novas) ─
create or replace function public.tf_sync_rows_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_old_streak numeric;
  v_in_streak  numeric;
  v_old_best   numeric;
  v_new_best   numeric;
  v_best       numeric;
  v_old_day    text;
  v_new_day    text;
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
    if not public.tf_sync_row_id_ok(new.tbl, new.row_id) then
      raise exception 'tf: id inválido para %', new.tbl using errcode = '22023';
    end if;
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

  -- Ofensiva histórica: um valor maior nunca é trocado por um menor.
  -- Só contam valores válidos: ofensiva/recorde = número >= 0; dia =
  -- texto AAAA-MM-DD. Valor inválido é tratado como ausente — nunca
  -- substitui um válido gravado.
  if old.tbl = 'habit_settings' then
    v_old_streak := case when jsonb_typeof(old.fields -> 'streak') = 'number'
                          and (old.fields ->> 'streak')::numeric >= 0 then (old.fields ->> 'streak')::numeric end;
    v_in_streak  := case when jsonb_typeof(new.fields -> 'streak') = 'number'
                          and (new.fields ->> 'streak')::numeric >= 0 then (new.fields ->> 'streak')::numeric end;
    v_old_best   := case when jsonb_typeof(old.fields -> 'bestStreak') = 'number'
                          and (old.fields ->> 'bestStreak')::numeric >= 0 then (old.fields ->> 'bestStreak')::numeric end;
    v_new_best   := case when jsonb_typeof(new.fields -> 'bestStreak') = 'number'
                          and (new.fields ->> 'bestStreak')::numeric >= 0 then (new.fields ->> 'bestStreak')::numeric end;
    v_old_day    := case when jsonb_typeof(old.fields -> 'lastCompletedDate') = 'string'
                          and old.fields ->> 'lastCompletedDate' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then old.fields ->> 'lastCompletedDate' end;
    v_new_day    := case when jsonb_typeof(new.fields -> 'lastCompletedDate') = 'string'
                          and new.fields ->> 'lastCompletedDate' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then new.fields ->> 'lastCompletedDate' end;

    -- streak + lastCompletedDate andam juntos. Com um par válido gravado, ele
    -- fica quando o recebido: não tem ofensiva válida; ou tem um dia mais
    -- antigo/ausente/inválido (com o gravado tendo dia); ou é do mesmo dia
    -- com ofensiva menor. Um dia mais recente pode trazer uma ofensiva menor
    -- (recomeçou). Datas AAAA-MM-DD validadas comparam como texto.
    if v_old_streak is not null and (
         v_in_streak is null
         or (v_old_day is not null and (v_new_day is null or v_new_day < v_old_day))
         or (v_new_day is not distinct from v_old_day and v_in_streak < v_old_streak)
         or (v_old_day is null and v_new_day is null and new.fields ? 'lastCompletedDate')) then
      new.fields := jsonb_set(new.fields, '{streak}', old.fields -> 'streak');
      if old.fields ? 'lastCompletedDate' then
        new.fields := jsonb_set(new.fields, '{lastCompletedDate}', old.fields -> 'lastCompletedDate');
      else
        new.fields := new.fields - 'lastCompletedDate';
      end if;
    end if;

    -- bestStreak: o maior valor válido entre o gravado, o recebido e as duas
    -- ofensivas (uma ofensiva recebida, mesmo de um dia mais antigo, prova um
    -- recorde). greatest ignora os ausentes; sem nenhum valor válido, nada a
    -- proteger.
    v_best := greatest(v_old_best, v_new_best, v_in_streak, v_old_streak);
    if v_best is not null then
      new.fields := jsonb_set(new.fields, '{bestStreak}', to_jsonb(v_best));
    end if;
  end if;

  new.version    := old.version + 1;
  new.seq        := nextval('public.tf_sync_seq');
  new.created_at := old.created_at;
  new.updated_at := now();
  return new;
end;
$$;
-- (o gatilho sync_rows_guard de 0001 já aponta para esta função)

-- ── 2. Gravação só pelas funções (achado 5) ─────────────────────────────────
revoke insert, update on public.sync_rows from authenticated;
revoke insert on public.sync_ops from authenticated;
revoke usage on sequence public.tf_sync_seq from authenticated;

-- As políticas de escrita passam a valer para quem grava de verdade: o dono
-- das tabelas, dentro de tf_apply_changes. Sem `to <papel>` elas valem para
-- todos — anon e authenticated continuam sem permissão de gravar (revogada
-- acima), então isto só restringe o dono, caso ele não ignore a RLS: mesmo
-- dentro da função, uma linha só é gravada para auth.uid().
drop policy if exists sync_rows_insert on public.sync_rows;
drop policy if exists sync_rows_update on public.sync_rows;
drop policy if exists sync_ops_insert  on public.sync_ops;
drop policy if exists sync_rows_insert_rpc on public.sync_rows;
create policy sync_rows_insert_rpc on public.sync_rows
  for insert
  with check (user_id = (select auth.uid()));
-- Sem filtrar por tipo (row/append): `select … for update` em tf_apply_one
-- só enxerga linhas que passam na política de UPDATE, e com o filtro um
-- reenvio de habit_days/habit_logs/xp_events por outro aparelho não achava a
-- linha e falhava com chave duplicada. Quem impede editar essas linhas é o
-- gatilho (vale para qualquer caminho).
drop policy if exists sync_rows_update_rpc on public.sync_rows;
create policy sync_rows_update_rpc on public.sync_rows
  for update
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
drop policy if exists sync_ops_insert_rpc on public.sync_ops;
create policy sync_ops_insert_rpc on public.sync_ops
  for insert
  with check (user_id = (select auth.uid()));
-- A função de leitura (tf_pull_changes) segue security invoker: lê pela RLS
-- de select de 0002, como antes.
drop policy if exists sync_rows_select_rpc on public.sync_rows;
create policy sync_rows_select_rpc on public.sync_rows
  for select
  using (user_id = (select auth.uid()));
drop policy if exists sync_ops_select_rpc on public.sync_ops;
create policy sync_ops_select_rpc on public.sync_ops
  for select
  using (user_id = (select auth.uid()));

-- Envia um lote. Mesmo corpo de 0003, agora com os direitos do dono.
create or replace function public.tf_apply_changes(ops jsonb)
returns jsonb
language plpgsql
security definer
-- pg_temp por último, explícito: com search_path vazio o Postgres ainda
-- procuraria tabelas e tipos temporários ANTES de tudo. Todo nome de
-- tabela/função continua qualificado (public.…, auth.…).
set search_path = pg_catalog, pg_temp
as $$
declare
  uid     uuid := auth.uid();
  op      jsonb;
  results jsonb := '[]'::jsonb;
  r       jsonb;
begin
  -- Identidade: só um usuário logado, e só para ele mesmo (tf_apply_one
  -- confere de novo e filtra toda linha por este uid).
  if uid is null then
    raise exception 'tf: login necessário' using errcode = '42501';
  end if;
  if jsonb_typeof(ops) <> 'array' then
    raise exception 'tf: ops deve ser uma lista' using errcode = '22023';
  end if;
  if jsonb_array_length(ops) > 500 then
    raise exception 'tf: no máximo 500 operações por lote' using errcode = '22023';
  end if;

  -- Uma escrita por usuário de cada vez: o seq de um usuário segue a ordem de
  -- gravação, e o pull (que filtra pelo usuário) nunca pula uma linha.
  perform pg_advisory_xact_lock(hashtextextended('tf_sync:' || uid::text, 0));

  for op in select value from jsonb_array_elements(ops) loop
    begin
      r := public.tf_apply_one(op, uid);
    exception when others then
      -- Violação inesperada (ex.: tamanho máximo, id fora do formato): só
      -- esta operação falha.
      r := jsonb_build_object('status', 'error', 'code', 'invalid', 'permanent', true, 'message', sqlerrm);
    end;
    results := results || jsonb_build_array(r);
  end loop;
  return results;
end;
$$;

-- Só usuários logados enviam; ninguém chama as funções internas direto.
revoke all on function public.tf_apply_changes(jsonb)           from public, anon;
grant execute on function public.tf_apply_changes(jsonb)        to authenticated;
revoke all on function public.tf_apply_one(jsonb, uuid)          from public, anon, authenticated;
revoke all on function public.tf_sync_row_id_ok(text, text)      from public, anon, authenticated;
revoke all on function public.tf_sync_table_kind(text)           from public, anon;
grant execute on function public.tf_sync_table_kind(text)        to authenticated;
