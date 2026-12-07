/**
 * Repositório de exercícios customizados da Musculação.
 * Só os customizados — o catálogo padrão (DEFAULT_EXERCISE_CATALOG) é uma
 * constante e nunca passa por aqui.
 * Armazena: { custom: Exercise[] }
 */
export function createExerciseRepository({ onSaveError, canWrite, keyFor } = {}) {
  const KEY = 'musculacao_exercicios_v1';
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
