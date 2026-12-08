-- TempoFoco — Etapa 9: teste de segurança (RLS) e do contrato de sincronização.
--
-- GERADO — não edite à mão. Rode no SQL Editor do Supabase DEPOIS de 0001–0003.
-- Cria dois usuários de teste (A e B, e-mails @example.invalid), simula o
-- acesso de cada um e de um visitante sem login, e APAGA os dois no fim.
-- O resultado é a tabela final: todas as linhas devem estar com ✅.
-- Se o script parar no meio, rode de novo: ele começa apagando os usuários
-- de teste que tenham sobrado.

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
    update public.sync_rows set version = 99 where tbl = 'books' and row_id = 'livro-a';
    ok := (select version from public.sync_rows where tbl = 'books' and row_id = 'livro-a') = n + 1;
    det := 'antes ' || n;
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'versão não pode ser forjada por escrita direta' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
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
    update public.sync_rows set fields = '{"title":"hack"}'::jsonb where user_id = '00000000-0000-4000-8000-00000000000a';
    get diagnostics n = row_count;
    ok := n = 0; det := n || ' linha(s)';
  exception when others then ok := false; det := 'erro inesperado: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('tf.r', coalesce(current_setting('tf.r', true), '') || chr(30) || 'B não altera linhas de A' || chr(31) || coalesce(ok, false)::text || chr(31) || coalesce(det, ''), false);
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
