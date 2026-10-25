# CLAUDE.md — adapters/

Adaptadores que conectam a aplicação ao mundo externo. Divididos em **driven** (infraestrutura) e **driving** (UI).

## Regra absoluta
Adapters `driven/` não importam de `adapters/driving/` e vice-versa. Ambos só importam de `application/ports/`, `domain/` e `shared/`. Toda comunicação entre os lados passa por `main.js` (composition root).

## driven/ — Infraestrutura

**Controle de aba (AUD-05):** `tabOwnership.js` (`createTabOwnership()`) — Web Locks `tempofoco-app` + cerca síncrona `localStorage.tf_owner`. `canWrite()` é o portão de **toda** gravação: as fábricas de repositório recebem `{ onSaveError, canWrite }`, e o `diaryRenderer` e o tema (`main.js`) também consultam. Portão fechado → `save()` devolve `false` **sem** o aviso de armazenamento cheio (a tela de pausa explica). Novo caminho de gravação = tem que passar por `canWrite()`.

**Contrato de gravação (AUD-06):** todo repositório recebe `{ onSaveError }` na fábrica e seu `save()` devolve `true`/`false` — nunca engole a falha em silêncio. `main.js` liga todos ao `storageFailureAlert.js` (`createStorageFailureAlert(notifier)`), que mostra **um** aviso por operação (falhas seguintes no mesmo ciclo síncrono são ignoradas). Quem depende da gravação (XP, resgate, bônus, nome/classe) usa o retorno para não aplicar nem anunciar a mudança.
Implementam as portas definidas em `application/ports/`.

### localStorageRepository.js
Implementa `StateRepository`. Chave: `'sched_v2'`.
- `load()` — parseia JSON, chama `setUidFloor(parsed)` para anti-colisão de IDs (Regra #11), re-hidrata `Date` nos campos `schedule[].date`
- `save(state)` — serializa; captura silenciosamente `QuotaExceededError` (modo privado/disco cheio)

### domNotifier.js
Implementa `Notifier`. Atualiza `#toast` com classe `toast-ok` ou `toast-err`, auto-oculta após 3500ms via `setTimeout`.

### intervalTimerDriver.js
Implementa `TimerDriver`. Encapsula `_sessionId`, `_interval`, `_remaining` (substitui o global `TIMER` do script.js monolítico — Regra #10).
- `start(sessionId, totalSecs, onTick, onDone)` — dispara `onTick` imediatamente e a cada segundo; chama `onDone` ao zerar
- `stop()` → retorna `prevId` (string|null) para o chamador resetar a UI
- `getActiveSessionId()` → usado por `scheduleRenderer` para renderizar o estado correto do botão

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
