/**
 * @typedef {Object} Player
 * @property {string}  name
 * @property {string}  playerClass    - guerreiro|mago|arqueiro
 * @property {number}  level
 * @property {number}  xp             - XP acumulado dentro do nível atual
 * @property {boolean} hasChosenClass - false until user makes first choice
 * @property {string}  [focusPath]    - caminho de desenvolvimento (O1):
 *   saude|inteligencia|equilibrio. Opcional: ausente = não escolhido (jogador
 *   antigo). Fica fora de createPlayer() de propósito, para nunca ser gravado
 *   sem uma escolha.
 */

/**
 * Caminhos de desenvolvimento (Onboarding RPG, O1). Independentes da classe:
 * o mesmo personagem, com prioridades diferentes. Só mudam ordem e destaque
 * (ver domain/services/focusPath.js); nunca escondem nem bloqueiam nada e não
 * mexem em XP, níveis ou títulos.
 *  - suggestedClass: classe sugerida no onboarding (a pessoa escolhe qualquer uma).
 *  - priorities: chaves que sobem para o topo, nesta ordem — ids de tela
 *    (`navTo`) e ids de hábito (`HABIT_CONFIGS`). Lista vazia = ordem atual.
 */
export const DEVELOPMENT_PATHS = Object.freeze({
  saude: Object.freeze({
    id:             'saude',
    icon:           '❤️',
    label:          'Saúde',
    description:    'Priorize atividade física, musculação, corrida, caminhada e hábitos de saúde.',
    suggestedClass: 'guerreiro',
    priorities:     Object.freeze(['musculacao', 'saude', 'water', 'academia', 'creatina']),
  }),
  inteligencia: Object.freeze({
    id:             'inteligencia',
    icon:           '📘',
    label:          'Inteligência',
    description:    'Priorize leitura, estudos, foco e desenvolvimento intelectual.',
    suggestedClass: 'mago',
    priorities:     Object.freeze(['biblioteca', 'leitura']),
  }),
  equilibrio: Object.freeze({
    id:             'equilibrio',
    icon:           '⚖️',
    label:          'Equilíbrio',
    description:    'Desenvolva Saúde e Inteligência ao mesmo tempo.',
    suggestedClass: 'arqueiro',
    priorities:     Object.freeze([]),
  }),
});

export const PLAYER_CLASSES = {
  guerreiro: {
    icon:        '⚔️',
    label:       'Guerreiro',
    motto:       'Aprende fazendo e vence pela disciplina',
    color:       '#e74c3c',
    colorBorder: 'rgba(231,76,60,.28)',
    colorBg:     'rgba(231,76,60,.12)',
    colorFill:   'linear-gradient(90deg,#e74c3c,#f39c12)',
    titles:      ['Recruta', 'Soldado', 'Cavaleiro', 'Campeão', 'Paladino'],
  },
  mago: {
    icon:        '🧙',
    label:       'Mago',
    motto:       'Busca conhecimento e estratégia',
    color:       '#6c63ff',
    colorBorder: 'rgba(108,99,255,.28)',
    colorBg:     'rgba(108,99,255,.12)',
    colorFill:   'linear-gradient(90deg,#6c63ff,#4facfe)',
    titles:      ['Aprendiz', 'Conjurador', 'Feiticeiro', 'Arcano', 'Sábio'],
  },
  arqueiro: {
    icon:        '🏹',
    label:       'Arqueiro',
    motto:       'Flexível, rápido e adaptável',
    color:       '#27ae60',
    colorBorder: 'rgba(39,174,96,.28)',
    colorBg:     'rgba(39,174,96,.12)',
    colorFill:   'linear-gradient(90deg,#27ae60,#2ecc71)',
    titles:      ['Batedeiro', 'Atirador', 'Caçador', 'Rastreador', 'Lenda'],
  },
};

function _titleIndex(level) {
  if (level < 3)  return 0;
  if (level < 6)  return 1;
  if (level < 10) return 2;
  if (level < 15) return 3;
  return 4;
}

/** Returns the title string for the player's current level and class. */
export function getPlayerTitle(player) {
  const cls = PLAYER_CLASSES[player.playerClass] || PLAYER_CLASSES.mago;
  return cls.titles[_titleIndex(player.level)];
}

/**
 * @param {Partial<Player>} fields
 * @returns {Player}
 */
export function createPlayer({
  name           = 'Aventureiro',
  playerClass    = 'mago',
  level          = 1,
  xp             = 0,
  hasChosenClass = false,
} = {}) {
  return { name, playerClass, level, xp, hasChosenClass };
}
