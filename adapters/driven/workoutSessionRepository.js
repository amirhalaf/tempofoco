/**
 * Repositório do Diário de Treino (sessões).
 * Chave separada de musculacao_fichas_v1/musculacao_exercicios_v1 — mesmo
 * padrão de um agregado por chave usado em todo o projeto.
 * Armazena: { sessions: WorkoutSession[] }
 */
export function createWorkoutSessionRepository() {
  const KEY = 'musculacao_sessoes_v1';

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
