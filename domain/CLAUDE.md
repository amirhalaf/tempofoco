# CLAUDE.md — domain/

Camada de domínio pura: entidades e serviços de negócio. Zero dependências de DOM, localStorage ou qualquer adapter.

## Regra absoluta
Nenhum arquivo em `domain/` pode importar de `application/` ou `adapters/`. Pode importar apenas de `shared/` e de outros módulos dentro de `domain/`.

## entities/
Factories que criam objetos de domínio com valores padrão e validação:

| Arquivo | Factory | Campos principais |
|---------|---------|-------------------|
| `task.js` | `createTask(fields)` | `id, name, priority, difficulty, hours, stages[], color, colorIndex, deadline, taskStart` |
| `routineBlock.js` | `createRoutineBlock(fields)` | `id, name, cat, start, end, days[]` |
| `energySlot.js` | `createEnergySlot(fields)` | `id, start, end, level` — também exporta `DEFAULT_ENERGY_SLOTS` (7 faixas cobrindo 24h) |
| `session.js` | `createSession(fields)` | `id, taskId, taskName, color, stage, energy, startTime, endTime, sessionMins, date, rescheduled` — também exporta `SESSION_STATES` |
| `grade.js` | `createGrade(fields)` | `id, subject, value, maxValue, date` |

`isValidTask(task)` em `task.js` retorna `true` se `name.trim() && hours > 0`.

## services/
Serviços de domínio: funções puras que implementam as regras de negócio. Recebem dados, retornam dados. Nunca modificam estado global.

### Regras de negócio implementadas

**Regra #1 — Urgência** (`urgencyCalculator.js`)
```
urgency = (prioW × 3) + (diffW × 2) + (30 / diasRestantes)
```
`calcUrgency(task, examTimestamp)` — usa `deadline` da tarefa se definido, senão `examTimestamp`.

**Regra #2 — Expansão de tarefas** (`taskExpander.js`)
`expandTaskToUnits(task, sessionMins)` → `WorkUnit[]`
Distribui sessões proporcionalmente pelos pesos de `STAGE_CFG.w`. A última etapa absorbe o resto. Cada unit tem `{ taskId, taskName, color, stage, urgency, taskStart }`.

**Regra #3 — Slots livres** (`slotCalculator.js`)
`calcFreeSlots(routine, dayKey, dayStart, dayEnd)` → `FreeSlot[]`
Janela permitida: 06:00–23:00 (840 a 1380 min). Encontra gaps entre blocos de rotina do dia.

**Regra #4 — targetPerDay** (`scheduleGenerator.js`)
`targetPerDay = Math.ceil(totalSessions / daysWithTime)` — garante distribuição uniforme.

**Regra #5 — Alocação por energia** (`unitPicker.js` + `slotCalculator.js`)
`getEnergyAt(energy[], timeStr)` → `'alta'|'media'|'baixa'`
`ENERGY_PREF` mapeia nível → etapas preferidas. `pickBestUnit` prioriza units com stage compatível com a energia do slot.

**Regra #6 — taskStart** (`unitPicker.js`)
`pickBestUnit(queue, energyLevel, currentDateStr)` — ignora units onde `currentDateStr < unit.taskStart`.

**Regra #7 — Estado da sessão** (`sessionStateMachine.js`)
`nextSessionState(current)` — ciclo: `pending → done → missed → pending`

**Regra #8 — Reagendamento** (`rescheduler.js`)
`findFreeSlot(schedule, routine, fromDayIdx, sessionMins, breakMins, today)` — encontra slot livre evitando rotina E sessões existentes.
`buildRescheduledSession(original, slot, ...)` — cria cópia com `rescheduled: true`.

**Regra #9 — Classificação de notas** (`gradeAnalyzer.js`)
`gradePct(grade)` → número inteiro 0-100
`gradeLevel(pct)` → `{ cls, color }`: ≥70% `gd-good`, 50-69% `gd-avg`, <50% `gd-low`
`groupGradesBySubject(grades)` → `{ [subject]: { avg, count, lastScore } }`

**Algoritmo principal** (`scheduleGenerator.js`)
`generateSchedule({ tasks, routine, energy, cfg })` → `ScheduleDay[]`
Passos: ordenar por urgência → expandir em units → pré-calcular slots por dia → distribuir por targetPerDay → alocar com pickBestUnit.
