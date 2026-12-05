// F8 — O roteiro completo da apresentação (presentation-scenario.mjs) rodando
// na MESMA montagem do `npm run demo`: o servidor local de scripts/
// static-server.mjs na porta 4321 e um perfil de navegador temporário criado
// por createProfile (scripts/demo.mjs), com o marcador da demonstração.
//
// Diferenças em relação ao `npm run demo`, só para rodar em teste:
//   - Chromium do Playwright, sem janela (o Edge do usuário não é aberto);
//   - o perfil fica numa pasta de teste própria (tf-f8-test-*) dentro da pasta
//     temporária, nunca na raiz dela: a limpeza apaga só essa pasta, que este
//     arquivo criou, depois de fechar o navegador.
// Nunca acessa o endereço pessoal (127.0.0.1:5500): o teste falha se alguma
// requisição sair de 127.0.0.1:4321.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { test, waitForApp } from './harness.mjs';
import { runPresentation } from './presentation-scenario.mjs';
import { startStaticServer } from '../../scripts/static-server.mjs';
import { createProfile, readMarker, DEMO_PORT, DEMO_URL, PREFIX } from '../../scripts/demo.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-f8-test-'));
const contexts = [];
const allRequests = [];
let srv = null;

/**
 * Mesmo contrato do harness.open, mas na montagem da demonstração: servidor
 * na porta 4321 e um perfil novo (com marcador) a cada abertura.
 */
async function openDemo(opts = {}) {
  srv ??= await startStaticServer({ port: DEMO_PORT });
  const profile = createProfile(root);
  assert.ok(readMarker(profile), 'perfil com o marcador da demonstração');
  const ctx = await chromium.launchPersistentContext(profile, {
    headless: true,
    viewport: opts.viewport ?? { width: 1280, height: 900 },
    timezoneId: opts.timezoneId ?? 'America/Sao_Paulo',
    locale: 'pt-BR',
  });
  contexts.push(ctx);
  if (opts.storage) {
    await ctx.addInitScript(s => {
      if (sessionStorage.getItem('__seeded')) return;
      for (const [k, v] of Object.entries(s)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
      sessionStorage.setItem('__seeded', '1');
    }, opts.storage);
  }
  const page = ctx.pages()[0] ?? await ctx.newPage();
  const requests = [];
  const errors = [];
  ctx.on('request', r => { requests.push(r.url()); allRequests.push(r.url()); });
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept());
  if (opts.clock) await page.clock.install({ time: new Date(opts.clock) });
  assert.equal(srv.url, DEMO_URL, 'servidor da demonstração em 127.0.0.1:4321');
  await page.goto(srv.url);
  await waitForApp(page, opts.expectState);
  // Além de "nada para a internet": nada fora do endereço da demonstração.
  const externalRequests = () => requests.filter(u => !u.startsWith(srv.url) && !u.startsWith('data:') && u !== 'about:blank');
  return { ctx, page, errors, base: srv.url, requests, externalRequests };
}

try {
  await runPresentation({ open: openDemo, where: ' — montagem da demonstração (127.0.0.1:4321, perfil temporário)' });

  await test('montagem da demonstração: um perfil novo por abertura, nada fora de 127.0.0.1:4321 e limpeza só da pasta do teste', async () => {
    const profiles = fs.readdirSync(root).filter(n => n.startsWith(PREFIX));
    assert.equal(profiles.length, 2, 'cada teste do roteiro abriu um perfil próprio');
    assert.ok(allRequests.length > 0);
    assert.deepEqual(allRequests.filter(u => !u.startsWith(DEMO_URL) && !u.startsWith('data:') && u !== 'about:blank'), [], 'nenhuma requisição fora da demonstração (nem para 127.0.0.1:5500)');
  });
} finally {
  for (const ctx of contexts) await ctx.close().catch(() => {});
  await srv?.close();
  // Só a pasta que este arquivo criou; o Chromium pode segurar arquivos por um instante após fechar.
  try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); } catch { /* o teste abaixo acusa */ }
}

await test('montagem da demonstração: a pasta temporária do teste foi removida e a porta 4321 liberada', async () => {
  assert.equal(fs.existsSync(root), false, 'pasta do teste removida');
  const again = await startStaticServer({ port: DEMO_PORT });   // porta livre de novo
  await again.close();
});
