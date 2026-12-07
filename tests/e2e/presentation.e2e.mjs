// F6 — Roteiro da apresentação pelo servidor dos testes (harness).
// O roteiro em si está em presentation-scenario.mjs; a mesma sequência roda
// também na montagem da demonstração em demo-presentation.e2e.mjs (F8).
import { open } from './harness.mjs';
import { runPresentation } from './presentation-scenario.mjs';

await runPresentation({ open });
