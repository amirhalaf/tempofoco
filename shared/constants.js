// Rótulos exibidos na interface
export const DAYS_LBL = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

// Nomes dos meses em português
export const MONTHS = [
  'Janeiro','Fevereiro','Março','Abril','Maio','Junho',
  'Julho','Agosto','Setembro','Outubro','Novembro','Dezembro',
];

// XP concedido por ação de gamificação
export const XP_CONFIG = {
  XP_PER_LEVEL:           100, // xpNecessario = level * XP_PER_LEVEL
  BOOK_COMPLETION_BONUS:  100, // bônus único por livro concluído na Biblioteca
};

/**
 * Configuração de cada hábito rastreado.
 * Novos hábitos adicionam uma entrada aqui — sem restructurar o storage.
 *
 * manualMax / manualUnit (só Água e Leitura, F4): teto de um registro digitado
 * à mão e a unidade usada nas mensagens (validateManualAmount).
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
    goalPresets: [1500, 2000, 2500, 3000],   // metas prontas; o usuário também pode digitar a sua
    goalMin:     250,
    goalMax:     10000,
    presets:    [250, 500, 1000],
    manualMax:  5000,   // F4: teto de cada registro digitado à mão
    manualUnit: 'ml',   // como a unidade aparece nas mensagens de validação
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
    manualMax:  2000,   // F4: teto de cada registro digitado à mão (Início e Biblioteca)
    manualUnit: 'páginas',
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

// Meta anual de livros: opções prontas e limites do valor digitado.
export const ANNUAL_BOOK_GOAL = { presets: [6, 12, 20, 24, 30], min: 1, max: 999, unit: 'livros' };

// Grupos musculares usados pra marcar exercícios e filtrar o catálogo (Musculação, Regra #16).
export const MUSCLE_GROUPS = {
  peito:       'Peito',
  costas:      'Costas',
  ombros:      'Ombros',
  biceps:      'Bíceps',
  triceps:     'Tríceps',
  antebraco:   'Antebraço',
  abdomen:     'Abdômen',
  quadriceps:  'Quadríceps',
  posterior:   'Posterior de coxa',
  gluteos:     'Glúteos',
  panturrilha: 'Panturrilha',
  cardio:      'Cardio',
};

/**
 * Catálogo padrão de exercícios (Musculação, Regra #16) — constante, nunca
 * persistida em localStorage. IDs fixos com prefixo "seed-" (nunca gerados
 * por uid()) pra nunca colidir com IDs dinâmicos de exercícios customizados,
 * fichas ou sessões, e pra permanecerem estáveis entre reloads e versões
 * futuras do app sem precisar de migração.
 */
export const DEFAULT_EXERCISE_CATALOG = [
  { id: 'seed-supino-reto',        name: 'Supino reto',             muscleGroups: ['peito', 'triceps'],            equipment: 'barra',          isCustom: false, archived: false },
  { id: 'seed-supino-inclinado',   name: 'Supino inclinado',        muscleGroups: ['peito', 'ombros'],             equipment: 'halteres',        isCustom: false, archived: false },
  { id: 'seed-crucifixo',          name: 'Crucifixo',               muscleGroups: ['peito'],                       equipment: 'halteres',        isCustom: false, archived: false },
  { id: 'seed-crossover',          name: 'Crossover',               muscleGroups: ['peito'],                       equipment: 'cabo/polia',      isCustom: false, archived: false },
  { id: 'seed-flexao',             name: 'Flexão de braço',         muscleGroups: ['peito', 'triceps'],            equipment: 'peso corporal',   isCustom: false, archived: false },
  { id: 'seed-triceps-corda',      name: 'Tríceps corda',           muscleGroups: ['triceps'],                     equipment: 'cabo/polia',      isCustom: false, archived: false },
  { id: 'seed-triceps-testa',      name: 'Tríceps testa',           muscleGroups: ['triceps'],                     equipment: 'barra',           isCustom: false, archived: false },
  { id: 'seed-mergulho-banco',     name: 'Mergulho no banco',       muscleGroups: ['triceps'],                     equipment: 'peso corporal',   isCustom: false, archived: false },
  { id: 'seed-triceps-frances',    name: 'Tríceps francês',         muscleGroups: ['triceps'],                     equipment: 'halteres',        isCustom: false, archived: false },
  { id: 'seed-puxada-frente',      name: 'Puxada frente',           muscleGroups: ['costas', 'biceps'],            equipment: 'cabo/polia',      isCustom: false, archived: false },
  { id: 'seed-remada-curvada',     name: 'Remada curvada',          muscleGroups: ['costas', 'biceps'],            equipment: 'barra',           isCustom: false, archived: false },
  { id: 'seed-remada-unilateral',  name: 'Remada unilateral',       muscleGroups: ['costas', 'biceps'],            equipment: 'halteres',        isCustom: false, archived: false },
  { id: 'seed-levantamento-terra', name: 'Levantamento terra',      muscleGroups: ['costas', 'posterior', 'gluteos'], equipment: 'barra',       isCustom: false, archived: false },
  { id: 'seed-barra-fixa',         name: 'Barra fixa',              muscleGroups: ['costas', 'biceps'],            equipment: 'peso corporal',   isCustom: false, archived: false },
  { id: 'seed-rosca-direta',       name: 'Rosca direta',            muscleGroups: ['biceps'],                      equipment: 'barra',           isCustom: false, archived: false },
  { id: 'seed-rosca-alternada',    name: 'Rosca alternada',         muscleGroups: ['biceps'],                      equipment: 'halteres',        isCustom: false, archived: false },
  { id: 'seed-rosca-martelo',      name: 'Rosca martelo',           muscleGroups: ['biceps', 'antebraco'],         equipment: 'halteres',        isCustom: false, archived: false },
  { id: 'seed-rosca-scott',        name: 'Rosca scott',             muscleGroups: ['biceps'],                      equipment: 'barra W',         isCustom: false, archived: false },
  { id: 'seed-agachamento-livre',  name: 'Agachamento livre',       muscleGroups: ['quadriceps', 'gluteos'],       equipment: 'barra',           isCustom: false, archived: false },
  { id: 'seed-leg-press',          name: 'Leg press',               muscleGroups: ['quadriceps', 'gluteos'],       equipment: 'máquina',         isCustom: false, archived: false },
  { id: 'seed-cadeira-extensora',  name: 'Cadeira extensora',       muscleGroups: ['quadriceps'],                  equipment: 'máquina',         isCustom: false, archived: false },
  { id: 'seed-mesa-flexora',       name: 'Mesa flexora',            muscleGroups: ['posterior'],                   equipment: 'máquina',         isCustom: false, archived: false },
  { id: 'seed-afundo',             name: 'Afundo',                  muscleGroups: ['quadriceps', 'gluteos'],       equipment: 'halteres',        isCustom: false, archived: false },
  { id: 'seed-panturrilha-em-pe',  name: 'Panturrilha em pé',       muscleGroups: ['panturrilha'],                 equipment: 'máquina',         isCustom: false, archived: false },
  { id: 'seed-desenvolvimento',    name: 'Desenvolvimento militar', muscleGroups: ['ombros', 'triceps'],           equipment: 'barra',           isCustom: false, archived: false },
  { id: 'seed-elevacao-lateral',   name: 'Elevação lateral',        muscleGroups: ['ombros'],                      equipment: 'halteres',        isCustom: false, archived: false },
  { id: 'seed-elevacao-frontal',   name: 'Elevação frontal',        muscleGroups: ['ombros'],                      equipment: 'halteres',        isCustom: false, archived: false },
  { id: 'seed-remada-alta',        name: 'Remada alta',             muscleGroups: ['ombros', 'costas'],            equipment: 'barra',           isCustom: false, archived: false },
  { id: 'seed-abdominal-supra',    name: 'Abdominal supra',         muscleGroups: ['abdomen'],                     equipment: 'peso corporal',   isCustom: false, archived: false },
  { id: 'seed-prancha',            name: 'Prancha',                 muscleGroups: ['abdomen'],                     equipment: 'peso corporal',   isCustom: false, archived: false },
  { id: 'seed-elevacao-pernas',    name: 'Elevação de pernas',      muscleGroups: ['abdomen'],                     equipment: 'peso corporal',   isCustom: false, archived: false },
];
