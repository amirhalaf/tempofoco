# TempoFoco

TempoFoco é um app web de produtividade gamificado. O que você registra no dia a dia (hábitos, leitura e treinos) rende XP, níveis e ofensivas para um personagem no estilo RPG.

Roda no navegador, sem conta e sem servidor de dados: tudo fica salvo no `localStorage` do próprio navegador. É feito em HTML, CSS e JavaScript puro, sem frameworks e sem etapa de build, com arquitetura hexagonal (Ports & Adapters).

## Funcionalidades

| Tela | O que faz |
|------|-----------|
| **Início** | Saudação, resumo do dia, cartão do personagem e atalhos para Água e Leitura |
| **Calendário** | Eventos por dia (prova, trabalho, entrega ou meta), com os hábitos cumpridos e o resumo de cada dia |
| **Missões** | Missões diárias dos hábitos, com resgate de XP, e a meta anual de leitura |
| **Saúde** | Água, Academia e Creatina, com meta diária e ofensiva |
| **Biblioteca** | Estante de livros, progresso por páginas, resenhas, Estante da Meta Anual e Diário do Leitor |
| **Musculação** | Catálogo de exercícios, fichas de treino, registro de séries e evolução por exercício |
| **Perfil** | Classe, nível, XP, ofensivas e recordes, livros concluídos no ano |
| **Anotações** | Até 100 anotações livres: criar, editar e excluir |
| **Configurações** | Tema escuro ou claro; ligar e desligar cada hábito |

**Personagem:** há três classes (Guerreiro, Mago e Arqueiro). O XP vem do progresso diário nos hábitos, do resgate das missões diárias e de um bônus único de 100 XP por livro concluído. Subir do nível N para o seguinte exige N × 100 XP.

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

O detalhe de cada regra está em [domain/CLAUDE.md](domain/CLAUDE.md).

## Dados e histórico do projeto

O TempoFoco começou como gerador de cronograma de estudos. Esse sistema acadêmico (cronograma, wizard de configuração, rotina, energia, notas por matéria e Pomodoro) foi removido do app.

Os dados de quem já usava continuam guardados: tarefas, cronograma, notas e demais campos antigos seguem na chave `sched_v2`, que também guarda o personagem. O app não lê mais esses campos, mas os mantém a cada gravação. Nenhuma limpeza ou migração apaga esses dados.

## Limitações conhecidas

**Dados**
- Os dados existem só naquele navegador: não há conta, sincronização, backup nem exportação.
- Com o armazenamento bloqueado pelo navegador, o app abre e avisa da falha, mas hábitos, livros, resenhas e treinos não funcionam nem durante a sessão.
- Um registro de água corrompido, sem `amount`, impede o app de iniciar.

**Gravação**
- Em calendário, fichas, treinos, resenhas e edição de livros, uma falha de gravação mostra o aviso central, mas a tela pode exibir a mudança até recarregar.
- As Anotações não avisam quando a gravação falha.
- Se o hábito Leitura falhar depois de o livro ser gravado, o progresso do livro fica e as páginas não entram no hábito. O app avisa.
- A proteção entre abas não é uma transação atômica (detalhes na Regra #23).

**Interface e acessibilidade**
- A saudação do Início só atualiza ao voltar para a tela depois de mudar o nome.
- O seletor de classe não tem `role="dialog"`, foco inicial nem fechamento com Esc, e o menu móvel não tem `aria-expanded`.
- A busca e os filtros da Biblioteca não têm rótulo associado.
- A página de uma resenha digitada como "2.5" vira 2 sem aviso.

**Pendências técnicas**
- `esc()` não escapa aspas simples, e há IDs sem escape dentro de `onclick`. Só seria explorável com o armazenamento já adulterado.
- Hipótese não confirmada: a recuperação do XP da Academia pode creditar o treino no dia da recarga, não no dia em que ele foi feito.
- Sob carga, a tela "aberto em outra aba" já apareceu sem que houvesse outra aba aberta.
- O formulário de ajustes da Água usa um ID fixo, mas o cartão existe em duas telas ao mesmo tempo.
- O teste unitário "annualGoal e getAnnualStats não mudam de comportamento com a estante curada" depende de tempo. No Node 18 ele falha na maioria das rodadas; nos Nodes 20 e 24 não falhou.
- O `serve` não é dependência declarada, então o `npx` baixa a versão atual dele.
- `calendarRenderer.js` é instanciado em `main.js`, mas nenhuma tela o usa. Há também CSS sem uso, fora do sistema acadêmico.
- As pastas e arquivos de capturas antigas (`audit_screenshots/`, `ss_*.png`) mostram telas que não existem mais.

## Licença

Ainda não definida. O repositório não tem arquivo `LICENSE`, e o valor `ISC` no `package.json` não representa uma escolha de licença.
