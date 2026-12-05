// F8 — Preparação da apresentação: servidor sem internet, demonstração isolada
// e repetível, limpeza segura dos perfis temporários e recuperação do falso
// bloqueio de aba. Nada aqui abre o Edge/Chrome do usuário nem toca na pasta
// temporária real: a limpeza é testada numa pasta de teste própria.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { browser, finishOnboarding, readLs, test, waitForApp } from './harness.mjs';
import { startStaticServer, resolveInside, PROJECT_ROOT, HOST, PERSONAL_PORT } from '../../scripts/static-server.mjs';
import { createProfile, planCleanup, runCleanup, readMarker, browserArgs, findBrowser, DEMO_PORT, PREFIX, MARKER } from '../../scripts/demo.mjs';

const DEMO_SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'scripts', 'demo.mjs');

/** GET/POST cru (sem normalizar o caminho como o fetch faria). */
function raw(url, rawPath, method = 'GET') {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const req = http.request({ host: u.hostname, port: u.port, path: rawPath, method }, (res) => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end();
  });
}
/** Pasta de teste própria dentro da pasta temporária (nunca a raiz dela). */
const testRoot = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tf-f8-test-'));
/** Remove a pasta de teste; se o Chromium ainda segurar algo, tenta por alguns segundos. */
function _rmTestRoot(root) {
  try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); } catch { /* sobra na pasta temporária do teste, sem efeito */ }
}
/** PID de um processo que já terminou. */
const deadPid = () => spawnSync(process.execPath, ['-e', '0']).pid;
function markedDir(root, name, marker) {
  const dir = path.join(root, name);
  fs.mkdirSync(dir);
  if (marker !== undefined) fs.writeFileSync(path.join(dir, MARKER), typeof marker === 'string' ? marker : JSON.stringify(marker));
  fs.writeFileSync(path.join(dir, 'Preferences'), '{}');   // conteúdo qualquer de perfil
  return dir;
}
const validMarker = (pid = deadPid()) => ({ app: 'tempofoco-demo', version: 1, createdAt: '2026-12-07T20:00:00.000Z', launcherPid: pid });

// ── Servidor sem internet ────────────────────────────────────────────────────

await test('servidor local: entrega o app, só leitura, só em 127.0.0.1, sem sair da pasta nem mostrar arquivos ocultos', async () => {
  const srv = await startStaticServer({ port: 0 });
  try {
    assert.equal(srv.server.address().address, HOST, 'escuta só no próprio computador');
    const home = await raw(srv.url, '/');
    assert.equal(home.status, 200);
    assert.match(home.type, /text\/html/);
    assert.match(home.body, /<title>TempoFoco<\/title>/);
    assert.match((await raw(srv.url, '/main.js')).type, /text\/javascript/, 'módulos com o tipo certo');
    assert.match((await raw(srv.url, '/style.css')).type, /text\/css/);
    assert.equal((await raw(srv.url, '/nao-existe.js')).status, 404);
    // Tentativas de sair da pasta: nunca 200 (o Node já normaliza parte delas
    // para dentro da pasta → 404; as que sobram são barradas → 403).
    for (const p of ['/%2e%2e/%2e%2e/Windows/win.ini', '/..%2F..%2Fpackage.json', '/..%5C..%5Cpackage.json', '/%2e%2e%5cREADME.md', '/a%00b', '/C:%5CWindows%5Cwin.ini', '/..%5C..%5C..%5CWindows%5Cwin.ini']) {
      const r = await raw(srv.url, p);
      assert.notEqual(r.status, 200, `não serve: ${p}`);
      assert.ok([403, 404].includes(r.status), `${p} → ${r.status}`);
    }
    for (const p of ['/..%2F..%2Fpackage.json', '/..%5C..%5Cpackage.json', '/a%00b']) assert.equal((await raw(srv.url, p)).status, 403, `barrado: ${p}`);
    for (const p of ['/.git/config', '/.git/HEAD', '/.claude/settings.json', '/%2egit/HEAD']) assert.equal((await raw(srv.url, p)).status, 403, `oculto: ${p}`);
    assert.equal((await raw(srv.url, '/index.html', 'POST')).status, 405, 'não aceita gravação');
    assert.equal((await raw(srv.url, '/index.html', 'PUT')).status, 405);
    assert.equal((await raw(srv.url, '/index.html', 'HEAD')).status, 200);
    assert.equal(resolveInside(PROJECT_ROOT, '/scripts/../index.html'), path.join(PROJECT_ROOT, 'index.html'), 'dentro da pasta continua valendo');
  } finally { await srv.close(); }
});

await test('servidor local: porta ocupada → avisa e para, nunca troca de porta sozinho', async () => {
  const a = await startStaticServer({ port: 0 });
  const port = a.server.address().port;
  try {
    await assert.rejects(startStaticServer({ port }), err => err.code === 'EADDRINUSE');
    const r = spawnSync(process.execPath, [path.join(PROJECT_ROOT, 'scripts', 'static-server.mjs'), '--port', String(port)], { encoding: 'utf8', timeout: 15000 });
    assert.equal(r.status, 1, 'o comando sai com erro');
    assert.match(r.stderr, /já está em uso/);
    assert.match(r.stderr, /não troca de porta sozinho/);
  } finally { await a.close(); }
  assert.equal(PERSONAL_PORT, 5500, 'endereço do uso pessoal: 127.0.0.1:5500');
});

await test('app pelo servidor local: abre pronto, com onboarding, sem nenhuma requisição externa nem erro', async () => {
  const srv = await startStaticServer({ port: 0 });
  const b = await browser();
  const ctx = await b.newContext({ locale: 'pt-BR' });
  const requests = [];
  ctx.on('request', r => requests.push(r.url()));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  try {
    await page.goto(srv.url);
    await waitForApp(page, 'ready');
    assert.ok(await page.isVisible('#onboarding-modal'), 'perfil novo → onboarding');
    await finishOnboarding(page, { path: 'inteligencia', playerClass: 'mago' });
    assert.equal((await readLs(page, 'sched_v2')).player.focusPath, 'inteligencia');
    assert.deepEqual(requests.filter(u => !u.startsWith(srv.url) && !u.startsWith('data:')), [], 'nada saiu para a internet');
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); await srv.close(); }
});

// ── Isolamento e repetição ───────────────────────────────────────────────────

await test('isolamento: a demonstração (outro endereço) não lê nem altera os dados do endereço pessoal, nem no mesmo navegador', async () => {
  const personal = await startStaticServer({ port: 0 });
  const demo     = await startStaticServer({ port: 0 });
  const b = await browser();
  const ctx = await b.newContext({ locale: 'pt-BR' });   // MESMO perfil para os dois: o pior caso
  try {
    const PLAYER = { name: 'Amir', playerClass: 'guerreiro', level: 9, xp: 420, hasChosenClass: true, focusPath: 'saude' };
    const pPage = await ctx.newPage();
    await pPage.goto(personal.url);
    await pPage.evaluate(p => { localStorage.setItem('sched_v2', JSON.stringify({ player: p })); localStorage.setItem('theme', 'dark'); }, PLAYER);
    await pPage.reload();
    await waitForApp(pPage, 'ready');
    const snap = page => page.evaluate(() => Object.fromEntries(Object.keys(localStorage).filter(k => k !== 'tf_owner').sort().map(k => [k, localStorage.getItem(k)])));
    const before = await snap(pPage);
    await pPage.close();

    const dPage = await ctx.newPage();
    await dPage.goto(demo.url);
    await waitForApp(dPage, 'ready');
    assert.ok(await dPage.isVisible('#onboarding-modal'), 'a demonstração não enxerga o jogador pessoal');
    await finishOnboarding(dPage, { path: 'inteligencia', playerClass: 'mago' });
    await dPage.click('#inicio-water-card .wh-preset-btn >> nth=2');
    await dPage.close();

    const again = await ctx.newPage();
    await again.goto(personal.url);
    await waitForApp(again, 'ready');
    assert.deepEqual(await snap(again), before, 'dados pessoais idênticos depois da demonstração');
    assert.equal(await again.isVisible('#onboarding-modal'), false);
  } finally { await ctx.close(); await personal.close(); await demo.close(); }
});

await test('repetição: cada perfil novo da demonstração começa do zero, com o onboarding, sem herdar a execução anterior', async () => {
  const srv = await startStaticServer({ port: 0 });
  const root = testRoot();
  try {
    for (const run of [1, 2]) {
      const dir = createProfile(root);
      const ctx = await chromium.launchPersistentContext(dir, { headless: true });
      const page = ctx.pages()[0] ?? await ctx.newPage();
      await page.goto(srv.url);
      await waitForApp(page, 'ready');
      assert.ok(await page.isVisible('#onboarding-modal'), `execução ${run}: onboarding`);
      assert.equal(await page.evaluate(() => localStorage.getItem('sched_v2')), null, `execução ${run}: sem dados anteriores`);
      await finishOnboarding(page, { path: 'saude', playerClass: 'guerreiro' });
      await ctx.close();
    }
    const dirs = fs.readdirSync(root).filter(n => n.startsWith(PREFIX));
    assert.equal(dirs.length, 2, 'uma pasta nova por execução');
  } finally { await srv.close(); _rmTestRoot(root); }
});

// ── Limpeza segura ───────────────────────────────────────────────────────────

await test('limpeza: só apaga perfis da demonstração com marcador válido e fora de uso; o resto fica intacto', async () => {
  const root = testRoot();
  try {
    const old       = markedDir(root, `${PREFIX}antigo`, validMarker());
    const noMarker  = markedDir(root, `${PREFIX}sem-marcador`);
    const badJson   = markedDir(root, `${PREFIX}marcador-quebrado`, '{quebrado');
    const otherApp  = markedDir(root, `${PREFIX}outro-app`, { ...validMarker(), app: 'outro' });
    const running   = markedDir(root, `${PREFIX}demo-aberta`, validMarker(process.pid));
    const locked    = markedDir(root, `${PREFIX}navegador-aberto`, validMarker());
    fs.writeFileSync(path.join(locked, 'lockfile'), '');
    const unrelated = markedDir(root, 'outra-pasta-qualquer', validMarker());
    fs.writeFileSync(path.join(root, `${PREFIX}arquivo.txt`), 'não é pasta');
    let junction = null;
    try {
      const target = markedDir(root, 'alvo-da-juncao', validMarker());
      junction = path.join(root, `${PREFIX}juncao`);
      fs.symlinkSync(target, junction, 'junction');
    } catch { junction = null; }   // sem permissão para criar junção: esse caso fica de fora

    const plan = planCleanup(root);
    const actionOf = dir => plan.find(p => p.dir === dir)?.action;
    assert.equal(actionOf(old), 'delete');
    for (const d of [noMarker, badJson, otherApp, running, locked]) assert.equal(actionOf(d), 'keep', `mantém ${path.basename(d)}`);
    assert.equal(actionOf(unrelated), undefined, 'pasta de outro nome nem entra na lista');
    if (junction) assert.equal(actionOf(junction), 'keep', 'junção/atalho nunca é seguida');
    assert.match(plan.find(p => p.dir === running).reason, /em uso/);
    assert.match(plan.find(p => p.dir === locked).reason, /lockfile/);

    const result = runCleanup(plan);
    assert.deepEqual(result.map(r => [path.basename(r.dir), r.deleted]), [[`${PREFIX}antigo`, true]]);
    assert.equal(fs.existsSync(old), false);
    for (const d of [noMarker, badJson, otherApp, running, locked, unrelated]) assert.ok(fs.existsSync(path.join(d, 'Preferences')), `intacta: ${path.basename(d)}`);
    if (junction) assert.ok(fs.existsSync(path.join(root, 'alvo-da-juncao', 'Preferences')), 'o alvo da junção ficou intacto');
  } finally { _rmTestRoot(root); }
});

await test('limpeza: confere o marcador de novo logo antes de apagar (se mudou, mantém)', async () => {
  const root = testRoot();
  try {
    const dir = markedDir(root, `${PREFIX}trocado`, validMarker());
    const plan = planCleanup(root);
    assert.equal(plan[0].action, 'delete');
    fs.writeFileSync(path.join(dir, MARKER), JSON.stringify({ app: 'outro' }));   // muda entre o plano e a exclusão
    const [r] = runCleanup(plan);
    assert.equal(r.deleted, false);
    assert.ok(fs.existsSync(dir), 'mantida');
  } finally { _rmTestRoot(root); }
});

await test('limpeza: perfil com o navegador (Chromium) aberto nunca é apagado — nem um arquivo; depois de fechar, é', async () => {
  const root = testRoot();
  try {
    const dir = path.join(root, `${PREFIX}aberto`);
    // Sem janela, o Chromium não deixa "lockfile" no Windows: o pior caso para
    // a limpeza. Marcador válido e processo criador já encerrado.
    const ctx = await chromium.launchPersistentContext(dir, { headless: true });
    const page = ctx.pages()[0] ?? await ctx.newPage();
    await page.goto('about:blank');
    fs.writeFileSync(path.join(dir, MARKER), JSON.stringify(validMarker()));
    // Sentinelas próprias (o navegador mexe no cache sozinho; estas, nada além da limpeza mexeria)
    const sentinels = [path.join(dir, 'sentinela.txt'), path.join(dir, 'Default', 'sentinela.txt')];
    for (const p of sentinels) fs.writeFileSync(p, 'fica');
    const plan = planCleanup(root);
    const [r] = runCleanup(plan);
    assert.equal(r.deleted, false, 'navegador aberto → não apaga');
    assert.match(r.reason, /em uso/);
    assert.ok(fs.existsSync(path.join(dir, MARKER)), 'marcador intacto');
    for (const p of sentinels) assert.ok(fs.existsSync(p), `não apagado: ${path.relative(dir, p)}`);
    assert.deepEqual(fs.readdirSync(root), [`${PREFIX}aberto`], 'nada renomeado');
    await ctx.close();
    // Logo depois de fechar, o Chromium ainda segura arquivos por um instante:
    // enquanto isso a limpeza MANTÉM a pasta (seguro) e, solto, apaga.
    let after;
    for (const t0 = Date.now(); Date.now() - t0 < 20000;) {
      [after] = runCleanup(planCleanup(root));
      if (after.deleted) break;
      assert.match(after.reason, /em uso/, 'enquanto não solta, só mantém');
      assert.ok(fs.existsSync(path.join(dir, MARKER)), 'marcador intacto enquanto espera');
      await new Promise(r => setTimeout(r, 250));
    }
    assert.equal(after.deleted, true, 'fechado → apaga');
    assert.deepEqual(fs.readdirSync(root), [], 'nem a pasta renomeada fica');
  } finally { _rmTestRoot(root); }
});

await test('--dry-run: não cria, não apaga, não serve e não abre nada', async () => {
  const root = testRoot();
  try {
    const old = markedDir(root, `${PREFIX}antigo`, validMarker());
    const before = fs.readdirSync(root).sort();
    const env = { ...process.env, TEMP: root, TMP: root, TMPDIR: root, TEMPOFOCO_BROWSER: process.execPath };
    const r = spawnSync(process.execPath, [DEMO_SCRIPT, '--dry-run'], { encoding: 'utf8', env, timeout: 15000 });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /--dry-run: nada foi criado, apagado, servido ou aberto/);
    assert.match(r.stdout, new RegExp(`apagar\\s+.*${PREFIX}antigo`), 'mostra o que apagaria');
    assert.match(r.stdout, /127\.0\.0\.1:4321/);
    assert.match(r.stdout, /127\.0\.0\.1:5500.*não é aberto nem alterado/);
    assert.deepEqual(fs.readdirSync(root).sort(), before, 'nenhuma pasta criada ou apagada');
    assert.ok(fs.existsSync(path.join(old, 'Preferences')));
    const busy = await new Promise((resolve) => {
      const s = http.createServer().once('error', () => resolve(true)).listen(DEMO_PORT, HOST, () => s.close(() => resolve(false)));
    });
    assert.equal(busy, false, 'o dry-run não deixou servidor na porta da demonstração');
  } finally { _rmTestRoot(root); }
});

await test('navegador da demonstração: perfil próprio, sem telas de primeiro uso, abrindo só o endereço da demonstração', async () => {
  const args = browserArgs('C:\\tmp\\tempofoco-demo-x');
  assert.equal(args[0], '--user-data-dir=C:\\tmp\\tempofoco-demo-x');
  for (const a of ['--no-first-run', '--no-default-browser-check', '--disable-sync']) assert.ok(args.includes(a), a);
  assert.equal(args.at(-1), 'http://127.0.0.1:4321/');
  assert.ok(!args.some(a => a.includes(':5500')), 'nunca abre o endereço pessoal');
  assert.equal(findBrowser({ TEMPOFOCO_BROWSER: 'C:\\nao\\existe.exe' }, () => false), null, 'navegador indicado inexistente → plano B');
  assert.equal(findBrowser({ TEMPOFOCO_BROWSER: 'C:\\x\\edge.exe' }, p => p === 'C:\\x\\edge.exe'), 'C:\\x\\edge.exe');
  const root = testRoot();
  try {
    const marker = readMarker(createProfile(root));
    assert.equal(marker.app, 'tempofoco-demo');
    assert.equal(marker.launcherPid, process.pid);
  } finally { _rmTestRoot(root); }
});

// ── Falso bloqueio de aba durante a demonstração ─────────────────────────────

await test('falso bloqueio de aba na demonstração: "Usar nesta aba" recupera, sem perder nada e sem repetir o onboarding', async () => {
  const srv = await startStaticServer({ port: 0 });
  const b = await browser();
  const ctx = await b.newContext({ locale: 'pt-BR' });
  try {
    const A = await ctx.newPage();
    await A.goto(srv.url);
    await waitForApp(A, 'ready');
    await finishOnboarding(A, { path: 'inteligencia', playerClass: 'mago' });
    await A.click('#inicio-water-card .wh-preset-btn >> nth=2');   // +1 L
    const saved = await A.evaluate(() => localStorage.getItem('sched_v2'));
    const B = await ctx.newPage();
    await B.goto(srv.url);
    await waitForApp(B, 'locked');
    assert.ok(await B.isVisible('#tab-lock'), 'tela "aberto em outra aba"');
    await A.close();                                                 // a outra aba já não existe: o bloqueio ficou "falso"
    await B.click('#tab-lock button:has-text("Usar nesta aba")');
    await B.waitForFunction(() => document.documentElement.dataset.appState === 'ready');
    assert.equal(await B.isVisible('#tab-lock'), false);
    assert.equal(await B.isVisible('#onboarding-modal'), false, 'onboarding não volta');
    assert.equal(await B.evaluate(() => localStorage.getItem('sched_v2')), saved, 'nada perdido');
    assert.match(await B.textContent('#inicio-path'), /Caminho da Inteligência/);
  } finally { await ctx.close(); await srv.close(); }
});
