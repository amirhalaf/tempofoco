# CLAUDE.md — domain/

Camada de domínio pura: entidades e serviços de negócio. Zero dependências de DOM, localStorage ou qualquer adapter.

## Regra absoluta
Nenhum arquivo em `domain/` pode importar de `application/` ou `adapters/`. Pode importar apenas de `shared/` e de outros módulos dentro de `domain/`.

## entities/
Factories que criam objetos de domínio com valores padrão e validação:

| Arquivo | Factory | Campos principais |
|---------|---------|-------------------|
| `player.js` | `createPlayer(fields)` | `name, playerClass, level, xp, hasChosenClass` — também exporta `PLAYER_CLASSES` (guerreiro, mago, arqueiro), `getPlayerTitle(player)` e `DEVELOPMENT_PATHS` (O1, Regra #28). `focusPath` é opcional e fica fora de `createPlayer()`. |
| `calendarEvent.js` | `createCalendarEvent(fields)` | Evento do Calendário; `type` é `prova\|trabalho\|entrega\|meta` (tipos genéricos, não fazem parte do sistema acadêmico removido). |
| `book.js` | `createBook(fields)` | `id, title, author, totalPages, pagesRead, status, coverUrl, rating, addedAt, completedAt, xpBonusClaimed` — também exporta `BOOK_STATUSES` (`quero_ler\|reading\|done\|abandonado`). Normaliza livros antigos (v1) com defaults seguros para os campos novos. |
| `review.js` | `createReview(fields)` | `id, bookId, text, page, createdAt, updatedAt` — `page` null = resenha geral; valores inválidos (≤0, decimal) viram `null` na criação. |
| `habitLog.js` | `createHabitLog(fields)` | `id, date, amount, createdAt, sourceBookId` — `sourceBookId` (opcional, default `null`) é informativo (Regra #15), nunca lido por cálculo de XP/ofensiva/checkpoint. |
| `exercise.js` | `createExercise(fields)` | `id, name, muscleGroups[], equipment, isCustom, archived, createdAt` — só exercícios **customizados** passam por aqui; o catálogo padrão (`DEFAULT_EXERCISE_CATALOG`, `shared/constants.js`) é uma constante, nunca normalizada aqui (Regra #16). |
| `workoutPlan.js` | `createWorkoutPlan(fields)` / `normalizePlanExercise(fields)` | `id, name, exercises[], createdAt, updatedAt` — `exercises[]` preserva a ordem exata recebida; cada item é `{ exerciseId, targetSets, targetReps, targetLoad, targetLoadUnit }`, normalizado com defaults seguros SÓ pra proteger contra dado antigo/corrompido do `localStorage` — nunca usado pra validar entrada do usuário (isso é `workoutPlanValidator.js`, Regra #17). |
| `workoutSession.js` | `createWorkoutSession(fields)` / `normalizeSessionEntry(fields)` / `normalizeSet(fields)` | `id, planId, planName, date, startedAt, finishedAt, status, entries[], notes, academiaHabitClaimed, createdAt, updatedAt` — `entries[]` é o snapshot CONGELADO no início da sessão (`exerciseName` + `plannedSets/plannedReps/plannedLoad/plannedLoadUnit`), nunca mais relido da ficha/catálogo depois. `academiaHabitClaimed` é permanente (mesmo papel do `book.xpBonusClaimed`, Regra #12) — ver Regra #18. |

## services/
Serviços de domínio: funções puras que implementam as regras de negócio. Recebem dados, retornam dados. Nunca modificam estado global.

### Serviços de apoio
- `xpCalculator.js` — `xpForNextLevel(level)`, `applyXp(player, amount)`, `calcXpReward(streak, config)` (bônus da missão, sobe com a ofensiva até `xpMax`) e `calcProgressXp(...)` (XP de progresso diário, em pacotes, com teto por dia).
- `backupBuilder.js` (Etapa 3) — `BACKUP_KEYS` (lista fechada das 14 chaves ativas; `xp_ledger_v1` entrou na Etapa 5), `buildBackup(rawByKey, { exportedAt, digest })` e `verifyBackup(text, expected, { digest })`. Puro: recebe o texto bruto de cada chave e devolve o arquivo `{ format: 'tempofoco-backup', version: 1, exportedAt, keys, checksums, missing, excluded, warnings }`. Cada chave vai como texto exato (nada é corrigido), com SHA-256; `sched_v2` vira só `{ player }`, e um `sched_v2` ilegível ou sem jogador fica fora com aviso. `verifyBackup` confere formato, chaves, conteúdo, resumos e a ausência de campos acadêmicos antes do download.
- `playerValidator.js` (Etapa 2c) — `validatePlayer(player)` → `{ valid, issues: [{ field, code, severity, value }] }`. Pura: só detecta, nunca altera, corrige nem grava; recebe `sched_v2.player` como foi lido. Erros: nível/XP que não são inteiros seguros (`numeric_string`, `not_number`, `not_finite`, `not_integer`, `unsafe`), nível < 1, XP negativo, XP ≥ nível × `XP_PER_LEVEL` (`overflow`), nome vazio ou não texto, classe que não é chave própria de `PLAYER_CLASSES` (inclusive `constructor`/`toString`), `hasChosenClass` não booleano, jogador que não é objeto. Campo ausente é só `info` (jogador antigo, usa o padrão de `createPlayer`); campos desconhecidos são ignorados. `focusPath` (O1): ausente não gera nada; valor desconhecido é só `warning` (`unknown_path`) e nunca invalida o jogador. A prévia da migração do XP (Etapa 5) usa a mesma classificação em `xpLedger.proposeMigration`.
- `xpLedger.js` (Etapa 5) — livro-razão de XP, puro (Regra #24): `toTotal`/`fromTotal`/`levelBase`, `xpKeys`, `parseLedger`, `appendEvents`, `assessCopy`, `proposeMigration`, `collectPaidMarkers`.
- `syncMerge.js` (Etapa 8, Regra #27) — `merge3(spec, base, local, remote)`, `isPending`, `isNewer`, `buildOp`, `opFingerprint`, `conflictId`, `canonical`/`same`. `syncSchema.js` — `SYNC_TABLES` (tipo de cada campo, ordem pai → filho, tabelas só de inserção com chave única).
- `storageScope.js` (Etapa 7, Regra #26) — `LOCAL_SCOPE`, `DEVICE_KEYS`, `isValidAccountId`, `accountPrefix`, `scopedKey(scope, key)`, `classifyKey`, `resolveScope(auth)`.
- `habitStreakCalculator.js` — `buildDefaultHabitData()`, `calcTodayAmount(logs, today)`, `checkStreakReset(data, today)`, `buildWeekHistory(completedDates, today)`, `sessionHabitDate`, `consecutiveRunEndingAt` e, na Etapa 6 (Regra #25), `shiftDate`, `isCalendarDate`, `evidencedDays`, `longestRun`, `deriveStreak`, `applyDerivedStreak`.

### Regras removidas
A numeração é estável: o código cita as regras pelo número, então nenhuma é renumerada nem reaproveitada. Estas pertenciam ao sistema acadêmico, removido do app; os módulos delas não existem mais.

| # | Tratava de | Estado |
|---|------------|--------|
| 1 | Urgência de tarefas | Removida |
| 2 | Expansão de tarefas em sessões | Removida |
| 3 | Horários livres na rotina | Removida |
| 4 | Sessões por dia | Removida |
| 5 | Alocação por energia | Removida |
| 6 | Data de início da tarefa | Removida |
| 7 | Ciclo de estado da sessão de estudo | Removida |
| 8 | Reagendamento | Removida |
| 9 | Classificação de notas | Removida |
| 10 | Timer Pomodoro | Removida |
| 21 | XP de sessão por unidade de trabalho | Removida; o campo `xpAwarded` pode continuar em `sched_v2` antigos |

Os dados dessas funções continuam guardados em `sched_v2`, sem leitura nem limpeza (ver a Regra #11).

### Regras de negócio implementadas

**Regra #11 — Estado principal e anti-colisão de IDs** (`adapters/driven/localStorageRepository.js` / `shared/utils.js`) — infraestrutura
- `sched_v2` guarda o jogador e os campos antigos do sistema acadêmico. Nunca é apagada nem limpa: `init()` carrega tudo em `_state` e cada gravação devolve os campos antigos como estavam.
- **Etapa 4:** registros novos recebem UUID v4 (`newId()`, `shared/utils.js`); os ids antigos (`"57"`, `"mh1a2b3"`, `seed-*`, `sem-id-*`) ficam exatamente como estão, sem migração. Toda comparação de id é por igualdade de texto, então os formatos convivem na mesma coleção. O contador abaixo não gera mais ids de registro e continua por compatibilidade.
- Ao carregar, `setUidFloor(state)` eleva o contador de `uid()` acima dos IDs de `sched_v2`, inclusive os antigos; `main.js` faz o mesmo com `raiseUidFloor` para as demais chaves.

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
- Autosave: cada `addSet`/`updateSet`/`removeSet` já persiste imediatamente — nenhum mecanismo de "rascunho em memória" existe aqui (diferente do editor de fichas); a aba Treino sempre lê `getActiveSession()` fresco, então fechar/reabrir o navegador no meio do treino não perde nada.
- **Idempotência do hábito Academia**: `academiaHabitClaimed` (campo da sessão, permanente, nunca resetado por `reopenSession`) só é marcado `true` por `markHabitSynced()`, chamado em `main.js` **depois** que `academiaUC.claimReward()` retornou normalmente (sucesso OU `success:false` por meta do dia já cumprida) — nunca se `claimReward()` lançar uma exceção inesperada. Isso evita afirmar que a sincronização terminou sem verificar o que de fato aconteceu; uma sessão cujo `claimReward()` lançou continua elegível (reabrir + finalizar tenta de novo). `finishSession()` só calcula `needsHabitSync = !academiaHabitClaimed`, nunca marca a flag sozinho. **AUD-06:** retornar normalmente com `saved:false` (o navegador recusou a gravação do hábito/XP) **não** conta como sincronizado — a sessão continua pendente e a recuperação do boot tenta de novo, em vez de perder a recompensa.
- O hábito "academia" é modo booleano (`HABIT_CONFIGS.academia.mode === 'boolean'`) — `claimReward()` sozinho não concede nada sem a meta diária satisfeita antes; `main.js` (`_claimAcademiaForSession`) replica o mesmo pré-passo de `window.habitClaim` (`addAmount(1)` só se ainda não cumprida hoje) antes de chamar `claimReward()`.
- **Dia da sessão (Etapa 2b, AUD-17):** a Academia vale para o dia da sessão (`session.date`), não para o dia em que a recompensa é processada. `_claimAcademiaForSession(session)` usa `sessionHabitDate()` (`habitStreakCalculator.js`): data real `YYYY-MM-DD` que não está no futuro; ausente, inválida ou futura → hoje. Treino de hoje segue `addAmount` + `claimReward`; de um dia passado (recuperação no boot, ou treino que virou a meia-noite) vai por `habitUC.claimForDate(date)`. Duas sessões no mesmo dia creditam uma vez.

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

**Regra #28 — Caminho de desenvolvimento (Onboarding RPG, O1–O5)** (`entities/player.js` / `services/focusPath.js` / `application/useCases/playerUseCases.js` / `adapters/driving/ui/onboardingRenderer.js`, `pathSettingsRenderer.js`, `pathPersonalizer.js`)
- **Os três caminhos** (`DEVELOPMENT_PATHS`, congelado; cada um com `label`, `icon`, `description`, `suggestedClass` e `priorities`):

  | id | Caminho | Classe sugerida | `priorities` (ids de tela do `navTo` e de hábito do `HABIT_CONFIGS`) |
  |---|---|---|---|
  | `saude` | ❤️ Saúde | Guerreiro | `musculacao`, `saude`, `water`, `academia`, `creatina` |
  | `inteligencia` | 📘 Inteligência | Mago | `biblioteca`, `leitura` |
  | `equilibrio` | ⚖️ Equilíbrio | Arqueiro | nenhuma (ordem atual) |
- **Caminho × classe:** a classe é a identidade do personagem (ícone, cor, títulos, emblema); o caminho é só o que aparece primeiro. São independentes: a sugestão de classe é só uma sugestão (qualquer classe pode ser escolhida), trocar a classe mantém o caminho e trocar o caminho mantém a classe. Nenhum dos dois mexe em XP, níveis, recompensas, títulos, hábitos ou livro-razão.
- **Armazenamento:** campo opcional `sched_v2.player.focusPath` (nenhuma chave nova; entra no backup junto com o player). Ausente = "não escolhido". Só é gravado por uma escolha (`playerUC.setPath` em Configurações, `playerUC.completeOnboarding` no onboarding, que grava caminho e classe numa única gravação); `createPlayer()` não o inventa. Valor inválido no armazenamento → `resolveFocusPath` devolve `null` (tratado como sem caminho) e `validatePlayer` só dá `warning`/`unknown_path`, nunca deixa o player inválido. Gravar primeiro, aplicar depois (Regra #22): falha → aviso central e nada muda na tela.
- **Jogador novo** (`hasChosenClass` false): onboarding obrigatório no primeiro acesso — introdução → caminho → classe (com a sugerida destacada). Sem fechar; Esc e clique fora não fazem nada. Não pergunta o nome. Se a gravação falhar, o modal fecha (não prende) e volta no próximo carregamento.
- **Jogador antigo** (com classe, sem caminho): nunca vê o onboarding e não é obrigado a escolher; nada é gravado automaticamente. O Início mostra um convite discreto e opcional que leva a Configurações; ele some depois da escolha.
- **Configurações** ("🧭 Caminho de desenvolvimento"): troca livre e sem custo a qualquer momento; o atual fica com `aria-pressed="true"` e o selo "✓ Atual".
- **Personalização (só visual):** `orderByPath(items, path, keyOf)` sobe as prioridades na ordem do caminho e mantém o resto na ordem original (estável); nunca tira, repete nem acrescenta itens; caminho ausente/inválido ou Equilíbrio → ordem original. Aplicada a: cartões de navegação do Início, cartões de hábito da lateral do Início (Água/Leitura; o cartão do jogador fica antes) e missões diárias (dentro de cada seção). Os priorizados ganham a etiqueta "🧭 Seu caminho". A reordenação é feita no DOM (não com `order` do CSS), para o Tab e o leitor de tela seguirem a ordem da tela. Nada some, nada é bloqueado e nenhum hábito liga ou desliga: hábito desligado continua desligado e fora das missões, como antes. O Início mostra o selo do caminho ("❤️ Caminho da Saúde" + Trocar).
- `isDevelopmentPath(v)` aceita só chaves próprias (nunca `constructor`, `__proto__`…); `resolveFocusPath(player)` → id válido ou `null`.
- Testes: `tests/domain.test.js` (bloco O1), `tests/e2e/onboarding.e2e.mjs`, `path-settings.e2e.mjs`, `path-personalization.e2e.mjs` e o roteiro `presentation.e2e.mjs`.

**Registro manual de água e leitura (F4)** (`manualAmountValidator.js`)
- `validateManualAmount(raw, { max, unit, badInput })` → `{ ok:true, value }` ou `{ ok:false, reason, message }`. Motivos: `empty`, `format`, `decimal`, `min` (zero ou negativo), `max`.
- Decimal é recusado, nunca truncado (`"2.5"` e `"2,5"` não viram 2 nem 25).
- Tetos por registro em `HABIT_CONFIGS` (`manualMax`/`manualUnit`): água 5.000 ml, leitura 2.000 páginas (campo do Início e do livro na Biblioteca). Os botões de valor pronto não passam por aqui.
- Em `main.js` (`_readManualAmount`): recusa → aviso de erro, `aria-invalid`, nada gravado nem redesenhado, o valor digitado fica no campo. Testes: `tests/e2e/manual-limits.e2e.mjs`.

**Regra #25 — Ofensiva calculada a partir dos dias concluídos (Etapa 6, D4)** (`domain/services/habitStreakCalculator.js` / `application/useCases/habitUseCases.js`)
- **Fonte de verdade:** `completedDates` de cada hábito (o registro de cada resgate: `claimReward` grava hoje, `claimForDate` grava o dia da sessão da Academia). Contam só datas com evidência (`evidencedDays`): data de calendário real `YYYY-MM-DD`, até hoje; repetidas contam uma vez; futuras e inválidas ficam fora. Nunca se inventa um dia concluído.
- **Fórmula** (`deriveStreak(data, today)`, pura; `today` = `fmtD` local, Regra #20):
  - `computedStreak` = dias seguidos terminando no último dia concluído, se ele for hoje ou ontem; senão 0.
  - `computedBest` = maior sequência de dias seguidos no histórico.
  - `floorStreak` = `streak` gravado com a regra de zerar de sempre (`checkStreakReset`: zera se `lastCompletedDate` é anterior a ontem).
  - `streak = max(computedStreak, floorStreak)`; `bestStreak = max(bestStreak gravado, computedBest, streak)`.
  - Valor gravado que não é inteiro seguro ≥ 0 vale 0. `diverged` aponta onde gravado e calculado diferem.
- **Piso histórico:** dado antigo cujo contador é maior que os dias registrados (`completedDates` incompleto) continua mostrando o contador; o recorde nunca cai. Quando os dias registrados mostram mais que o contador, prevalece o maior.
- **Calendário sem fuso:** `shiftDate` soma dias pela data (UTC dos componentes), então virada de mês/ano, 29/02, dias de 23h/25h e meia-noite inexistente no horário de verão não pulam nem repetem dia. `consecutiveRunEndingAt` e o "ontem" de `checkStreakReset`/`claimForDate` passaram a usá-la.
- **Onde vale:** `habitUseCases._load()` aplica `applyDerivedStreak` no lugar do `checkStreakReset`: toda tela que lê `getData().streak/bestStreak` mostra o derivado. Só em memória — vai para o disco na próxima gravação do hábito (como o zerar sempre foi), e só pode manter ou aumentar os valores gravados. `getData().streakAudit` traz o resultado completo de `deriveStreak` (só leitura, nunca gravado).
- **Resgate:** `claimReward` continua com `ofensiva + 1` sobre a ofensiva derivada e o mesmo `calcXpReward` (regra de XP e livro-razão inalterados). Se hoje já estiver em `completedDates` sem o resgate gravado (dado inconsistente), o dia não conta duas vezes nem é repetido na lista.
- **Compatibilidade:** para dados consistentes (gerados pelo resgate de sempre) o derivado é idêntico ao gravado — testado em 300 históricos simulados, dia a dia, e nas fixtures. O bônus da missão só muda se o dado estiver divergente com evidência de mais dias, porque a ofensiva maior prevalece.

**Regra #26 — Espaços de nomes do armazenamento (Etapa 7)** (`domain/services/storageScope.js` / `adapters/driven/authSession.js` / `main.js`) — infraestrutura
- **Escopos:** cada página usa um, fixo do boot até recarregar. `local` — sem conta, as chaves de sempre (`sched_v2`, `biblioteca_v1`...), sem autenticação e sem rede; é o único modo do app publicado nesta etapa. `account` — toda chave de dados vira `acct:<accountId>:<chave>`. `blocked` — havia sessão, mas ilegível: `scopedKey` lança para toda chave, nada é lido nem gravado e o app não abre (tela "Não foi possível abrir a conta", sem "Usar nesta aba"); nunca cai no modo local.
- **Chaves do aparelho** (`DEVICE_KEYS`: `tf_owner`, `theme`) valem para todos os escopos e nunca têm prefixo (tema por aparelho é a proposta da D8, pendente).
- **Id de conta:** `[A-Za-z0-9_-]{1,64}` (cobre o UUID do Supabase). Sem `:`, então `acct:<id>:` nunca é ambíguo: uma conta nunca alcança a chave de outra nem uma chave local. `scopedKey` valida o escopo inteiro antes de resolver qualquer chave.
- **Sessão:** `resolveScope(auth)` — sem provedor ou sessão `null` → `local`; `{ accountId }` válido → `account`; qualquer outra coisa ou provedor com erro → `blocked` (`reason`: `shape`, `account_id`, `provider`). Nesta etapa não há autenticação: o modo conta só liga com um provedor injetado antes do boot em `globalThis.__TEMPOFOCO_TEST_AUTH__` (testes). A Etapa 10 troca isso pelo Supabase.
- **Troca de sessão:** entrar, sair ou trocar de conta fecha as gravações do escopo atual e recarrega a página — nada em memória (estado, telas, formulários) passa de um escopo para outro. A mesma sessão informada de novo (renovação) não recarrega.
- **Sem migração e sem exclusão:** uma conta nova começa vazia; nada é copiado do modo local nem entre contas, e as chaves antigas ficam intactas. Sair **não apaga** a cópia local da conta: a D7 (manter ou apagar ao sair) continua pendente e será decidida antes da Etapa 13.
- **Onde vale:** os 9 repositórios e as Anotações recebem `keyFor` (padrão: a chave de sempre) e resolvem a chave a cada acesso, dentro do `try`; o retrato do backup e o `sched_v2` lido pela prévia do XP também passam por `keyFor`. Numa conta, o backup tem o mesmo formato, com os dados dela. `<html data-storage-scope>` mostra o escopo.

**Regra #27 — Motor de mesclagem e fila de envio (Etapa 8)** (`domain/services/syncMerge.js` / `syncSchema.js` / `application/useCases/syncUseCases.js` / `adapters/driven/indexedDbSyncStore.js`) — ainda não ligado ao app (Etapa 11)
- **Linha:** local `{ id, deleted, fields }` (o que o aparelho mostra; exclusão sempre lógica); base e remota `{ id, version, deleted, fields }`. `version` é só do servidor (sobe a cada alteração aceita); relógio de aparelho nunca decide nada. `isNewer`: versão igual ou menor que a conhecida é ignorada (respostas fora de ordem, recebimento repetido).
- **Mesclagem de 3 vias, campo a campo** (`merge3`): só um lado mudou → vale; os dois iguais → esse; os dois diferentes → **escalar (D20):** a edição local pendente prevalece e o valor do outro aparelho vai para os conflitos (`kind:'scalar'`); **texto livre (D15):** idem, com a cópia integral do outro texto (`text_copy`); **coleção com ids** (séries do treino): união pelos ids, item a item; item removido de um lado e editado do outro sai, com `item_deleted` guardando o conteúdo. Array sem ids (ordem da ficha) é escalar.
- **Exclusão × edição (D16):** `deleted` é mesclado à parte dos campos, então editar nunca desfaz uma exclusão; os campos continuam mesclados dentro da linha excluída (recuperável) e `deleted_edit` registra quem editou o quê.
- **Tabelas** (`SYNC_TABLES`): `row` (editáveis) e `append` (logs de hábito, eventos de XP: só criação, se somam; `uniqueKey` faz o servidor recusar a mesma chave com outro id — o XP não é pago duas vezes entre aparelhos; o aparelho que perdeu descarta a sua e registra um ajuste visível). A ordem da lista é a ordem de envio (pai antes de filho).
- **Fila (outbox):** uma operação por linha `{ key, op_id, table, row_id, base_version, deleted, fields, fingerprint, created_at, attempts, status:'pending'|'failed', error }`, sempre derivada de `local ≠ base` (`rebuildOutbox`): aba fechada nunca perde uma alteração. Mesmo conteúdo mantém o mesmo `op_id` (reenvio idempotente; o servidor devolve a resposta original). Só sai da fila com resposta do servidor: aplicado/já aplicado (vira base), conflito (mescla e refaz a operação sobre a versão nova), chave repetida (ajuste). Sem rede nada sai. Erro transitório (inclusive filho cujo pai ainda está na fila) volta a tentar; permanente fica `failed`, visível em `getStatus()`, até o usuário corrigir ou pedir `retryFailed`. Resposta sobre outra linha é inválida (`bad_response`), nunca vira base.
- **Recebimento:** dado recebido sem edição pendente vira local e base ao mesmo tempo (nunca é reenfileirado); com edição pendente, mescla. **Ordem de gravação:** conflito → linha local → base. Interromper entre quaisquer duas só faz a mesclagem ser refeita (o id do conflito não duplica); nunca transforma o dado remoto em "edição local" revertida nem perde o lado que não prevaleceu.
- **Testes:** 10.000 casos aleatórios com dois aparelhos, servidor falso, falhas de rede, respostas perdidas e abas fechadas: convergência, Requisito 6 (pendente nunca substituído sem conflito, conferido contra o histórico do servidor), nenhum `op_id` aplicado duas vezes, nenhuma chave de XP repetida.

**Regra #20 — Datas locais e reparo de datas UTC antigas** (`shared/utils.js` `fmtD` / `habitDateRepair.js`)
- `fmtD(date)` devolve a data **local** do aparelho (componentes `getFullYear/getMonth/getDate`), nunca `toISOString()`. Até a correção (AUD-01), o "hoje" era a data UTC — no Brasil, lançamentos depois das 21h caíam no dia seguinte.
- `repairUtcShiftedHabitDates(data, today, { localDateOf, utcDateOf }, config)` — pura, idempotente, aplicada em `habitUseCases._load()` (persistida no próximo save). Um log tem evidência só se: data futura, `createdAt` ISO UTC válido, data UTC de `createdAt` === data gravada, data local de `createdAt` ≠ data gravada e não futura. Cada dia futuro D é corrigido como unidade: só se **todos** os logs de D têm evidência e apontam para a mesma data local L; aí D → L nos logs, `claimedDate`, `lastCompletedDate`, `completedDates` (deduplicado) e `progressCheckpointDate`. O checkpoint de progresso do dia que recebeu logs sobe para os pacotes já atingidos (teto diário), então nenhum XP de progresso é repago.
- Sem evidência completa nada muda: datas passadas nunca são convertidas (sem conversão em massa). Limitações: ofensiva que subiu duas vezes no mesmo dia local na noite da transição não é recalculada; datas passadas deslocadas continuam no histórico; a data local usa o fuso atual do aparelho; datas de treinos e eventos do calendário (escolhidas pelo usuário ou sem `createdAt`) ficam fora do reparo.

**Regra #22 — Gravação explícita e XP só com persistência** (`adapters/driven/*Repository.js` / `storageFailureAlert.js` / `application/useCases/xpCompensation.js`)
- Nenhuma gravação falha em silêncio: `save()` devolve `false` e dispara o aviso central (um por operação).
- `playerUC.addXp/setName/setClass/setPath/completeOnboarding` gravam primeiro e só então aplicam em memória; com `saved:false` nada muda na tela. Com o livro-razão ativo (Regra #24), `addXp` grava o livro-razão e depois a cópia em `sched_v2`.
- Hábitos (`addAmount`, `claimReward`) e bônus de livro (`addPages`, `setStatus`) gravam o registro e depois o XP (`sched_v2`). Sem o registro gravado, nenhum XP. Se o XP falhar, `compensateFailedXp` regrava o registro anterior (lançamento/resgate/conclusão desfeitos, recompensa continua disponível). Se a compensação também falhar, o resultado traz `inconsistent:true` e um aviso explícito — a operação nunca é anunciada como concluída.
- `bibAddPages` grava o livro antes do hábito Leitura: falha no livro ou no bônus → as páginas também não entram no hábito.
- Limitações: os demais fluxos (ligar/desligar hábito, calendário, fichas, treinos, resenhas, edição/remoção de livro) só têm o aviso central — a tela pode refletir a mudança em memória até recarregar; se o hábito Leitura falhar **depois** de o livro ser gravado, o progresso do livro fica e as páginas não entram no hábito (com aviso); as Anotações (`diaryRenderer`) ainda gravam sem aviso; com o armazenamento bloqueado o app abre e avisa, mas as operações baseadas em repositório (hábitos, livros, resenhas, treinos) não funcionam nem durante a sessão (pendência do AUD-07).

**Regra #24 — Livro-razão de XP (Etapa 5)** (`domain/services/xpLedger.js` / `application/useCases/xpLedgerUseCases.js` / `adapters/driving/ui/xpMigrationRenderer.js`)
- **Conversão:** `N = XP_PER_LEVEL`, `B(L) = N·L(L−1)/2`; total `T = B(L) + xp` para estado válido (`L` inteiro seguro ≥ 1, `0 ≤ xp < N·L`); `fromTotal` volta ao único `(L, xp)` com inteiros. Somar ganhos ao total dá o mesmo que o laço de `applyXp`, em qualquer ordem.
- **Documento `xp_ledger_v1`:** `{ format: 'tempofoco-xp-ledger', version: 1, createdAt, events[], migrations[] }`. Evento: `{ id (UUID), key, amount (inteiro), source, createdAt, date?, ref? }`. `source`: `migration` (total do jogador na migração, chave `migration:initial`), `reconcile` (ajuste confirmado, chave `reconcile:<uuid>`, único que pode ser negativo), `marker` (valor 0), `habit_progress`, `habit_claim`, `book_completion`, `unkeyed` (`addXp` sem eventos, chave `xp:<uuid>` — só fora do app). `parseLedger` recusa o documento inteiro se algo estiver fora do formato (inclusive chave repetida ou total negativo).
- **Chaves:** `habit:<id>:progress:<data>:<pacote>` (um evento por pacote cruzado no dia), `habit:<id>:claim:<data>` (resgate da missão; a Academia de dia passado usa a data da sessão), `book:<id>:completion` (permanente). `appendEvents` ignora chave já registrada (ou repetida no mesmo lote): a recompensa não paga de novo, `addXp` devolve `duplicate:true` com `gained` só do que entrou, e o aviso diz que o XP já tinha sido recebido.
- **Sem nada a migrar (F5, opção A):** perfil novo, ou jogador em nível 1 com 0 XP, sem campo a corrigir e sem recompensa já paga (nenhum marcador) → o livro-razão nasce no boot, sem prévia nem aviso: evento `migration:initial` com valor 0 e registro em `migrations[]` com `auto:true`. Só `xp_ledger_v1` é gravado; `sched_v2` fica byte a byte igual (ou continua ausente). Qualquer XP, nível acima de 1, dado a corrigir ou marcador → prévia e confirmação, como sempre. Se a gravação for recusada, fica `pending` (modo antigo) e a decisão se repete no próximo boot.
- **Modos:** `pending` (sem livro-razão com algo a migrar, ou cópia alterada por fora) — o XP segue o caminho antigo, direto em `sched_v2.player`; `active` — o XP vem do livro-razão; `blocked` — livro-razão ou `sched_v2` ilegível: nada é migrado nem regravado, e o XP segue o caminho antigo.
- **Prévia (D14), só leitura:** `proposeMigration(sched_v2.player)` mostra atual × proposto e cada mudança. Nível válido fica; XP negativo vira 0 (o jogador ganha a diferença); XP positivo ≥ `N·L` é convertido pelo total `B(L) + xp`, como num ganho normal (nível 3 com 450 XP → nível 4 com 150 XP; total 750 preservado, sem perda; o nível que sobe é mostrado e confirmado); XP acima do limite que não cabe num inteiro seguro vira 0; XP não inteiro vira 0; nível inválido (< 1, fracionário, texto não numérico, nulo, não finito, inseguro) vira 1 com 0 XP; texto numérico ("7") vira número. Campo ausente usa o padrão de `createPlayer` (o que o app já mostra) e não pede marcação; qualquer outra mudança exige marcar "Li as mudanças" antes de confirmar. A prévia também lista os **marcadores** (valor 0) de recompensas já pagas antes do livro-razão — dias concluídos de cada hábito, pacotes do dia do checkpoint, livros com `xpBonusClaimed` — que impedem pagar de novo o que já está no total migrado.
- **Confirmação:** amarrada à prévia mostrada (`fingerprint`): se o jogador, o livro-razão ou os marcadores mudaram, é recusada e a prévia é refeita. Grava o livro-razão com o registro da migração (`migrations[]`: `kind`, `choice`, `at`, `original` = cópia exata de `sched_v2.player`, `shown`, `ledgerBefore`, `result`, `delta`, `changes`, `markers`, `acknowledged`) e só regrava `sched_v2` se nível/XP mudarem (dado válido: `sched_v2` intacto). Nada do sistema acadêmico entra no livro-razão.
- **Cópia em `sched_v2.player`:** gravada depois de cada evento, para a versão anterior do app abrir os mesmos dados. No boot, `assessCopy`: igual → ativo; num total pelo qual o livro-razão já passou desde o último `migration`/`reconcile` (gravação da cópia falhou) → corrigida a partir do livro-razão; qualquer outro valor (XP ganho numa versão anterior, edição manual) → `pending`/`reconcile`: a prévia mostra livro-razão × gravado e o usuário escolhe "usar o gravado" (evento `reconcile` com a diferença) ou "manter o livro-razão" (regrava a cópia; o valor descartado fica no registro). Nunca sobrescreve sem confirmação.
- **Ordem e falhas (Regra #22):** registro (hábito/livro) → livro-razão → cópia. Livro-razão recusado → `saved:false`, o chamador desfaz o registro (`compensateFailedXp`). Cópia recusada → o livro-razão volta ao anterior e o registro é desfeito; se nem essa volta gravar, o evento fica no livro-razão (fonte de verdade), um aviso explica, a cópia é corrigida no próximo boot e refazer a ação não paga de novo (mesma chave). Na migração: livro-razão recusado → nada muda; cópia recusada → o livro-razão recém-criado é removido (ou volta ao anterior); se isso falhar, o boot seguinte cai em `reconcile` com a mesma proposta (diferença 0), sem perda.
- **Limites:** uma cópia alterada por fora que coincida exatamente com um total anterior do livro-razão é tratada como atrasada e corrigida; pacotes de progresso de dias anteriores ao checkpoint não recebem marcador (só se paga progresso do dia de hoje).

**Regra #23 — Uma aba grava por vez** (`adapters/driven/tabOwnership.js` / `main.js` `start()`) — infraestrutura, mas protege todas as regras acima
- Causa do AUD-05: o estado principal (`sched_v2`) é lido uma vez por aba e gravado inteiro; uma aba com cópia antiga apagava o XP e o nome gravados pela outra.
- `start()` aplica o tema (só leitura), pede a trava Web Locks e só então roda `init()` (carregar estado, recuperação da Academia). Sem a trava: tela "aberto em outra aba", nada é lido para memória nem gravado.
- Ao obter o controle a aba grava seu id em `tf_owner`; `canWrite()` exige controle **e** `tf_owner === id` — recusa callbacks atrasados (o aviso de perda do Web Locks é assíncrono) e abas suspensas retomadas depois.
- "Usar nesta aba" recarrega pedindo a trava com `steal`, espera ~150 ms (deixa terminar uma gravação já em andamento na aba antiga) e só então lê o estado. A aba que perde o controle mostra "pausada"; só volta recarregando.
- Fechar/recarregar libera a trava (navegador). Erro no `init()` → `release()`. Uma aba bloqueada não pega a trava sozinha quando ela fica livre (só pelo botão), para recarregar a aba dona nunca a jogar para "bloqueada".
- Sem Web Locks: só a cerca; a aba mais nova vira a dona, as anteriores não gravam; aviso visível de que a proteção é parcial.
- **Limite — não é transação atômica:** o `localStorage` não tem transação entre ler `tf_owner` e gravar. Se outra aba assumir exatamente nesse intervalo (microssegundos), uma gravação ainda entra; numa operação com duas gravações (registro + XP, AUD-06) a segunda e a compensação podem ser recusadas, deixando o registro sem XP. Exige um clique na aba antiga no mesmo instante em que a nova assume; não é reproduzível de forma determinística.

