import {
  MIGRATION_KEY, appendEvents, assessCopy, collectPaidMarkers, createEmptyLedger,
  fromTotal, ledgerTotal, parseLedger, proposeMigration, sameProgress,
} from '../../domain/services/xpLedger.js';

/**
 * Etapa 5 — livro-razão local de XP e migração com prévia (Regra #24).
 *
 * Modos:
 *  - 'pending' — ainda não migrado (`initial`), ou a cópia em sched_v2 mudou
 *    por fora depois da migração (`reconcile`). O XP continua funcionando
 *    EXATAMENTE como antes (direto em sched_v2.player) até o usuário revisar
 *    a prévia e confirmar. Nada com XP, nível, correção ou recompensa paga é
 *    migrado sozinho; só um perfil sem nada a migrar (F5) ganha o
 *    livro-razão zerado no boot.
 *  - 'active'  — o XP é a soma do livro-razão; sched_v2.player.level/xp
 *    continua gravado como CÓPIA calculada (a versão anterior do app segue
 *    abrindo os mesmos dados).
 *  - 'blocked' — livro-razão ou sched_v2 ilegível: nenhum dos dois é
 *    regravado (ficam para recuperação), nada é migrado e o XP segue o modo
 *    antigo.
 *
 * Ordem das gravações (sem transação entre chaves, Regra #22):
 *   registro (hábito/livro) → livro-razão → cópia em sched_v2.
 * A cópia falhou → o livro-razão volta ao anterior e o chamador desfaz o
 * registro (compensateFailedXp). Se nem a volta do livro-razão gravar, o
 * evento fica nele (é a fonte de verdade): a cópia é corrigida no próximo
 * carregamento ('copy_behind') e refazer a ação não paga de novo (mesma chave).
 *
 * @param {{ ledgerRepository, stateRepository, readStateText: () => ({ok:boolean, text?:string|null}),
 *           getState, setState, readPaidSources: () => ({habits:object[], books:object[]}),
 *           notifier, now?: () => Date, newId: () => string }} deps
 */
export function makeXpLedgerUseCases({
  ledgerRepository, stateRepository, readStateText, getState, setState,
  readPaidSources, notifier, now = () => new Date(), newId,
}) {
  let _status = { mode: 'pending', kind: 'initial' };

  function _readLedger() {
    const r = ledgerRepository.loadText();
    if (!r.ok) return { state: 'unreadable', reason: 'inaccessible' };
    if (r.text === null || r.text === undefined) return { state: 'missing' };
    const p = parseLedger(r.text);
    return p.ok ? { state: 'ok', ledger: p.ledger } : { state: 'unreadable', reason: p.reason };
  }

  /** sched_v2.player exatamente como está gravado (sem os padrões de createPlayer). */
  function _readStoredPlayer() {
    const r = readStateText();
    if (!r?.ok) return { ok: false, reason: 'state_inaccessible' };
    if (r.text === null || r.text === undefined) return { ok: true, raw: undefined };
    let doc;
    try { doc = JSON.parse(r.text); } catch { return { ok: false, reason: 'state_unreadable' }; }
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return { ok: false, reason: 'state_unreadable' };
    return { ok: true, raw: doc.player };
  }

  function _compute() {
    const L = _readLedger();
    if (L.state === 'unreadable') return { status: { mode: 'blocked', reason: 'ledger_unreadable', detail: L.reason }, L };
    const S = _readStoredPlayer();
    if (!S.ok) return { status: { mode: 'blocked', reason: S.reason }, L, S };
    if (L.state === 'missing') return { status: { mode: 'pending', kind: 'initial' }, L, S };
    const shown = proposeMigration(S.raw).current;
    const a = assessCopy(L.ledger, shown);
    if (a.state === 'diverged') return { status: { mode: 'pending', kind: 'reconcile' }, L, S };
    return { status: { mode: 'active', derived: a.derived, copyBehind: a.state === 'copy_behind' }, L, S };
  }

  function refresh() {
    _status = _compute().status;
    return _status;
  }

  /**
   * Chamado no init(), depois de carregar sched_v2 no estado. Com o
   * livro-razão ativo, o nível/XP mostrado vem dele; uma cópia atrasada é
   * corrigida (só nesse caso há gravação no boot).
   */
  function boot() {
    let { status } = _compute();
    _status = status;
    status = _autoMigrateIfNothingToMigrate(status);
    if (status.mode !== 'active') return status;
    const s = getState();
    const next = { ...s, player: { ...s.player, level: status.derived.level, xp: status.derived.xp } };
    if (status.copyBehind) stateRepository.save(next);   // falhou → corrige na próxima gravação
    setState(next);
    return status;
  }

  /**
   * F5 (opção A): sem nada de antigo para migrar, o livro-razão é criado no
   * boot, sem prévia. "Nada a migrar" = migração inicial pendente, total 0
   * (nível 1, 0 XP, inclusive perfil sem jogador gravado), nenhuma mudança que
   * peça revisão e nenhum marcador de recompensa já paga. Qualquer outra coisa
   * — XP, nível > 1, dado a corrigir, recompensa paga — continua pedindo a
   * prévia e a confirmação, como antes.
   * Usa o mesmo caminho da confirmação (mesmo evento `migration:initial`, com
   * valor 0, e registro em `migrations[]` com `auto:true`). Gravação recusada
   * → segue pendente, como se nada tivesse acontecido (sched_v2 não é tocado).
   */
  function _autoMigrateIfNothingToMigrate(status) {
    if (status.mode !== 'pending' || status.kind !== 'initial') return status;
    const plan = preview();
    if (!plan || plan.requiresAck || plan.proposal.target.total !== 0 || plan.markers.length > 0) return _status;
    const r = confirm({ fingerprint: plan.fingerprint, choice: 'adopt', auto: true });
    return r.ok ? _status : status;
  }

  function isActive() { return _status.mode === 'active'; }

  function getStatus() {
    if (_status.mode !== 'active') return { ..._status };
    const L = _readLedger();
    if (L.state !== 'ok') return { ..._status };
    const total = ledgerTotal(L.ledger);
    return {
      mode: 'active',
      ...fromTotal(total),
      total,
      events: L.ledger.events.length,
      migratedAt: L.ledger.migrations[0]?.at ?? null,
    };
  }

  /**
   * Concede XP pelo livro-razão (modo ativo). Chave já registrada não paga.
   * @param {{ key:string, amount:number, source:string, date?:string, ref?:string }[]} entries
   * @returns {{ gained:number, didLevelUp:boolean, newLevel:number, saved:boolean, duplicate?:boolean }}
   */
  function grant(entries) {
    const s = getState();
    const fail = { gained: 0, didLevelUp: false, newLevel: s.player.level, saved: false };
    const L = _readLedger();
    if (L.state !== 'ok') {
      notifier.notify('O livro-razão de XP não pôde ser lido — nenhum XP foi concedido. Recarregue a página.', 'err');
      refresh();
      return fail;
    }
    const before = fromTotal(ledgerTotal(L.ledger));
    const r = appendEvents(L.ledger, entries, { createdAt: now().toISOString(), newId });
    if (r.added.length === 0) {
      return { gained: 0, didLevelUp: false, newLevel: before.level, saved: true, duplicate: true };
    }
    const after = fromTotal(ledgerTotal(r.ledger));
    if (ledgerRepository.save(r.ledger) === false) return fail;

    const next = { ...s, player: { ...s.player, level: after.level, xp: after.xp } };
    if (stateRepository.save(next) === false) {
      if (ledgerRepository.save(L.ledger) === false) {
        notifier.notify('O XP ficou registrado no livro-razão, mas a cópia do personagem não foi salva. Ele aparece ao recarregar a página, e repetir a ação não paga de novo.', 'err');
      }
      return fail;
    }
    setState(next);
    const gained = r.added.reduce((sum, e) => sum + e.amount, 0);
    const didLevelUp = after.level > before.level;
    if (didLevelUp) notifier.notify(`🎉 Level Up! Você alcançou o nível ${after.level}!`, 'ok');
    return { gained, didLevelUp, newLevel: after.level, saved: true, duplicate: r.duplicates.length > 0 };
  }

  /**
   * Prévia da migração — só leitura. null quando não há nada pendente.
   * `fingerprint` amarra a confirmação a ESTA prévia: se qualquer dado mudar
   * antes de confirmar, a confirmação é recusada e a prévia é refeita.
   */
  function preview() {
    const { status, L, S } = _compute();
    _status = status;
    if (status.mode !== 'pending') return null;
    const proposal = proposeMigration(S.raw);
    const ledger = L.state === 'ok' ? L.ledger : null;
    const ledgerTotalBefore = ledger ? ledgerTotal(ledger) : 0;
    const existing = new Set(ledger ? ledger.events.map((e) => e.key) : []);
    const all = collectPaidMarkers(readPaidSources());
    const markers = all.entries.filter((m) => !existing.has(m.key));
    const markerSummary = collectPaidMarkers({ habits: [], books: [] }).summary;
    for (const m of markers) markerSummary[m.key.startsWith('book:') ? 'books' : m.key.includes(':claim:') ? 'claims' : 'progress']++;
    return {
      kind: status.kind,
      original: S.raw,
      proposal,
      ledger: ledger ? fromTotal(ledgerTotalBefore) : null,
      ledgerTotal: ledgerTotalBefore,
      delta: proposal.target.total - ledgerTotalBefore,
      markers,
      markerSummary,
      requiresAck: status.kind === 'reconcile' || proposal.requiresAck,
      fingerprint: JSON.stringify([status.kind, S.raw ?? null, ledgerTotalBefore, ledger?.events.length ?? 0, markers.map((m) => m.key)]),
    };
  }

  /**
   * Confirma a prévia.
   * @param {{ fingerprint:string, choice?:'adopt'|'keep', acknowledged?:boolean }} _
   *   adopt — usa o valor proposto a partir de sched_v2 (única opção na migração inicial)
   *   keep  — só na reconciliação: mantém o livro-razão e regrava a cópia a partir dele
   * @returns {{ ok:true, result:{level:number, xp:number} } | { ok:false, reason:string, inconsistent?:boolean }}
   */
  function confirm({ fingerprint, choice = 'adopt', acknowledged = false, auto = false } = {}) {
    const plan = preview();
    if (!plan) return { ok: false, reason: 'not_pending' };
    if (plan.fingerprint !== fingerprint) return { ok: false, reason: 'changed' };
    if (choice !== 'adopt' && !(choice === 'keep' && plan.kind === 'reconcile')) return { ok: false, reason: 'invalid_choice' };
    if (plan.requiresAck && !acknowledged) return { ok: false, reason: 'ack' };

    const at = now().toISOString();
    const L = _readLedger();
    const base = L.state === 'ok' ? L.ledger : createEmptyLedger(at);
    const entries = [];
    if (plan.kind === 'initial') {
      entries.push({ key: MIGRATION_KEY, amount: plan.proposal.target.total, source: 'migration' });
    } else if (choice === 'adopt' && plan.delta !== 0) {
      entries.push({ key: `reconcile:${newId()}`, amount: plan.delta, source: 'reconcile' });
    }
    entries.push(...plan.markers);
    const appended = appendEvents(base, entries, { createdAt: at, newId });
    const result = choice === 'keep'
      ? plan.ledger
      : { level: plan.proposal.target.level, xp: plan.proposal.target.xp };
    const record = {
      id: newId(),
      kind: plan.kind,
      choice,
      at,
      original: plan.original === undefined ? null : JSON.parse(JSON.stringify(plan.original)),
      shown: plan.proposal.current,
      ledgerBefore: plan.ledger,
      result,
      delta: choice === 'keep' ? 0 : plan.delta,
      changes: choice === 'keep' ? [] : plan.proposal.changes,
      markers: plan.markers.length,
      acknowledged: !!acknowledged,
      ...(auto ? { auto: true } : {}),   // F5: criado no boot, sem prévia (nada a migrar)
    };
    const next = { ...appended.ledger, migrations: [...base.migrations, record] };
    if (ledgerRepository.save(next) === false) { refresh(); return { ok: false, reason: 'save' }; }

    if (!sameProgress(plan.proposal.current, result)) {
      const s = getState();
      const nextState = { ...s, player: { ...s.player, level: result.level, xp: result.xp } };
      if (stateRepository.save(nextState) === false) {
        const reverted = L.state === 'ok' ? ledgerRepository.save(base) !== false : ledgerRepository.remove();
        refresh();
        return { ok: false, reason: 'save', inconsistent: !reverted };
      }
      setState(nextState);
    }
    refresh();
    return { ok: true, result };
  }

  return { boot, refresh, isActive, getStatus, grant, preview, confirm };
}
