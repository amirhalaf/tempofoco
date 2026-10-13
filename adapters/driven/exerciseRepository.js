/**
 * Repositório de exercícios customizados da Musculação.
 * Só os customizados — o catálogo padrão (DEFAULT_EXERCISE_CATALOG) é uma
 * constante e nunca passa por aqui.
 * Armazena: { custom: Exercise[] }
 */
export function createExerciseRepository() {
  const KEY = 'musculacao_exercicios_v1';

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function save(data) {
    try {
      localStorage.setItem(KEY, JSON.stringify(data));
    } catch {}
  }

  return { load, save };
}
