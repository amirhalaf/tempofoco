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
  STAGE:          { pesquisa: 12, leitura: 10, escrita: 10, revisao: 8 },
  POMODORO_BONUS: 5,
  XP_PER_LEVEL:   100, // xpNecessario = level * XP_PER_LEVEL
};
