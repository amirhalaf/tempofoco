import { esc } from '../../../shared/utils.js';

/**
 * Etapa 5 — prévia e confirmação da migração do XP para o livro-razão
 * (Regra #24, D14). Nada é migrado sem passar por aqui:
 *  - Configurações (#xpmig-box): situação do livro-razão e a prévia
 *    (atual × proposto, diferenças, marcadores, backup, confirmação).
 *  - Início (#inicio-xpmig-banner): aviso enquanto houver algo para revisar.
 *
 * @param {{ ledgerUC, notifier, onChanged: () => void }} deps
 *   onChanged — redesenha o que mostra nível/XP depois de uma confirmação
 */
export function createXpMigrationRenderer({ ledgerUC, notifier, onChanged }) {
  let _plan = null;
  let _ack  = false;

  const LABEL = { level: 'Nível', xp: 'XP' };

  function _val(v) {
    if (v === undefined) return '(ausente)';
    if (typeof v === 'string') return `"${v}" (texto)`;
    if (v !== null && typeof v === 'object') return JSON.stringify(v);
    return String(v);
  }

  function _fmtNum(n) { return Number(n).toLocaleString('pt-BR'); }

  function _changeText(c, target) {
    const from = _val(c.from);
    switch (c.code) {
      case 'missing':        return `${LABEL[c.field]} não gravado: vale ${c.to}, o padrão que o app já mostra. Nada muda na tela.`;
      case 'numeric_string': return `${LABEL[c.field]} gravado como texto ${from}: vira o número ${c.to}, com o mesmo valor.`;
      case 'negative':       return `XP negativo (${from}) vira 0. Você mantém o nível ${target.level} e ganha ${_fmtNum(-Number(c.from))} XP para zerar (D14).`;
      case 'overflow':       return `XP ${from} passa do limite do nível ${c.levelFrom} (máximo ${_fmtNum(c.limit)}). O excedente sobe de nível, como num ganho normal: fica nível ${c.levelTo} com ${_fmtNum(c.to)} XP, e o total de ${_fmtNum(c.total)} XP é preservado.`;
      case 'level_reset':    return `XP ${from} vira 0, porque o nível volta para 1.`;
      case 'not_object':     return `O jogador está gravado num formato inválido (${from}): fica nível 1 com 0 XP.`;
      default:
        return c.field === 'level'
          ? `Nível inválido (${from}) vira 1, com 0 XP: o nível não pode ser mantido. O valor original fica guardado no livro-razão.`
          : `XP inválido (${from}) vira 0. Você mantém o nível ${target.level}.`;
    }
  }

  function _signed(n) { return n > 0 ? `+${_fmtNum(n)}` : n < 0 ? `−${_fmtNum(-n)}` : '0'; }

  function _statusHTML(st) {
    if (st.mode === 'active') {
      const since = st.migratedAt ? new Date(st.migratedAt).toLocaleDateString('pt-BR') : '';
      return `<p class="xpmig-status" data-xpmig-status="active">Livro-razão ativo${since ? ` desde ${esc(since)}` : ''}: nível ${esc(st.level)}, ${esc(_fmtNum(st.total))} XP no total, ${esc(st.events)} eventos. Cada recompensa é contada uma vez só.</p>`;
    }
    if (st.mode === 'blocked') {
      const why = st.reason === 'ledger_unreadable'
        ? 'O livro-razão de XP gravado neste navegador não pôde ser lido. Ele foi mantido como está, para recuperação.'
        : st.reason === 'state_unreadable'
          ? 'Os dados do personagem não puderam ser lidos; a migração fica indisponível para não sobrescrevê-los.'
          : 'O armazenamento do navegador não está acessível.';
      return `<p class="xpmig-status" data-xpmig-status="blocked">${why} Seu XP continua funcionando como antes.</p>`;
    }
    const text = st.kind === 'reconcile'
      ? 'O XP do personagem foi alterado fora do livro-razão (por exemplo, numa versão anterior do app). Nada foi sobrescrito: revise a diferença e escolha o que fica.'
      : 'Seu XP vai passar a ser registrado evento por evento, para que nenhuma recompensa seja contada duas vezes. Até você revisar e confirmar, ele continua funcionando como antes.';
    return `<p class="xpmig-status" data-xpmig-status="pending">${text}</p>
      <button type="button" class="btn btn-ghost btn-sm" onclick="xpMigOpen()">Revisar migração</button>`;
  }

  function _row(label, cells) {
    return `<tr><th scope="row">${label}</th>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`;
  }

  function _previewHTML(plan) {
    const { proposal, kind } = plan;
    const t = proposal.target;
    const cur = proposal.current;
    const reconcile = kind === 'reconcile';
    const heads = reconcile ? ['Livro-razão', 'Gravado no personagem', 'Proposto'] : ['Atual', 'Proposto'];
    const lvl = [esc(_val(cur.level)), esc(t.level)];
    const xp  = [esc(_val(cur.xp)), esc(t.xp)];
    const tot = [proposal.currentTotal === null ? '—' : esc(_fmtNum(proposal.currentTotal)), esc(_fmtNum(t.total))];
    if (reconcile) {
      lvl.unshift(esc(plan.ledger.level));
      xp.unshift(esc(plan.ledger.xp));
      tot.unshift(esc(_fmtNum(plan.ledgerTotal)));
    }
    const changes = proposal.changes.length
      ? `<ul class="xpmig-changes">${proposal.changes.map((c) => `<li data-code="${esc(c.code)}">${esc(_changeText(c, t))}</li>`).join('')}</ul>`
      : '<p class="xpmig-note" data-xpmig-nochange>Nenhuma diferença: nível e XP ficam exatamente iguais.</p>';
    const delta = reconcile
      ? `<p class="xpmig-note" data-xpmig-delta="${esc(plan.delta)}"><strong>Usar o gravado no personagem:</strong> o total vai de ${esc(_fmtNum(plan.ledgerTotal))} para ${esc(_fmtNum(t.total))} XP (${esc(_signed(plan.delta))}). <strong>Manter o livro-razão:</strong> o personagem volta para nível ${esc(plan.ledger.level)} com ${esc(plan.ledger.xp)} XP e a diferença é descartada.</p>`
      : `<p class="xpmig-note" data-xpmig-delta="${esc(proposal.currentTotal === null ? '' : t.total - proposal.currentTotal)}">XP total depois da migração: ${esc(_fmtNum(t.total))}${proposal.currentTotal === null ? '' : ` (${esc(_signed(t.total - proposal.currentTotal))} em relação ao atual)`}.</p>`;
    const m = plan.markerSummary;
    const markers = plan.markers.length
      ? `<p class="xpmig-note" data-xpmig-markers="${esc(plan.markers.length)}">${esc(plan.markers.length)} recompensas já recebidas ficam marcadas para não serem pagas de novo (${esc(m.claims)} missões, ${esc(m.progress)} pacotes de progresso, ${esc(m.books)} livros). As marcas valem 0 XP.</p>`
      : '';
    const ack = plan.requiresAck
      ? `<label class="xpmig-ack"><input type="checkbox" id="xpmig-ack" onchange="xpMigAck(this.checked)"${_ack ? ' checked' : ''}/> <span>Li as mudanças acima e quero aplicá-las.</span></label>`
      : '';
    const dis = plan.requiresAck && !_ack ? ' disabled' : '';
    const actions = reconcile
      ? `<button type="button" class="btn btn-sm" data-xpmig-confirm onclick="xpMigConfirm('adopt')"${dis}>Usar o gravado no personagem</button>
         <button type="button" class="btn btn-ghost btn-sm" data-xpmig-confirm onclick="xpMigConfirm('keep')"${dis}>Manter o livro-razão</button>`
      : `<button type="button" class="btn btn-sm" data-xpmig-confirm onclick="xpMigConfirm('adopt')"${dis}>Confirmar migração</button>`;
    return `
      <div class="xpmig-preview" role="region" aria-labelledby="xpmig-preview-title">
        <h3 class="xpmig-preview-title" id="xpmig-preview-title" tabindex="-1">${reconcile ? 'Prévia: XP alterado fora do livro-razão' : 'Prévia da migração do XP'}</h3>
        <table class="xpmig-table">
          <thead><tr><th scope="col"></th>${heads.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead>
          <tbody>
            ${_row('Nível', lvl)}
            ${_row('XP no nível', xp)}
            ${_row('XP total', tot)}
          </tbody>
        </table>
        ${changes}
        ${delta}
        ${markers}
        <p class="xpmig-note">Uma cópia exata do personagem gravado hoje fica guardada no livro-razão, para auditoria e recuperação. Nome, classe e os demais dados não mudam.</p>
        <p class="xpmig-note">Antes de confirmar, você pode <button type="button" class="xpmig-link" onclick="exportBackup()">baixar um backup</button>.</p>
        ${ack}
        <div class="xpmig-actions">
          ${actions}
          <button type="button" class="btn btn-ghost btn-sm" onclick="xpMigCancel()">Cancelar</button>
        </div>
      </div>`;
  }

  function renderBox() {
    const el = document.getElementById('xpmig-box');
    if (!el) return;
    const st = ledgerUC.getStatus();
    if (st.mode !== 'pending') _plan = null;
    el.innerHTML = `
      <div class="backup-box-text">
        <span class="backup-box-title">📜 Livro-razão de XP</span>
        ${_statusHTML(st)}
      </div>
      ${_plan ? _previewHTML(_plan) : ''}`;
  }

  function renderBanner() {
    const el = document.getElementById('inicio-xpmig-banner');
    if (!el) return;
    const st = ledgerUC.refresh();
    el.hidden = st.mode !== 'pending';
    el.innerHTML = st.mode === 'pending'
      ? `<span>📜 ${st.kind === 'reconcile' ? 'O XP do personagem mudou fora do livro-razão.' : 'Seu XP tem uma atualização para revisar.'} Nada muda até você confirmar.</span>
         <button type="button" class="btn btn-ghost btn-sm" onclick="xpMigReview()">Revisar</button>`
      : '';
  }

  function open() {
    _plan = ledgerUC.preview();
    _ack  = false;
    renderBox();
    document.getElementById('xpmig-preview-title')?.focus();
  }

  function cancel() {
    _plan = null;
    _ack  = false;
    renderBox();
  }

  function setAck(checked) {
    _ack = !!checked;
    document.querySelectorAll('#xpmig-box [data-xpmig-confirm]').forEach((b) => { b.disabled = !_ack; });
  }

  function confirm(choice) {
    if (!_plan) return;
    const r = ledgerUC.confirm({ fingerprint: _plan.fingerprint, choice, acknowledged: _ack });
    if (r.ok) {
      _plan = null;
      _ack  = false;
      notifier.notify(`📜 Livro-razão de XP ativo: nível ${r.result.level}, ${r.result.xp} XP.`, 'ok');
      renderBox();
      onChanged?.();
      return;
    }
    if (r.reason === 'changed') {
      notifier.notify('Os dados mudaram desde a prévia. Revise de novo antes de confirmar.', 'err');
      open();
    } else if (r.reason === 'ack') {
      notifier.notify('Marque que leu as mudanças para confirmar.', 'err');
    } else if (r.reason === 'save') {
      // O aviso central de gravação já apareceu; nada foi migrado.
      if (r.inconsistent) notifier.notify('A migração não terminou e o livro-razão não pôde ser desfeito. Recarregue a página: a prévia aparece de novo, sem perda de XP.', 'err');
      open();
    } else {
      _plan = null;
      renderBox();
    }
  }

  return { renderBox, renderBanner, open, cancel, setAck, confirm };
}
