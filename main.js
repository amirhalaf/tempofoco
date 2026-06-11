// ── Composition Root ──────────────────────────────────────────────────────────
// Este é o único arquivo que conhece todas as camadas.
// Sua responsabilidade: instanciar, injetar dependências e expor handlers globais.

import { fmtD }                           from './shared/index.js';
import { XP_CONFIG }                      from './shared/constants.js';
import { DEFAULT_ENERGY_SLOTS, createPlayer, calcSessionXp } from './domain/index.js';

import {
  createLocalStorageRepository,
  createDomNotifier,
  createIntervalTimerDriver,
} from './adapters/driven/index.js';

import {
  makeTaskUseCases,
  makeRoutineUseCases,
  makeEnergyUseCases,
  makeConfigUseCases,
  makeScheduleUseCases,
  makeSessionUseCases,
  makeTimerUseCases,
  makeGradeUseCases,
  makeSubjectNoteUseCases,
  makePlayerUseCases,
} from './application/index.js';

import {
  createModalController,
  createSidebarController,
  createWizardController,
  createTaskRenderer,
  createRoutineRenderer,
  createEnergyRenderer,
  createConfigController,
  createScheduleRenderer,
  createSessionRenderer,
  createGradeRenderer,
  createSubjectNoteRenderer,
  createPlayerRenderer,
  createDiaryRenderer,
} from './adapters/driving/ui/index.js';


// ── Estado da aplicação ───────────────────────────────────────────────────────

let _state = {
  tasks:          [],
  routine:        [],
  energy:         [...DEFAULT_ENERGY_SLOTS],
  cfg:            { start: '', exam: '', sessionMins: 25, breakMins: 5, usePomodoro: true },
  schedule:       [],
  completions:    {},
  grades:         [],
  subjectNotes:   [],
  schedGenerated: false,
  currentStep:    1,
  player:         createPlayer(),
};

const getState = () => _state;
const setState = (next) => { _state = next; };


// ── Infraestrutura ────────────────────────────────────────────────────────────

const repository = createLocalStorageRepository();
const notifier   = createDomNotifier();
const timer      = createIntervalTimerDriver();


// ── Use cases ─────────────────────────────────────────────────────────────────

const ctx = { getState, setState, repository, notifier };

const taskUC     = makeTaskUseCases(ctx);
const routineUC  = makeRoutineUseCases(ctx);
const energyUC   = makeEnergyUseCases(ctx);
const configUC   = makeConfigUseCases(ctx);
const sessionUC  = makeSessionUseCases({ ...ctx, timerDriver: timer });
const gradeUC        = makeGradeUseCases(ctx);
const subjectNoteUC  = makeSubjectNoteUseCases(ctx);
const playerUC       = makePlayerUseCases(ctx);


// ── Renderers (instanciados antes dos use cases que precisam de callback) ─────

const modalCtrl    = createModalController();
const sidebarCtrl  = createSidebarController();
const sessionRend  = createSessionRenderer({ getState, timerDriver: timer });

const timerUC = makeTimerUseCases({
  ...ctx,
  timerDriver: timer,
  onTick: (sessionId, remaining) => {
    sessionRend.updateTimerDisplay(sessionId, remaining);
  },
  onPomoDone: (sessionId) => {
    const ses = getState().schedule.flatMap(d => d.sessions).find(s => s.id === sessionId);
    if (ses) {
      const result = playerUC.addXp(calcSessionXp(ses) + XP_CONFIG.POMODORO_BONUS);
      playerRend.render();
      playerRend.showXpFeedback(result);
    }
    schedRend.render();
  },
});

const scheduleUC = makeScheduleUseCases({
  ...ctx,
  onGenerated: () => {
    wizardCtrl.showSchedule();
    schedRend.render();
    playerRend.render();
    diaryRend.render();
    _setAsideVisible(true);
    sidebarCtrl.setActive('schedule');
  },
});

const taskRend    = createTaskRenderer({ getState, useCases: { taskUC } });
const routineRend = createRoutineRenderer({ getState, useCases: { routineUC }, notifier });
const energyRend  = createEnergyRenderer({ getState, useCases: { energyUC } });
const configCtrl  = createConfigController({ getState, useCases: { configUC } });

const gradeRend    = createGradeRenderer({ getState, useCases: { gradeUC } });
const notasRend    = createSubjectNoteRenderer({ getState, useCases: { subjectNoteUC } });
const playerRend   = createPlayerRenderer({ getState, useCases: { playerUC } });
const diaryRend    = createDiaryRenderer();

function _setAsideVisible(show) {
  const el = document.getElementById('sched-aside');
  if (el) el.style.display = show ? 'flex' : 'none';
}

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
    3: () => energyRend.renderTimeline(),
    4: () => configCtrl.syncForm(),
  },
  taskRenderer:    taskRend,
  routineRenderer: routineRend,
});


// ── Handlers globais (onclick= no HTML) ──────────────────────────────────────
// Todos os inline handlers do HTML apontam para window.*
// Nenhum handler global deve ser definido fora deste arquivo.

// Navegação
const _stepViewMap = { 1: 'tasks', 2: 'routine', 3: 'energy', 4: 'config' };
window.goStep      = (n)  => { wizardCtrl.goStep(n); sidebarCtrl.setActive(_stepViewMap[n] || 'tasks'); };
window.showGrades  = ()   => { notasRend.showView(); _setAsideVisible(false); sidebarCtrl.setActive('grades'); };
window.hideGrades  = ()   => {
  document.getElementById('grades-view').style.display = 'none';
  document.getElementById('notas-view').style.display  = 'none';
  const s = getState();
  if (s.schedGenerated && s.schedule.length > 0) {
    wizardCtrl.showSchedule(); schedRend.render(); _setAsideVisible(true); sidebarCtrl.setActive('schedule');
  } else {
    wizardCtrl.showWizard(s.currentStep || 1); taskRend.render(); routineRend.render(); _setAsideVisible(false); sidebarCtrl.setActive('dashboard');
  }
};
window.editSched   = ()   => { scheduleUC.discardSchedule(); wizardCtrl.showWizard(1); taskRend.render(); routineRend.render(); _setAsideVisible(false); sidebarCtrl.setActive('tasks'); };

// Sidebar
window.toggleSidebar = () => sidebarCtrl.toggle();
window.navTo = (view) => {
  sidebarCtrl.setActive(view);
  sidebarCtrl.close();
  const s = getState();
  switch (view) {
    case 'dashboard':
      if (s.schedGenerated && s.schedule.length > 0) { wizardCtrl.showSchedule(); schedRend.render(); _setAsideVisible(true); }
      else { wizardCtrl.showWizard(s.currentStep || 1); taskRend.render(); routineRend.render(); _setAsideVisible(false); }
      break;
    case 'tasks':    wizardCtrl.showWizard(1); taskRend.render(); _setAsideVisible(false); break;
    case 'routine':  wizardCtrl.showWizard(2); _setAsideVisible(false); break;
    case 'energy':   wizardCtrl.showWizard(3); _setAsideVisible(false); break;
    case 'config':   wizardCtrl.showWizard(4); _setAsideVisible(false); break;
    case 'grades':   notasRend.showView(); _setAsideVisible(false); break;
    case 'schedule':
    case 'pomodoro':
      if (s.schedGenerated && s.schedule.length > 0) { wizardCtrl.showSchedule(); schedRend.render(); _setAsideVisible(true); }
      else { notifier.notify('Gere um cronograma primeiro (passo 4).', 'err'); sidebarCtrl.setActive('tasks'); _setAsideVisible(false); }
      break;
    case 'absences':
      notifier.notify('Controle de faltas em breve! 🚧', 'ok');
      break;
  }
};

// Tarefas
window.addTask     = (name, priority, difficulty, hours, stages) => {
  taskUC.addTask({ name, priority, difficulty, hours, stages });
  taskRend.render();
};
window.removeTask  = (id) => { taskUC.removeTask(id); taskRend.render(); };
window.toggleStage = (el) => { el.classList.toggle('on'); el.classList.toggle('off'); };

// Rotina
window.openRoutineForm   = ()    => routineRend.openForm();
window.cancelRoutineForm = ()    => routineRend.closeForm();
window.toggleRfDay       = (btn) => routineRend.toggleDay(btn);
window.saveRoutineBlock  = ()    => {
  const ok = routineUC.saveRoutineBlock(routineRend.readForm());
  if (ok) { routineRend.closeForm(); routineRend.render(); }
};
window.removeRoutine     = (id)  => { routineUC.removeRoutineBlock(id); routineRend.render(); };
window.editRoutineBlock  = (id)  => routineRend.editBlock(id);

// Energia
window.addEnergyRow    = ()   => { energyUC.addEnergySlot();  energyRend.renderTimeline(); };
window.removeEnergyRow = (id) => { energyUC.removeEnergySlot(id); energyRend.renderTimeline(); };
window.syncEnergy      = ()   => energyRend.syncFromDOM();

// Configurações
window.updateSesDur    = () => configCtrl.updateSesDur();
window.togglePomodoro  = () => {
  const el  = document.getElementById('cfg-use-pomo');
  const set = document.getElementById('pomo-settings');
  if (set) set.style.display = el.checked ? '' : 'none';
  configUC.updateConfig({ usePomodoro: el.checked });
};

// Cronograma
window.generate       = ()   => {
  taskRend.syncTasksFromDOM();
  configUC.updateConfig(configCtrl.readForm());
  const s = getState();
  if (s.schedGenerated) {
    modalCtrl.openModal();
  } else {
    scheduleUC.generate();
  }
};
window.doGenerate     = ()   => { modalCtrl.closeModal(); scheduleUC.generate(); };
window.closeModal     = ()   => modalCtrl.closeModal();
window.collapseAll    = ()   => modalCtrl.collapseAll();
window.expandAll      = ()   => modalCtrl.expandAll();
window.toggleDay      = (h)  => modalCtrl.toggleDay(h);
window.rescheduleAll  = ()   => { sessionUC.rescheduleAll(); schedRend.render(); };

// Sessões
window.toggleSession = (id) => {
  const prevDone = getState().completions[id] === 'done';
  sessionUC.toggleSession(id);
  const nowDone = getState().completions[id] === 'done';
  if (!prevDone && nowDone) {
    const ses = getState().schedule.flatMap(d => d.sessions).find(s => s.id === id);
    if (ses) {
      const result = playerUC.addXp(calcSessionXp(ses));
      playerRend.render();
      playerRend.showXpFeedback(result);
    }
  }
  schedRend.render();
};
window.rescheduleSession = (id)       => { sessionUC.rescheduleSession(id); schedRend.render(); };
window.startPomodoro     = (id, mins) => timerUC.startPomodoro(id, mins);
window.stopPomodoro      = ()         => {
  const prevId = timerUC.stopPomodoro();
  if (prevId) {
    const s        = getState();
    let durMins    = s.cfg.sessionMins || 25;
    s.schedule.forEach(day =>
      day.sessions.forEach(ses => { if (ses.id === prevId) durMins = ses.sessionMins || durMins; })
    );
    sessionRend.resetTimerDisplay(prevId, durMins);
  }
};

// Jogador / Classe
window.openClassPicker  = () => { document.getElementById('class-picker-modal').style.display = 'flex'; };
window.closeClassPicker = () => { document.getElementById('class-picker-modal').style.display = ''; };
window.selectClass      = (cls) => {
  playerUC.setClass(cls);
  playerRend.render();
  window.closeClassPicker();
};

// Diário de Estudos
window.diaryAdd        = () => {
  const ta = document.getElementById('diary-input');
  diaryRend.addEntry(ta?.value || '');
  if (ta) ta.value = '';
};
window.diaryDelete     = (id) => diaryRend.deleteEntry(id);
window.diaryEdit       = (id) => diaryRend.startEdit(id);
window.diarySaveEdit   = (id) => diaryRend.saveEdit(id);
window.diaryCancelEdit = ()   => diaryRend.render();

// Notas por matéria (N1/N2/N3)
window._snUpdate       = (taskId) => notasRend.onInputChange(taskId);
window._snToggleMode   = (taskId, mode) => notasRend.toggleMode(taskId, mode);
window.saveSubjectNote = (taskId) => {
  const card = document.getElementById(`sn-card-${taskId}`);
  if (!card) return;
  const subject = card.dataset.subject;
  const p       = (cls) => { const v = parseFloat(card.querySelector(cls).value); return isNaN(v) ? null : v; };
  const max     = parseFloat(card.querySelector('.sn-max').value) || 10;
  const minAvg  = parseFloat(card.querySelector('.sn-min').value) || +(max * 0.7).toFixed(2);
  const mode    = card.querySelector('.sn-mode-btn.active')?.dataset.mode || 'media';
  const ok      = subjectNoteUC.saveNote({ subject, n1: p('.sn-n1'), n2: p('.sn-n2'), n3: p('.sn-n3'), max, minAvg, mode });
  if (ok) notasRend.render();
};

// Notas
window.addGrade       = ()       => { gradeRend.submitForm(); };
window.removeGrade    = (id)     => { gradeUC.removeGrade(id); gradeRend.render(); };
window.setGradeFilter = (subj)   => gradeRend.setFilter(subj);
window.renderGrades   = ()       => gradeRend.render();


// ── Tema ─────────────────────────────────────────────────────────────────────

function _applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  const btn = document.getElementById('theme-toggle');
  if (btn) btn.textContent = theme === 'dark' ? '☀️ Tema Claro' : '🌙 Tema Escuro';
}

function _initTheme() {
  const saved = localStorage.getItem('theme');
  const theme = saved || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  _applyTheme(theme);
}

window.toggleTheme = function () {
  const current = document.documentElement.getAttribute('data-theme') || 'dark';
  const next    = current === 'dark' ? 'light' : 'dark';
  _applyTheme(next);
  localStorage.setItem('theme', next);
};


// ── Bootstrap ─────────────────────────────────────────────────────────────────

(function init() {
  _initTheme();
  const saved = repository.load();
  if (saved) setState({ ..._state, ...saved, player: { ...createPlayer(), ...saved.player } });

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

  if (getState().schedGenerated && getState().schedule.length > 0) {
    wizardCtrl.showSchedule();
    schedRend.render();
    playerRend.render();
    diaryRend.render();
    _setAsideVisible(true);
    sidebarCtrl.setActive('schedule');
    if (!getState().player.hasChosenClass) window.openClassPicker();
  } else {
    const step = getState().currentStep || 1;
    wizardCtrl.showWizard(step);
    taskRend.render();
    routineRend.render();
    sidebarCtrl.setActive(_stepViewMap[step] || 'dashboard');
  }
})();
