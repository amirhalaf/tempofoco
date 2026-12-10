// Fixtures da Etapa 0 (contas e sincronização): um perfil realista com TODAS
// as chaves que o app grava hoje, no formato que as entidades produzem, e
// variações corrompidas ou antigas. Servem de linha de base: as etapas
// seguintes não podem alterar nenhuma destas chaves sem querer.
//
// Datas em torno de CLOCK (16/11/2026, 10h em São Paulo). Os createdAt
// estão em UTC e batem com a data local, então o reparo de datas do AUD-01
// não tem o que corrigir no perfil completo.

export const CLOCK = '2026-11-16T10:00:00-03:00';
export const TODAY = '2026-11-16';

/** Campos do sistema acadêmico removido. Nunca podem mudar nem sair do aparelho. */
export const LEGACY_ACADEMIC = {
  tasks: [{ id: '1', name: 'Artes', hours: 2, priority: 'alta', difficulty: 'media', stages: ['leitura', 'revisao'], color: '#e85d75', colorIndex: 0, deadline: '', taskStart: '' }],
  routine: [{ id: '2', name: 'Aula', cat: 'aula', start: '08:00', end: '12:00', days: ['seg', 'ter'] }],
  energy: [{ id: '3', start: '08:00', end: '12:00', level: 'alta' }],
  cfg: { start: '2026-11-01', exam: '2026-11-20', sessionMins: 25, breakMins: 5, usePomodoro: true },
  schedule: [{ date: '2026-11-04', dayName: 'Qua', sessions: [{ id: '6', taskId: '1', xpKey: '1#0', stage: 'leitura', startTime: '08:00', endTime: '08:25', sessionMins: 25, energy: 'alta', color: '#e85d75' }] }],
  completions: { 6: 'done' },
  grades: [{ id: '4', subject: 'Artes', value: 8, maxValue: 10, date: '2026-10-20' }],
  schedGenerated: true,
  currentStep: 2,
  xpAwarded: { '1#0': { base: 10, pomo: 5 } },
};

export const PLAYER = { name: 'Ana', playerClass: 'mago', level: 7, xp: 340, hasChosenClass: true };

const iso = (date, hh = '12') => `${date}T${hh}:00:00.000Z`;

/** Perfil completo: todas as chaves, todas as telas com conteúdo. */
export function fullProfile() {
  return {
    sched_v2: { ...LEGACY_ACADEMIC, player: { ...PLAYER } },
    habit_water_v1: {
      logs: [
        { id: '20', date: '2026-11-15', amount: 1000, createdAt: iso('2026-11-15', '13'), sourceBookId: null },
        { id: '21', date: '2026-11-15', amount: 1500, createdAt: iso('2026-11-15', '18'), sourceBookId: null },
        { id: '22', date: TODAY, amount: 500, createdAt: iso(TODAY, '12'), sourceBookId: null },
      ],
      streak: 4, bestStreak: 9,
      lastCompletedDate: '2026-11-15', claimedDate: '2026-11-15',
      completedDates: ['2026-11-12', '2026-11-13', '2026-11-14', '2026-11-15'],
      progressCheckpointDate: TODAY, progressCheckpoint: 2,
      settings: { goalAmount: 2500, enabled: true },
    },
    habit_leitura_v1: {
      logs: [
        { id: '23', date: '2026-11-15', amount: 20, createdAt: iso('2026-11-15', '22'), sourceBookId: '30' },
        { id: '24', date: TODAY, amount: 5, createdAt: iso(TODAY, '11'), sourceBookId: null },
      ],
      streak: 1, bestStreak: 6,
      lastCompletedDate: '2026-11-15', claimedDate: '2026-11-15',
      completedDates: ['2026-11-15'],
      progressCheckpointDate: TODAY, progressCheckpoint: 1,
      settings: { enabled: true },
    },
    habit_academia_v1: {
      logs: [{ id: '25', date: '2026-11-14', amount: 1, createdAt: iso('2026-11-14', '20'), sourceBookId: null }],
      streak: 0, bestStreak: 3,
      lastCompletedDate: '2026-11-14', claimedDate: '2026-11-14',
      completedDates: ['2026-11-14'],
      progressCheckpointDate: '2026-11-14', progressCheckpoint: 0,
    },
    habit_creatina_v1: {
      logs: [], streak: 0, bestStreak: 0,
      lastCompletedDate: null, claimedDate: null, completedDates: [],
      progressCheckpointDate: null, progressCheckpoint: 0,
      settings: { enabled: false },
    },
    biblioteca_v1: {
      books: [
        { id: '30', title: 'Duna', author: 'Frank Herbert', totalPages: 600, pagesRead: 245, status: 'reading', coverUrl: '', rating: null, addedAt: iso('2026-10-01'), completedAt: null, xpBonusClaimed: false },
        { id: '31', title: 'O Hobbit', author: 'J. R. R. Tolkien', totalPages: 310, pagesRead: 310, status: 'done', coverUrl: '', rating: 5, addedAt: iso('2026-08-10'), completedAt: iso('2026-09-02'), xpBonusClaimed: true },
        { id: '32', title: 'Neuromancer', author: 'William Gibson', totalPages: 320, pagesRead: 0, status: 'quero_ler', coverUrl: '', rating: null, addedAt: iso('2026-11-01'), completedAt: null, xpBonusClaimed: false },
      ],
      annualGoal: 12,
      goalBooksByYear: { 2025: ['31'], 2026: ['30', '31'] },
    },
    biblioteca_resenhas_v1: {
      reviews: [
        { id: '33', bookId: '31', text: 'Releitura ótima.', page: null, createdAt: iso('2026-09-03'), updatedAt: iso('2026-09-03') },
        { id: '34', bookId: '30', text: 'O banquete foi tenso.', page: 212, createdAt: iso('2026-11-10'), updatedAt: iso('2026-11-11') },
      ],
    },
    musculacao_exercicios_v1: {
      custom: [
        { id: '40', name: 'Remada na máquina X', muscleGroups: ['costas'], equipment: 'máquina', isCustom: true, archived: false, createdAt: iso('2026-10-05') },
        { id: '41', name: 'Elevação antiga', muscleGroups: ['ombros'], equipment: '', isCustom: true, archived: true, createdAt: iso('2026-09-01') },
      ],
    },
    musculacao_fichas_v1: {
      plans: [{
        id: '42', name: 'Treino A',
        exercises: [
          { exerciseId: 'seed-supino-reto', targetSets: 4, targetReps: 10, targetLoad: 40, targetLoadUnit: 'kg' },
          { exerciseId: '40', targetSets: 3, targetReps: 12, targetLoad: null, targetLoadUnit: null },
        ],
        createdAt: iso('2026-10-05'), updatedAt: iso('2026-10-06'),
      }],
    },
    musculacao_sessoes_v1: {
      sessions: [1, 2].map(n => ({
        id: `4${2 + n}`, planId: '42', planName: 'Treino A', date: `2026-11-1${n + 2}`,
        startedAt: iso(`2026-11-1${n + 2}`, '20'), finishedAt: iso(`2026-11-1${n + 2}`, '21'), status: 'finalizado',
        entries: [{
          exerciseId: 'seed-supino-reto', exerciseName: 'Supino reto', plannedSets: 4, plannedReps: 10, plannedLoad: 40, plannedLoadUnit: 'kg',
          sets: [
            { id: `5${n}0`, reps: 10, load: 40 + n * 2, loadUnit: 'kg', completed: true, createdAt: iso(`2026-11-1${n + 2}`, '20') },
            { id: `5${n}1`, reps: 8, load: 40 + n * 2, loadUnit: 'kg', completed: false, createdAt: iso(`2026-11-1${n + 2}`, '20') },
          ],
        }],
        notes: n === 2 ? 'Ombro um pouco dolorido.' : '', academiaHabitClaimed: true,
        createdAt: iso(`2026-11-1${n + 2}`, '20'), updatedAt: iso(`2026-11-1${n + 2}`, '21'),
      })),
    },
    calendar_v1: [
      { id: '60', title: 'Entrega do relatório', date: '2026-11-18', type: 'entrega', time: '14:00', createdAt: iso('2026-11-02') },
      { id: '61', title: 'Prova de inglês', date: TODAY, type: 'prova', time: null, createdAt: iso('2026-11-03') },
      { id: '62', title: 'Meta: 10 km', date: '2026-12-01', type: 'meta', time: null, createdAt: iso('2026-11-04') },
    ],
    diary_v1: [
      { id: 'mh1a2b3', text: 'Comprar caderno novo.', createdAt: iso('2026-11-14', '15') },
      { id: 'mh1a2b4', text: 'Ideia: correr às 6h.\nSegunda linha.', createdAt: iso('2026-11-15', '09') },
    ],
    theme: 'dark',
  };
}

/** Estado que o app corrige só em memória e que nenhuma tela pode regravar. */
export function inMemoryOnlyRepairs() {
  const p = fullProfile();
  // Ofensiva vencida: o app zera na leitura (checkStreakReset).
  p.habit_water_v1 = { ...p.habit_water_v1, lastCompletedDate: '2026-11-01', claimedDate: '2026-11-01' };
  // Log gravado pelo app antigo em UTC (AUD-01): feito em 16/11 às 22h30 em
  // São Paulo, salvo como 17/11 (data futura). O app corrige para 16/11 na
  // leitura, e só grava a correção junto da próxima alteração do hábito.
  p.habit_leitura_v1 = {
    ...p.habit_leitura_v1,
    logs: [...p.habit_leitura_v1.logs, { id: '26', date: '2026-11-17', amount: 7, createdAt: '2026-11-17T01:30:00.000Z', sourceBookId: null }],
  };
  return p;
}

/**
 * Variações corrompidas ou antigas. `state` é o estado de inicialização
 * observado no código atual (caracterização, não desejo).
 */
export const CORRUPT_VARIANTS = [
  // sem jogador legível, o app abre no onboarding obrigatório (não dá para navegar)
  { name: 'sched_v2 com JSON inválido', patch: { sched_v2: '{"player": ' }, onboarding: true },
  { name: 'jogador com nível e XP em texto', patch: { sched_v2: { ...LEGACY_ACADEMIC, player: { ...PLAYER, level: '7', xp: '50' } } } },
  { name: 'jogador com XP negativo', patch: { sched_v2: { ...LEGACY_ACADEMIC, player: { ...PLAYER, level: 5, xp: -30 } } } },
  { name: 'jogador com XP acima do nível', patch: { sched_v2: { ...LEGACY_ACADEMIC, player: { ...PLAYER, level: 2, xp: 950 } } } },
  { name: 'biblioteca com books que não é lista', patch: { biblioteca_v1: { books: 'x', annualGoal: 12 } } },
  { name: 'resenhas com elemento null', patch: { biblioteca_resenhas_v1: { reviews: [null, { id: '33', bookId: '31', text: 'ok', page: null, createdAt: '2026-09-03T12:00:00.000Z', updatedAt: '2026-09-03T12:00:00.000Z' }] } } },
  { name: 'anotações com raiz objeto', patch: { diary_v1: { text: 'não é lista' } } },
  { name: 'calendário com raiz texto', patch: { calendar_v1: '"abc"' } },
  { name: 'hábito com logs null', patch: { habit_leitura_v1: { logs: null, completedDates: null } } },
  { name: 'sessões de treino com entrada null', patch: { musculacao_sessoes_v1: { sessions: [null] } } },
  // Limitação conhecida (README): o app não inicia com este log.
  { name: 'log de água sem amount', patch: { habit_water_v1: { logs: [{ id: '90', date: TODAY, createdAt: '2026-11-16T12:00:00.000Z' }], settings: { enabled: true } } } },
];
