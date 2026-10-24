// Executa todas as suítes tests/e2e/*.e2e.mjs em sequência.
// Uso: npm run test:e2e   (requer `npx playwright install chromium` uma vez)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { results, shutdown } from './harness.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const only = process.argv[2];
const suites = fs.readdirSync(dir)
  .filter(f => f.endsWith('.e2e.mjs') && (!only || f.includes(only)))
  .sort();

try {
  for (const file of suites) {
    console.log(`\n[${file}]`);
    await import(pathToFileURL(path.join(dir, file)).href);
  }
} finally {
  await shutdown();
}

const { passed, failed } = results();
console.log(`\n${passed + failed} testes E2E: ${passed} ✓  ${failed} ✗`);
if (failed > 0) process.exit(1);
