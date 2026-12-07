import { DEVELOPMENT_PATHS, PLAYER_CLASSES } from '../../../domain/entities/player.js';
import { isDevelopmentPath }                 from '../../../domain/services/focusPath.js';
import { esc, jsArg }                        from '../../../shared/utils.js';

// Cor de destaque de cada caminho: só apresentação (o domínio não guarda cor).
// Também usada pela seção de Configurações (pathSettingsRenderer, O3).
export const PATH_COLORS = { saude: '#e74c3c', inteligencia: '#4facfe', equilibrio: '#f1c40f' };
// "Caminho da Saúde", "da Inteligência", "do Equilíbrio".
export const PATH_OF = { saude: 'da Saúde', inteligencia: 'da Inteligência', equilibrio: 'do Equilíbrio' };

/**
 * Onboarding RPG (O2) — modal do primeiro acesso, em três telas:
 * introdução → caminho → classe. Obrigatório como a primeira escolha de
 * classe era: sem fechar, Esc e clique fora não fazem nada; "Voltar" anda
 * entre as telas. Nada é gravado até a escolha da classe, quando
 * `playerUC.completeOnboarding` grava caminho e classe numa única gravação.
 *
 * Falha de gravação (AUD-06) ou armazenamento bloqueado (AUD-07): o aviso de
 * erro vem do repositório, nada é aplicado e o modal fecha mesmo assim, para
 * não prender a pessoa (mesma política do seletor de classe). Sem classe
 * gravada, ele volta a aparecer no próximo carregamento.
 *
 * @param {{ useCases: { playerUC }, onComplete?: (saved: boolean) => void }} deps
 */
export function createOnboardingRenderer({ useCases: { playerUC }, onComplete }) {
  const STEPS = ['intro', 'path', 'class'];
  let _step = 'intro';
  let _path = null;   // caminho escolhido nesta abertura (só em memória até concluir)

  const _root = () => document.getElementById('onboarding-modal');
  const _body = () => document.getElementById('onboarding-body');

  function isOpen() { return _root()?.style.display === 'flex'; }

  function open() {
    _step = 'intro';
    _path = null;
    _render();
    _root().style.display = 'flex';
    _focus();
  }

  function close() { _root().style.display = ''; }

  function start() { _go('path'); }

  function choosePath(id) {
    if (!isDevelopmentPath(id)) return;
    _path = id;
    _go('class');
  }

  function back() {
    const i = STEPS.indexOf(_step);
    if (i > 0) _go(STEPS[i - 1]);
  }

  /** @returns {boolean} true se caminho e classe foram gravados */
  function chooseClass(playerClass) {
    if (_step !== 'class' || !_path) return false;
    const saved = playerUC.completeOnboarding({ path: _path, playerClass });
    close();
    onComplete?.(saved);
    return saved;
  }

  function _go(step) {
    _step = step;
    _render();
    _focus();
  }

  /** Foco no primeiro botão útil da tela (teclado e leitor de tela). */
  function _focus() {
    const body = _body();
    const target = body?.querySelector('[data-onb-focus]') || body?.querySelector('button');
    target?.focus();
  }

  function _render() {
    const body = _body();
    if (!body) return;
    body.dataset.step = _step;
    body.innerHTML = _step === 'intro' ? _introHTML() : _step === 'path' ? _pathHTML() : _classHTML();
  }

  function _introHTML() {
    return `
      <div class="onb-crest" aria-hidden="true">🗺️</div>
      <h3 id="onboarding-title">Sua jornada começa aqui</h3>
      <p>Bem-vindo(a) ao TempoFoco, aventureiro(a). Aqui cada página lida, cada copo de água e cada treino concluído vira experiência para o seu personagem subir de nível.</p>
      <p>Antes de partir, escolha o caminho que quer trilhar primeiro e a classe do seu herói.</p>
      <button type="button" class="btn btn-primary onb-start" data-onb-focus onclick="onbStart()">Começar jornada</button>`;
  }

  function _pathHTML() {
    const cards = Object.values(DEVELOPMENT_PATHS).map((p) => {
      const selected = p.id === _path;
      const hint = p.id === 'equilibrio' ? '<span class="onb-hint">Na dúvida, comece por aqui.</span>' : '';
      return `
        <button type="button" class="class-option onb-path" data-path="${esc(p.id)}"
          style="--opt-color:${PATH_COLORS[p.id]}" aria-pressed="${selected}"${selected ? ' data-onb-focus' : ''}
          onclick="onbChoosePath('${jsArg(p.id)}')">
          <span class="class-option-icon" aria-hidden="true">${p.icon}</span>
          <span><span class="class-option-name">${esc(p.label)}</span><span class="class-option-motto">${esc(p.description)}</span>${hint}</span>
        </button>`;
    }).join('');
    return `
      <p class="onb-kicker">Passo 1 de 2</p>
      <h3 id="onboarding-title">Escolha seu caminho</h3>
      <p>Qual lado do seu personagem você quer desenvolver primeiro?</p>
      <div class="class-options onb-paths">${cards}</div>
      <p class="onb-note" role="note">🔓 Todas as áreas do TempoFoco continuam liberadas. O caminho só muda o que aparece primeiro para você.<br/>🧭 Você pode trocar de caminho depois, em <strong>Configurações</strong>.</p>
      <div class="onb-actions">
        <button type="button" class="btn btn-ghost onb-back" onclick="onbBack()">← Voltar</button>
      </div>`;
  }

  function _classHTML() {
    const path = DEVELOPMENT_PATHS[_path];
    const suggested = path.suggestedClass;
    const options = Object.entries(PLAYER_CLASSES).map(([id, c]) => {
      const isSuggested = id === suggested;
      return `
        <button type="button" class="class-option onb-class${isSuggested ? ' is-suggested' : ''}" data-class="${esc(id)}"
          style="--opt-color:${c.color}"${isSuggested ? ' data-onb-focus' : ''}
          onclick="onbChooseClass('${jsArg(id)}')">
          <span class="class-option-icon" aria-hidden="true">${c.icon}</span>
          <span><span class="class-option-name">${esc(c.label)}</span><span class="class-option-motto">${esc(c.motto)}</span></span>
          ${isSuggested ? '<span class="onb-badge">✦ Sugerida</span>' : ''}
        </button>`;
    }).join('');
    return `
      <p class="onb-kicker">Passo 2 de 2 · ${path.icon} Caminho ${esc(PATH_OF[_path])}</p>
      <h3 id="onboarding-title">Escolha sua classe</h3>
      <p>A classe é a identidade do seu personagem. Para o caminho ${esc(PATH_OF[_path])}, sugerimos <strong class="onb-suggested-name">${esc(PLAYER_CLASSES[suggested].label)}</strong>, mas você pode escolher qualquer uma — e trocar depois no seu cartão.</p>
      <div class="class-options onb-classes">${options}</div>
      <div class="onb-actions">
        <button type="button" class="btn btn-ghost onb-back" onclick="onbBack()">← Voltar</button>
      </div>`;
  }

  return { open, close, isOpen, start, choosePath, back, chooseClass };
}
