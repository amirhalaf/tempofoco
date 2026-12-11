// Infraestrutura dos testes E2E: servidor estático com o `http` nativo do Node
// (sem dependências novas) + contextos Playwright isolados — cada teste abre um
// perfil novo, nunca o navegador real do usuário.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { install, beginTest, passTest, failTest, finish } from './diagnostics.mjs';

install(chromium);   // trace e estado da máquina quando um teste falha

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js':   'text/javascript; charset=utf-8',
  '.mjs':  'text/javascript; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg':  'image/svg+xml',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico':  'image/x-icon',
};

let _server = null;
let _baseUrl = null;
let _browser = null;

/** Sobe o servidor numa porta livre e devolve a URL base. */
export async function startServer() {
  if (_baseUrl) return _baseUrl;
  _server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let file = path.normalize(path.join(ROOT, urlPath));
    if (!file.startsWith(ROOT)) { res.writeHead(403).end(); return; }
    if (urlPath.endsWith('/')) file = path.join(file, 'index.html');
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream' });
      res.end(data);
    });
  });
  await new Promise(resolve => _server.listen(0, '127.0.0.1', resolve));
  _baseUrl = `http://127.0.0.1:${_server.address().port}/`;
  return _baseUrl;
}

export async function browser() {
  if (_browser) return _browser;
  try {
    _browser = await chromium.launch();
  } catch (err) {
    console.error('\nNão foi possível abrir o Chromium do Playwright.');
    console.error('Instale o navegador uma vez com:  npx playwright install chromium\n');
    throw err;
  }
  return _browser;
}

export async function shutdown() {
  if (_browser) await _browser.close();
  if (_server) await new Promise(resolve => _server.close(resolve));
  _browser = null; _server = null; _baseUrl = null;
  finish();
}

/**
 * Abre o app num contexto novo.
 * @param {{ storage?: Object<string, any>, timezoneId?: string, clock?: string,
 *           viewport?: {width:number,height:number}, initScript?: Function, initArg?: any,
 *           expectState?: 'ready'|'locked'|'paused'|'error' }} opts
 *   storage é gravado no localStorage só no primeiro carregamento do contexto
 *   (recarregar a página não reescreve os dados).
 */
export async function open(opts = {}) {
  const base = await startServer();
  const b = await browser();
  const ctx = await b.newContext({
    viewport: opts.viewport ?? { width: 1280, height: 900 },
    timezoneId: opts.timezoneId ?? 'America/Sao_Paulo',
    locale: 'pt-BR',
  });
  if (opts.storage) {
    await ctx.addInitScript(s => {
      if (sessionStorage.getItem('__seeded')) return;
      for (const [k, v] of Object.entries(s)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
      sessionStorage.setItem('__seeded', '1');
    }, opts.storage);
  }
  if (opts.initScript) await ctx.addInitScript(opts.initScript, opts.initArg);
  const page = await ctx.newPage();
  const errors = [];
  // Toda requisição do contexto (página, scripts, imagens). As que não vão
  // para o servidor local dos testes são saída real para a rede.
  const requests = [];
  ctx.on('request', r => requests.push(r.url()));
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept());
  if (opts.clock) await page.clock.install({ time: new Date(opts.clock) });
  await page.goto(base);
  await waitForApp(page, opts.expectState);
  const externalRequests = () => requests.filter(u => !u.startsWith(base) && !u.startsWith('data:'));
  return { ctx, page, errors, base, requests, externalRequests };
}

/**
 * Espera a inicialização assíncrona terminar (AUD-05: o app só inicia depois
 * de obter o controle da aba). Sem `state`, aceita qualquer estado final.
 * @param {'ready'|'locked'|'paused'|'error'} [state]
 */
export async function waitForApp(page, state) {
  await page.waitForFunction(
    (s) => { const v = document.documentElement.dataset.appState; return s ? v === s : ['ready', 'locked', 'paused', 'error'].includes(v); },
    state,
  );
}

/**
 * O2 — percorre o onboarding do primeiro acesso pela interface: introdução →
 * caminho → classe. Usado pelos testes que começam num perfil sem classe.
 */
export async function finishOnboarding(page, { path = 'equilibrio', playerClass = 'mago' } = {}) {
  await page.click('#onboarding-modal .onb-start');
  await page.click(`#onboarding-modal .onb-path[data-path="${path}"]`);
  await page.click(`#onboarding-modal .onb-class[data-class="${playerClass}"]`);
}

/** Lê e desserializa uma chave do localStorage da página. */
/**
 * Abre o antigo módulo Musculação. Ele saiu da navegação (virou Treino), mas o
 * código e os dados ficaram: os testes que o protegem entram por aqui.
 */
export const openMusculacao = (page) => page.evaluate(() => window.navTo('musculacao'));
export const readLs = (page, key) => page.evaluate(k => JSON.parse(localStorage.getItem(k) ?? 'null'), key);

/** XP acumulado total (níveis anteriores + XP do nível atual). */
export const totalXp = p => (p.level * (p.level - 1) / 2) * 100 + p.xp;

// ── Mini runner (mesmo formato do tests/domain.test.js) ──────────────────────
let passed = 0;
let failed = 0;

export async function test(name, fn) {
  beginTest();
  try {
    await fn();
    console.log(`  ✓ ${name}`);
    passed++;
    passTest();
  } catch (err) {
    console.error(`  ✗ ${name}`);
    console.error(`    ${err.message.split('\n').join('\n    ')}`);
    failed++;
    await failTest(name, err);
  }
}

export const results = () => ({ passed, failed });
