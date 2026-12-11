import { esc, jsArg } from '../../../shared/utils.js';

/**
 * Etapa 10 — seção "🔐 Conta (beta)" em Configurações. Só existe com o modo
 * conta ligado (`?conta=1`, ver main.js); no modo local a seção fica oculta e
 * este renderer nem é desenhado.
 *
 * Telas: entrar, criar conta, "esqueci a senha", nova senha (volta do link de
 * recuperação), conectado e sessão expirada. Mensagens neutras: o app nunca
 * diz se um e-mail tem conta.
 *
 * Entrar, criar conta (quando já entra direto) e sair mudam o escopo do
 * armazenamento (Regra #26): quem decide é `onScopeChange` (main.js recarrega a
 * página). Sair não apaga nada: nem os dados da conta neste aparelho
 * (`acct:<id>:`, D7) nem os dados locais.
 *
 * `auth` null = modo conta ligado, mas sem projeto configurado (config vazia).
 */
export function createAccountRenderer({ auth, notifier, onScopeChange, onRecovered = () => {}, syncText = () => null, containerId = 'config-account' }) {
  let _mode = 'login';            // login | signup | forgot | recovery | sent
  let _message = null;            // { text, kind: 'ok'|'err' }
  let _busy = false;
  let _sentTo = '';

  const $ = (id) => document.getElementById(id);

  const title = `<div class="acct-head"><span class="backup-box-title" id="acct-title">🔐 Conta (beta)</span></div>`;
  const msgHTML = () => (_message
    ? `<p class="acct-msg acct-msg-${_message.kind}" role="${_message.kind === 'err' ? 'alert' : 'status'}" id="acct-msg">${esc(_message.text)}</p>`
    : '<p class="acct-msg" role="status" id="acct-msg"></p>');
  const dis = () => (_busy ? ' disabled' : '');

  function _field(id, label, type, autocomplete, extra = '') {
    return `<label class="acct-field"><span class="acct-label">${label}</span>
      <input id="${id}" type="${type}" autocomplete="${autocomplete}" required${extra}${dis()}/></label>`;
  }

  function _formHTML() {
    if (_mode === 'sent') {
      return `<p class="backup-box-help" id="acct-sent">Se o e-mail <strong>${esc(_sentTo)}</strong> puder receber, enviamos um link para ele. Abra o link <strong>neste aparelho</strong> para continuar.</p>
        <div class="acct-links"><button type="button" class="acct-link" onclick="accountShow('login')">Voltar para entrar</button></div>`;
    }
    if (_mode === 'recovery') {
      return `<form class="acct-form" id="acct-form" novalidate onsubmit="event.preventDefault();accountSubmit('recovery')">
          <p class="backup-box-help">Escolha uma nova senha para a sua conta.</p>
          ${_field('acct-new-password', 'Nova senha (mín. 8 caracteres)', 'password', 'new-password', ' minlength="8"')}
          <div class="acct-actions"><button type="submit" class="btn btn-primary btn-sm" id="acct-submit"${dis()}>Salvar nova senha</button></div>
        </form>`;
    }
    if (_mode === 'forgot') {
      return `<form class="acct-form" id="acct-form" novalidate onsubmit="event.preventDefault();accountSubmit('forgot')">
          <p class="backup-box-help">Digite o e-mail da conta. Se ele estiver cadastrado, enviamos um link para criar uma nova senha.</p>
          ${_field('acct-email', 'E-mail', 'email', 'email')}
          <div class="acct-actions"><button type="submit" class="btn btn-primary btn-sm" id="acct-submit"${dis()}>Enviar link</button></div>
          <div class="acct-links"><button type="button" class="acct-link" onclick="accountShow('login')"${dis()}>Voltar para entrar</button></div>
        </form>`;
    }
    const signup = _mode === 'signup';
    return `<form class="acct-form" id="acct-form" novalidate onsubmit="event.preventDefault();accountSubmit('${jsArg(signup ? 'signup' : 'login')}')">
        ${_field('acct-email', 'E-mail', 'email', 'email')}
        ${_field('acct-password', signup ? 'Senha (mín. 8 caracteres)' : 'Senha', 'password', signup ? 'new-password' : 'current-password', signup ? ' minlength="8"' : '')}
        <div class="acct-actions"><button type="submit" class="btn btn-primary btn-sm" id="acct-submit"${dis()}>${signup ? 'Criar conta' : 'Entrar'}</button></div>
        <div class="acct-links">
          ${signup
            ? `<button type="button" class="acct-link" onclick="accountShow('login')"${dis()}>Já tenho conta</button>`
            : `<button type="button" class="acct-link" onclick="accountShow('signup')"${dis()}>Criar conta</button>
               <button type="button" class="acct-link" onclick="accountShow('forgot')"${dis()}>Esqueci minha senha</button>`}
        </div>
      </form>`;
  }

  function render() {
    const el = $(containerId);
    if (!el) return;
    el.hidden = false;
    if (!auth) {
      el.innerHTML = `${title}<p class="backup-box-help" data-acct-state="unavailable">Contas ainda não estão disponíveis neste endereço. O app continua funcionando normalmente neste aparelho.</p>`;
      return;
    }
    const user = auth.user();
    if (user && !user.expired && _mode !== 'recovery') {
      el.innerHTML = `${title}
        <p class="backup-box-help" data-acct-state="signed-in">Conectado como <strong id="acct-user">${esc(user.email || 'sua conta')}</strong>.</p>
        <p class="backup-box-help">Os dados desta conta ficam separados dos dados locais deste aparelho, que continuam guardados. A importação dos dados locais chega numa próxima versão.</p>
        ${syncText() === null ? '' : `<p class="acct-msg" role="status" id="acct-sync">${esc(syncText())}</p>`}
        ${msgHTML()}
        <div class="acct-actions">${syncText() === null ? '' : '<button type="button" class="btn btn-primary btn-sm" id="acct-sync-now" onclick="syncNow()">Sincronizar agora</button>'}<button type="button" class="btn btn-ghost btn-sm" id="acct-signout" onclick="accountSignOut()"${dis()}>Sair</button></div>`;
      return;
    }
    const intro = user?.expired
      ? `<p class="acct-msg acct-msg-err" data-acct-state="expired">Sua sessão expirou. Entre de novo para continuar nesta conta.</p>`
      : `<p class="backup-box-help" data-acct-state="${_mode}">Você está usando o TempoFoco só neste aparelho. Entrar numa conta não apaga nem move os dados deste aparelho.</p>`;
    el.innerHTML = `${title}${_mode === 'recovery' ? '' : intro}${msgHTML()}${_formHTML()}`;
    if (user?.expired && _mode === 'login') { const e = $('acct-email'); if (e && !e.value) e.value = user.email; }
  }

  function show(mode) {
    if (_busy || !['login', 'signup', 'forgot'].includes(mode)) return;
    const email = $('acct-email')?.value ?? '';
    _mode = mode;
    _message = null;
    render();
    const e = $('acct-email');
    if (e) { e.value = email; e.focus(); }
  }

  function startRecovery() { _mode = 'recovery'; _message = null; render(); }
  function setMessage(text, kind = 'err') { _message = { text, kind }; render(); }

  /** Bloqueia o formulário durante a requisição e devolve o resultado. */
  async function _run(fn) {
    if (_busy) return null;
    _busy = true;
    const keep = { email: $('acct-email')?.value ?? '' };
    render();
    if ($('acct-email')) $('acct-email').value = keep.email;
    try { return await fn(); } finally { _busy = false; }
  }

  async function submit(kind) {
    if (!auth) return;
    const email = $('acct-email')?.value ?? '';
    const password = $('acct-password')?.value ?? '';
    const newPassword = $('acct-new-password')?.value ?? '';
    let r;
    if (kind === 'login') r = await _run(() => auth.signIn(email, password));
    else if (kind === 'signup') r = await _run(() => auth.signUp(email, password));
    else if (kind === 'forgot') r = await _run(() => auth.requestPasswordReset(email));
    else if (kind === 'recovery') r = await _run(() => auth.updatePassword(newPassword));
    if (!r) return;
    if (!r.ok) {
      _message = { text: r.message, kind: 'err' };
      render();
      const e = $('acct-email'); if (e) e.value = email;
      ($('acct-email') ?? $('acct-new-password'))?.focus();
      return;
    }
    if (kind === 'login' || (kind === 'signup' && r.signedIn)) { onScopeChange(); return; }
    if (kind === 'signup' || kind === 'forgot') { _sentTo = email.trim(); _mode = 'sent'; _message = null; render(); return; }
    // recovery: senha trocada; a sessão do link já está gravada
    _mode = 'login';
    _message = null;
    notifier.notify('Senha alterada.', 'ok');
    render();
    onRecovered();
  }

  async function signOut() {
    if (!auth) return;
    const r = await _run(() => auth.signOut());
    if (r?.ok) { onScopeChange(); return; }
    _message = { text: r?.message ?? 'Não foi possível sair agora.', kind: 'err' };
    render();
  }

  return { render, show, submit, signOut, startRecovery, setMessage };
}
