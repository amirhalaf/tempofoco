/**
 * AUD-05 — Uma única aba grava por vez.
 *
 * Duas camadas:
 *  1. Web Locks (`navigator.locks`): exclusividade. A aba segura a trava
 *     `tempofoco-app` até fechar/recarregar (o navegador libera sozinho).
 *  2. Cerca síncrona de dono: ao obter o controle, a aba grava seu id em
 *     `localStorage.tf_owner`. Toda gravação do app passa por `canWrite()`,
 *     que exige controle E `tf_owner === este id`. Assim, um callback atrasado
 *     de uma aba que perdeu a trava (o aviso do Web Locks é assíncrono) ou
 *     que estava suspensa é recusado na hora de gravar.
 *
 * Uma aba só passa a ter o controle na inicialização (ou recarregando para
 * assumir), sempre ANTES de ler o estado — então nenhuma aba grava a partir
 * de um estado lido antes de outra aba ter gravado.
 *
 * Sem Web Locks: só a cerca. A aba mais recente vira a dona e as anteriores
 * ficam sem gravar; `protected:false` para a interface avisar.
 *
 * LIMITE (documentado): o localStorage não tem transação entre ler
 * `tf_owner` e gravar. Se outra aba assumir exatamente entre essas duas
 * operações (microssegundos), uma gravação ainda pode entrar; numa operação
 * com duas gravações (registro + XP), a segunda e a compensação podem ser
 * recusadas. Isto NÃO é uma garantia atômica.
 */
const LOCK_NAME = 'tempofoco-app';
const OWNER_KEY = 'tf_owner';
const WAIT_FOR_RELEASE_MS = 1500;   // recarga da própria aba: espera a trava antiga ser liberada
const SETTLE_MS = 150;              // ao assumir: deixa terminar uma gravação já em andamento na aba anterior

const _newId = () =>
  (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`);
const _sleep = ms => new Promise(r => setTimeout(r, ms));

export function createTabOwnership({ locks = globalThis.navigator?.locks } = {}) {
  const id = _newId();
  const isProtected = !!locks?.request;
  let hasControl = false;
  let releaseLock = null;
  const lostHandlers = [];

  function _readOwner() { return localStorage.getItem(OWNER_KEY); }

  /** Portão síncrono de toda gravação do app. */
  function canWrite() {
    if (!hasControl) return false;
    try {
      return _readOwner() === id;
    } catch {
      // Armazenamento inacessível (AUD-07): não há o que proteger; a gravação
      // vai falhar no repositório e ser avisada pelo AUD-06.
      return true;
    }
  }

  function _lose() {
    if (!hasControl) return;
    hasControl = false;
    lostHandlers.forEach(fn => { try { fn(); } catch { /* pausar nunca pode lançar */ } });
  }

  async function _takeOwnership({ settle }) {
    try { localStorage.setItem(OWNER_KEY, id); } catch { /* sem armazenamento: nada a cercar */ }
    hasControl = true;
    if (settle) await _sleep(SETTLE_MS);
  }

  /**
   * Tenta obter o controle.
   * @param {{ steal?: boolean }} opts — steal: tomar a trava de outra aba
   * @returns {Promise<boolean>} true se esta aba passou a ter o controle
   */
  async function acquire({ steal = false } = {}) {
    if (!isProtected) {
      await _takeOwnership({ settle: true });
      return true;
    }
    const granted = await new Promise((resolve) => {
      const opts = steal ? { steal: true } : { signal: AbortSignal.timeout(WAIT_FOR_RELEASE_MS) };
      locks.request(LOCK_NAME, opts, (lock) => {
        if (!lock) { resolve(false); return undefined; }
        resolve(true);
        // Segura a trava até a aba fechar/recarregar ou release().
        return new Promise((r) => { releaseLock = r; });
      }).catch(() => {
        // Timeout (outra aba viva tem a trava) ou AbortError (trava roubada).
        if (hasControl) _lose(); else resolve(false);
      });
    });
    if (granted) await _takeOwnership({ settle: steal });
    return granted;
  }

  /** Solta o controle (ex.: erro na inicialização) para não bloquear outras abas. */
  function release() {
    hasControl = false;
    if (releaseLock) { releaseLock(); releaseLock = null; }
  }

  /** Registra o que fazer ao perder o controle (pausar, parar timers). */
  function onLost(fn) { lostHandlers.push(fn); }

  // Outra aba gravou um dono novo: esta perdeu o controle (também cobre o modo sem Web Locks).
  globalThis.addEventListener?.('storage', (e) => {
    if (e.key === OWNER_KEY && e.newValue !== id) _lose();
  });

  return { id, isProtected, canWrite, acquire, release, onLost, hasControl: () => hasControl };
}
