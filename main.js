// ── Composition Root ──────────────────────────────────────────────────────────
// Único arquivo que conhece todas as camadas.
// Responsabilidade: instanciar, injetar dependências e expor handlers globais.

import { fmtD, raiseUidFloor, esc }       from './shared/index.js';
import { calcTodayAmount }               from './domain/services/habitStreakCalculator.js';
import { calcPagesToApply }              from './domain/services/bookProgressCalculator.js';
import { XP_CONFIG, HABIT_CONFIGS }       from './shared/constants.js';
import { DEFAULT_ENERGY_SLOTS, createPlayer, PLAYER_CLASSES } from './domain/index.js';

import {
  createLocalStorageRepository,
  createDomNotifier,
  createIntervalTimerDriver,
  createCalendarRepository,
  createHabitRepository,
  createBookRepository,
  createReviewRepository,
  createExerciseRepository,
  createWorkoutPlanRepository,
  createWorkoutSessionRepository,
  createStorageFailureAlert,
  createTabOwnership,
} from './adapters/driven/index.js';

import {
  makeTaskUseCases,
  makeConfigUseCases,
  makeScheduleUseCases,
  makeSessionUseCases,
  makeTimerUseCases,
  makePlayerUseCases,
  makeHabitUseCases,
  makeBookUseCases,
  makeReviewUseCases,
  makeReadingHistoryUseCases,
  makeWorkoutPlanUseCases,
  makeExerciseUseCases,
  makeWorkoutSessionUseCases,
  makeWorkoutProgressUseCases,
} from './application/index.js';

import {
  createModalController,
  createSidebarController,
  createWizardController,
  createTaskRenderer,
  createConfigController,
  createScheduleRenderer,
  createSessionRenderer,
  createPlayerRenderer,
  createClassEmblemRenderer,
  installKeyboardActivation,
  createDiaryRenderer,
  createCalendarRenderer,
  createCalendarViewController,
  createWaterRenderer,
  createMissionsRenderer,
  createLeituraRenderer,
  createReadingViewController,
  createHabitRenderer,
  createWorkoutPlanController,
  createWorkoutSessionController,
  createWorkoutProgressController,
} from './adapters/driving/ui/index.js';


// ── Estado da aplicação ───────────────────────────────────────────────────────

let _currentView = 'dashboard';

let _state = {
  tasks:          [],
  routine:        [],           // default silencioso para o scheduleGenerator
  energy:         [...DEFAULT_ENERGY_SLOTS], // idem
  cfg:            { start: '', exam: '', sessionMins: 25, breakMins: 5, usePomodoro: true },
  schedule:       [],
  completions:    {},
  schedGenerated: false,
  currentStep:    1,
  player:         createPlayer(),
};

const getState = () => _state;
const setState = (next) => { _state = next; };


// ── Infraestrutura ────────────────────────────────────────────────────────────

const notifier    = createDomNotifier();
// AUD-05: só a aba que tem o controle grava. canWrite() é o portão síncrono
// de TODA gravação do app (repositórios, diário, tema).
const tabOwnership = createTabOwnership();
// AUD-06: todo repositório avisa (uma vez por operação) quando o navegador
// recusa uma gravação — nenhuma falha de gravação fica silenciosa.
const storage     = {
  onSaveError: createStorageFailureAlert(notifier).onSaveError,
  canWrite:    tabOwnership.canWrite,
};
const repository  = createLocalStorageRepository(storage);
const timer       = createIntervalTimerDriver();
const calRepo     = createCalendarRepository(storage);
const waterRepo    = createHabitRepository(HABIT_CONFIGS.water.storageKey, storage);
const leituraRepo  = createHabitRepository(HABIT_CONFIGS.leitura.storageKey, storage);
const academiaRepo = createHabitRepository(HABIT_CONFIGS.academia.storageKey, storage);
const creatinaRepo = createHabitRepository(HABIT_CONFIGS.creatina.storageKey, storage);
const bookRepo     = createBookRepository(storage);
const reviewRepo   = createReviewRepository(storage);
const planRepo     = createWorkoutPlanRepository(storage);
const exerciseRepo = createExerciseRepository(storage);
const sessionRepo  = createWorkoutSessionRepository(storage);


// ── Use cases ─────────────────────────────────────────────────────────────────

const ctx = { getState, setState, repository, notifier };

const taskUC     = makeTaskUseCases(ctx);
const configUC   = makeConfigUseCases(ctx);
const sessionUC  = makeSessionUseCases({ ...ctx, timerDriver: timer });
const playerUC   = makePlayerUseCases(ctx);
const waterUC    = makeHabitUseCases({ repository: waterRepo,    config: HABIT_CONFIGS.water,    playerUC, notifier });
const leituraUC  = makeHabitUseCases({ repository: leituraRepo,  config: HABIT_CONFIGS.leitura,  playerUC, notifier });
const academiaUC = makeHabitUseCases({ repository: academiaRepo, config: HABIT_CONFIGS.academia, playerUC, notifier });
const creatinhaUC = makeHabitUseCases({ repository: creatinaRepo, config: HABIT_CONFIGS.creatina, playerUC, notifier });
const bookUC     = makeBookUseCases({ repository: bookRepo, playerUC, notifier });
// reviewUC não recebe playerUC/notifier — resenha não pode conceder XP nem
// disparar notificações de progresso (Regra #13).
const reviewUC   = makeReviewUseCases({ repository: reviewRepo, bookUC });
// Diário do Leitor (Regra #15) — só leitura, 100% derivado de leituraUC/bookUC.
const readingHistoryUC = makeReadingHistoryUseCases({ leituraUC, bookUC });

// Musculação — Fichas (Regra #17) + Exercícios/Catálogo (Regra #16).
// exerciseUC recebe planUC só pra leitura (checar referência antes de excluir
// um exercício customizado) — mesmo padrão unidirecional de reviewUC/bookUC.
const planUC     = makeWorkoutPlanUseCases({ repository: planRepo });
const exerciseUC = makeExerciseUseCases({ repository: exerciseRepo, planUC });
// workoutSessionUC não recebe playerUC/notifier/habitUC — a decisão de
// QUANDO sincronizar com o hábito Academia (needsHabitSync) é calculada
// aqui dentro, mas a execução da tentativa e a confirmação de que ela
// terminou sem lançar exceção são orquestradas abaixo, em window.mscFinishSession.
const workoutSessionUC = makeWorkoutSessionUseCases({ repository: sessionRepo, planUC, exerciseUC });
// Evolução (Regra #19) — só leitura, zero repositório próprio; deriva tudo
// de workoutSessionUC (sessões finalizadas). Nunca lê/altera XP ou hábitos.
const workoutProgressUC = makeWorkoutProgressUseCases({ sessionUC: workoutSessionUC, exerciseUC });


// ── Renderers (instanciados antes dos use cases que precisam de callback) ─────

const modalCtrl   = createModalController();
const sidebarCtrl = createSidebarController();
const sessionRend = createSessionRenderer({ getState, timerDriver: timer });

const timerUC = makeTimerUseCases({
  ...ctx,
  timerDriver: timer,
  onTick: (sessionId, remaining) => {
    sessionRend.updateTimerDisplay(sessionId, remaining);
  },
  completeSession: (sessionId) => sessionUC.completeFromTimer(sessionId),
  onPomoDone: (_sessionId, result) => {
    _showSessionReward(result);
    schedRend.render();
  },
});

const scheduleUC = makeScheduleUseCases({
  ...ctx,
  onGenerated: () => {
    wizardCtrl.showSchedule();
    _setTopChromeVisible(true);
    schedRend.render();
    playerRend.render();
    _renderDiarySafely();
    _setAsideVisible(true); // renderiza water e leitura se habilitados
    sidebarCtrl.setActive('cronograma');
  },
});

const taskRend    = createTaskRenderer({ getState, useCases: { taskUC } });
const configCtrl  = createConfigController({ getState, useCases: { configUC } });
const playerRend  = createPlayerRenderer({ getState, useCases: { playerUC } });
const emblemRend  = createClassEmblemRenderer({ getState });
// AUD-09: Enter/Espaço nos blocos compostos com role="button" (botões nativos já funcionam).
installKeyboardActivation(document);
const waterRend    = createWaterRenderer({ habitUC: waterUC, config: HABIT_CONFIGS.water });
const leituraRend  = createLeituraRenderer({ habitUC: leituraUC, config: HABIT_CONFIGS.leitura, bookUC });
const academiaRend = createHabitRenderer({ habitUC: academiaUC,  config: HABIT_CONFIGS.academia });
const creatinhaRend = createHabitRenderer({ habitUC: creatinhaUC, config: HABIT_CONFIGS.creatina });

// Instâncias da tela Início (hub) — mesmos habitUC/config de sempre (Água e
// Leitura), só um container diferente. Mesmo padrão já usado pra Saúde
// (saudeWaterRend etc.): a fonte de dados é uma só (waterUC/leituraUC); só a
// superfície de apresentação muda.
const inicioWaterRend   = createWaterRenderer({ habitUC: waterUC, config: HABIT_CONFIGS.water, containerId: 'inicio-water-card' });
const inicioLeituraRend = createLeituraRenderer({ habitUC: leituraUC, config: HABIT_CONFIGS.leitura, bookUC, containerId: 'inicio-leitura-card' });

// Instâncias da tela Saúde — mesmo renderer, containerId diferente
const saudeWaterRend    = createWaterRenderer({ habitUC: waterUC,     config: HABIT_CONFIGS.water,    containerId: 'saude-water-card'    });
const saudeAcademiaRend = createHabitRenderer({ habitUC: academiaUC,  config: HABIT_CONFIGS.academia, containerId: 'saude-academia-card'  });
const saudeCreatinaRend = createHabitRenderer({ habitUC: creatinhaUC, config: HABIT_CONFIGS.creatina, containerId: 'saude-creatina-card'  });
const readingVC    = createReadingViewController({ bookUC, habitUC: leituraUC, habitConfig: HABIT_CONFIGS.leitura, reviewUC, readingHistoryUC });

// workoutPlanVC é dono da casca de abas da Musculação e precisa de
// workoutSessionVC pra delegar a aba "Treino"; workoutSessionVC precisa
// disparar o re-render de workoutPlanVC a cada ação (onChange). Declarado
// com `let` pra resolver essa referência cruzada — a arrow function só lê
// workoutPlanVC quando de fato é CHAMADA (em alguma interação do usuário),
// não na criação, então a ordem de atribuição abaixo é segura.
let workoutPlanVC;
const workoutSessionVC = createWorkoutSessionController({
  sessionUC: workoutSessionUC, planUC, exerciseUC,
  onChange: () => workoutPlanVC.render(),
});
const workoutProgressVC = createWorkoutProgressController({
  progressUC: workoutProgressUC,
  onChange: () => workoutPlanVC.render(),
});
workoutPlanVC = createWorkoutPlanController({ planUC, exerciseUC, sessionVC: workoutSessionVC, progressVC: workoutProgressVC });

const missionsRend = createMissionsRenderer({
  habitSources: () => [
    { config: HABIT_CONFIGS.water,    habitUC: waterUC    },
    { config: HABIT_CONFIGS.leitura,  habitUC: leituraUC  },
    { config: HABIT_CONFIGS.academia, habitUC: academiaUC },
    { config: HABIT_CONFIGS.creatina, habitUC: creatinhaUC },
  ].filter(({ habitUC }) => habitUC.getData().enabled),
  annualSources: () => [
    bookUC.getAnnualStats(),
  ],
});

const diaryRend = createDiaryRenderer({ canWrite: tabOwnership.canWrite });
// Defensivo: diaryRend.render() não deve conseguir travar a transição
// wizard->cronograma (nem a inicialização) caso algo inesperado aconteça
// aqui — mesmo com diary_v1 já endurecido contra formato corrompido,
// mais vale perder só o widget do diário do que travar a navegação.
function _renderDiarySafely(containerId = 'diary-card') {
  try { diaryRend.mountIn(containerId); } catch { /* ver comentário acima */ }
}
const calRend   = createCalendarRenderer({ repository: calRepo });
const calViewController = createCalendarViewController({
  repository: calRepo,
  habitSources: () => [
    waterUC.getData().enabled    ? { icon: HABIT_CONFIGS.water.icon,    completedDates: waterUC.getData().completedDates    ?? [] } : null,
    leituraUC.getData().enabled  ? { icon: HABIT_CONFIGS.leitura.icon,  completedDates: leituraUC.getData().completedDates  ?? [] } : null,
    academiaUC.getData().enabled ? { icon: HABIT_CONFIGS.academia.icon, completedDates: academiaUC.getData().completedDates ?? [] } : null,
    creatinhaUC.getData().enabled ? { icon: HABIT_CONFIGS.creatina.icon, completedDates: creatinhaUC.getData().completedDates ?? [] } : null,
  ].filter(Boolean),
  daySummaryFn: (dateStr) => {
    const wData = waterUC.getData();
    const lData = leituraUC.getData();
    const aData = academiaUC.getData();
    const cData = creatinhaUC.getData();
    return {
      habits: [
        wData.enabled ? { id: 'water',    icon: HABIT_CONFIGS.water.icon,    label: 'Água',     unit: HABIT_CONFIGS.water.unit,    amount: calcTodayAmount(wData.logs, dateStr), goal: wData.goalAmount } : null,
        lData.enabled ? { id: 'leitura',  icon: HABIT_CONFIGS.leitura.icon,  label: 'Leitura',  unit: HABIT_CONFIGS.leitura.unit,  amount: calcTodayAmount(lData.logs, dateStr), goal: lData.goalAmount } : null,
        aData.enabled ? { id: 'academia', icon: HABIT_CONFIGS.academia.icon, label: 'Academia', unit: HABIT_CONFIGS.academia.unit, amount: calcTodayAmount(aData.logs, dateStr), goal: aData.goalAmount } : null,
        cData.enabled ? { id: 'creatina', icon: HABIT_CONFIGS.creatina.icon, label: 'Creatina', unit: HABIT_CONFIGS.creatina.unit, amount: calcTodayAmount(cData.logs, dateStr), goal: cData.goalAmount } : null,
      ].filter(Boolean),
    };
  },
});

const schedRend = createScheduleRenderer({
  getState,
  timerDriver: timer,
  sessionRenderer: sessionRend,
});

const wizardCtrl = createWizardController({
  getState,
  useCases:  { configUC, taskUC },
  notifier,
  onStepRenderers: {
    // AUD-03: a etapa 1 sempre redesenha a lista de tarefas salvas. Antes lê
    // o que estiver digitado nas linhas atuais, para não perder edições.
    1: () => { taskRend.syncTasksFromDOM(); taskRend.render(); },
    2: () => { configCtrl.syncForm(); },
  },
  taskRenderer: taskRend,
});


// ── Registro centralizado de hábitos (aside cards) ────────────────────────────
// Adicionar um hábito novo = uma linha neste array.

const _habitEntries = [
  { cardId: 'water-card',    uc: waterUC,     rend: waterRend     },
  { cardId: 'leitura-card',  uc: leituraUC,   rend: leituraRend   },
  { cardId: 'academia-card', uc: academiaUC,  rend: academiaRend  },
  { cardId: 'creatina-card', uc: creatinhaUC, rend: creatinhaRend },
];

// ── Helpers de visibilidade ───────────────────────────────────────────────────

function _setAsideVisible(show) {
  const el       = document.getElementById('sched-aside');
  const tab      = document.getElementById('aside-tab');
  const backdrop = document.getElementById('aside-backdrop');
  if (el) el.style.display = show ? 'flex' : 'none';
  if (tab) tab.style.display = show ? 'flex' : 'none';
  if (!show) {
    if (el) el.classList.remove('aside-open');
    if (backdrop) backdrop.style.display = 'none';
  }
  // Cada card aparece somente se o aside estiver visível E o hábito ativo
  _habitEntries.forEach(({ cardId, uc, rend }) => {
    const card    = document.getElementById(cardId);
    const enabled = uc.getData().enabled;
    if (card) card.style.display = (show && enabled) ? '' : 'none';
    if (show && enabled) rend.render();
  });
}

function _setTopChromeVisible(show, { steps: showSteps = show } = {}) {
  // header/.steps são exclusivos da página Cronograma/Config agora (o hub do
  // Início tem seu próprio título, dentro de #inicio-view).
  const header = document.querySelector('.wrap > header');
  const steps  = document.querySelector('.steps');
  if (header) header.style.display = show ? '' : 'none';
  if (steps)  steps.style.display  = showSteps ? '' : 'none';
}

// ── Início (hub) ──────────────────────────────────────────────────────────
// Água e Leitura reaproveitam waterUC/leituraUC (mesma fonte de dados do
// Cronograma/Saúde) — só a superfície de renderização é nova. Mesmo padrão
// já usado por saudeWaterRend/saudeAcademiaRend/saudeCreatinaRend.
function _renderInicioHabits() {
  [
    { cardId: 'inicio-water-card',   uc: waterUC,   rend: inicioWaterRend   },
    { cardId: 'inicio-leitura-card', uc: leituraUC, rend: inicioLeituraRend },
  ].forEach(({ cardId, uc, rend }) => {
    const card    = document.getElementById(cardId);
    const enabled = uc.getData().enabled;
    if (card) card.style.display = enabled ? '' : 'none';
    if (enabled) rend.render();
  });
}
/**
 * Estatísticas do hub — 4 números reais, sem depender do cronograma (removido
 * do Início numa etapa anterior) e sem inventar métricas novas:
 *   Nível/XP      — getState().player, mesma fonte do player-card/Perfil.
 *   Hábitos hoje  — X/Y hábitos ATIVOS com a meta diária já batida hoje
 *                   (calcTodayAmount >= goalAmount), mesmo cálculo que
 *                   missionsRenderer.js já faz por hábito. 0/0 explícito se
 *                   nenhum hábito estiver ativo.
 *   Maior sequência atual — maior `streak` (não `bestStreak`) entre os
 *                   hábitos ativos. `streak` é a sequência EM ANDAMENTO —
 *                   zera em checkStreakReset() (habitStreakCalculator.js) se
 *                   o último claim não foi ontem nem hoje — por isso o rótulo
 *                   diz "atual" e não "recorde" (isso é bestStreak, já usado
 *                   com o rótulo certo no Perfil).
 */
function _renderInicioStats() {
  const el = document.getElementById('inicio-stats-row');
  if (!el) return;

  const player = getState().player;
  const xpNeed = player.level * XP_CONFIG.XP_PER_LEVEL;
  const today  = fmtD(new Date());

  const enabledHabits = [waterUC, leituraUC, academiaUC, creatinhaUC]
    .map((uc) => uc.getData())
    .filter((data) => data.enabled);

  const totalEnabled = enabledHabits.length;
  const metToday      = enabledHabits.filter((data) => calcTodayAmount(data.logs, today) >= data.goalAmount).length;
  const bestCurrentStreak = enabledHabits.reduce((max, data) => Math.max(max, data.streak ?? 0), 0);

  el.innerHTML = `
    <div class="inicio-stat-card">
      <div class="inicio-stat-icon">⭐</div>
      <div class="inicio-stat-value">${player.level}</div>
      <div class="inicio-stat-label">Nível</div>
    </div>
    <div class="inicio-stat-card">
      <div class="inicio-stat-icon">✨</div>
      <div class="inicio-stat-value">${player.xp}<span class="inicio-stat-value-sub">&thinsp;/&thinsp;${xpNeed}</span></div>
      <div class="inicio-stat-label">XP</div>
    </div>
    <div class="inicio-stat-card">
      <div class="inicio-stat-icon">✅</div>
      <div class="inicio-stat-value">${metToday}/${totalEnabled}</div>
      <div class="inicio-stat-label">Hábitos hoje</div>
    </div>
    <div class="inicio-stat-card">
      <div class="inicio-stat-icon">🔥</div>
      <div class="inicio-stat-value">${bestCurrentStreak}</div>
      <div class="inicio-stat-label">Maior sequência atual</div>
    </div>`;
}

function _renderInicioHabitsIfActive() {
  if (_currentView === 'dashboard') { _renderInicioHabits(); _renderInicioStats(); }
}

function _greetingPeriod(hour) {
  if (hour < 5)  return 'Boa noite';
  if (hour < 12) return 'Bom dia';
  if (hour < 18) return 'Boa tarde';
  return 'Boa noite';
}
/** Saudação da faixa do hero — lê o nome já existente em getState().player
 *  (default 'Aventureiro' em createPlayer(), nunca fica vazio na prática,
 *  mas o fallback aqui cobre dado corrompido/nome em branco). */
function _renderInicioGreeting() {
  const el = document.getElementById('inicio-greeting');
  if (!el) return;
  const name   = getState().player.name?.trim() || 'Aventureiro';
  const period = _greetingPeriod(new Date().getHours());
  el.textContent = `${period}, ${name}`;
}

function _renderInicioHub() {
  playerRend.render();
  _renderInicioGreeting();
  _renderInicioHabits();
  _renderInicioStats();
}

function _renderSaudeView() {
  [
    { uc: waterUC,     rend: saudeWaterRend,    cardId: 'saude-water-card'    },
    { uc: academiaUC,  rend: saudeAcademiaRend, cardId: 'saude-academia-card' },
    { uc: creatinhaUC, rend: saudeCreatinaRend, cardId: 'saude-creatina-card' },
  ].forEach(({ uc, rend, cardId }) => {
    const card    = document.getElementById(cardId);
    const enabled = uc.getData().enabled;
    if (card) card.style.display = enabled ? '' : 'none';
    if (enabled) rend.render();
  });
}

function _renderSaudeIfActive() {
  if (_currentView === 'saude') _renderSaudeView();
}

// Oculta todas as views principais antes de mostrar a nova
function _hideAllViews() {
  document.getElementById('wizard')?.classList.add('hidden');
  ['inicio-view', 'sched-view', 'missions-view', 'calendar-view', 'saude-view', 'biblioteca-view', 'musculacao-view', 'perfil-view', 'notes-view', 'config-view'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.display = 'none';
  });
}

// Render da tela de Perfil (inline — full renderer vem em iteração futura)
function _renderPerfilView() {
  const el = document.getElementById('perfil-content');
  if (!el) return;
  const p      = getState().player || createPlayer();
  const xpNeed = p.level * XP_CONFIG.XP_PER_LEVEL;
  const pct    = Math.min(p.xp / xpNeed, 1);
  const wData  = waterUC.getData();
  const lData  = leituraUC.getData();
  const aData  = academiaUC.getData();
  const cData  = creatinhaUC.getData();
  const stats  = bookUC.getAnnualStats();

  function _streakCell(icon, label, streak, best) {
    return `<div>
      <div style="font-size:1.5rem;font-weight:800">${icon} ${streak ?? 0}</div>
      <div style="font-size:.73rem;color:var(--muted)">${label} — atual</div>
      <div style="font-size:.7rem;color:var(--muted)">🏆 ${best ?? 0} dias (recorde)</div>
    </div>`;
  }

  el.innerHTML = `
    <div class="sched-header"><h2>👤 Perfil</h2></div>
    <div class="perfil-inner">
      <div class="card" style="margin-bottom:14px">
        <div class="ctitle" style="margin-bottom:10px">${PLAYER_CLASSES[p.playerClass]?.icon || '⚔️'} ${esc(p.name || 'Aventureiro')}</div>
        <div style="font-size:.8rem;color:var(--muted);margin-bottom:10px">${PLAYER_CLASSES[p.playerClass]?.label || 'Classe não escolhida'}</div>
        <div style="display:flex;justify-content:space-between;font-size:.78rem;color:var(--muted);margin-bottom:5px">
          <span>Nível ${p.level}</span><span>${p.xp} / ${xpNeed} XP</span>
        </div>
        <div class="player-xp-track" style="margin-bottom:14px">
          <div class="player-xp-fill" style="width:${Math.round(pct*100)}%"></div>
        </div>
        <button class="btn btn-ghost btn-sm" onclick="openClassPicker()">Trocar classe</button>
      </div>
      <div class="card" style="margin-bottom:14px">
        <div class="ctitle">🔥 Ofensivas</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:10px">
          ${_streakCell('💧', 'Água',     wData.streak, wData.bestStreak)}
          ${_streakCell('📖', 'Leitura',  lData.streak, lData.bestStreak)}
          ${_streakCell('🏋', 'Academia', aData.streak, aData.bestStreak)}
          ${_streakCell('💊', 'Creatina', cData.streak, cData.bestStreak)}
        </div>
      </div>
      <div class="card">
        <div class="ctitle">📚 Biblioteca ${stats.year}</div>
        <div style="font-size:1.5rem;font-weight:800;margin:8px 0">${stats.completed} / ${stats.goal} livros</div>
        <div class="wh-progress-bar" style="margin-bottom:8px">
          <div class="wh-progress-fill" style="width:${Math.round(Math.min(stats.completed/stats.goal,1)*100)}%;background:var(--success)"></div>
        </div>
        <p style="color:var(--muted);font-size:.8rem;margin:0">Conquistas e estatísticas detalhadas chegam em breve. 🚀</p>
      </div>
    </div>`;
}


// ── Handlers globais (onclick= no HTML) ──────────────────────────────────────

// Sidebar
window.toggleSidebar = () => sidebarCtrl.toggle();

window.navTo = (view) => {
  _currentView = view;
  sidebarCtrl.setActive(view);
  sidebarCtrl.close();
  _hideAllViews();
  // Largura própria do hub (até 1400px) só quando o Início está ativo —
  // classe aplicada em .wrap, sem tocar a regra base usada pelas demais páginas.
  document.querySelector('.wrap')?.classList.toggle('wrap--inicio', view === 'dashboard');
  const s = getState();

  switch (view) {
    case 'dashboard':
      _setTopChromeVisible(false);
      document.getElementById('inicio-view').style.display = 'block';
      _renderInicioHub();
      break;

    case 'cronograma':
      _setTopChromeVisible(true);
      if (s.schedGenerated && s.schedule.length > 0) {
        wizardCtrl.showSchedule(); schedRend.render();
        // Anotações antes só renderizava no boot (schedule já
        // existente) ou ao gerar um cronograma novo (onGenerated) — nunca ao
        // simplesmente navegar de volta pro Cronograma. Agora que o boot
        // sempre pousa no Início, isso deixaria as Anotações em branco pra quem
        // já tinha um cronograma salvo até gerar um novo. Chamar aqui
        // também cobre a navegação normal.
        _renderDiarySafely();
        _setAsideVisible(true);
      } else {
        wizardCtrl.showWizard(s.currentStep || 1); taskRend.render(); _setAsideVisible(false);
      }
      break;

    case 'calendario':
      _setTopChromeVisible(false);
      calViewController.showView();
      _setAsideVisible(false);
      break;

    case 'missoes':
      _setTopChromeVisible(false);
      missionsRend.showView();
      _setAsideVisible(false);
      break;

    case 'saude':
      _setTopChromeVisible(false);
      document.getElementById('saude-view').style.display = 'block';
      _renderSaudeView();
      _setAsideVisible(false);
      break;

    case 'biblioteca':
      _setTopChromeVisible(false);
      readingVC.showView();
      _setAsideVisible(false);
      break;

    case 'musculacao':
      _setTopChromeVisible(false);
      workoutPlanVC.showView();
      _setAsideVisible(false);
      break;

    case 'perfil':
      _setTopChromeVisible(false);
      _renderPerfilView();
      document.getElementById('perfil-view').style.display = 'block';
      _setAsideVisible(false);
      break;

    case 'anotacoes':
      _setTopChromeVisible(false);
      document.getElementById('notes-view').style.display = 'block';
      _renderDiarySafely('notes-card');
      _setAsideVisible(false);
      break;

    case 'config':
      _setTopChromeVisible(true, { steps: false });
      document.getElementById('config-view').style.display = 'block';
      _syncHabitToggles();   // o hábito pode ter sido ligado/desligado em outra tela
      _setAsideVisible(false);
      break;

    // TEMPORÁRIO: entrada do wizard antigo a partir de Configurações; sai na Etapa 3.
    case 'assistente':
      _setTopChromeVisible(true);
      wizardCtrl.showWizard(2);
      _setAsideVisible(false);
      break;
  }
};

// Aside drawer
window.toggleAside = () => {
  const aside    = document.getElementById('sched-aside');
  const backdrop = document.getElementById('aside-backdrop');
  if (!aside) return;
  const isOpen = aside.classList.toggle('aside-open');
  if (backdrop) backdrop.style.display = isOpen ? 'block' : 'none';
};

// Wizard navigation
window.goStep = (n) => wizardCtrl.goStep(n);

// Abre o cronograma já gerado, só exibindo — não regenera nem altera nada.
window.openSchedule = () => navTo('cronograma');

window.editSched = () => {
  scheduleUC.discardSchedule();
  _setTopChromeVisible(true);
  _hideAllViews();
  wizardCtrl.showWizard(1);
  taskRend.render();
  _setAsideVisible(false);
  sidebarCtrl.setActive('cronograma');
};

// Tarefas
// Adicionar/remover redesenha a lista: lê antes as edições em andamento das
// outras linhas para não perdê-las (AUD-03).
window.addTask     = (name, priority, difficulty, hours, stages) => {
  taskRend.syncTasksFromDOM();
  taskUC.addTask({ name, priority, difficulty, hours, stages });
  taskRend.render();
};
window.removeTask  = (id) => { taskRend.syncTasksFromDOM(); taskUC.removeTask(id); taskRend.render(); };
window.toggleStage = (el) => {
  el.classList.toggle('on'); el.classList.toggle('off');
  el.setAttribute('aria-pressed', String(el.classList.contains('on')));   // AUD-09
};

// Configurações
window.updateSesDur   = () => configCtrl.updateSesDur();
window.togglePomodoro = () => {
  const el  = document.getElementById('cfg-use-pomo');
  const set = document.getElementById('pomo-settings');
  if (set) set.style.display = el.checked ? '' : 'none';
  configUC.updateConfig({ usePomodoro: el.checked });
};

function _syncHabitToggles() {
  const ids = { water: waterUC, leitura: leituraUC, academia: academiaUC, creatina: creatinhaUC };
  Object.entries(ids).forEach(([id, uc]) => {
    const el = document.getElementById(`cfg-${id}-enabled`);
    if (el) el.checked = uc.getData().enabled;
  });
}

function _toggleHabitEnabled(uc, enabled) {
  uc.setEnabled(enabled);
  const mv = document.getElementById('missions-view');
  if (mv && mv.style.display !== 'none') missionsRend.render();
  _renderSaudeIfActive();
  _renderInicioHabitsIfActive();
}

window.toggleWaterEnabled   = (e) => _toggleHabitEnabled(waterUC,    e);
window.toggleLeituraEnabled = (e) => _toggleHabitEnabled(leituraUC,  e);
window.toggleAcademiaEnabled = (e) => _toggleHabitEnabled(academiaUC, e);
window.toggleCreatinaEnabled = (e) => _toggleHabitEnabled(creatinhaUC, e);

// Cronograma
window.generate = () => {
  taskRend.syncTasksFromDOM();
  configUC.updateConfig(configCtrl.readForm());
  const s = getState();
  if (s.schedGenerated) { modalCtrl.openModal(); } else { scheduleUC.generate(); }
};
window.doGenerate    = ()  => { modalCtrl.closeModal(); scheduleUC.generate(); };
window.closeModal    = ()  => modalCtrl.closeModal();
window.collapseAll   = ()  => modalCtrl.collapseAll();
window.expandAll     = ()  => modalCtrl.expandAll();
window.toggleDay     = (h) => modalCtrl.toggleDay(h);
window.rescheduleAll = ()  => { sessionUC.rescheduleAll(); schedRend.render(); };

// Sessões
window.toggleSession = (id) => {
  _showSessionReward(sessionUC.toggleSession(id));
  schedRend.render();
};

// Feedback da conclusão de sessão (AUD-02). O aviso de "XP já recebido" só
// aparece quando a sessão acabou de ser concluída e nada foi pago agora.
function _showSessionReward(result) {
  playerRend.render();
  if (!result?.saved) return;
  if (result.gained > 0) playerRend.showXpFeedback(result);
  if (result.alreadyRewarded) notifier.notify('Sessão concluída — o XP desta etapa já tinha sido recebido.', 'ok');
}
window.rescheduleSession = (id)       => { sessionUC.rescheduleSession(id); schedRend.render(); };
window.startPomodoro     = (id, mins) => timerUC.startPomodoro(id, mins);
window.stopPomodoro      = ()         => {
  const prevId = timerUC.stopPomodoro();
  if (prevId) {
    const s     = getState();
    let durMins = s.cfg.sessionMins || 25;
    s.schedule.forEach(day =>
      day.sessions.forEach(ses => { if (ses.id === prevId) durMins = ses.sessionMins || durMins; })
    );
    sessionRend.resetTimerDisplay(prevId, durMins);
  }
};

// Jogador / Classe
window.openClassPicker  = () => { document.getElementById('class-picker-modal').style.display = 'flex'; };
window.closeClassPicker = () => { document.getElementById('class-picker-modal').style.display = ''; };
// Se a classe não for gravada (AUD-06), nada muda na tela e o aviso de erro
// aparece. O seletor fecha mesmo assim: ele não tem botão de fechar, e com o
// armazenamento bloqueado (AUD-07) prenderia a pessoa. Sem classe gravada, ele
// reaparece no próximo carregamento.
window.selectClass      = (cls) => {
  playerUC.setClass(cls);
  playerRend.render(); emblemRend.render();
  window.closeClassPicker();
};

// Anotações
window.diaryAdd        = () => { const ta = document.getElementById('diary-input'); diaryRend.addEntry(ta?.value || ''); if (ta) ta.value = ''; };
window.diaryDelete     = (id) => diaryRend.deleteEntry(id);
window.diaryEdit       = (id) => diaryRend.startEdit(id);
window.diarySaveEdit   = (id) => diaryRend.saveEdit(id);
window.diaryCancelEdit = ()   => diaryRend.render();

// Calendário Visual (view completa)
window.calVPrev       = ()     => calViewController.prevMonth();
window.calVNext       = ()     => calViewController.nextMonth();
window.calVToday      = ()     => calViewController.goToday();
window.calVSelectDay  = (date) => calViewController.selectDay(date);
window.calVOpenAdd    = ()     => calViewController.openAdd();
window.calVOpenEdit   = (id)   => calViewController.openEdit(id);
window.calVCancelForm = ()     => calViewController.cancelForm();
function _calendarEventErrorMessage(reason) {
  if (reason === 'no_title') return 'Dê um título pro evento.';
  if (reason === 'no_date')  return 'Selecione um dia no calendário antes de salvar.';
  return 'Não foi possível salvar o evento.';
}
window.calVSaveForm   = ()     => {
  const title = document.getElementById('calv-f-title')?.value || '';
  const type  = document.getElementById('calv-f-type')?.value  || 'prova';
  const time  = document.getElementById('calv-f-time')?.value  || '';
  const result = calViewController.saveForm(title, type, time);
  if (!result.success) notifier.notify(_calendarEventErrorMessage(result.reason), 'err');
};
window.calVDelete = (id) => calViewController.deleteEvent(id);

// ── Configurações do card de Água ─────────────────────────────────────────────
// Roteado por _currentView: saúde usa saudeWaterRend, Início usa inicioWaterRend, Cronograma usa waterRend
function _activeWaterRend() {
  if (_currentView === 'saude')     return saudeWaterRend;
  if (_currentView === 'dashboard') return inicioWaterRend;
  return waterRend;
}
window.waterOpenSettings  = () => _activeWaterRend().openSettings();
window.waterCloseSettings = () => _activeWaterRend().closeSettings();
window.waterSaveSettings  = () => {
  const goal    = parseInt(document.getElementById('water-settings-goal')?.value, 10);
  const enabled = document.getElementById('water-settings-enabled')?.checked ?? true;
  if (goal > 0) waterUC.setGoal(goal);
  waterUC.setEnabled(enabled);
  _activeWaterRend().closeSettings();
  const mv = document.getElementById('missions-view');
  if (mv && mv.style.display !== 'none') missionsRend.render();
  _renderInicioHabitsIfActive();
};

// ── Missões — handler genérico roteado por habitId ────────────────────────────
const _habitUCMap = { water: waterUC, leitura: leituraUC, academia: academiaUC, creatina: creatinhaUC };

window.missionClaim = (habitId) => {
  const uc = _habitUCMap[habitId];
  if (!uc) return;
  const { success, xpResult } = uc.claimReward();
  missionsRend.render();
  _habitEntries.forEach(({ rend }) => rend.render());
  _renderSaudeIfActive();
  _renderInicioHabitsIfActive();
  if (success) { playerRend.render(); playerRend.showXpFeedback(xpResult); }
};

// ── Hábito genérico (modo boolean) — claim de um clique ───────────────────────
window.habitClaim = (habitId) => {
  const uc  = _habitUCMap[habitId];
  const cfg = HABIT_CONFIGS[habitId];
  if (!uc || !cfg) return;
  // Hábito booleano (Academia/Creatina): addAmount(1) garante goalMet antes
  // do claim. Mesma correção do ALT-04 (_claimAcademiaForSession): decide
  // chamar addAmount(1) pela QUANTIDADE REAL já lançada hoje, nunca por
  // claimedDate — que só é setado quando claimReward() termina com sucesso.
  // Se addAmount(1) já rodou numa tentativa anterior cujo claimReward()
  // não terminou, claimedDate continuaria null e uma nova tentativa
  // duplicaria o lançamento bruto do dia; checar a quantidade real evita
  // isso pra qualquer número de retentativas. Água/Leitura (mode:'amount')
  // nunca entram neste bloco — comportamento inalterado.
  if (cfg.mode === 'boolean') {
    const data = uc.getData();
    const todayAmt = calcTodayAmount(data.logs, fmtD(new Date()));
    if (todayAmt < data.goalAmount && uc.addAmount(1).saved === false) {
      _habitEntries.forEach(({ rend }) => rend.render());
      return;                                // nada gravado: não tenta resgatar (AUD-06)
    }
  }
  const { success, xpResult } = uc.claimReward();
  _habitEntries.forEach(({ rend }) => rend.render());
  _renderSaudeIfActive();
  _renderInicioHabitsIfActive();
  const mv = document.getElementById('missions-view');
  if (mv && mv.style.display !== 'none') missionsRend.render();
  if (success) { playerRend.render(); playerRend.showXpFeedback(xpResult); }
};

// ── Hábito genérico (modo amount) — adicionar quantidade ─────────────────────
window.habitAdd = (habitId, amount) => {
  const uc = _habitUCMap[habitId];
  if (!uc) return;
  uc.addAmount(amount);
  _habitEntries.find(e => e.cardId === `${habitId}-card`)?.rend.render();
  _renderSaudeIfActive();
  _renderInicioHabitsIfActive();
  const mv = document.getElementById('missions-view');
  if (mv && mv.style.display !== 'none') missionsRend.render();
};

window.habitAddManual = (habitId) => {
  const input  = document.getElementById(`${habitId}-custom-amt`);
  const amount = parseInt(input?.value, 10);
  if (!amount || amount <= 0) return;
  window.habitAdd(habitId, amount);
  if (input) input.value = '';
};

// ── Ofensiva da Água ──────────────────────────────────────────────────────────
window.waterAdd = (amount) => { waterUC.addAmount(amount); waterRend.render(); _renderSaudeIfActive(); _renderInicioHabitsIfActive(); };
window.waterAddManual = () => {
  const input = document.getElementById('water-custom-amt');
  const amount = parseInt(input?.value, 10);
  if (!amount || amount <= 0) return;
  waterUC.addAmount(amount);
  if (input) input.value = '';
  waterRend.render();
  _renderSaudeIfActive();
  _renderInicioHabitsIfActive();
};
window.waterRemoveLog = (id) => { waterUC.removeLog(id); waterRend.render(); _renderSaudeIfActive(); _renderInicioHabitsIfActive(); };
window.waterClaim = () => {
  const { success, xpResult } = waterUC.claimReward();
  waterRend.render();
  _renderSaudeIfActive();
  _renderInicioHabitsIfActive();
  if (success) { playerRend.render(); playerRend.showXpFeedback(xpResult); }
};

// ── Ofensiva de Leitura ───────────────────────────────────────────────────────
window.leituraAdd = (amount) => {
  leituraUC.addAmount(amount);
  leituraRend.render();
  _renderInicioHabitsIfActive();
  // Também atualiza missões se estiver visível
  const mv = document.getElementById('missions-view');
  if (mv && mv.style.display !== 'none') missionsRend.render();
};
window.leituraAddManual = () => {
  const input  = document.getElementById('leitura-custom-amt');
  const amount = parseInt(input?.value, 10);
  if (!amount || amount <= 0) return;
  leituraUC.addAmount(amount);
  if (input) input.value = '';
  leituraRend.render();
  _renderInicioHabitsIfActive();
};
window.leituraClaim = () => {
  const { success, xpResult } = leituraUC.claimReward();
  leituraRend.render();
  _renderInicioHabitsIfActive();
  if (success) { playerRend.render(); playerRend.showXpFeedback(xpResult); }
};

// ── Biblioteca ────────────────────────────────────────────────────────────────
window.bibOpenAddForm = () => readingVC.openAddForm();
window.bibCancelForm  = () => readingVC.cancelForm();
window.bibSaveBook    = () => {
  const title    = document.getElementById('bib-form-title')?.value  || '';
  const pages    = document.getElementById('bib-form-pages')?.value  || '';
  const author   = document.getElementById('bib-form-author')?.value || '';
  const coverUrl = document.getElementById('bib-form-cover')?.value  || '';
  const saved = readingVC.saveBook(title, pages, author, coverUrl);
  if (saved === false) {
    notifier.notify('Preencha título e número de páginas.', 'err');
    return;
  }
  if (saved === null) return;   // gravação falhou: o aviso já apareceu e o formulário continua aberto
  leituraRend.render(); // "livro atual" na aside pode ter mudado
};
window.bibEditBook  = (id) => readingVC.openEditForm(id);
window.bibCancelEdit = () => readingVC.cancelEdit();
window.bibSaveEdit  = (id) => {
  const title    = document.getElementById(`bib-edit-title-${id}`)?.value  || '';
  const pages    = document.getElementById(`bib-edit-pages-${id}`)?.value  || '';
  const author   = document.getElementById(`bib-edit-author-${id}`)?.value || '';
  const coverUrl = document.getElementById(`bib-edit-cover-${id}`)?.value  || '';
  readingVC.saveEdit(id, title, pages, author, coverUrl);
  leituraRend.render(); // título/progresso do "livro atual" pode ter mudado
};
window.bibRemoveBook = (id) => {
  if (confirm('Remover este livro? As resenhas desse livro também serão excluídas.')) {
    readingVC.removeBook(id);
    reviewUC.removeReviewsForBook(id); // exclusão em cascata (Regra #13)
    leituraRend.render(); // livro removido pode ter sido o "livro atual" exibido
  }
};
window.bibReopenBook = (id) => {
  readingVC.reopenBook(id);
  leituraRend.render();
};

// Busca, filtro, ordenação e alternância grade/lista da estante
window.bibSearch       = (q)    => readingVC.setQuery(q);
window.bibSetFilter    = (s)    => readingVC.setStatusFilter(s);
window.bibSetSort      = (s)    => readingVC.setSortBy(s);
window.bibSetViewMode  = (mode) => readingVC.setViewMode(mode);

// Painel de detalhe do livro
window.bibOpenDetail  = (id) => readingVC.openDetail(id);
window.bibCloseDetail = ()   => readingVC.closeDetail();

// Abas da Biblioteca (Estante / Resenhas)
window.bibSetTab = (tab) => readingVC.setTab(tab);

// ── Estante da Meta Anual ───────────────────────────────────────────────────
window.bibSetGoalYear      = (year) => readingVC.setGoalYear(year);
window.bibOpenGoalPicker   = ()     => readingVC.openGoalPicker();
window.bibCloseGoalPicker  = ()     => readingVC.closeGoalPicker();
window.bibSearchGoalPicker = (q)    => readingVC.searchGoalPicker(q);
window.bibAddToGoalShelf      = (bookId, year) => readingVC.addToGoalShelf(bookId, year);
window.bibRemoveFromGoalShelf = (bookId, year) => readingVC.removeFromGoalShelf(bookId, year);

// ── Resenhas ────────────────────────────────────────────────────────────────
function _reviewErrorMessage(error) {
  if (error === 'text') return 'O texto da resenha é obrigatório.';
  if (error === 'page') return 'Página inválida — precisa ser um número inteiro positivo, até o total de páginas do livro.';
  return 'Não foi possível salvar a resenha.';
}

window.bibOpenReviewForm   = () => readingVC.openReviewForm();
window.bibCancelReviewForm = () => readingVC.cancelReviewForm();
window.bibSaveReview = (bookId) => {
  const text    = document.getElementById('bib-review-text')?.value || '';
  const pageRaw = document.getElementById('bib-review-page')?.value || '';
  const page    = pageRaw.trim() === '' ? null : parseInt(pageRaw, 10);
  const result  = readingVC.saveReview(bookId, text, page);
  if (!result.success) notifier.notify(_reviewErrorMessage(result.error), 'err');
};

window.bibEditReview       = (id) => readingVC.openReviewEdit(id);
window.bibCancelReviewEdit = ()   => readingVC.cancelReviewEdit();
window.bibSaveReviewEdit = (id) => {
  const text    = document.getElementById(`bib-review-edit-text-${id}`)?.value || '';
  const pageRaw = document.getElementById(`bib-review-edit-page-${id}`)?.value || '';
  const page    = pageRaw.trim() === '' ? null : parseInt(pageRaw, 10);
  const result  = readingVC.saveReviewEdit(id, text, page);
  if (!result.success) notifier.notify(_reviewErrorMessage(result.error), 'err');
};
window.bibRemoveReview = (id) => {
  if (confirm('Excluir esta resenha?')) readingVC.removeReview(id);
};
window.bibSetReviewSort = (sort) => readingVC.setReviewSort(sort);

// Adicionar páginas via livro — sincroniza também o hábito diário de leitura
window.bibAddPages = (bookId, pages) => {
  // BUG-01 (auditoria): o registro no hábito "Leitura" não pode exceder o que
  // o livro realmente tem de páginas restantes — senão o Diário do Leitor
  // (Regra #15) grava páginas que não existem no livro, e o XP de progresso
  // do hábito é calculado sobre esse excesso fictício. calcPagesToApply()
  // (bookProgressCalculator.js) é a mesma conta que applyPages() usa pra
  // limitar pagesRead — fonte única de verdade sobre progresso real.
  const book      = bookUC.getBooks().find((b) => b.id === bookId);
  const realPages = calcPagesToApply(book, pages);

  // AUD-06: o livro é gravado primeiro. Se a gravação do livro (ou do bônus)
  // falhar, nada muda e as páginas também não entram no hábito "Leitura".
  // Com o livro gravado, sincroniza a meta diária; `silent` quando o livro
  // acabou de ser concluído, para o toast do bônus — mais raro e importante —
  // continuar visível (o toast é único, sem fila).
  // sourceBookId é só informativo (Diário do Leitor, Regra #15) — não entra
  // em nenhum cálculo de XP/checkpoint/ofensiva.
  const { bonusAwarded, xpResult, saved } = bookUC.addPages(bookId, pages);
  if (saved !== false && realPages > 0) {
    leituraUC.addAmount(realPages, { sourceBookId: bookId, silent: bonusAwarded });
  }
  leituraRend.render();
  readingVC.render();
  _renderInicioHabitsIfActive();
  // bonusAwarded: bônus de conclusão (+100 XP, uma vez por livro) já foi
  // concedido e notificado pelo próprio bookUC — só atualiza o painel do jogador.
  if (bonusAwarded) { playerRend.render(); playerRend.showXpFeedback(xpResult); }
};

// Troca manual de status (quero_ler | reading | done | abandonado)
window.bibSetStatus = (bookId, status) => {
  const { bonusAwarded, xpResult } = bookUC.setStatus(bookId, status);
  leituraRend.render();
  readingVC.render();
  if (bonusAwarded) { playerRend.render(); playerRend.showXpFeedback(xpResult); }
};

// Avaliação pessoal (1-5 estrelas)
window.bibSetRating = (bookId, stars) => {
  bookUC.setRating(bookId, stars);
  readingVC.render();
};
window.bibAddPagesManual = (bookId) => {
  const input = document.getElementById(`bib-pages-${bookId}`);
  const pages = parseInt(input?.value, 10);
  if (!pages || pages <= 0) return;
  window.bibAddPages(bookId, pages);
  if (input) input.value = '';
};
// Meta diária de leitura (edição inline na Biblioteca)
window.bibOpenDailySettings  = () => readingVC.openDailySettings();
window.bibCloseDailySettings = () => readingVC.closeDailySettings();
window.bibSaveDailySettings  = () => {
  const goal    = parseInt(document.getElementById('bib-daily-goal')?.value, 10);
  const enabled = document.getElementById('bib-daily-enabled')?.checked ?? true;
  readingVC.saveDailySettings(goal, enabled);
  leituraRend.render();
  _renderInicioHabitsIfActive();
  const mv = document.getElementById('missions-view');
  if (mv && mv.style.display !== 'none') missionsRend.render();
};

// Meta anual de livros (edição inline na Biblioteca)
window.bibOpenAnnualEdit  = () => readingVC.openAnnualEdit();
window.bibCloseAnnualEdit = () => readingVC.closeAnnualEdit();
window.bibSaveAnnualGoal  = () => {
  const n = parseInt(document.getElementById('bib-annual-goal')?.value, 10);
  readingVC.saveAnnualGoal(n);
  const mv = document.getElementById('missions-view');
  if (mv && mv.style.display !== 'none') missionsRend.render();
};


// ── Musculação — Fichas e Exercícios (Etapa 1) ───────────────────────────────

function _planErrorMessage(reason) {
  if (reason === 'name')      return 'Dê um nome pra ficha.';
  if (reason === 'exercises') return 'Adicione ao menos um exercício.';
  if (reason === 'exercise')  return 'Exercício inválido numa das linhas.';
  if (reason === 'sets')      return 'Séries precisam ser um número inteiro positivo.';
  if (reason === 'reps')      return 'Repetições precisam ser um número inteiro positivo.';
  if (reason === 'load')      return 'Carga de referência inválida.';
  return 'Não foi possível salvar a ficha.';
}

function _exerciseErrorMessage(reason) {
  if (reason === 'name')   return 'Dê um nome pro exercício.';
  if (reason === 'in_use') return 'Esse exercício está em uma ficha — arquive em vez de excluir.';
  return 'Não foi possível concluir a ação.';
}

window.mscSetTab = (tab) => workoutPlanVC.setTab(tab);

window.mscOpenCreateForm = () => workoutPlanVC.openCreateForm();
window.mscOpenEditForm   = (id) => workoutPlanVC.openEditForm(id);
window.mscCancelEditor   = () => workoutPlanVC.cancelEditor();
window.mscSaveEditor     = () => {
  const result = workoutPlanVC.saveEditor();
  if (!result.success) notifier.notify(_planErrorMessage(result.reason), 'err');
};
window.mscRemovePlan = (id) => {
  if (confirm('Excluir esta ficha?')) workoutPlanVC.removePlan(id);
};
window.mscMoveExercise = (idx, direction) => workoutPlanVC.moveExercise(idx, direction);
window.mscRemoveExerciseFromDraft = (idx) => workoutPlanVC.removeExerciseFromDraft(idx);

window.mscOpenPicker          = () => workoutPlanVC.openPicker();
window.mscClosePicker         = () => workoutPlanVC.closePicker();
window.mscSearchPicker        = (q) => workoutPlanVC.searchPicker(q);
window.mscSetPickerMuscleGroup = (g) => workoutPlanVC.setPickerMuscleGroup(g);
window.mscTogglePickerArchived = () => workoutPlanVC.togglePickerArchived();
window.mscSelectExerciseForPlan = (id) => workoutPlanVC.selectExerciseForPlan(id);

window.mscOpenManualExerciseForm   = () => workoutPlanVC.openManualExerciseForm();
window.mscCancelManualExerciseForm = () => workoutPlanVC.cancelManualExerciseForm();
// Toggle visual dos chips de grupo muscular — DOM puro, igual window.toggleStage().
window.mscToggleGroupChip = (el) => el.classList.toggle('selected');
window.mscSaveManualExercise = () => {
  const name      = document.getElementById('msc-manual-name')?.value || '';
  const equipment = document.getElementById('msc-manual-equipment')?.value || '';
  const groups    = Array.from(document.querySelectorAll('.msc-group-chip.selected')).map((el) => el.dataset.group);
  const result = workoutPlanVC.saveManualExercise(name, groups, equipment);
  if (!result.success) notifier.notify(_exerciseErrorMessage(result.reason), 'err');
};

window.mscArchiveExercise   = (id) => workoutPlanVC.archiveExercise(id);
window.mscUnarchiveExercise = (id) => workoutPlanVC.unarchiveExercise(id);
window.mscRemoveExerciseFromCatalog = (id) => {
  const result = workoutPlanVC.removeExerciseFromCatalog(id);
  if (!result.success) notifier.notify(_exerciseErrorMessage(result.reason), 'err');
};

// ── Musculação — Diário de Treino (Etapa 2) ──────────────────────────────────

function _sessionErrorMessage(reason) {
  if (reason === 'already_in_progress') return 'Já existe um treino em andamento — continue-o ou descarte antes de iniciar outro.';
  if (reason === 'notfound')      return 'Não foi possível encontrar o treino ou a ficha.';
  if (reason === 'not_active')    return 'Essa sessão não está em andamento — reabra primeiro.';
  if (reason === 'entry_notfound') return 'Exercício não encontrado nessa sessão.';
  if (reason === 'set_notfound')  return 'Série não encontrada.';
  if (reason === 'reps')          return 'Repetições precisam ser um número inteiro (0 ou mais).';
  if (reason === 'load')          return 'Carga inválida.';
  if (reason === 'unit')          return 'Informe a unidade da carga (ex: kg).';
  return 'Não foi possível concluir a ação.';
}

window.mscStartSessionFromPlan = (planId) => {
  const result = workoutSessionVC.startSessionFromPlan(planId);
  if (!result.success) notifier.notify(_sessionErrorMessage(result.reason), 'err');
};
window.mscStartAdhocSession = () => {
  const result = workoutSessionVC.startAdhocSession();
  if (!result.success) notifier.notify(_sessionErrorMessage(result.reason), 'err');
};

window.mscAddSet = (sessionId, exerciseId, entryIdx) => {
  const load = document.getElementById(`msc-set-new-load-${entryIdx}`)?.value;
  const unit = document.getElementById(`msc-set-new-unit-${entryIdx}`)?.value;
  const reps = document.getElementById(`msc-set-new-reps-${entryIdx}`)?.value;
  const result = workoutSessionVC.addSet(sessionId, exerciseId, {
    load: load === undefined || load === '' ? null : parseFloat(load),
    loadUnit: unit || null,
    reps: parseInt(reps, 10),
  });
  if (!result.success) notifier.notify(_sessionErrorMessage(result.reason), 'err');
};

window.mscUpdateSet = (sessionId, exerciseId, setId, entryIdx, setIdx) => {
  const load = document.getElementById(`msc-set-load-${entryIdx}-${setIdx}`)?.value;
  const unit = document.getElementById(`msc-set-unit-${entryIdx}-${setIdx}`)?.value;
  const reps = document.getElementById(`msc-set-reps-${entryIdx}-${setIdx}`)?.value;
  const result = workoutSessionVC.updateSet(sessionId, exerciseId, setId, {
    load: load === undefined || load === '' ? null : parseFloat(load),
    loadUnit: unit || null,
    reps: parseInt(reps, 10),
  });
  if (!result.success) notifier.notify(_sessionErrorMessage(result.reason), 'err');
};

window.mscRemoveSet = (sessionId, exerciseId, setId) => {
  const result = workoutSessionVC.removeSet(sessionId, exerciseId, setId);
  if (!result.success) notifier.notify(_sessionErrorMessage(result.reason), 'err');
};

window.mscOpenAddEntryPicker   = () => workoutSessionVC.openAddEntryPicker();
window.mscCloseAddEntryPicker  = () => workoutSessionVC.closeAddEntryPicker();
window.mscSearchAddEntryPicker = (q) => workoutSessionVC.searchAddEntryPicker(q);
window.mscSelectEntryExercise  = (id) => workoutSessionVC.selectEntryExercise(id);

window.mscReopenSession = (id) => {
  const result = workoutSessionVC.reopenSession(id);
  if (!result.success) notifier.notify(_sessionErrorMessage(result.reason), 'err');
};
window.mscDiscardSession = (id) => {
  if (!confirm('Descartar este treino em andamento? As séries registradas serão perdidas — essa ação não pode ser desfeita.')) return;
  const result = workoutSessionVC.discardSession(id);
  if (!result.success) notifier.notify(_sessionErrorMessage(result.reason), 'err');
};

/**
 * Finalizar treino + integração idempotente com o hábito Academia (Regra #18).
 * - needsHabitSync:false (já sincronizada antes) → não tenta de novo, sem erro.
 * - claimReward() retorna normalmente (success:true OU false) → markHabitSynced
 *   confirma a flag permanentemente; success:false aqui é ESPERADO (meta do
 *   dia já cumprida por outra via) — nenhum toast de erro.
 * - claimReward() lança uma exceção inesperada → NÃO chama markHabitSynced;
 *   a sessão continua elegível (reabrir + finalizar tenta de novo); usuário
 *   é avisado que o treino foi salvo mas a sincronização falhou.
 */
/**
 * Hábito "academia" é modo booleano (HABIT_CONFIGS.academia.mode === 'boolean')
 * — claimReward() só concede a recompensa se a meta diária já estiver
 * cumprida (todayAmt >= goalAmount). addAmount(1) é o pré-passo que garante
 * isso, igual ao que window.habitClaim já faz pra hábitos booleanos.
 *
 * ALT-04: a checagem pra decidir se chama addAmount(1) usa a QUANTIDADE
 * REAL já lançada hoje (`todayAmt < goalAmount`), nunca `claimedDate`.
 * `claimedDate` só é setado quando claimReward() TERMINA com sucesso — numa
 * retentativa após uma falha anterior (ex: exceção inesperada entre
 * addAmount() e claimReward(), ver mscFinishSession/_recoverPendingAcademia
 * Rewards), addAmount(1) já rodou e persistiu o lançamento de hoje, mas
 * claimedDate nunca chegou a ser setado — checar claimedDate faria
 * addAmount(1) rodar de novo e duplicar o amount bruto do dia, mesmo com o
 * XP continuando correto (claimReward() é idempotente por claimedDate).
 * Checar a quantidade real em vez disso torna a operação completa
 * (addAmount + claimReward) idempotente pra qualquer número de
 * retentativas no mesmo dia — não só a concessão de XP.
 * Não precisa tocar habitUseCases.js/xpCalculator.js/habitStreakCalculator.js:
 * calcTodayAmount já é importado e goalAmount já vem pronto em getData().
 */
function _claimAcademiaForSession() {
  const data = academiaUC.getData();
  const todayAmt = calcTodayAmount(data.logs, fmtD(new Date()));
  if (todayAmt < data.goalAmount && academiaUC.addAmount(1).saved === false) {
    return { success: false, saved: false };
  }
  return academiaUC.claimReward();
}

/**
 * Recuperação de recompensas pendentes do hábito Academia (ALT-03).
 * Uma sessão fica `finalizado` + `academiaHabitClaimed:false` só se a
 * última tentativa de sincronização lançou uma exceção inesperada (ver
 * finishSession/markHabitSynced em workoutSessionUseCases.js) — até agora
 * a única forma de resolver isso era o usuário reabrir e finalizar de novo
 * manualmente, sem nenhum aviso de que havia algo pendente. Chamada uma
 * vez no boot (init()): tenta sincronizar cada sessão pendente, na mesma
 * sequência segura já usada por mscFinishSession (try/catch — só confirma
 * a flag se claimReward() retornar normalmente). claimReward() já é
 * idempotente por claimedDate, então rodar isso em todo reload nunca
 * concede XP duplicado, mesmo que a recuperação seja tentada várias vezes
 * antes de ter sucesso. Sessões que continuarem pendentes depois disso
 * (ex: falha persistente) ficam com um indicador visual na lista de
 * "Sessões recentes" (workoutSessionController.js) — não ficam mais
 * silenciosamente perdidas.
 */
function _recoverPendingAcademiaRewards() {
  const pending = workoutSessionUC.getSessionsPendingHabitSync();
  if (pending.length === 0) return;

  let anyXpGranted = false;
  let lastXpResult = null;
  pending.forEach(({ id }) => {
    try {
      const { success, xpResult, saved } = _claimAcademiaForSession();
      // AUD-06: gravação recusada → continua pendente (tenta de novo no próximo boot).
      if (saved === false) return;
      workoutSessionUC.markHabitSynced(id);
      if (success) { anyXpGranted = true; lastXpResult = xpResult; }
    } catch {
      // Continua pendente — mesma sessão aparece de novo na próxima
      // recuperação (próximo boot) e com o indicador visual até lá.
    }
  });

  if (anyXpGranted) {
    playerRend.render();
    playerRend.showXpFeedback(lastXpResult);
  }
}

window.mscFinishSession = (id) => {
  const result = workoutSessionVC.finishSession(id);
  if (!result.success) { notifier.notify(_sessionErrorMessage(result.reason), 'err'); return; }

  if (result.needsHabitSync) {
    try {
      const { success, xpResult, saved } = _claimAcademiaForSession();
      // AUD-06: se a gravação foi recusada, o treino fica pendente de
      // sincronização (recuperado no próximo boot) em vez de perder a recompensa.
      if (saved === false) {
        notifier.notify('Treino finalizado, mas não foi possível salvar a recompensa da Academia — ela será tentada de novo ao reabrir o app.', 'err');
      } else {
        workoutSessionVC.markHabitSynced(id);
        if (success) { playerRend.render(); playerRend.showXpFeedback(xpResult); }
      }
    } catch (err) {
      notifier.notify('Treino finalizado, mas não foi possível sincronizar com o hábito Academia — reabra e finalize de novo pra tentar outra vez.', 'err');
    }
  }
  _renderSaudeIfActive();
  workoutPlanVC.render();
};

// ── Musculação — Evolução (Etapa 3) ──────────────────────────────────────────

window.mscSelectProgressExercise = (exerciseId) => workoutProgressVC.selectExercise(exerciseId);
window.mscBackToProgressList     = () => workoutProgressVC.backToList();
window.mscSetCompareA = (sessionId) => workoutProgressVC.setCompareA(sessionId);
window.mscSetCompareB = (sessionId) => workoutProgressVC.setCompareB(sessionId);


// ── Tema ─────────────────────────────────────────────────────────────────────
// A escolha de tema mora em Configurações (radios name="cfg-theme"), não
// mais na sidebar. _initTheme respeita localStorage 'theme' e só cai em
// prefers-color-scheme se não houver escolha salva — abrir Configurações
// nunca troca o tema sozinho, os radios apenas refletem o tema atual.

function _applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  document.querySelectorAll('input[name="cfg-theme"]').forEach(r => { r.checked = r.value === theme; });
}

// AUD-07: com o armazenamento bloqueado pelo navegador, acessar localStorage
// lança SecurityError. A preferência de tema não pode derrubar o boot: sem
// armazenamento, o tema vale só para a sessão (os repositórios já se protegem).
function _readThemePref() {
  try { return localStorage.getItem('theme'); } catch { return null; }
}

function _saveThemePref(theme) {
  if (!tabOwnership.canWrite()) return;   // AUD-05: aba sem controle não grava
  try { localStorage.setItem('theme', theme); } catch { /* armazenamento indisponível */ }
}

function _initTheme() {
  const saved = _readThemePref();
  const theme = saved || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  _applyTheme(theme);
}

window.toggleTheme = function () {
  const current = document.documentElement.getAttribute('data-theme') || 'dark';
  const next    = current === 'dark' ? 'light' : 'dark';
  _applyTheme(next);
  _saveThemePref(next);
};

window.setTheme = function (theme) {
  if (theme !== 'dark' && theme !== 'light') return;
  _applyTheme(theme);
  _saveThemePref(theme);
};


// ── Bootstrap ─────────────────────────────────────────────────────────────────

/**
 * Regra #11 (anti-colisão de IDs) estende-se além do sched_v2: livros,
 * resenhas, hábitos, eventos do Calendário, fichas de treino e exercícios
 * customizados da Musculação vivem em chaves de storage separadas e também
 * usam uid() — sem elevar o contador por eles aqui, um reload pode
 * reemitir um ID já usado por um registro existente nessas chaves (bug:
 * dois livros com o mesmo id fazem o painel de detalhe sempre abrir o
 * primeiro que bate no find(), não o livro clicado).
 */
function _raiseUidFloorFromAuxStorage() {
  // Defensivo: cada .load() devolve o que estiver salvo, sem validar forma —
  // se alguma chave estiver corrompida (ex: localStorage editado à mão) o
  // formato pode não ser um array. Isso roda no boot, então um throw aqui
  // trava o app inteiro — mais vale ignorar a fonte corrompida do que
  // quebrar a inicialização.
  const safeIds = (arr, pick) => (Array.isArray(arr) ? arr.map(pick).filter(Boolean) : []);

  try {
    const bookData  = bookRepo.load();
    const bookIds   = safeIds(bookData?.books, (b) => b.id);

    const reviewData = reviewRepo.load();
    const reviewIds   = safeIds(reviewData?.reviews, (r) => r.id);

    const calEvents = calRepo.load();
    const calIds    = safeIds(calEvents, (e) => e.id);

    const habitIds = [waterRepo, leituraRepo, academiaRepo, creatinaRepo]
      .flatMap((repo) => safeIds(repo.load()?.logs, (l) => l.id));

    const planData = planRepo.load();
    const planIds  = safeIds(planData?.plans, (p) => p.id);

    const exerciseData = exerciseRepo.load();
    const exerciseIds  = safeIds(exerciseData?.custom, (e) => e.id);
    // seed-* do DEFAULT_EXERCISE_CATALOG nunca entra aqui — são strings fixas,
    // nunca geradas por uid(), não participam do contador anti-colisão.

    const sessionData = sessionRepo.load();
    const sessions     = Array.isArray(sessionData?.sessions) ? sessionData.sessions : [];
    const sessionIds   = safeIds(sessions, (s) => s.id);
    // Séries (sets) também usam uid() — aninhadas dentro de entries[].sets[].
    const setIds = sessions.flatMap((s) =>
      (Array.isArray(s?.entries) ? s.entries : []).flatMap((e) => safeIds(e?.sets, (st) => st.id))
    );

    raiseUidFloor([...bookIds, ...reviewIds, ...calIds, ...habitIds, ...planIds, ...exerciseIds, ...sessionIds, ...setIds]);
  } catch {
    // Pior caso: contador não é elevado por essas fontes neste boot — ainda
    // assim mais seguro do que impedir o app de carregar.
  }
}

// Inicialização com efeitos persistentes (migração, recuperação, padrões).
// Só roda depois que a aba obteve o controle (start(), AUD-05).
function init() {
  const saved = repository.load();
  if (saved) setState({ ..._state, ...saved, player: { ...createPlayer(), ...saved.player } });
  // AUD-02: cria o registro de XP por unidade (uma vez) para estados antigos.
  sessionUC.ensureXpLedger();
  _raiseUidFloorFromAuxStorage();
  try { _recoverPendingAcademiaRewards(); } catch { /* nunca deve travar o boot por causa disso (ALT-03) */ }

  const today = new Date();
  if (!getState().cfg.start || !getState().cfg.exam) {
    const defaultExam = new Date(today);
    defaultExam.setDate(defaultExam.getDate() + 14);
    configUC.updateConfig({
      start: getState().cfg.start || fmtD(today),
      exam:  getState().cfg.exam  || fmtD(defaultExam),
    });
  }

  if (getState().tasks.length === 0) {
    taskUC.addTask({
      name: 'Matemática', priority: 'alta', difficulty: 'alta',
      hours: 4, stages: ['pesquisa', 'leitura', 'escrita', 'revisao'],
    });
  }

  // Início é sempre a tela de pouso, independente de já existir cronograma
  // gerado — o usuário escolhe pra onde ir a partir do hub. O wizard/
  // cronograma continuam com seu estado preservado (currentStep, schedule
  // etc.) e aparecem normalmente quando o usuário navega pra 'cronograma'.
  emblemRend.render();
  window.navTo('dashboard');
  if (!getState().player.hasChosenClass) window.openClassPicker();
}

// ── Controle de aba (AUD-05) ─────────────────────────────────────────────────
// Uma aba sem o controle não carrega o estado nem grava nada: mostra a tela
// de bloqueio. "Usar nesta aba" recarrega a página pedindo a trava com steal,
// para assumir SEMPRE a partir do estado atual do armazenamento.

const TAKEOVER_FLAG = 'tf_takeover';
const _TAB_LOCK_TEXT = {
  locked: ['O TempoFoco está aberto em outra aba',
    'Para não perder progresso, só uma aba pode usar o TempoFoco por vez. Continue na outra aba ou use esta — a outra será pausada.'],
  paused: ['Esta aba foi pausada',
    'O TempoFoco foi aberto em outra aba, e esta parou de salvar para não apagar o que for feito lá. Para voltar a usar aqui, a página será recarregada com os dados atuais.'],
};

function _setAppState(state) { document.documentElement.dataset.appState = state; }

function _showTabLock(kind) {
  const [title, text] = _TAB_LOCK_TEXT[kind];
  document.getElementById('tab-lock-title').textContent = title;
  document.getElementById('tab-lock-text').textContent  = text;
  const el = document.getElementById('tab-lock');
  el.hidden = false;
  el.querySelector('button')?.focus();
}

window.takeOverTab = () => {
  try { sessionStorage.setItem(TAKEOVER_FLAG, '1'); } catch { /* sem sessionStorage: recarrega e tenta normal */ }
  location.reload();
};

// Perdeu o controle: nenhum Pomodoro pode terminar (e gravar) aqui; o portão
// canWrite() já recusa qualquer gravação, inclusive de callbacks atrasados.
tabOwnership.onLost(() => {
  timer.stop();
  _setAppState('paused');
  _showTabLock('paused');
});

(async function start() {
  _setAppState('starting');
  _initTheme();                                    // só leitura
  let steal = false;
  try {
    steal = sessionStorage.getItem(TAKEOVER_FLAG) === '1';
    sessionStorage.removeItem(TAKEOVER_FLAG);
  } catch { /* sessionStorage indisponível */ }

  if (!(await tabOwnership.acquire({ steal }))) {
    _setAppState('locked');
    _showTabLock('locked');
    return;
  }
  if (!tabOwnership.isProtected) document.getElementById('tab-unprotected').hidden = false;
  try {
    init();
    _setAppState('ready');
  } catch (err) {
    tabOwnership.release();                        // não bloqueia as outras abas
    _setAppState('error');
    throw err;
  }
})();
