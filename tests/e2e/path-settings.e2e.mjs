// O3 — Configurações: "Caminho de desenvolvimento". Troca livre entre Saúde,
// Inteligência e Equilíbrio via setPath; só player.focusPath muda.
// Tudo pela interface; perfis isolados; nada vem da internet.
import assert from 'node:assert/strict';
import { finishOnboarding, open, readLs, test, waitForApp } from './harness.mjs';

const BOX   = '#path-box';
const CLOCK = '2026-12-08T19:30:00-03:00';
const LABEL = { saude: 'Saúde', inteligencia: 'Inteligência', equilibrio: 'Equilíbrio' };

const opt      = (page, id) => page.locator(`${BOX} .path-opt[data-path="${id}"]`);
const pressed  = page => page.locator(`${BOX} .path-opt[aria-pressed="true"]`).evaluateAll(els => els.map(e => e.dataset.path));
const badges   = page => page.locator(`${BOX} .path-current`).evaluateAll(els => els.map(e => e.closest('.path-opt').dataset.path));
const status   = page => page.textContent(`${BOX} .path-status`);
const toConfig = page => page.click('#sidebar .nav-item[data-view="config"]');
/** Todas as chaves do localStorage, como texto (menos a trava de aba tf_owner, que muda a cada carregamento — Regra #23). */
const snapshot = page => page.evaluate(() => Object.fromEntries(Object.keys(localStorage).filter(k => k !== 'tf_owner').sort().map(k => [k, localStorage.getItem(k)])));
async function reload(page) {
  await page.reload();
  await waitForApp(page, 'ready');
}

/**
 * Depois da troca, só `sched_v2.player.focusPath` pode ser diferente: as
 * demais chaves (hábitos, livro-razão, tema…) ficam byte a byte, e o resto
 * do sched_v2 (nome, classe, nível, XP) também.
 */
function assertOnlyPathChanged(before, after, path, where) {
  assert.deepEqual(Object.keys(after), Object.keys(before), `${where}: nenhuma chave nova`);
  for (const k of Object.keys(before)) {
    if (k === 'sched_v2') continue;
    assert.equal(after[k], before[k], `${where}: ${k} intacta`);
  }
  const b = JSON.parse(before.sched_v2);
  const a = JSON.parse(after.sched_v2);
  assert.equal(a.player.focusPath, path, `${where}: caminho gravado`);
  const { focusPath: _a, ...restA } = a.player;
  const { focusPath: _b, ...restB } = b.player;
  assert.deepEqual(restA, restB, `${where}: nome, classe, nível e XP intactos`);
  assert.deepEqual({ ...a, player: null }, { ...b, player: null }, `${where}: resto do sched_v2 intacto`);
}

await test('onboarding avisa que o caminho pode ser trocado depois em Configurações', async () => {
  const { ctx, page, errors } = await open({ storage: { theme: 'dark' }, clock: CLOCK });
  page.setDefaultTimeout(5000);
  await page.click('#onboarding-modal .onb-start');
  assert.match(await page.textContent('#onboarding-modal .onb-note'), /Você pode trocar de caminho depois, em Configurações/);
  assert.match(await page.textContent('#onboarding-modal .onb-note'), /Todas as áreas do TempoFoco continuam liberadas/);
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('novo jogador: três opções, o atual em destaque, troca entre os três e persiste; classe, nome, XP, nível, hábitos e livro-razão intactos', async () => {
  const { ctx, page, errors, externalRequests } = await open({ storage: { theme: 'dark' }, clock: CLOCK });
  page.setDefaultTimeout(5000);
  await finishOnboarding(page, { path: 'equilibrio', playerClass: 'guerreiro' });
  await toConfig(page);

  // Exibição: três opções, na ordem do domínio, com nome e descrição
  assert.ok(await page.isVisible(BOX), 'seção visível em Configurações');
  assert.match(await page.textContent(`${BOX} #path-box-title`), /Caminho de desenvolvimento/);
  assert.deepEqual(await page.locator(`${BOX} .path-opt`).evaluateAll(els => els.map(e => e.dataset.path)), ['saude', 'inteligencia', 'equilibrio']);
  for (const [id, label] of Object.entries(LABEL)) assert.match(await opt(page, id).textContent(), new RegExp(label));
  // Destaque do atual (o escolhido no onboarding)
  assert.deepEqual(await pressed(page), ['equilibrio']);
  assert.deepEqual(await badges(page), ['equilibrio'], 'selo "Atual" só no caminho atual');
  assert.match(await page.textContent(`${BOX} .path-state`), /Caminho atual: ⚖️ Equilíbrio/);

  // Um hábito desligado antes da troca continua desligado depois
  await page.uncheck('#cfg-water-enabled');
  const ledger = await page.evaluate(() => localStorage.getItem('xp_ledger_v1'));
  assert.ok(ledger, 'perfil novo tem livro-razão (F5)');
  let before = await snapshot(page);

  for (const id of ['saude', 'inteligencia', 'equilibrio']) {
    await opt(page, id).click();
    assert.deepEqual(await pressed(page), [id], `${id}: destacado na hora`);
    assert.deepEqual(await badges(page), [id]);
    assert.equal(await status(page), `Caminho alterado para ${LABEL[id]}.`);
    const after = await snapshot(page);
    assertOnlyPathChanged(before, after, id, id);
    before = after;
  }
  assert.equal(await page.isChecked('#cfg-water-enabled'), false, 'hábito continua desligado');
  assert.match(await page.textContent('#player-card .player-class'), /Guerreiro/, 'classe na tela não muda');

  // Clicar no caminho atual não grava nada
  await opt(page, 'equilibrio').click();
  assert.deepEqual(await snapshot(page), before, 'clicar no atual não grava');

  // Nenhuma área escondida
  for (const view of ['dashboard', 'missoes', 'calendario', 'saude', 'biblioteca', 'musculacao', 'perfil', 'anotacoes', 'config']) {
    assert.ok(await page.isVisible(`#sidebar .nav-item[data-view="${view}"]`), `menu: ${view}`);
  }

  // Persistência ao recarregar: troca para Saúde, recarrega, continua Saúde
  await opt(page, 'saude').click();
  const saved = await snapshot(page);
  await reload(page);
  assert.equal(await page.isVisible('#onboarding-modal'), false, 'onboarding não volta');
  await toConfig(page);
  assert.deepEqual(await pressed(page), ['saude'], 'destaque depois de recarregar');
  assert.equal(await status(page), '', 'mensagem de troca não fica de outra visita');
  assert.deepEqual(await snapshot(page), saved, 'nada regravado ao recarregar');
  assert.equal(await page.evaluate(() => localStorage.getItem('xp_ledger_v1')), ledger, 'livro-razão intacto');
  assert.deepEqual(errors, []);
  assert.deepEqual(externalRequests(), []);
  await ctx.close();
});

await test('jogador antigo sem caminho: funciona, nada marcado e nada gravado só por abrir; depois escolhe e mantém nome, classe, nível e XP', async () => {
  const PLAYER = { name: 'Ana', playerClass: 'mago', level: 7, xp: 340, hasChosenClass: true };
  const { ctx, page, errors } = await open({ storage: { theme: 'dark', sched_v2: { player: PLAYER } }, clock: CLOCK });
  page.setDefaultTimeout(5000);
  assert.equal(await page.isVisible('#onboarding-modal'), false, 'não é obrigado a escolher');
  const initial = await snapshot(page);
  await toConfig(page);
  assert.deepEqual(await pressed(page), [], 'nenhum caminho marcado');
  assert.deepEqual(await badges(page), []);
  assert.match(await page.textContent(`${BOX} .path-state`), /ainda não escolheu um caminho/);
  assert.deepEqual(await snapshot(page), initial, 'abrir Configurações não grava nada');

  await opt(page, 'inteligencia').click();
  assert.deepEqual(await pressed(page), ['inteligencia']);
  assert.deepEqual((await readLs(page, 'sched_v2')).player, { ...PLAYER, focusPath: 'inteligencia' });
  const after = await snapshot(page);
  for (const k of Object.keys(initial)) if (k !== 'sched_v2') assert.equal(after[k], initial[k], `${k} intacta`);
  assert.match(await page.textContent('#player-card .player-name'), /Ana/);
  assert.match(await page.textContent('#player-card .player-class'), /Mago/);
  assert.match(await page.textContent('#player-card .player-level-badge'), /7/);

  await reload(page);
  await toConfig(page);
  assert.deepEqual(await pressed(page), ['inteligencia'], 'persistido');
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('falha ao gravar: aviso de erro, o caminho anterior continua marcado e nada muda só em memória', async () => {
  const PLAYER = { name: 'Rui', playerClass: 'arqueiro', level: 4, xp: 120, hasChosenClass: true, focusPath: 'saude' };
  const failSched = () => {
    const orig = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      if (k === 'sched_v2' && sessionStorage.getItem('__schedFail')) throw new DOMException('cheio', 'QuotaExceededError');
      return orig.call(this, k, v);
    };
  };
  const { ctx, page, errors } = await open({ storage: { theme: 'dark', sched_v2: { player: PLAYER } }, clock: CLOCK, initScript: failSched });
  page.setDefaultTimeout(5000);
  await toConfig(page);
  assert.deepEqual(await pressed(page), ['saude']);
  const before = await snapshot(page);

  await page.evaluate(() => sessionStorage.setItem('__schedFail', '1'));
  await opt(page, 'inteligencia').click();
  assert.match(await page.getAttribute('#toast', 'class'), /toast-err/, 'aviso de erro');
  assert.deepEqual(await pressed(page), ['saude'], 'seleção anterior continua marcada');
  assert.equal(await status(page), '', 'sem mensagem de sucesso');
  assert.deepEqual(await snapshot(page), before, 'nada gravado');

  // Não ficou aplicado só em memória: sair e voltar mostra o mesmo
  await page.click('#sidebar .nav-item[data-view="dashboard"]');
  await toConfig(page);
  assert.deepEqual(await pressed(page), ['saude'], 'estado em memória também não mudou');
  assert.match(await page.textContent('#player-card .player-class'), /Arqueiro/);

  // Com a gravação de volta, a troca funciona; recarregar mantém
  await page.evaluate(() => sessionStorage.removeItem('__schedFail'));
  await opt(page, 'equilibrio').click();
  assert.deepEqual(await pressed(page), ['equilibrio']);
  await reload(page);
  await toConfig(page);
  assert.deepEqual(await pressed(page), ['equilibrio']);
  assert.deepEqual((await readLs(page, 'sched_v2')).player, { ...PLAYER, focusPath: 'equilibrio' });
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('armazenamento bloqueado: a seção aparece, a troca avisa o erro e o app segue navegável', async () => {
  const blockStorage = () => {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() { throw new DOMException('O acesso ao armazenamento foi negado.', 'SecurityError'); },
    });
  };
  const { ctx, page, errors } = await open({ initScript: blockStorage });
  page.setDefaultTimeout(5000);
  await finishOnboarding(page, { path: 'saude', playerClass: 'guerreiro' });
  await toConfig(page);
  assert.equal(await page.locator(`${BOX} .path-opt`).count(), 3);
  await opt(page, 'inteligencia').click();
  assert.match(await page.getAttribute('#toast', 'class'), /toast-err/, 'aviso de erro');
  assert.deepEqual(await pressed(page), [], 'nada aplicado (nem o caminho do onboarding foi gravado)');
  await page.click('#sidebar .nav-item[data-view="biblioteca"]');
  assert.ok(await page.isVisible('#biblioteca-view'), 'o app continua usável');
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('teclado e celular: troca com Enter, foco fica no botão escolhido e a seção cabe na tela', async () => {
  const { ctx, page, errors } = await open({ storage: { theme: 'light' }, clock: CLOCK, viewport: { width: 375, height: 740 } });
  page.setDefaultTimeout(5000);
  await finishOnboarding(page, { path: 'inteligencia', playerClass: 'mago' });
  await page.click('#menu-toggle');
  await toConfig(page);
  await opt(page, 'saude').focus();
  await page.keyboard.press('Enter');
  assert.deepEqual(await pressed(page), ['saude']);
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.path), 'saude', 'foco no caminho escolhido');
  assert.equal((await readLs(page, 'sched_v2')).player.focusPath, 'saude');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 0, `sem rolagem horizontal (sobra ${overflow}px)`);
  const box = await page.locator(BOX).boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 375, 'seção dentro da largura da tela');
  assert.deepEqual(errors, []);
  await ctx.close();
});
