# CLAUDE.md — adapters/

Adaptadores que conectam a aplicação ao mundo externo. Divididos em **driven** (infraestrutura) e **driving** (UI).

## Regra absoluta
Adapters `driven/` não importam de `adapters/driving/` e vice-versa. Ambos só importam de `application/ports/`, `domain/` e `shared/`. Toda comunicação entre os lados passa por `main.js` (composition root).

## driven/ — Infraestrutura

**Controle de aba (AUD-05):** `tabOwnership.js` (`createTabOwnership()`) — Web Locks `tempofoco-app` + cerca síncrona `localStorage.tf_owner`. `canWrite()` é o portão de **toda** gravação: as fábricas de repositório recebem `{ onSaveError, canWrite }`, e as Anotações (`diaryRenderer`) e o tema (`main.js`) também consultam. Portão fechado → `save()` devolve `false` **sem** o aviso de armazenamento cheio (a tela de pausa explica). Novo caminho de gravação = tem que passar por `canWrite()`.

**Espaço de nomes (Etapa 7, Regra #26):** as fábricas de repositório também recebem `keyFor` (de `main.js`): `key()` resolve a chave física a cada acesso, dentro do `try` — no modo local é a chave de sempre; numa conta, `acct:<id>:` + a chave; escopo bloqueado lança e nada é lido nem gravado. Sem `keyFor`, a chave de sempre. `onSaveError` recebe a chave física. Nenhum adaptador chama `localStorage` com uma chave de dados literal.

**Contrato de gravação (AUD-06):** todo repositório recebe `{ onSaveError }` na fábrica e seu `save()` devolve `true`/`false` — nunca engole a falha em silêncio. `main.js` liga todos ao `storageFailureAlert.js` (`createStorageFailureAlert(notifier)`), que mostra **um** aviso por operação (falhas seguintes no mesmo ciclo síncrono são ignoradas). Quem depende da gravação (XP, resgate, bônus, nome/classe) usa o retorno para não aplicar nem anunciar a mudança.
Implementam as portas definidas em `application/ports/`.

### localStorageRepository.js
Implementa `StateRepository`. Chave: `'sched_v2'` — guarda o jogador e, intactos, os campos antigos do sistema acadêmico removido.
- `load()` — parseia JSON e chama `setUidFloor(parsed)` para anti-colisão de IDs (Regra #11); dado corrompido devolve `null`
- `save(state)` — devolve `true`/`false`; em falha chama `onSaveError` (Regra #22)

### domNotifier.js
Implementa `Notifier`. Atualiza `#toast` com classe `toast-ok` ou `toast-err`, auto-oculta após 3500ms via `setTimeout`.

### storageFailureAlert.js
`createStorageFailureAlert(notifier)` → `{ onSaveError(key) }`. Aviso central de falha de gravação, um por operação (Regra #22).

### habitRepository.js
`createHabitRepository(storageKey, { onSaveError, canWrite })` — `load()/save()` genéricos; a chave vem de `HABIT_CONFIGS[x].storageKey`.

### xpLedgerRepository.js (Etapa 5)
`createXpLedgerRepository({ onSaveError, canWrite })` → `{ loadText, save, remove }`. Chave `'xp_ledger_v1'` (Regra #24). `loadText()` devolve o texto gravado sem interpretar (`{ ok:true, text|null }`, ou `ok:false` com o armazenamento inacessível): quem decide se é legível é `parseLedger`, então um livro-razão ilegível nunca é tratado como ausente nem regravado. `remove()` só desfaz a primeira migração quando a cópia do jogador não grava.

### localStorageSnapshot.js (Etapa 3)
`readStorageSnapshot(keys, keyFor?)` → `{ ok:true, raw }` | `{ ok:false }`. Só leitura, para o backup local; com o armazenamento bloqueado devolve `ok:false` em vez de um retrato vazio. Com `keyFor` (Etapa 7) lê as chaves do escopo e devolve o retrato indexado pela chave lógica.

### indexedDbSyncStore.js (Etapa 8, D17)
`createIndexedDbSyncStore({ accountId })` → a porta `store` do motor (Regra #27). Banco `tempofoco-sync:<accountId>` (id da Regra #26; um banco por conta, nunca aberto no modo local), stores `base`, `outbox`, `conflicts`, `adjustments`, `meta`. `commit` grava o lote numa única transação e a aborta em qualquer erro (tudo ou nada); conflito já registrado não é sobrescrito. Exportado pelo `index.js` desde a 11b (importar não abre nada); só o modo conta o abre (ligação na 11c).

### supabaseAuth.js (Etapa 10)
`createSupabaseAuth({ url, anonKey, fetchFn?, storage?, now?, location?, history?, events? })` — cliente próprio e mínimo do Supabase Auth (D10: sem supabase-js). É o provedor da Regra #26 (`getSession()` síncrono → `{ accountId }`/null; sessão ilegível lança → escopo `blocked`) e faz `signIn`, `signUp`, `requestPasswordReset`, `updatePassword`, `signOut` (apaga só `tf_auth_v1`; os dados `acct:<id>:` ficam — D7), `refreshIfNeeded` (recusado → `expired:true`, a conta continua) e `consumeRedirect` (assíncrona; volta de link de e-mail por **PKCE**: `?code=` trocado pela sessão com o segredo guardado em `tf_auth_pkce_v1` neste navegador — link pedido em outro navegador não funciona; formato implícito `#access_token` é recusado, contra login forjado; sempre limpa a barra mantendo `?conta=1`). Mensagens neutras (`AUTH_MESSAGES`): nunca revela se um e-mail tem conta. `redirect_to` é sempre a própria página com `?conta=1`. **Um dos dois arquivos do app com rede** (com `supabaseSync.js`; teste estático), carregado só por `import()` dinâmico em `main.js` com `?conta=1` e o projeto configurado (`shared/supabaseConfig.js`; nos testes `globalThis.__TEMPOFOCO_TEST_SUPABASE__`). Grava `tf_auth_v1` sem `canWrite()` (exceção documentada: é lida antes do controle de aba existir e gravar a mesma sessão em duas abas não perde nada).

### localSyncSource.js (Etapa 11b)
`createLocalSyncSource({ keyFor, canWrite, store, storage?, today? })` → a porta `local` do motor (Regra #27): `listKeys/getRow/putRow/discard`, mais `recoverXpCopy()` e `issues()`. Ligada em `main.js` (`_openSync`, 11c). `onWrite(chave)` é chamado no mesmo instante de cada gravação: é assim que `main.js` atualiza o jogador em memória antes que um clique regrave o valor velho. Só existe no escopo de conta (`keyFor` precisa resolver `acct:<id>:`); toda gravação passa por `canWrite()`. Tradução:

| Tabela | Origem (`acct:<id>:` + chave) | Id | Campos |
|---|---|---|---|
| `profile` | `sched_v2.player` | `me` | só `name`, `playerClass`, `hasChosenClass`, `focusPath` — e só depois da escolha da classe (`hasChosenClass === true`); antes disso o aparelho só recebe |
| `habit_settings` | `habit_<h>_v1` | id do hábito | `settings`, `streak`, `bestStreak`, `lastCompletedDate` |
| `habit_days` | `completedDates` | `<h>:AAAA-MM-DD` | nenhum |
| `habit_logs` | `logs[]` | id do registro | o registro + `habit` |
| `xp_events` | `xp_ledger_v1.events[]` | id do evento | o evento (os registros de migração ficam no aparelho) |
| `reading_goals` | `biblioteca_v1` | `AAAA` | `bookIds` do ano; `goal` (= `annualGoal`) só na linha do ano atual |
| demais | `biblioteca_v1.books`, `biblioteca_resenhas_v1`, `musculacao_*`, `calendar_v1`, `diary_v1`, `cardio_v1` | id do item | o item inteiro |

- **Preservação:** ao gravar uma linha recebida, o resto do documento fica (campos desconhecidos, itens ilegíveis, campos acadêmicos de `sched_v2`, resgate/checkpoint do hábito). Do perfil recebido só os 4 campos entram (nunca nível/XP). Campos que só o servidor conhece voltam da base. Documento ilegível nunca é regravado (`putRow` lança) e nunca gera exclusão; id repetido num documento fica fora.
- **Exclusão:** item apagado no app = exclusão lógica com o conteúdo da base (só tabelas editáveis, documento legível e presente). Limites aceitos (11b): **registro de hábito apagado não sai do servidor nem dos outros aparelhos** (`habit_logs` é só de inserção; a tela não pode dizer que a exclusão sincronizou; resolver na Etapa 13); na disputa edição × exclusão a edição de quem editou fica **só nos conflitos daquele aparelho** (`deleted_edit`), recuperável, não sincronizada.
- **Meta de leitura:** só a linha do ano atual muda `annualGoal`; linha histórica nunca; sem linha do ano atual a meta local fica.
- **XP recebido ou descartado:** se a cópia de nível/XP em `sched_v2` estava coerente (`assessCopy` ≠ `diverged`; `sched_v2` ausente ou sem `player` = padrão 1/0), ela é recalculada do livro-razão (cria no máximo `{ player: { level, xp } }`). Duas gravações com diário no IndexedDB da conta (meta `xp_copy_fix`: impressão do livro-razão antes/depois + cópia antes/depois); `recoverXpCopy()` termina a operação só se o gravado bater exatamente com um ponto dela, senão não toca em nada e a Regra #24 decide. Cópia já divergente: só o livro-razão muda. Sem livro-razão legível, receber XP falha fechada.
- **Dia concluído recebido** também avança `claimedDate` (missão já resgatada nesse dia); só local, nunca enviado.
- **Requisitos da 11c (atendidos em `main.js` `_bootAccount`/`_openSync`):** (1) as portas `local` (`keyFor` do escopo), `store` (`createIndexedDbSyncStore({ accountId })`) e `server` (`createSupabaseSync({ accountId })`) recebem a identidade e o banco **da mesma conta aberta** — a conta autenticada atual (escopo da página, Regra #26); a porta local não confere sozinha a que conta o banco pertence, então a 11c deve garantir isso (e nunca reaproveitar um banco/porta depois de troca de conta, que já recarrega a página); (2) chamar `recoverXpCopy()` no boot ANTES de `assessCopy`/qualquer verificação do livro-razão (e antes de iniciar a sincronização); (3) fazer a sincronização inicial ANTES do onboarding; (4) a tela não pode dizer que a exclusão de um registro de hábito foi sincronizada.
- **Limitações / melhorias futuras:** nos testes, a ofensiva histórica do servidor é uma cópia em JS do gatilho SQL da 11a (a conferência contra o banco real é da 11d); `supabaseSync.js` lê o formato da sessão (`tf_auth_v1`) direto, duplicando esse conhecimento do `supabaseAuth.js` — mudar o formato exige mudar os dois.

### supabaseSync.js (Etapa 11b)
`createSupabaseSync({ url, anonKey, accountId, auth, storage?, fetchFn? })` → a porta `server`: `apply(ops)` (`rpc/tf_apply_changes`), `pull(since, limit)` (`rpc/tf_pull_changes`), `lastError()`, `skipped()`. Antes de cada requisição: `auth.refreshIfNeeded()` e leitura de `tf_auth_v1` (só leitura) — o usuário da sessão e o `sub` do token precisam ser a conta aberta; senão nenhuma requisição sai (`mismatch`/`no_session`/`expired`). Cabeçalhos: só `apikey` publicável e `Authorization: Bearer <token do usuário>`. Falha (401, sem rede, HTTP, resposta fora do formato) lança `SyncTransportError` com `reason`, e o motor não tira nada da fila. Linhas de tabelas desconhecidas são puladas (`skipped()`). Segundo arquivo com rede; nunca importado de forma estática (teste estático), nem pelo `index.js`.

### driving/syncController.js (Etapa 11c)
`createSyncController({ engine, server, canRun, onStatus, onRun })` → `{ run, soon, start, stop, status }`: quando sincronizar (ao abrir, 1,5 s depois de uma gravação, a cada 60 s, ao voltar a rede ou a aba) e o estado mostrado (`syncLabel`). "Sincronizado" só com confirmação do servidor e nada pendente. `main.js`: aparelho novo sem rede não abre o onboarding; `sched_v2` ilegível na conta não abre; dado que chega nunca redesenha a tela enquanto o usuário digita (`_userIsBusy`).

### authSession.js (Etapa 7)
`createAuthSession(provider = globalThis.__TEMPOFOCO_TEST_AUTH__)` → `{ enabled, read(), onChange(cb) }`. `main.js` passa o provedor de teste, se houver, senão o `supabaseAuth` (só com `?conta=1`, Etapa 10). Sem provedor, `enabled` é false e o escopo é sempre `local` (Regra #26).

### calendarRepository.js
`load()/save()`. Chave `'calendar_v1'`. Armazena a lista de eventos do Calendário.

### bookRepository.js
`load()/save()` genéricos. Chave `'biblioteca_v1'`. Armazena `{ books: Book[], annualGoal: number, goalBooksByYear: { [year]: bookId[] } }` — `goalBooksByYear` é a Estante da Meta Anual (Regra #14), ausente em dados antigos vira `{}` no load.

### reviewRepository.js
`load()/save()` genéricos. Chave separada `'biblioteca_resenhas_v1'` — não compartilha chave com `bookRepository.js`. Armazena `{ reviews: Review[] }`.

### workoutPlanRepository.js
`load()/save()` genéricos. Chave `'musculacao_fichas_v1'`. Armazena `{ plans: WorkoutPlan[] }`.

### exerciseRepository.js
`load()/save()` genéricos. Chave separada `'musculacao_exercicios_v1'` — não compartilha chave com `workoutPlanRepository.js`. Armazena `{ custom: Exercise[] }` — só exercícios customizados; o catálogo padrão (`DEFAULT_EXERCISE_CATALOG`) nunca passa por aqui.

### workoutSessionRepository.js
`load()/save()` genéricos. Chave separada `'musculacao_sessoes_v1'`. Armazena `{ sessions: WorkoutSession[] }`.

## driving/ui/ — Interface de Usuário
Ver [adapters/driving/ui/CLAUDE.md](driving/ui/CLAUDE.md) para detalhes de cada renderer.
