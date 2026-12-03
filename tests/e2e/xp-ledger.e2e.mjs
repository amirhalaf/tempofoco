// Etapa 5 (contas e sincronização) — livro-razão local de XP (Regra #24).
// Com dados antigos, nada migra sozinho: o boot não grava, a prévia mostra
// atual × proposto e só a confirmação cria `xp_ledger_v1`. Sem nada a migrar
// (perfil novo, F5) ele nasce zerado no boot. Depois cada recompensa vira um
// evento com chave — a mesma chave nunca paga duas vezes — e
// sched_v2.player continua gravado como cópia calculada.
import assert from 'node:assert/strict';
import { open, readLs, test, totalXp, waitForApp } from './harness.mjs';
import { CLOCK, TODAY, fullProfile, LEGACY_ACADEMIC } from './fixtures/profiles.mjs';

const snapshot = page => page.evaluate(() => Object.fromEntries(Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter(k => k !== 'tf_owner').map(k => [k, localStorage.getItem(k)])));
const ledgerOf = page => readLs(page, 'xp_ledger_v1');
const sum = led => led.events.reduce((s, e) => s + e.amount, 0);
const toast = async page => ({ text: (await page.textContent('#toast')) ?? '', cls: (await page.getAttribute('#toast', 'class')) ?? '' });
const xpLabel = page => page.textContent('#player-card .player-xp-label');
const nav = (page, view) => page.click(`#sidebar .nav-item[data-view="${view}"]`);

// Armazenamento "cheio" só para as chaves em window.__failKeys (mesmo recurso do AUD-06).
const failKeysScript = () => {
  const orig = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) {
    if ((window.__failKeys || []).includes(k)) throw new DOMException('cheio', 'QuotaExceededError');
    return orig.call(this, k, v);
  };
};
const fail = (page, keys) => page.evaluate(k => { window.__failKeys = k; }, keys);

async function openApp(storage = fullProfile(), opts = {}) {
  const o = await open({ storage, clock: CLOCK, initScript: failKeysScript, ...opts });
  o.page.setDefaultTimeout(5000);
  return o;
}
async function reload(page) { await page.reload(); await waitForApp(page, 'ready'); }
async function openPreview(page) {
  await nav(page, 'config');
  await page.click('#xpmig-box button:has-text("Revisar migração")');
  await page.waitForSelector('#xpmig-box .xpmig-preview');
}
async function migrate(page, { ack = false } = {}) {
  await openPreview(page);
  if (ack) await page.check('#xpmig-ack');
  await page.click('#xpmig-box button:has-text("Confirmar migração")');
  await page.waitForSelector('[data-xpmig-status="active"]');
}
/** Água do Início até a missão ficar pronta para resgatar. */
async function fillWater(page) {
  for (let i = 0; i < 5 && !(await page.isVisible('#inicio-water-card .wh-claim-btn')); i++) {
    await page.locator('#inicio-water-card .wh-preset-btn').nth(2).click();
  }
  assert.ok(await page.isVisible('#inicio-water-card .wh-claim-btn'), 'missão da água pronta');
}
const cells = page => page.$$eval('#xpmig-box .xpmig-table tbody tr', rows => rows.map(r => Array.from(r.querySelectorAll('td'), td => td.textContent.trim())));

await test('pendente: o boot não grava nada; Início avisa; a prévia mostra atual × proposto e cancelar não muda nada', async () => {
  const o = await openApp(); const { page } = o;
  const before = await snapshot(page);
  assert.equal(before.xp_ledger_v1, undefined, 'nenhum livro-razão criado sozinho');
  assert.equal(await page.isVisible('#inicio-xpmig-banner'), true);
  assert.match(await page.textContent('#inicio-xpmig-banner'), /atualização para revisar/);
  await page.click('#inicio-xpmig-banner button:has-text("Revisar")');           // leva a Configurações, já com a prévia
  await page.waitForSelector('#xpmig-box .xpmig-preview');
  assert.deepEqual(await cells(page), [['7', '7'], ['340', '340'], ['2.440', '2.440']]);
  assert.equal(await page.isVisible('[data-xpmig-nochange]'), true);
  assert.equal(await page.getAttribute('[data-xpmig-markers]', 'data-xpmig-markers'), '10');
  assert.match(await page.textContent('[data-xpmig-markers]'), /6 missões, 3 pacotes de progresso, 1 livros/);
  assert.equal(await page.locator('#xpmig-ack').count(), 0, 'dado válido não pede marcação');
  await page.click('#xpmig-box button:has-text("Cancelar")');
  assert.equal(await page.locator('#xpmig-box .xpmig-preview').count(), 0);
  assert.deepEqual(await snapshot(page), before, 'abrir e cancelar a prévia não grava nada');
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('confirmar jogador válido: livro-razão com o total exato e a cópia do original; demais chaves byte a byte iguais', async () => {
  const o = await openApp(); const { page } = o;
  const before = await snapshot(page);
  await migrate(page);
  const after = await snapshot(page);
  const { xp_ledger_v1: text, ...rest } = after;
  assert.deepEqual(rest, before, 'sched_v2 e todas as outras chaves intactas');
  const led = JSON.parse(text);
  assert.equal(sum(led), 2440);
  assert.deepEqual([led.events[0].key, led.events[0].amount, led.events[0].source], ['migration:initial', 2440, 'migration']);
  assert.equal(led.events.filter(e => e.source === 'marker').length, 10);
  assert.ok(led.events.some(e => e.key === 'book:31:completion' && e.amount === 0));
  assert.deepEqual(led.migrations[0].original, fullProfile().sched_v2.player, 'cópia exata do jogador original');
  assert.ok(!text.includes('Artes'), 'nada do sistema acadêmico no livro-razão');
  assert.match((await toast(page)).text, /Livro-razão de XP ativo: nível 7, 340 XP/);
  await nav(page, 'dashboard');
  assert.equal(await page.isVisible('#inicio-xpmig-banner'), false);
  assert.match(await xpLabel(page), /340\s*\/\s*700/);
  await reload(page);
  assert.deepEqual(await snapshot(page), after, 'recarregar não grava nada');
  assert.equal(await page.isVisible('#inicio-xpmig-banner'), false);
  await nav(page, 'config');
  assert.equal(await page.locator('#xpmig-box button:has-text("Revisar migração")').count(), 0, 'migração não se repete');
  assert.match(await page.textContent('[data-xpmig-status="active"]'), /nível 7, 2\.440 XP no total/);
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('D14 — XP negativo: a prévia explica, só confirma com a marcação, mantém o nível e zera o XP', async () => {
  const profile = fullProfile();
  profile.sched_v2 = { ...profile.sched_v2, player: { ...profile.sched_v2.player, level: 5, xp: -30 } };
  const o = await openApp(profile); const { page } = o;
  await openPreview(page);
  assert.deepEqual(await cells(page), [['5', '5'], ['-30', '0'], ['—', '1.000']]);
  assert.match(await page.textContent('li[data-code="negative"]'), /mantém o nível 5 e ganha 30 XP/);
  const confirmBtn = page.locator('#xpmig-box button:has-text("Confirmar migração")');
  assert.equal(await confirmBtn.isDisabled(), true, 'sem a marcação não confirma');
  assert.equal(await readLs(page, 'xp_ledger_v1'), null);
  await page.check('#xpmig-ack');
  await confirmBtn.click();
  await page.waitForSelector('[data-xpmig-status="active"]');
  const sched = await readLs(page, 'sched_v2');
  assert.deepEqual(sched.player, { ...profile.sched_v2.player, level: 5, xp: 0 });
  for (const [k, v] of Object.entries(LEGACY_ACADEMIC)) assert.deepEqual(sched[k], v, `campo antigo ${k} intacto`);
  const led = await ledgerOf(page);
  assert.equal(sum(led), 1000);
  assert.equal(led.migrations[0].original.xp, -30, 'o valor original fica guardado');
  assert.equal(led.migrations[0].acknowledged, true);
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('XP acima do limite: nível 3 com 450 XP vira nível 4 com 150 XP, sem perda; cancelar e repetir não mudam nada', async () => {
  const profile = fullProfile();
  profile.sched_v2 = { ...profile.sched_v2, player: { ...profile.sched_v2.player, level: 3, xp: 450 } };
  const o = await openApp(profile); const { page } = o;
  const before = await snapshot(page);
  await openPreview(page);
  assert.deepEqual(await cells(page), [['3', '4'], ['450', '150'], ['750', '750']]);
  const li = await page.textContent('li[data-code="overflow"]');
  assert.match(li, /fica nível 4 com 150 XP, e o total de 750 XP é preservado/);
  assert.doesNotMatch(li, /perde/);
  assert.equal(await page.getAttribute('[data-xpmig-delta]', 'data-xpmig-delta'), '0');
  assert.match(await page.textContent('[data-xpmig-delta]'), /\(0 em relação ao atual\)/);
  const confirmBtn = page.locator('#xpmig-box button:has-text("Confirmar migração")');
  assert.equal(await confirmBtn.isDisabled(), true, 'o nível sobe: exige a marcação');
  await page.click('#xpmig-box button:has-text("Cancelar")');
  assert.deepEqual(await snapshot(page), before, 'cancelar não grava nada');
  await openPreview(page);
  await page.check('#xpmig-ack');
  await confirmBtn.click();
  await page.waitForSelector('[data-xpmig-status="active"]');
  assert.deepEqual((await readLs(page, 'sched_v2')).player, { ...profile.sched_v2.player, level: 4, xp: 150 });
  const led = await ledgerOf(page);
  assert.equal(sum(led), 750);
  assert.equal(led.migrations[0].original.xp, 450);
  await nav(page, 'dashboard');
  assert.match(await xpLabel(page), /150\s*\/\s*400/);
  const after = await snapshot(page);
  await reload(page);
  assert.deepEqual(await snapshot(page), after, 'recarregar não migra de novo');
  await nav(page, 'config');
  assert.equal(await page.locator('#xpmig-box button:has-text("Revisar migração")').count(), 0);
  assert.equal((await ledgerOf(page)).events.filter(ev => ev.source === 'migration').length, 1);
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('livro-razão ativo: progresso e missão da água viram eventos com chave; tela, cópia e livro-razão batem', async () => {
  const o = await openApp(); const { page } = o;
  await migrate(page);
  await nav(page, 'dashboard');
  await fillWater(page);
  let led = await ledgerOf(page);
  const progress = led.events.filter(e => e.source === 'habit_progress').map(e => e.key);
  assert.ok(progress.length > 0);
  assert.ok(progress.every(k => k.startsWith(`habit:water:progress:${TODAY}:`)));
  assert.ok(!progress.includes(`habit:water:progress:${TODAY}:1`) && !progress.includes(`habit:water:progress:${TODAY}:2`), 'pacotes já pagos antes não repetem');
  await page.click('#inicio-water-card .wh-claim-btn');
  led = await ledgerOf(page);
  assert.equal(led.events.at(-1).key, `habit:water:claim:${TODAY}`);
  const player = (await readLs(page, 'sched_v2')).player;
  assert.equal(totalXp(player), sum(led), 'cópia em sched_v2 = soma do livro-razão');
  const label = await xpLabel(page);
  await reload(page);
  assert.equal(await xpLabel(page), label);
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('recompensa repetida: dados do hábito restaurados para antes do resgate não pagam a missão de novo', async () => {
  const o = await openApp(); const { page } = o;
  await migrate(page);
  await nav(page, 'dashboard');
  await fillWater(page);
  const beforeClaim = await page.evaluate(() => localStorage.getItem('habit_water_v1'));
  await page.click('#inicio-water-card .wh-claim-btn');
  const total = sum(await ledgerOf(page));
  const xp = totalXp((await readLs(page, 'sched_v2')).player);
  await page.evaluate(t => localStorage.setItem('habit_water_v1', t), beforeClaim);   // por exemplo, um backup antigo restaurado
  await reload(page);
  await page.click('#inicio-water-card .wh-claim-btn');
  assert.match((await toast(page)).text, /já tinha sido recebido/);
  assert.equal(sum(await ledgerOf(page)), total, 'nenhum XP a mais no livro-razão');
  assert.equal(totalXp((await readLs(page, 'sched_v2')).player), xp);
  assert.equal(await page.locator('#player-card .xp-pop').count(), 0, 'sem "+0 XP"');
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('falhas: livro-razão recusado desfaz o resgate; cópia recusada desfaz o evento; depois paga uma vez', async () => {
  const o = await openApp(); const { page } = o;
  await migrate(page);
  await nav(page, 'dashboard');
  await fillWater(page);
  const ledText = await page.evaluate(() => localStorage.getItem('xp_ledger_v1'));
  const sched = await page.evaluate(() => localStorage.getItem('sched_v2'));
  const label = await xpLabel(page);
  for (const key of ['xp_ledger_v1', 'sched_v2']) {
    await fail(page, [key]);
    await page.click('#inicio-water-card .wh-claim-btn');
    const t = await toast(page);
    assert.match(t.cls, /toast-err/, key);
    assert.doesNotMatch(t.text, /Missão concluída/, key);
    assert.equal(await page.evaluate(() => localStorage.getItem('xp_ledger_v1')), ledText, `${key}: livro-razão igual ao anterior`);
    assert.equal(await page.evaluate(() => localStorage.getItem('sched_v2')), sched, `${key}: cópia igual à anterior`);
    assert.equal((await readLs(page, 'habit_water_v1')).claimedDate, '2026-11-15', `${key}: resgate desfeito`);
    assert.equal(await xpLabel(page), label);
    await fail(page, []);
  }
  await page.click('#inicio-water-card .wh-claim-btn');
  const led = await ledgerOf(page);
  assert.equal(led.events.filter(e => e.key === `habit:water:claim:${TODAY}`).length, 1);
  assert.equal(totalXp((await readLs(page, 'sched_v2')).player), sum(led));
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('migração com falha de gravação: nada é migrado e a prévia continua disponível', async () => {
  const profile = fullProfile();
  profile.sched_v2 = { ...profile.sched_v2, player: { ...profile.sched_v2.player, level: 5, xp: -30 } };
  const o = await openApp(profile); const { page } = o;
  const before = await snapshot(page);
  for (const key of ['xp_ledger_v1', 'sched_v2']) {
    await openPreview(page);
    await fail(page, [key]);
    await page.check('#xpmig-ack');
    await page.click('#xpmig-box button:has-text("Confirmar migração")');
    assert.match((await toast(page)).cls, /toast-err/);
    await fail(page, []);
    assert.deepEqual(await snapshot(page), before, `${key}: nada gravado`);
    assert.equal(await page.isVisible('#xpmig-box .xpmig-preview'), true, 'a prévia continua aberta');
    await page.click('#xpmig-box button:has-text("Cancelar")');
  }
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('volta de versão: XP ganho por fora do livro-razão fica pendente e só entra com confirmação', async () => {
  const o = await openApp(); const { page } = o;
  await migrate(page);
  // Uma versão anterior do app concede XP direto em sched_v2.player.
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('sched_v2')); s.player.xp += 50; localStorage.setItem('sched_v2', JSON.stringify(s)); });
  const ledText = await page.evaluate(() => localStorage.getItem('xp_ledger_v1'));
  await reload(page);
  assert.match(await page.textContent('#inicio-xpmig-banner'), /mudou fora do livro-razão/);
  assert.match(await xpLabel(page), /390\s*\/\s*700/, 'mostra o gravado, sem sobrescrever');
  assert.equal(await page.evaluate(() => localStorage.getItem('xp_ledger_v1')), ledText);
  await openPreview(page);
  assert.deepEqual(await cells(page), [['7', '7', '7'], ['340', '390', '390'], ['2.440', '2.490', '2.490']]);
  assert.equal(await page.getAttribute('[data-xpmig-delta]', 'data-xpmig-delta'), '50');
  assert.equal(await page.locator('#xpmig-box button:has-text("Usar o gravado no personagem")').isDisabled(), true);
  await page.check('#xpmig-ack');
  await page.click('#xpmig-box button:has-text("Usar o gravado no personagem")');
  await page.waitForSelector('[data-xpmig-status="active"]');
  const led = await ledgerOf(page);
  assert.deepEqual([led.events.at(-1).source, led.events.at(-1).amount], ['reconcile', 50]);
  assert.equal(sum(led), 2490);
  assert.equal(led.migrations.length, 2);
  await reload(page);
  assert.equal(await page.isVisible('#inicio-xpmig-banner'), false);
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('livro-razão ilegível: fica como está, Configurações explica e o XP segue o caminho antigo', async () => {
  const o = await openApp({ ...fullProfile(), xp_ledger_v1: '{quebrado' }); const { page } = o;
  await nav(page, 'config');
  assert.match(await page.textContent('[data-xpmig-status="blocked"]'), /não pôde ser lido/);
  assert.equal(await page.isVisible('#inicio-xpmig-banner'), false);
  await nav(page, 'dashboard');
  await fillWater(page);
  const xp = totalXp((await readLs(page, 'sched_v2')).player);
  await page.click('#inicio-water-card .wh-claim-btn');
  assert.ok(totalXp((await readLs(page, 'sched_v2')).player) > xp, 'XP concedido no modo antigo');
  assert.equal(await page.evaluate(() => localStorage.getItem('xp_ledger_v1')), '{quebrado', 'nunca regravado');
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

// ── F5 (opção A): sem nada para migrar, o livro-razão nasce no boot, sem prévia ──
const NEW_PLAYER = { name: 'Ana', playerClass: 'mago', level: 1, xp: 0, hasChosenClass: true };
const assertAutoLedger = (led) => {
  assert.deepEqual(led.events.map(e => [e.key, e.amount, e.source]), [['migration:initial', 0, 'migration']]);
  assert.equal(led.migrations.length, 1);
  assert.deepEqual([led.migrations[0].kind, led.migrations[0].auto, led.migrations[0].markers], ['initial', true, 0]);
};

await test('F5 — perfil novo: livro-razão criado no boot, sem aviso nem prévia; XP ganho vira evento, uma vez só', async () => {
  const o = await openApp({ theme: 'dark' }); const { page } = o;
  assertAutoLedger(await ledgerOf(page));
  assert.equal(await page.evaluate(() => localStorage.getItem('sched_v2')), null, 'jogador não é gravado pelo livro-razão');
  await page.click('#class-picker-modal .class-option:has-text("Guerreiro")');
  assert.equal(await page.isVisible('#inicio-xpmig-banner'), false, 'sem aviso de revisão no Início');

  await fillWater(page);
  await page.click('#inicio-water-card .wh-claim-btn');
  const led = await ledgerOf(page);
  const player = (await readLs(page, 'sched_v2')).player;
  assert.ok(sum(led) > 0, 'XP ganho entra no livro-razão');
  assert.equal(sum(led), totalXp(player), 'cópia em sched_v2 bate com o livro-razão');
  assert.equal(new Set(led.events.map(e => e.key)).size, led.events.length, 'nenhuma chave repetida');
  assert.equal(led.events.filter(e => e.source === 'migration').length, 1);

  const after = await snapshot(page);
  await reload(page);
  assert.deepEqual(await snapshot(page), after, 'recarregar não grava nem migra de novo');
  assert.equal(await page.isVisible('#inicio-xpmig-banner'), false);
  await nav(page, 'config');
  assert.equal(await page.isVisible('[data-xpmig-status="active"]'), true);
  assert.equal(await page.locator('#xpmig-box button:has-text("Revisar migração")').count(), 0);
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('F5 — jogador nível 1 sem XP e sem recompensa paga: livro-razão automático, sched_v2 byte a byte igual', async () => {
  const o = await openApp({ theme: 'dark', sched_v2: { player: NEW_PLAYER } }); const { page } = o;
  assertAutoLedger(await ledgerOf(page));
  assert.equal(await page.evaluate(() => localStorage.getItem('sched_v2')), JSON.stringify({ player: NEW_PLAYER }));
  assert.equal(await page.isVisible('#inicio-xpmig-banner'), false);
  assert.match(await xpLabel(page), /^0\s*\/\s*100/);
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

for (const [name, storage] of [
  ['com XP', { sched_v2: { player: { ...NEW_PLAYER, xp: 40 } } }],
  ['em nível acima de 1', { sched_v2: { player: { ...NEW_PLAYER, level: 2 } } }],
  ['com dado a corrigir (XP negativo)', { sched_v2: { player: { ...NEW_PLAYER, xp: -5 } } }],
  ['sem XP mas com missão já resgatada', {
    sched_v2: { player: NEW_PLAYER },
    habit_water_v1: { logs: [], streak: 1, bestStreak: 1, lastCompletedDate: '2026-11-15', claimedDate: '2026-11-15', completedDates: ['2026-11-15'] },
  }],
]) {
  await test(`F5 — jogador ${name}: continua pedindo revisão; nada é gravado no boot`, async () => {
    const o = await openApp({ theme: 'dark', ...storage }); const { page } = o;
    const before = await snapshot(page);
    assert.equal(before.xp_ledger_v1, undefined, 'livro-razão não é criado sozinho');
    assert.equal(before.sched_v2, JSON.stringify(storage.sched_v2), 'jogador intacto');
    assert.equal(await page.isVisible('#inicio-xpmig-banner'), true);
    await nav(page, 'config');
    assert.equal(await page.isVisible('[data-xpmig-status="pending"]'), true);
    assert.deepEqual(o.errors, []);
    await o.ctx.close();
  });
}

await test('F5 — jogador com XP: a migração confirmada preserva o total exato, com um único evento de migração', async () => {
  const player = { ...NEW_PLAYER, level: 3, xp: 120 };
  const o = await openApp({ theme: 'dark', sched_v2: { player } }); const { page } = o;
  await migrate(page);
  const led = await ledgerOf(page);
  assert.equal(sum(led), totalXp(player));
  assert.deepEqual(led.events.map(e => [e.key, e.amount]), [['migration:initial', totalXp(player)]]);
  assert.equal(led.migrations[0].auto, undefined, 'confirmada pelo usuário, não automática');
  assert.equal(await page.evaluate(() => localStorage.getItem('sched_v2')), JSON.stringify({ player }), 'nível e XP intactos');
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('F5 — perfil novo com o livro-razão recusado pelo navegador: segue no modo antigo, sem erro; com XP ganho, depois pede revisão', async () => {
  const o = await openApp({ theme: 'dark' }, { initScript: () => {
    const orig = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      if (k === 'xp_ledger_v1' && !sessionStorage.getItem('__ledgerOk')) throw new DOMException('cheio', 'QuotaExceededError');
      return orig.call(this, k, v);
    };
  } });
  const { page } = o;
  assert.equal(await page.evaluate(() => localStorage.getItem('xp_ledger_v1')), null);
  await page.click('#class-picker-modal .class-option:has-text("Mago")');
  await page.locator('#inicio-water-card .wh-preset-btn').nth(0).click();
  const xp = totalXp((await readLs(page, 'sched_v2')).player);
  assert.ok(xp > 0, 'XP concedido no modo antigo');
  await page.evaluate(() => sessionStorage.setItem('__ledgerOk', '1'));
  await reload(page);
  const led = await ledgerOf(page);
  assert.equal(await page.isVisible('#inicio-xpmig-banner'), true, 'agora há XP a migrar: pede revisão');
  assert.equal(led, null, 'com XP já ganho, não cria sozinho');
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});
