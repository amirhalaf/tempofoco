// F8 — Demonstração isolada e repetível do TempoFoco, sem internet.
//
// Uso:  npm run demo                 abre a demonstração
//       npm run demo -- --dry-run    só mostra o que faria (não cria, não apaga, não abre nada)
//       npm run demo -- --playwright usa o Chromium do Playwright (plano B)
//
// Dois ambientes que nunca se misturam (os dados do navegador ficam separados
// por endereço E por perfil):
//   • Uso pessoal:   http://127.0.0.1:5500  (Live Server ou `npm run serve:local`),
//                    no seu navegador de sempre. A demonstração nunca abre esse endereço.
//   • Demonstração:  http://127.0.0.1:4321, num perfil de navegador NOVO e temporário
//                    (pasta tempofoco-demo-* na pasta temporária do sistema). Cada
//                    execução começa do zero: jogador novo, com o onboarding.
//
// Limpeza de perfis antigos (só da demonstração), na abertura seguinte:
//   apaga uma pasta só se TODAS valerem —
//     1. está direto na pasta temporária do sistema e o nome começa com tempofoco-demo-;
//     2. é uma pasta de verdade (não atalho/junção/link);
//     3. tem o marcador .tempofoco-demo.json válido, criado por este script;
//     4. não está em uso: o processo que a criou já terminou, o navegador não
//        deixou a trava do perfil (lockfile / SingletonLock) e — a prova
//        decisiva no Windows — a pasta pode ser RENOMEADA: com o navegador
//        aberto, os arquivos do perfil ficam abertos e a renomeação falha.
//   Para apagar: renomeia (falhou → em uso, mantém), confere o marcador de novo
//   na pasta renomeada e só então apaga. Qualquer dúvida → mantém.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { startStaticServer, HOST, PERSONAL_PORT } from './static-server.mjs';

export const DEMO_PORT    = 4321;
export const DEMO_URL     = `http://${HOST}:${DEMO_PORT}/`;
export const PERSONAL_URL = `http://${HOST}:${PERSONAL_PORT}/`;
export const PREFIX       = 'tempofoco-demo-';
export const MARKER       = '.tempofoco-demo.json';
const MARKER_APP          = 'tempofoco-demo';
/** Arquivos de trava que o Chromium/Edge/Chrome mantém no perfil enquanto ele está aberto. */
const BROWSER_LOCKS       = ['lockfile', 'SingletonLock', 'SingletonCookie', 'SingletonSocket'];
/** Sufixo da pasta durante a exclusão (mantém o prefixo: se algo der errado, é reavaliada na próxima). */
const REMOVING            = '.removendo';

// ── Perfis ───────────────────────────────────────────────────────────────────

/** Cria um perfil novo com o marcador. @returns {string} caminho da pasta */
export function createProfile(tmpRoot = os.tmpdir()) {
  const dir = fs.mkdtempSync(path.join(tmpRoot, PREFIX));
  const marker = { app: MARKER_APP, version: 1, createdAt: new Date().toISOString(), launcherPid: process.pid };
  fs.writeFileSync(path.join(dir, MARKER), JSON.stringify(marker, null, 2));
  return dir;
}

/** Lê o marcador; `null` se ausente, ilegível ou de outro app. */
export function readMarker(dir) {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(dir, MARKER), 'utf8'));
    return m && m.app === MARKER_APP && m.version === 1 && Number.isInteger(m.launcherPid) ? m : null;
  } catch { return null; }
}

function _pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; }
  catch (err) { return err.code === 'EPERM'; }   // existe, só não podemos sinalizar
}

/**
 * Decide, sem apagar nada, o que fazer com cada pasta tempofoco-demo-* de `tmpRoot`.
 * @returns {Array<{ dir: string, action: 'delete'|'keep', reason: string }>}
 */
export function planCleanup(tmpRoot = os.tmpdir()) {
  let realRoot;
  try { realRoot = fs.realpathSync(tmpRoot); } catch { return []; }
  let names;
  try { names = fs.readdirSync(tmpRoot); } catch { return []; }
  return names.filter(n => n.startsWith(PREFIX)).map((name) => {
    const dir = path.join(tmpRoot, name);
    const keep = reason => ({ dir, action: 'keep', reason });
    let st;
    try { st = fs.lstatSync(dir); } catch { return keep('não deu para ler a pasta'); }
    if (st.isSymbolicLink() || !st.isDirectory()) return keep('não é uma pasta comum (atalho, junção ou arquivo)');
    try {
      if (path.dirname(fs.realpathSync(dir)) !== realRoot) return keep('fora da pasta temporária');
    } catch { return keep('não deu para confirmar o local'); }
    const marker = readMarker(dir);
    if (!marker) return keep('sem o marcador da demonstração');
    if (marker.launcherPid === process.pid || _pidAlive(marker.launcherPid)) return keep('em uso (a demonstração que a criou ainda está aberta)');
    const lock = BROWSER_LOCKS.find(f => { try { fs.lstatSync(path.join(dir, f)); return true; } catch { return false; } });
    if (lock) return keep(`em uso (o navegador mantém ${lock})`);
    return { dir, action: 'delete', reason: 'perfil antigo da demonstração, fora de uso' };
  });
}

/**
 * Apaga só as pastas marcadas 'delete' em `plan`, conferindo o marcador e a
 * trava de novo logo antes. Falha ao apagar (ex.: arquivo em uso) → mantém.
 * @returns {Array<{ dir: string, deleted: boolean, reason: string }>}
 */
export function runCleanup(plan) {
  return plan.filter(p => p.action === 'delete').map(({ dir }) => {
    const again = planCleanup(path.dirname(dir)).find(p => p.dir === dir);
    if (!again || again.action !== 'delete') return { dir, deleted: false, reason: again?.reason ?? 'sumiu antes de apagar' };
    // Renomear primeiro: no Windows falha se algum arquivo do perfil estiver
    // aberto (navegador em uso). Nada é apagado antes de passar por aqui.
    const doomed = `${dir}${REMOVING}`;
    try { fs.renameSync(dir, doomed); }
    catch (err) { return { dir, deleted: false, reason: `em uso, mantida (${err.code ?? err.message})` }; }
    if (!readMarker(doomed)) {
      try { fs.renameSync(doomed, dir); } catch { /* fica com o nome novo, ainda com o prefixo: será reavaliada */ }
      return { dir, deleted: false, reason: 'marcador mudou, mantida' };
    }
    try {
      fs.rmSync(doomed, { recursive: true, force: false, maxRetries: 0 });
      return { dir, deleted: true, reason: 'apagada' };
    } catch (err) {
      return { dir, deleted: false, reason: `não apagada (${err.code ?? err.message})` };
    }
  });
}

// ── Navegador ────────────────────────────────────────────────────────────────

/** Edge ou Chrome instalados (ou TEMPOFOCO_BROWSER). `null` se nenhum. */
export function findBrowser(env = process.env, exists = fs.existsSync) {
  if (env.TEMPOFOCO_BROWSER) return exists(env.TEMPOFOCO_BROWSER) ? env.TEMPOFOCO_BROWSER : null;
  const pf   = env.ProgramFiles || 'C:\\Program Files';
  const pf86 = env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const local = env.LOCALAPPDATA || '';
  const candidates = process.platform === 'win32'
    ? [
        path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        path.join(pf,   'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        path.join(pf,   'Google', 'Chrome', 'Application', 'chrome.exe'),
        path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
        local && path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      ]
    : process.platform === 'darwin'
      ? ['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
      : ['/usr/bin/microsoft-edge', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
  return candidates.find(c => c && exists(c)) ?? null;
}

/** Argumentos para abrir o navegador num perfil próprio, sem telas de primeiro uso. */
export function browserArgs(profileDir, url = DEMO_URL) {
  return [
    `--user-data-dir=${profileDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-sync',
    '--new-window',
    '--start-maximized',
    url,
  ];
}

// ── Execução ─────────────────────────────────────────────────────────────────

function _parse(argv) {
  return { dryRun: argv.includes('--dry-run'), playwright: argv.includes('--playwright') };
}

function _printPlan(plan) {
  if (plan.length === 0) { console.log('  (nenhum perfil antigo da demonstração)'); return; }
  for (const p of plan) console.log(`  ${p.action === 'delete' ? 'apagar' : 'manter'}  ${p.dir} — ${p.reason}`);
}

async function main() {
  const { dryRun, playwright } = _parse(process.argv.slice(2));
  const tmpRoot = os.tmpdir();
  const browser = playwright ? null : findBrowser();

  console.log('TempoFoco — demonstração isolada');
  console.log(`  Demonstração: ${DEMO_URL}  (perfil temporário novo, jogador novo)`);
  console.log(`  Uso pessoal:  ${PERSONAL_URL}  (não é aberto nem alterado aqui)`);
  console.log(`  Navegador:    ${browser ?? (playwright ? 'Chromium do Playwright (--playwright)' : 'nenhum encontrado → Chromium do Playwright')}`);
  console.log('Perfis antigos da demonstração:');
  const plan = planCleanup(tmpRoot);
  _printPlan(plan);

  if (dryRun) {
    console.log(`\n--dry-run: nada foi criado, apagado, servido ou aberto. Um perfil novo seria criado em ${path.join(tmpRoot, PREFIX + '…')}.`);
    return;
  }

  for (const r of runCleanup(plan)) console.log(`  ${r.deleted ? '✓' : '·'} ${r.dir} — ${r.reason}`);

  let srv;
  try {
    srv = await startStaticServer({ port: DEMO_PORT });
  } catch (err) {
    if (err.code === 'EADDRINUSE') {
      console.error(`\nA porta ${DEMO_PORT} já está em uso — talvez uma demonstração ainda esteja aberta. Feche-a (Ctrl+C no terminal dela) e tente de novo.`);
      process.exit(1);
    }
    throw err;
  }
  const profile = createProfile(tmpRoot);
  console.log(`\nServidor da demonstração no ar: ${srv.url}`);
  console.log(`Perfil desta demonstração: ${profile}`);

  const stop = async (code = 0) => { await srv.close(); process.exit(code); };
  process.on('SIGINT', () => stop(0));

  if (browser) {
    const child = spawn(browser, browserArgs(profile, srv.url), { stdio: 'ignore' });
    child.on('error', (err) => { console.error(`Não foi possível abrir o navegador (${err.message}). Abra ${srv.url} numa janela anônima.`); });
    // O servidor NÃO para quando esse processo termina: o Edge às vezes passa a
    // janela para outro processo e encerra o primeiro. Só para com Ctrl+C.
  } else {
    const { chromium } = await import('playwright');
    const ctx = await chromium.launchPersistentContext(profile, { headless: false, viewport: null, args: ['--start-maximized'] });
    const page = ctx.pages()[0] ?? await ctx.newPage();
    await page.goto(srv.url);
    ctx.on('close', () => { console.log('Navegador da demonstração fechado. Encerrando.'); stop(0); });
  }
  console.log('Ctrl+C para encerrar. Para começar do zero, feche e rode `npm run demo` de novo.');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
