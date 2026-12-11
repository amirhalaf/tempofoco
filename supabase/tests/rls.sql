-- TempoFoco — Etapas 9 e 11a: teste de segurança (RLS) e do contrato de sincronização.
--
-- GERADO — não edite à mão. Rode no SQL Editor do Supabase DEPOIS de 0001–0004.
-- Cria dois usuários de teste (A e B, e-mails @example.invalid), simula o
-- acesso de cada um e de um visitante sem login, e APAGA os dois no fim.
-- O resultado é a tabela final: todas as linhas devem estar com ✅.
-- Se o script parar no meio, rode de novo: ele começa apagando os usuários
-- de teste que tenham sobrado.
--
-- Etapa 11a: o cliente não grava mais direto nas tabelas (só por
-- tf_apply_changes); profile, habit_settings, habit_days e reading_goals;
-- ofensiva histórica que nunca diminui.

reset role;
select set_config('tf.r', '', false);
delete from auth.users where id in ('00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-00000000000b');
insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-8000-00000000000a', 'tf-teste-a@example.invalid', 'authenticated', 'authenticated'),
       ('00000000-0000-4000-8000-00000000000b', 'tf-teste-b@example.invalid', 'authenticated', 'authenticated');

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    select count(*) = 0, coalesce(string_agg(c.relname, ', '), '') into ok, det
      from pg_class c join pg_namespace s on s.oid = c.relnamespace
     where s.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'RLS ligada em todas as tabelas de public' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', false), set_config('request.jwt.claim.sub', '', false);
set role anon;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    begin
      perform 1 from public.sync_rows;
      ok := false; det := 'conseguiu';
    exception when insufficient_privilege then ok := true;
    end;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'visitante sem login não lê sync_rows' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    begin
      perform 1 from public.sync_ops;
      ok := false; det := 'conseguiu';
    exception when insufficient_privilege then ok := true;
    end;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'visitante sem login não lê sync_ops' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    begin
      perform public.tf_apply_changes('[]'::jsonb);
      ok := false; det := 'conseguiu';
    exception when insufficient_privilege then ok := true;
    end;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'visitante sem login não envia (tf_apply_changes)' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    begin
      perform public.tf_pull_changes(0, 10);
      ok := false; det := 'conseguiu';
    exception when insufficient_privilege then ok := true;
    end;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'visitante sem login não recebe (tf_pull_changes)' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    begin
      insert into public.sync_rows (user_id, tbl, row_id) values ('00000000-0000-4000-8000-00000000000a', 'books', 'x');
      ok := false; det := 'conseguiu';
    exception when insufficient_privilege then ok := true;
    end;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'visitante sem login não grava direto' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}', false), set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000a', false);
set role authenticated;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    r := public.tf_apply_changes(jsonb_build_array(jsonb_build_object('op_id', 'a-1', 'table', 'books', 'row_id', 'livro-a', 'base_version', 'null'::jsonb, 'deleted', false, 'fields', '{"title":"Livro A"}'::jsonb), jsonb_build_object('op_id', 'a-2', 'table', 'reviews', 'row_id', 'res-a', 'base_version', 'null'::jsonb, 'deleted', false, 'fields', '{"bookId":"livro-a","text":"ótimo"}'::jsonb), jsonb_build_object('op_id', 'a-3', 'table', 'habit_logs', 'row_id', 'log-a', 'base_version', 'null'::jsonb, 'deleted', false, 'fields', '{"amount":250}'::jsonb), jsonb_build_object('op_id', 'a-4', 'table', 'xp_events', 'row_id', 'xp-a', 'base_version', 'null'::jsonb, 'deleted', false, 'fields', '{"key":"chave-1","amount":10}'::jsonb)));
    select bool_and(x ->> 'status' = 'applied') into ok from jsonb_array_elements(r) x;
    det := r::text;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'A grava livro, resenha, log de hábito e XP' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    r := public.tf_apply_changes(jsonb_build_array(jsonb_build_object('op_id', 'a-1', 'table', 'books', 'row_id', 'livro-a', 'base_version', 'null'::jsonb, 'deleted', false, 'fields', '{"title":"Livro A"}'::jsonb)));
    select version into n from public.sync_rows where tbl = 'books' and row_id = 'livro-a';
    ok := r -> 0 ->> 'status' = 'duplicate' and n = 1; det := r::text;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'reenviar o mesmo op_id não aplica de novo' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    r := public.tf_apply_changes(jsonb_build_array(jsonb_build_object('op_id', 'a-5', 'table', 'books', 'row_id', 'livro-a', 'base_version', 1, 'deleted', false, 'fields', '{"title":"Livro A editado"}'::jsonb)));
    ok := r -> 0 ->> 'status' = 'applied' and (r -> 0 -> 'row' ->> 'version')::int = 2; det := r::text;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'edição com a versão atual é aplicada (versão 2)' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    r := public.tf_apply_changes(jsonb_build_array(jsonb_build_object('op_id', 'a-6', 'table', 'books', 'row_id', 'livro-a', 'base_version', 1, 'deleted', false, 'fields', '{"title":"velho"}'::jsonb)));
    ok := r -> 0 ->> 'status' = 'conflict'
      and (select fields ->> 'title' from public.sync_rows where tbl = 'books' and row_id = 'livro-a') = 'Livro A editado';
    det := r::text;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'versão desatualizada vira conflito, sem gravar' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    r := public.tf_apply_changes(jsonb_build_array(jsonb_build_object('op_id', 'a-7', 'table', 'xp_events', 'row_id', 'xp-b', 'base_version', 'null'::jsonb, 'deleted', false, 'fields', '{"key":"chave-1","amount":10}'::jsonb)));
    select count(*) into n from public.sync_rows where tbl = 'xp_events';
    ok := r -> 0 ->> 'status' = 'rejected' and r -> 0 ->> 'reason' = 'duplicate_key' and n = 1; det := r::text;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'mesma chave de XP com outro id é recusada' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    r := public.tf_apply_changes(jsonb_build_array(jsonb_build_object('op_id', 'a-8', 'table', 'reviews', 'row_id', 'res-x', 'base_version', 'null'::jsonb, 'deleted', false, 'fields', '{"bookId":"nao-existe","text":"x"}'::jsonb)));
    ok := r -> 0 ->> 'status' = 'error' and r -> 0 ->> 'code' = 'fk'; det := r::text;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'resenha sem o livro é recusada (fk)' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    r := public.tf_apply_changes(jsonb_build_array(jsonb_build_object('op_id', 'a-9', 'table', 'sched_v2', 'row_id', 'x', 'base_version', 'null'::jsonb, 'deleted', false, 'fields', '{"tasks":[]}'::jsonb)));
    ok := r -> 0 ->> 'status' = 'error' and r -> 0 ->> 'code' = 'invalid'; det := r::text;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'tabela fora da lista é recusada (ex.: sched_v2)' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    r := public.tf_apply_changes(jsonb_build_array(jsonb_build_object('op_id', 'a-10', 'table', 'books', 'row_id', 'novo', 'base_version', 3, 'deleted', false, 'fields', '{"title":"x"}'::jsonb)));
    ok := r -> 0 ->> 'status' = 'error' and r -> 0 ->> 'code' = 'missing'; det := r::text;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'registro novo com versão base é erro (missing)' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    r := public.tf_apply_changes(jsonb_build_array(jsonb_build_object('op_id', 'a-11', 'table', 'notes', 'row_id', 'nota-1', 'base_version', 'null'::jsonb, 'deleted', false, 'fields', '{"text":"oi"}'::jsonb), jsonb_build_object('op_id', 'a-12', 'table', 'nao_existe', 'row_id', 'x', 'base_version', 'null'::jsonb, 'deleted', false, 'fields', '{}'::jsonb), jsonb_build_object('op_id', 'a-13', 'table', 'notes', 'row_id', 'nota-2', 'base_version', 'null'::jsonb, 'deleted', false, 'fields', '{"text":"tchau"}'::jsonb)));
    ok := r -> 0 ->> 'status' = 'applied' and r -> 1 ->> 'status' = 'error' and r -> 2 ->> 'status' = 'applied'; det := r::text;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'uma operação inválida não desfaz as outras do lote' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    r := public.tf_apply_changes(jsonb_build_array(jsonb_build_object('op_id', 'a-14', 'table', 'books', 'row_id', 'livro-a', 'base_version', 2, 'deleted', true, 'fields', '{"title":"Livro A editado"}'::jsonb)));
    ok := r -> 0 ->> 'status' = 'applied'
      and (select deleted and fields ->> 'title' = 'Livro A editado' from public.sync_rows where tbl = 'books' and row_id = 'livro-a');
    det := r::text;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'exclusão é lógica e o conteúdo fica guardado' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    begin
      update public.sync_rows set fields = '{}'::jsonb where tbl in ('xp_events', 'habit_logs');
      get diagnostics n = row_count;
      ok := n = 0; det := n || ' linha(s) alteradas';
    exception when insufficient_privilege then ok := true;
    end;
    ok := ok and (select fields ->> 'key' from public.sync_rows where tbl = 'xp_events' and row_id = 'xp-a') = 'chave-1';
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'XP e logs de hábito não mudam nem por escrita direta' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    begin
      delete from public.sync_rows where tbl = 'books';
      ok := false; det := 'apagou sync_rows';
    exception when insufficient_privilege then ok := true;
    end;
    if ok then
      begin
        delete from public.sync_ops;
        ok := false; det := 'apagou sync_ops';
      exception when insufficient_privilege then ok := true;
      end;
    end if;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'o cliente não apaga linhas (nem de sync_ops)' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    select version into n from public.sync_rows where tbl = 'books' and row_id = 'livro-a';
    begin
      update public.sync_rows set version = 99 where tbl = 'books' and row_id = 'livro-a';
      ok := false; det := 'atualizou direto';
    exception when insufficient_privilege then ok := true;
    end;
    ok := ok and (select version from public.sync_rows where tbl = 'books' and row_id = 'livro-a') = n;
    det := det || ' versão ' || n;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'versão não pode ser forjada (escrita direta negada)' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    begin
      insert into public.sync_rows (user_id, tbl, row_id, fields) values ('00000000-0000-4000-8000-00000000000a', 'books', 'direto', '{}'::jsonb);
      ok := false; det := 'conseguiu';
    exception when insufficient_privilege then ok := true;
    end;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'A não insere direto em sync_rows (nem linha própria)' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    begin
      insert into public.sync_ops (user_id, op_id, result) values ('00000000-0000-4000-8000-00000000000a', 'forjado', '{"status":"applied"}'::jsonb);
      ok := false; det := 'conseguiu';
    exception when insufficient_privilege then ok := true;
    end;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'A não insere direto em sync_ops' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    begin
      perform public.tf_apply_one(jsonb_build_object('op_id', 'a-x', 'table', 'books', 'row_id', 'z', 'base_version', 'null'::jsonb, 'deleted', false, 'fields', '{}'::jsonb), '00000000-0000-4000-8000-00000000000a'::uuid);
      ok := false; det := 'conseguiu';
    exception when insufficient_privilege then ok := true;
    end;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'A não chama tf_apply_one direto (sem a trava)' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    r := public.tf_apply_changes(jsonb_build_array(jsonb_build_object('op_id', 'n-1', 'table', 'profile', 'row_id', 'me', 'base_version', 'null'::jsonb, 'deleted', false, 'fields', '{"name":"Ana","classId":"mago"}'::jsonb), jsonb_build_object('op_id', 'n-2', 'table', 'habit_settings', 'row_id', 'water', 'base_version', 'null'::jsonb, 'deleted', false, 'fields', '{"streak":4,"bestStreak":6,"lastCompletedDate":"2026-12-07"}'::jsonb), jsonb_build_object('op_id', 'n-3', 'table', 'habit_days', 'row_id', 'water:2026-12-07', 'base_version', 'null'::jsonb, 'deleted', false, 'fields', '{}'::jsonb), jsonb_build_object('op_id', 'n-4', 'table', 'reading_goals', 'row_id', '2026', 'base_version', 'null'::jsonb, 'deleted', false, 'fields', '{"goal":12,"bookIds":["livro-a"]}'::jsonb)));
    select bool_and(x ->> 'status' = 'applied') into ok from jsonb_array_elements(r) x;
    det := r::text;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'A grava perfil, configuração de hábito, dia concluído e meta de leitura' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    r := public.tf_apply_changes(jsonb_build_array(jsonb_build_object('op_id', 'n-5', 'table', 'habit_days', 'row_id', 'water:2026-12-07', 'base_version', 'null'::jsonb, 'deleted', false, 'fields', '{}'::jsonb)));
    select count(*) into n from public.sync_rows where tbl = 'habit_days';
    ok := r -> 0 ->> 'status' = 'applied' and n = 1; det := r::text;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'o mesmo dia marcado em outro aparelho vira uma linha só' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    r := public.tf_apply_changes(jsonb_build_array(jsonb_build_object('op_id', 'n-7', 'table', 'habit_logs', 'row_id', 'log-a', 'base_version', 'null'::jsonb, 'deleted', false, 'fields', '{"amount":250}'::jsonb), jsonb_build_object('op_id', 'n-8', 'table', 'xp_events', 'row_id', 'xp-a', 'base_version', 'null'::jsonb, 'deleted', false, 'fields', '{"key":"chave-1","amount":10}'::jsonb)));
    select count(*) into n from public.sync_rows where tbl in ('habit_logs', 'xp_events');
    ok := r -> 0 ->> 'status' = 'applied' and r -> 1 ->> 'status' = 'applied' and n = 2; det := r::text;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'log de hábito e XP reenviados por outro aparelho (outro op_id) não duplicam' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    r := public.tf_apply_changes(jsonb_build_array(jsonb_build_object('op_id', 'n-6', 'table', 'habit_days', 'row_id', 'water:2026-12-07', 'base_version', 1, 'deleted', true, 'fields', '{"x":1}'::jsonb)));
    ok := (select not deleted and fields = '{}'::jsonb and version = 1
             from public.sync_rows where tbl = 'habit_days' and row_id = 'water:2026-12-07');
    det := r::text;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'dia concluído não é excluído nem editado' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    r := public.tf_apply_changes(jsonb_build_array(jsonb_build_object('op_id', 'id-profile', 'table', 'profile', 'row_id', 'outro', 'base_version', 'null'::jsonb, 'deleted', false, 'fields', '{}'::jsonb)));
    ok := r -> 0 ->> 'status' = 'error' and r -> 0 ->> 'code' = 'invalid'
      and not exists (select 1 from public.sync_rows where tbl = 'profile' and row_id = 'outro');
    det := r::text;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'id fora do formato é recusado (perfil só com id me)' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    r := public.tf_apply_changes(jsonb_build_array(jsonb_build_object('op_id', 'id-habit_days', 'table', 'habit_days', 'row_id', 'water:ontem', 'base_version', 'null'::jsonb, 'deleted', false, 'fields', '{}'::jsonb)));
    ok := r -> 0 ->> 'status' = 'error' and r -> 0 ->> 'code' = 'invalid'
      and not exists (select 1 from public.sync_rows where tbl = 'habit_days' and row_id = 'water:ontem');
    det := r::text;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'id fora do formato é recusado (dia concluído só com id hábito:AAAA-MM-DD)' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    r := public.tf_apply_changes(jsonb_build_array(jsonb_build_object('op_id', 'id-reading_goals', 'table', 'reading_goals', 'row_id', '26', 'base_version', 'null'::jsonb, 'deleted', false, 'fields', '{}'::jsonb)));
    ok := r -> 0 ->> 'status' = 'error' and r -> 0 ->> 'code' = 'invalid'
      and not exists (select 1 from public.sync_rows where tbl = 'reading_goals' and row_id = '26');
    det := r::text;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'id fora do formato é recusado (meta de leitura só com id AAAA)' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    r := public.tf_apply_changes(jsonb_build_array(jsonb_build_object('op_id', 'id-habit_settings', 'table', 'habit_settings', 'row_id', 'Água!', 'base_version', 'null'::jsonb, 'deleted', false, 'fields', '{}'::jsonb)));
    ok := r -> 0 ->> 'status' = 'error' and r -> 0 ->> 'code' = 'invalid'
      and not exists (select 1 from public.sync_rows where tbl = 'habit_settings' and row_id = 'Água!');
    det := r::text;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'id fora do formato é recusado (configuração de hábito só com id de hábito)' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    r := public.tf_apply_changes(jsonb_build_array(jsonb_build_object('op_id', 's-1', 'table', 'habit_settings', 'row_id', 'water', 'base_version', 1, 'deleted', false, 'fields', '{"streak":4,"bestStreak":2,"lastCompletedDate":"2026-12-07"}'::jsonb)));
    ok := r -> 0 ->> 'status' = 'applied' and (r -> 0 -> 'row' -> 'fields' ->> 'bestStreak')::numeric = 6
      and (r -> 0 -> 'row' ->> 'version')::int = 2;
    det := r::text;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'recorde de ofensiva (bestStreak) nunca diminui' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    r := public.tf_apply_changes(jsonb_build_array(jsonb_build_object('op_id', 's-2', 'table', 'habit_settings', 'row_id', 'water', 'base_version', 2, 'deleted', false, 'fields', '{"streak":1,"bestStreak":6,"lastCompletedDate":"2026-12-07"}'::jsonb)));
    ok := (r -> 0 -> 'row' -> 'fields' ->> 'streak')::numeric = 4; det := r::text;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'ofensiva menor no mesmo dia não substitui a maior' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    r := public.tf_apply_changes(jsonb_build_array(jsonb_build_object('op_id', 's-3', 'table', 'habit_settings', 'row_id', 'water', 'base_version', 3, 'deleted', false, 'fields', '{"streak":9,"bestStreak":6,"lastCompletedDate":"2026-12-01"}'::jsonb)));
    ok := (r -> 0 -> 'row' -> 'fields' ->> 'streak')::numeric = 4
      and r -> 0 -> 'row' -> 'fields' ->> 'lastCompletedDate' = '2026-12-07'
      and (r -> 0 -> 'row' -> 'fields' ->> 'bestStreak')::numeric = 9;
    det := r::text;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'ofensiva de um dia mais antigo não substitui a mais recente' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    r := public.tf_apply_changes(jsonb_build_array(jsonb_build_object('op_id', 's-4', 'table', 'habit_settings', 'row_id', 'water', 'base_version', 4, 'deleted', false, 'fields', '{"streak":1,"bestStreak":0,"lastCompletedDate":"2026-12-10"}'::jsonb)));
    ok := (r -> 0 -> 'row' -> 'fields' ->> 'streak')::numeric = 1
      and r -> 0 -> 'row' -> 'fields' ->> 'lastCompletedDate' = '2026-12-10'
      and (r -> 0 -> 'row' -> 'fields' ->> 'bestStreak')::numeric = 9;
    det := r::text;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'ofensiva recomeçada num dia mais recente é aceita, recorde mantido' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    r := public.tf_apply_changes(jsonb_build_array(jsonb_build_object('op_id', 's-6', 'table', 'habit_settings', 'row_id', 'water', 'base_version', 5, 'deleted', false, 'fields', '{"streak":0,"bestStreak":9,"lastCompletedDate":"2026-12-7"}'::jsonb)));
    ok := r -> 0 ->> 'status' = 'applied'
      and (r -> 0 -> 'row' -> 'fields' ->> 'streak')::numeric = 1
      and r -> 0 -> 'row' -> 'fields' ->> 'lastCompletedDate' = '2026-12-10'
      and (r -> 0 -> 'row' -> 'fields' ->> 'bestStreak')::numeric = 9;
    det := r::text;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'dia fora do formato AAAA-MM-DD conta como ausente: a ofensiva gravada fica' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    r := public.tf_apply_changes(jsonb_build_array(jsonb_build_object('op_id', 's-7', 'table', 'habit_settings', 'row_id', 'water', 'base_version', 6, 'deleted', false, 'fields', '{"streak":-3,"bestStreak":"99","lastCompletedDate":"2026-12-11"}'::jsonb)));
    ok := r -> 0 ->> 'status' = 'applied'
      and (r -> 0 -> 'row' -> 'fields' ->> 'streak')::numeric = 1
      and r -> 0 -> 'row' -> 'fields' ->> 'lastCompletedDate' = '2026-12-10'
      and jsonb_typeof(r -> 0 -> 'row' -> 'fields' -> 'bestStreak') = 'number'
      and (r -> 0 -> 'row' -> 'fields' ->> 'bestStreak')::numeric = 9;
    det := r::text;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'ofensiva/recorde não numérico ou negativo são ignorados' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    r := public.tf_apply_changes(jsonb_build_array(jsonb_build_object('op_id', 's-5', 'table', 'habit_settings', 'row_id', 'water', 'base_version', 2, 'deleted', false, 'fields', '{"streak":0,"bestStreak":0}'::jsonb)));
    ok := r -> 0 ->> 'status' = 'conflict' and (r -> 0 -> 'row' -> 'fields' ->> 'bestStreak')::numeric = 9; det := r::text;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'configuração com versão antiga vira conflito (concorrência)' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    r := public.tf_pull_changes(0, 2);
    select count(*) into n from public.sync_rows;
    ok := jsonb_array_length(r -> 'rows') = 2
      and jsonb_array_length(r -> 'rows') + jsonb_array_length((public.tf_pull_changes((r ->> 'cursor')::bigint, 1000)) -> 'rows') = n;
    det := n || ' linhas';
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'leitura por cursor pagina sem pular nem repetir' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000b","role":"authenticated"}', false), set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000b', false);
set role authenticated;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    select (select count(*) from public.sync_rows) + (select count(*) from public.sync_ops) into n;
    ok := n = 0; det := n || ' linhas visíveis';
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'B não vê nada de A (select)' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    r := public.tf_pull_changes(0, 1000);
    ok := jsonb_array_length(r -> 'rows') = 0; det := r::text;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'B não recebe nada de A (pull)' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    begin
      insert into public.sync_rows (user_id, tbl, row_id, fields) values ('00000000-0000-4000-8000-00000000000a', 'books', 'intruso', '{}'::jsonb);
      ok := false; det := 'gravou';
    exception when insufficient_privilege then ok := true;
    end;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'B não grava em nome de A' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    begin
      update public.sync_rows set fields = '{"title":"hack"}'::jsonb where user_id = '00000000-0000-4000-8000-00000000000a';
      get diagnostics n = row_count;
      ok := n = 0; det := n || ' linha(s)';
    exception when insufficient_privilege then ok := true;
    end;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'B não altera linhas de A' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    r := public.tf_apply_changes(jsonb_build_array(jsonb_build_object('op_id', 'b-p', 'table', 'profile', 'row_id', 'me', 'base_version', 'null'::jsonb, 'deleted', false, 'fields', '{"name":"Bia"}'::jsonb), jsonb_build_object('op_id', 'b-g', 'table', 'reading_goals', 'row_id', '2026', 'base_version', 'null'::jsonb, 'deleted', false, 'fields', '{"goal":3}'::jsonb)));
    ok := r -> 0 ->> 'status' = 'applied' and (r -> 0 -> 'row' ->> 'version')::int = 1
      and r -> 1 ->> 'status' = 'applied' and (r -> 1 -> 'row' ->> 'version')::int = 1;
    det := r::text;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'perfil e metas de B são separados dos de A (mesmo id)' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    r := public.tf_apply_changes(jsonb_build_array(jsonb_build_object('op_id', 'b-1', 'table', 'reviews', 'row_id', 'res-b', 'base_version', 'null'::jsonb, 'deleted', false, 'fields', '{"bookId":"livro-a","text":"x"}'::jsonb)));
    ok := r -> 0 ->> 'status' = 'error' and r -> 0 ->> 'code' = 'fk'; det := r::text;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'B não aponta resenha para o livro de A' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    r := public.tf_apply_changes(jsonb_build_array(jsonb_build_object('op_id', 'a-1', 'table', 'books', 'row_id', 'livro-a', 'base_version', 'null'::jsonb, 'deleted', false, 'fields', '{"title":"Livro B"}'::jsonb)));
    ok := r -> 0 ->> 'status' = 'applied' and r -> 0 -> 'row' -> 'fields' ->> 'title' = 'Livro B'
      and (r -> 0 -> 'row' ->> 'version')::int = 1;
    det := r::text;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'mesmo id e mesmo op_id de A viram registros de B' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    begin
      perform public.tf_apply_one(jsonb_build_object('op_id', 'b-2', 'table', 'books', 'row_id', 'z', 'base_version', 'null'::jsonb, 'deleted', false, 'fields', '{}'::jsonb), '00000000-0000-4000-8000-00000000000a'::uuid);
      ok := false; det := 'conseguiu';
    exception when insufficient_privilege then ok := true;
    end;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'B não chama tf_apply_one em nome de A' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    r := public.tf_apply_changes(jsonb_build_array(jsonb_build_object('op_id', 'b-3', 'table', 'xp_events', 'row_id', 'xp-b', 'base_version', 'null'::jsonb, 'deleted', false, 'fields', '{"key":"chave-1","amount":10}'::jsonb)));
    ok := r -> 0 ->> 'status' = 'applied'; det := r::text;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'chave de XP é por usuário' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

reset role;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    select count(*) = 0 into ok from public.sync_rows
     where user_id = '00000000-0000-4000-8000-00000000000a' and (fields ->> 'title' in ('hack', 'Livro B') or row_id = 'intruso');
    ok := ok and (select fields ->> 'title' from public.sync_rows where user_id = '00000000-0000-4000-8000-00000000000a' and tbl = 'books' and row_id = 'livro-a') = 'Livro A editado';
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'dados de A intactos depois de B' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    ok := not has_table_privilege('authenticated', 'public.sync_rows', 'INSERT')
      and not has_table_privilege('authenticated', 'public.sync_rows', 'UPDATE')
      and not has_table_privilege('authenticated', 'public.sync_rows', 'DELETE')
      and not has_table_privilege('authenticated', 'public.sync_ops', 'INSERT')
      and not has_table_privilege('authenticated', 'public.sync_ops', 'UPDATE')
      and not has_sequence_privilege('authenticated', 'public.tf_sync_seq', 'USAGE')
      and has_table_privilege('authenticated', 'public.sync_rows', 'SELECT');
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'o cliente não tem permissão de gravar direto (sync_rows, sync_ops, sequência)' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    select coalesce(string_agg(p.proname || ':' || coalesce(array_to_string(p.proconfig, ','), ''), ' '), '') into det
      from pg_proc p join pg_namespace s on s.oid = p.pronamespace
     where s.nspname = 'public' and p.prosecdef;
    ok := det = 'tf_apply_changes:search_path=pg_catalog, pg_temp';
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'só tf_apply_changes roda com os direitos do dono, com search_path pg_catalog, pg_temp' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    ok := not has_function_privilege('authenticated', 'public.tf_apply_one(jsonb, uuid)', 'EXECUTE')
      and not has_function_privilege('anon', 'public.tf_apply_one(jsonb, uuid)', 'EXECUTE')
      and not has_function_privilege('authenticated', 'public.tf_sync_row_id_ok(text, text)', 'EXECUTE')
      and has_function_privilege('authenticated', 'public.tf_apply_changes(jsonb)', 'EXECUTE')
      and not has_function_privilege('anon', 'public.tf_apply_changes(jsonb)', 'EXECUTE');
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'tf_apply_one, tf_sync_row_id_ok: ninguém além do dono executa' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

do $tf$
declare ok boolean := false; det text := ''; r jsonb; n bigint;
begin
  begin
    delete from auth.users where id = '00000000-0000-4000-8000-00000000000b';
    select count(*) into n from public.sync_rows where user_id = '00000000-0000-4000-8000-00000000000b';
    ok := n = 0 and (select count(*) from public.sync_ops where user_id = '00000000-0000-4000-8000-00000000000b') = 0;
    det := n || ' linhas restantes';
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'apagar a conta remove os dados dela (cascata)' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
end
$tf$;

reset role;
delete from auth.users where id in ('00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-00000000000b');
-- não deixa o id do usuário de teste nesta conexão do SQL Editor
select set_config('request.jwt.claims', '', false), set_config('request.jwt.claim.sub', '', false);

select row_number() over () as n,
       split_part(x, chr(31), 1) as teste,
       case when split_part(x, chr(31), 2) = 'true' then '✅ ok' else '❌ FALHOU' end as resultado,
       split_part(x, chr(31), 3) as detalhe
  from unnest(string_to_array(current_setting('tf.r', true), chr(30))) as x
 where x <> '';
