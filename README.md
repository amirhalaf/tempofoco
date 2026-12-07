# TempoFoco

TempoFoco é uma plataforma de produtividade gamificada que transforma hábitos, tarefas e metas em uma experiência inspirada em sistemas de progressão de jogos. O que você registra no dia a dia (hábitos, leitura e treinos) rende XP, níveis e ofensivas para um personagem no estilo RPG.

Roda no navegador, sem conta e sem servidor de dados: tudo fica salvo no `localStorage` do próprio navegador. É feito em HTML, CSS e JavaScript puro, sem frameworks e sem etapa de build, com arquitetura hexagonal (Ports & Adapters).

## Funcionalidades

- 🎯 Gerenciamento de hábitos (água, leitura, academia e creatina)
- 📅 Calendário de eventos e anotações
- ⭐ Sistema de experiência (XP) e níveis
- 🔥 Sistema de ofensivas (Streaks)
- 🏃 Cardio: corridas e caminhadas, com evolução semanal (sem XP)
- 📈 Evolução do usuário e dos treinos
- 📚 Gerenciamento de metas de leitura

| Tela | O que faz |
|------|-----------|
| **Início** | Saudação, selo do caminho de desenvolvimento, resumo do dia, cartão do personagem e atalhos para Água e Leitura, na ordem do caminho escolhido |
| **Calendário** | Eventos por dia (prova, trabalho, entrega ou meta), com os hábitos cumpridos e o resumo de cada dia |
| **Missões** | Missões diárias dos hábitos, com resgate de XP e na ordem do caminho escolhido, e a meta anual de leitura |
| **Saúde** | Água, Academia e Creatina, com meta diária e ofensiva; Cardio (corrida e caminhada) com histórico, edição e evolução semanal |
| **Biblioteca** | Estante de livros, progresso por páginas, resenhas, Estante da Meta Anual e Diário do Leitor |
| **Musculação** | Catálogo de exercícios, fichas de treino, registro de séries e evolução por exercício |
| **Perfil** | Classe, nível, XP, ofensivas e recordes, livros concluídos no ano |
| **Anotações** | Até 100 anotações livres: criar, editar e excluir |
| **Configurações** | Tema escuro ou claro; caminho de desenvolvimento; ligar e desligar cada hábito; baixar um backup local em JSON |

**Personagem:** há três classes (Guerreiro, Mago e Arqueiro). O XP vem do progresso diário nos hábitos, do resgate das missões diárias e de um bônus único de 100 XP por livro concluído. Subir do nível N para o seguinte exige N × 100 XP.

**Primeiro acesso e caminho de desenvolvimento:** no primeiro acesso, um onboarding em estilo RPG apresenta o app e pede duas escolhas, gravadas juntas:

1. **Caminho de desenvolvimento**, o que você quer desenvolver primeiro:
   - ❤️ **Saúde**: musculação, saúde, água, academia e creatina.
   - 📘 **Inteligência**: biblioteca e leitura.
   - ⚖️ **Equilíbrio**: as duas coisas ao mesmo tempo. Mantém a ordem padrão.
2. **Classe** do personagem. O caminho sugere uma (Saúde → Guerreiro, Inteligência → Mago, Equilíbrio → Arqueiro), mas qualquer uma pode ser escolhida.

Caminho e classe são independentes. A classe é a identidade do personagem (ícone, cor, títulos). O caminho só decide o que aparece primeiro:

- No Início, os atalhos e os cartões de hábito do caminho sobem e ganham a etiqueta "🧭 Seu caminho". Um selo mostra o caminho atual.
- Nas Missões, as missões diárias do caminho vêm primeiro.

Nada fica escondido ou bloqueado, e o caminho não mexe em XP, níveis, recompensas nem hábitos. Dá para trocar de caminho a qualquer momento em **Configurações**, sem custo. Trocar a classe mantém o caminho, e trocar o caminho mantém a classe.

Quem já usava o app antes do onboarding não é obrigado a escolher nem perde nada. O Início mostra um convite discreto para escolher um caminho em Configurações, e ele some depois da escolha.

O caminho fica no campo `focusPath` do personagem, dentro da chave `sched_v2`. Não há chave nova, e o backup já o inclui. Detalhes na Regra #28.

## Objetivo

O TempoFoco é um projeto pessoal desenvolvido com o objetivo de tornar a produtividade mais motivadora por meio da gamificação. A proposta é incentivar a consistência na construção de hábitos, no cumprimento de metas e na evolução contínua do usuário utilizando mecânicas como experiência (XP), níveis, ofensivas e metas.

O projeto continua em desenvolvimento e novas funcionalidades serão adicionadas conforme sua evolução.

## Requisitos

- **Node.js 20 ou superior**, com npm. A suíte completa foi validada nas versões 20 e 24.
- Internet na primeira execução de `npm run serve`, que baixa o pacote `serve` via `npx`.
- Um navegador atual. Sem a API Web Locks, a proteção contra duas abas abertas fica parcial, e o app avisa.

## Instalação e execução

Na pasta do projeto:

```bash
npm ci
npm run serve
```

Depois abra `http://localhost:3000`. Se a porta estiver ocupada, o `serve` escolhe outra e mostra o endereço no terminal.

O app usa ES modules e precisa de um servidor HTTP: abrir o `index.html` direto (`file://`) não funciona. Ele não tem dependências em tempo de execução; o `npm ci` só instala o Playwright, usado nos testes.

## Testes

```bash
npm test                          # testes unitários, em Node puro
npx playwright install chromium   # uma vez, antes dos testes E2E
npm run test:e2e                  # testes no navegador (Playwright + Chromium)
npm run test:e2e -- aud01         # só as suítes com "aud01" no nome do arquivo
```

Os testes E2E sobem um servidor próprio em porta livre e usam perfis de navegador isolados. Eles nunca tocam nos dados do seu navegador.

## Arquitetura

```
index.html          — marcação; carrega style.css e main.js
style.css           — todos os estilos
main.js             — composition root: única peça que conhece todas as camadas
shared/             — constantes e utilitários puros (sem imports locais)
domain/             — regras de negócio puras (sem DOM nem localStorage)
  entities/         — fábricas dos objetos de domínio
  services/         — cálculos e validações
application/        — casos de uso e portas
  ports/            — contratos StateRepository e Notifier
  useCases/         — orquestram o domínio e as portas por injeção de dependência
adapters/
  driven/           — infraestrutura: repositórios, toast, controle de aba
  driving/ui/       — renderers e controllers da interface
tests/              — domain.test.js (unitários) e e2e/ (navegador)
```

As dependências apontam para dentro: `adapters` → `application` → `domain` → `shared`. Cada módulo tem um `CLAUDE.md` com suas regras e responsabilidades.

## Regras de negócio

A numeração é estável e o código a cita (por exemplo, "Regra #13"). As regras 1–10 e 21 pertenciam ao sistema acadêmico e foram removidas; os números não são reaproveitados.

| # | Regra | Onde |
|---|-------|------|
| 11 | Estado principal em `sched_v2`; o contador de IDs sobe acima dos IDs salvos ao carregar | `adapters/driven/localStorageRepository.js`, `shared/utils.js` |
| 12 | Conclusão de livro e bônus único de XP têm uma só fonte de verdade | `domain/services/bookProgressCalculator.js` |
| 13 | Resenhas: texto obrigatório, página opcional; nunca dão XP | `domain/services/reviewValidator.js` |
| 14 | Estante da Meta Anual: seleção por ano, independente da contagem automática | `domain/services/annualGoalShelf.js` |
| 15 | Diário do Leitor: derivado dos registros do hábito Leitura | `domain/services/readingHistoryAnalyzer.js` |
| 16 | Catálogo de exercícios: base fixa mais customizados; arquivar é o padrão seguro | `domain/services/exerciseCatalogFilter.js` |
| 17 | Fichas de treino: dados inválidos são recusados, nunca corrigidos em silêncio | `domain/services/workoutPlanValidator.js` |
| 18 | Diário de treino: retrato congelado da ficha, uma sessão ativa por vez, gravação a cada alteração | `domain/services/workoutSessionStateMachine.js` |
| 19 | Evolução: só sessões finalizadas, agrupadas por ID do exercício, sem misturar unidades | `domain/services/workoutProgressAnalyzer.js` |
| 20 | Datas sempre locais; reparo de datas UTC antigas só com evidência | `shared/utils.js`, `domain/services/habitDateRepair.js` |
| 22 | Gravação explícita: falha sempre avisa, e o XP só vale depois de salvo | `adapters/driven/storageFailureAlert.js`, `application/useCases/xpCompensation.js` |
| 23 | Só uma aba grava por vez | `adapters/driven/tabOwnership.js` |
| 28 | Caminho de desenvolvimento (Saúde, Inteligência, Equilíbrio): independente da classe, só muda ordem e destaque; obrigatório no primeiro acesso, opcional para quem já usava | `domain/services/focusPath.js`, `adapters/driving/ui/pathPersonalizer.js` |

O detalhe de cada regra está em [domain/CLAUDE.md](domain/CLAUDE.md).

## Dados e histórico do projeto

O TempoFoco começou como gerador de cronograma de estudos. Esse sistema acadêmico (cronograma, wizard de configuração, rotina, energia, notas por matéria e Pomodoro) foi removido do app.

Os dados de quem já usava continuam guardados: tarefas, cronograma, notas e demais campos antigos seguem na chave `sched_v2`, que também guarda o personagem. O app não lê mais esses campos, mas os mantém a cada gravação. Nenhuma limpeza ou migração apaga esses dados.

## Limitações conhecidas

**Dados**
- Os dados existem só naquele navegador: não há conta nem sincronização. Dá para baixar um backup em JSON (Configurações), mas ainda não há como restaurá-lo pelo app. Os campos acadêmicos antigos de `sched_v2` não entram no backup.
- Com o armazenamento bloqueado pelo navegador, o app abre e avisa da falha, mas hábitos, livros, resenhas e treinos não funcionam nem durante a sessão.
- Um registro de água corrompido, sem `amount`, impede o app de iniciar.

**Gravação**
- Em calendário, fichas, treinos, resenhas e edição de livros, uma falha de gravação mostra o aviso central, mas a tela pode exibir a mudança até recarregar.
- As Anotações não avisam quando a gravação falha.
- Se o hábito Leitura falhar depois de o livro ser gravado, o progresso do livro fica e as páginas não entram no hábito. O app avisa.
- A proteção entre abas não é uma transação atômica (detalhes na Regra #23).

**Interface e acessibilidade**
- A saudação do Início só atualiza ao voltar para a tela depois de mudar o nome.
- O seletor de classe, usado só para trocar a classe (a primeira escolha é feita no onboarding), não tem `role="dialog"` nem foco inicial, e no desktop a barra lateral fica por cima do fundo escurecido dele. O menu móvel não tem `aria-expanded`.
- A busca e os filtros da Biblioteca não têm rótulo associado.
- A página de uma resenha digitada como "2.5" vira 2 sem aviso.

**Pendências técnicas**
- Sob carga, a tela "aberto em outra aba" já apareceu sem que houvesse outra aba aberta.
- O formulário de ajustes da Água usa um ID fixo, mas o cartão existe em duas telas ao mesmo tempo.
- O teste unitário "annualGoal e getAnnualStats não mudam de comportamento com a estante curada" depende de tempo. No Node 18 ele falha na maioria das rodadas; nos Nodes 20 e 24 não falhou.
- O `serve` não é dependência declarada, então o `npx` baixa a versão atual dele.
- `calendarRenderer.js` é instanciado em `main.js`, mas nenhuma tela o usa. Há também CSS sem uso, fora do sistema acadêmico.
- As pastas e arquivos de capturas antigas (`audit_screenshots/`, `ss_*.png`) mostram telas que não existem mais.

## Licença

Ainda não definida. O repositório não tem arquivo `LICENSE`, e o valor `ISC` no `package.json` não representa uma escolha de licença.
