// Etapa 7 (contas e sincronização) — espaços de nomes do armazenamento
// (Regra #26). Sem autenticação real: um provedor de sessão FALSO é injetado
// antes do boot (simula o serviço de autenticação externo; entrar, sair e
// trocar de conta são eventos dele, não handlers do app). Um espião registra
// cada chave do localStorage lida ou gravada pela página.
//  - modo local: chaves de sempre; nada de `acct:*` é tocado;
//  - modo conta: só `acct:<id>:*` e as chaves do aparelho (tf_owner, theme);
//  - trocar/sair recarrega; sair não apaga nada (D7 pendente);
//  - sessão ilegível: o app não abre e nada é gravado;
//  - zero rede nos dois modos.
import assert from 'node:assert/strict';
import { finishOnboarding, open, test, waitForApp } from './harness.mjs';
import { CLOCK, fullProfile } from './fixtures/profiles.mjs';

const A = '3f2a9c1e-0b7d-4e55-9a1f-2c4d6e8f0a1b';
const B = 'conta-b';
const DEVICE = ['tf_owner', 'theme'];
const ALL_VIEWS = ['calendario', 'missoes', 'saude', 'biblioteca', 'musculacao', 'perfil', 'anotacoes', 'config', 'dashboard'];
const nav = (page, view) => page.click(`#sidebar .nav-item[data-view="${view}"]`);

/** Chaves de um perfil dentro do espaço de nomes de uma conta. */
const inAccount = (id, profile) => Object.fromEntries(Object.entries(profile).map(([k, v]) => [`acct:${id}:${k}`, v]));
/** Perfil completo de uma conta (sem campos acadêmicos: conta nunca os teve). */
function accountProfile(name) {
  const p = fullProfile();
  p.sched_v2 = { player: { ...p.sched_v2.player, name } };
  delete p.theme;                                           // do aparelho, fora da conta
  return p;
}

/** Roda na página antes de qualquer script do app. */
function setup(arg) {
  if (arg.blockStorage) {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() { throw new DOMException('O acesso ao armazenamento foi negado.', 'SecurityError'); },
    });
  } else {
    const ls = window.localStorage;
    window.__lsLog = [];
    for (const m of ['getItem', 'setItem', 'removeItem']) {
      const orig = Storage.prototype[m];
      Storage.prototype[m] = function (k, ...rest) {
        if (this === ls && !window.__lsMute) {
          window.__lsLog.push([m, String(k)]);
          if (m === 'setItem' && (window.__failKeys || []).includes(String(k))) throw new DOMException('cheio', 'QuotaExceededError');
        }
        return orig.call(this, k, ...rest);
      };
    }
  }
  if (arg.provider === false) return;                       // app publicado: sem provedor
  const K = '__fakeAuthSession';
  if (sessionStorage.getItem(K) === null) sessionStorage.setItem(K, JSON.stringify(arg.session ?? null));
  const listeners = [];
  window.__TEMPOFOCO_TEST_AUTH__ = {
    getSession() {
      const v = JSON.parse(sessionStorage.getItem(K));
      if (v && v.__throw) throw new Error('falha do provedor');
      return v;
    },
    onChange(cb) { listeners.push(cb); },
  };
  window.__fakeAuth = { set(s) { sessionStorage.setItem(K, JSON.stringify(s)); for (const f of listeners) f(); } };
}

async function boot(storage, initArg, opts = {}) {
  const o = await open({ storage, clock: CLOCK, initScript: setup, initArg, ...opts });
  o.page.setDefaultTimeout(5000);
  return o;
}
const accessed = page => page.evaluate(() => window.__lsLog.map(([, k]) => k));
const writes = page => page.evaluate(() => window.__lsLog.filter(([m]) => m !== 'getItem').map(([, k]) => k));
// Leitura do próprio teste: fora do registro do espião.
const allStorage = page => page.evaluate(() => {
  window.__lsMute = true;
  try { return Object.fromEntries(Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).map(k => [k, localStorage.getItem(k)])); }
  finally { window.__lsMute = false; }
});
const pick = (snap, pred) => Object.fromEntries(Object.entries(snap).filter(([k]) => pred(k)));
const isLocal = k => !k.startsWith('acct:') && !DEVICE.includes(k);
const ofAccount = id => k => k.startsWith(`acct:${id}:`);
const scope = page => page.getAttribute('html', 'data-storage-scope');
const playerName = page => page.textContent('#player-card .player-name');
const toast = async page => ({ text: (await page.textContent('#toast')) ?? '', cls: (await page.getAttribute('#toast', 'class')) ?? '' });

/** Troca de sessão no provedor falso e espera a página recarregar pronta. */
async function setSession(page, session) {
  const loaded = page.waitForEvent('load');
  await page.evaluate(s => { setTimeout(() => window.__fakeAuth.set(s), 0); }, session);
  await loaded;
  await waitForApp(page, 'ready');
}

/** Só chaves da conta e do aparelho foram tocadas nesta página. */
async function assertOnlyAccount(page, id) {
  const outside = (await accessed(page)).filter(k => !ofAccount(id)(k) && !DEVICE.includes(k));
  assert.deepEqual([...new Set(outside)], [], `chaves fora da conta ${id} foram acessadas`);
}

await test('modo local (sem provedor, como o app publicado): chaves de sempre; acct:* nunca é lido nem gravado; zero rede', async () => {
  const storage = { ...fullProfile(), ...inAccount(A, accountProfile('Bia')) };
  const o = await boot(storage, { provider: false });
  const before = await allStorage(o.page);
  assert.equal(await scope(o.page), 'local');
  assert.equal(await playerName(o.page), 'Ana');
  for (const view of ALL_VIEWS) await nav(o.page, view);
  await o.page.locator('#inicio-water-card .wh-preset-btn').first().click();
  assert.deepEqual((await accessed(o.page)).filter(k => k.startsWith('acct:')), [], 'nenhuma chave de conta tocada');
  const after = await allStorage(o.page);
  assert.deepEqual(pick(after, ofAccount(A)), pick(before, ofAccount(A)), 'conta intacta, byte a byte');
  assert.notEqual(after.habit_water_v1, before.habit_water_v1, 'o modo local grava na chave de sempre');
  assert.deepEqual(o.externalRequests(), []);
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('modo conta (simulado): lê e grava só acct:<id>:*; nenhuma chave local é lida ou escrita; zero rede', async () => {
  const storage = { ...fullProfile(), ...inAccount(A, accountProfile('Bia')) };
  const o = await boot(storage, { session: { accountId: A } });
  const before = await allStorage(o.page);
  assert.equal(await scope(o.page), 'account');
  assert.equal(await playerName(o.page), 'Bia');
  for (const view of ALL_VIEWS) await nav(o.page, view);
  const noTf = k => k !== 'tf_owner';
  assert.deepEqual(pick(await allStorage(o.page), noTf), pick(before, noTf), 'só navegar não grava nada');
  // Água no Início, uma anotação e o tema
  await o.page.locator('#inicio-water-card .wh-preset-btn').first().click();
  await nav(o.page, 'anotacoes');
  await o.page.fill('#diary-input', 'Anotação da Bia');
  await o.page.click('.diary-add-btn');
  await nav(o.page, 'config');
  await o.page.click('input[name="cfg-theme"][value="light"]');
  const after = await allStorage(o.page);
  assert.deepEqual(pick(after, isLocal), pick(before, isLocal), 'nenhuma chave local mudou');
  assert.notEqual(after[`acct:${A}:habit_water_v1`], before[`acct:${A}:habit_water_v1`]);
  assert.ok(JSON.parse(after[`acct:${A}:diary_v1`]).some(e => e.text === 'Anotação da Bia'));
  assert.ok(!after.diary_v1.includes('Anotação da Bia'), 'a anotação não foi para o modo local');
  assert.equal(after.theme, 'light', 'o tema é do aparelho (D8 pendente)');
  await assertOnlyAccount(o.page, A);
  assert.deepEqual(o.externalRequests(), []);
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('conta nova: começa vazia, sem copiar nada do modo local (sem migração automática); dados antigos intactos', async () => {
  const o = await boot(fullProfile(), { session: { accountId: 'novo' } });
  const before = await allStorage(o.page);
  assert.ok(await o.page.locator('#onboarding-modal').isVisible(), 'conta sem jogador passa pelo onboarding (O2)');
  await finishOnboarding(o.page, { playerClass: 'guerreiro' });
  const after = await allStorage(o.page);
  const created = JSON.parse(after['acct:novo:sched_v2']);
  assert.equal(created.player.playerClass, 'guerreiro');
  assert.equal(created.player.level, 1);
  assert.deepEqual(Object.keys(created), ['player'], 'nenhum campo acadêmico antigo foi levado para a conta');
  assert.deepEqual(pick(after, isLocal), pick(before, isLocal), 'sched_v2 local (com os campos acadêmicos) e demais chaves byte a byte');
  // F5: o livro-razão zerado nasce dentro da conta (nada a migrar), nunca no modo local.
  assert.deepEqual(Object.keys(pick(after, k => k.startsWith('acct:'))).sort(), ['acct:novo:sched_v2', 'acct:novo:xp_ledger_v1']);
  await assertOnlyAccount(o.page, 'novo');
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('troca de conta A → B: recarrega; B só vê e grava os dados dela; A e o local ficam intactos', async () => {
  const storage = { ...fullProfile(), ...inAccount(A, accountProfile('Bia')), ...inAccount(B, accountProfile('Caio')) };
  const o = await boot(storage, { session: { accountId: A } });
  await o.page.locator('#inicio-water-card .wh-preset-btn').first().click();
  const afterA = await allStorage(o.page);
  await setSession(o.page, { accountId: B });
  assert.equal(await scope(o.page), 'account');
  assert.equal(await playerName(o.page), 'Caio');
  await o.page.locator('#inicio-water-card .wh-preset-btn').first().click();
  await nav(o.page, 'anotacoes');
  await o.page.fill('#diary-input', 'Do Caio');
  await o.page.click('.diary-add-btn');
  const afterB = await allStorage(o.page);
  assert.deepEqual(pick(afterB, ofAccount(A)), pick(afterA, ofAccount(A)), 'conta A intacta');
  assert.deepEqual(pick(afterB, isLocal), pick(afterA, isLocal), 'modo local intacto');
  assert.notEqual(afterB[`acct:${B}:habit_water_v1`], afterA[`acct:${B}:habit_water_v1`]);
  assert.ok(afterB[`acct:${B}:diary_v1`].includes('Do Caio'));
  assert.ok(!afterB[`acct:${A}:diary_v1`].includes('Do Caio'), 'a anotação de B não foi para A');
  await assertOnlyAccount(o.page, B);
  assert.deepEqual(o.externalRequests(), []);
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('sair da conta (D7 pendente): volta ao modo local sem apagar a cópia da conta; entrar de novo traz os dados', async () => {
  const storage = { ...fullProfile(), ...inAccount(A, accountProfile('Bia')) };
  const o = await boot(storage, { session: { accountId: A } });
  await nav(o.page, 'anotacoes');
  await o.page.fill('#diary-input', 'Fica guardada');
  await o.page.click('.diary-add-btn');
  const inA = await allStorage(o.page);
  await setSession(o.page, null);
  assert.equal(await scope(o.page), 'local');
  assert.equal(await playerName(o.page), 'Ana');
  await nav(o.page, 'anotacoes');
  assert.equal(await o.page.locator('#notes-card :text("Fica guardada")').count(), 0, 'a anotação da conta não aparece no modo local');
  assert.deepEqual((await accessed(o.page)).filter(k => k.startsWith('acct:')), []);
  const out = await allStorage(o.page);
  assert.deepEqual(pick(out, ofAccount(A)), pick(inA, ofAccount(A)), 'nada da conta foi apagado nem mudado');
  await setSession(o.page, { accountId: A });
  assert.equal(await playerName(o.page), 'Bia');
  await nav(o.page, 'anotacoes');
  assert.equal(await o.page.locator('#notes-card :text("Fica guardada")').count(), 1);
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

for (const [label, session] of [
  ['id com dois-pontos', { accountId: 'a:b' }],
  ['id vazio', { accountId: '' }],
  ['sessão que não é objeto', 'texto'],
  ['provedor com erro', { __throw: true }],
]) {
  await test(`sessão ilegível (${label}): o app não abre, não cai no modo local e nada é gravado`, async () => {
    const storage = { ...fullProfile(), ...inAccount(A, accountProfile('Bia')) };
    const o = await boot(storage, { session }, { expectState: 'error' });
    assert.equal(await scope(o.page), 'blocked');
    assert.ok(await o.page.locator('#tab-lock').isVisible());
    assert.match(await o.page.textContent('#tab-lock-title'), /Não foi possível abrir a conta/);
    assert.ok(await o.page.locator('#tab-lock-actions').isHidden(), 'sem "Usar nesta aba"');
    assert.deepEqual(await writes(o.page), [], 'nada gravado');
    assert.deepEqual([...new Set(await accessed(o.page))].filter(k => !DEVICE.includes(k)), [], 'nenhum dado lido');
    assert.equal(await o.page.locator('#player-card .player-name').count(), 0, 'nenhum dado na tela');
    assert.deepEqual(o.errors, []);
    await o.ctx.close();
  });
}

await test('falha de gravação na conta: aviso central e nada desvia para a chave local', async () => {
  const storage = { ...fullProfile(), ...inAccount(A, accountProfile('Bia')) };
  const o = await boot(storage, { session: { accountId: A } });
  const before = await allStorage(o.page);
  await o.page.evaluate(k => { window.__failKeys = [k]; }, `acct:${A}:habit_water_v1`);
  await o.page.locator('#inicio-water-card .wh-preset-btn').first().click();
  const t = await toast(o.page);
  assert.match(t.cls, /toast-err/);
  assert.match(t.text, /Não foi possível salvar/);
  const after = await allStorage(o.page);
  assert.deepEqual({ ...after, tf_owner: null }, { ...before, tf_owner: null }, 'nenhuma chave mudou, local ou da conta');
  await assertOnlyAccount(o.page, A);
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('armazenamento bloqueado pelo navegador no modo conta: o app abre como no modo local (AUD-07)', async () => {
  const o = await boot(undefined, { session: { accountId: A }, blockStorage: true });
  assert.equal(await scope(o.page), 'account');
  assert.ok(await o.page.locator('#inicio-view').isVisible());
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('backup numa conta: o arquivo traz os dados da conta, nunca os do modo local', async () => {
  const storage = { ...fullProfile(), ...inAccount(A, accountProfile('Bia')) };
  storage[`acct:${A}:biblioteca_v1`].books[0].title = 'Livro da Bia';
  const o = await boot(storage, { session: { accountId: A } });
  await nav(o.page, 'config');
  const stored = await allStorage(o.page);
  const [dl] = await Promise.all([o.page.waitForEvent('download'), o.page.click('#config-view button:has-text("Baixar backup")')]);
  const b = JSON.parse(await (await import('node:fs/promises')).readFile(await dl.path(), 'utf8'));
  assert.equal(JSON.parse(b.keys.sched_v2).player.name, 'Bia');
  assert.equal(b.keys.biblioteca_v1, stored[`acct:${A}:biblioteca_v1`]);
  assert.match(b.keys.biblioteca_v1, /Livro da Bia/);
  for (const k of Object.keys(b.keys).filter(k => !DEVICE.includes(k))) assert.equal(b.keys[k], k === 'sched_v2' ? b.keys[k] : stored[`acct:${A}:${k}`], k);
  await assertOnlyAccount(o.page, A);
  assert.deepEqual(o.externalRequests(), []);
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('a sessão informada de novo sem mudança (ex.: renovação) não recarrega a página', async () => {
  const o = await boot({ ...inAccount(A, accountProfile('Bia')) }, { session: { accountId: A } });
  await o.page.evaluate(() => { window.__sameDocument = true; });
  await o.page.evaluate(id => window.__fakeAuth.set({ accountId: id }), A);
  await o.page.waitForTimeout(300);
  assert.equal(await o.page.evaluate(() => window.__sameDocument), true);
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});
