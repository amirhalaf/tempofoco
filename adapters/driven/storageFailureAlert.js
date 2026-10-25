/**
 * AUD-06 — Aviso central de falha de gravação.
 *
 * Todos os repositórios recebem `onSaveError` deste adaptador. Quando o
 * navegador recusa uma gravação (armazenamento cheio, modo privado...), a
 * pessoa vê um aviso explícito em vez de nada.
 *
 * Uma única operação pode tentar gravar mais de uma chave (ex.: hábito +
 * XP): o aviso aparece uma vez por operação — falhas seguintes no mesmo
 * ciclo síncrono são ignoradas, e o próximo ciclo pode avisar de novo.
 * Mensagens mais específicas que o caso de uso mostre depois (ex.: "o
 * resgate foi desfeito") substituem esta, porque o toast é único.
 *
 * @param {{ notify(message: string, type?: string): void }} notifier
 * @returns {{ onSaveError(key: string): void }}
 */
const MESSAGE = 'Não foi possível salvar: o armazenamento do navegador está cheio ou indisponível. A última alteração não foi gravada.';

export function createStorageFailureAlert(notifier) {
  let alertedThisTick = false;

  function onSaveError() {
    if (alertedThisTick) return;
    alertedThisTick = true;
    notifier.notify(MESSAGE, 'err');
    queueMicrotask(() => { alertedThisTick = false; });
  }

  return { onSaveError };
}
