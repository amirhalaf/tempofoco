import { fmtD, esc, newId } from '../../../shared/utils.js';
import { CARDIO_TYPE_LABELS } from '../../../domain/entities/cardioActivity.js';
import {
  paceSecPerKm, formatPace, formatDuration, formatDistanceKm, cardioProgress,
} from '../../../domain/services/cardioProgressAnalyzer.js';

/**
 * Cardio V1 (C3/C4) — seção "🏃 Cardio" na tela Saúde, abaixo dos cards de
 * hábito: formulário de registro (corrida/caminhada), histórico, edição e
 * exclusão.
 *
 * - O formulário é criado UMA vez e nunca é redesenhado por render(): a Saúde
 *   se redesenha a cada ação nos outros cards (Água, Academia, Creatina) e o
 *   que a pessoa já digitou não pode sumir. render() só atualiza o histórico
 *   e o estado (habilitado ou não) do formulário.
 * - Toda validação é do domínio (cardioValidator, via cardioUC.add/update).
 *   Erros aparecem no próprio formulário (role="alert"), os campos ficam
 *   marcados com aria-invalid e os valores digitados continuam lá.
 * - Edição (C4): o mesmo formulário entra em "modo edição" com os valores do
 *   registro; o que estava sendo digitado antes fica guardado e volta ao
 *   cancelar ou ao terminar. Cancelar não grava nada. Id e createdAt são
 *   mantidos pelo caso de uso; updatedAt é renovado.
 * - Exclusão (C4): pede confirmação; cancelar não grava nada.
 * - Evolução (C5): filtro (todas/corrida/caminhada), distância total, melhor
 *   ritmo por tipo e gráfico de distância por semana (últimas 8). Só leitura:
 *   o filtro é estado da tela (não grava nada) e vale só para a Evolução — o
 *   histórico continua completo. Tudo é recalculado a cada render(), então
 *   registrar, editar e excluir atualizam os números na hora.
 * - Registro que sumiu do armazenamento (outra aba, backup restaurado): o caso
 *   de uso responde not_found — aviso, histórico redesenhado, e o registro
 *   NÃO é recriado.
 * - Chave ilegível ou armazenamento indisponível: aviso e formulário
 *   desabilitado — nada é gravado por cima (a proteção do repositório
 *   continua valendo mesmo assim).
 * - Sem XP, sem hábitos. Handlers globais (window.cardio*) só em main.js.
 */
const TYPE_ICONS = Object.freeze({ corrida: '🏃', caminhada: '🚶' });

/** Campos com erro, por campo do validador (o ritmo depende de distância e duração). */
const FIELD_INPUTS = Object.freeze({
  type:     ['cardio-type-corrida'],
  distance: ['cardio-distance'],
  duration: ['cardio-hours', 'cardio-minutes', 'cardio-seconds'],
  pace:     ['cardio-distance', 'cardio-hours', 'cardio-minutes', 'cardio-seconds'],
  date:     ['cardio-date'],
  notes:    ['cardio-notes'],
});
const ALL_INPUTS = [...new Set(Object.values(FIELD_INPUTS).flat())];
const VALUE_INPUTS = ['cardio-distance', 'cardio-hours', 'cardio-minutes', 'cardio-seconds', 'cardio-notes'];

/** "2026-12-04" → "04/12/2026", sem Date (sem fuso). */
const fmtDateBR = (d) => { const [y, m, day] = d.split('-'); return `${day}/${m}/${y}`; };

/**
 * Metros → texto do campo de distância, SEM arredondar: 5250 → "5,25",
 * 5000 → "5", 5251 → "5,251". Um valor com mais de 2 casas (só vindo de fora
 * do formulário) aparece como está e o validador avisa ao salvar — nada é
 * alterado em silêncio.
 */
function distanceInput(distanceM) {
  const km = Math.floor(distanceM / 1000);
  const frac = String(distanceM % 1000).padStart(3, '0').replace(/0+$/, '');
  return frac ? `${km},${frac}` : String(km);
}

export function createCardioRenderer({
  cardioUC, notifier, containerId = 'treino-cardio',
  today = () => fmtD(new Date()),
  confirm = (msg) => globalThis.confirm(msg),
}) {
  // Id do registro do formulário: o mesmo envio repetido não cria dois registros.
  let _formId = newId();
  // Modo edição: id do registro sendo editado e o rascunho guardado do registro novo.
  let _editingId = null;
  let _draft = null;
  // Filtro da Evolução (C5): só na memória da tela.
  let _filter = 'todas';

  const $ = (id) => document.getElementById(id);

  function _formHTML(day) {
    const radio = (type, checked) => `
      <label class="cardio-type-opt">
        <input type="radio" name="cardio-type" id="cardio-type-${type}" value="${type}"${checked ? ' checked' : ''}/>
        <span>${TYPE_ICONS[type]} ${CARDIO_TYPE_LABELS[type]}</span>
      </label>`;
    return `
      <form id="cardio-form" class="cardio-form" data-mode="add" novalidate onsubmit="event.preventDefault();cardioSubmit()">
        <fieldset class="cardio-fieldset" id="cardio-fieldset">
          <legend class="cardio-sr">Registrar atividade de cardio</legend>
          <p id="cardio-edit-banner" class="cardio-edit-banner" hidden></p>
          <div class="cardio-types" role="radiogroup" aria-label="Tipo de atividade">
            ${radio('corrida', true)}${radio('caminhada', false)}
          </div>
          <div class="cardio-row">
            <label class="cardio-field">
              <span class="cardio-label">Distância (km)</span>
              <input id="cardio-distance" type="text" inputmode="decimal" autocomplete="off" placeholder="5,25"/>
            </label>
            <label class="cardio-field">
              <span class="cardio-label">Data</span>
              <input id="cardio-date" type="date" value="${esc(day)}" max="${esc(day)}"/>
            </label>
          </div>
          <div class="cardio-duration" role="group" aria-labelledby="cardio-duration-label">
            <span class="cardio-label" id="cardio-duration-label">Duração</span>
            <div class="cardio-duration-inputs">
              <label class="cardio-dur"><input id="cardio-hours" type="text" inputmode="numeric" autocomplete="off" placeholder="0" aria-label="Horas"/><span aria-hidden="true">h</span></label>
              <label class="cardio-dur"><input id="cardio-minutes" type="text" inputmode="numeric" autocomplete="off" placeholder="0" aria-label="Minutos"/><span aria-hidden="true">min</span></label>
              <label class="cardio-dur"><input id="cardio-seconds" type="text" inputmode="numeric" autocomplete="off" placeholder="0" aria-label="Segundos"/><span aria-hidden="true">s</span></label>
            </div>
          </div>
          <label class="cardio-field">
            <span class="cardio-label">Observação (opcional)</span>
            <input id="cardio-notes" type="text" autocomplete="off" placeholder="Ex.: trote leve no parque"/>
          </label>
          <div id="cardio-errors" class="cardio-errors" role="alert"></div>
          <div class="cardio-actions">
            <button type="button" class="btn btn-ghost btn-sm" id="cardio-cancel" onclick="cardioCancelEdit()" hidden>Cancelar</button>
            <button type="submit" class="btn btn-primary btn-sm" id="cardio-submit">Registrar atividade</button>
          </div>
        </fieldset>
      </form>`;
  }

  /** "Corrida de 05/12/2026" — usado nos rótulos dos botões e nos avisos. */
  const _label = (a) => `${CARDIO_TYPE_LABELS[a.type]} de ${fmtDateBR(a.date)}`;

  function _itemHTML(a) {
    const pace = formatPace(paceSecPerKm(a.distanceM, a.durationS));
    const editing = a.id === _editingId;
    const label = esc(_label(a));
    return `
      <li class="cardio-item${editing ? ' is-editing' : ''}" data-cardio-id="${esc(a.id)}" data-type="${esc(a.type)}">
        <span class="cardio-item-icon" aria-hidden="true">${TYPE_ICONS[a.type]}</span>
        <div class="cardio-item-body">
          <div class="cardio-item-top">
            <span class="cardio-item-type">${esc(CARDIO_TYPE_LABELS[a.type])}</span>
            <span class="cardio-item-date">${esc(fmtDateBR(a.date))}</span>
          </div>
          <div class="cardio-item-stats">
            <span class="cardio-dist">${esc(formatDistanceKm(a.distanceM))} km</span>
            <span class="cardio-dur-val">${esc(formatDuration(a.durationS))}</span>
            <span class="cardio-pace">${esc(pace)} /km</span>
          </div>
          ${a.notes ? `<div class="cardio-item-notes">${esc(a.notes)}</div>` : ''}
          <div class="cardio-item-actions">
            <button type="button" class="btn btn-ghost btn-xs cardio-edit" data-id="${esc(a.id)}" onclick="cardioEdit(this.dataset.id)" aria-label="Editar ${label}"${editing ? ' aria-pressed="true"' : ''}>Editar</button>
            <button type="button" class="btn btn-ghost btn-xs cardio-delete" data-id="${esc(a.id)}" onclick="cardioDelete(this.dataset.id)" aria-label="Excluir ${label}">Excluir</button>
          </div>
        </div>
      </li>`;
  }

  function _historyHTML(view) {
    if (view.status === 'unreadable') {
      return `<p class="cardio-warn" data-cardio-status="unreadable">⚠️ Os registros de cardio salvos neste navegador não puderam ser lidos. Para protegê-los, nada será gravado por cima. Baixe um backup em Configurações antes de qualquer outra coisa.</p>`;
    }
    if (view.status === 'unavailable') {
      return `<p class="cardio-warn" data-cardio-status="unavailable">⚠️ O armazenamento do navegador não está disponível agora. O cardio não pode ser lido nem registrado.</p>`;
    }
    const invalid = view.invalidCount > 0
      ? `<p class="cardio-warn" data-cardio-invalid="${esc(view.invalidCount)}">⚠️ ${esc(view.invalidCount)} ${view.invalidCount === 1 ? 'registro não pôde ser lido e foi mantido' : 'registros não puderam ser lidos e foram mantidos'} como ${view.invalidCount === 1 ? 'está' : 'estão'}, sem aparecer aqui.</p>`
      : '';
    if (view.activities.length === 0) {
      return `${invalid}<p class="cardio-empty">Nenhuma atividade registrada ainda. Registre sua primeira corrida ou caminhada acima.</p>`;
    }
    return `${invalid}<ul class="cardio-list" aria-label="Histórico de cardio">${view.activities.map(_itemHTML).join('')}</ul>`;
  }

  /** Cria a estrutura (cabeçalho, formulário, histórico) só se ainda não existe. */
  function _ensureShell(el) {
    if ($('cardio-form') && $('cardio-history')) return;
    el.innerHTML = `
      <div class="tool-card-head">
        <h3 class="tool-card-head-label cardio-title" id="treino-cardio-title">🏃 Cardio</h3>
        <span class="tool-card-count" id="cardio-count"></span>
      </div>
      ${_formHTML(today())}
      <section id="cardio-progress" class="cardio-progress" aria-labelledby="cardio-progress-title"></section>
      <div class="cardio-history-head">Histórico</div>
      <div id="cardio-history" class="cardio-history" tabindex="-1"></div>`;
  }

  function render() {
    const el = $(containerId);
    if (!el) return;
    _ensureShell(el);
    const view = cardioUC.list();
    const blocked = view.status !== 'ok';
    $('cardio-fieldset').disabled = blocked;
    // O "hoje" do campo de data acompanha o relógio (a tela pode ficar aberta de um dia para o outro).
    const day = today();
    const date = $('cardio-date');
    date.max = day;
    if (!date.value) date.value = day;
    $('cardio-count').textContent = blocked ? '' : `${view.activities.length} ${view.activities.length === 1 ? 'atividade' : 'atividades'}`;
    $('cardio-history').innerHTML = _historyHTML(view);
    const progress = $('cardio-progress');
    progress.hidden = blocked;
    const tableOpen = !!progress.querySelector('.cardio-chart-table')?.open;   // a tabela aberta continua aberta
    progress.innerHTML = blocked ? '' : _progressHTML(cardioProgress(view.activities, day, _filter));
    if (tableOpen) progress.querySelector('.cardio-chart-table')?.setAttribute('open', '');
  }

  // ── Evolução (C5) ───────────────────────────────────────────────────────────

  const FILTERS = [['todas', 'Todas'], ['corrida', `${TYPE_ICONS.corrida} Corrida`], ['caminhada', `${TYPE_ICONS.caminhada} Caminhada`]];
  const ddmm = (d) => fmtDateBR(d).slice(0, 5);
  const km = (m) => `${formatDistanceKm(m)} km`;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  function _bestHTML(type, best) {
    const label = CARDIO_TYPE_LABELS[type].toLowerCase();
    return `
      <div class="cardio-stat" data-stat="best-${type}">
        <span class="cardio-stat-label">Melhor ritmo · ${esc(label)}</span>
        <span class="cardio-stat-value">${best ? `${esc(formatPace(best.secPerKm))} <small>/km</small>` : '—'}</span>
        <span class="cardio-stat-sub">${best ? `em ${esc(fmtDateBR(best.date))}` : `Nenhuma ${esc(label)} ainda`}</span>
      </div>`;
  }

  function _chartHTML(p) {
    const max = Math.max(...p.weeks.map((w) => w.distanceM));
    const peak = p.weeks.findIndex((w) => w.distanceM === max);
    const cols = p.weeks.map((w, i) => {
      const pct = max > 0 ? Math.max(w.distanceM > 0 ? 4 : 0, Math.round((w.distanceM / max) * 100)) : 0;
      const tip = `${ddmm(w.weekStart)}–${ddmm(w.weekEnd)}: ${km(w.distanceM)} · ${plural(w.count, 'atividade', 'atividades')}`;
      return `
        <div class="cardio-bar-col${i === p.weeks.length - 1 ? ' is-current' : ''}" data-week-start="${esc(w.weekStart)}" data-distance-m="${w.distanceM}">
          <span class="cardio-tip">${esc(tip)}</span>
          <div class="cardio-bar-area">
            <div class="cardio-bar${w.distanceM > 0 ? '' : ' is-zero'}" style="height:${pct}%">${i === peak && max > 0 ? `<span class="cardio-bar-value">${esc(formatDistanceKm(w.distanceM))}</span>` : ''}</div>
          </div>
          <span class="cardio-bar-label">${esc(ddmm(w.weekStart))}</span>
        </div>`;
    }).join('');
    const rows = p.weeks.map((w) => `<tr><td>${esc(fmtDateBR(w.weekStart))} a ${esc(fmtDateBR(w.weekEnd))}</td><td>${esc(km(w.distanceM))}</td><td>${w.count}</td></tr>`).join('');
    return `
      <figure class="cardio-chart">
        <figcaption class="cardio-chart-title">Distância por semana <span class="cardio-chart-sub">· últimas 8 semanas: ${esc(km(p.weeksDistanceM))}</span></figcaption>
        <div class="cardio-bars" aria-hidden="true">${cols}</div>
        <details class="cardio-chart-table">
          <summary>Ver em tabela</summary>
          <table>
            <thead><tr><th scope="col">Semana</th><th scope="col">Distância</th><th scope="col">Atividades</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </details>
      </figure>`;
  }

  function _progressHTML(p) {
    const filters = FILTERS.map(([t, label]) =>
      `<button type="button" class="cardio-filter-btn" data-filter="${t}" aria-pressed="${p.type === t}" onclick="cardioFilter(this.dataset.filter)">${label}</button>`).join('');
    const noun = p.type === 'todas' ? ['atividade', 'atividades'] : [p.type, `${p.type}s`];
    const empty = p.type === 'todas' ? 'Registre atividades para ver sua evolução.' : `Nenhuma ${CARDIO_TYPE_LABELS[p.type].toLowerCase()} registrada ainda.`;
    return `
      <div class="cardio-progress-head">
        <h4 class="cardio-section-head" id="cardio-progress-title">Evolução</h4>
        <div class="cardio-filter" role="group" aria-label="Filtrar a evolução por tipo">${filters}</div>
      </div>
      <div class="cardio-stats">
        <div class="cardio-stat" data-stat="total">
          <span class="cardio-stat-label">Distância total</span>
          <span class="cardio-stat-value">${esc(formatDistanceKm(p.totalDistanceM))} <small>km</small></span>
          <span class="cardio-stat-sub">${esc(plural(p.count, ...noun))}</span>
        </div>
        ${Object.entries(p.bestPace).map(([t, b]) => _bestHTML(t, b)).join('')}
      </div>
      ${p.count > 0 ? _chartHTML(p) : `<p class="cardio-empty" data-cardio-progress-empty>${esc(empty)}</p>`}`;
  }

  /** Troca o filtro da Evolução (não grava nada). */
  function setFilter(type) {
    if (!FILTERS.some(([t]) => t === type)) return;
    _filter = type;
    render();
    document.querySelector(`#cardio-progress .cardio-filter-btn[data-filter="${type}"]`)?.focus();
  }

  function _clearErrors() {
    $('cardio-errors').innerHTML = '';
    for (const id of ALL_INPUTS) {
      $(id)?.removeAttribute('aria-invalid');
      $(id)?.removeAttribute('aria-describedby');
    }
  }

  function _showErrors(errors) {
    $('cardio-errors').innerHTML = `<ul>${errors.map((e) => `<li data-field="${esc(e.field)}">${esc(e.message)}</li>`).join('')}</ul>`;
    let first = null;
    for (const e of errors) {
      for (const id of FIELD_INPUTS[e.field] ?? []) {
        const input = $(id);
        if (!input) continue;
        input.setAttribute('aria-invalid', 'true');
        input.setAttribute('aria-describedby', 'cardio-errors');
        first ??= input;
      }
    }
    first?.focus();
  }

  function _readForm() {
    return {
      type:     document.querySelector('input[name="cardio-type"]:checked')?.value,
      distance: $('cardio-distance').value,
      hours:    $('cardio-hours').value,
      minutes:  $('cardio-minutes').value,
      seconds:  $('cardio-seconds').value,
      date:     $('cardio-date').value,
      notes:    $('cardio-notes').value,
    };
  }

  function _writeForm(f) {
    const radio = $(`cardio-type-${f.type}`);
    if (radio) radio.checked = true;
    $('cardio-distance').value = f.distance;
    $('cardio-hours').value    = f.hours;
    $('cardio-minutes').value  = f.minutes;
    $('cardio-seconds').value  = f.seconds;
    $('cardio-date').value     = f.date;
    $('cardio-notes').value    = f.notes;
  }

  /** Liga/desliga a aparência de modo edição (texto do botão, aviso, Cancelar). */
  function _setEditUI(activity) {
    const banner = $('cardio-edit-banner');
    $('cardio-form').dataset.mode = activity ? 'edit' : 'add';
    $('cardio-submit').textContent = activity ? 'Salvar alterações' : 'Registrar atividade';
    $('cardio-cancel').hidden = !activity;
    banner.hidden = !activity;
    banner.textContent = activity ? `✏️ Editando: ${_label(activity)}. Salve ou cancele.` : '';
  }

  /** Sai do modo edição e devolve o rascunho do registro novo (sem gravar nada). */
  function _leaveEdit() {
    if (_editingId === null) return;
    _editingId = null;
    if (_draft) _writeForm(_draft);
    _draft = null;
    _setEditUI(null);
  }

  /** Aviso padrão para registro que não existe mais no armazenamento. */
  function _gone() {
    notifier.notify('Esse registro de cardio não existe mais neste navegador (pode ter sido excluído em outra aba). Nada foi gravado.', 'err');
  }

  /** Começa a editar um registro: o formulário recebe os valores dele. */
  function startEdit(id) {
    if (!$('cardio-form')) return { ok: false, reason: 'no_form' };
    const a = cardioUC.get(id);
    if (!a) {
      if (id === _editingId) _leaveEdit();
      _gone();
      render();
      return { ok: false, reason: 'not_found' };
    }
    if (_editingId === null) _draft = _readForm();
    _editingId = a.id;
    _clearErrors();
    const h = Math.floor(a.durationS / 3600);
    const m = Math.floor((a.durationS % 3600) / 60);
    const s = a.durationS % 60;
    _writeForm({
      type: a.type,
      distance: distanceInput(a.distanceM),
      hours: h ? String(h) : '',
      minutes: String(m),
      seconds: s ? String(s) : '',
      date: a.date,
      notes: a.notes ?? '',
    });
    _setEditUI(a);
    render();
    $('cardio-form').scrollIntoView?.({ block: 'nearest' });
    $('cardio-distance').focus();
    return { ok: true, activity: a };
  }

  /** Cancela a edição: nada é gravado; o rascunho anterior volta. */
  function cancelEdit() {
    if (_editingId === null) return;
    const id = _editingId;
    _clearErrors();
    _leaveEdit();
    render();
    // O foco volta para o botão "Editar" daquele registro (ou para o histórico).
    const btn = [...document.querySelectorAll('#cardio-history .cardio-edit')].find((b) => b.dataset.id === id);
    (btn ?? $('cardio-history'))?.focus();
  }

  /** Envia o formulário (registro novo ou edição). @returns {object} o resultado do caso de uso */
  function submit() {
    if (!$('cardio-form')) return { ok: false, reason: 'no_form' };
    _clearErrors();
    const editing = _editingId !== null;
    const r = editing ? cardioUC.update(_editingId, _readForm()) : cardioUC.add(_readForm(), { id: _formId });
    if (r.ok) {
      const a = r.activity;
      const summary = `${formatDistanceKm(a.distanceM)} km em ${formatDuration(a.durationS)} (${formatPace(paceSecPerKm(a.distanceM, a.durationS))}/km)`;
      if (editing) {
        _leaveEdit();
        notifier.notify(`✏️ ${CARDIO_TYPE_LABELS[a.type]} atualizada: ${summary}.`, 'ok');
      } else {
        _formId = newId();
        for (const id of VALUE_INPUTS) $(id).value = '';
        notifier.notify(`${TYPE_ICONS[a.type]} ${CARDIO_TYPE_LABELS[a.type]} registrada: ${summary}.`, 'ok');
      }
      render();
      $('cardio-distance').focus();
    } else if (r.reason === 'invalid') {
      _showErrors(r.errors);
    } else if (r.reason === 'not_found') {
      // Só acontece na edição: o registro sumiu do armazenamento. Não é recriado.
      _leaveEdit();
      _gone();
      render();
    } else if (r.reason === 'unreadable' || r.reason === 'unavailable') {
      _leaveEdit();
      notifier.notify(r.reason === 'unreadable'
        ? 'Os registros de cardio não puderam ser lidos: nada foi gravado, para protegê-los.'
        : 'O armazenamento do navegador não está disponível: nada foi gravado.', 'err');
      render();
    }
    // reason 'save': o aviso central de falha (ou a tela de aba pausada) já explica;
    // os valores digitados ficam no formulário (e o modo edição continua).
    return r;
  }

  /** Exclui um registro depois de confirmar. Cancelar não grava nada. */
  function remove(id) {
    if (!$('cardio-form')) return { ok: false, reason: 'no_form' };
    const a = cardioUC.get(id);
    if (!a) {
      if (id === _editingId) _leaveEdit();
      _gone();
      render();
      return { ok: false, reason: 'not_found' };
    }
    const msg = `Excluir ${_label(a).toLowerCase()} (${formatDistanceKm(a.distanceM)} km em ${formatDuration(a.durationS)})? Essa ação não pode ser desfeita.`;
    if (!confirm(msg)) return { ok: false, reason: 'cancelled' };
    const r = cardioUC.remove(id);   // lê o armazenamento de novo: vale o que está gravado agora
    if (r.ok) {
      if (id === _editingId) { _clearErrors(); _leaveEdit(); }
      notifier.notify(`🗑️ ${_label(r.activity)} excluída.`, 'ok');
      render();
      $('cardio-history').focus();
    } else if (r.reason === 'not_found') {
      if (id === _editingId) _leaveEdit();
      _gone();
      render();
    } else if (r.reason === 'unreadable' || r.reason === 'unavailable') {
      _leaveEdit();
      notifier.notify(r.reason === 'unreadable'
        ? 'Os registros de cardio não puderam ser lidos: nada foi excluído, para protegê-los.'
        : 'O armazenamento do navegador não está disponível: nada foi excluído.', 'err');
      render();
    }
    // reason 'save': o aviso central de falha já explica; o registro continua.
    return r;
  }

  return { render, submit, startEdit, cancelEdit, remove, setFilter };
}
