# CLAUDE.md — adapters/driving/ui/

Renderers e controllers de UI. Cada arquivo exporta uma factory `createXxx({ getState, useCases, ... })` que retorna métodos públicos.

## Regra absoluta
Nenhum renderer chama diretamente use cases de outro renderer. Toda modificação de estado passa pelos use cases injetados. Nenhum handler global (`window.*`) é definido aqui — apenas em `main.js`.

## Padrão de factory
```js
export function createFooRenderer({ getState, useCases: { fooUC }, notifier }) {
  function render() { /* lê getState(), gera innerHTML */ }
  function doAction() { fooUC.action(); render(); }
  return { render, doAction };
}
```

## Arquivos

### wizardController.js
`createWizardController({ getState, useCases: { configUC, taskUC }, notifier, onStepRenderers, taskRenderer, routineRenderer })`
### keyboardActivation.js (AUD-09)
`installKeyboardActivation(document)` — um único ouvinte de `keydown`: Enter/Espaço acionam `click()` em qualquer elemento com `role="button"` que não seja `<button>` nativo (cabeçalho do dia, células do calendário, card/linha de livro, card da meta anual), com `preventDefault()` para o Espaço não rolar a página. O `modalController` mantém `aria-expanded` dos cabeçalhos de dia; `toggleStage` mantém `aria-pressed` das etapas; a célula do calendário tem `aria-label` com a data e `aria-pressed` no dia escolhido.

- `goStep(n, { validate = true })` — sincroniza DOM, valida tarefas ao avançar ("Próximo →"), chama `configUC.setCurrentStep`, mostra painel correto, chama `onStepRenderers[n]()` se definido
- `showWizard(n)` — abre pela navegação (menu) **sem** validar tarefas (AUD-08: Configurações/tema sempre acessíveis; gerar o cronograma valida em `scheduleUC.generate`). `showSchedule()` — alterna para `#sched-view`
- `updateStepIndicator(n)` — atualiza classes `active`/`done` nos `#stp*`

### taskRenderer.js
`createTaskRenderer({ getState, useCases: { taskUC } })`
- `render()` — gera `#task-list` innerHTML com `.task-row` para cada tarefa (inputs editáveis, stage-tags com on/off)
- `syncTasksFromDOM()` — lê todos os `.task-row` e chama `taskUC.setTasks(updated)` — chamado antes de gerar cronograma
- **Sempre `syncTasksFromDOM()` antes de `render()`** (AUD-03): `render()` redesenha a lista a partir do estado salvo, então qualquer redesenho (entrar na etapa 1 via `onStepRenderers[1]` em `main.js`, `addTask`, `removeTask`) lê antes o que está digitado nas linhas atuais. Linhas ausentes no DOM deixam a tarefa como está — nunca apaga.

### routineRenderer.js
`createRoutineRenderer({ getState, useCases: { routineUC }, notifier })`
- `render()` — gera `#routine-list` com blocos de rotina (ícone, nome, horário, day-chips)
- `openForm()`, `closeForm()`, `editBlock(id)` — controla visibilidade de `#routine-form`
- `readForm()` → `{ name, cat, start, end, days[], editId }` — lê campos do formulário
- `toggleDay(btn)` — alterna classe `.sel` no botão de dia clicado

### energyRenderer.js
`createEnergyRenderer({ getState, useCases: { energyUC } })`
- `renderTimeline()` — reconstrói `#energy-timeline` como barra proporcional colorida + chama `renderRows()`
- `renderRows()` — gera `#energy-rows` com inputs de horário e select de nível
- `syncFromDOM()` — lê `.energy-row` do DOM, chama `energyUC.setEnergySlots(updated)`, re-renderiza

### configController.js
`createConfigController({ getState, useCases: { configUC } })`
- `updateSesDur()` — lê sliders `#ses-dur` / `#ses-break`, atualiza labels, chama `configUC.updateConfig`
- `readForm()` → `{ start, exam, sessionMins, breakMins }` — lê todos os campos do step 4

### scheduleRenderer.js
`createScheduleRenderer({ getState, timerDriver, sessionRenderer })`
- `render()` — renderiza stats, legenda, banner de perdidas, day-cards, exam-card, e chama `sessionRenderer.renderFeedback()`
- `buildSessionHTML(session, state)` — usa `timerDriver.getActiveSessionId()` para renderizar estado correto do botão Pomodoro
- Day cards colapsados por padrão exceto hoje e passados

### sessionRenderer.js
`createSessionRenderer({ getState, timerDriver })`
- `renderFeedback()` — seção de análise de desempenho: progresso por matéria, eficiência por energia, insights automáticos
- `updateTimerDisplay(sessionId, remaining)` — atualiza apenas `#tdur-{id}` e `#tbtn-{id}` (chamado a cada segundo pelo `onTick` — sem re-render completo)
- `resetTimerDisplay(sessionId, durMins)` — restaura badge/botão para estado idle após `stopPomodoro()`

### gradeRenderer.js
`createGradeRenderer({ getState, useCases: { gradeUC } })`
- `showView()` — alterna para `#grades-view`, inicializa `#grd-date` com hoje
- `render()` — constrói datalist, select de filtro, cards de resumo por matéria, histórico filtrado
- `submitForm()` — lê `#grd-subject/value/max/date`, chama `gradeUC.addGrade`, limpa campos
- `setFilter(subject)` — muda `#grd-filter` e re-renderiza

### modalController.js
`createModalController()`
- `openModal()`, `closeModal()` — toggle classe `.open` em `#confirm-modal`
- `collapseAll()`, `expandAll()` — adiciona/remove `.collapsed` em todos os `.day-card`
- `toggleDay(header)` — alterna `.collapsed` no `.day-card` pai do header clicado

### classEmblemRenderer.js
`createClassEmblemRenderer({ getState })`
- `render()`: puts the player's class emblem (hand-drawn SVG, 32×32 viewBox) into every `[data-class-emblem="<px>"]` element. Today those are the sidebar logo (28px) and the Cronograma header (30px).
- Look: gold body, dark-brown outline and one detail in the class color. That color and the label come from `PLAYER_CLASSES`, never duplicated. Mago = hat, Guerreiro = sword, Arqueiro = bow. If `hasChosenClass` is false, it shows a neutral shield.
- Accessible: `role="img"` + `aria-label` ("Classe: Mago"). Each call generates unique gradient ids.
- `main.js` calls it on boot and in `window.selectClass`.

### readingViewController.js
`createReadingViewController({ bookUC, habitUC, habitConfig, reviewUC, readingHistoryUC })`
- `render()` — quatro abas (`setTab('estante'|'meta'|'diario'|'resenhas')`): estante (grade/lista, busca/filtro/ordenação, seções por status), Estante da Meta Anual (Regra #14), Diário do Leitor (Regra #15 — só leitura, gráfico de páginas por dia/mês, média, livros concluídos via `readingHistoryUC`) ou visão geral de resenhas da biblioteca inteira
- `openDetail(id)`/`closeDetail()` — painel de detalhe de um livro: capa, avaliação, status, progresso, CRUD de resenhas daquele livro (`openReviewForm`, `saveReview`, `openReviewEdit`, `saveReviewEdit`, `removeReview`, `setReviewSort`)
- CRUD de livro: `saveBook`, `openEditForm`/`saveEdit`, `removeBook`, `reopenBook`
- `setGoalYear(year)`/`openGoalPicker()`/`searchGoalPicker(q)`/`addToGoalShelf(id, year)`/`removeFromGoalShelf(id, year)` — aba Meta Anual; `searchGoalPicker` restaura foco/caret do campo de busca do seletor de livros, mesmo padrão de `setQuery`
- `setQuery`/`setStatusFilter`/`setSortBy`/`setViewMode` — estado da estante; `setQuery` restaura foco/caret do campo de busca após o re-render completo
- `openDailySettings`/`openAnnualEdit` — edição inline das metas diária/anual (card de resumo automático, não a estante curada)

### workoutPlanController.js
`createWorkoutPlanController({ planUC, exerciseUC, sessionVC?, progressVC? })` — Musculação, Etapa 1 (Regras #16/#17)
- Dono do shell de 3 abas (`setTab('fichas'|'treino'|'evolucao')`) — "Treino" delega pra `sessionVC.renderBody()` (Etapa 2) e "Evolução" pra `progressVC.renderBody()` (Etapa 3), cada um só quando injetado; sem o respectivo controller, mostra placeholder. Evita duplicar a marcação das 3 abas em cada controller de área.
- Editor de ficha (criar/editar compartilham o mesmo estado, `_editPlanId` null = criando): `openCreateForm`/`openEditForm(id)`/`cancelEditor`/`saveEditor()` → `{success, reason?}` pro handler notificar o motivo exato de uma recusa (nome vazio, sem exercícios, séries/reps inválidos).
- Edição dos exercícios da ficha é um **rascunho em memória** (`_draftName`/`_draftExercises`) — nada é persistido até `saveEditor()`. `_syncDraftFromDOM()` lê os inputs atuais (séries/reps/carga/unidade por linha) antes de qualquer ação que force um re-render (`moveExercise`, `removeExerciseFromDraft`, `openPicker`), pra nunca perder edição em outra linha.
- `moveExercise(idx, direction)` — reordena só o rascunho em memória; `reorderExercise` do use case só é chamado em contextos futuros (Etapa 2) onde a persistência já existe por série autossalva.
- Seletor de exercício (`openPicker`/`closePicker`/`searchPicker`/`setPickerMuscleGroup`/`togglePickerArchived`): busca + filtro no catálogo (seed + customizados), cadastro manual inline (`openManualExerciseForm`/`saveManualExercise` — grava via `exerciseUC.addExercise` e já seleciona pra ficha), e ações de arquivar/desarquivar/excluir por exercício customizado — exercícios do catálogo seed nunca mostram essas ações (nunca são customizados).
- Layout mobile-first desde a Etapa 1: cartões empilhados (nunca `<table>`), grid de 4 campos por linha de exercício colapsa pra 2 colunas em telas estreitas (`@media max-width:560px`).

### workoutSessionController.js
`createWorkoutSessionController({ sessionUC, planUC, exerciseUC, onChange })` — Musculação, Etapa 2 (Regra #18)
- Não é dono de view/DOM: expõe `renderBody()` (retorna HTML, nunca escreve no DOM) pra `workoutPlanController` embutir na aba "Treino". Toda ação mutante chama `onChange()` (injetado por `main.js` como `() => workoutPlanVC.render()`) em vez de se auto-renderizar — evita acoplamento direto entre os dois controllers.
- Quase sem estado próprio: como cada ação já persiste imediatamente (autosave), a sessão ativa é sempre lida fresca de `sessionUC.getActiveSession()` a cada render — não existe "rascunho em memória" como no editor de fichas. Único estado local é de UI (seletor de "adicionar exercício fora do planejado" aberto/query).
- `finishSession`/`markHabitSynced` são repassados crus pro use case, **sem** chamar `onChange()` — `main.js` orquestra a sincronização com o hábito Academia antes de disparar o render final (evita piscar a tela duas vezes). Ver Regra #18 pra idempotência completa.
- Tela sem sessão ativa mostra fichas disponíveis pra iniciar + "Treino livre" + até 5 sessões finalizadas recentes com opção de reabrir.

### workoutProgressController.js
`createWorkoutProgressController({ progressUC, onChange })` — Musculação, Etapa 3 (Regra #19)
- Mesmo padrão de `workoutSessionController.js`: `renderBody()` retorna HTML, nunca escreve no DOM; toda ação mutante (seleção de exercício, comparação) chama `onChange()`.
- Lista inicial deriva de `progressUC.getExercisesWithHistory()` — mostra badge "arquivado"/"removido do catálogo" quando aplicável, sem esconder o exercício.
- Tela de estatísticas: cartões de última/maior carga (um valor por unidade, nunca combinados), gráfico de barras por unidade (reaproveita `.bib-diary-bars`/`.bib-diary-bar` — mesmo CSS do Diário do Leitor, zero dependência nova), nota explícita quando `stats.hasActiveEdit` é true, histórico recente com datas curtas (`_fmtShortDate`, formato `dd/mm` — **não** o formato longo `_fmtDate`, que estoura a largura fixa de `.bib-diary-entry-date`).
- Seletores de "Comparar sessões" (A/B) só aparecem com ≥2 sessões finalizadas; o resultado sempre passa por `_compareReasonLabel()` quando `comparable:false`, traduzindo o motivo (`incompatible_units`, `no_load_data`, etc.) pro usuário em vez de só esconder a comparação.
