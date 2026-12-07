// O2 — Onboarding RPG: introdução → caminho → classe, só no primeiro acesso.
// Tudo pela interface; perfis isolados; nada vem da internet.
import assert from 'node:assert/strict';
import { open, readLs, test, waitForApp } from './harness.mjs';

const MODAL  = '#onboarding-modal';
const PICKER = '#class-picker-modal';
const CLOCK  = '2026-12-08T19:30:00-03:00';
const SUGGESTED = { saude: 'guerreiro', inteligencia: 'mago', equilibrio: 'arqueiro' };
const LABEL = { saude: 'Saúde', inteligencia: 'Inteligência', equilibrio: 'Equilíbrio' };
const CLASS_LABEL = { guerreiro: 'Guerreiro', mago: 'Mago', arqueiro: 'Arqueiro' };

const step   = page => page.getAttribute('#onboarding-body', 'data-step');
const shown  = page => page.isVisible(MODAL);
const emblem = page => page.locator('#sidebar .class-emblem').first().getAttribute('aria-label');
const sched  = page => page.evaluate(() => localStorage.getItem('sched_v2'));
const clickOutside = async (page) => {
  const vp = page.viewportSize();
  await page.mouse.click(vp.width - 5, vp.height - 5);
};
async function reload(page) {
  await page.reload();
  await waitForApp(page, 'ready');
}
async function openNew(opts = {}) {
  const o = await open({ storage: { theme: 'dark' }, clock: CLOCK, ...opts });
  o.page.setDefaultTimeout(5000);
  return o;
}
/** Esc e clique fora não fecham nem mudam a tela do onboarding. */
async function assertMandatory(page, where) {
  const before = await step(page);
  await page.keyboard.press('Escape');
  await clickOutside(page);
  assert.ok(await shown(page), `${where}: Esc/clique fora não fecham`);
  assert.equal(await step(page), before, `${where}: continua na mesma tela`);
}

await test('novo jogador: introdução → caminho → classe; grava caminho e classe juntos; XP e livro-razão intactos', async () => {
  const { ctx, page, errors, externalRequests } = await openNew();
  const ledgerBefore = await page.evaluate(() => localStorage.getItem('xp_ledger_v1'));

  // Tela 1 — introdução
  assert.ok(await shown(page), 'onboarding abre sozinho no primeiro acesso');
  assert.equal(await page.isVisible(PICKER), false, 'o seletor de classe antigo não abre');
  assert.equal(await step(page), 'intro');
  assert.match(await page.textContent('#onboarding-title'), /Sua jornada começa aqui/);
  assert.equal(await emblem(page), 'Classe ainda não escolhida');
  await assertMandatory(page, 'introdução');
  await page.click(`${MODAL} .onb-start`);

  // Tela 2 — caminho
  assert.equal(await step(page), 'path');
  assert.deepEqual(await page.locator(`${MODAL} .onb-path`).evaluateAll(els => els.map(e => e.dataset.path)), ['saude', 'inteligencia', 'equilibrio']);
  assert.match(await page.textContent(`${MODAL} .onb-note`), /Todas as áreas do TempoFoco continuam liberadas/);
  await assertMandatory(page, 'caminho');
  assert.equal(await sched(page), null, 'nada gravado antes de concluir');
  await page.click(`${MODAL} .onb-path[data-path="saude"]`);

  // Tela 3 — classe
  assert.equal(await step(page), 'class');
  assert.match(await page.textContent(`${MODAL} .onb-kicker`), /Caminho da Saúde/);
  await assertMandatory(page, 'classe');
  assert.equal(await sched(page), null, 'nada gravado antes de escolher a classe');
  await page.click(`${MODAL} .onb-class[data-class="guerreiro"]`);

  assert.equal(await shown(page), false, 'fecha ao concluir');
  const saved = (await readLs(page, 'sched_v2')).player;
  assert.deepEqual(saved, { name: 'Aventureiro', playerClass: 'guerreiro', level: 1, xp: 0, hasChosenClass: true, focusPath: 'saude' });
  assert.equal(await page.evaluate(() => localStorage.getItem('xp_ledger_v1')), ledgerBefore, 'livro-razão intacto');
  assert.equal(await emblem(page), 'Classe: Guerreiro');
  assert.match(await page.textContent('#player-card .player-class'), /Guerreiro/);

  await reload(page);
  assert.equal(await shown(page), false, 'não volta depois de recarregar');
  assert.equal(await page.isVisible(PICKER), false);
  assert.deepEqual((await readLs(page, 'sched_v2')).player, saved, 'persistido');
  assert.equal(await emblem(page), 'Classe: Guerreiro');
  assert.deepEqual(errors, []);
  assert.deepEqual(externalRequests(), []);
  await ctx.close();
});

await test('os três caminhos sugerem a classe certa, e dá para escolher outra; tudo persiste ao recarregar', async () => {
  const OTHER = { saude: 'mago', inteligencia: 'arqueiro', equilibrio: 'guerreiro' };
  for (const path of ['saude', 'inteligencia', 'equilibrio']) {
    const { ctx, page, errors } = await openNew();
    await page.click(`${MODAL} .onb-start`);
    await page.click(`${MODAL} .onb-path[data-path="${path}"]`);
    const sug = SUGGESTED[path];
    assert.deepEqual(await page.locator(`${MODAL} .onb-class.is-suggested`).evaluateAll(els => els.map(e => e.dataset.class)), [sug], `${path}: uma sugestão só`);
    assert.equal(await page.locator(`${MODAL} .onb-badge`).count(), 1, `${path}: um selo "Sugerida"`);
    assert.match(await page.textContent(`${MODAL} .onb-class[data-class="${sug}"]`), /Sugerida/);
    assert.equal(await page.textContent(`${MODAL} .onb-suggested-name`), CLASS_LABEL[sug]);
    assert.match(await page.textContent(`${MODAL} .onb-kicker`), new RegExp(LABEL[path]));
    assert.equal(await page.locator(`${MODAL} .onb-class`).count(), 3, `${path}: as três classes continuam disponíveis`);
    assert.equal(await page.evaluate(() => document.activeElement?.dataset?.class), sug, `${path}: foco na sugerida`);

    const chosen = OTHER[path];   // diferente da sugerida
    await page.click(`${MODAL} .onb-class[data-class="${chosen}"]`);
    const p = (await readLs(page, 'sched_v2')).player;
    assert.deepEqual([p.focusPath, p.playerClass, p.hasChosenClass, p.level, p.xp], [path, chosen, true, 1, 0], path);
    assert.equal(await emblem(page), `Classe: ${CLASS_LABEL[chosen]}`);
    await reload(page);
    assert.equal(await shown(page), false, `${path}: sem onboarding depois de recarregar`);
    assert.deepEqual((await readLs(page, 'sched_v2')).player, p, `${path}: persistido`);
    assert.deepEqual(errors, []);
    await ctx.close();
  }
});

await test('Voltar anda entre as telas, mantém o caminho marcado e só o último caminho é gravado', async () => {
  const { ctx, page, errors } = await openNew();
  await page.click(`${MODAL} .onb-start`);
  await page.click(`${MODAL} .onb-back`);
  assert.equal(await step(page), 'intro', 'caminho → introdução');
  await page.click(`${MODAL} .onb-start`);
  await page.click(`${MODAL} .onb-path[data-path="inteligencia"]`);
  assert.equal(await step(page), 'class');
  await page.click(`${MODAL} .onb-back`);
  assert.equal(await step(page), 'path', 'classe → caminho');
  assert.deepEqual(await page.locator(`${MODAL} .onb-path`).evaluateAll(els => els.map(e => [e.dataset.path, e.getAttribute('aria-pressed')])),
    [['saude', 'false'], ['inteligencia', 'true'], ['equilibrio', 'false']], 'o caminho escolhido continua marcado');
  await page.click(`${MODAL} .onb-path[data-path="equilibrio"]`);
  assert.equal(await page.getAttribute(`${MODAL} .onb-class.is-suggested`, 'data-class'), 'arqueiro', 'sugestão segue o novo caminho');
  assert.equal(await sched(page), null, 'ir e voltar não grava nada');
  await page.click(`${MODAL} .onb-class[data-class="mago"]`);
  const p = (await readLs(page, 'sched_v2')).player;
  assert.deepEqual([p.focusPath, p.playerClass], ['equilibrio', 'mago']);
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('teclado: Enter percorre as três telas pelos botões focados', async () => {
  const { ctx, page, errors } = await openNew();
  assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('onb-start')), true, 'foco no "Começar jornada"');
  await page.keyboard.press('Enter');
  assert.equal(await step(page), 'path');
  await page.keyboard.press('Tab');                                 // saude → inteligencia
  assert.equal(await page.evaluate(() => document.activeElement?.dataset?.path), 'inteligencia');
  await page.keyboard.press('Enter');
  assert.equal(await step(page), 'class');
  await page.keyboard.press('Enter');                               // foco na sugerida (Mago)
  const p = (await readLs(page, 'sched_v2')).player;
  assert.deepEqual([p.focusPath, p.playerClass], ['inteligencia', 'mago']);
  assert.equal(await shown(page), false);
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('falha ao gravar: aviso de erro, nada aplicado nem gravado pela metade, não prende; volta ao recarregar', async () => {
  const failSched = () => {
    const orig = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      if (k === 'sched_v2' && !sessionStorage.getItem('__schedOk')) throw new DOMException('cheio', 'QuotaExceededError');
      return orig.call(this, k, v);
    };
  };
  const { ctx, page, errors } = await openNew({ initScript: failSched });
  const ledgerBefore = await page.evaluate(() => localStorage.getItem('xp_ledger_v1'));
  await page.click(`${MODAL} .onb-start`);
  await page.click(`${MODAL} .onb-path[data-path="saude"]`);
  await page.click(`${MODAL} .onb-class[data-class="guerreiro"]`);

  assert.match(await page.getAttribute('#toast', 'class'), /toast-err/, 'aviso de erro');
  assert.equal(await shown(page), false, 'não prende a pessoa no modal');
  assert.equal(await sched(page), null, 'nada gravado');
  assert.equal(await page.evaluate(() => localStorage.getItem('xp_ledger_v1')), ledgerBefore, 'livro-razão intacto');
  assert.equal(await emblem(page), 'Classe ainda não escolhida', 'classe não aplicada');
  await page.click('#sidebar .nav-item[data-view="biblioteca"]');
  assert.ok(await page.isVisible('#biblioteca-view'), 'o app continua usável');

  await page.evaluate(() => sessionStorage.setItem('__schedOk', '1'));
  await reload(page);
  assert.ok(await shown(page), 'sem classe gravada, o onboarding volta');
  assert.equal(await step(page), 'intro');
  await page.click(`${MODAL} .onb-start`);
  await page.click(`${MODAL} .onb-path[data-path="saude"]`);
  await page.click(`${MODAL} .onb-class[data-class="guerreiro"]`);
  assert.deepEqual(((p) => [p.focusPath, p.playerClass])((await readLs(page, 'sched_v2')).player), ['saude', 'guerreiro']);
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('armazenamento bloqueado: o onboarding aparece, conclui sem prender e o app segue navegável', async () => {
  const blockStorage = () => {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() { throw new DOMException('O acesso ao armazenamento foi negado.', 'SecurityError'); },
    });
  };
  const { ctx, page, errors } = await open({ initScript: blockStorage });
  page.setDefaultTimeout(5000);
  assert.ok(await shown(page));
  await page.click(`${MODAL} .onb-start`);
  await page.click(`${MODAL} .onb-path[data-path="inteligencia"]`);
  await page.click(`${MODAL} .onb-class[data-class="mago"]`);
  assert.equal(await shown(page), false, 'não prende');
  for (const [view, sel] of [['saude', '#saude-view'], ['musculacao', '#musculacao-view'], ['dashboard', '#inicio-view']]) {
    await page.click(`#sidebar .nav-item[data-view="${view}"]`);
    assert.ok(await page.isVisible(sel), view);
  }
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('jogador antigo com classe (sem caminho) nunca vê o onboarding e nada é gravado', async () => {
  const PLAYER = { name: 'Ana', playerClass: 'mago', level: 7, xp: 340, hasChosenClass: true };
  const { ctx, page, errors } = await openNew({ storage: { theme: 'dark', sched_v2: { player: PLAYER } } });
  const before = await sched(page);
  assert.equal(await shown(page), false);
  assert.equal(await page.isVisible(PICKER), false);
  assert.equal(await page.locator(`${MODAL} button`).count(), 0, 'nem chega a ser desenhado');
  await reload(page);
  assert.equal(await shown(page), false, 'nem depois de recarregar');
  assert.equal(await sched(page), before, 'sched_v2 byte a byte');
  assert.equal('focusPath' in (await readLs(page, 'sched_v2')).player, false);
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('jogador sem classe mas com progresso: passa pelo onboarding e mantém nome, nível e XP', async () => {
  const PLAYER = { name: 'Bia', playerClass: 'mago', level: 3, xp: 40, hasChosenClass: false };
  const { ctx, page, errors } = await openNew({ storage: { theme: 'dark', sched_v2: { player: PLAYER } } });
  assert.ok(await shown(page));
  await page.click(`${MODAL} .onb-start`);
  await page.click(`${MODAL} .onb-path[data-path="equilibrio"]`);
  await page.click(`${MODAL} .onb-class[data-class="arqueiro"]`);
  assert.deepEqual((await readLs(page, 'sched_v2')).player, { ...PLAYER, playerClass: 'arqueiro', hasChosenClass: true, focusPath: 'equilibrio' });
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('seletor de classe continua o mesmo na troca, e trocar a classe mantém o caminho', async () => {
  const { ctx, page, errors } = await openNew();
  await page.click(`${MODAL} .onb-start`);
  await page.click(`${MODAL} .onb-path[data-path="saude"]`);
  await page.click(`${MODAL} .onb-class[data-class="guerreiro"]`);
  const trocar = page.getByRole('button', { name: /Trocar classe/ }).first();
  await trocar.click();
  assert.ok(await page.isVisible(PICKER), 'abre o seletor de sempre');
  assert.equal(await shown(page), false, 'não reabre o onboarding');
  assert.ok(await page.isVisible('#class-picker-cancel'), 'Cancelar na troca (F2)');
  await page.keyboard.press('Escape');
  assert.equal(await page.isVisible(PICKER), false);
  await trocar.click();
  await page.click(`${PICKER} .class-option:has-text("Arqueiro")`);
  const p = (await readLs(page, 'sched_v2')).player;
  assert.deepEqual([p.playerClass, p.focusPath], ['arqueiro', 'saude'], 'classe trocada, caminho mantido');
  assert.deepEqual(errors, []);
  await ctx.close();
});

// Qual elemento recebe o clique num ponto: algo dentro do onboarding (fundo ou cartão)?
const coveredAt = (page, x, y) => page.evaluate(([px, py]) => !!document.elementFromPoint(px, py)?.closest('#onboarding-modal'), [x, y]);

await test('desktop: o fundo escurecido cobre a barra lateral enquanto o onboarding está aberto; depois o menu volta', async () => {
  const { ctx, page, errors } = await openNew();
  const box = await page.locator('#sidebar .nav-item[data-view="config"]').boundingBox();
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  assert.ok(await coveredAt(page, x, y), 'menu lateral fica sob o fundo do modal');
  assert.ok(await coveredAt(page, 5, 5), 'logo da barra lateral também');
  await page.mouse.click(x, y);
  assert.ok(await shown(page), 'clicar onde fica o menu não fecha nem troca de tela');
  assert.ok(await page.isVisible('#inicio-view'));
  await page.click(`${MODAL} .onb-start`);
  await page.click(`${MODAL} .onb-path[data-path="saude"]`);
  await page.click(`${MODAL} .onb-class[data-class="guerreiro"]`);
  assert.equal(await coveredAt(page, x, y), false, 'concluído, o menu fica livre');
  await page.click('#sidebar .nav-item[data-view="config"]');
  assert.ok(await page.isVisible('#config-view'), 'navegação normal depois');
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('celular: o botão ☰ fica sob o fundo escurecido, sem sobrepor o modal; depois volta a abrir o menu', async () => {
  const { ctx, page, errors } = await openNew({ viewport: { width: 375, height: 667 } });
  const box = await page.locator('#menu-toggle').boundingBox();
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  assert.ok(await coveredAt(page, x, y), '☰ coberto pelo onboarding');
  await page.click(`${MODAL} .onb-start`);
  assert.ok(await coveredAt(page, x, y), '☰ coberto também na tela do caminho');
  await page.click(`${MODAL} .onb-path[data-path="inteligencia"]`);
  await page.click(`${MODAL} .onb-class[data-class="mago"]`);
  assert.equal(await coveredAt(page, x, y), false, 'concluído, o ☰ volta');
  await page.click('#menu-toggle');
  await page.click('#sidebar .nav-item[data-view="config"]');
  assert.ok(await page.isVisible('#config-view'), 'menu do celular funciona');
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('camadas: onboarding acima da barra lateral e do ☰, abaixo do aviso e do bloqueio de aba', async () => {
  const { ctx, page, errors } = await openNew();
  const z = await page.evaluate(() => Object.fromEntries(['onboarding-modal', 'sidebar', 'menu-toggle', 'toast', 'tab-lock']
    .map(id => [id, Number(getComputedStyle(document.getElementById(id)).zIndex)])));
  assert.ok(z['onboarding-modal'] > z.sidebar && z['onboarding-modal'] > z['menu-toggle'], JSON.stringify(z));
  assert.ok(z['menu-toggle'] > z.sidebar, '☰ continua acima da barra lateral aberta');
  assert.ok(z.toast > z['onboarding-modal'] && z['tab-lock'] > z['onboarding-modal'], JSON.stringify(z));
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('celular: o onboarding cabe na tela e funciona', async () => {
  const { ctx, page, errors } = await openNew({ viewport: { width: 375, height: 667 } });
  const fits = () => page.evaluate(() => {
    const r = document.getElementById('onboarding-body').getBoundingClientRect();
    return r.left >= 0 && r.right <= window.innerWidth && document.documentElement.scrollWidth <= window.innerWidth;
  });
  assert.ok(await fits(), 'introdução');
  await page.click(`${MODAL} .onb-start`);
  assert.ok(await fits(), 'caminho');
  await page.click(`${MODAL} .onb-path[data-path="inteligencia"]`);
  assert.ok(await fits(), 'classe');
  await page.click(`${MODAL} .onb-class[data-class="mago"]`);
  assert.equal(await shown(page), false);
  assert.equal((await readLs(page, 'sched_v2')).player.focusPath, 'inteligencia');
  assert.deepEqual(errors, []);
  await ctx.close();
});
