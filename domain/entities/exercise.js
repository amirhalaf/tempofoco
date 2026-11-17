import { newId } from '../../shared/utils.js';

/**
 * Entidade exercício customizado da Musculação (Regra #16).
 * Exercícios do catálogo padrão (DEFAULT_EXERCISE_CATALOG, shared/constants.js)
 * NUNCA passam por aqui — são constantes já completas, nunca persistidas.
 * createExercise() normaliza só exercícios customizados carregados de
 * musculacao_exercicios_v1, com defaults seguros pra dado antigo/corrompido.
 */
export function createExercise({ id, name, muscleGroups, equipment, isCustom, archived, createdAt } = {}) {
  return {
    id:           id ?? newId(),
    name:         String(name || '').trim(),
    muscleGroups: Array.isArray(muscleGroups) ? muscleGroups.filter((g) => typeof g === 'string' && g) : [],
    equipment:    equipment ? String(equipment).trim() : '',
    isCustom:     isCustom ?? true,
    archived:     archived ?? false,
    createdAt:    createdAt ?? new Date().toISOString(),
  };
}
