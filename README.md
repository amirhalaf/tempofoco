# Gerador Inteligente de Cronograma de Estudos

Aplicação single-page em JavaScript puro (sem bundler, sem frameworks) com arquitetura hexagonal (Ports & Adapters).

## Como rodar

ES modules exigem um servidor HTTP real — não abre via `file://`.

```bash
npm run serve
# abre http://localhost:3000
```

## Como testar

Testes unitários dos serviços de domínio (rodam em Node.js puro):

```bash
npm test
```

## Arquitetura

```
shared/             — constantes e utilitários puros (zero imports locais)
domain/             — regras de negócio puras (zero DOM/localStorage)
  entities/         — factories de objetos de domínio
  services/         — algoritmos: urgência, geração de cronograma, reagendamento...
application/        — casos de uso + interfaces de porta (ports)
  ports/            — StateRepository, Notifier, TimerDriver
  useCases/         — orquestra domain + ports via injeção de dependência
adapters/
  driven/           — implementações de infraestrutura (localStorage, toast, timer)
  driving/ui/       — renderers e controllers de interface
main.js             — composition root: única peça que conhece todas as camadas
```

Cada módulo tem seu próprio `CLAUDE.md` com regras e responsabilidades detalhadas.

## Regras de negócio

| # | Regra | Arquivo |
|---|-------|---------|
| 1 | Urgência = (prioW×3) + (diffW×2) + (30/diasRestantes) | `domain/services/urgencyCalculator.js` |
| 2 | Expandir tarefas em sessões por peso de etapa | `domain/services/taskExpander.js` |
| 3 | Slots livres = gaps na rotina, janela 06:00–23:00 | `domain/services/slotCalculator.js` |
| 4 | targetPerDay = ceil(total / diasComTempo) | `domain/services/scheduleGenerator.js` |
| 5 | Energia: alta→pesquisa/escrita, media→leitura, baixa→revisão | `domain/services/unitPicker.js` |
| 6 | Não agendar antes de task.taskStart | `domain/services/unitPicker.js` |
| 7 | Ciclo de estado: pending→done→missed→pending | `domain/services/sessionStateMachine.js` |
| 8 | Reagendamento em slot livre (evita rotina + sessões existentes) | `domain/services/rescheduler.js` |
| 9 | Nota: ≥70% verde, 50–69% amarelo, <50% vermelho | `domain/services/gradeAnalyzer.js` |
| 10 | Timer único, auto-done ao zerar, sem re-render no tick | `adapters/driven/intervalTimerDriver.js` |
| 11 | localStorage `sched_v2`, anti-colisão de ID no load | `adapters/driven/localStorageRepository.js` |
