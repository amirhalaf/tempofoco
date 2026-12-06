// Etapa 3 (contas e sincronização) — backup local em JSON, só exportação.
// O botão de Configurações baixa um arquivo com as chaves ATIVAS exatamente
// como estão gravadas; de sched_v2 só o jogador (os campos do sistema
// acadêmico antigo ficam de fora). Tudo no aparelho: nenhuma requisição de
// rede e nenhuma gravação no armazenamento. Qualquer falha avisa e não baixa.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { finishOnboarding, open, test } from './harness.mjs';
import { CLOCK, fullProfile, LEGACY_ACADEMIC } from './fixtures/profiles.mjs';

const ACTIVE = ['sched_v2', 'habit_water_v1', 'habit_leitura_v1', 'habit_academia_v1', 'habit_creatina_v1',
  'biblioteca_v1', 'biblioteca_resenhas_v1', 'musculacao_exercicios_v1', 'musculacao_fichas_v1', 'musculacao_sessoes_v1',
  'calendar_v1', 'diary_v1', 'theme', 'xp_ledger_v1', 'cardio_v1'];
// Cardio V1 (C2): o perfil completo de teste não tem cardio; aqui ele entra com um registro.
const CARDIO = { version: 1, activities: [{ id: 'c1', type: 'corrida', date: '2026-11-14', distanceM: 5250, durationS: 1650, notes: 'parque', createdAt: '2026-11-14T10:00:00.000Z', updatedAt: '2026-11-14T10:00:00.000Z' }] };
const sha = t => createHash('sha256').update(t, 'utf8').digest('hex');
const snapshot = page => page.evaluate(() => Object.fromEntries(Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).map(k => [k, localStorage.getItem(k)])));

async function openConfig(storage, opts = {}) {
  const o = await open({ storage, clock: CLOCK, ...opts });
  o.page.setDefaultTimeout(5000);
  if (opts.chooseClass) await finishOnboarding(o.page);   // primeiro acesso: o onboarding (O2) cobre a tela
  if (opts.viewport?.width < 769) await o.page.click('#menu-toggle');
  await o.page.click('#sidebar .nav-item[data-view="config"]');
  return o;
}
/** Clica no botão e devolve { fileName, text } do download. */
async function download(page) {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#config-view button:has-text("Baixar backup")')]);
  return { fileName: dl.suggestedFilename(), text: fs.readFileSync(await dl.path(), 'utf8') };
}
/** Clica e confirma que NENHUM download aconteceu. */
async function noDownload(page) {
  let got = false;
  page.on('download', () => { got = true; });
  await page.click('#config-view button:has-text("Baixar backup")');
  await page.waitForTimeout(600);
  return !got;
}
const toast = async page => ({ text: (await page.textContent('#toast')) ?? '', cls: (await page.getAttribute('#toast', 'class')) ?? '' });

await test('backup: o arquivo traz cada chave ativa igual byte a byte e sched_v2 só com o jogador', async () => {
  const o = await openConfig({ ...fullProfile(), cardio_v1: CARDIO });
  // Etapa 5: com o livro-razão de XP criado (migração confirmada pela prévia), todas as 15 chaves existem.
  await o.page.click('#xpmig-box button:has-text("Revisar migração")');
  await o.page.click('#xpmig-box button:has-text("Confirmar migração")');
  await o.page.waitForSelector('[data-xpmig-status="active"]');
  const stored = await snapshot(o.page);
  const { fileName, text } = await download(o.page);
  assert.equal(fileName, 'tempofoco-backup-2026-11-16.json');
  const b = JSON.parse(text);
  assert.equal(b.format, 'tempofoco-backup');
  assert.equal(b.version, 1);
  assert.deepEqual(Object.keys(b.keys).sort(), [...ACTIVE].sort());
  for (const k of ACTIVE.filter(k => k !== 'sched_v2')) assert.equal(b.keys[k], stored[k], k);
  assert.deepEqual(JSON.parse(b.keys.sched_v2), { player: JSON.parse(stored.sched_v2).player });
  for (const [k, t] of Object.entries(b.keys)) assert.equal(b.checksums[k], `sha256-${sha(t)}`, `resumo de ${k}`);
  assert.deepEqual(b.missing, []);
  assert.deepEqual(b.warnings, []);
  assert.match((await toast(o.page)).text, /Backup baixado: tempofoco-backup-2026-11-16\.json/);
  assert.deepEqual(o.errors, []);
  await o.ctx.close();
});

await test('backup: nenhum campo acadêmico antigo de sched_v2 vai para o arquivo', async () => {
  const o = await openConfig(fullProfile());
  const { text } = await download(o.page);
  const b = JSON.parse(text);
  assert.deepEqual(Object.keys(JSON.parse(b.keys.sched_v2)), ['player']);
  for (const f of Object.keys(LEGACY_ACADEMIC)) assert.ok(!text.includes(`\\"${f}\\"`), `campo ${f} vazou`);
  assert.ok(!text.includes('Artes') && !text.includes('1#0'), 'conteúdo acadêmico vazou');
  await o.ctx.close();
});

await test('backup: toda chave que o app grava está no arquivo, exceto a trava de aba', async () => {
  const o = await openConfig(fullProfile());
  const stored = Object.keys(await snapshot(o.page)).filter(k => k !== 'tf_owner');
  const { text } = await download(o.page);
  assert.deepEqual(stored.filter(k => !(k in JSON.parse(text).keys)), [], 'chave do app fora do backup');
  await o.ctx.close();
});

await test('backup: chave de outro projeto na mesma origem não entra', async () => {
  const o = await openConfig({ ...fullProfile(), outro_projeto_token: 'segredo-123' });
  const { text } = await download(o.page);
  assert.ok(!text.includes('segredo-123'));
  assert.ok(!('outro_projeto_token' in JSON.parse(text).keys));
  await o.ctx.close();
});

await test('backup: exportar não grava nada no armazenamento e não faz requisição de rede', async () => {
  const o = await openConfig(fullProfile());
  const before = await snapshot(o.page);
  await download(o.page);
  await o.page.waitForTimeout(300);
  assert.deepEqual(await snapshot(o.page), before);
  assert.deepEqual(o.externalRequests().filter(u => !u.startsWith('blob:')), []);
  await o.ctx.close();
});

await test('backup: perfil sem alguns dados lista as chaves ausentes, sem inventar conteúdo', async () => {
  const o = await openConfig({ sched_v2: { player: fullProfile().sched_v2.player }, diary_v1: [{ id: 'a', text: 'só isto', createdAt: '2026-11-15T12:00:00.000Z' }] });
  const b = JSON.parse((await download(o.page)).text);
  assert.ok('sched_v2' in b.keys && 'diary_v1' in b.keys);
  assert.ok(b.missing.includes('calendar_v1') && b.missing.includes('musculacao_sessoes_v1') && b.missing.includes('cardio_v1'));
  for (const k of b.missing) assert.ok(!(k in b.keys), k);
  await o.ctx.close();
});

// sched_v2 ilegível não é alcançável pela interface: sem jogador legível o
// app exige escolher a classe antes de tudo (e isso regrava sched_v2). Esse
// caso fica coberto pelo teste unitário de buildBackup.
await test('backup: jogador com dados inválidos é exportado como está, com aviso dos problemas', async () => {
  const profile = fullProfile();
  profile.sched_v2 = { ...profile.sched_v2, player: { ...profile.sched_v2.player, level: '7', xp: -30 } };
  const o = await openConfig(profile);
  const b = JSON.parse((await download(o.page)).text);
  assert.deepEqual(JSON.parse(b.keys.sched_v2), { player: profile.sched_v2.player }, 'sem correção');
  assert.deepEqual(b.warnings.map(w => w.code), ['invalid_player']);
  const t = await toast(o.page);
  assert.match(t.text, /dados inválidos/);
  assert.match(t.cls, /toast-err/);
  await o.ctx.close();
});

await test('backup: armazenamento bloqueado → aviso de erro e nenhum arquivo', async () => {
  const o = await openConfig(undefined, {
    chooseClass: true,
    initScript: () => Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new DOMException('negado', 'SecurityError'); } }),
  });
  assert.equal(await noDownload(o.page), true, 'baixou mesmo sem conseguir ler');
  const t = await toast(o.page);
  assert.match(t.text, /Não foi possível ler os dados deste navegador/);
  assert.match(t.cls, /toast-err/);
  await o.ctx.close();
});

await test('backup: falha ao gerar o arquivo para download → aviso de erro', async () => {
  const o = await openConfig(fullProfile(), { initScript: () => { URL.createObjectURL = () => { throw new Error('bloqueado'); }; } });
  assert.equal(await noDownload(o.page), true);
  assert.match((await toast(o.page)).text, /Não foi possível baixar o arquivo de backup/);
  await o.ctx.close();
});

await test('backup: sem Web Crypto → aviso de erro e nenhum arquivo', async () => {
  const o = await openConfig(fullProfile(), { initScript: () => { Object.defineProperty(crypto, 'subtle', { configurable: true, get: () => undefined }); } });
  assert.equal(await noDownload(o.page), true);
  assert.match((await toast(o.page)).text, /verificação do backup/);
  await o.ctx.close();
});

await test('backup: o botão aparece em Configurações, no celular sem rolagem horizontal', async () => {
  const o = await openConfig(fullProfile(), { viewport: { width: 390, height: 800 } });
  assert.ok(await o.page.locator('#config-view button:has-text("Baixar backup")').isVisible());
  assert.equal(await o.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await o.ctx.close();
});
