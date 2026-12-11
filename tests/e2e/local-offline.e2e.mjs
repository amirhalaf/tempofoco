// Etapa 0 (contas e sincronização) — o modo local não depende de rede.
// Sem conta, o app não pode chamar nenhum servidor: tudo vem do próprio
// site e do localStorage. E, sem conexão nenhuma depois de carregado, cada
// funcionalidade continua gravando normalmente.
import assert from 'node:assert/strict';
import { open, openMusculacao, readLs, test } from './harness.mjs';
import { CLOCK, fullProfile } from './fixtures/profiles.mjs';

const nav = (page, view) => page.click(`#sidebar .nav-item[data-view="${view}"]`);
const ALL_VIEWS = ['calendario', 'missoes', 'saude', 'biblioteca', 'treino', 'perfil', 'anotacoes', 'config', 'dashboard'];

await test('abrir e navegar por todas as telas não faz nenhuma requisição externa', async () => {
  const { ctx, page, errors, externalRequests, requests } = await open({ storage: fullProfile(), clock: CLOCK });
  for (const view of ALL_VIEWS) { await nav(page, view); await page.waitForTimeout(30); }
  await page.waitForLoadState('networkidle');
  assert.deepEqual(externalRequests(), []);
  assert.ok(requests.length > 0, 'o contador de requisições não registrou nada');
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('a única saída externa possível é a capa de livro informada pelo próprio usuário', async () => {
  const COVER = 'https://capas.example.test/duna.jpg';
  const storage = fullProfile();
  storage.biblioteca_v1.books[0].coverUrl = COVER;
  const { ctx, page, externalRequests } = await open({ storage, clock: CLOCK });
  await ctx.route('https://capas.example.test/**', r => r.abort());   // nunca sai de fato
  await nav(page, 'biblioteca');
  await page.waitForTimeout(200);
  assert.deepEqual([...new Set(externalRequests())], [COVER]);
  await ctx.close();
});

await test('sem conexão depois de carregar: hábitos, livros, treino, calendário e anotações continuam gravando', async () => {
  const { ctx, page, errors, externalRequests } = await open({ storage: fullProfile(), clock: CLOCK });
  await ctx.setOffline(true);

  // Água (Início)
  await page.locator('#inicio-water-card .wh-preset-btn').first().click();
  // Academia (Saúde)
  await nav(page, 'treino');
  await page.click('#treino-academia-card .wh-claim-btn');
  await page.waitForSelector('#treino-academia-card .wh-goal-met');
  // Biblioteca: páginas no livro em leitura
  await nav(page, 'biblioteca');
  await page.click('.bib-shelf-card:has-text("Duna")');
  await page.fill('#bib-pages-30', '10');
  await page.click('#bib-pages-30 ~ button:has-text("Adicionar")');
  await page.click('[onclick^="bibCloseDetail"]');
  // Musculação: treino livre com uma série
  await openMusculacao(page);
  await page.click(`[onclick="mscSetTab('treino')"]`);
  await page.click('[onclick^="mscStartSessionFromPlan"]');
  await page.locator('[onclick^="mscAddSet"]').first().click();
  // Calendário: evento novo hoje
  await nav(page, 'calendario');
  await page.click('.calv-cell--today');
  await page.click('[onclick^="calVOpenAdd"]');
  await page.fill('#calv-f-title', 'Evento offline');
  await page.click('[onclick^="calVSaveForm"]');
  // Anotações
  await nav(page, 'anotacoes');
  await page.fill('#diary-input', 'escrita sem internet');
  await page.click('.diary-add-btn');

  const water = await readLs(page, 'habit_water_v1');
  assert.equal(water.logs.length, 4, 'lançamento de água');
  assert.equal((await readLs(page, 'habit_academia_v1')).claimedDate, '2026-11-16', 'resgate da Academia');
  assert.equal((await readLs(page, 'biblioteca_v1')).books[0].pagesRead, 255, 'páginas do livro');
  const leitura = await readLs(page, 'habit_leitura_v1');
  assert.equal(leitura.logs.at(-1).sourceBookId, '30', 'páginas entram no hábito Leitura');
  const sessions = (await readLs(page, 'musculacao_sessoes_v1')).sessions;
  assert.equal(sessions.filter(s => s.status === 'em_andamento').length, 1, 'treino iniciado');
  assert.ok((await readLs(page, 'calendar_v1')).some(e => e.title === 'Evento offline'), 'evento');
  assert.equal((await readLs(page, 'diary_v1')).at(-1).text, 'escrita sem internet', 'anotação');
  assert.ok((await readLs(page, 'sched_v2')).player.xp !== 340, 'XP concedido offline');
  assert.deepEqual(externalRequests(), []);
  assert.deepEqual(errors, []);
  await ctx.close();
});
