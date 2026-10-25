# CLAUDE.md — domain/

Camada de domínio pura: entidades e serviços de negócio. Zero dependências de DOM, localStorage ou qualquer adapter.

## Regra absoluta
Nenhum arquivo em `domain/` pode importar de `application/` ou `adapters/`. Pode importar apenas de `shared/` e de outros módulos dentro de `domain/`.

## entities/
Factories que criam objetos de domínio com valores padrão e validação:

| Arquivo | Factory | Campos principais |
|---------|---------|-------------------|
| `task.js` | `createTask(fields)` | `id, name, priority, difficulty, hours, stages[], color, colorIndex, deadline, taskStart` |
| `routineBlock.js` | `createRoutineBlock(fields)` | `id, name, cat, start, end, days[]` |
| `energySlot.js` | `createEnergySlot(fields)` | `id, start, end, level` — também exporta `DEFAULT_ENERGY_SLOTS` (7 faixas cobrindo 24h) |
| `session.js` | `createSession(fields)` | `id, taskId, taskName, color, stage, energy, startTime, endTime, sessionMins, date, rescheduled` — também exporta `SESSION_STATES` |
| `grade.js` | `createGrade(fields)` | `id, subject, value, maxValue, date` |
| `book.js` | `createBook(fields)` | `id, title, author, totalPages, pagesRead, status, coverUrl, rating, addedAt, completedAt, xpBonusClaimed` — também exporta `BOOK_STATUSES` (`quero_ler\|reading\|done\|abandonado`). Normaliza livros antigos (v1) com defaults seguros para os campos novos. |
| `review.js` | `createReview(fields)` | `id, bookId, text, page, createdAt, updatedAt` — `page` null = resenha geral; valores inválidos (≤0, decimal) viram `null` na criação. |
| `habitLog.js` | `createHabitLog(fields)` | `id, date, amount, createdAt, sourceBookId` — `sourceBookId` (opcional, default `null`) é informativo (Regra #15), nunca lido por cálculo de XP/ofensiva/checkpoint. |
| `exercise.js` | `createExercise(fields)` | `id, name, muscleGroups[], equipment, isCustom, archived, createdAt` — só exercícios **customizados** passam por aqui; o catálogo padrão (`DEFAULT_EXERCISE_CATALOG`, `shared/constants.js`) é uma constante, nunca normalizada aqui (Regra #16). |
| `workoutPlan.js` | `createWorkoutPlan(fields)` / `normalizePlanExercise(fields)` | `id, name, exercises[], createdAt, updatedAt` — `exercises[]` preserva a ordem exata recebida; cada item é `{ exerciseId, targetSets, targetReps, targetLoad, targetLoadUnit }`, normalizado com defaults seguros SÓ pra proteger contra dado antigo/corrompido do `localStorage` — nunca usado pra validar entrada do usuário (isso é `workoutPlanValidator.js`, Regra #17). |
| `workoutSession.js` | `createWorkoutSession(fields)` / `normalizeSessionEntry(fields)` / `normalizeSet(fields)` | `id, planId, planName, date, startedAt, finishedAt, status, entries[], notes, academiaHabitClaimed, createdAt, updatedAt` — `entries[]` é o snapshot CONGELADO no início da sessão (`exerciseName` + `plannedSets/plannedReps/plannedLoad/plannedLoadUnit`), nunca mais relido da ficha/catálogo depois. `academiaHabitClaimed` é permanente (mesmo papel do `book.xpBonusClaimed`, Regra #12) — ver Regra #18. |

`isValidTask(task)` em `task.js` retorna `true` se `name.trim() && hours > 0`.

## services/
Serviços de domínio: funções puras que implementam as regras de negócio. Recebem dados, retornam dados. Nunca modificam estado global.

### Regras de negócio implementadas

**Regra #1 — Urgência** (`urgencyCalculator.js`)
```
urgency = (prioW × 3) + (diffW × 2) + (30 / diasRestantes)
```
`calcUrgency(task, examTimestamp)` — usa `deadline` da tarefa se definido, senão `examTimestamp`.

**Regra #2 — Expansão de tarefas** (`taskExpander.js`)
`expandTaskToUnits(task, sessionMins)` → `WorkUnit[]`
Distribui sessões proporcionalmente pelos pesos de `STAGE_CFG.w`. A última etapa absorbe o resto. Cada unit tem `{ taskId, taskName, color, stage, urgency, taskStart }`.

**Regra #3 — Slots livres** (`slotCalculator.js`)
`calcFreeSlots(routine, dayKey, dayStart, dayEnd)` → `FreeSlot[]`
Janela permitida: 06:00–23:00 (840 a 1380 min). Encontra gaps entre blocos de rotina do dia.

**Regra #4 — targetPerDay** (`scheduleGenerator.js`)
`targetPerDay = Math.ceil(totalSessions / daysWithTime)` — garante distribuição uniforme.

**Regra #5 — Alocação por energia** (`unitPicker.js` + `slotCalculator.js`)
`getEnergyAt(energy[], timeStr)` → `'alta'|'media'|'baixa'`
`ENERGY_PREF` mapeia nível → etapas preferidas. `pickBestUnit` prioriza units com stage compatível com a energia do slot.

**Regra #6 — taskStart** (`unitPicker.js`)
`pickBestUnit(queue, energyLevel, currentDateStr)` — ignora units onde `currentDateStr < unit.taskStart`.

**Regra #7 — Estado da sessão** (`sessionStateMachine.js`)
`nextSessionState(current)` — ciclo: `pending → done → missed → pending`

**Regra #8 — Reagendamento** (`rescheduler.js`)
`findFreeSlot(schedule, routine, fromDayIdx, sessionMins, breakMins, today)` — encontra slot livre evitando rotina E sessões existentes.
`buildRescheduledSession(original, slot, ...)` — cria cópia com `rescheduled: true`.

**Regra #9 — Classificação de notas** (`gradeAnalyzer.js`)
`gradePct(grade)` → número inteiro 0-100
`gradeLevel(pct)` → `{ cls, color }`: ≥70% `gd-good`, 50-69% `gd-avg`, <50% `gd-low`
`groupGradesBySubject(grades)` → `{ [subject]: { avg, count, lastScore } }`

**Algoritmo principal** (`scheduleGenerator.js`)
`generateSchedule({ tasks, routine, energy, cfg })` → `ScheduleDay[]`
Passos: ordenar por urgência → expandir em units → pré-calcular slots por dia → distribuir por targetPerDay → alocar com pickBestUnit.

**Regra #12 — Progresso e conclusão de livros** (`bookProgressCalculator.js`)
Ponto único de verdade sobre quando um livro da Biblioteca é considerado concluído e quando o bônus de XP de conclusão (`XP_CONFIG.BOOK_COMPLETION_BONUS`) pode ser pago.
- `applyPages(book, pages)` — soma páginas lidas (nunca excede `totalPages`); se cruzar o total, marca `status: 'done'`.
- `applyStatusChange(book, newStatus)` — troca manual de status; marcar como `'done'` força `pagesRead = totalPages`.
- `calcPagesToApply(book, pages)` — quantas páginas de `pages` realmente avançam o livro (nunca mais do que falta pra `totalPages`); mesma conta usada internamente por `applyPages`, exposta separadamente pra `main.js` poder registrar no hábito "Leitura" só o progresso real, nunca o valor bruto de um preset/input que excede o que resta no livro (correção do BUG-01 da auditoria — ver Regra #15).
- Idempotência: ambos (`applyPages`/`applyStatusChange`) passam pela mesma checagem de `book.xpBonusClaimed` — o bônus é concedido uma única vez por livro, permanentemente, mesmo que o livro seja reaberto e concluído de novo. `addPages` e `setStatus` em `bookUseCases.js` nunca decidem conclusão por conta própria — sempre delegam a este serviço.
- Não interfere no XP de progresso diário do hábito "Leitura" (`habitUseCases.js` + `xpCalculator.js`), que continua sendo o único responsável por esse fluxo.
Busca/filtro/ordenação da estante ficam em `bookFilter.js` (`filterBooks`, `sortBooks`).

**Regra #13 — Resenhas** (`reviewValidator.js`)
- `isValidReviewText(text)` — obrigatório, não pode ser vazio/só espaços.
- `isValidReviewPage(page, book)` — `null`/`undefined` é válido (resenha geral); quando informada, precisa ser inteiro positivo e `≤ book.totalPages`.
- `sortReviewsByPage`/`sortReviewsByDate`/`groupReviewsByBook` — puros, usados pelo painel de detalhe e pela visão geral da Biblioteca.
- Resenha nunca concede XP nem altera progresso de leitura, metas, hábitos ou ofensiva — `reviewUseCases.js` nem recebe `playerUC`/`notifier` como dependência, isolamento estrutural, não só comportamental.
- Excluir um livro exclui suas resenhas em cascata (`bookUC.removeBook` + `reviewUC.removeReviewsForBook`, orquestrados em `main.js`).

**Regra #14 — Estante da Meta Anual** (`annualGoalShelf.js`)
Seleção curada de livros por ano-calendário, independente da contagem automática de `getAnnualStats()` (que conta qualquer livro concluído no ano) — `annualGoal` continua sendo o único número-alvo, nunca lido/alterado por essas funções.
- `getGoalBookIds(goalBooksByYear, year)` — IDs selecionados de um ano (nunca `undefined`).
- `addBookToGoal`/`removeBookFromGoal` — puras e imutáveis; `addBookToGoal` não duplica o mesmo livro.
- `calcGoalShelfStats(books, goalBookIds)` → `{ selected, completed }` — ignora IDs órfãos (livro excluído da biblioteca depois de selecionado) sem quebrar.
- Persistido em `goalBooksByYear: { [year]: bookId[] }` dentro do mesmo `biblioteca_v1` — cada ano é uma chave própria do mapa, então a seleção de anos anteriores nunca é apagada ao virar o ano (não precisa de passo de migração).
- Remover da estante (`bookUC.removeFromGoalShelf`) nunca chama `bookUC.removeBook` — o livro nunca é excluído da biblioteca por essa ação.

**Regra #15 — Diário do Leitor** (`readingHistoryAnalyzer.js`)
Deriva 100% dos `HabitLog[]` já persistidos pelo hábito "Leitura" — não é uma segunda fonte de verdade, só agrega o que já existe.
- `aggregateByDay(logs)`/`aggregateByMonth(logs)` — somam páginas por dia/mês, só sobre dias/meses com registro real.
- `calcAverageOnActiveDays(logs)` — média só sobre os dias em que houve leitura; nunca divide por dias de calendário sem registro (sem fingir dado que não existe).
- `recentLogs(logs, limit)` — últimos registros, mais novo primeiro.
- `HabitLog.sourceBookId` (opcional, `domain/entities/habitLog.js`) — informativo, preenchido só quando a página vem de um livro específico (`bibAddPages`, via `habitUseCases.addAmount(amount, { sourceBookId })`). Registros antigos e os feitos pelo card genérico de hábito continuam com `sourceBookId: null` — aparecem como "leitura geral", nunca um vínculo inventado. Nenhum cálculo de XP, ofensiva ou checkpoint (`xpCalculator.js`, `habitStreakCalculator.js`) lê esse campo.
- O `amount` registrado via livro nunca pode exceder o que o livro realmente tinha de páginas restantes — `main.js` usa `calcPagesToApply()` (Regra #12) pra calcular o delta real antes de chamar `habitUseCases.addAmount()`, evitando páginas "fantasma" no histórico (BUG-01 da auditoria técnica).
- `getBooksCompletedThisYear()` (no use case) delega 100% para `bookUC.getAnnualStats()` — não recalcula nada.

**Regra #16 — Catálogo de Exercícios (Musculação)** (`exerciseCatalogFilter.js`)
`DEFAULT_EXERCISE_CATALOG` (`shared/constants.js`) é uma constante com ~30 exercícios — nunca persistida em `localStorage`, IDs fixos `seed-*` (nunca gerados por `uid()`, nunca colidem com IDs dinâmicos). `getCatalog()` (no use case) sempre faz `[...seed, ...custom]` em tempo de leitura — melhorar o catálogo seed numa versão futura chega pra todo mundo, sem migração.
- `filterExercises(exercises, { query, muscleGroup, includeArchived })` — busca por nome, filtro por grupo muscular; arquivados ocultos por padrão.
- Arquivar (`archived: true`) é a alternativa segura à exclusão: reversível, nunca apaga nem corrompe fichas/sessões que já referenciam o exercício.
- Exclusão definitiva só é permitida se o exercício customizado não estiver referenciado em nenhuma ficha (`exerciseUseCases.removeExercise` recusa com `reason:'in_use'` caso contrário) — exercícios do catálogo seed nunca podem ser arquivados/editados/excluídos (nunca estão em `data.custom`).
- Editar metadados de um exercício customizado (`editExercise`) nunca reescreve snapshots históricos — fichas/sessões guardam o nome do exercício no momento do registro, não uma referência viva.

**Regra #17 — Fichas de Treino (Musculação)** (`workoutPlanValidator.js`)
`validatePlan({ name, exercises })` é chamado pelos use cases (`addPlan`/`editPlan`) **antes** de `createWorkoutPlan` — uma ficha com `targetSets`/`targetReps` inválidos (zero, negativo, decimal) é **recusada com motivo claro** (`reason: 'sets'|'reps'|'load'|'name'|'exercises'|'exercise'`), nunca silenciosamente corrigida. A normalização de `createWorkoutPlan`/`normalizePlanExercise` só existe pra proteger contra dado antigo/corrompido já persistido — as duas camadas têm papéis opostos e nunca devem ser confundidas.
- `exercises[]` preserva a ordem exata do array recebido, tanto em `addPlan` quanto em `editPlan` — nunca reordenado por conta própria.
- `reorderExercises(exercises, fromIdx, toIdx)` — pura, imutável; índices fora do intervalo devolvem o array original sem lançar exceção.
- Ficha com `exerciseId` órfão (exercício excluído/corrompido) nunca quebra `getPlan`/`getPlans` — mesma filosofia de IDs órfãos da Regra #14; a UI resolve como "(exercício removido)".

**Regra #18 — Diário de Treino (Musculação)** (`workoutSessionStateMachine.js` / `workoutSetValidator.js` / `workoutSessionBuilder.js`)
- Estados: `em_andamento ⇄ finalizado` (`finishSessionTransition`/`reopenSessionTransition`, puras, idempotentes — chamar de novo no mesmo estado é no-op). Nunca decidem nada sobre XP/hábito.
- `buildSessionFromPlan(plan, resolveExerciseName)` monta o snapshot congelado (`planId/planName` + `exerciseName`/`plannedSets`/`plannedReps`/`plannedLoad`/`plannedLoadUnit` por exercício) — a sessão nunca mais relê a ficha/catálogo depois de criada; editar/arquivar/excluir a ficha ou o exercício não afeta sessões já iniciadas.
- `validateSet({ reps, load, loadUnit })` (Regra análoga à #17, aplicada a séries): `reps` inteiro ≥ 0 obrigatório; `load` opcional (null = peso corporal/sem carga medida), quando informada finita e ≥ 0; **carga informada sem unidade é recusada** — nunca inventa uma unidade.
- Só uma sessão `em_andamento` por vez (`workoutSessionUseCases` recusa com `reason:'already_in_progress'` em `startSessionFromPlan`/`startAdhocSession`/`reopenSession`).
- Autosave: cada `addSet`/`updateSet`/`removeSet` já persiste imediatamente — nenhum mecanismo de "rascunho em memória" existe aqui (diferente do editor de fichas da Etapa 1); a aba Treino sempre lê `getActiveSession()` fresco, então fechar/reabrir o navegador no meio do treino não perde nada.
- **Idempotência do hábito Academia**: `academiaHabitClaimed` (campo da sessão, permanente, nunca resetado por `reopenSession`) só é marcado `true` por `markHabitSynced()`, chamado em `main.js` **depois** que `academiaUC.claimReward()` retornou normalmente (sucesso OU `success:false` por meta do dia já cumprida) — nunca se `claimReward()` lançar uma exceção inesperada. Isso evita afirmar que a sincronização terminou sem verificar o que de fato aconteceu; uma sessão cujo `claimReward()` lançou continua elegível (reabrir + finalizar tenta de novo). `finishSession()` só calcula `needsHabitSync = !academiaHabitClaimed`, nunca marca a flag sozinho. **AUD-06:** retornar normalmente com `saved:false` (o navegador recusou a gravação do hábito/XP) **não** conta como sincronizado — a sessão continua pendente e a recuperação do boot tenta de novo, em vez de perder a recompensa.
- O hábito "academia" é modo booleano (`HABIT_CONFIGS.academia.mode === 'boolean'`) — `claimReward()` sozinho não concede nada sem a meta diária satisfeita antes; `main.js` (`_claimAcademiaForSession`) replica o mesmo pré-passo de `window.habitClaim` (`addAmount(1)` só se ainda não cumprida hoje) antes de chamar `claimReward()`.

**Regra #19 — Evolução (Musculação)** (`workoutProgressAnalyzer.js`)
Puro, só leitura — deriva tudo de sessões `finalizado` já persistidas (nenhum repositório próprio, zero dado duplicado).
- **Identidade é sempre `exerciseId`, nunca o nome.** Dois exercícios diferentes com o mesmo nome jamais são combinados em nenhuma agregação — `getExerciseSessions`/`getLastLoad`/`getMaxLoadByUnit`/etc. recebem e comparam só por ID.
- `validSets(sets)` — exclui séries com `completed === false` (não confirmadas) de absolutamente todo cálculo: última/maior carga, histórico de volume e `compareSessions`.
- `groupSetsByUnit(sets)` — separa séries por `loadUnit`; séries sem carga (`load: null`) ficam num grupo próprio (`'__sem_carga__'`), nunca misturadas com uma unidade numérica.
- `getLastLoad`/`getMaxLoadByUnit`/`getLoadHistoryByUnit`/`calcSessionVolume` — toda carga/volume é calculada **separadamente por unidade**; nunca soma nem compara `kg` com `lb`. Exercícios sem carga nenhuma (peso corporal) ainda têm evolução via `totalReps`/`totalSets` em `getVolumeHistory`, métricas que não dependem de unidade.
- `compareSessions(sessionA, sessionB, exerciseId)` — repetições/séries são comparáveis sempre que ambas as sessões tiverem ao menos uma série válida; retorna `{ comparable:false, reason }` explícito quando não há séries válidas (`no_valid_sets`) ou o exercício não está numa das sessões (`exercise_not_in_session`). Carga/volume (`result.load`) têm sua própria checagem: `{ comparable:false, reason:'no_load_data' }` se uma sessão não tiver carga nenhuma, `{ comparable:false, reason:'incompatible_units' }` se as unidades não coincidirem — nunca inventa uma conversão.
- Cronologia sempre por `session.startedAt`, nunca `finishedAt` — reabrir e corrigir uma sessão antiga não muda sua posição na linha do tempo.
- Sessão `em_andamento` (inclusive reaberta pra correção) não entra em nenhuma estatística — `workoutProgressUseCases.getExerciseStats` sinaliza isso via `hasActiveEdit`, sem esconder o motivo.
- Exercício arquivado ou excluído do catálogo continua navegável no histórico — a lista de exercícios com histórico (`getExercisesWithHistory`, no use case) é derivada das PRÓPRIAS sessões, não do catálogo ativo.

**Regra #20 — Datas locais e reparo de datas UTC antigas** (`shared/utils.js` `fmtD` / `habitDateRepair.js`)
- `fmtD(date)` devolve a data **local** do aparelho (componentes `getFullYear/getMonth/getDate`), nunca `toISOString()`. Até a correção (AUD-01), o "hoje" era a data UTC — no Brasil, lançamentos depois das 21h caíam no dia seguinte.
- `repairUtcShiftedHabitDates(data, today, { localDateOf, utcDateOf }, config)` — pura, idempotente, aplicada em `habitUseCases._load()` (persistida no próximo save). Um log tem evidência só se: data futura, `createdAt` ISO UTC válido, data UTC de `createdAt` === data gravada, data local de `createdAt` ≠ data gravada e não futura. Cada dia futuro D é corrigido como unidade: só se **todos** os logs de D têm evidência e apontam para a mesma data local L; aí D → L nos logs, `claimedDate`, `lastCompletedDate`, `completedDates` (deduplicado) e `progressCheckpointDate`. O checkpoint de progresso do dia que recebeu logs sobe para os pacotes já atingidos (teto diário), então nenhum XP de progresso é repago.
- Sem evidência completa nada muda: datas passadas nunca são convertidas (sem conversão em massa). Limitações: ofensiva que subiu duas vezes no mesmo dia local na noite da transição não é recalculada; datas passadas deslocadas continuam no histórico; a data local usa o fuso atual do aparelho; datas de treinos, eventos do calendário e notas (escolhidas pelo usuário ou sem `createdAt`) ficam fora do reparo.

**Regra #21 — XP de sessão uma vez por unidade de trabalho** (`sessionXpLedger.js` / `scheduleGenerator.js`)
- Identidade: o gerador grava `xpKey = "<taskId>#<unitIndex>"` em cada sessão, onde `unitIndex` é a posição da unidade na expansão da tarefa (`expandTaskToUnits`, 0..N−1, N = ceil(horas×60÷duração)). Não depende de datas, horários, prioridade, ordem das tarefas nem das etapas — regenerar mantém a chave de cada unidade. `buildRescheduledSession` copia a sessão, então a reposição herda a chave.
- `planSessionReward(entry, { viaTimer })` — paga a base (XP da etapa) se `!entry.base` e o bônus do Pomodoro se veio do timer e `!entry.pomo`. Botão→timer = base e depois bônus; timer→botão = os dois de uma vez; nada repete.
- `buildLegacyXpLedger(schedule, tasks, completions, mins)` — migração de estados sem `xpAwarded`: a k-ésima sessão cronológica de (tarefa, etapa) = k-ésima unidade daquela etapa na expansão atual. **Exato** quando a definição da tarefa não mudou desde a geração (o `unitPicker` sempre agenda unidades idênticas na ordem do índice); quando mudou, usa o primeiro índice livre (mesma etapa, senão qualquer) — quantidade garantida, identidade **aproximada**, tarefa listada em `approximateTaskIds`. Sessões `done`/`missed` entram como pagas (base e bônus).
- Limitações: apagar e recriar uma tarefa (novo `taskId`) gera unidades novas; mudar a duração da sessão muda N (pago limitado ao maior N já visto); tarefas minúsculas com muitas etapas podem ganhar 1 unidade ao trocar de etapa (mínimo de 1 por etapa no expansor); conclusões anteriores à gamificação contam como pagas; uma sessão antiga paga e depois desmarcada até "pendente", ou concluída num cronograma já substituído antes desta versão, pode pagar mais uma vez (não há registro dela).

**Regra #22 — Gravação explícita e XP só com persistência** (`adapters/driven/*Repository.js` / `storageFailureAlert.js` / `application/useCases/xpCompensation.js`)
- Nenhuma gravação falha em silêncio: `save()` devolve `false` e dispara o aviso central (um por operação).
- `playerUC.addXp/setName/setClass` gravam primeiro e só então aplicam em memória; com `saved:false` nada muda na tela.
- Hábitos (`addAmount`, `claimReward`) e bônus de livro (`addPages`, `setStatus`) gravam o registro e depois o XP (`sched_v2`). Sem o registro gravado, nenhum XP. Se o XP falhar, `compensateFailedXp` regrava o registro anterior (lançamento/resgate/conclusão desfeitos, recompensa continua disponível). Se a compensação também falhar, o resultado traz `inconsistent:true` e um aviso explícito — a operação nunca é anunciada como concluída.
- `bibAddPages` grava o livro antes do hábito Leitura: falha no livro ou no bônus → as páginas também não entram no hábito.
- Limitações: os demais fluxos (tarefas, configurações, calendário, fichas, treinos, resenhas, edição/remoção de livro) só têm o aviso central — a tela pode refletir a mudança em memória até recarregar; se o hábito Leitura falhar **depois** de o livro ser gravado, o progresso do livro fica e as páginas não entram no hábito (com aviso); o diário (`diaryRenderer`) ainda grava sem aviso; com o armazenamento bloqueado ver a pendência do AUD-07.

**Regra #23 — Uma aba grava por vez** (`adapters/driven/tabOwnership.js` / `main.js` `start()`) — infraestrutura, mas protege todas as regras acima
- Causa do AUD-05: o estado principal (`sched_v2`) é lido uma vez por aba e gravado inteiro; uma aba com cópia antiga apagava o XP/nome/conclusões gravados pela outra.
- `start()` aplica o tema (só leitura), pede a trava Web Locks e só então roda `init()` (carregar estado, migração do XP, recuperação da Academia, padrões). Sem a trava: tela "aberto em outra aba", nada é lido para memória nem gravado.
- Ao obter o controle a aba grava seu id em `tf_owner`; `canWrite()` exige controle **e** `tf_owner === id` — recusa callbacks atrasados (o aviso de perda do Web Locks é assíncrono) e abas suspensas retomadas depois.
- "Usar nesta aba" recarrega pedindo a trava com `steal`, espera ~150 ms (deixa terminar uma gravação já em andamento na aba antiga) e só então lê o estado. A aba que perde o controle para o timer e mostra "pausada"; só volta recarregando.
- Fechar/recarregar libera a trava (navegador). Erro no `init()` → `release()`. Uma aba bloqueada não pega a trava sozinha quando ela fica livre (só pelo botão), para recarregar a aba dona nunca a jogar para "bloqueada".
- Sem Web Locks: só a cerca; a aba mais nova vira a dona, as anteriores não gravam; aviso visível de que a proteção é parcial.
- **Limite — não é transação atômica:** o `localStorage` não tem transação entre ler `tf_owner` e gravar. Se outra aba assumir exatamente nesse intervalo (microssegundos), uma gravação ainda entra; numa operação com duas gravações (registro + XP, AUD-06) a segunda e a compensação podem ser recusadas, deixando o registro sem XP. Exige um clique na aba antiga no mesmo instante em que a nova assume; não é reproduzível de forma determinística.

