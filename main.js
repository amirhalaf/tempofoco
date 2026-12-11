// ── Composition Root ──────────────────────────────────────────────────────────
// Único arquivo que conhece todas as camadas.
// Responsabilidade: instanciar, injetar dependências e expor handlers globais.

import { fmtD, raiseUidFloor, esc, newId } from './shared/index.js';
import { calcTodayAmount, sessionHabitDate } from './domain/services/habitStreakCalculator.js';
import { xpBarPct }                      from './domain/services/xpCalculator.js';
import { calcPagesToApply }              from './domain/services/bookProgressCalculator.js';
import { validateGoal }                  from './domain/services/goalValidator.js';
import { validateManualAmount }          from './domain/services/manualAmountValidator.js';
import { XP_CONFIG, HABIT_CONFIGS, ANNUAL_BOOK_GOAL } from './shared/constants.js';
import { createPlayer, PLAYER_CLASSES } from './domain/index.js';
import { resolveScope, scopedKey }      from './domain/services/storageScope.js';
import { orderByPath, resolveFocusPath } from './domain/services/focusPath.js';
import { SUPABASE_URL, SUPABASE_ANON_KEY, ACCOUNT_FLAG_PARAM } from './shared/supabaseConfig.js';
import { createSyncController, syncLabel } from './adapters/driving/syncController.js';

import {
  createLocalStorageRepository,
  createDomNotifier,
  createCalendarRepository,
  createHabitRepository,
  createBookRepository,
  createReviewRepository,
  createExerciseRepository,
  createWorkoutPlanRepository,
  createWorkoutSessionRepository,
  createStorageFailureAlert,
  createTabOwnership,
  readStorageSnapshot,
  createXpLedgerRepository,
  createAuthSession,
  createCardioRepository,
  createIndexedDbSyncStore,
  createLocalSyncSource,
} from './adapters/driven/index.js';

import {
  makePlayerUseCases,
  makeXpLedgerUseCases,
  makeHabitUseCases,
  makeBookUseCases,
  makeReviewUseCases,
  makeReadingHistoryUseCases,
  makeWorkoutPlanUseCases,
  makeExerciseUseCases,
  makeWorkoutSessionUseCases,
  makeWorkoutProgressUseCases,
  makeCardioUseCases,
  makeSyncUseCases,
} from './application/index.js';

import {
  createSidebarController,
  createPlayerRenderer,
  createClassEmblemRenderer,
  createOnboardingRenderer,
  createPathSettingsRenderer,
  createPathPersonalizer,
  installKeyboardActivation,
  createDiaryRenderer,
  createCalendarRenderer,
  createCalendarViewController,
  createWaterRenderer,
  pickGoalPreset,
  syncGoalPresets,
  createMissionsRenderer,
  createLeituraRenderer,
  createReadingViewController,
  createHabitRenderer,
  createWorkoutPlanController,
  createWorkoutSessionController,
  createWorkoutProgressController,
  createBackupExporter,
  createXpMigrationRenderer,
  createCardioRenderer,
  createAccountRenderer,
} from './adapters/driving/ui/index.js';


// ── Estado da aplicação ───────────────────────────────────────────────────────

let _currentView = 'dashboard';

// Só o jogador. Campos antigos do cronograma que estejam em sched_v2 entram pelo
// spread em init() e continuam sendo gravados como estão, sem ninguém os ler.
let _state = {
  player: createPlayer(),
};

const getState = () => _state;
const setState = (next) => { _state = next; };


// ── Infraestrutura ────────────────────────────────────────────────────────────

const notifier    = createDomNotifier();
// AUD-05: só a aba que tem o controle grava. canWrite() é o portão síncrono
// de TODA gravação do app (repositórios, diário, tema).
const tabOwnership = createTabOwnership();

// Etapa 7 (Regra #26): espaço de nomes do armazenamento, escolhido no boot e
// fixo até a página recarregar. Sem provedor de sessão (o app publicado nesta
// etapa: sem autenticação, sem rede) o escopo é `local` e as chaves são as de
// sempre. Com uma sessão de conta (só a flag de teste liga isto, ver
// authSession.js), toda chave vira `acct:<id>:<chave>` — a conta nunca lê nem
// grava chaves locais ou de outra conta. Sessão ilegível → `blocked`: nada é
// resolvido e o app não abre (falha fechada, sem cair no modo local).
//
// Etapa 10: o provedor real é o Supabase Auth, SÓ com o modo conta (beta)
// ligado por `?conta=1` na URL e com o projeto configurado
// (shared/supabaseConfig.js). Sem isso o app é exatamente o de antes: o módulo
// do Supabase nem é importado e nada sai para a rede. A volta de um link de
// e-mail (?code=…, PKCE) é lida aqui, antes de decidir o escopo.
const _accountMode = (() => {
  try { return new URLSearchParams(location.search).has(ACCOUNT_FLAG_PARAM); } catch { return false; }
})();
let accountAuth   = null;
let _authRedirect = null;
if (_accountMode && !globalThis.__TEMPOFOCO_TEST_AUTH__) {
  const cfg = globalThis.__TEMPOFOCO_TEST_SUPABASE__ ?? { url: SUPABASE_URL, anonKey: SUPABASE_ANON_KEY };
  if (cfg.url && cfg.anonKey) {
    try {
      const { createSupabaseAuth } = await import('./adapters/driven/supabaseAuth.js');
      accountAuth   = createSupabaseAuth({ url: cfg.url, anonKey: cfg.anonKey });
      _authRedirect = await accountAuth.consumeRedirect();   // PKCE: troca o ?code= pela sessão
    } catch { accountAuth = null; }   // sem o módulo: segue local, a seção Conta avisa
  }
}
const authSession  = createAuthSession(globalThis.__TEMPOFOCO_TEST_AUTH__ ?? accountAuth ?? undefined);
const storageScope = resolveScope(authSession);
const keyFor       = (logicalKey) => scopedKey(storageScope, logicalKey);
// Fecha as gravações deste escopo de vez (sessão trocada: a página recarrega).
let _scopeOpen = storageScope.mode !== 'blocked';
const canWrite = () => _scopeOpen && tabOwnership.canWrite();
// Etapa 11c: sincronização da conta (null no modo local e sem login). Toda
// gravação do app passa pelo portão, então é ele que avisa "há algo a enviar".
let _sync = null;
const canWriteAndSync = () => {
  const ok = canWrite();
  if (ok) _sync?.controller.soon();
  return ok;
};

// AUD-06: todo repositório avisa (uma vez por operação) quando o navegador
// recusa uma gravação — nenhuma falha de gravação fica silenciosa.
const storage     = {
  onSaveError: createStorageFailureAlert(notifier).onSaveError,
  canWrite: canWriteAndSync,
  keyFor,
};
const repository  = createLocalStorageRepository(storage);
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
const xpLedgerRepo = createXpLedgerRepository(storage);
const cardioRepo   = createCardioRepository(storage);


// ── Use cases ─────────────────────────────────────────────────────────────────

// Livro-razão de XP (Etapa 5, Regra #24). Até a migração ser revisada e
// confirmada em Configurações, o XP segue o caminho antigo (sched_v2). As
// fontes de "já pago" (hábitos e livros) são lidas só na hora da prévia.
const xpLedgerUC = makeXpLedgerUseCases({
  ledgerRepository: xpLedgerRepo,
  stateRepository:  repository,
  readStateText: () => {
    const snap = readStorageSnapshot(['sched_v2'], keyFor);
    return snap.ok ? { ok: true, text: snap.raw.sched_v2 } : { ok: false };
  },
  getState, setState, notifier, newId,
  readPaidSources: () => ({
    habits: Object.entries(_habitUCMap).map(([id, uc]) => ({ id, data: uc.getData() })),
    books:  bookUC.getBooks(),
  }),
});

const ctx = { getState, setState, repository, notifier, xpLedger: xpLedgerUC };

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
// Cardio V1 — corridas e caminhadas (chave própria cardio_v1). Não recebe
// playerUC nem hábitos: não concede XP e não marca hábito nenhum.
const cardioUC = makeCardioUseCases({ repository: cardioRepo });


// ── Renderers ───────────────────────────────────────────

const sidebarCtrl = createSidebarController();
const playerRend  = createPlayerRenderer({ getState, useCases: { playerUC }, onNameChange: () => _renderInicioGreeting() });
const emblemRend  = createClassEmblemRenderer({ getState });
// AUD-09: Enter/Espaço nos blocos compostos com role="button" (botões nativos já funcionam).
installKeyboardActivation(document);

// Instâncias da tela Início (hub) — mesmos habitUC/config de sempre (Água e
// Leitura), só um container diferente. Mesmo padrão já usado pra Saúde
// (saudeWaterRend etc.): a fonte de dados é uma só (waterUC/leituraUC); só a
// superfície de apresentação muda.
const inicioWaterRend   = createWaterRenderer({ habitUC: waterUC, config: HABIT_CONFIGS.water, containerId: 'inicio-water-card' });
const inicioLeituraRend = createLeituraRenderer({ habitUC: leituraUC, config: HABIT_CONFIGS.leitura, bookUC, containerId: 'inicio-leitura-card' });

// Instâncias da tela Saúde — mesmo renderer, containerId diferente
const saudeWaterRend    = createWaterRenderer({ habitUC: waterUC,     config: HABIT_CONFIGS.water,    containerId: 'saude-water-card'    });
const saudeCreatinaRend = createHabitRenderer({ habitUC: creatinhaUC, config: HABIT_CONFIGS.creatina, containerId: 'saude-creatina-card'  });
// Instâncias da tela Treino (Cardio e o hábito Academia)
const treinoAcademiaRend = createHabitRenderer({ habitUC: academiaUC, config: HABIT_CONFIGS.academia, containerId: 'treino-academia-card' });
const treinoCardioRend   = createCardioRenderer({ cardioUC, notifier, containerId: 'treino-cardio' });
// Etapa 10: seção Conta (beta) em Configurações, só com ?conta=1. Entrar ou sair
// troca o escopo do armazenamento: fecha as gravações e recarrega (Regra #26).
const accountRend = createAccountRenderer({
  auth: accountAuth,
  notifier,
  onScopeChange: () => { _scopeOpen = false; _sync?.controller.stop(); location.reload(); },
  syncText: () => (_sync ? syncLabel(_sync.controller.status()).text : null),
  // depois da nova senha: o onboarding (fechado para a troca) volta se faltar
  onRecovered: () => { if (!getState().player.hasChosenClass) onboardingRend.open(); },
});
// Link de e-mail aberto na MESMA aba (só o # muda, a página não recarrega):
// recarrega para que o boot leia o token antes de decidir o escopo.
if (accountAuth) {
  window.addEventListener('hashchange', () => {
    if (/[#&](access_token|error|error_code)=/.test(location.hash)) { _scopeOpen = false; location.reload(); }
  });
}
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

// O4 — personalização visual pelo caminho de desenvolvimento (só ordem e
// destaque; nada é gravado nem escondido). Equilíbrio/sem caminho = ordem atual.
const pathPersonalizer = createPathPersonalizer({ getState });

const missionsRend = createMissionsRenderer({
  habitSources: () => orderByPath([
    { config: HABIT_CONFIGS.water,    habitUC: waterUC    },
    { config: HABIT_CONFIGS.leitura,  habitUC: leituraUC  },
    { config: HABIT_CONFIGS.academia, habitUC: academiaUC },
    { config: HABIT_CONFIGS.creatina, habitUC: creatinhaUC },
  ].filter(({ habitUC }) => habitUC.getData().enabled), resolveFocusPath(getState().player), (s) => s.config.id),
  annualSources: () => [
    bookUC.getAnnualStats(),
  ],
  isPriority: (habitId) => pathPersonalizer.priorities().includes(habitId),
});

const diaryRend = createDiaryRenderer({ canWrite: canWriteAndSync, keyFor });
// Defensivo: as Anotações não devem conseguir travar a navegação caso algo
// inesperado aconteça aqui — mesmo com diary_v1 já endurecido contra formato
// corrompido, mais vale perder só a lista do que travar a tela.
function _renderDiarySafely() {
  try { diaryRend.render(); } catch { /* ver comentário acima */ }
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

// ── Helpers de visibilidade ───────────────────────────────

// O cabeçalho do TempoFoco só aparece em Configurações (o Início tem o próprio).
function _setHeaderVisible(show) {
  const header = document.querySelector('.wrap > header');
  if (header) header.style.display = show ? '' : 'none';
}

// ── Início (hub) ──────────────────────────────────────────────────────────
// Água e Leitura reaproveitam waterUC/leituraUC (mesma fonte de dados da
// Saúde) — só a superfície de renderização muda. Mesmo padrão de
// saudeWaterRend/saudeCreatinaRend.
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
  pathPersonalizer.applyInicio();   // O4: ordem/destaque pelo caminho e selo/convite
}
/**
 * Estatísticas do hub — 4 números reais, sem inventar métricas novas:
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
  const metToday      = enabledHabits.filter((data) => data.claimedDate === today || calcTodayAmount(data.logs, today) >= data.goalAmount).length;
  const bestCurrentStreak = enabledHabits.reduce((max, data) => Math.max(max, data.streak ?? 0), 0);

  el.innerHTML = `
    <div class="inicio-stat-card">
      <div class="inicio-stat-icon">⭐</div>
      <div class="inicio-stat-value">${esc(player.level)}</div>
      <div class="inicio-stat-label">Nível</div>
    </div>
    <div class="inicio-stat-card">
      <div class="inicio-stat-icon">✨</div>
      <div class="inicio-stat-value">${esc(player.xp)}<span class="inicio-stat-value-sub">&thinsp;/&thinsp;${xpNeed}</span></div>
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
  if (_currentView !== 'dashboard') return;
  _renderInicioHabits();
  _renderInicioStats();
  // O XP pode ter mudado (água, páginas): a barra acompanha o número. Não
  // interrompe quem está editando o nome no próprio cartão.
  if (!document.querySelector('#player-card .player-name-input')) playerRend.render();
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
  xpMigrationRend.renderBanner();
  _renderInicioGreeting();
  _renderInicioHabits();
  _renderInicioStats();
}

function _renderSaudeView() {
  [
    { uc: waterUC,     rend: saudeWaterRend,    cardId: 'saude-water-card'    },
    { uc: creatinhaUC, rend: saudeCreatinaRend, cardId: 'saude-creatina-card' },
  ].forEach(({ uc, rend, cardId }) => {
    const card    = document.getElementById(cardId);
    const enabled = uc.getData().enabled;
    if (card) card.style.display = enabled ? '' : 'none';
    if (enabled) rend.render();
  });
}

// Treino: Cardio (não é hábito: não some quando um hábito é desativado; só lê,
// o formulário não é refeito) e o hábito Academia. O antigo módulo Musculação
// (fichas, sessões, evolução) continua no código e nos dados, sem entrada na
// navegação — a rota 'musculacao' ainda existe, só não há botão para ela.
function _renderTreinoView() {
  treinoCardioRend.render();
  const card    = document.getElementById('treino-academia-card');
  const enabled = academiaUC.getData().enabled;
  if (card) card.style.display = enabled ? '' : 'none';
  if (enabled) treinoAcademiaRend.render();
}

// Telas com cartões de hábito além do Início e das Missões.
function _renderSaudeIfActive() {
  if (_currentView === 'saude')  _renderSaudeView();
  if (_currentView === 'treino') _renderTreinoView();
}

// Oculta todas as views principais antes de mostrar a nova
function _hideAllViews() {
  ['inicio-view', 'missions-view', 'calendar-view', 'saude-view', 'treino-view', 'biblioteca-view', 'musculacao-view', 'perfil-view', 'notes-view', 'config-view'].forEach(id => {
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
  // A barra usa a cor da classe, como no cartão do Início (lá as variáveis ficam no próprio cartão).
  const cls    = PLAYER_CLASSES[p.playerClass] || PLAYER_CLASSES.mago;
  const wData  = waterUC.getData();
  const lData  = leituraUC.getData();
  const aData  = academiaUC.getData();
  const cData  = creatinhaUC.getData();
  const stats  = bookUC.getAnnualStats();

  function _streakCell(icon, label, streak, best) {
    return `<div>
      <div style="font-size:1.5rem;font-weight:800">${icon} ${esc(streak ?? 0)}</div>
      <div style="font-size:.73rem;color:var(--muted)">${label} — atual</div>
      <div style="font-size:.7rem;color:var(--muted)">🏆 ${esc(best ?? 0)} dias (recorde)</div>
    </div>`;
  }

  el.innerHTML = `
    <div class="sched-header"><h2>👤 Perfil</h2></div>
    <div class="perfil-inner">
      <div class="card" style="margin-bottom:14px">
        <div class="ctitle" style="margin-bottom:10px">${PLAYER_CLASSES[p.playerClass]?.icon || '⚔️'} ${esc(p.name || 'Aventureiro')}</div>
        <div style="font-size:.8rem;color:var(--muted);margin-bottom:10px">${PLAYER_CLASSES[p.playerClass]?.label || 'Classe não escolhida'}</div>
        <div style="display:flex;justify-content:space-between;font-size:.78rem;color:var(--muted);margin-bottom:5px">
          <span>Nível ${esc(p.level)}</span><span>${esc(p.xp)} / ${xpNeed} XP</span>
        </div>
        <div class="player-xp-track" style="margin-bottom:14px;--cls-fill:${cls.colorFill}">
          <div class="player-xp-fill" style="width:${xpBarPct(p)}%"></div>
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
        <div style="font-size:1.5rem;font-weight:800;margin:8px 0">${stats.completed} / ${esc(stats.goal)} livros</div>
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
  // Formulário da Água aberto em outra tela não sobrevive à troca (guardaria um valor velho).
  inicioWaterRend.resetSettings();
  saudeWaterRend.resetSettings();
  sidebarCtrl.setActive(view);
  sidebarCtrl.close();
  _hideAllViews();
  // Largura própria do hub (até 1400px) só quando o Início está ativo —
  // classe aplicada em .wrap, sem tocar a regra base usada pelas demais páginas.
  document.querySelector('.wrap')?.classList.toggle('wrap--inicio', view === 'dashboard');

  switch (view) {
    case 'dashboard':
      _setHeaderVisible(false);
      document.getElementById('inicio-view').style.display = 'block';
      _renderInicioHub();
      break;

    case 'calendario':
      _setHeaderVisible(false);
      calViewController.showView();
      break;

    case 'missoes':
      _setHeaderVisible(false);
      missionsRend.showView();
      break;

    case 'saude':
      _setHeaderVisible(false);
      document.getElementById('saude-view').style.display = 'block';
      _renderSaudeView();
      break;

    case 'treino':
      _setHeaderVisible(false);
      document.getElementById('treino-view').style.display = 'block';
      _renderTreinoView();
      break;

    case 'biblioteca':
      _setHeaderVisible(false);
      readingVC.showView();
      break;

    case 'musculacao':
      _setHeaderVisible(false);
      workoutPlanVC.showView();
      break;

    case 'perfil':
      _setHeaderVisible(false);
      _renderPerfilView();
      document.getElementById('perfil-view').style.display = 'block';
      break;

    case 'anotacoes':
      _setHeaderVisible(false);
      document.getElementById('notes-view').style.display = 'block';
      _renderDiarySafely();
      break;

    case 'config':
      _setHeaderVisible(true);
      document.getElementById('config-view').style.display = 'block';
      _syncHabitToggles();   // o hábito pode ter sido ligado/desligado em outra tela
      pathSettingsRend.open();
      xpMigrationRend.renderBox();
      if (_accountMode) accountRend.render();
      break;
  }
};

// Configurações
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

// Jogador / Classe
// F2: na troca de classe dá para desistir (Cancelar, Esc ou clique fora) e a
// classe atual fica como está. Na primeira escolha (sem classe ainda) o seletor
// continua obrigatório: sem Cancelar, e Esc/clique fora não fazem nada.
const _classPickerEl = () => document.getElementById('class-picker-modal');
const _classPickerOpen = () => _classPickerEl()?.style.display === 'flex';
const _canCancelClassPicker = () => getState().player.hasChosenClass === true;
window.openClassPicker  = () => {
  const cancel = document.getElementById('class-picker-cancel');
  if (cancel) cancel.hidden = !_canCancelClassPicker();
  _classPickerEl().style.display = 'flex';
};
window.closeClassPicker = () => { _classPickerEl().style.display = ''; };
const _dismissClassPicker = () => {
  if (_classPickerOpen() && _canCancelClassPicker()) window.closeClassPicker();
};
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') _dismissClassPicker(); });
_classPickerEl()?.addEventListener('click', (e) => { if (e.target === e.currentTarget) _dismissClassPicker(); });
// Se a classe não for gravada (AUD-06), nada muda na tela e o aviso de erro
// aparece. O seletor fecha mesmo assim: ele não tem botão de fechar, e com o
// armazenamento bloqueado (AUD-07) prenderia a pessoa. Sem classe gravada, ele
// reaparece no próximo carregamento.
window.selectClass      = (cls) => {
  playerUC.setClass(cls);
  playerRend.render(); emblemRend.render();
  window.closeClassPicker();
};

// Onboarding RPG (O2): primeiro acesso = introdução → caminho → classe. Grava
// caminho e classe juntos (completeOnboarding). Obrigatório: sem fechar, e Esc
// ou clique fora não fazem nada. Se a gravação falhar, o aviso de erro aparece,
// nada é aplicado e o modal fecha (não prende); ele volta no próximo carregamento.
const onboardingRend = createOnboardingRenderer({
  useCases:   { playerUC },
  onComplete: () => { playerRend.render(); emblemRend.render(); pathPersonalizer.applyInicio(); },
});
window.onbStart      = ()    => onboardingRend.start();
window.onbChoosePath  = (id)  => onboardingRend.choosePath(id);
window.onbBack        = ()    => onboardingRend.back();
window.onbChooseClass = (cls) => onboardingRend.chooseClass(cls);

// Caminho de desenvolvimento em Configurações (O3): troca livre via setPath;
// só muda player.focusPath. Falha ao gravar → aviso de erro e a seleção antiga
// continua marcada (a seção é redesenhada a partir do estado).
const pathSettingsRend = createPathSettingsRenderer({ getState, useCases: { playerUC } });
window.choosePathSetting = (id) => pathSettingsRend.choose(id);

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
// Metas personalizadas: valor inválido → aviso, nada é gravado e o formulário
// continua aberto. Manter a meta atual sempre vale, mesmo fora dos limites de
// hoje (ex.: uma meta antiga menor que o mínimo).
function _readGoal(input, limits, current) {
  if (Number(input.value) === current && input.value !== '') return current;
  const r = validateGoal(input.value, { ...limits, badInput: input.validity?.badInput === true });
  if (!r.ok) {
    notifier.notify(r.message, 'err');
    input.setAttribute('aria-invalid', 'true');
    input.focus();
    return null;
  }
  return r.value;
}
window.goalPick = (inputId, value) => pickGoalPreset(inputId, value);
window.goalSync = (inputId) => syncGoalPresets(inputId);

// Roteado por _currentView: o cartão só existe na Saúde e no Início.
function _activeWaterRend() {
  return _currentView === 'saude' ? saudeWaterRend : inicioWaterRend;
}
window.waterOpenSettings  = () => _activeWaterRend().openSettings();
window.waterCloseSettings = () => _activeWaterRend().closeSettings();
window.waterSaveSettings  = () => {
  const inputs  = _activeWaterRend().settingsInputs();   // sempre do cartão da tela atual
  if (!inputs.goal) return;
  const data    = waterUC.getData();
  const goal    = _readGoal(inputs.goal, { min: HABIT_CONFIGS.water.goalMin, max: HABIT_CONFIGS.water.goalMax, unit: 'ml' }, data.goalAmount);
  if (goal === null) return;
  const enabled = inputs.enabled?.checked ?? true;
  // Falha ao gravar: o aviso já apareceu e o formulário continua aberto.
  if (goal !== data.settings?.goalAmount && !waterUC.setGoal(goal)) return;
  if (enabled !== data.enabled && !waterUC.setEnabled(enabled)) return;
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
      return;                                // nada gravado: não tenta resgatar (AUD-06)
    }
  }
  const { success, xpResult } = uc.claimReward();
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

// F4: registro digitado à mão (água e leitura). Valor inválido → aviso, nada
// é gravado nem redesenhado, e o que foi digitado fica no campo para corrigir.
function _readManualAmount(input, cfg) {
  const r = validateManualAmount(input?.value ?? '', {
    max: cfg.manualMax, unit: cfg.manualUnit, badInput: input?.validity?.badInput === true,
  });
  if (!r.ok) {
    notifier.notify(r.message, 'err');
    input?.setAttribute('aria-invalid', 'true');
    input?.focus();
    return null;
  }
  input?.removeAttribute('aria-invalid');
  return r.value;
}

// ── Cardio V1 (Treino) ────────────────────────────────────────────────────────
window.cardioSubmit = () => { treinoCardioRend.submit(); };
window.cardioEdit = (id) => { treinoCardioRend.startEdit(id); };
window.cardioCancelEdit = () => { treinoCardioRend.cancelEdit(); };
window.cardioDelete = (id) => { treinoCardioRend.remove(id); };
window.cardioFilter = (type) => { treinoCardioRend.setFilter(type); };

// ── Conta (beta, Etapa 10) ────────────────────────────────────────────────────
window.accountShow    = (mode) => { accountRend.show(mode); };
window.accountSubmit  = (kind) => { accountRend.submit(kind); };
window.accountSignOut = () => { accountRend.signOut(); };
window.syncNow        = () => { _sync?.controller.run(); };

// ── Ofensiva da Água ──────────────────────────────────────────────────────────
window.waterAdd = (amount) => { waterUC.addAmount(amount); _renderSaudeIfActive(); _renderInicioHabitsIfActive(); };
window.waterAddManual = (inputId) => {
  const input = document.getElementById(inputId);
  const amount = _readManualAmount(input, HABIT_CONFIGS.water);
  if (amount === null) return;
  waterUC.addAmount(amount);
  if (input) input.value = '';
  _renderSaudeIfActive();
  _renderInicioHabitsIfActive();
};
window.waterRemoveLog = (id) => { waterUC.removeLog(id); _renderSaudeIfActive(); _renderInicioHabitsIfActive(); };
window.waterClaim = () => {
  const { success, xpResult } = waterUC.claimReward();
  _renderSaudeIfActive();
  _renderInicioHabitsIfActive();
  if (success) { playerRend.render(); playerRend.showXpFeedback(xpResult); }
};

// ── Ofensiva de Leitura ───────────────────────────────────────────────────────
// Páginas sempre pertencem a um livro em leitura: o cartão registra no livro
// atual, pelo mesmo caminho da Biblioteca (bibAddPages).
window.leituraAdd = (amount) => {
  const book = bookUC.getCurrentBook();
  if (!book) {
    notifier.notify('Adicione um livro em leitura para registrar páginas.', 'err');
    _renderInicioHabitsIfActive();
    return;
  }
  window.bibAddPages(book.id, amount);
};
window.leituraAddManual = () => {
  const input  = document.getElementById('leitura-custom-amt');
  const amount = _readManualAmount(input, HABIT_CONFIGS.leitura);
  if (amount === null) return;
  if (input) input.value = '';
  window.leituraAdd(amount);
};
window.leituraClaim = () => {
  const { success, xpResult } = leituraUC.claimReward();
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
};
window.bibEditBook  = (id) => readingVC.openEditForm(id);
window.bibCancelEdit = () => readingVC.cancelEdit();
window.bibSaveEdit  = (id) => {
  const title    = document.getElementById(`bib-edit-title-${id}`)?.value  || '';
  const pages    = document.getElementById(`bib-edit-pages-${id}`)?.value  || '';
  const author   = document.getElementById(`bib-edit-author-${id}`)?.value || '';
  const coverUrl = document.getElementById(`bib-edit-cover-${id}`)?.value  || '';
  readingVC.saveEdit(id, title, pages, author, coverUrl);
};
window.bibRemoveBook = (id) => {
  if (confirm('Remover este livro? As resenhas desse livro também serão excluídas.')) {
    readingVC.removeBook(id);
    reviewUC.removeReviewsForBook(id); // exclusão em cascata (Regra #13)
  }
};
window.bibReopenBook = (id) => {
  readingVC.reopenBook(id);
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
  if (book?.status !== 'reading') {
    notifier.notify('Só dá para registrar páginas em um livro em leitura.', 'err');
    readingVC.render();
    _renderInicioHabitsIfActive();
    return;
  }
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
  readingVC.render();
  _renderInicioHabitsIfActive();
  // bonusAwarded: bônus de conclusão (+100 XP, uma vez por livro) já foi
  // concedido e notificado pelo próprio bookUC — só atualiza o painel do jogador.
  if (bonusAwarded) { playerRend.render(); playerRend.showXpFeedback(xpResult); }
};

// Troca manual de status (quero_ler | reading | done | abandonado)
window.bibSetStatus = (bookId, status) => {
  const { bonusAwarded, xpResult } = bookUC.setStatus(bookId, status);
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
  const pages = _readManualAmount(input, HABIT_CONFIGS.leitura);
  if (pages === null) return;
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
  _renderInicioHabitsIfActive();
  const mv = document.getElementById('missions-view');
  if (mv && mv.style.display !== 'none') missionsRend.render();
};

// Meta anual de livros (edição inline na Biblioteca)
window.bibOpenAnnualEdit  = () => readingVC.openAnnualEdit();
window.bibCloseAnnualEdit = () => readingVC.closeAnnualEdit();
window.bibSaveAnnualGoal  = () => {
  const input = document.getElementById('bib-annual-goal');
  if (!input) return;
  const n = _readGoal(input, ANNUAL_BOOK_GOAL, bookUC.getAnnualStats().goal);
  if (n === null) return;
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
  const hasLoad = load !== undefined && load !== '';
  const result = workoutSessionVC.addSet(sessionId, exerciseId, {
    load: hasLoad ? parseFloat(load) : null,
    // A unidade vem pré-preenchida (F1); série sem carga continua sem unidade.
    loadUnit: hasLoad ? (unit || null) : null,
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
 *
 * Etapa 2b (AUD-17): a Academia vale para o DIA DA SESSÃO, não para o dia em
 * que a recompensa é processada. Antes, a recuperação no boot creditava em
 * "hoje" um treino de outro dia: o dia real ficava sem registro, hoje
 * aparecia concluído sem treino e a ofensiva via um buraco. Treino de hoje
 * segue o caminho de sempre (addAmount + claimReward); de um dia passado vai
 * por claimForDate. Data da sessão ausente, inválida ou futura → hoje.
 * @param {{ date?: string }} session
 */
function _claimAcademiaForSession(session) {
  const today = fmtD(new Date());
  const date  = sessionHabitDate(session?.date, today);
  if (date !== today) return academiaUC.claimForDate(date);
  const data = academiaUC.getData();
  const todayAmt = calcTodayAmount(data.logs, today);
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
  pending.forEach((session) => {
    const { id } = session;
    try {
      const { success, xpResult, saved } = _claimAcademiaForSession(session);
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
      const { success, xpResult, saved } = _claimAcademiaForSession(result.session);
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

// Etapa 3 — backup local em JSON (só exportação; tudo no aparelho, sem rede).
// Etapa 7: o backup lê as chaves do escopo da página (numa conta, só as dela).
const backupExporter = createBackupExporter({ readSnapshot: (keys) => readStorageSnapshot(keys, keyFor), notifier });
window.exportBackup = () => backupExporter.exportBackup();

// ── Livro-razão de XP: prévia e confirmação da migração (Etapa 5, D14) ──────
const xpMigrationRend = createXpMigrationRenderer({
  ledgerUC: xpLedgerUC,
  notifier,
  onChanged: () => { playerRend.render(); emblemRend.render(); },
});
window.xpMigOpen    = () => xpMigrationRend.open();
window.xpMigCancel  = () => xpMigrationRend.cancel();
window.xpMigAck     = (checked) => xpMigrationRend.setAck(checked);
window.xpMigConfirm = (choice) => xpMigrationRend.confirm(choice);
window.xpMigReview  = () => { window.navTo('config'); xpMigrationRend.open(); };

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
 * usavam uid() até a Etapa 4 — sem elevar o contador por eles aqui, um reload podia
 * reemitir um ID já usado por um registro existente nessas chaves (bug:
 * dois livros com o mesmo id fazem o painel de detalhe sempre abrir o
 * primeiro que bate no find(), não o livro clicado).
 * Desde a Etapa 4 os registros novos recebem UUID (newId) e não dependem
 * mais do contador; isto continua rodando por compatibilidade.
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
    // nunca geradas pelo contador, não participam do anti-colisão.

    const sessionData = sessionRepo.load();
    const sessions     = Array.isArray(sessionData?.sessions) ? sessionData.sessions : [];
    const sessionIds   = safeIds(sessions, (s) => s.id);
    // Séries (sets) antigas também têm ids numéricos — aninhadas em entries[].sets[].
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
/** Jogador em memória = o gravado. */
function _loadState() {
  const saved = repository.load();
  if (saved) setState({ ..._state, ...saved, player: { ...createPlayer(), ...saved.player } });
}

function init() {
  _loadState();
  // Etapa 5: com o livro-razão ativo, nível/XP vêm dele (antes de qualquer
  // concessão do boot). Erro inesperado aqui → segue no modo antigo.
  try { xpLedgerUC.boot(); } catch { /* modo antigo: nada foi gravado pelo livro-razão */ }
  _raiseUidFloorFromAuxStorage();
  try { _recoverPendingAcademiaRewards(); } catch { /* nunca deve travar o boot por causa disso (ALT-03) */ }

  // Início é sempre a tela de pouso.
  emblemRend.render();
  window.navTo('dashboard');
  // O2: quem ainda não escolheu classe passa pelo onboarding (caminho + classe);
  // quem já escolheu nunca o vê. O seletor de classe fica só para a troca.
  if (!getState().player.hasChosenClass) onboardingRend.open();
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
  opening: ['Abrindo a sua conta',
    'Buscando os seus dados na nuvem…'],
  noSync: ['Não foi possível buscar os dados da sua conta',
    'Este aparelho ainda não tem os dados da conta, e a busca na nuvem não funcionou. Confira a internet e tente de novo. Nada foi gravado.'],
  unreadable: ['Os dados da conta neste aparelho estão ilegíveis',
    'Para não apagar nada, o TempoFoco não abriu esta conta aqui. Nada foi gravado nem enviado.'],
  session: ['Não foi possível abrir a conta',
    'A sessão da conta neste aparelho está ilegível. Para proteger os seus dados, o TempoFoco não abriu nem os dados da conta nem os do modo local, e nada foi gravado.'],
};

function _setAppState(state) { document.documentElement.dataset.appState = state; }

function _showTabLock(kind) {
  const [title, text] = _TAB_LOCK_TEXT[kind];
  document.getElementById('tab-lock-title').textContent = title;
  document.getElementById('tab-lock-text').textContent  = text;
  const el = document.getElementById('tab-lock');
  // Sessão ilegível (Etapa 7): sem "Usar nesta aba" — assumir não resolve.
  const noButton = ['session', 'opening', 'unreadable'].includes(kind);
  document.getElementById('tab-lock-actions').style.display = noButton ? 'none' : '';
  document.getElementById('tab-lock-btn').textContent = kind === 'noSync' ? 'Tentar de novo' : 'Usar nesta aba';
  el.hidden = false;
  if (!noButton) el.querySelector('button')?.focus();
}

window.takeOverTab = () => {
  try { sessionStorage.setItem(TAKEOVER_FLAG, '1'); } catch { /* sem sessionStorage: recarrega e tenta normal */ }
  location.reload();
};

// Etapa 7: entrar, sair ou trocar de conta recarrega a página, para que nada em
// memória do escopo anterior (estado, telas, formulários) chegue ao novo. As
// gravações deste escopo fecham antes. D7 (pendente): sair NÃO apaga a cópia
// local da conta — as chaves `acct:<id>:` ficam como estão.
authSession.onChange(() => {
  const next = resolveScope(authSession);
  if (next.mode === storageScope.mode && next.accountId === storageScope.accountId) return;
  _scopeOpen = false;
  _sync?.controller.stop();
  location.reload();
});

// Perdeu o controle: o portão canWrite() já recusa qualquer gravação, inclusive
// de callbacks atrasados.
tabOwnership.onLost(() => {
  _sync?.controller.stop();
  _setAppState('paused');
  _showTabLock('paused');
});

// Etapa 10: depois do boot, com o modo conta ligado — volta de link de e-mail
// e renovação do token (sem rede, nada muda).
function _startAccount() {
  if (_authRedirect) {
    window.navTo('config');
    if (_authRedirect.type === 'recovery') {
      // A nova senha vem primeiro: o onboarding obrigatório (conta ainda sem
      // dados neste aparelho) fecha agora e volta depois (onRecovered) ou no
      // próximo carregamento. Nada é gravado nem pulado.
      if (onboardingRend.isOpen()) onboardingRend.close();
      accountRend.startRecovery();
    }
    else if (_authRedirect.type === 'error') accountRend.setMessage(_authRedirect.message);
    else notifier.notify('E-mail confirmado. Você entrou na sua conta.', 'ok');
  }
  accountAuth?.refreshIfNeeded().then((r) => {
    if (r?.expired && _currentView === 'config') accountRend.render();
  });
}

// ── Sincronização da conta (Etapa 11c, Regra #27) ────────────────────────────
// Só com ?conta=1, login e o projeto configurado, e só na aba dona. As três
// portas nascem aqui, da MESMA conta (storageScope.accountId, fixa até a
// página recarregar); a porta do servidor ainda confere, a cada requisição,
// que o token é dessa conta.

const INITIAL_SYNC_MS = 12000;
let _repaint = false;     // chegaram dados: falta redesenhar a tela

async function _openSync() {
  const accountId = storageScope.accountId;
  const cfg = globalThis.__TEMPOFOCO_TEST_SUPABASE__ ?? { url: SUPABASE_URL, anonKey: SUPABASE_ANON_KEY };
  const { createSupabaseSync } = await import('./adapters/driven/supabaseSync.js');
  const store  = createIndexedDbSyncStore({ accountId });
  const local  = createLocalSyncSource({ keyFor, canWrite, store, onWrite: (key) => {
    if (key === 'sched_v2') _loadState();   // já, no mesmo instante: ver localSyncSource
    _repaint = true;
  } });
  const server = createSupabaseSync({ url: cfg.url, anonKey: cfg.anonKey, accountId, auth: accountAuth });
  const engine = makeSyncUseCases({ store, local, server, newId });
  const controller = createSyncController({
    engine, server,
    canRun: canWrite,                       // escopo aberto e aba dona
    onStatus: _showSyncStatus,
    onRun: () => { if (_ready) _applySynced(); },
  });
  return { accountId, local, controller };
}

function _showSyncStatus(status) {
  const { icon, text, kind } = syncLabel(status);
  document.documentElement.dataset.syncState = status.phase;
  const chip = document.getElementById('sync-status');
  chip.hidden = false;
  chip.dataset.kind = kind;
  chip.textContent = `${icon} ${text}`;
  const line = document.getElementById('acct-sync');
  if (line) line.textContent = text;
}

/** O usuário está digitando ou com uma janela aberta? Então a tela espera. */
function _userIsBusy() {
  const TYPED = 'input:not([type=radio]):not([type=checkbox]), textarea, select, [contenteditable="true"]';
  if (document.activeElement?.matches?.(TYPED)) return true;
  if ([...document.querySelectorAll('.overlay')].some((el) => getComputedStyle(el).display !== 'none')) return true;
  // Digitado e ainda não salvo (o formulário do Cardio não é refeito ao redesenhar).
  return [...document.querySelectorAll('input:not([type=radio]):not([type=checkbox]), textarea')]
    .some((el) => el.offsetParent !== null && !el.closest('#cardio-form') && el.value !== el.defaultValue);
}

/** Redesenha a tela com o que chegou, sem atrapalhar quem está usando. */
function _applySynced() {
  if (!_repaint) return;
  xpLedgerUC.refresh();
  if (onboardingRend.isOpen() && getState().player.hasChosenClass) onboardingRend.close();   // classe escolhida em outro aparelho
  if (_userIsBusy()) { setTimeout(() => { if (canWrite()) _applySynced(); }, 1000); return; }
  _repaint = false;
  const y = window.scrollY;
  playerRend.render();
  emblemRend.render();
  switch (_currentView) {
    case 'dashboard':  _renderInicioHub(); break;
    case 'calendario': calViewController.render(); break;
    case 'missoes':    missionsRend.render(); break;
    case 'saude':      _renderSaudeView(); break;
    case 'treino':     _renderTreinoView(); break;
    case 'biblioteca': readingVC.render(); break;
    case 'musculacao': workoutPlanVC.render(); break;
    case 'perfil':     _renderPerfilView(); break;
    case 'anotacoes':  _renderDiarySafely(); break;
    case 'config':     _syncHabitToggles(); pathSettingsRend.open(); xpMigrationRend.renderBox(); break;
  }
  window.scrollTo(0, y);
}

/**
 * Abre a conta: recupera o XP interrompido, garante o livro-razão e faz a
 * primeira sincronização, tudo ANTES do onboarding.
 * @returns {Promise<'ok'|'noSync'|'unreadable'|'expired'>}
 */
async function _bootAccount() {
  const snap = readStorageSnapshot(['sched_v2'], keyFor);
  if (snap.ok && snap.raw.sched_v2 != null) {
    let ok = false;
    try { const d = JSON.parse(snap.raw.sched_v2); const obj = (v) => !!v && typeof v === 'object' && !Array.isArray(v); ok = obj(d) && (d.player === undefined || obj(d.player)); } catch { /* ilegível */ }
    if (!ok) return 'unreadable';           // abrir levaria ao onboarding, que gravaria por cima
  }
  let result = { ok: false };
  try {
    _sync = await _openSync();
    await _sync.local.recoverXpCopy();      // antes de qualquer verificação do livro-razão
    _loadState();
    xpLedgerUC.boot();                      // aparelho novo: cria o livro-razão onde o XP vai entrar
    result = await Promise.race([
      _sync.controller.run(),
      new Promise((r) => setTimeout(() => r({ ok: false, reason: 'timeout' }), INITIAL_SYNC_MS)),
    ]);
  } catch {
    _showSyncStatus({ phase: 'error' });     // ex.: navegador sem IndexedDB
  }
  _loadState();
  if (result.ok || getState().player.hasChosenClass) return 'ok';
  return result.phase === 'expired' ? 'expired' : 'noSync';
}

let _ready = false;

(async function start() {
  _setAppState('starting');
  document.documentElement.dataset.storageScope = storageScope.mode;   // Etapa 7
  _initTheme();                                    // só leitura
  if (storageScope.mode === 'blocked') {           // sessão ilegível: não abre
    _setAppState('error');
    _showTabLock('session');
    return;
  }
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
    let opened = 'ok';
    if (storageScope.mode === 'account' && accountAuth) {
      const slow = setTimeout(() => _showTabLock('opening'), 400);
      try { opened = await _bootAccount(); } finally { clearTimeout(slow); }
      if (!canWrite()) return;                     // perdeu a aba ou trocou de conta no meio
      document.getElementById('tab-lock').hidden = true;
      if (opened === 'noSync' || opened === 'unreadable') {
        _sync?.controller.stop();
        _setAppState('error');
        _showTabLock(opened);
        return;
      }
    }
    init();
    if (opened === 'expired') { onboardingRend.close(); window.navTo('config'); }   // entra de novo antes
    _ready = true;
    _setAppState('ready');
    if (_accountMode) _startAccount();
    _repaint = false;
    _sync?.controller.start();
  } catch (err) {
    tabOwnership.release();                        // não bloqueia as outras abas
    _setAppState('error');
    throw err;
  }
})();
