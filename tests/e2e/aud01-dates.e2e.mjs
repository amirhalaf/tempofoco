// AUD-01 — datas gravadas em UTC em vez da data local do aparelho.
import assert from 'node:assert/strict';
import { open, readLs, test, totalXp } from './harness.mjs';

const PLAYER = { sched_v2: { player: { name: 'Ana', playerClass: 'mago', level: 1, xp: 0, hasChosenClass: true } } };

async function addWaterFromHome(page, ml) {
  // presets da Água: [250, 500, 1000] — o de 1000 aparece como "+1L"
  await page.locator('#inicio-water-card .wh-preset-btn').nth([250, 500, 1000].indexOf(ml)).click();
}

await test('São Paulo 22:30: água lançada à noite fica no dia local (24/10)', async () => {
  const { ctx, page, errors } = await open({ storage: PLAYER, timezoneId: 'America/Sao_Paulo', clock: '2026-10-24T22:30:00-03:00' });
  await addWaterFromHome(page, 250);
  const w = await readLs(page, 'habit_water_v1');
  assert.equal(w.logs[0].date, '2026-10-24');
  assert.match(await page.textContent('#inicio-water-card'), /250/);
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('Tóquio 08:00: água lançada de manhã fica no dia local (24/10)', async () => {
  const { ctx, page, errors } = await open({ storage: PLAYER, timezoneId: 'Asia/Tokyo', clock: '2026-10-24T08:00:00+09:00' });
  await addWaterFromHome(page, 250);
  const w = await readLs(page, 'habit_water_v1');
  assert.equal(w.logs[0].date, '2026-10-24');
  assert.match(await page.textContent('#inicio-water-card'), /250/);
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('São Paulo: meta batida às 22:30 conta no dia e não é resgatável de novo às 23:30', async () => {
  const { ctx, page } = await open({ storage: PLAYER, timezoneId: 'America/Sao_Paulo', clock: '2026-10-24T20:00:00-03:00' });
  await addWaterFromHome(page, 1000);
  await page.clock.setFixedTime(new Date('2026-10-24T22:30:00-03:00'));
  await addWaterFromHome(page, 1000);
  await page.click('#inicio-water-card .wh-claim-btn', { timeout: 3000 });
  const xp1 = totalXp((await readLs(page, 'sched_v2')).player);
  await page.clock.setFixedTime(new Date('2026-10-24T23:30:00-03:00'));
  await addWaterFromHome(page, 250);
  assert.equal(await page.locator('#inicio-water-card .wh-claim-btn').count(), 0);
  const w = await readLs(page, 'habit_water_v1');
  assert.deepEqual(w.completedDates, ['2026-10-24']);
  assert.equal(w.streak, 1);
  assert.equal(totalXp((await readLs(page, 'sched_v2')).player), xp1);
  await ctx.close();
});

// Dados gravados pelo código antigo às 22:30 de 24/10 em São Paulo (01:30Z de 25/10),
// mais um registro futuro SEM createdAt, que não tem evidência e deve ser preservado.
const LEGACY = {
  ...PLAYER,
  habit_water_v1: {
    logs: [
      { id: '900', date: '2026-10-24', amount: 1000, createdAt: '2026-10-24T18:00:00.000Z', sourceBookId: null },
      { id: '901', date: '2026-10-25', amount: 1000, createdAt: '2026-10-25T01:30:00.000Z', sourceBookId: null },
      { id: '902', date: '2026-10-30', amount: 1 },
    ],
    streak: 1, bestStreak: 1,
    lastCompletedDate: '2026-10-25', claimedDate: '2026-10-25', completedDates: ['2026-10-25'],
    progressCheckpointDate: '2026-10-25', progressCheckpoint: 4,
  },
};

await test('dados antigos: reparo com evidência, preserva o resto, não repaga XP e é idempotente', async () => {
  const { ctx, page, errors } = await open({ storage: LEGACY, timezoneId: 'America/Sao_Paulo', clock: '2026-10-24T23:00:00-03:00' });
  const xp0 = totalXp((await readLs(page, 'sched_v2')).player);
  // o card do Início já mostra o total do dia local (2000 ml) e a missão como concluída
  assert.match((await page.textContent('#inicio-water-card')).replace(/[\s.]/g, ''), /2000\/2000ml/);
  assert.equal(await page.locator('#inicio-water-card .wh-claim-btn').count(), 0);
  await addWaterFromHome(page, 250);            // 2250 ml: pacotes já no teto diário
  const w = await readLs(page, 'habit_water_v1');
  assert.deepEqual(w.logs.map(l => [l.id, l.date]), [['900', '2026-10-24'], ['901', '2026-10-24'], ['902', '2026-10-30'], [w.logs[3].id, '2026-10-24']]);
  assert.equal(w.claimedDate, '2026-10-24');
  assert.deepEqual(w.completedDates, ['2026-10-24']);
  assert.equal(totalXp((await readLs(page, 'sched_v2')).player), xp0, 'nenhum XP de progresso repago');

  await page.reload();
  await page.waitForFunction(() => typeof window.navTo === 'function');
  await page.click('#sidebar .nav-item[data-view="saude"]');
  const again = await readLs(page, 'habit_water_v1');
  assert.deepEqual(again, w, 'segunda carga não muda nada');
  assert.deepEqual(errors, []);
  await ctx.close();
});
