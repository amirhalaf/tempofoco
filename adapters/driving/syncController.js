/**
 * Etapa 11c — quando sincronizar e o que mostrar (Regra #27).
 *
 * Só existe no modo conta, com usuário autenticado, na aba dona (main.js).
 * Sincroniza: ao abrir, pouco depois de cada gravação, a cada minuto, quando a
 * rede volta e quando a aba volta a ficar visível. Uma de cada vez.
 *
 * "Sincronizado" só aparece com a confirmação do servidor e nada pendente:
 * falha, resposta estranha ou exceção nunca viram sucesso.
 */
export const SYNC_PHASES = Object.freeze(['idle', 'waiting', 'syncing', 'ok', 'pending', 'failed', 'offline', 'expired', 'error']);

export function createSyncController({
  engine, server, canRun, onStatus = () => {}, onRun = () => {},
  debounceMs = 1500, everyMs = 60000,
  win = globalThis, doc = globalThis.document, now = () => new Date(),
}) {
  let _status = { phase: 'idle', pending: 0, failed: 0, conflicts: 0, at: null };
  let _running = null;
  let _again = false;
  let _soonTimer = null;
  let _interval = null;
  let _stopped = false;

  function set(patch) {
    _status = { ..._status, ...patch };
    try { onStatus({ ..._status }); } catch { /* a tela nunca derruba a sincronização */ }
  }

  async function _once() {
    set({ phase: 'syncing' });
    let ok = false, thrown = null;
    try { ok = (await engine.sync())?.ok === true; } catch (err) { thrown = err; }
    let s = null;
    try { s = await engine.getStatus(); } catch (err) { thrown ??= err; }
    const reason = server.lastError()?.reason ?? null;
    const counts = s ? { pending: s.pending, failed: s.failed.length, conflicts: s.conflicts } : {};
    let phase;
    if (thrown) phase = 'error';
    else if (!ok) phase = reason === 'expired' || reason === 'no_session' ? 'expired' : reason === 'offline' ? 'offline' : 'error';
    else if (s.failed.length) phase = 'failed';
    else if (s.pending) phase = 'pending';
    else phase = 'ok';
    set({ phase, ...counts, ...(ok && !thrown ? { at: now() } : {}) });
    const result = { ok: ok && !thrown, phase, reason };
    try { onRun(result); } catch { /* idem */ }
    return result;
  }

  /** Sincroniza agora (ou espera a que está em andamento). Nunca lança. */
  function run() {
    if (_stopped || !canRun()) return Promise.resolve({ ok: false, phase: _status.phase, reason: 'stopped' });
    if (_running) { _again = true; return _running; }
    clearTimeout(_soonTimer); _soonTimer = null;
    _running = _once().finally(() => {
      _running = null;
      if (_again) { _again = false; soon(); }
    });
    return _running;
  }

  /** Houve uma gravação: sincroniza daqui a pouco, juntando as seguintes. */
  function soon() {
    if (_stopped || _soonTimer) return;
    if (_running) { _again = true; return; }
    if (_status.phase === 'ok') set({ phase: 'waiting' });
    _soonTimer = setTimeout(() => { _soonTimer = null; run(); }, debounceMs);
  }

  const onOnline = () => { run(); };
  const onOffline = () => { if (!_stopped) set({ phase: 'offline' }); };
  const onVisible = () => { if (doc?.visibilityState === 'visible') run(); };

  function start() {
    if (_stopped || _interval) return;
    _interval = setInterval(run, everyMs);
    win.addEventListener?.('online', onOnline);
    win.addEventListener?.('offline', onOffline);
    doc?.addEventListener?.('visibilitychange', onVisible);
  }

  function stop() {
    _stopped = true;
    clearTimeout(_soonTimer); clearInterval(_interval);
    win.removeEventListener?.('online', onOnline);
    win.removeEventListener?.('offline', onOffline);
    doc?.removeEventListener?.('visibilitychange', onVisible);
  }

  return { run, soon, start, stop, status: () => ({ ..._status }) };
}

/** Texto do estado, para a barra lateral e a seção Conta. */
export function syncLabel({ phase, pending = 0, failed = 0, conflicts = 0, at = null }) {
  const n = (q, um, varios) => `${q} ${q === 1 ? um : varios}`;
  const hour = at ? new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(at) : null;
  const kept = pending ? ` · ${n(pending, 'alteração guardada', 'alterações guardadas')}` : '';
  switch (phase) {
    case 'ok':       return { icon: '✅', text: `Sincronizado às ${hour}${conflicts ? ` · ${n(conflicts, 'conflito guardado', 'conflitos guardados')}` : ''}`, kind: 'ok' };
    case 'syncing':  return { icon: '🔄', text: 'Sincronizando…', kind: 'busy' };
    case 'waiting':  return { icon: '⏳', text: 'Alterações por enviar…', kind: 'busy' };
    case 'pending':  return { icon: '⏳', text: `${n(pending, 'alteração', 'alterações')} por enviar`, kind: 'busy' };
    case 'offline':  return { icon: '📴', text: `Sem conexão${kept}`, kind: 'warn' };
    case 'expired':  return { icon: '🔑', text: 'Sessão expirada: entre de novo', kind: 'warn' };
    case 'failed':   return { icon: '⚠️', text: `${n(failed, 'alteração recusada', 'alterações recusadas')} pelo servidor`, kind: 'err' };
    case 'error':    return { icon: '⚠️', text: `Não sincronizado${kept}`, kind: 'err' };
    default:         return { icon: '☁️', text: 'Ainda não sincronizado', kind: 'busy' };
  }
}
