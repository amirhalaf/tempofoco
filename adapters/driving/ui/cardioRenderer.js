import { fmtD, esc, newId } from '../../../shared/utils.js';
import { CARDIO_TYPE_LABELS } from '../../../domain/entities/cardioActivity.js';
import {
  paceSecPerKm, formatPace, formatDuration, formatDistanceKm,
} from '../../../domain/services/cardioProgressAnalyzer.js';

/**
 * Cardio V1 (C3) — seção "🏃 Cardio" na tela Saúde, abaixo dos cards de
 * hábito: formulário de registro (corrida/caminhada) e histórico.
 *
 * - O formulário é criado UMA vez e nunca é redesenhado por render(): a Saúde
 *   se redesenha a cada ação nos outros cards (Água, Academia, Creatina) e o
 *   que a pessoa já digitou não pode sumir. render() só atualiza o histórico
 *   e o estado (habilitado ou não) do formulário.
 * - Toda validação é do domínio (cardioValidator, via cardioUC.add). Erros
 *   aparecem no próprio formulário (role="alert"), os campos ficam marcados
 *   com aria-invalid e os valores digitados continuam lá.
 * - Chave ilegível ou armazenamento indisponível: aviso e formulário
 *   desabilitado — nada é gravado por cima (a proteção do repositório
 *   continua valendo mesmo assim).
 * - Sem XP, sem hábitos. Handler global (window.cardioSubmit) só em main.js.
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

/** "2026-12-04" → "04/12/2026", sem Date (sem fuso). */
const fmtDateBR = (d) => { const [y, m, day] = d.split('-'); return `${day}/${m}/${y}`; };

export function createCardioRenderer({ cardioUC, notifier, containerId = 'saude-cardio', today = () => fmtD(new Date()) }) {
  // Id do registro do formulário: o mesmo envio repetido não cria dois registros.
  let _formId = newId();

  const $ = (id) => document.getElementById(id);

  function _formHTML(day) {
    const radio = (type, checked) => `
      <label class="cardio-type-opt">
        <input type="radio" name="cardio-type" id="cardio-type-${type}" value="${type}"${checked ? ' checked' : ''}/>
        <span>${TYPE_ICONS[type]} ${CARDIO_TYPE_LABELS[type]}</span>
      </label>`;
    return `
      <form id="cardio-form" class="cardio-form" novalidate onsubmit="event.preventDefault();cardioSubmit()">
        <fieldset class="cardio-fieldset" id="cardio-fieldset">
          <legend class="cardio-sr">Registrar atividade de cardio</legend>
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
            <button type="submit" class="btn btn-primary btn-sm" id="cardio-submit">Registrar atividade</button>
          </div>
        </fieldset>
      </form>`;
  }

  function _itemHTML(a) {
    const pace = formatPace(paceSecPerKm(a.distanceM, a.durationS));
    return `
      <li class="cardio-item" data-cardio-id="${esc(a.id)}" data-type="${esc(a.type)}">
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
        <h3 class="tool-card-head-label cardio-title" id="saude-cardio-title">🏃 Cardio</h3>
        <span class="tool-card-count" id="cardio-count"></span>
      </div>
      ${_formHTML(today())}
      <div class="cardio-history-head">Histórico</div>
      <div id="cardio-history" class="cardio-history"></div>`;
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

  /** Envia o formulário. @returns {object} o resultado de cardioUC.add */
  function submit() {
    if (!$('cardio-form')) return { ok: false, reason: 'no_form' };
    _clearErrors();
    const r = cardioUC.add(_readForm(), { id: _formId });
    if (r.ok) {
      const a = r.activity;
      _formId = newId();
      for (const id of ['cardio-distance', 'cardio-hours', 'cardio-minutes', 'cardio-seconds', 'cardio-notes']) $(id).value = '';
      notifier.notify(`${TYPE_ICONS[a.type]} ${CARDIO_TYPE_LABELS[a.type]} registrada: ${formatDistanceKm(a.distanceM)} km em ${formatDuration(a.durationS)} (${formatPace(paceSecPerKm(a.distanceM, a.durationS))}/km).`, 'ok');
      render();
      $('cardio-distance').focus();
    } else if (r.reason === 'invalid') {
      _showErrors(r.errors);
    } else if (r.reason === 'unreadable' || r.reason === 'unavailable') {
      notifier.notify(r.reason === 'unreadable'
        ? 'Os registros de cardio não puderam ser lidos: nada foi gravado, para protegê-los.'
        : 'O armazenamento do navegador não está disponível: nada foi gravado.', 'err');
      render();
    }
    // reason 'save': o aviso central de falha (ou a tela de aba pausada) já explica;
    // os valores digitados ficam no formulário.
    return r;
  }

  return { render, submit };
}
