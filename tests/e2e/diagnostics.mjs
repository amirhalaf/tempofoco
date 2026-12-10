// Diagnóstico das falhas E2E. Só observa: não muda limites de tempo, não repete
// testes e não altera o resultado de nenhum. Quando um teste falha, guarda numa
// pasta (fora do repositório; E2E_ARTIFACTS muda o lugar):
//  - falha.json: o erro, o estado da máquina e se cada página ainda respondia
//    e desenhava quadros — o que separa uma trava do navegador de um defeito;
//  - trace-N.zip: o registro de ações do Playwright
//    (npx playwright show-trace <arquivo>);
//  - tela-N.png: a tela, se a página ainda conseguir desenhar.
// O trace é o leve (sem quadros nem retratos do DOM), para não deixar a rodada
// mais lenta. E2E_TRACE=full grava tudo, quando for preciso investigar.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';

const FULL = process.env.E2E_TRACE === 'full';
const started = Date.now();
let runDir = null;
let failures = 0;
let tracked = [];        // contextos abertos desde o início do teste em andamento
const loop = monitorEventLoopDelay({ resolution: 20 });
loop.enable();

/** Pasta da rodada; só é criada na primeira falha (ou no primeiro contexto fechado no meio de um teste). */
function dir() {
  if (!runDir) {
    const base = process.env.E2E_ARTIFACTS ?? path.join(os.tmpdir(), 'tempofoco-e2e');
    runDir = path.join(base, new Date(started).toISOString().replace(/[:.]/g, '-') + `-${process.pid}`);
    fs.mkdirSync(runDir, { recursive: true });
  }
  return runDir;
}

const within = (promise, ms) => {
  let timer;
  return Promise.race([
    Promise.resolve(promise).then(v => ({ ok: true, v }), e => ({ ok: false, error: String(e?.message ?? e).split('\n')[0] })),
    new Promise(r => { timer = setTimeout(() => r({ ok: false, error: `sem resposta em ${ms} ms` }), ms); }),
  ]).finally(() => clearTimeout(timer));
};

let seq = 0;
/** Passa a registrar um contexto. Ao fechar no meio do teste, o trace é salvo antes. */
export async function track(ctx) {
  const t = { ctx, n: ++seq, closed: false, file: null };
  try {
    await ctx.tracing.start({ screenshots: FULL, snapshots: FULL, sources: false });
  } catch { return ctx; }
  t.save = async () => {
    if (t.saved) return;
    t.saved = true;
    const file = path.join(dir(), `trace-${t.n}.zip`);
    const r = await within(ctx.tracing.stop({ path: file }), 10000);
    if (r.ok) t.file = file;
  };
  const close = ctx.close.bind(ctx);
  ctx.close = async (...a) => { await t.save(); t.closed = true; return close(...a); };
  tracked.push(t);
  return ctx;
}

/** Todo contexto aberto por `chromium` (inclusive perfil persistente) é registrado. */
export function install(chromium) {
  const launch = chromium.launch.bind(chromium);
  chromium.launch = async (...a) => {
    const b = await launch(...a);
    const newContext = b.newContext.bind(b);
    b.newContext = async (...o) => track(await newContext(...o));
    return b;
  };
  const persistent = chromium.launchPersistentContext.bind(chromium);
  chromium.launchPersistentContext = async (...a) => track(await persistent(...a));
}

/** Estado da máquina: só números, nenhum dado pessoal. */
async function machine() {
  const cpu = () => os.cpus().reduce((s, c) => { const t = Object.values(c.times).reduce((a, b) => a + b, 0); return { idle: s.idle + c.times.idle, total: s.total + t }; }, { idle: 0, total: 0 });
  const a = cpu();
  await new Promise(r => setTimeout(r, 300));
  const b = cpu();
  const MB = n => Math.round(n / 1048576);
  return {
    memoriaLivreMB: MB(os.freemem()), memoriaTotalMB: MB(os.totalmem()),
    cpuPercent: Math.round(100 * (1 - (b.idle - a.idle) / Math.max(1, b.total - a.total))),
    nucleos: os.cpus().length,
    atrasoMaximoDoNodeMs: Math.round(loop.max / 1e6),
    rodadaHaSegundos: Math.round((Date.now() - started) / 1000),
    node: process.version, sistema: `${os.type()} ${os.release()}`,
  };
}

/** A página ainda executa JavaScript? E ainda desenha quadros? */
async function probe(page) {
  const js = await within(page.evaluate(() => ({
    estado: document.documentElement.dataset.appState ?? null,
    escopo: document.documentElement.dataset.storageScope ?? null,
    sobreposicao: [...document.querySelectorAll('.overlay')].filter(e => getComputedStyle(e).display !== 'none').map(e => e.id),
  })), 2000);
  const quadro = await within(page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))), 2000);
  const leitura = !js.ok ? 'página não responde (trava do navegador)'
    : !quadro.ok ? 'responde, mas não desenha quadros (ou relógio de teste parado)'
    : 'responde e desenha: trava já passou, ou falha real da aplicação/teste';
  return { url: page.url(), leitura, responde: js.ok, desenha: quadro.ok, app: js.v ?? null, erro: js.error ?? quadro.error ?? null };
}

/** Início de um teste: o que ficou do anterior deixa de contar. */
export function beginTest() {
  loop.reset();
  tracked = tracked.filter(t => !t.closed);
}

/** Teste passou: apaga os traces que ele gerou. */
export function passTest() {
  for (const t of tracked) if (t.closed && t.file) { try { fs.rmSync(t.file, { force: true }); } catch { /* fica na pasta temporária */ } }
  tracked = tracked.filter(t => !t.closed);
}

/** Teste falhou: guarda tudo. Nunca lança — o diagnóstico não pode mudar o resultado. */
export async function failTest(name, err) {
  try {
    const maquina = await machine();
    const out = path.join(dir(), `falha-${++failures}`);
    fs.mkdirSync(out, { recursive: true });
    const paginas = [];
    for (const t of tracked) {
      if (!t.closed) {
        for (const page of t.ctx.pages()) {
          const p = await probe(page);
          if (p.responde && p.desenha) {
            const png = path.join(out, `tela-${t.n}.png`);
            p.tela = (await within(page.screenshot({ path: png, timeout: 3000 }), 4000)).ok;
          }
          paginas.push(p);
        }
        await t.save();
      }
      if (t.file && fs.existsSync(t.file)) fs.renameSync(t.file, path.join(out, path.basename(t.file)));
    }
    tracked = [];
    fs.writeFileSync(path.join(out, 'falha.json'), JSON.stringify({ teste: name, quando: new Date().toISOString(), erro: String(err?.stack ?? err), maquina, paginas }, null, 2));
    console.error(`    diagnóstico: ${out}`);
    for (const p of paginas) console.error(`      página: ${p.leitura}`);
    console.error(`      máquina: ${maquina.memoriaLivreMB} MB livres, CPU ${maquina.cpuPercent}%, atraso do Node ${maquina.atrasoMaximoDoNodeMs} ms`);
  } catch (e) {
    console.error(`    (diagnóstico não pôde ser gravado: ${e.message})`);
  }
}

/** Fim da rodada: sem falhas, a pasta some. */
export function finish() {
  loop.disable();
  if (runDir && failures === 0) fs.rmSync(runDir, { recursive: true, force: true });
}
