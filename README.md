# TempoFoco

TempoFoco é uma plataforma de produtividade gamificada que transforma hábitos, tarefas e metas em uma experiência inspirada em sistemas de progressão de jogos.

## Funcionalidades

- 🎯 Gerenciamento de hábitos
- 📅 Organização de tarefas
- ⭐ Sistema de experiência (XP)
- 🔥 Sistema de ofensivas (Streaks)
- 🏆 Sistema de conquistas
- 📈 Evolução do usuário
- 📚 Gerenciamento de metas

## Objetivo

O TempoFoco é um projeto pessoal desenvolvido com o objetivo de tornar a produtividade mais motivadora por meio da gamificação. A proposta é incentivar a consistência na construção de hábitos, no cumprimento de tarefas e na evolução contínua do usuário utilizando mecânicas como experiência (XP), níveis, ofensivas, conquistas e metas.

O projeto continua em desenvolvimento e novas funcionalidades serão adicionadas conforme sua evolução.

## Como rodar

ES Modules exigem um servidor HTTP real — não execute via `file://`.

```bash
npm run serve
# abre http://localhost:3000
```

## Como testar

Testes unitários dos serviços de domínio (executados em Node.js):

```bash
npm test
```

## Arquitetura

```
shared/             — constantes e utilitários puros (zero imports locais)
domain/             — regras de negócio puras (sem DOM ou localStorage)
  entities/         — entidades do domínio
  services/         — algoritmos e regras de negócio
application/        — casos de uso e portas (Ports)
  ports/            — interfaces (StateRepository, Notifier, TimerDriver)
  useCases/         — orquestram Domain + Ports
adapters/
  driven/           — infraestrutura (localStorage, timer, notificações)
  driving/ui/       — interface do usuário
main.js             — composition root
```

A arquitetura segue o padrão **Hexagonal (Ports & Adapters)**, mantendo o domínio desacoplado da interface e da infraestrutura, facilitando manutenção, testes e evolução da aplicação.

## Regras de negócio

| # | Regra | Arquivo |
|---|-------|---------|
| 1 | Urgência = (prioW×3) + (diffW×2) + (30/diasRestantes) | `domain/services/urgencyCalculator.js` |
| 2 | Expandir tarefas em sessões por peso de etapa | `domain/services/taskExpander.js` |
| 3 | Slots livres = intervalos disponíveis na rotina (06:00–23:00) | `domain/services/slotCalculator.js` |
| 4 | targetPerDay = ceil(total / diasComTempo) | `domain/services/scheduleGenerator.js` |
| 5 | Energia: alta → pesquisa/escrita, média → leitura, baixa → revisão | `domain/services/unitPicker.js` |
| 6 | Não agendar antes de `task.taskStart` | `domain/services/unitPicker.js` |
| 7 | Ciclo de estado: pending → done → missed → pending | `domain/services/sessionStateMachine.js` |
| 8 | Reagendamento em slot livre (evitando conflitos) | `domain/services/rescheduler.js` |
| 9 | Nota: ≥70% verde, 50–69% amarelo, <50% vermelho | `domain/services/gradeAnalyzer.js` |
| 10 | Timer único com conclusão automática ao zerar | `adapters/driven/intervalTimerDriver.js` |
| 11 | Persistência em `localStorage` com prevenção de colisão de IDs | `adapters/driven/localStorageRepository.js` |

## Status do Projeto

🚧 **Em desenvolvimento**

O TempoFoco é um projeto pessoal de longo prazo e continuará recebendo novas funcionalidades, melhorias de arquitetura e aperfeiçoamentos na experiência do usuário.
