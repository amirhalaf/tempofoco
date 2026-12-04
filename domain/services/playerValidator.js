import { PLAYER_CLASSES } from '../entities/player.js';
import { XP_CONFIG }      from '../../shared/constants.js';
import { isDevelopmentPath } from './focusPath.js';

/**
 * Etapa 2c (contas e sincronização) — validação PURA do jogador gravado em
 * `sched_v2.player`.
 *
 * Só detecta: não altera, não corrige e não grava nada. Recebe o objeto
 * exatamente como foi lido do armazenamento (antes do merge com
 * createPlayer() no init) e devolve a lista de problemas. Quem decide o que
 * fazer é quem chama — a migração do XP (Etapa 5) mostra os erros numa prévia
 * e só corrige com a confirmação do usuário (D14).
 *
 * Severidade:
 *  - 'error': dado que o app não interpreta com segurança (ex.: nível em texto,
 *    que o applyXp concatena; classe herdada do Object, que quebra o título).
 *  - 'info': campo ausente — jogador antigo; o app usa o padrão de
 *    createPlayer(). Não torna o jogador inválido.
 *  - 'warning': valor estranho num campo opcional que o app sabe ignorar
 *    (O1: `focusPath` desconhecido vale "não escolhido"). Não torna o jogador
 *    inválido — nunca atrapalha backup nem migração do XP.
 * `focusPath` ausente não gera aviso nenhum: é opcional (jogador antigo).
 * Campos desconhecidos (de versões antigas) são ignorados.
 *
 * @typedef {{ field: string, code: string, severity: 'error'|'warning'|'info', value: * }} PlayerIssue
 * @param {*} player  sched_v2.player como foi lido
 * @returns {{ valid: boolean, issues: PlayerIssue[] }}
 */
export function validatePlayer(player) {
  const issues = [];
  const add = (field, code, value, severity = 'error') => issues.push({ field, code, severity, value });

  if (player === undefined || player === null) {
    add('player', 'missing', player, 'info');
    return { valid: true, issues };
  }
  if (typeof player !== 'object' || Array.isArray(player)) {
    add('player', 'not_object', player);
    return { valid: false, issues };
  }

  const has = (k) => Object.prototype.hasOwnProperty.call(player, k) && player[k] !== undefined;

  // ── nível e XP: inteiros seguros; nível ≥ 1; 0 ≤ XP < nível × XP_PER_LEVEL ──
  let levelOk = true;   // nível ausente vale 1 (padrão de createPlayer)
  if (!has('level')) add('level', 'missing', undefined, 'info');
  else levelOk = _checkInteger('level', player.level, add) && _checkLevel(player.level, add);
  if (has('xp')) {
    if (_checkInteger('xp', player.xp, add)) {
      if (player.xp < 0) add('xp', 'negative', player.xp);
      else if (levelOk) {
        const level = has('level') ? player.level : 1;
        if (player.xp >= level * XP_CONFIG.XP_PER_LEVEL) add('xp', 'overflow', player.xp);
      }
    }
  } else {
    add('xp', 'missing', undefined, 'info');
  }

  // ── nome ──
  if (!has('name')) add('name', 'missing', undefined, 'info');
  else if (typeof player.name !== 'string') add('name', 'not_string', player.name);
  else if (!player.name.trim()) add('name', 'empty', player.name);

  // ── classe: só chaves próprias de PLAYER_CLASSES (nunca constructor, toString…) ──
  if (!has('playerClass')) add('playerClass', 'missing', undefined, 'info');
  else if (typeof player.playerClass !== 'string' || !Object.prototype.hasOwnProperty.call(PLAYER_CLASSES, player.playerClass)) {
    add('playerClass', 'unknown_class', player.playerClass);
  }

  // ── escolha de classe ──
  if (!has('hasChosenClass')) add('hasChosenClass', 'missing', undefined, 'info');
  else if (typeof player.hasChosenClass !== 'boolean') add('hasChosenClass', 'not_boolean', player.hasChosenClass);

  // ── caminho de desenvolvimento (O1): opcional; valor estranho só avisa ──
  if (has('focusPath') && !isDevelopmentPath(player.focusPath)) {
    add('focusPath', 'unknown_path', player.focusPath, 'warning');
  }

  return { valid: !issues.some((i) => i.severity === 'error'), issues };
}

/** Inteiro seguro? Registra o motivo e devolve false se não for. */
function _checkInteger(field, value, add) {
  if (typeof value === 'string') {
    add(field, /^\s*-?\d+(\.\d+)?\s*$/.test(value) ? 'numeric_string' : 'not_number', value);
    return false;
  }
  if (typeof value !== 'number') { add(field, 'not_number', value); return false; }
  if (!Number.isFinite(value))   { add(field, 'not_finite', value); return false; }
  if (!Number.isInteger(value))  { add(field, 'not_integer', value); return false; }
  if (!Number.isSafeInteger(value)) { add(field, 'unsafe', value); return false; }
  return true;
}

function _checkLevel(level, add) {
  if (level < 1) { add('level', 'below_minimum', level); return false; }
  return true;
}
