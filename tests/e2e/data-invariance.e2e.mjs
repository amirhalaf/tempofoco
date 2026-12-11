// Etapa 0 (contas e sincronização) — linha de base de preservação.
// Abrir o app e passar por todas as telas, abas e painéis SEM alterar nada
// tem de deixar cada chave do localStorage igual byte a byte. Vale para o
// perfil completo, para dados que o app só corrige em memória e para dados
// corrompidos. As próximas etapas (UUID, livro-razão de XP, espaços de nomes,
// sincronização) não podem quebrar isto sem uma mudança planejada.
import assert from 'node:assert/strict';
import { open, openMusculacao, readLs, test, waitForApp } from './harness.mjs';
import { CLOCK, fullProfile, inMemoryOnlyRepairs, CORRUPT_VARIANTS } from './fixtures/profiles.mjs';

const RUNTIME_KEYS = ['tf_owner'];   // gravada no boot pela trava de aba (Regra #23)

const snapshot = page => page.evaluate(() => {
  const out = {};
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); out[k] = localStorage.getItem(k); }
  return out;
});

/** Os valores exatamente como o harness os grava. */
const seeded = storage => Object.fromEntries(
  Object.entries(storage).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]),
);

function assertSame(actual, expected, where) {
  const keys = Object.keys(actual).filter(k => !RUNTIME_KEYS.includes(k));
  assert.deepEqual(keys.sort(), Object.keys(expected).sort(), `${where}: conjunto de chaves mudou`);
  for (const k of keys) assert.equal(actual[k], expected[k], `${where}: a chave ${k} foi regravada`);
}

/**
 * Percorre o app só lendo: navegação, abas, filtros, painéis abertos e
 * fechados sem salvar. `strict` exige que cada controle exista.
 */
function tourSteps({ mobile }) {
  const nav = view => async page => {
    if (mobile) await page.click('#menu-toggle');
    await page.click(`#sidebar .nav-item[data-view="${view}"]`);
  };
  const click = sel => page => page.locator(sel).first().click({ timeout: 3000 });
  const pick = (sel, value) => page => page.locator(sel).first().selectOption(value, { timeout: 3000 });
  return [
    ['Início', nav('dashboard')],
    ['Calendário', nav('calendario')],
    ['Calendário: mês seguinte', click('.calv-nav-btn[title="Próximo mês"]')],
    ['Calendário: mês anterior', click('.calv-nav-btn[title="Mês anterior"]')],
    ['Calendário: hoje', click('[onclick="calVToday()"]')],
    ['Calendário: escolher dia com evento', click('.calv-cell[onclick*="2026-11-18"]')],
    ['Calendário: abrir e cancelar evento novo', async page => { await click('[onclick^="calVOpenAdd"]')(page); await click('[onclick^="calVCancelForm"]')(page); }],
    ['Calendário: abrir e cancelar edição', async page => { await click('[onclick^="calVOpenEdit"]')(page); await click('[onclick^="calVCancelForm"]')(page); }],
    ['Missões', nav('missoes')],
    ['Saúde', nav('saude')],
    ['Saúde: abrir e fechar ajustes da Água', async page => { await click('#saude-water-card [onclick="waterOpenSettings()"]')(page); await click('#saude-water-card [onclick="waterCloseSettings()"]')(page); }],
    ['Biblioteca', nav('biblioteca')],
    ['Biblioteca: lista', click(`[onclick="bibSetViewMode('list')"]`)],
    ['Biblioteca: grade', click(`[onclick="bibSetViewMode('grid')"]`)],
    ['Biblioteca: filtro', pick('select[onchange^="bibSetFilter"]', { index: 1 })],
    ['Biblioteca: ordenação', pick('select[onchange^="bibSetSort"]', { index: 1 })],
    ['Biblioteca: abrir e fechar meta diária', async page => { await click('[onclick="bibOpenDailySettings()"]')(page); await click('[onclick^="bibCloseDailySettings"]')(page); }],
    ['Biblioteca: abrir e fechar meta anual', async page => { await click('[onclick="bibOpenAnnualEdit()"]')(page); await click('[onclick^="bibCloseAnnualEdit"]')(page); }],
    ['Biblioteca: abrir e fechar livro', async page => { await click('[onclick^="bibOpenDetail"]')(page); await click('[onclick^="bibCloseDetail"]')(page); }],
    ['Biblioteca: aba Meta', click(`[onclick="bibSetTab('meta')"]`)],
    ['Biblioteca: trocar ano da meta', pick('select[onchange^="bibSetGoalYear"]', '2025')],
    ['Biblioteca: abrir e fechar seletor da meta', async page => { await click('[onclick^="bibOpenGoalPicker"]')(page); await click('[onclick^="bibCloseGoalPicker"]')(page); }],
    ['Biblioteca: aba Diário', click(`[onclick="bibSetTab('diario')"]`)],
    ['Biblioteca: aba Resenhas', click(`[onclick="bibSetTab('resenhas')"]`)],
    ['Biblioteca: aba Estante', click(`[onclick="bibSetTab('estante')"]`)],
    ['Treino', nav('treino')],
    ['Musculação (fora do menu)', openMusculacao],
    ['Musculação: abrir e cancelar ficha', async page => { await click('[onclick^="mscOpenEditForm"]')(page); await click('[onclick="mscCancelEditor()"]')(page); }],
    ['Musculação: aba Treino', click(`[onclick="mscSetTab('treino')"]`)],
    ['Musculação: aba Evolução', click(`[onclick="mscSetTab('evolucao')"]`)],
    ['Musculação: estatística do exercício', click('[onclick^="mscSelectProgressExercise"]')],
    ['Musculação: comparar sessões', async page => { await pick('select[onchange^="mscSetCompareA"]', { index: 1 })(page); await pick('select[onchange^="mscSetCompareB"]', { index: 2 })(page); }],
    ['Musculação: voltar à lista', click('[onclick^="mscBackToProgressList"]')],
    ['Musculação: aba Fichas', click(`[onclick="mscSetTab('fichas')"]`)],
    ['Perfil', nav('perfil')],
    ['Anotações', nav('anotacoes')],
    ['Anotações: abrir e cancelar edição', async page => { await click('#notes-card button[title="Editar"]')(page); await click('[onclick="diaryCancelEdit()"]')(page); }],
    ['Configurações', nav('config')],
    ['Recarregar', async page => { await page.reload(); await waitForApp(page); }],
    ['Início depois de recarregar', nav('dashboard')],
  ];
}

/**
 * Onboarding cobrindo a tela: tenta tudo o que o usuário consegue fazer sem
 * escolher a classe (a única ação que grava) e confere as chaves a cada passo.
 */
async function onboardingAndCompare(page, expected) {
  const covered = view => page.evaluate(v => {
    const b = document.querySelector(`#sidebar .nav-item[data-view="${v}"]`).getBoundingClientRect();
    return !!document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)?.closest('#onboarding-modal');
  }, view);
  const step = async (where, run) => {
    await run();
    await page.waitForTimeout(20);
    assert.ok(await page.isVisible('#onboarding-modal'), `${where}: o onboarding fechou`);
    assertSame(await snapshot(page), expected, `onboarding — ${where}`);
  };
  for (const view of ['dashboard', 'biblioteca', 'config']) {
    await step(`clicar em "${view}" por trás`, async () => {
      assert.ok(await covered(view), `o menu "${view}" está coberto`);
      const b = await page.locator(`#sidebar .nav-item[data-view="${view}"]`).boundingBox();
      await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    });
  }
  await step('Esc', () => page.keyboard.press('Escape'));
  await step('começar', () => page.click('#onboarding-modal .onb-start', { timeout: 3000 }));
  for (const path of ['saude', 'inteligencia', 'equilibrio']) {
    await step(`caminho ${path}, até a tela de classes`, async () => {
      await page.click(`#onboarding-modal .onb-path[data-path="${path}"]`, { timeout: 3000 });
      await page.locator('#onboarding-modal .onb-class').first().waitFor({ timeout: 3000 });
    });
    await step('recarregar sem escolher a classe', async () => { await page.reload(); await waitForApp(page, 'ready'); });
    await step('começar de novo', () => page.click('#onboarding-modal .onb-start', { timeout: 3000 }));
  }
}

/**
 * Abre com `storage`, percorre tudo e confere a cada passo. Em modo não
 * estrito, controles ausentes (dados corrompidos) são pulados e devolvidos.
 */
async function tourAndCompare(storage, { strict = true, mobile = false } = {}) {
  const { ctx, page, errors } = await open({
    storage, clock: CLOCK,
    viewport: mobile ? { width: 390, height: 800 } : undefined,
  });
  const expected = seeded(storage);
  const appState = await page.getAttribute('html', 'data-app-state');
  const skipped = [];
  assertSame(await snapshot(page), expected, 'logo após abrir');
  // Onboarding obrigatório na frente: nenhum passo da navegação é possível
  // (esperar cada um estourar levava 6 minutos e não testava nada).
  const onboarding = appState === 'ready' && await page.isVisible('#onboarding-modal');
  if (onboarding) await onboardingAndCompare(page, expected);
  else if (appState === 'ready') {
    for (const [name, run] of tourSteps({ mobile })) {
      try { await run(page); } catch (err) {
        if (strict) throw new Error(`passo "${name}" falhou: ${err.message.split('\n')[0]}`);
        skipped.push(name);
        continue;
      }
      await page.waitForTimeout(20);
      assertSame(await snapshot(page), expected, `depois de "${name}"`);
    }
  }
  await ctx.close();
  return { appState, errors, skipped, onboarding };
}

await test('perfil completo, desktop: percorrer todas as telas não regrava nenhuma chave', async () => {
  const { appState, errors } = await tourAndCompare(fullProfile());
  assert.equal(appState, 'ready');
  assert.deepEqual(errors, []);
});

await test('perfil completo, celular: percorrer todas as telas pelo menu não regrava nenhuma chave', async () => {
  const { appState, errors } = await tourAndCompare(fullProfile(), { mobile: true });
  assert.equal(appState, 'ready');
  assert.deepEqual(errors, []);
});

await test('correções só em memória (ofensiva vencida, data UTC antiga) não são gravadas ao navegar', async () => {
  const { appState, errors } = await tourAndCompare(inMemoryOnlyRepairs());
  assert.equal(appState, 'ready');
  assert.deepEqual(errors, []);
});

// F5 (opção A): sem nada para migrar, o livro-razão de XP nasce zerado no
// primeiro acesso. É a única chave criada além da trava de aba.
await test('perfil vazio (primeiro acesso) só cria o livro-razão de XP zerado, além da trava de aba', async () => {
  const { ctx, page } = await open({ clock: CLOCK });
  const keys = Object.keys(await snapshot(page)).filter(k => !RUNTIME_KEYS.includes(k));
  assert.deepEqual(keys, ['xp_ledger_v1']);
  const ledger = await readLs(page, 'xp_ledger_v1');
  assert.deepEqual(ledger.events.map(e => [e.key, e.amount]), [['migration:initial', 0]]);
  assert.equal(ledger.migrations[0].auto, true);
  await ctx.close();
});

// Dados corrompidos: o app pode até não abrir uma tela, mas nunca pode
// "consertar" gravando por cima. O estado observado fica registrado.
for (const variant of CORRUPT_VARIANTS) {
  await test(`dado corrompido (${variant.name}): nenhuma chave é regravada`, async () => {
    const storage = { ...fullProfile(), ...variant.patch };
    const { appState, errors, skipped, onboarding } = await tourAndCompare(storage, { strict: false });
    assert.equal(onboarding, variant.onboarding === true, 'onboarding na abertura');
    // Um teste que pula quase tudo não prova nada: falha em vez de passar.
    assert.ok(skipped.length < 10, `passos pulados demais: ${skipped.length}`);
    const notes = [
      appState !== 'ready' && `app em "${appState}"`,
      errors.length && `erro de JS: ${[...new Set(errors)].join(' | ')}`,
      skipped.length && `passos indisponíveis: ${skipped.length > 4 ? `${skipped.length} (a partir de "${skipped[0]}")` : skipped.join(', ')}`,
    ].filter(Boolean);
    if (notes.length) console.log(`    · ${variant.name} — observado: ${notes.join(', ')}`);
  });
}
