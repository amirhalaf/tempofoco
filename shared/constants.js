// Chaves internas dos dias da semana (índice 0 = domingo, igual a Date.getDay())
export const DAYS_KEY = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'];

// Rótulos exibidos na interface
export const DAYS_LBL = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

// Nomes dos meses em português
export const MONTHS = [
  'Janeiro','Fevereiro','Março','Abril','Maio','Junho',
  'Julho','Agosto','Setembro','Outubro','Novembro','Dezembro',
];

// Ícones por categoria de compromisso na rotina
export const CAT_ICONS = {
  trabalho:  '💼',
  faculdade: '🎓',
  academia:  '🏃',
  refeicao:  '🍽️',
  lazer:     '🎮',
  sono:      '😴',
  outro:     '📌',
};

/**
 * Configuração de cada etapa de estudo:
 *   icon  — emoji exibido nos badges
 *   label — nome em português
 *   w     — peso padrão na distribuição de sessões (soma das etapas usadas ≈ 1)
 *   diff  — dificuldade cognitiva típica da etapa
 */
export const STAGE_CFG = {
  pesquisa: { icon: '🔍', label: 'Pesquisa', w: 0.20, diff: 'alta'  },
  leitura:  { icon: '📖', label: 'Leitura',  w: 0.35, diff: 'media' },
  escrita:  { icon: '✍️',  label: 'Escrita',  w: 0.30, diff: 'alta'  },
  revisao:  { icon: '🔄', label: 'Revisão',  w: 0.15, diff: 'baixa' },
};

// Paleta de cores para diferenciar tarefas visualmente
export const TASK_COLORS = [
  '#6c63ff','#4facfe','#43e97b','#fa709a','#f093fb',
  '#a18cd1','#84fab0','#8fd3f4','#f6d365','#d4fc79',
  '#f5576c','#fee140','#30cfd0','#fbc2eb','#4776e6',
];

/**
 * Preferências de alocação de sessões por nível de energia.
 * Alta energia   → pesquisa e escrita (exigem foco e criatividade)
 * Média energia  → leitura e exercícios práticos
 * Baixa energia  → revisão e fixação (tarefa mais passiva)
 */
export const ENERGY_PREF = {
  alta:  { stages: ['pesquisa','escrita','leitura','revisao'],  diffs: ['alta','media','baixa'] },
  media: { stages: ['leitura','escrita','pesquisa','revisao'],  diffs: ['media','alta','baixa'] },
  baixa: { stages: ['revisao','leitura','pesquisa','escrita'],  diffs: ['baixa','media','alta'] },
};

// Pesos de prioridade usados no cálculo de urgência
export const PRIO_WEIGHT = { alta: 3, media: 2, baixa: 1 };

// XP concedido por ação de gamificação
export const XP_CONFIG = {
  STAGE:                  { pesquisa: 12, leitura: 10, escrita: 10, revisao: 8 },
  POMODORO_BONUS:         5,
  XP_PER_LEVEL:           100, // xpNecessario = level * XP_PER_LEVEL
  BOOK_COMPLETION_BONUS:  100, // bônus único por livro concluído na Biblioteca
};

/**
 * Configuração de cada hábito rastreado.
 * Novos hábitos adicionam uma entrada aqui — sem restructurar o storage.
 *
 * --- Bônus de conclusão de missão (responsabilidade de claimReward) ---
 * xpBase  — XP base ao atingir a meta diária (1ª vez)
 * xpStep  — XP adicional a cada 3 dias de streak
 * xpMax   — teto de XP por conclusão de missão
 *
 * --- Economia de XP por progresso (responsabilidade de calcProgressXp) ---
 * xpUnitSize        — quantidade de unidades que forma um pacote de progresso
 * xpPerUnit         — XP concedido por pacote de progresso cruzado
 * xpDailyProgressCap — teto diário de XP de progresso (independente do bônus de missão)
 */
export const HABIT_CONFIGS = {
  water: {
    id:         'water',
    label:      'Água',
    icon:       '💧',
    unit:       'ml',
    mode:       'amount',
    goalAmount: 2000,
    presets:    [250, 500, 1000],
    storageKey: 'habit_water_v1',
    xpBase:     15,
    xpStep:     5,
    xpMax:      40,
    xpUnitSize:         250,
    xpPerUnit:          5,
    xpDailyProgressCap: 40,
  },
  leitura: {
    id:         'leitura',
    label:      'Leitura',
    icon:       '📖',
    unit:       'pág',
    mode:       'amount',
    goalAmount: 20,
    presets:    [5, 10, 20],
    storageKey: 'habit_leitura_v1',
    xpBase:     15,
    xpStep:     5,
    xpMax:      40,
    xpUnitSize:         5,
    xpPerUnit:          5,
    xpDailyProgressCap: 50,
  },
  academia: {
    id:         'academia',
    label:      'Academia',
    icon:       '🏋',
    unit:       'sessão',
    mode:       'boolean',
    question:   'Treinou hoje?',
    goalAmount: 1,
    presets:    [],
    storageKey: 'habit_academia_v1',
    xpBase:     20,
    xpStep:     5,
    xpMax:      50,
    xpUnitSize:         2,    // nunca cruzado; desativa XP de progresso
    xpPerUnit:          5,
    xpDailyProgressCap: 0,
  },
  creatina: {
    id:         'creatina',
    label:      'Creatina',
    icon:       '💊',
    unit:       'dose',
    mode:       'boolean',
    question:   'Tomou hoje?',
    goalAmount: 1,
    presets:    [],
    storageKey: 'habit_creatina_v1',
    xpBase:     10,
    xpStep:     3,
    xpMax:      25,
    xpUnitSize:         2,
    xpPerUnit:          5,
    xpDailyProgressCap: 0,
  },
};
