// F1 — Registro de séries com carga no treino.
// Antes: o campo de unidade vinha vazio, com "kg" só de exemplo; carga + reps
// era recusada ("Informe a unidade da carga") e a tela redesenhada apagava o
// que a pessoa tinha digitado. Agora a unidade vem preenchida de verdade e uma
// recusa por valor digitado mantém os campos.
import assert from 'node:assert/strict';
import { finishOnboarding, open, openMusculacao, readLs, test } from './harness.mjs';

const PLAN_LB = {
  musculacao_fichas_v1: {
    plans: [{
      id: 'p-lb', name: 'Ficha em libras',
      exercises: [{ exerciseId: 'seed-supino-reto', targetSets: 3, targetReps: 10, targetLoad: 90, targetLoadUnit: 'lb' }],
    }],
  },
};

async function startFreeWorkout(storage) {
  const o = await open({ storage: { theme: 'dark', ...storage } });
  const { page } = o;
  await finishOnboarding(page, { playerClass: 'guerreiro' });   // O2: primeiro acesso = onboarding
  await openMusculacao(page);
  await page.locator('#musculacao-content').getByRole('button', { name: /Treino$/ }).click();
  return o;
}

async function addCatalogExercise(page) {
  await page.getByRole('button', { name: /Treino livre/ }).click();
  await page.getByRole('button', { name: /Adicionar exercício fora do planejado/ }).click();
  await page.locator('#musculacao-content .msc-picker-item', { hasText: 'Supino reto' }).getByRole('button', { name: 'Selecionar' }).click();
}

const activeSets = async (page) => {
  const { sessions } = await readLs(page, 'musculacao_sessoes_v1');
  return sessions.find(s => s.status === 'em_andamento').entries[0].sets;
};

await test('carga e reps sem tocar na unidade: a série é gravada em kg e aparece na evolução', async () => {
  const { ctx, page, errors } = await startFreeWorkout();
  await addCatalogExercise(page);
  assert.equal(await page.inputValue('#msc-set-new-unit-0'), 'kg', 'unidade preenchida de verdade');
  await page.fill('#msc-set-new-load-0', '40');
  await page.fill('#msc-set-new-reps-0', '10');
  await page.getByRole('button', { name: '+ Série' }).click();
  const [set] = await activeSets(page);
  assert.equal(set.load, 40);
  assert.equal(set.loadUnit, 'kg');
  assert.equal(set.reps, 10);
  assert.equal(await page.inputValue('#msc-set-unit-0-0'), 'kg');
  assert.equal(await page.inputValue('#msc-set-new-load-0'), '', 'linha nova limpa depois de gravar');

  await page.getByRole('button', { name: /Finalizar treino/ }).click();
  await page.getByRole('button', { name: /Evolução/ }).click();
  await page.locator('#musculacao-content [onclick*="mscSelectProgressExercise"]', { hasText: 'Supino reto' }).click();
  assert.match(await page.locator('#musculacao-content').innerText(), /40\s*kg/, 'carga aparece na evolução');
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('recusa por valor digitado mantém os campos; corrigir e gravar funciona', async () => {
  const { ctx, page, errors } = await startFreeWorkout();
  await addCatalogExercise(page);
  // unidade apagada com carga → recusa, campos intactos
  await page.fill('#msc-set-new-load-0', '42.5');
  await page.fill('#msc-set-new-unit-0', '');
  await page.fill('#msc-set-new-reps-0', '8');
  await page.getByRole('button', { name: '+ Série' }).click();
  await page.locator('.toast', { hasText: 'Informe a unidade da carga' }).waitFor();
  assert.equal(await page.inputValue('#msc-set-new-load-0'), '42.5');
  assert.equal(await page.inputValue('#msc-set-new-reps-0'), '8');
  // reps vazias → recusa, carga continua
  await page.fill('#msc-set-new-unit-0', 'kg');
  await page.fill('#msc-set-new-reps-0', '');
  await page.getByRole('button', { name: '+ Série' }).click();
  await page.locator('.toast', { hasText: 'Repetições' }).waitFor();
  assert.equal(await page.inputValue('#msc-set-new-load-0'), '42.5');
  assert.equal(await page.inputValue('#msc-set-new-unit-0'), 'kg');
  assert.deepEqual(await activeSets(page), [], 'nada gravado nas recusas');
  // corrige e grava
  await page.fill('#msc-set-new-reps-0', '8');
  await page.getByRole('button', { name: '+ Série' }).click();
  const [set] = await activeSets(page);
  assert.deepEqual([set.load, set.loadUnit, set.reps], [42.5, 'kg', 8]);
  // edição de série existente recusada também mantém o valor digitado
  await page.fill('#msc-set-reps-0-0', '');
  await page.locator('#musculacao-content [onclick^="mscUpdateSet"]').first().click();
  await page.locator('.toast', { hasText: 'Repetições' }).last().waitFor();
  assert.equal(await page.inputValue('#msc-set-load-0-0'), '42.5');
  assert.equal((await activeSets(page))[0].reps, 8, 'série gravada não mudou');
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('série só com repetições continua sem carga e sem unidade', async () => {
  const { ctx, page, errors } = await startFreeWorkout();
  await addCatalogExercise(page);
  await page.fill('#msc-set-new-reps-0', '15');
  await page.getByRole('button', { name: '+ Série' }).click();
  const [set] = await activeSets(page);
  assert.deepEqual([set.load, set.loadUnit, set.reps], [null, null, 15]);
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('unidade sugerida: a da ficha, depois a da última série com carga', async () => {
  const { ctx, page, errors } = await startFreeWorkout(PLAN_LB);
  await page.click(`[onclick="mscStartSessionFromPlan('p-lb')"]`);
  assert.equal(await page.inputValue('#msc-set-new-unit-0'), 'lb', 'unidade da ficha');
  await page.fill('#msc-set-new-load-0', '20');
  await page.fill('#msc-set-new-unit-0', 'anilhas');
  await page.fill('#msc-set-new-reps-0', '10');
  await page.getByRole('button', { name: '+ Série' }).click();
  assert.equal(await page.inputValue('#msc-set-new-unit-0'), 'anilhas', 'segue a última série');
  await page.fill('#msc-set-new-load-0', '22');
  await page.fill('#msc-set-new-reps-0', '9');
  await page.getByRole('button', { name: '+ Série' }).click();
  assert.deepEqual((await activeSets(page)).map(s => [s.load, s.loadUnit, s.reps]), [[20, 'anilhas', 10], [22, 'anilhas', 9]]);
  assert.deepEqual(errors, []);
  await ctx.close();
});
