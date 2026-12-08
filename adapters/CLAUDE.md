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
`createIndexedDbSyncStore({ accountId })` → a porta `store` do motor (Regra #27). Banco `tempofoco-sync:<accountId>` (id da Regra #26; um banco por conta, nunca aberto no modo local), stores `base`, `outbox`, `conflicts`, `adjustments`, `meta`. `commit` grava o lote numa única transação e a aborta em qualquer erro (tudo ou nada); conflito já registrado não é sobrescrito. Não é exportado pelo `index.js` nem usado pelo app até a Etapa 11.

### supabaseAuth.js (Etapa 10)
`createSupabaseAuth({ url, anonKey, fetchFn?, storage?, now?, location?, history?, events? })` — cliente próprio e mínimo do Supabase Auth (D10: sem supabase-js). É o provedor da Regra #26 (`getSession()` síncrono → `{ accountId }`/null; sessão ilegível lança → escopo `blocked`) e faz `signIn`, `signUp`, `requestPasswordReset`, `updatePassword`, `signOut` (apaga só `tf_auth_v1`; os dados `acct:<id>:` ficam — D7), `refreshIfNeeded` (recusado → `expired:true`, a conta continua) e `consumeRedirect` (assíncrona; volta de link de e-mail por **PKCE**: `?code=` trocado pela sessão com o segredo guardado em `tf_auth_pkce_v1` neste navegador — link pedido em outro navegador não funciona; formato implícito `#access_token` é recusado, contra login forjado; sempre limpa a barra mantendo `?conta=1`). Mensagens neutras (`AUTH_MESSAGES`): nunca revela se um e-mail tem conta. `redirect_to` é sempre a própria página com `?conta=1`. **Único arquivo do app com rede** (teste estático), carregado só por `import()` dinâmico em `main.js` com `?conta=1` e o projeto configurado (`shared/supabaseConfig.js`; nos testes `globalThis.__TEMPOFOCO_TEST_SUPABASE__`). Grava `tf_auth_v1` sem `canWrite()` (exceção documentada: é lida antes do controle de aba existir e gravar a mesma sessão em duas abas não perde nada).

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
