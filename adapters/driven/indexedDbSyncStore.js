import { isValidAccountId } from '../../domain/services/storageScope.js';

/**
 * Etapa 8 — base e fila da sincronização no IndexedDB (D17, Regra #27).
 *
 * Um banco por conta: `tempofoco-sync:<accountId>` (o id segue a Regra #26).
 * O modo local nunca abre este banco. Stores:
 *  - base        (keyPath `key` = "<tabela>:<id>") — última versão do servidor conhecida;
 *  - outbox      (keyPath `key`) — uma operação por linha pendente;
 *  - conflicts   (keyPath `id`)  — o lado que não prevaleceu (D15/D16/D20), nunca apagado aqui;
 *  - adjustments (keyPath `id`)  — linhas recusadas por chave repetida (ex.: XP já pago);
 *  - meta        (keyPath `name`) — cursor de recebimento.
 * `commit` grava tudo numa ÚNICA transação: ou entra inteiro, ou nada entra.
 */
export const SYNC_DB_PREFIX = 'tempofoco-sync:';
const STORES = ['base', 'outbox', 'conflicts', 'adjustments', 'meta'];

const req = (r) => new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });

export function createIndexedDbSyncStore({ accountId, idb = globalThis.indexedDB } = {}) {
  if (!isValidAccountId(accountId)) throw new Error('id de conta inválido');
  if (!idb) throw new Error('IndexedDB indisponível');
  const name = SYNC_DB_PREFIX + accountId;
  let _db = null;

  function open() {
    if (_db) return _db;
    _db = new Promise((resolve, reject) => {
      const r = idb.open(name, 1);
      r.onupgradeneeded = () => {
        const db = r.result;
        db.createObjectStore('base', { keyPath: 'key' });
        db.createObjectStore('outbox', { keyPath: 'key' });
        db.createObjectStore('conflicts', { keyPath: 'id' });
        db.createObjectStore('adjustments', { keyPath: 'id' });
        db.createObjectStore('meta', { keyPath: 'name' });
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => { _db = null; reject(r.error); };
      r.onblocked = () => { _db = null; reject(new Error('banco bloqueado por outra aba')); };
    });
    return _db;
  }

  async function read(store, fn) {
    const db = await open();
    return req(fn(db.transaction(store, 'readonly').objectStore(store)));
  }

  return {
    name,
    getBase: (table, id) => read('base', (s) => s.get(`${table}:${id}`)).then((v) => v ?? null),
    listBaseKeys: () => read('base', (s) => s.getAll()).then((all) => all.map(({ table, id }) => ({ table, id }))),
    listOps: () => read('outbox', (s) => s.getAll()),
    listConflicts: () => read('conflicts', (s) => s.getAll()),
    listAdjustments: () => read('adjustments', (s) => s.getAll()),
    getMeta: (key) => read('meta', (s) => s.get(key)).then((v) => (v ? v.value : undefined)),

    /** Grava um lote atomicamente. Conflito já registrado (mesmo id) não é sobrescrito. */
    async commit({ bases = [], ops = [], deleteOps = [], conflicts = [], adjustments = [], meta = {} } = {}) {
      const db = await open();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORES, 'readwrite');
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error ?? new Error('transação abortada'));
        try {
          for (const b of bases) tx.objectStore('base').put(b);
          for (const op of ops) tx.objectStore('outbox').put(op);
          for (const key of deleteOps) tx.objectStore('outbox').delete(key);
          for (const c of conflicts) tx.objectStore('conflicts').add(c).onerror = (e) => { e.preventDefault(); e.stopPropagation(); };
          for (const a of adjustments) tx.objectStore('adjustments').put(a);
          for (const [k, value] of Object.entries(meta)) tx.objectStore('meta').put({ name: k, value });
        } catch (err) {
          // Registro inválido lança na hora: sem abortar, o que veio antes seria gravado.
          try { tx.abort(); } catch { /* já encerrada */ }
          reject(err);
        }
      });
    },

    close() { if (_db) _db.then((db) => db.close(), () => {}); _db = null; },
  };
}
