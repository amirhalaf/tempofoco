/**
 * AUD-06 — Compensação entre chaves de armazenamento.
 *
 * Hábitos e livros gravam o próprio registro (habit_*_v1 / biblioteca_v1) e
 * depois o XP no estado principal (sched_v2). Não existe gravação atômica
 * entre duas chaves: se o XP falha depois que o registro foi gravado, o
 * registro anterior é gravado de volta — nada é concedido e nada fica
 * marcado como feito sem o XP correspondente.
 *
 * Se essa segunda gravação também falhar, a inconsistência é informada
 * explicitamente (registro gravado, XP não) e a operação nunca é anunciada
 * como concluída.
 *
 * @param {{ repository, previous: Object, notifier, undone: string }} _
 *   undone — o que foi desfeito, em linguagem do usuário
 * @returns {{ saved: false, inconsistent: boolean }}
 */
export function compensateFailedXp({ repository, previous, notifier, undone }) {
  if (repository.save(previous) === false) {
    notifier.notify(
      'Não foi possível salvar e os dados ficaram inconsistentes: o registro foi gravado, mas o XP não. Libere espaço no navegador e recarregue a página.',
      'err',
    );
    return { saved: false, inconsistent: true };
  }
  notifier.notify(`Não foi possível salvar o XP. ${undone}`, 'err');
  return { saved: false, inconsistent: false };
}
