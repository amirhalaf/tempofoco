// Remoção do sistema acadêmico — o que NÃO pode mudar enquanto ele sai.
// Esta suíte nasce antes da remoção e continua valendo depois dela: dados
// antigos ficam intactos, e Anotações, Configurações e hábitos seguem funcionando.
import assert from 'node:assert/strict';
import { open, readLs, test, waitForApp } from './harness.mjs';


/** Estado salvo por um usuário do sistema antigo: jogador + campos acadêmicos. */
const LEGACY_FIELDS = {
  tasks: [{ id: '1', name: 'Artes', hours: 1, priority: 'alta', difficulty: 'alta', stages: ['leitura'], color: '#e85d75', taskStart: '', deadline: '' }],
  routine: [{ id: '2', name: 'Aula' }],
  energy: [{ id: '3', start: '08:00', end: '12:00', level: 'alta' }],
  grades: [{ id: '4', subject: 'Artes', value: 8, maxValue: 10, date: '2026-10-20' }],
  subjectNotes: [{ id: '5', subject: 'Artes', n1: 8, n2: null, n3: null, max: 10, minAvg: 7, mode: 'media', history: [] }],
  cfg: { start: '2026-11-01', exam: '2026-11-20', sessionMins: 25, breakMins: 5, usePomodoro: true },
  completions: { 6: 'done' },
  xpAwarded: { '1#0': { base: true, pomo: false } },
  schedGenerated: true,
  currentStep: 2,
};
const LEGACY_SESSIONS = [{ id: '6', taskId: '1', xpKey: '1#0', stage: 'leitura', name: 'Artes', start: '08:00', end: '08:25', sessionMins: 25, energy: 'alta', color: '#e85d75' }];
const PLAYER = { name: 'Ana', playerClass: 'mago', level: 7, xp: 42, hasChosenClass: true };
const legacyState = () => ({
  ...LEGACY_FIELDS,
  player: PLAYER,
  schedule: [{ date: '2026-11-04', dayName: 'Qua', sessions: LEGACY_SESSIONS }],
});

/** Dados das funcionalidades que ficam, cada um na sua chave. */
const PRESERVED_KEYS = {
  diary_v1: [{ id: 'd1', text: 'minha anotação antiga', createdAt: '2026-10-01T10:00:00.000Z' }],
  calendar_v1: [{ id: '10', title: 'Prova final', type: 'prova', date: '2026-11-10', time: '' }],
  habit_water_v1: { logs: [], streak: 3, bestStreak: 9, settings: { enabled: true } },
  habit_leitura_v1: { logs: [], streak: 1, bestStreak: 2, settings: { enabled: true } },
  biblioteca_v1: { books: [{ id: '11', title: 'Duna', totalPages: 600, pagesRead: 100, status: 'reading' }] },
  biblioteca_resenhas_v1: { reviews: [{ id: '12', bookId: '11', text: 'Ótimo', page: null, createdAt: '2026-10-02T10:00:00.000Z' }] },
  musculacao_fichas_v1: { plans: [] },
  musculacao_sessoes_v1: { sessions: [] },
  theme: 'light',
};

const nav = (page, view) => page.click(`#sidebar .nav-item[data-view="${view}"]`);

/** Único ponto que sabe como chegar às Anotações. */
async function openNotes(page) {
  await nav(page, 'anotacoes');
  await page.waitForSelector('#notes-card #diary-input');
}

const notesOnDisk = page => readLs(page, 'diary_v1');
const noteTexts = page => page.locator('#notes-card .diary-entry-text').allTextContents();

await test('Anotações: criar, editar, excluir e continuar salvo depois de recarregar', async () => {
  const { ctx, page, errors } = await open({ storage: { sched_v2: legacyState() } });
  await openNotes(page);

  await page.fill('#diary-input', 'primeira');
  await page.click('.diary-add-btn');
  await page.fill('#diary-input', 'segunda');
  await page.press('#diary-input', 'Control+Enter');
  assert.deepEqual(await noteTexts(page), ['segunda', 'primeira'], 'a mais recente aparece primeiro');

  await page.locator('#notes-card .diary-entry', { hasText: 'primeira' }).locator('button[title="Editar"]').click();
  await page.fill('.diary-edit-textarea', 'primeira editada');
  await page.click('.diary-edit-actions .btn-primary');
  await page.locator('#notes-card .diary-entry', { hasText: 'segunda' }).locator('button[title="Excluir"]').click();
  assert.deepEqual(await noteTexts(page), ['primeira editada']);

  await page.reload();
  await waitForApp(page, 'ready');
  await openNotes(page);
  assert.deepEqual(await noteTexts(page), ['primeira editada']);
  assert.deepEqual((await notesOnDisk(page)).map(n => n.text), ['primeira editada']);
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('Anotações: as que já estavam salvas aparecem e não são reescritas ao abrir', async () => {
  const { ctx, page, errors } = await open({ storage: { sched_v2: legacyState(), diary_v1: PRESERVED_KEYS.diary_v1 } });
  await openNotes(page);
  assert.deepEqual(await noteTexts(page), ['minha anotação antiga']);
  assert.deepEqual(await notesOnDisk(page), PRESERVED_KEYS.diary_v1);
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('Anotações: abre pelo menu em perfil sem cronograma, com o nome novo', async () => {
  const { ctx, page, errors } = await open({ storage: { sched_v2: { player: PLAYER } } });
  assert.equal((await page.textContent('#sidebar .nav-item[data-view="anotacoes"]')).trim(), '📝 Anotações');
  await openNotes(page);
  assert.equal(await page.isVisible('#notes-view'), true);
  assert.equal(await page.getAttribute('#sidebar .nav-item[data-view="anotacoes"]', 'aria-current'), 'page');
  assert.equal((await page.textContent('#notes-view h2')).trim(), '📝 Anotações');
  assert.equal(await page.locator('body', { hasText: 'Diário de Estudos' }).count(), 0, 'nome antigo na tela');

  await page.fill('#diary-input', 'sem cronograma');
  await page.click('.diary-add-btn');
  await nav(page, 'dashboard');
  assert.equal(await page.isVisible('#notes-view'), false, 'tela continua aberta em outra página');
  assert.deepEqual((await notesOnDisk(page)).map(n => n.text), ['sem cronograma']);
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('Anotações: no celular a tela cabe na largura e o item do menu é alcançável', async () => {
  const { ctx, page, errors } = await open({ viewport: { width: 390, height: 800 }, storage: { sched_v2: { player: PLAYER }, diary_v1: PRESERVED_KEYS.diary_v1 } });
  await page.click('#menu-toggle');
  await openNotes(page);
  assert.deepEqual(await noteTexts(page), ['minha anotação antiga']);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'rolagem horizontal');
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('dados antigos: gravar e recarregar mantém jogador e todos os campos acadêmicos', async () => {
  const { ctx, page, errors } = await open({ storage: { sched_v2: legacyState() } });
  await nav(page, 'perfil');
  await page.click('#perfil-content button:has-text("Trocar classe")');
  await page.click('.class-option:has-text("Guerreiro")');
  await page.reload();
  await waitForApp(page, 'ready');

  const saved = await readLs(page, 'sched_v2');
  assert.deepEqual(saved.player, { ...PLAYER, playerClass: 'guerreiro' }, 'só a classe mudou');
  for (const [field, value] of Object.entries(LEGACY_FIELDS)) {
    assert.deepEqual(saved[field], value, `campo antigo alterado: ${field}`);
  }
  assert.deepEqual(saved.schedule, legacyState().schedule, 'cronograma antigo alterado');
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('XP: ganhar XP com hábito soma sobre o progresso antigo e não toca nos dados antigos', async () => {
  const { ctx, page, errors } = await open({ storage: { sched_v2: legacyState() } });
  await page.locator('#inicio-water-card .wh-preset-btn').nth(2).click();   // +1000 ml = 4 pacotes de 5 XP
  await page.reload();
  await waitForApp(page, 'ready');

  const saved = await readLs(page, 'sched_v2');
  assert.deepEqual(saved.player, { ...PLAYER, xp: 62 });
  assert.deepEqual(saved.xpAwarded, LEGACY_FIELDS.xpAwarded);
  assert.deepEqual(saved.subjectNotes, LEGACY_FIELDS.subjectNotes);
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('navegar por todas as telas não altera nenhuma chave das funcionalidades que ficam', async () => {
  const storage = { sched_v2: legacyState(), ...PRESERVED_KEYS };
  const { ctx, page, errors } = await open({ storage });
  const keys = Object.keys(PRESERVED_KEYS);
  const raw = () => page.evaluate(ks => Object.fromEntries(ks.map(k => [k, localStorage.getItem(k)])), keys);
  const before = await raw();

  for (const view of ['calendario', 'missoes', 'saude', 'biblioteca', 'treino', 'perfil', 'config', 'dashboard']) {
    await nav(page, view);
    await page.waitForTimeout(50);
  }
  await page.reload();
  await waitForApp(page, 'ready');

  assert.deepEqual(await raw(), before);
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('Configurações: tema e os 4 hábitos ativos funcionam e continuam salvos', async () => {
  const { ctx, page, errors } = await open({ storage: { sched_v2: { player: PLAYER }, theme: 'dark' } });
  await nav(page, 'config');
  await page.check('input[name="cfg-theme"][value="light"]');
  assert.equal(await page.getAttribute('html', 'data-theme'), 'light');

  for (const id of ['water', 'leitura', 'academia', 'creatina']) {
    await page.uncheck(`#cfg-${id}-enabled`);
  }
  await page.reload();
  await waitForApp(page, 'ready');
  assert.equal(await page.getAttribute('html', 'data-theme'), 'light', 'tema não persistiu');

  await nav(page, 'config');
  assert.equal(await page.isChecked('input[name="cfg-theme"][value="light"]'), true, 'radio fora de sincronia');
  for (const id of ['water', 'leitura', 'academia', 'creatina']) {
    assert.equal(await page.isChecked(`#cfg-${id}-enabled`), false, `hábito ${id} não persistiu`);
  }
  await page.check('#cfg-water-enabled');
  await nav(page, 'dashboard');
  assert.equal(await page.isVisible('#inicio-water-card'), true, 'água religada não voltou ao Início');
  assert.equal(await page.isVisible('#inicio-leitura-card'), false, 'leitura desligada continua no Início');
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('Água: lançar no Início e na Saúde atualiza a tela atual, a outra e as Missões', async () => {
  const { ctx, page, errors } = await open({ storage: { sched_v2: { player: PLAYER } } });
  const pending = sel => page.locator(`${sel} .wh-goal-pending`).textContent();

  await page.locator('#inicio-water-card .wh-preset-btn').nth(2).click();   // +1000
  assert.match(await pending('#inicio-water-card'), /faltam 1\.000 ml/);

  await nav(page, 'saude');
  assert.match(await pending('#saude-water-card'), /faltam 1\.000 ml/);
  await page.locator('#saude-water-card .wh-preset-btn').nth(1).click();    // +500
  assert.match(await pending('#saude-water-card'), /faltam 500 ml/);

  await nav(page, 'missoes');
  const mission = page.locator('.msn-card', { hasText: 'Água' });
  assert.match(await mission.locator('.msn-card-prog').textContent(), /1\.500 \/ 2\.000/);

  await nav(page, 'dashboard');
  assert.match(await pending('#inicio-water-card'), /faltam 500 ml/);
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('Saúde: concluir Academia atualiza o cartão, o XP e as Missões', async () => {
  const { ctx, page, errors } = await open({ storage: { sched_v2: { player: PLAYER } } });
  await nav(page, 'treino');
  await page.click('#treino-academia-card .wh-claim-btn');
  await page.waitForSelector('#treino-academia-card .wh-goal-met');
  assert.equal(await page.locator('#treino-academia-card .wh-claim-btn').count(), 0, 'botão continua no cartão');
  assert.ok((await readLs(page, 'sched_v2')).player.xp > PLAYER.xp, 'XP não foi concedido');

  await nav(page, 'missoes');
  assert.equal(await page.locator('.msn-card--done', { hasText: 'Academia' }).count(), 1);
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('Missões: resgatar a Água atualiza a missão e o cartão do Início', async () => {
  const { ctx, page, errors } = await open({ storage: { sched_v2: { player: PLAYER } } });
  await page.locator('#inicio-water-card .wh-preset-btn').nth(2).click();
  await page.locator('#inicio-water-card .wh-preset-btn').nth(2).click();   // 2000 ml: meta batida

  await nav(page, 'missoes');
  const mission = page.locator('.msn-card', { hasText: 'Água' });
  await mission.locator('.msn-claim-btn').click();
  await page.waitForSelector('.msn-card--done');
  assert.equal(await mission.locator('.msn-claim-btn').count(), 0, 'resgate continua disponível');

  await nav(page, 'dashboard');
  assert.match(await page.textContent('#inicio-water-card .wh-goal-met'), /Missão concluída hoje/);
  assert.deepEqual(errors, []);
  await ctx.close();
});

for (const [where, view, card] of [['Início', 'dashboard', '#inicio-water-card'], ['Saúde', 'saude', '#saude-water-card']]) {
  await test(`Água na tela ${where}: meta, lançamento e remoção funcionam no cartão`, async () => {
    const { ctx, page, errors } = await open({ storage: { sched_v2: { player: PLAYER } } });
    await nav(page, view);
    await page.click(`${card} .tool-card-head-btn`);
    await page.fill(`${card}-goal`, '3000');
    await page.click(`${card} button[onclick="waterSaveSettings()"]`);
    assert.match(await page.textContent(`${card} .wh-goal-pending`), /faltam 3\.000 ml/);

    await page.locator(`${card} .wh-preset-btn`).first().click();   // +250
    assert.match(await page.textContent(`${card} .wh-goal-pending`), /faltam 2\.750 ml/);

    await page.click(`${card} .wh-log-del`);
    assert.match(await page.textContent(`${card} .wh-goal-pending`), /faltam 3\.000 ml/);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
}

await test('Água no Início: lançamento manual pelo campo de valor', async () => {
  const { ctx, page, errors } = await open({ storage: { sched_v2: { player: PLAYER } } });
  await page.fill('#inicio-water-card .wh-custom-input', '300');
  await page.click('#inicio-water-card .wh-custom-btn');
  assert.match(await page.textContent('#inicio-water-card .wh-goal-pending'), /faltam 1\.700 ml/);
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('Biblioteca: lançar páginas aparece no cartão de Leitura do Início e nas Missões', async () => {
  const { ctx, page, errors } = await open({ storage: { sched_v2: { player: PLAYER }, biblioteca_v1: PRESERVED_KEYS.biblioteca_v1 } });
  assert.match(await page.textContent('#inicio-leitura-card .leit-book-prog'), /100\/600/);

  await nav(page, 'biblioteca');
  await page.click('.bib-shelf-card:has-text("Duna")');
  await page.fill('#bib-pages-11', '15');
  await page.click('#bib-pages-11 ~ button:has-text("Adicionar")');

  await nav(page, 'dashboard');
  assert.match(await page.textContent('#inicio-leitura-card .leit-book-prog'), /115\/600/);
  assert.match(await page.textContent('#inicio-leitura-card .wh-goal-pending'), /faltam 5 pág/);
  await nav(page, 'missoes');
  assert.match(await page.locator('.msn-card', { hasText: 'Leitura' }).locator('.msn-card-prog').textContent(), /15 \/ 20/);
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('Leitura: lançar no Início atualiza o cartão e as Missões', async () => {
  const { ctx, page, errors } = await open({ storage: { sched_v2: { player: PLAYER }, biblioteca_v1: PRESERVED_KEYS.biblioteca_v1 } });
  await page.locator('#inicio-leitura-card .wh-preset-btn').nth(1).click();   // +10
  assert.match(await page.locator('#inicio-leitura-card .wh-goal-pending').textContent(), /faltam 10 pág/);

  await nav(page, 'missoes');
  const mission = page.locator('.msn-card', { hasText: 'Leitura' });
  assert.match(await mission.locator('.msn-card-prog').textContent(), /10 \/ 20/);
  assert.deepEqual(errors, []);
  await ctx.close();
});
