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

### keyboardActivation.js (AUD-09)
`installKeyboardActivation(document)` — um único ouvinte de `keydown`: Enter/Espaço acionam `click()` em qualquer elemento com `role="button"` que não seja `<button>` nativo (células do calendário, card/linha de livro, card da meta anual), com `preventDefault()` para o Espaço não rolar a página. A célula do calendário tem `aria-label` com a data e `aria-pressed` no dia escolhido.

### sidebarController.js
`createSidebarController()` → `{ setActive, toggle, close }`
- `setActive(view)` — marca o item do menu com `.active` e `aria-current="page"`. Toda tela tem item próprio no menu.

### playerRenderer.js
`createPlayerRenderer({ getState, useCases: { playerUC }, onNameChange })` → `{ render, showXpFeedback }`
- Desenha `#player-card` no Início (classe, nível, barra de XP) e a edição do nome no próprio cartão.
- `onNameChange` (F3): chamado depois de salvar um nome novo. `main.js` o liga a `_renderInicioGreeting`, então a saudação muda na hora. Testes: `tests/e2e/player-name.e2e.mjs`.

### waterRenderer.js
`createWaterRenderer({ habitUC, config, containerId })` → `{ render, openSettings, closeSettings }`
- Cartão da Água, usado no Início e na Saúde. Os dois ficam no DOM ao mesmo tempo, então cada um tem o próprio campo de valor (`${containerId}-custom-amt`). O formulário de ajustes também tem ids por cartão (`${containerId}-goal`, `-enabled`), lidos por `settingsInputs()`; trocar de tela o fecha (`resetSettings`). Metas prontas em `goalPresets.js` (também usado na meta anual da Biblioteca); limites em `HABIT_CONFIGS.water`/`ANNUAL_BOOK_GOAL`, validados por `domain/services/goalValidator.js`.

### leituraRenderer.js
`createLeituraRenderer({ habitUC, config, bookUC, containerId })` → `{ render }`
- Cartão compacto do hábito Leitura no Início: livro atual e progresso diário. Páginas só com livro em leitura (vão para o livro atual, pelo `bibAddPages`); sem livro, só a opção de adicionar um.

### habitRenderer.js
`createHabitRenderer({ habitUC, config, containerId })` → `{ render }`
- Cartão genérico de hábito (Academia no Treino, Creatina na Saúde), adaptado a `config.mode` (`boolean` ou `amount`).

### missionsRenderer.js
`createMissionsRenderer({ habitSources, annualSources, isPriority? })` → `{ render, showView }`
- Tela de Missões: missões diárias de hábito (com resgate) e metas anuais (sem resgate).
- O4: a ordem de `habitSources` é a ordem dentro de cada seção (`main.js` entrega já ordenada com `orderByPath`). `isPriority(habitId)` marca a missão com `.msn-card--path` e a etiqueta "🧭 Seu caminho". Cada cartão diário tem `data-habit`.

### diaryRenderer.js
`createDiaryRenderer({ canWrite })` → `{ render, addEntry, deleteEntry, startEdit, saveEdit }`
- Tela de Anotações: desenha `#notes-card` dentro de `#notes-view`. Grava direto em `diary_v1` (no escopo da página: `createDiaryRenderer({ canWrite, keyFor })`, Etapa 7) (até 100 entradas), passando por `canWrite()`; descarta entradas corrompidas ao carregar. Uma falha de gravação ainda não gera aviso (Regra #22). **Sem cópia em memória (Etapa 2a):** relê o armazenamento no início de cada desenho e de cada alteração, então nunca grava uma lista antiga por cima do que outro escritor gravou; salvar a edição de um item excluído por fora não o ressuscita, e o texto digitado vira item novo. Item antigo sem id ganha `legacyIdFor()` (`shared/utils.js`): um id derivado do conteúdo gravado, nunca da posição, então inserir, remover ou reordenar outros itens não o desloca; ele é gravado na próxima gravação da lista.

### calendarViewController.js
`createCalendarViewController({ repository, onMutation, habitSources, daySummaryFn })`
- Tela de Calendário: grade do mês, painel do dia e formulário de eventos (`selectDay`, `openAdd`, `openEdit`, `saveForm`, `deleteEvent`). **Sem cópia em memória (Etapa 2a):** relê o armazenamento no início de cada desenho e de cada alteração, então nunca grava uma lista antiga por cima do que outro escritor gravou; salvar a edição de um item excluído por fora não o ressuscita, e o texto digitado vira item novo. Item antigo sem id ganha `legacyIdFor()` (`shared/utils.js`): um id derivado do conteúdo gravado, nunca da posição, então inserir, remover ou reordenar outros itens não o desloca; ele é gravado na próxima gravação da lista.

### xpMigrationRenderer.js (Etapa 5)
`createXpMigrationRenderer({ ledgerUC, notifier, onChanged })` → `{ renderBox, renderBanner, open, cancel, setAck, confirm }`
- `renderBox()` desenha `#xpmig-box` em Configurações: situação do livro-razão (`data-xpmig-status` = `pending`/`active`/`blocked`) e, depois de `open()` ("Revisar migração"), a prévia: tabela atual × proposto (na reconciliação, livro-razão × gravado × proposto), cada mudança em linguagem do usuário (`li[data-code]`), diferença de total, marcadores, cópia do original, link para o backup, marcação obrigatória quando há mudança (`#xpmig-ack` habilita os botões) e Confirmar/Cancelar. Todo valor gravado passa por `esc()`.
- `renderBanner()` mostra `#inicio-xpmig-banner` no Início enquanto houver algo pendente; "Revisar" chama `window.xpMigReview` (vai para Configurações já com a prévia aberta).
- `confirm(choice)`: prévia desatualizada → aviso e prévia refeita; falha de gravação → a prévia continua aberta (o aviso central já apareceu).

### backupExporter.js (Etapa 3)
`createBackupExporter({ readSnapshot, notifier, now?, digest?, download? })` → `{ exportBackup }`. Lê as chaves ativas, monta o backup (`backupBuilder.js`), confere o arquivo gerado e só então baixa por um Blob local. Falha de leitura, de Web Crypto, de verificação ou de download avisa e não baixa nada; dois cliques seguidos geram um arquivo só.

### accountRenderer.js (Etapa 10)
`createAccountRenderer({ auth, notifier, onScopeChange, onRecovered? })` → `{ render, show, submit, signOut, startRecovery, setMessage }`. Seção `#config-account` ("🔐 Conta (beta)") em Configurações, desenhada só com `?conta=1`. Telas `login`/`signup`/`forgot`/`sent`/`recovery`, conectado e sessão expirada; `auth` null = contas indisponíveis (config vazia). Entrar, cadastro que já entra e sair chamam `onScopeChange` (`main.js` fecha as gravações e recarrega). Durante a requisição o formulário fica desabilitado; erro → mensagem `role="alert"` e o e-mail digitado continua. Handlers em `main.js`: `accountShow`, `accountSubmit`, `accountSignOut`. Volta de link de recuperação: `main.js` fecha o onboarding obrigatório para a troca de senha e `onRecovered` o reabre. Testes: `tests/e2e/account.e2e.mjs` (Supabase Auth falso via `ctx.route`, sem rede real).

### calendarRenderer.js
`createCalendarRenderer({ repository })` — widget antigo. `main.js` ainda o instancia (`calRend`), mas nenhuma tela o usa.

### classEmblemRenderer.js
`createClassEmblemRenderer({ getState })`
- `render()`: puts the player's class emblem (hand-drawn SVG, 32×32 viewBox) into every `[data-class-emblem="<px>"]` element. Today those are the sidebar logo (28px) and the header shown in Configurações (30px).
- Look: gold body, dark-brown outline and one detail in the class color. That color and the label come from `PLAYER_CLASSES`, never duplicated. Mago = hat, Guerreiro = sword, Arqueiro = bow. If `hasChosenClass` is false, it shows a neutral shield.
- Accessible: `role="img"` + `aria-label` ("Classe: Mago"). Each call generates unique gradient ids.
- `main.js` calls it on boot and in `window.selectClass`.
- Seletor de classe (F2, em `main.js` + `#class-picker-modal`): na troca (`hasChosenClass` true) aparece "Cancelar", e Esc ou clique no fundo fecham sem mudar a classe. Desde a O2 o `init()` não o abre mais: a primeira escolha é feita no onboarding (abaixo). Se for aberto sem classe escolhida, continua sem Cancelar. Testes: `tests/e2e/class-picker.e2e.mjs`.

### onboardingRenderer.js (O2 — Onboarding RPG)
`createOnboardingRenderer({ useCases: { playerUC }, onComplete? })` → `{ open, close, isOpen, start, choosePath, back, chooseClass }`
- Modal `#onboarding-modal` / `#onboarding-body` (`role="dialog"`), aberto pelo `init()` só quando `hasChosenClass` é false. Quem já tem classe nunca o vê, e ele nem é desenhado.
- Três telas (`data-step`): `intro` → `path` (os três `DEVELOPMENT_PATHS`, com o aviso de que nada fica bloqueado e de que dá para trocar depois em Configurações) → `class` (as três classes, com a `suggestedClass` do caminho destacada e o selo "Sugerida"; qualquer uma pode ser escolhida). "Voltar" anda uma tela para trás e mantém o caminho marcado (`aria-pressed`).
- Obrigatório: sem fechar; Esc e clique fora não fazem nada. O foco vai para o botão útil de cada tela (a sugerida, na de classe).
- Nada é gravado até a classe: `chooseClass` chama `playerUC.completeOnboarding({ path, playerClass })` (uma gravação só). Falha de gravação ou armazenamento bloqueado: aviso central, nada aplicado, o modal fecha (não prende) e volta no próximo carregamento.
- Handlers em `main.js`: `onbStart`, `onbChoosePath`, `onbBack`, `onbChooseClass`. Reaproveita o visual de `.class-option`; cores dos caminhos só na apresentação (`PATH_COLORS`).
- Testes: `tests/e2e/onboarding.e2e.mjs`; nos testes que começam num perfil sem classe, `finishOnboarding(page, { path, playerClass })` do `harness.mjs`.

### pathSettingsRenderer.js (O3 — Caminho de desenvolvimento em Configurações)
`createPathSettingsRenderer({ getState, useCases: { playerUC } })` → `{ render, open, choose }`
- Desenha `#path-box` (seção de Configurações): os três caminhos como `.class-option.path-opt[data-path]`; o atual tem `aria-pressed="true"` e o selo "✓ Atual". `open()` é chamado pelo `navTo('config')`.
- `choose(id)` (handler `window.choosePathSetting`) chama `playerUC.setPath` — grava só `player.focusPath`; classe, nome, XP, nível, hábitos e livro-razão não mudam. Clicar no caminho atual não grava nada.
- A seção é sempre redesenhada a partir do estado: falha de gravação ou armazenamento bloqueado → aviso central, a seleção anterior continua marcada, sem mensagem de sucesso. Sucesso → "Caminho alterado para …" (`role="status"`) e o foco fica no botão escolhido.
- Jogador antigo sem caminho: nada marcado e o texto "Você ainda não escolheu um caminho"; abrir a tela não grava nada.
- Só a escolha e o destaque; a reordenação do Início e das Missões é feita pelo `pathPersonalizer` (O4), no próximo desenho de cada tela.
- Testes: `tests/e2e/path-settings.e2e.mjs`.

### pathPersonalizer.js (O4 — Personalização do Início e das Missões)
`createPathPersonalizer({ getState })` → `{ applyInicio, priorities }`
- Só apresentação: nada é gravado, nada some, nenhum hábito liga/desliga. Usa as `priorities` da O1 via `orderByPath`; Equilíbrio, sem caminho ou caminho inválido → ordem original do HTML.
- `applyInicio()` (chamado ao fim de `_renderInicioHabits` e no `onComplete` do onboarding): reordena **no DOM** (não com `order` do CSS, para o Tab e o leitor de tela seguirem a ordem da tela) os filhos `[data-path-key]` de cada `[data-path-order]` do Início — os cartões de navegação (`biblioteca`, `musculacao`, `missoes`, `saude`) e os cartões de hábito da lateral (`water`, `leitura`; o cartão do jogador fica antes). A ordem original fica em `data-path-index`. Só mexe no DOM se a ordem mudou.
- Destaque: `.is-path-priority` + etiqueta "🧭 Seu caminho" (texto). Nos cartões de hábito (`data-path-tag="css"`, redesenhados por innerHTML) a etiqueta vem do CSS (`::before`).
- `#inicio-path`: com caminho, o selo "❤️ Caminho da Saúde" + "Trocar"; jogador antigo (com classe, sem caminho), um convite discreto e opcional ("Escolher caminho"); os dois levam a Configurações. Sem classe (onboarding pendente) → oculto. Some/troca no próximo desenho do Início.
- `priorities()`: lista do caminho atual, usada no `isPriority` das Missões.
- Testes: `tests/e2e/path-personalization.e2e.mjs`.

### readingViewController.js
`createReadingViewController({ bookUC, habitUC, habitConfig, reviewUC, readingHistoryUC })`
- `render()` — quatro abas (`setTab('estante'|'meta'|'diario'|'resenhas')`): estante (grade/lista, busca/filtro/ordenação, seções por status), Estante da Meta Anual (Regra #14), Diário do Leitor (Regra #15 — só leitura, gráfico de páginas por dia/mês, média, livros concluídos via `readingHistoryUC`) ou visão geral de resenhas da biblioteca inteira
- `openDetail(id)`/`closeDetail()` — painel de detalhe de um livro: capa, avaliação, status, progresso, CRUD de resenhas daquele livro (`openReviewForm`, `saveReview`, `openReviewEdit`, `saveReviewEdit`, `removeReview`, `setReviewSort`)
- CRUD de livro: `saveBook`, `openEditForm`/`saveEdit`, `removeBook`, `reopenBook`
- `setGoalYear(year)`/`openGoalPicker()`/`searchGoalPicker(q)`/`addToGoalShelf(id, year)`/`removeFromGoalShelf(id, year)` — aba Meta Anual; `searchGoalPicker` restaura foco/caret do campo de busca do seletor de livros, mesmo padrão de `setQuery`
- `setQuery`/`setStatusFilter`/`setSortBy`/`setViewMode` — estado da estante; `setQuery` restaura foco/caret do campo de busca após o re-render completo
- `openDailySettings`/`openAnnualEdit` — edição inline das metas diária/anual (card de resumo automático, não a estante curada)

### workoutPlanController.js
`createWorkoutPlanController({ planUC, exerciseUC, sessionVC?, progressVC? })` — Musculação (Regras #16/#17)
- Dono do shell de 3 abas (`setTab('fichas'|'treino'|'evolucao')`) — "Treino" delega pra `sessionVC.renderBody()` e "Evolução" pra `progressVC.renderBody()`, cada um só quando injetado; sem o respectivo controller, mostra placeholder. Evita duplicar a marcação das 3 abas em cada controller de área.
- Editor de ficha (criar/editar compartilham o mesmo estado, `_editPlanId` null = criando): `openCreateForm`/`openEditForm(id)`/`cancelEditor`/`saveEditor()` → `{success, reason?}` pro handler notificar o motivo exato de uma recusa (nome vazio, sem exercícios, séries/reps inválidos).
- Edição dos exercícios da ficha é um **rascunho em memória** (`_draftName`/`_draftExercises`) — nada é persistido até `saveEditor()`. `_syncDraftFromDOM()` lê os inputs atuais (séries/reps/carga/unidade por linha) antes de qualquer ação que force um re-render (`moveExercise`, `removeExerciseFromDraft`, `openPicker`), pra nunca perder edição em outra linha.
- `moveExercise(idx, direction)` — reordena só o rascunho em memória; o `reorderExercise` do use case não é usado por este editor.
- Seletor de exercício (`openPicker`/`closePicker`/`searchPicker`/`setPickerMuscleGroup`/`togglePickerArchived`): busca + filtro no catálogo (seed + customizados), cadastro manual inline (`openManualExerciseForm`/`saveManualExercise` — grava via `exerciseUC.addExercise` e já seleciona pra ficha), e ações de arquivar/desarquivar/excluir por exercício customizado — exercícios do catálogo seed nunca mostram essas ações (nunca são customizados).
- Layout mobile-first: cartões empilhados (nunca `<table>`), grid de 4 campos por linha de exercício colapsa pra 2 colunas em telas estreitas (`@media max-width:560px`).

### workoutSessionController.js
`createWorkoutSessionController({ sessionUC, planUC, exerciseUC, onChange })` — Musculação (Regra #18)
- Não é dono de view/DOM: expõe `renderBody()` (retorna HTML, nunca escreve no DOM) pra `workoutPlanController` embutir na aba "Treino". Toda ação mutante chama `onChange()` (injetado por `main.js` como `() => workoutPlanVC.render()`) em vez de se auto-renderizar — evita acoplamento direto entre os dois controllers.
- Quase sem estado próprio: como cada ação já persiste imediatamente (autosave), a sessão ativa é sempre lida fresca de `sessionUC.getActiveSession()` a cada render — não existe "rascunho em memória" como no editor de fichas. Único estado local é de UI (seletor de "adicionar exercício fora do planejado" aberto/query).
- `finishSession`/`markHabitSynced` são repassados crus pro use case, **sem** chamar `onChange()` — `main.js` orquestra a sincronização com o hábito Academia antes de disparar o render final (evita piscar a tela duas vezes). Ver Regra #18 pra idempotência completa.
- Tela sem sessão ativa mostra fichas disponíveis pra iniciar + "Treino livre" + até 5 sessões finalizadas recentes com opção de reabrir.
- Séries (F1): o campo de unidade vem **preenchido de verdade** (`_defaultUnit`: a da última série com carga do exercício, senão a da ficha, senão `kg`), nunca só como exemplo. `addSet`/`updateSet` recusados por valor digitado (`reps`/`load`/`unit`) **não** chamam `onChange()`: nada mudou no armazenamento e o que a pessoa digitou fica nos campos; qualquer outro resultado redesenha. `main.js` (`mscAddSet`) só envia a unidade quando há carga — série só com repetições continua `load:null, loadUnit:null`. Testes: `tests/e2e/workout-sets.e2e.mjs`.

### workoutProgressController.js
`createWorkoutProgressController({ progressUC, onChange })` — Musculação (Regra #19)
- Mesmo padrão de `workoutSessionController.js`: `renderBody()` retorna HTML, nunca escreve no DOM; toda ação mutante (seleção de exercício, comparação) chama `onChange()`.
- Lista inicial deriva de `progressUC.getExercisesWithHistory()` — mostra badge "arquivado"/"removido do catálogo" quando aplicável, sem esconder o exercício.
- Tela de estatísticas: cartões de última/maior carga (um valor por unidade, nunca combinados), gráfico de barras por unidade (reaproveita `.bib-diary-bars`/`.bib-diary-bar` — mesmo CSS do Diário do Leitor, zero dependência nova), nota explícita quando `stats.hasActiveEdit` é true, histórico recente com datas curtas (`_fmtShortDate`, formato `dd/mm` — **não** o formato longo `_fmtDate`, que estoura a largura fixa de `.bib-diary-entry-date`).
- Seletores de "Comparar sessões" (A/B) só aparecem com ≥2 sessões finalizadas; o resultado sempre passa por `_compareReasonLabel()` quando `comparable:false`, traduzindo o motivo (`incompatible_units`, `no_load_data`, etc.) pro usuário em vez de só esconder a comparação.
