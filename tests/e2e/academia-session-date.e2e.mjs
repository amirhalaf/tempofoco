// Etapa 2b (contas e sincronização) — a Academia é creditada no dia da sessão
// de treino, não no dia em que a recompensa foi processada (AUD-17).
// Antes: a recuperação no boot (sessão finalizada cuja sincronização com o
// hábito falhou) creditava tudo em "hoje" — o dia do treino ficava sem
// registro, hoje aparecia concluído sem treino (bloqueando o resgate de hoje)
// e a ofensiva via um buraco no dia real.
import assert from 'node:assert/strict';
import { open, openMusculacao, readLs, test, totalXp, waitForApp } from './harness.mjs';

const CLOCK = '2026-11-16T10:00:00-03:00';   // hoje = 16/11
const PLAYER = { name: 'Ana', playerClass: 'mago', level: 1, xp: 0, hasChosenClass: true };
const iso = (d, h = '20') => `${d}T${h}:00:00.000Z`;

/** Sessão finalizada cuja recompensa da Academia ficou pendente. */
const pending = (id, date) => ({
  id, planId: null, planName: 'Treino livre', date, startedAt: iso(date), finishedAt: iso(date, '21'), status: 'finalizado',
  entries: [], notes: '', academiaHabitClaimed: false, createdAt: iso(date), updatedAt: iso(date, '21'),
});
const academia = (completedDates, extra = {}) => ({
  logs: completedDates.map((d, i) => ({ id: `l${i}`, date: d, amount: 1, createdAt: iso(d), sourceBookId: null })),
  streak: extra.streak ?? 0, bestStreak: extra.bestStreak ?? 0,
  lastCompletedDate: completedDates.at(-1) ?? null, claimedDate: completedDates.at(-1) ?? null,
  completedDates, progressCheckpointDate: null, progressCheckpoint: 0,
});

async function boot(storage, clock = CLOCK) {
  const o = await open({ storage: { sched_v2: { player: PLAYER }, ...storage }, clock });
  o.page.setDefaultTimeout(5000);
  o.habit = () => readLs(o.page, 'habit_academia_v1');
  o.xp = async () => totalXp((await readLs(o.page, 'sched_v2')).player);
  o.sessions = async () => (await readLs(o.page, 'musculacao_sessoes_v1')).sessions;
  return o;
}
const logDates = h => h.logs.map(l => l.date).sort();
const nav = (page, view) => page.click(`#sidebar .nav-item[data-view="${view}"]`);

await test('recuperação: treino de ontem é creditado ontem, não hoje', async () => {
  const o = await boot({ musculacao_sessoes_v1: { sessions: [pending('s1', '2026-11-15')] } });
  const h = await o.habit();
  assert.deepEqual(h.completedDates, ['2026-11-15'], 'dia concluído');
  assert.deepEqual(logDates(h), ['2026-11-15'], 'lançamento no dia do treino');
  assert.notEqual(h.claimedDate, '2026-11-16', 'hoje não pode constar como resgatado');
  assert.ok(await o.xp() > 0, 'XP da missão concedido');
  assert.equal((await o.sessions())[0].academiaHabitClaimed, true, 'sessão sincronizada');
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('recuperação: hoje continua livre — a Academia de hoje ainda pode ser concluída na Saúde', async () => {
  const o = await boot({ musculacao_sessoes_v1: { sessions: [pending('s1', '2026-11-15')] } });
  await nav(o.page, 'treino');
  await o.page.click('#treino-academia-card .wh-claim-btn');
  await o.page.waitForSelector('#treino-academia-card .wh-goal-met');
  const h = await o.habit();
  assert.deepEqual(h.completedDates, ['2026-11-15', '2026-11-16']);
  assert.equal(h.streak, 2, 'ontem + hoje = ofensiva 2');
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('recuperação: o dia do treino fecha o buraco da ofensiva (13, 14 + treino de 15 → 3)', async () => {
  const o = await boot({
    habit_academia_v1: academia(['2026-11-13', '2026-11-14'], { streak: 2, bestStreak: 2 }),
    musculacao_sessoes_v1: { sessions: [pending('s1', '2026-11-15')] },
  });
  const h = await o.habit();
  assert.deepEqual(h.completedDates, ['2026-11-13', '2026-11-14', '2026-11-15']);
  assert.equal(h.lastCompletedDate, '2026-11-15');
  assert.equal(h.streak, 3);
  assert.equal(h.bestStreak, 3);
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('recuperação: recarregar não credita de novo nem duplica lançamento', async () => {
  const o = await boot({ musculacao_sessoes_v1: { sessions: [pending('s1', '2026-11-15')] } });
  const habit1 = await o.habit(); const xp1 = await o.xp();
  await o.page.reload(); await waitForApp(o.page, 'ready');
  assert.deepEqual(await o.habit(), habit1);
  assert.equal(await o.xp(), xp1);
  await o.ctx.close();
});

await test('recuperação: dia do treino já concluído por outra via → sincroniza sem XP nem lançamento novo', async () => {
  const o = await boot({
    habit_academia_v1: academia(['2026-11-15'], { streak: 1, bestStreak: 1 }),
    musculacao_sessoes_v1: { sessions: [pending('s1', '2026-11-15')] },
  });
  const h = await o.habit();
  assert.deepEqual(h.completedDates, ['2026-11-15']);
  assert.equal(h.logs.length, 1, 'nenhum lançamento novo');
  assert.equal(await o.xp(), 0, 'nenhum XP');
  assert.equal((await o.sessions())[0].academiaHabitClaimed, true);
  await o.ctx.close();
});

await test('recuperação: sessões pendentes em dias diferentes creditam cada uma no seu dia; duas no mesmo dia, uma vez só', async () => {
  const o = await boot({ musculacao_sessoes_v1: { sessions: [pending('s1', '2026-11-13'), pending('s2', '2026-11-15'), pending('s3', '2026-11-15')] } });
  const h = await o.habit();
  assert.deepEqual(h.completedDates, ['2026-11-13', '2026-11-15']);
  assert.deepEqual(logDates(h), ['2026-11-13', '2026-11-15']);
  assert.ok((await o.sessions()).every(s => s.academiaHabitClaimed), 'as três sincronizadas');
  await o.ctx.close();
});

await test('finalizar um treino hoje continua creditando hoje (comportamento de sempre)', async () => {
  const o = await boot({});
  await openMusculacao(o.page);
  await o.page.click(`[onclick="mscSetTab('treino')"]`);
  await o.page.click('[onclick^="mscStartAdhocSession"]');
  await o.page.click('[onclick^="mscFinishSession"]');
  const h = await o.habit();
  assert.deepEqual(h.completedDates, ['2026-11-16']);
  assert.equal(h.claimedDate, '2026-11-16');
  assert.ok(await o.xp() > 0);
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('treino começado ontem e finalizado hoje (virou a meia-noite) conta para o dia em que começou', async () => {
  const active = { ...pending('s1', '2026-11-15'), status: 'em_andamento', finishedAt: null, startedAt: '2026-11-16T02:40:00.000Z' };
  const o = await boot({ musculacao_sessoes_v1: { sessions: [active] } }, '2026-11-16T00:20:00-03:00');
  await openMusculacao(o.page);
  await o.page.click(`[onclick="mscSetTab('treino')"]`);
  await o.page.click('[onclick^="mscFinishSession"]');
  const h = await o.habit();
  assert.deepEqual(h.completedDates, ['2026-11-15']);
  assert.equal((await o.sessions())[0].academiaHabitClaimed, true);
  await o.ctx.close();
});

await test('data da sessão inválida ou no futuro: credita hoje, como antes', async () => {
  const o = await boot({ musculacao_sessoes_v1: { sessions: [pending('s1', 'xx'), pending('s2', '2026-12-01')] } });
  const h = await o.habit();
  assert.deepEqual(h.completedDates, ['2026-11-16']);
  assert.ok((await o.sessions()).every(s => s.academiaHabitClaimed));
  await o.ctx.close();
});
