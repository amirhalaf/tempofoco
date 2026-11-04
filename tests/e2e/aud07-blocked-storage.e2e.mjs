// AUD-07 — com o armazenamento bloqueado pelo navegador, o app nem abria.
import assert from 'node:assert/strict';
import { open, test } from './harness.mjs';

// Navegadores com "bloquear todos os cookies" lançam SecurityError ao acessar window.localStorage.
const blockStorage = () => {
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    get() { throw new DOMException('O acesso ao armazenamento foi negado.', 'SecurityError'); },
  });
};

const openBlocked = async (opts = {}) => {
  const opened = await open({ initScript: blockStorage, ...opts });
  opened.page.setDefaultTimeout(5000);
  return opened;
};

await test('armazenamento bloqueado: o app abre o Início completo, sem erros', async () => {
  const { ctx, page, errors } = await openBlocked({ clock: '2026-10-24T10:00:00-03:00' });
  assert.ok(await page.locator('#inicio-view').isVisible());
  assert.match(await page.textContent('#inicio-greeting'), /Bom dia/);
  assert.ok(await page.locator('#inicio-water-card .wh-preset-btn').count() > 0, 'card da Água desenhado');
  assert.match(await page.getAttribute('html', 'data-theme') ?? '', /^(dark|light)$/, 'tema aplicado');
  assert.deepEqual(errors, []);
  await ctx.close();
});

// LIMITAÇÃO CONHECIDA, fora do escopo do AUD-07 (pendência separada):
// com o localStorage bloqueado, as operações baseadas em repositório —
// hábitos (água, leitura...), livros, resenhas, exercícios, fichas e treinos —
// não funcionam nem durante a sessão. Os casos de uso releem o repositório a
// cada operação (repository.load()), que devolve vazio; por exemplo,
// "+250ml" continua mostrando 0/2000 ml, sem aviso. Por isso este teste não
// verifica lançamentos de hábito. Correção prevista: armazenamento em memória
// + aviso de que nada será salvo (junto com o AUD-06).
await test('armazenamento bloqueado: navegação e troca de tema funcionam na sessão', async () => {
  const { ctx, page, errors } = await openBlocked();
  // sem dados salvos é o primeiro acesso: o seletor de classe abre por cima
  await page.click('#class-picker-modal .class-option:has-text("Mago")');
  for (const [view, sel] of [['saude', '#saude-view'], ['missoes', '#missions-view'], ['perfil', '#perfil-view'], ['dashboard', '#inicio-view']]) {
    await page.click(`#sidebar .nav-item[data-view="${view}"]`);
    assert.ok(await page.locator(sel).isVisible(), `tela ${view}`);
  }
  await page.click('#sidebar .nav-item[data-view="config"]');
  assert.ok(await page.locator('#config-view').isVisible(), 'Configurações');
  const other = (await page.getAttribute('html', 'data-theme')) === 'dark' ? 'light' : 'dark';
  await page.locator(`input[name="cfg-theme"][value="${other}"]`).check();
  assert.equal(await page.getAttribute('html', 'data-theme'), other, 'tema trocado');
  await page.click('#sidebar .nav-item[data-view="dashboard"]');
  assert.ok(await page.locator('#inicio-view').isVisible(), 'sessão continua de pé depois do tema');
  assert.deepEqual(errors, []);
  await ctx.close();
});
