import { HABIT_CONFIGS } from '../../shared/constants.js';
import { validatePlayer } from './playerValidator.js';

/**
 * Etapa 3 (contas e sincronização) — backup local em JSON. Só exportação:
 * nada aqui restaura, importa ou grava no armazenamento.
 *
 * Puro: recebe o texto bruto de cada chave (como está no localStorage) e
 * devolve o arquivo. O resumo de cada chave (SHA-256) vem por injeção
 * (`digest`), para o mesmo código rodar no navegador e nos testes.
 */

export const BACKUP_FORMAT  = 'tempofoco-backup';
export const BACKUP_VERSION = 1;

/**
 * Chaves de dados ATIVOS do TempoFoco, numa lista fechada: qualquer outra
 * chave da mesma origem (outro projeto em localhost, por exemplo) nunca entra.
 * Ficam fora de propósito: `tf_owner` (trava de aba, dado de execução) e os
 * campos acadêmicos antigos de `sched_v2`.
 */
export const BACKUP_KEYS = Object.freeze([
  'sched_v2',
  ...Object.values(HABIT_CONFIGS).map((c) => c.storageKey),
  'biblioteca_v1',
  'biblioteca_resenhas_v1',
  'musculacao_exercicios_v1',
  'musculacao_fichas_v1',
  'musculacao_sessoes_v1',
  'calendar_v1',
  'diary_v1',
  'theme',
  'xp_ledger_v1',   // Etapa 5: livro-razão de XP (com a cópia do jogador original)
  'cardio_v1',      // Cardio V1 (C2): corridas e caminhadas
]);

/** Único campo ativo de `sched_v2`; o resto é do sistema acadêmico removido. */
const SCHED_ACTIVE_FIELDS = ['player'];

/**
 * Monta o backup.
 * @param {Object<string, string|null>} rawByKey  texto bruto de cada chave (null = ausente)
 * @param {{ exportedAt: string, digest: (text: string) => Promise<string>,
 *           serialize?: (obj: object) => string }} opts
 * @returns {Promise<{ ok: true, text: string, backup: object, expected: Object<string,string> }
 *                 | { ok: false, reason: 'serialize' }>}
 *   expected — o texto que cada chave deve ter no arquivo (para a verificação)
 */
export async function buildBackup(rawByKey, { exportedAt, digest, serialize = (o) => JSON.stringify(o, null, 2) }) {
  const keys = {};
  const missing = [];
  const warnings = [];

  for (const key of BACKUP_KEYS) {
    const raw = rawByKey[key];
    if (raw === null || raw === undefined) { missing.push(key); continue; }
    if (key !== 'sched_v2') { keys[key] = raw; continue; }

    // sched_v2: só o jogador. Ilegível → fica fora, com aviso (nunca "conserta").
    let parsed;
    try { parsed = JSON.parse(raw); } catch { parsed = undefined; }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      warnings.push({ key, code: 'unreadable', message: 'O estado principal (sched_v2) está ilegível: o jogador não pôde ser exportado.' });
      continue;
    }
    if (!Object.prototype.hasOwnProperty.call(parsed, 'player')) {
      warnings.push({ key, code: 'no_player', message: 'O estado principal (sched_v2) não tem jogador.' });
      continue;
    }
    const active = {};
    for (const field of SCHED_ACTIVE_FIELDS) active[field] = parsed[field];
    keys[key] = JSON.stringify(active);
    const check = validatePlayer(parsed.player);
    if (!check.valid) {
      const codes = check.issues.filter((i) => i.severity === 'error').map((i) => `${i.field}:${i.code}`);
      warnings.push({ key, code: 'invalid_player', message: `O jogador tem dados inválidos, exportados como estão: ${codes.join(', ')}.` });
    }
  }

  const checksums = {};
  for (const [key, text] of Object.entries(keys)) checksums[key] = `sha256-${await digest(text)}`;

  const backup = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt,
    keys,
    checksums,
    missing,
    excluded: { sched_v2: 'Só o jogador; os campos do sistema acadêmico antigo não são exportados.' },
    warnings,
  };
  let text;
  try { text = serialize(backup); } catch { return { ok: false, reason: 'serialize' }; }
  if (typeof text !== 'string') return { ok: false, reason: 'serialize' };
  return { ok: true, text, backup, expected: { ...keys } };
}

/**
 * Confere o arquivo gerado antes de entregá-lo: é JSON do formato certo,
 * tem exatamente as chaves esperadas com o texto esperado, e cada resumo
 * bate com o conteúdo.
 * @returns {Promise<{ ok: true } | { ok: false, reason: string, key?: string }>}
 */
export async function verifyBackup(text, expected, { digest }) {
  let b;
  try { b = JSON.parse(text); } catch { return { ok: false, reason: 'not_json' }; }
  if (!b || b.format !== BACKUP_FORMAT || b.version !== BACKUP_VERSION) return { ok: false, reason: 'format' };
  if (!b.keys || typeof b.keys !== 'object' || !b.checksums || typeof b.checksums !== 'object') return { ok: false, reason: 'format' };
  const got = Object.keys(b.keys).sort();
  const want = Object.keys(expected).sort();
  if (got.length !== want.length || got.some((k, i) => k !== want[i])) return { ok: false, reason: 'keys' };
  for (const key of want) {
    if (b.keys[key] !== expected[key]) return { ok: false, reason: 'content', key };
    if (b.checksums[key] !== `sha256-${await digest(expected[key])}`) return { ok: false, reason: 'checksum', key };
  }
  if (b.keys.sched_v2 !== undefined) {
    const sched = JSON.parse(b.keys.sched_v2);
    if (Object.keys(sched).some((f) => !SCHED_ACTIVE_FIELDS.includes(f))) return { ok: false, reason: 'legacy', key: 'sched_v2' };
  }
  return { ok: true };
}

/** "tempofoco-backup-2026-11-17.json" (data local do aparelho). */
export function backupFileName(localDate) {
  return `tempofoco-backup-${localDate}.json`;
}
