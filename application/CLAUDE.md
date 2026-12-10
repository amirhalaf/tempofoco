# CLAUDE.md — application/

Camada de aplicação: orquestra o domínio e as portas sem tocar em DOM ou infraestrutura diretamente.

## Regra absoluta
Nenhum arquivo em `application/` pode importar de `adapters/`. Pode importar de `domain/` e `shared/`. Recebe implementações das portas via injeção de dependência (parâmetros de factory).

## ports/
Interfaces (JSDoc `@typedef`) + implementações nulas para testes sem infraestrutura real.

| Arquivo | Typedef | Null factory |
|---------|---------|--------------|
| `stateRepository.js` | `StateRepository { load(): Object\|null, save(state) }` — o typedef diz `void`, mas os adapters reais devolvem boolean (Regra #22) | `createNullRepository()` |
| `notifier.js` | `Notifier { notify(message, type: 'ok'\|'err'): void }` | `createNullNotifier()` |

## useCases/
Todos os use cases são factories `makeFooUseCases(deps)`. Só `playerUseCases` usa o estado de `main.js` (`getState`/`setState`); os demais recebem o próprio repositório e releem os dados a cada operação.

### Padrão de uso
```js
const uc = makeFooUseCases({ repository, notifier });
uc.doSomething(params); // carrega do repositório, aplica o domínio e grava
```

### playerUseCases.js
`makePlayerUseCases({ getState, setState, repository, notifier, xpLedger? })` → `{ addXp, setName, setClass, setPath, completeOnboarding }`
- Grava primeiro e só então aplica em memória (Regra #22): com falha de gravação, a tela nunca mostra XP, nome ou classe que não foram salvos.
- `addXp(amount, entries?)` — `entries` são os eventos do livro-razão que compõem `amount` (`{ key, amount, source, date?, ref? }`, chaves de `xpKeys`). Com `xpLedger.isActive()` delega a `xpLedger.grant(entries)` (chave repetida não paga, `duplicate:true`); senão, o caminho antigo, idêntico ao de antes.
- `setPath(path)` (O1, Regra #28) — grava só `focusPath`; caminho inválido → `false` sem gravar. `completeOnboarding({ path, playerClass })` (O1) — `focusPath`, `playerClass` e `hasChosenClass: true` numa única gravação; caminho ou classe inválidos (inclusive chaves herdadas) → `false` sem gravar. Os dois devolvem boolean, nunca passam pelo livro-razão e não mudam XP, nível nem nome.

### xpLedgerUseCases.js (Etapa 5, Regra #24)
`makeXpLedgerUseCases({ ledgerRepository, stateRepository, readStateText, getState, setState, readPaidSources, notifier, now?, newId })` → `{ boot, refresh, isActive, getStatus, grant, preview, confirm }`
- `boot()` no `init()`: decide o modo (`pending` `initial`/`reconcile`, `active`, `blocked`); ativo → nível/XP do estado vêm do livro-razão, e uma cópia atrasada é regravada.
- F5 (opção A): `pending`/`initial` sem nada a migrar (total 0, nenhuma mudança que peça revisão, nenhum marcador) → o boot cria o livro-razão pelo próprio `confirm` (`migration:initial` = 0, registro com `auto:true`), sem prévia. Só grava `xp_ledger_v1`; `sched_v2` não é tocado. Gravação recusada → segue `pending`. Qualquer outro caso continua pedindo a prévia.
- `preview()` só lê: proposta (D14), marcadores novos, diferença e `fingerprint`. `confirm({ fingerprint, choice: 'adopt'|'keep', acknowledged, auto? })` → `{ ok:true, result }` | `{ ok:false, reason: 'not_pending'|'changed'|'invalid_choice'|'ack'|'save', inconsistent? }`.
- `grant(entries)` relê o livro-razão a cada chamada; ordem livro-razão → cópia, com volta do livro-razão se a cópia falhar.
- `readStateText` lê o texto bruto de `sched_v2` (para distinguir ausente de ilegível); `readPaidSources` devolve `{ habits: [{id, data}], books }`, lido só na prévia.

### syncUseCases.js (Etapa 8, Regra #27)
- `makeSyncUseCases({ store, local, server, tables?, newId, now?, pullLimit?, batchSize? })` → `{ rebuildOutbox, push, pull, sync, retryFailed, getStatus }`, todos assíncronos e em série (uma operação por vez). Portas: `local` (`listKeys/getRow/putRow/discard`), `store` (base, fila, conflitos, ajustes, cursor; `commit` atômico), `server` (`apply(ops)`, `pull(since, limit)`; lança sem rede).
- `sync()` = envia, recebe, envia de novo (o que a mesclagem gerou). Sem rede devolve `{ ok:false, offline:true }` e a fila fica intacta.
- **Etapa 11b — linha devolvida pelo servidor:** numa operação aplicada (`applied`/`duplicate`) cuja resposta é mais nova que a base e diferente do que foi enviado (ex.: recorde de ofensiva que o servidor nunca deixa cair; reenvio de linha só de inserção que já existia), a linha do servidor é gravada na porta `local` — **só se a linha local ainda é exatamente a enviada**. Uma edição local mais nova nunca é sobrescrita: continua pendente e sobe na próxima vez. Linha local antes da base; se a gravação local falhar, a operação fica na fila. Sem isso o aparelho reenviaria a mesma operação para sempre.
- Portas reais (Etapa 11b, `adapters/driven/`): `local` = `localSyncSource.js`, `server` = `supabaseSync.js`, `store` = `indexedDbSyncStore.js` — ver adapters/CLAUDE.md. As três precisam ser da MESMA conta aberta (requisito da 11c).
- **Edição durante a sincronização:** `putRow(…, { expected })` só grava se a linha local ainda é a lida; `false` → o motor refaz a mesclagem (até 20 vezes; depois lança sem gravar por cima).
- Instanciado por `main.js` só no modo conta com login (11c); o modo local não abre o IndexedDB nem usa a rede.

### xpCompensation.js
`compensateFailedXp({ repository, previous, notifier, undone })` — regrava o registro anterior quando o XP não foi salvo; se isso também falhar, avisa da inconsistência (Regra #22).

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
`makeHabitUseCases({ repository, config, playerUC, notifier })` → `{ getData, addAmount, removeLog, claimReward, claimForDate, setGoal, setEnabled }`, genérico, compartilhado por água/leitura/academia/creatina.
- `claimForDate(date)` (Etapa 2b) — conclui um hábito booleano num dia que já passou (Academia de um treino com recompensa pendente). Recusa hoje e o futuro. Dia já concluído não muda nada; senão lança 1 no próprio dia, marca o dia, recalcula a ofensiva pela sequência de dias concluídos e paga o bônus da ofensiva daquele dia, com a mesma gravação e compensação de `claimReward` (Regra #22). Nunca mexe no checkpoint de progresso.
- `addAmount(amount, meta?)` — `meta.sourceBookId` é opcional (Regra #15); só o hábito "Leitura" o usa, via `main.js` (`bibAddPages`). Água/academia/creatina continuam chamando `addAmount(amount)` sem segundo argumento, comportamento idêntico ao de antes — o parâmetro nunca entra em `calcProgressXp`/`calcXpReward`.
- Ofensiva (Etapa 6, Regra #25): `_load()` aplica `applyDerivedStreak` (dias concluídos, com o gravado como piso); `getData()` também devolve `streakAudit` (calculado × gravado, só leitura). `claimReward` não conta hoje duas vezes se o dia já estiver em `completedDates`.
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
- `removeExercise` recusa com `reason:'in_use'` se o exercício estiver em alguma ficha. A checagem não olha as sessões: elas guardam o próprio retrato do exercício (Regra #18).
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
