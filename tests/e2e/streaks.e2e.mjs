// Etapa 6 (contas e sincronização) — a ofensiva vem dos dias concluídos
// (`completedDates`), com a ofensiva e o recorde gravados como piso histórico
// (D4). Datas de calendário: virada de mês/ano e horário de verão não pulam
// nem repetem dia; datas futuras nunca contam; nada é gravado na leitura.
import assert from 'node:assert/strict';
import { open, readLs, test, waitForApp } from './harness.mjs';

const PLAYER = { name: 'Ana', playerClass: 'mago', level: 1, xp: 0, hasChosenClass: true };
const iso = (d, h = '15') => `${d}T${h}:00:00.000Z`;
const nav = (page, view) => page.click(`#sidebar .nav-item[data-view="${view}"]`);

/** Dados de um hábito com os dias concluídos dados (logs de 1 unidade em cada). */
const habit = (completedDates, extra = {}) => ({
  logs: completedDates.map((d, i) => ({ id: `l${i}`, date: d, amount: 1, createdAt: iso(d), sourceBookId: null })),
  streak: 0, bestStreak: 0,
  lastCompletedDate: completedDates.at(-1) ?? null, claimedDate: completedDates.at(-1) ?? null,
  completedDates, progressCheckpointDate: null, progressCheckpoint: 0,
  settings: { enabled: true },
  ...extra,
});

async function boot(storage, clock, opts = {}) {
  const o = await open({ storage: { sched_v2: { player: PLAYER }, ...storage }, clock, ...opts });
  o.page.setDefaultTimeout(5000);
  return o;
}
/** Ofensivas do Perfil: { Água: { streak, best }, ... } */
async function perfil(page) {
  await nav(page, 'perfil');
  return page.$$eval('#perfil-view .card', (cards) => {
    const card = cards.find(c => c.textContent.includes('Ofensivas'));
    return Object.fromEntries(Array.from(card.querySelectorAll(':scope > div:last-child > div'), (cell) => {
      const [top, label, best] = cell.children;
      return [label.textContent.split(' — ')[0], { streak: Number(top.textContent.trim().split(' ').pop()), best: Number(best.textContent.match(/\d+/)[0]) }];
    }));
  });
}
const snapshot = page => page.evaluate(() => Object.fromEntries(Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter(k => k !== 'tf_owner').map(k => [k, localStorage.getItem(k)])));

await test('virada de mês e de ano: 29/12 a 01/01 contínuos contam 4; abrir o app não grava nada', async () => {
  const dates = ['2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01'];
  const o = await boot({ habit_water_v1: habit(dates, { streak: 4, bestStreak: 4 }) }, '2027-01-02T09:00:00-03:00');
  const before = await snapshot(o.page);
  const s = await perfil(o.page);
  assert.deepEqual(s['Água'], { streak: 4, best: 4 });
  assert.deepEqual(await snapshot(o.page), before, 'ler a ofensiva não grava');
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('dia ausente quebra a sequência; registros repetidos não inflam', async () => {
  const o = await boot({
    habit_water_v1:   habit(['2026-11-10', '2026-11-11', '2026-11-13', '2026-11-14', '2026-11-15'], { streak: 3, bestStreak: 2 }),
    habit_leitura_v1: habit(['2026-11-14', '2026-11-15', '2026-11-15', '2026-11-14'], { streak: 2, bestStreak: 2 }),
  }, '2026-11-16T10:00:00-03:00');
  const s = await perfil(o.page);
  assert.deepEqual(s['Água'], { streak: 3, best: 3 }, '13, 14, 15 seguidos; 12 faltou');
  assert.deepEqual(s['Leitura'], { streak: 2, best: 2 });
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('datas futuras não contam; histórico antigo sem os dias registrados mantém ofensiva e recorde gravados', async () => {
  const o = await boot({
    habit_water_v1:    habit(['2026-11-15', '2026-11-18', '2026-11-19'], { lastCompletedDate: '2026-11-15', claimedDate: '2026-11-15' }),
    habit_leitura_v1:  habit(['2026-11-14', '2026-11-15'], { streak: 12, bestStreak: 40 }),
    habit_academia_v1: habit(['2026-11-01'], { streak: 9, bestStreak: 15 }),
  }, '2026-11-16T10:00:00-03:00');
  const s = await perfil(o.page);
  assert.deepEqual(s['Água'], { streak: 1, best: 1 }, 'só o 15 tem evidência');
  assert.deepEqual(s['Leitura'], { streak: 12, best: 40 }, 'piso histórico');
  assert.deepEqual(s['Academia'], { streak: 0, best: 15 }, 'vencida zera, o recorde fica');
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

for (const [tz, clock, dates, note] of [
  ['America/New_York', '2026-03-09T09:00:00-04:00', ['2026-03-06', '2026-03-07', '2026-03-08'], 'dia de 23h (08/03)'],
  ['America/New_York', '2026-11-02T09:00:00-05:00', ['2026-10-30', '2026-10-31', '2026-11-01'], 'dia de 25h (01/11)'],
  ['America/Havana',   '2026-03-09T09:00:00-04:00', ['2026-03-06', '2026-03-07', '2026-03-08'], 'meia-noite que não existe'],
  ['Asia/Tokyo',       '2026-11-16T08:00:00+09:00', ['2026-11-13', '2026-11-14', '2026-11-15'], 'fuso adiantado'],
  ['Pacific/Honolulu', '2026-11-16T08:00:00-10:00', ['2026-11-13', '2026-11-14', '2026-11-15'], 'fuso atrasado'],
]) {
  await test(`fuso ${tz} (${note}): 3 dias seguidos até ontem contam 3, e o resgate de hoje leva a 4`, async () => {
    const o = await boot({ habit_creatina_v1: habit(dates, { streak: 3, bestStreak: 3 }) }, clock, { timezoneId: tz });
    assert.deepEqual((await perfil(o.page))['Creatina'], { streak: 3, best: 3 });
    await nav(o.page, 'saude');
    await o.page.click('#saude-creatina-card .wh-claim-btn');
    const h = await readLs(o.page, 'habit_creatina_v1');
    const today = clock.slice(0, 10);
    assert.equal(h.completedDates.at(-1), today, 'o dia local do aparelho');
    assert.equal(h.streak, 4);
    assert.deepEqual((await perfil(o.page))['Creatina'], { streak: 4, best: 4 });
    assert.deepEqual(o.errors, []);
    await o.ctx.close();
  });
}

await test('os quatro hábitos: resgate de hoje soma 1 à ofensiva derivada de cada um', async () => {
  const yd = ['2026-11-13', '2026-11-14', '2026-11-15'];
  const o = await boot({
    habit_water_v1:    habit(yd, { streak: 3, bestStreak: 3, settings: { enabled: true, goalAmount: 250 } }),
    habit_leitura_v1:  habit(yd, { streak: 3, bestStreak: 3, settings: { enabled: true, goalAmount: 1 } }),
    habit_academia_v1: habit(yd, { streak: 3, bestStreak: 3 }),
    habit_creatina_v1: habit(yd, { streak: 3, bestStreak: 3 }),
    biblioteca_v1:     { books: [{ id: 'b1', title: 'Livro', totalPages: 300, pagesRead: 0, status: 'reading' }] },
  }, '2026-11-16T10:00:00-03:00');
  const { page } = o;
  for (const id of ['water', 'leitura']) {                   // Início: lança (meta baixa) e resgata
    await page.locator(`#inicio-${id}-card .wh-preset-btn`).first().click();
    await page.click(`#inicio-${id}-card .wh-claim-btn`);
  }
  for (const [view, id] of [['treino', 'academia'], ['saude', 'creatina']]) {
    await nav(page, view);
    await page.click(`#${view}-${id}-card .wh-claim-btn`);
  }
  const s = await perfil(page);
  for (const label of ['Água', 'Leitura', 'Academia', 'Creatina']) assert.deepEqual(s[label], { streak: 4, best: 4 }, label);
  await page.reload(); await waitForApp(page, 'ready');
  const again = await perfil(page);
  for (const label of ['Água', 'Leitura', 'Academia', 'Creatina']) assert.deepEqual(again[label], { streak: 4, best: 4 }, `${label} depois de recarregar`);
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('Academia recuperada pela data da sessão: o treino de ontem fecha a sequência derivada (13, 14 + 15 → 3)', async () => {
  const session = {
    id: 's1', planId: null, planName: 'Treino livre', date: '2026-11-15', startedAt: iso('2026-11-15', '20'), finishedAt: iso('2026-11-15', '21'),
    status: 'finalizado', entries: [], notes: '', academiaHabitClaimed: false, createdAt: iso('2026-11-15', '20'), updatedAt: iso('2026-11-15', '21'),
  };
  const o = await boot({
    habit_academia_v1: habit(['2026-11-13', '2026-11-14'], { streak: 0, bestStreak: 2 }),
    musculacao_sessoes_v1: { sessions: [session] },
  }, '2026-11-16T10:00:00-03:00');
  const h = await readLs(o.page, 'habit_academia_v1');
  assert.deepEqual(h.completedDates, ['2026-11-13', '2026-11-14', '2026-11-15']);
  assert.deepEqual((await perfil(o.page))['Academia'], { streak: 3, best: 3 });
  assert.equal(h.streak, 3, 'gravado = derivado');
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});
