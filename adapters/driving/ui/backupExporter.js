import { fmtD } from '../../../shared/utils.js';
import { BACKUP_KEYS, buildBackup, verifyBackup, backupFileName } from '../../../domain/services/backupBuilder.js';

/**
 * Etapa 3 — botão "Baixar backup" das Configurações.
 *
 * Tudo acontece no aparelho: lê as chaves ativas (só leitura), monta o JSON,
 * confere o arquivo gerado (formato, chaves, conteúdo e SHA-256) e só então
 * entrega o download por um Blob local. Nenhuma requisição de rede, nenhuma
 * gravação no armazenamento. Qualquer falha avisa e não baixa nada.
 *
 * @param {{ readSnapshot: (keys: string[]) => ({ok:true, raw:Object}|{ok:false}),
 *           notifier: { notify(msg: string, type?: string): void },
 *           now?: () => Date,
 *           digest?: (text: string) => Promise<string>,
 *           download?: (fileName: string, text: string) => void }} deps
 */
export function createBackupExporter({ readSnapshot, notifier, now = () => new Date(), digest = sha256Hex, download = downloadText }) {
  let busy = false;

  /** @returns {Promise<{ ok: boolean, reason?: string, fileName?: string, warnings?: object[] }>} */
  async function exportBackup() {
    if (busy) return { ok: false, reason: 'busy' };
    busy = true;
    try {
      const snap = readSnapshot(BACKUP_KEYS);
      if (!snap.ok) return _fail('storage', 'Não foi possível ler os dados deste navegador. Nenhum backup foi gerado.');

      const at = now();
      let built;
      try {
        built = await buildBackup(snap.raw, { exportedAt: at.toISOString(), digest });
      } catch {
        return _fail('digest', 'Este navegador não conseguiu gerar a verificação do backup. Nenhum arquivo foi baixado.');
      }
      if (!built.ok) return _fail(built.reason, 'Não foi possível montar o arquivo de backup. Nenhum arquivo foi baixado.');

      const check = await verifyBackup(built.text, built.expected, { digest });
      if (!check.ok) return _fail('verify', 'O backup gerado não passou na verificação. Nenhum arquivo foi baixado.');

      const fileName = backupFileName(fmtD(at));
      try { download(fileName, built.text); } catch {
        return _fail('download', 'Não foi possível baixar o arquivo de backup.');
      }

      const { warnings } = built.backup;
      if (warnings.length) notifier.notify(`Backup baixado (${fileName}), com aviso: ${warnings[0].message}`, 'err');
      else notifier.notify(`💾 Backup baixado: ${fileName}`, 'ok');
      return { ok: true, fileName, warnings };
    } finally {
      busy = false;
    }
  }

  function _fail(reason, message) {
    notifier.notify(message, 'err');
    return { ok: false, reason };
  }

  return { exportBackup };
}

/** SHA-256 em hexadecimal (Web Crypto). Lança se o navegador não o oferecer. */
async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(text);
  const hash = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Entrega um arquivo de texto por Blob local (sem rede). */
function downloadText(fileName, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
