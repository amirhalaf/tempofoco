/**
 * Repositório do Diário de Treino (sessões).
 * Chave separada de musculacao_fichas_v1/musculacao_exercicios_v1 — mesmo
 * padrão de um agregado por chave usado em todo o projeto.
 * Armazena: { sessions: WorkoutSession[] }
 */
export function createWorkoutSessionRepository({ onSaveError, canWrite, keyFor } = {}) {
  const KEY = 'musculacao_sessoes_v1';
  // Etapa 7 (Regra #26): chave física do escopo desta página — no modo local é
  // a chave de sempre; numa conta, `acct:<id>:` + a chave. Resolvida a cada
  // acesso, dentro do try: escopo indisponível = nada é lido nem gravado.
  const key = () => (keyFor ? keyFor(KEY) : KEY);

  function load() {
    try {
      const raw = localStorage.getItem(key());
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  /** @returns {boolean} false se a gravação falhou (avisa onSaveError — AUD-06). */
  function save(data) {
    // AUD-05: só a aba que tem o controle grava (sem aviso: a tela de pausa explica).
    if (canWrite && !canWrite()) return false;
    let k = KEY;
    try {
      localStorage.setItem(k = key(), JSON.stringify(data));
      return true;
    } catch {
      onSaveError?.(k);
      return false;
    }
  }

  return { load, save };
}
