# CLAUDE.md — application/

Camada de aplicação: orquestra o domínio e as portas sem tocar em DOM ou infraestrutura diretamente.

## Regra absoluta
Nenhum arquivo em `application/` pode importar de `adapters/`. Pode importar de `domain/` e `shared/`. Recebe implementações das portas via injeção de dependência (parâmetros de factory).

## ports/
Interfaces (JSDoc `@typedef`) + implementações nulas para testes sem infraestrutura real.

| Arquivo | Typedef | Null factory |
|---------|---------|--------------|
| `stateRepository.js` | `StateRepository { load(): Object\|null, save(state): void }` | `createNullRepository()` |
| `notifier.js` | `Notifier { notify(message, type: 'ok'\|'err'): void }` | `createNullNotifier()` |
| `timerDriver.js` | `TimerDriver { start, stop(): string\|null, getActiveSessionId(): string\|null }` | `createNullTimerDriver()` |

## useCases/
Todos os use cases são factories que recebem `{ getState, setState, repository, notifier }` (contexto base). Alguns recebem portas adicionais.

### Padrão de uso
```js
const uc = makeFooUseCases({ getState, setState, repository, notifier });
uc.doSomething(params); // modifica _state via setState, persiste via repository
```

### taskUseCases.js
`makeTaskUseCases(ctx)` → `{ addTask, removeTask, updateTask, setTasks, getValidTasks }`
- `addTask(fields)` — cria com `createTask`, atribui cor sequencial via `colorIndex`
- `setTasks(tasks[])` — substitui toda a lista (chamado por `syncTasksFromDOM`)

### routineUseCases.js
`makeRoutineUseCases(ctx)` → `{ saveRoutineBlock, removeRoutineBlock }`
- `saveRoutineBlock({ name, cat, start, end, days, editId })` → boolean — valida `t2m(start) < t2m(end)`, todos os dias se `days` vazio

### energyUseCases.js
`makeEnergyUseCases(ctx)` → `{ addEnergySlot, removeEnergySlot, setEnergySlots }`
- `removeEnergySlot` — recusa se `energy.length <= 1`

### configUseCases.js
`makeConfigUseCases(ctx)` → `{ updateConfig, setCurrentStep }`
- Merge parcial: `setState({ ...s, cfg: { ...s.cfg, ...fields } })`

### scheduleUseCases.js
`makeScheduleUseCases({ ...ctx, onGenerated? })` → `{ generate, discardSchedule }`
- `generate()` — valida datas e tarefas válidas, chama `generateSchedule(domain)`, persiste, chama `onGenerated()` callback fornecido por `main.js`
- `discardSchedule()` — limpa schedule, completions e schedGenerated

### sessionUseCases.js
`makeSessionUseCases({ ...ctx, timerDriver })` → `{ toggleSession, completeFromTimer, rescheduleSession, rescheduleAll, ensureXpLedger }`
- `toggleSession(id)` — para timer se ativo, chama `nextSessionState`, auto-triggera `rescheduleSession` se ficou 'missed' (Regras #7, #8). Na transição para 'done' paga o XP da unidade (Regra #21) e devolve `{ saved, gained, pomoBonus, alreadyRewarded, didLevelUp, newLevel }`
- `completeFromTimer(id)` — fim do Pomodoro: conclui e paga o que faltar da unidade (base e/ou bônus)
- Conclusão + `xpAwarded` + XP do jogador vão numa **única** `repository.save()`; o estado em memória só muda se ela retornar `true` — falha avisa o erro e não deixa conclusão sem recompensa nem recompensa sem conclusão
- `rescheduleSession(id)` — no máximo uma reposição por sessão (`reschedFromId`); `rescheduleAll()` ignora as que já têm reposição
- `ensureXpLedger()` — migração única no boot para estados sem `xpAwarded` (`buildLegacyXpLedger`); idempotente

### timerUseCases.js
`makeTimerUseCases({ notifier, timerDriver, completeSession, onTick?, onPomoDone? })` → `{ startPomodoro, stopPomodoro }`
- `onTick(sessionId, remaining)` injetado de `main.js` → atualiza DOM sem que o domínio saiba (Regra #10)
- Timer único: `startPomodoro` para o timer anterior antes de iniciar novo
- `onDone` interno: chama `completeSession(id)` (= `sessionUC.completeFromTimer`), notifica "Pomodoro concluído" só se gravou, e repassa o resultado a `onPomoDone(id, result)`

### gradeUseCases.js
`makeGradeUseCases(ctx)` → `{ addGrade, removeGrade }`
- `addGrade` valida: `subject` não vazio, `value >= 0`, `value <= maxValue`, `date` presente

### bookUseCases.js
`makeBookUseCases({ repository, playerUC, notifier })` → CRUD de livros + bônus de conclusão (Regra #12) + Estante da Meta Anual (Regra #14)
- `addToGoalShelf(bookId, year?)`/`removeFromGoalShelf(bookId, year?)` — `year` default é o ano corrente (`String(new Date().getFullYear())`)
- `getGoalShelf(year?)` → `Book[]` dos selecionados (filtra IDs órfãos); `getGoalShelfStats(year?)` → `{ selected, completed }`; `getGoalShelfYears()` → anos com seleção salva
- Nunca lê nem altera `annualGoal`/`getAnnualStats()` — são dois indicadores independentes sobre o mesmo `biblioteca_v1`
- `_load()` normaliza `books` via `asArray()` (`shared/utils.js`) + descarta elementos `null` antes de `createBook` — formato corrompido em `localStorage` (não-array, string, número, elemento `null`) recupera pra biblioteca vazia em vez de lançar exceção (BUG-02 da auditoria técnica)

### reviewUseCases.js
`makeReviewUseCases({ repository, bookUC })` → `{ getReviews, getReviewsForBook, addReview, editReview, removeReview, removeReviewsForBook }` (Regra #13)
- Recebe só `repository` e `bookUC` (pra validar `bookId`/página) — **deliberadamente sem `playerUC`/`notifier`**: resenha não tem como conceder XP nem disparar notificação de progresso, por construção, não só por convenção.
- `addReview`/`editReview` validam via `domain/services/reviewValidator.js`; retornam `{ success, review? , error?: 'text'|'page'|'book'|'notfound' }`
- `editReview` nunca reatribui `createdAt`; sempre atualiza `updatedAt`
- `removeReviewsForBook(bookId)` é chamado por `main.js` junto de `bookUC.removeBook(id)` — exclusão em cascata orquestrada no composition root, não dentro do use case (evitaria dependência circular `bookUC ↔ reviewUC`)
- `_load()` normaliza `reviews` via `asArray()` + descarta elementos `null` — mesma proteção de `bookUseCases.js` contra formato corrompido (BUG-02 da auditoria técnica)

### habitUseCases.js
`makeHabitUseCases({ repository, config, playerUC, notifier })` → genérico, compartilhado por água/leitura/academia/creatina.
- `addAmount(amount, meta?)` — `meta.sourceBookId` é opcional (Regra #15); só o hábito "Leitura" o usa, via `main.js` (`bibAddPages`). Água/academia/creatina continuam chamando `addAmount(amount)` sem segundo argumento, comportamento idêntico ao de antes — o parâmetro nunca entra em `calcProgressXp`/`calcXpReward`.
- `_load()` normaliza `logs` e `completedDates` via `asArray()` (`logs` também descarta elementos `null`) — formato corrompido em `localStorage` recupera pro estado vazio em vez de lançar exceção (BUG-02 da auditoria técnica)

### readingHistoryUseCases.js
`makeReadingHistoryUseCases({ leituraUC, bookUC })` → `{ getDailyHistory, getMonthlyHistory, getAverageOnActiveDays, getRecentEntries, getBooksCompletedThisYear }` (Regra #15)
- Só leitura — nenhum método escreve dado. Lê `leituraUC.getData().logs` (a mesma fonte de verdade do hábito "Leitura") e agrega via `domain/services/readingHistoryAnalyzer.js`.
- `getBooksCompletedThisYear()` delega 100% para `bookUC.getAnnualStats()` — não recalcula, não duplica.

### workoutPlanUseCases.js
`makeWorkoutPlanUseCases({ repository })` → `{ getPlans, getPlan, addPlan, editPlan, removePlan, reorderExercise }` (Regra #17)
- `addPlan`/`editPlan` chamam `validatePlan()` **antes** de `createWorkoutPlan` — ficha inválida (`targetSets`/`targetReps` não inteiros positivos, nome vazio, sem exercícios) é recusada com `{ success:false, reason, exerciseIndex? }`, nunca normalizada silenciosamente nem persistida.
- `editPlan` preserva a ordem exata de `exercises[]` recebida; reconstrói a ficha inteira via `createWorkoutPlan` (mesma normalização de `addPlan`), nunca faz merge parcial de campos.
- `reorderExercise(planId, fromIdx, toIdx)` não revalida (reordenar não pode tornar algo inválido).
- `_load()` normaliza `plans` via `asArray()` + descarta elementos `null` — mesma proteção contra formato corrompido das demais (BUG-02 da auditoria), aplicada desde o primeiro commit.

### exerciseUseCases.js
`makeExerciseUseCases({ repository, planUC })` → `{ getCatalog, searchExercises, addExercise, editExercise, archiveExercise, unarchiveExercise, removeExercise }` (Regra #16)
- `planUC` é usado só pra leitura (`getPlans()`), pra checar se um exercício customizado está referenciado em alguma ficha antes de `removeExercise` — mesmo padrão unidirecional de `reviewUseCases` recebendo `bookUC`. `workoutPlanUseCases` nunca sabe que `exerciseUseCases` existe (sem dependência circular).
- `getCatalog({ includeArchived })` = `[...DEFAULT_EXERCISE_CATALOG, ...custom]` — o catálogo seed nunca é lido de `repository`, só de `shared/constants.js`.
- `editExercise`/`archiveExercise`/`unarchiveExercise`/`removeExercise` operam só sobre `data.custom` — um id de exercício do catálogo seed sempre retorna `{ success:false, reason:'notfound' }`, por construção (nunca está em `data.custom`).
- `removeExercise` recusa com `reason:'in_use'` se o exercício estiver em alguma ficha; Etapa 2 (Diário de Treino) vai estender essa checagem pra sessões históricas também, antes de permitir exclusão definitiva.
- `_load()` normaliza `custom` via `asArray()` + descarta elementos `null` (mesma proteção do BUG-02).

### workoutSessionUseCases.js
`makeWorkoutSessionUseCases({ repository, planUC, exerciseUC })` → `{ getActiveSession, getSession, getSessions, startSessionFromPlan, startAdhocSession, addEntry, addSet, updateSet, removeSet, finishSession, markHabitSynced, reopenSession, discardSession }` (Regra #18)
- `planUC`/`exerciseUC` usados só pra leitura (resolver ficha e nomes de exercício ao iniciar) — mesmo padrão unidirecional de `reviewUseCases`→`bookUC`. Deliberadamente SEM `playerUC`/`notifier`/`habitUC`.
- `startSessionFromPlan`/`startAdhocSession`/`reopenSession` recusam com `reason:'already_in_progress'` se já existir (outra) sessão `em_andamento`.
- `addSet`/`updateSet`/`removeSet` só funcionam em sessão `em_andamento` (`reason:'not_active'` senão); validam via `workoutSetValidator.js` antes de persistir — cada chamada já salva imediatamente (autosave).
- `finishSession(id)` é puramente a transição de estado + calcula `needsHabitSync: !session.academiaHabitClaimed` — **não** chama nem marca nada sobre o hábito Academia. `markHabitSynced(id)` é um método separado, chamado por `main.js` só depois de `academiaUC.claimReward()` retornar sem lançar — ver Regra #18 pro porquê dessa separação (diferenciar `success:false` normal de uma exceção inesperada).
- `discardSession` só funciona em sessão `em_andamento` (`reason:'not_active'` numa já finalizada).
- `_load()` normaliza `sessions` via `asArray()` + descarta elementos `null` (BUG-02), desde o primeiro commit.

### workoutProgressUseCases.js
`makeWorkoutProgressUseCases({ sessionUC, exerciseUC })` → `{ getExercisesWithHistory, getExerciseStats, compareTwoSessions }` (Regra #19)
- Só leitura, **zero repositório próprio** — tudo deriva de `sessionUC.getSessions()` (sessões finalizadas). `exerciseUC` é usado só pra resolver o nome de exibição mais atual na lista de exercícios navegáveis; identidade em todo o resto é sempre `exerciseId`.
- `getExercisesWithHistory()` agrupa por `exerciseId` num `Map` — nunca por nome; exercício arquivado/excluído do catálogo continua aparecendo (nome do catálogo se existir, senão do snapshot mais recente salvo nas sessões).
- `getExerciseStats(exerciseId)` — `sessionCount`/`lastLoad`/`maxLoadByUnit`/`loadHistoryByUnit`/`volumeHistory` contam só sessões `finalizado`; `hasActiveEdit: boolean` sinaliza quando existe uma sessão `em_andamento` (inclusive reaberta) com esse exercício, pra UI explicar por que ela não está contabilizada — nunca esconde silenciosamente.
- `compareTwoSessions(sessionIdA, sessionIdB, exerciseId)` recusa com `reason:'session_not_found'`/`'session_not_finalized'` antes mesmo de chegar em `compareSessions()` (domain).
- Nenhuma escrita, nenhum acesso a `playerUC`/`habitUC`/XP — isolamento estrutural igual `reviewUseCases`/`readingHistoryUseCases`.
