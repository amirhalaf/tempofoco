-- TempoFoco — Etapa 9 (3/3): funções de sincronização (Regra #27).
--
-- O app chama só estas duas funções (por RPC do supabase-js, Etapa 11):
--   tf_apply_changes(ops jsonb) → jsonb   envia alterações
--   tf_pull_changes(since bigint, lim int) → jsonb   recebe alterações
--
-- Ambas são `security invoker`: rodam com as permissões de quem chama, então
-- a RLS de 0002 continua valendo (um usuário nunca alcança linhas de outro).
-- `search_path` fixo e vazio: todo nome é qualificado.
--
-- Contrato idêntico ao servidor falso (tests/fakes/fakeSupabase.mjs):
-- operação = { op_id, table, row_id, base_version, deleted, fields }
-- resultado (um por operação, na mesma ordem):
--   { status:'applied',   row }                    gravado (row = linha nova)
--   { status:'duplicate', row }                    op_id já aplicado antes
--   { status:'conflict',  row }                    base_version desatualizada
--   { status:'rejected',  reason:'duplicate_key', row }   chave de XP de outro id
--   { status:'error', code, permanent:true, message }     inválida / pai ausente
-- row = { table, id, version, deleted, fields }

-- Linha no formato do motor.
create or replace function public.tf_sync_row_json(r public.sync_rows)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'table',   r.tbl,
    'id',      r.row_id,
    'version', r.version,
    'deleted', r.deleted,
    'fields',  r.fields
  )
$$;

-- Uma operação. Chamada por tf_apply_changes (com a trava do usuário já tomada).
-- Precisa ser executável por `authenticated` (as funções são security invoker);
-- chamá-la direto não dá acesso a nada além das próprias linhas.
create or replace function public.tf_apply_one(op jsonb, uid uuid)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_op_id   text    := op ->> 'op_id';
  v_tbl     text    := op ->> 'table';
  v_row_id  text    := op ->> 'row_id';
  v_base    integer;
  v_deleted boolean := coalesce((op ->> 'deleted')::boolean, false);
  v_fields  jsonb   := coalesce(op -> 'fields', '{}'::jsonb);
  v_kind    text    := public.tf_sync_table_kind(op ->> 'table');
  v_prev    jsonb;
  v_cur     public.sync_rows;
  v_owner   public.sync_rows;
  v_new     public.sync_rows;
  v_result  jsonb;
begin
  -- Só para o próprio usuário (a RLS já impediria o resto; isto deixa explícito).
  if uid is null or uid is distinct from auth.uid() then
    raise exception 'tf: usuário inválido' using errcode = '42501';
  end if;

  -- Reenvio de um op_id já visto: a resposta da primeira vez.
  if v_op_id is not null then
    select result into v_prev from public.sync_ops where user_id = uid and op_id = v_op_id;
    if found then
      if v_prev ->> 'status' = 'applied' then
        return jsonb_set(v_prev, '{status}', '"duplicate"');
      end if;
      return v_prev;
    end if;
  end if;

  -- Validação (erro permanente: reenviar não resolve).
  if v_op_id is null or char_length(v_op_id) not between 1 and 200 then
    return jsonb_build_object('status', 'error', 'code', 'invalid', 'permanent', true, 'message', 'op_id inválido');
  end if;
  if v_kind is null then
    return jsonb_build_object('status', 'error', 'code', 'invalid', 'permanent', true, 'message', 'tabela não sincronizável');
  end if;
  if v_row_id is null or char_length(v_row_id) not between 1 and 200 then
    return jsonb_build_object('status', 'error', 'code', 'invalid', 'permanent', true, 'message', 'id inválido');
  end if;
  if jsonb_typeof(v_fields) <> 'object' then
    return jsonb_build_object('status', 'error', 'code', 'invalid', 'permanent', true, 'message', 'campos inválidos');
  end if;
  if op ? 'base_version' and jsonb_typeof(op -> 'base_version') not in ('null', 'number') then
    return jsonb_build_object('status', 'error', 'code', 'invalid', 'permanent', true, 'message', 'base_version inválida');
  end if;
  v_base := (op ->> 'base_version')::integer;

  select * into v_cur from public.sync_rows
   where user_id = uid and tbl = v_tbl and row_id = v_row_id
   for update;

  if v_kind = 'append' then
    if found then
      v_result := jsonb_build_object('status', 'applied', 'row', public.tf_sync_row_json(v_cur));
    else
      if v_tbl = 'xp_events' and v_fields ? 'key' then
        select * into v_owner from public.sync_rows
         where user_id = uid and tbl = 'xp_events' and fields ->> 'key' = v_fields ->> 'key';
      end if;
      if v_owner.row_id is not null then
        v_result := jsonb_build_object('status', 'rejected', 'reason', 'duplicate_key', 'row', public.tf_sync_row_json(v_owner));
      else
        insert into public.sync_rows (user_id, tbl, row_id, deleted, fields)
        values (uid, v_tbl, v_row_id, false, v_fields)
        returning * into v_new;
        v_result := jsonb_build_object('status', 'applied', 'row', public.tf_sync_row_json(v_new));
      end if;
    end if;

  else
    -- Comparar e trocar pela versão do servidor.
    if (v_cur.row_id is not null and v_cur.version is distinct from v_base)
       or (v_cur.row_id is null and v_base is not null) then
      if v_cur.row_id is not null then
        return jsonb_build_object('status', 'conflict', 'row', public.tf_sync_row_json(v_cur));
      end if;
      return jsonb_build_object('status', 'error', 'code', 'missing', 'permanent', true, 'message', 'registro não existe no servidor');
    end if;

    -- Filho exige o pai do MESMO usuário (o pai pode estar excluído logicamente).
    if v_tbl = 'reviews' and not exists (
         select 1 from public.sync_rows
          where user_id = uid and tbl = 'books' and row_id = v_fields ->> 'bookId') then
      return jsonb_build_object('status', 'error', 'code', 'fk', 'permanent', true, 'message', 'books ausente');
    end if;

    if v_cur.row_id is null then
      insert into public.sync_rows (user_id, tbl, row_id, deleted, fields)
      values (uid, v_tbl, v_row_id, v_deleted, v_fields)
      returning * into v_new;
    else
      update public.sync_rows
         set deleted = v_deleted, fields = v_fields
       where user_id = uid and tbl = v_tbl and row_id = v_row_id
      returning * into v_new;
    end if;
    v_result := jsonb_build_object('status', 'applied', 'row', public.tf_sync_row_json(v_new));
  end if;

  -- Só "aplicado" e "recusado" ficam registrados (conflito e erro podem ser
  -- reenviados depois, com outra base).
  insert into public.sync_ops (user_id, op_id, result) values (uid, v_op_id, v_result);
  return v_result;
end;
$$;

-- Envia um lote. Cada operação vale sozinha: uma falha não desfaz as outras.
create or replace function public.tf_apply_changes(ops jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid     uuid := auth.uid();
  op      jsonb;
  results jsonb := '[]'::jsonb;
  r       jsonb;
begin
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
      -- Violação inesperada (ex.: tamanho máximo): só esta operação falha.
      r := jsonb_build_object('status', 'error', 'code', 'invalid', 'permanent', true, 'message', sqlerrm);
    end;
    results := results || jsonb_build_array(r);
  end loop;
  return results;
end;
$$;

-- Recebe as linhas do usuário gravadas depois do cursor `since`.
create or replace function public.tf_pull_changes(since bigint default 0, lim integer default 500)
returns jsonb
language plpgsql
security invoker
stable
set search_path = ''
as $$
declare
  uid  uuid := auth.uid();
  page jsonb;
  last bigint;
begin
  if uid is null then
    raise exception 'tf: login necessário' using errcode = '42501';
  end if;
  lim := least(greatest(coalesce(lim, 500), 1), 1000);

  select coalesce(jsonb_agg(public.tf_sync_row_json(t) order by t.seq), '[]'::jsonb), max(t.seq)
    into page, last
    from (select * from public.sync_rows
           where user_id = uid and seq > coalesce(since, 0)
           order by seq
           limit lim) t;

  return jsonb_build_object('rows', page, 'cursor', coalesce(last, coalesce(since, 0)));
end;
$$;

-- Só usuários logados chamam as funções; ninguém chama as internas direto.
revoke all on function public.tf_apply_changes(jsonb)          from public, anon;
revoke all on function public.tf_pull_changes(bigint, integer) from public, anon;
revoke all on function public.tf_apply_one(jsonb, uuid)         from public, anon;
revoke all on function public.tf_sync_row_json(public.sync_rows) from public, anon;
grant execute on function public.tf_apply_changes(jsonb)          to authenticated;
grant execute on function public.tf_pull_changes(bigint, integer) to authenticated;
grant execute on function public.tf_sync_row_json(public.sync_rows) to authenticated;
grant execute on function public.tf_apply_one(jsonb, uuid)         to authenticated;
