// F6 — Roteiro da apresentação, de ponta a ponta, só pela interface.
// Perfil novo e isolado (contexto de navegador próprio, armazenamento vazio,
// relógio fixo na noite da apresentação). Nada vem da internet. Cada passo
// tem nome: se algo falhar, a mensagem diz em que ponto do roteiro.
// Abertura (O2): onboarding — introdução, caminho e classe.
//
//  1. concluir um livro → +100 XP        5. resgatar uma missão → XP
//  2. Estante da Meta Anual              6. trocar de classe
//  3. criar uma ficha de musculação      7. editar o nome → saudação
//  4. séries com carga → Evolução        8. F1–F5 conferidos no caminho
import assert from 'node:assert/strict';
import { open, readLs, test, totalXp, waitForApp } from './harness.mjs';

const CLOCK = '2026-12-08T19:30:00-03:00';   // terça, noite da apresentação
const TODAY = '2026-12-08';

async function step(name, fn) {
  try { await fn(); } catch (err) { err.message = `[${name}] ${err.message}`; throw err; }
}

await test('roteiro da apresentação: livro, meta anual, ficha, treino, missão, classe e nome (com F1–F5)', async () => {
  const { ctx, page, errors, externalRequests } = await open({ storage: { theme: 'dark' }, clock: CLOCK });
  page.setDefaultTimeout(5000);
  const nav = view => page.click(`#sidebar .nav-item[data-view="${view}"]`);
  const player = async () => (await readLs(page, 'sched_v2')).player;
  const ledger = () => readLs(page, 'xp_ledger_v1');
  const ledgerSum = led => led.events.reduce((s, e) => s + e.amount, 0);
  const toastText = () => page.textContent('#toast');
  const clearToast = () => page.evaluate(() => { document.getElementById('toast').textContent = ''; });
  const waitToast = re => page.waitForFunction(src => new RegExp(src).test(document.getElementById('toast').textContent), re.source);

  await step('F5 — perfil novo já abre com o livro-razão, sem revisão', async () => {
    const led = await ledger();
    assert.deepEqual(led.events.map(e => [e.key, e.amount]), [['migration:initial', 0]]);
    assert.equal(led.migrations[0].auto, true);
    assert.equal(await page.isVisible('#inicio-xpmig-banner'), false);
  });

  await step('O2 — onboarding obrigatório: introdução, caminho da Inteligência e classe Mago (sugerida)', async () => {
    assert.ok(await page.isVisible('#onboarding-modal'));
    assert.equal(await page.isVisible('#class-picker-modal'), false, 'o seletor antigo não abre');
    await page.keyboard.press('Escape');
    assert.ok(await page.isVisible('#onboarding-modal'), 'Esc não fecha na primeira escolha');
    await page.click('#onboarding-modal .onb-start');
    assert.match(await page.textContent('#onboarding-modal .onb-note'), /Todas as áreas do TempoFoco continuam liberadas/);
    await page.click('#onboarding-modal .onb-path[data-path="inteligencia"]');
    assert.equal(await page.getAttribute('#onboarding-modal .onb-class.is-suggested', 'data-class'), 'mago');
    await page.click('#onboarding-modal .onb-class[data-class="mago"]');
    assert.equal(await page.isVisible('#onboarding-modal'), false);
    const p = await player();
    assert.deepEqual([p.playerClass, p.focusPath, p.level, p.xp], ['mago', 'inteligencia', 1, 0]);
  });

  // ── 1. Livro concluído → +100 XP ───────────────────────────────────────────
  let bookId;
  await step('1 — cadastrar e concluir um livro dá +100 XP (F4 no caminho)', async () => {
    await nav('biblioteca');
    await page.getByRole('button', { name: '+ Adicionar Livro' }).click();
    await page.fill('#bib-form-title', 'O Pequeno Príncipe');
    await page.fill('#bib-form-author', 'Antoine de Saint-Exupéry');
    await page.fill('#bib-form-pages', '96');
    await page.locator('#bib-add-form button', { hasText: 'Salvar' }).click();
    bookId = (await readLs(page, 'biblioteca_v1')).books.find(b => b.title === 'O Pequeno Príncipe').id;
    await page.click('.bib-shelf-card:has-text("O Pequeno Príncipe")');

    const pagesInput = `#bib-pages-${bookId}`;
    const addBtn = `${pagesInput} ~ button:has-text("Adicionar")`;
    // F4: decimal e acima do limite recusados, valor fica no campo, nada gravado
    for (const [value, msg] of [['12.5', /inteiro de páginas/], ['2001', /máximo por registro é 2\.000 páginas/]]) {
      await clearToast();
      await page.fill(pagesInput, value);
      await page.click(addBtn);
      await waitToast(msg);
      assert.equal(await page.inputValue(pagesInput), value);
    }
    assert.equal((await readLs(page, 'biblioteca_v1')).books[0].pagesRead, 0);

    const xpBefore = totalXp(await player());
    await page.fill(pagesInput, '96');
    await page.click(addBtn);
    await waitToast(/"O Pequeno Príncipe" concluído! \+100 XP/);
    const book = (await readLs(page, 'biblioteca_v1')).books[0];
    assert.deepEqual([book.status, book.pagesRead, book.xpBonusClaimed], ['done', 96, true]);
    const bonus = (await ledger()).events.filter(e => e.key === `book:${bookId}:completion`);
    assert.deepEqual(bonus.map(e => e.amount), [100], 'bônus de conclusão: 100 XP, uma vez');
    assert.ok(totalXp(await player()) - xpBefore >= 100, 'XP do jogador subiu pelo menos 100');
  });

  // ── 2. Estante da Meta Anual ───────────────────────────────────────────────
  await step('2 — Estante da Meta Anual: escolher o livro e ver 1/1 concluído', async () => {
    await page.getByRole('button', { name: /Voltar à estante/ }).click();
    await page.click('[onclick="bibSetTab(\'meta\')"]');
    const shelf = page.locator('.bib-goal-shelf');
    assert.match(await shelf.innerText(), /Seleção de 2026/);
    assert.match(await shelf.innerText(), /0 \/ 0 selecionados concluídos/);
    await page.getByRole('button', { name: '+ Adicionar livro à meta' }).click();
    await page.click('.bib-goal-picker-item:has-text("O Pequeno Príncipe")');
    assert.match(await shelf.innerText(), /1 \/ 1 selecionados concluídos/);
    assert.equal(await page.locator('.bib-goal-card', { hasText: 'O Pequeno Príncipe' }).count(), 1);
    assert.match(await page.locator('.bib-goal-card').innerText(), /100% lido/);
  });

  // ── 3. Ficha de musculação ─────────────────────────────────────────────────
  await step('3 — criar a ficha "Treino A" com Supino reto', async () => {
    await nav('musculacao');
    await page.getByRole('button', { name: '+ Nova ficha' }).click();
    await page.fill('#msc-plan-name', 'Treino A');
    await page.locator('#msc-plan-editor button', { hasText: /Adicionar exerc/ }).click();
    await page.locator('#msc-exercise-picker .msc-picker-item', { hasText: 'Supino reto' }).getByRole('button', { name: 'Selecionar' }).click();
    await page.locator('#msc-plan-editor button', { hasText: 'Salvar ficha' }).click();
    const { plans } = await readLs(page, 'musculacao_fichas_v1');
    assert.deepEqual(plans.map(p => [p.name, p.exercises.length]), [['Treino A', 1]]);
    assert.match(await page.locator('#musculacao-content').innerText(), /Treino A/);
  });

  // ── 4. Séries com carga e Evolução (F1) ────────────────────────────────────
  await step('4 — treino da ficha: séries com carga (F1) e Evolução', async () => {
    const planId = (await readLs(page, 'musculacao_fichas_v1')).plans[0].id;
    await page.getByRole('button', { name: /Treino$/ }).click();
    await page.click(`[onclick="mscStartSessionFromPlan('${planId}')"]`);
    assert.equal(await page.inputValue('#msc-set-new-unit-0'), 'kg', 'F1: unidade preenchida');

    // F1: recusa por repetições vazias mantém a carga digitada
    await clearToast();
    await page.fill('#msc-set-new-load-0', '40');
    await page.getByRole('button', { name: '+ Série' }).click();
    await waitToast(/Repetições/);
    assert.equal(await page.inputValue('#msc-set-new-load-0'), '40', 'F1: recusa não apaga o digitado');

    await page.fill('#msc-set-new-reps-0', '10');
    await page.getByRole('button', { name: '+ Série' }).click();
    await page.fill('#msc-set-new-load-0', '42.5');
    await page.fill('#msc-set-new-reps-0', '8');
    await page.getByRole('button', { name: '+ Série' }).click();
    const active = (await readLs(page, 'musculacao_sessoes_v1')).sessions.find(s => s.status === 'em_andamento');
    assert.deepEqual(active.entries[0].sets.map(s => [s.load, s.loadUnit, s.reps]), [[40, 'kg', 10], [42.5, 'kg', 8]]);

    await page.getByRole('button', { name: /Finalizar treino/ }).click();
    await page.getByRole('button', { name: /Evolução/ }).click();
    await page.locator('#musculacao-content [onclick*="mscSelectProgressExercise"]', { hasText: 'Supino reto' }).click();
    assert.match(await page.locator('#musculacao-content').innerText(), /42[,.]5\s*kg/, 'maior carga na Evolução');
  });

  // ── 5. Missão resgatada → XP (F4 na água) ──────────────────────────────────
  await step('5 — água até a meta e "Concluir Missão" em Missões dá XP', async () => {
    await nav('dashboard');
    await clearToast();
    await page.fill('#inicio-water-card-custom-amt', '5001');
    await page.click('#inicio-water-card .wh-custom-btn');
    await waitToast(/máximo por registro é 5\.000 ml/);
    assert.equal(await page.inputValue('#inicio-water-card-custom-amt'), '5001', 'F4: valor mantido');
    await page.fill('#inicio-water-card-custom-amt', '2000');
    await page.click('#inicio-water-card .wh-custom-btn');
    assert.deepEqual((await readLs(page, 'habit_water_v1')).logs.map(l => l.amount), [2000]);

    await nav('missoes');
    const xpBefore = totalXp(await player());
    await page.click(`[onclick="missionClaim('water')"]`);
    const claim = (await ledger()).events.filter(e => e.key === `habit:water:claim:${TODAY}`);
    assert.equal(claim.length, 1);
    assert.ok(claim[0].amount > 0);
    assert.equal(totalXp(await player()) - xpBefore, claim[0].amount, 'XP do jogador = bônus da missão');
    assert.match(await page.locator('#missions-view').innerText(), /Missão concluída hoje/);
    assert.equal(await page.locator(`[onclick="missionClaim('water')"]`).count(), 0, 'não dá para resgatar de novo');
  });

  // ── 6. Trocar de classe (F2) ───────────────────────────────────────────────
  await step('6 — trocar de classe: Cancelar/Esc não mudam; escolher Guerreiro muda', async () => {
    await nav('dashboard');
    const trocar = page.getByRole('button', { name: /Trocar classe/ }).first();
    await trocar.click();
    assert.ok(await page.isVisible('#class-picker-cancel'), 'F2: Cancelar na troca');
    await page.click('#class-picker-cancel');
    await trocar.click();
    await page.keyboard.press('Escape');
    assert.equal(await page.isVisible('#class-picker-modal'), false);
    assert.equal((await player()).playerClass, 'mago', 'cancelar não muda a classe');
    await trocar.click();
    await page.click('#class-picker-modal .class-option:has-text("Guerreiro")');
    assert.equal((await player()).playerClass, 'guerreiro');
    assert.equal(await page.locator('#sidebar .class-emblem').first().getAttribute('aria-label'), 'Classe: Guerreiro');
  });

  // ── 7. Nome e saudação (F3) ────────────────────────────────────────────────
  await step('7 — editar o nome atualiza a saudação na hora (F3)', async () => {
    await page.click('#player-card .player-name');
    await page.fill('#player-card .player-name-input', 'Ana Souza');
    await page.press('#player-card .player-name-input', 'Enter');
    assert.match(await page.locator('#inicio-greeting').innerText(), /^Boa noite, Ana Souza$/);
  });

  // ── Fechamento: tudo continua depois de recarregar; XP consistente ─────────
  await step('fim — recarregar mantém tudo; livro-razão e personagem batem, sem eventos repetidos', async () => {
    const before = await player();
    await page.reload();
    await waitForApp(page, 'ready');
    const p = await player();
    assert.deepEqual([p.name, p.playerClass, p.level, p.xp], [before.name, 'guerreiro', before.level, before.xp]);
    assert.match(await page.locator('#inicio-greeting').innerText(), /, Ana Souza$/);
    assert.equal(await page.isVisible('#class-picker-modal'), false);
    assert.equal(await page.isVisible('#onboarding-modal'), false, 'onboarding não volta');
    assert.equal(p.focusPath, 'inteligencia', 'caminho mantido depois de trocar a classe');
    assert.equal(await page.isVisible('#inicio-xpmig-banner'), false);
    const led = await ledger();
    assert.equal(ledgerSum(led), totalXp(p), 'XP do personagem = soma do livro-razão');
    assert.equal(new Set(led.events.map(e => e.key)).size, led.events.length, 'nenhum evento repetido');
    assert.equal(led.events.filter(e => e.source === 'migration').length, 1);
    assert.match(await page.locator('#player-card').innerText(), new RegExp(`Nv\\.\\s*${p.level}`));
  });

  assert.deepEqual(errors, [], 'nenhum erro de JavaScript');
  assert.deepEqual(externalRequests(), [], 'nada saiu para a internet');
  await ctx.close();
});

await test('F5, o outro lado: jogador que já tem XP continua com a revisão e nada muda no boot', async () => {
  const PLAYER = { name: 'Ana', playerClass: 'mago', level: 4, xp: 150, hasChosenClass: true };
  const { ctx, page, errors, externalRequests } = await open({ storage: { theme: 'dark', sched_v2: { player: PLAYER } }, clock: CLOCK });
  assert.equal(await page.evaluate(() => localStorage.getItem('xp_ledger_v1')), null, 'livro-razão não criado sozinho');
  assert.equal(await page.evaluate(() => localStorage.getItem('sched_v2')), JSON.stringify({ player: PLAYER }), 'XP intacto');
  assert.ok(await page.isVisible('#inicio-xpmig-banner'), 'aviso de revisão no Início');
  assert.match(await page.locator('#player-card').innerText(), /Nv\.\s*4/);
  assert.deepEqual(errors, []);
  assert.deepEqual(externalRequests(), []);
  await ctx.close();
});
