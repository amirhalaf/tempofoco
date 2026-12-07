# Apresentação do TempoFoco — guia da demonstração

Apresentação: terça-feira, 08/12/2026, à noite.

## 1. Dois ambientes que não se misturam

O navegador guarda os dados do TempoFoco separados por **endereço** (host e porta) e por **perfil do navegador**. Por isso, há dois ambientes:

| | Uso pessoal | Demonstração |
|---|---|---|
| Endereço | `http://127.0.0.1:5500` | `http://127.0.0.1:4321` |
| Como abrir | Live Server do VS Code, ou `npm run serve:local` | `npm run demo` |
| Navegador | O seu, de sempre | Uma janela nova do Edge (ou Chrome) com um perfil temporário, sem favoritos nem histórico |
| Dados | Os seus, preservados | Começam vazios a cada `npm run demo`: jogador novo, com o onboarding |

**Seus dados pessoais estão em `127.0.0.1:5500`.** Para continuar vendo esses dados, use sempre esse endereço exato.

- `localhost:5500` e `127.0.0.1:3000` são **outros** endereços e abrem o app vazio. Os dados não somem, apenas ficam em outro endereço.
- A demonstração nunca abre nem grava no endereço pessoal. Os testes automáticos conferem isso.

**Para não confundir os dois:**
- Antes de apresentar, olhe a barra de endereço. Na apresentação, tem que aparecer **4321**.
- A janela da demonstração é um perfil novo, sem sua barra de favoritos nem sua conta. Se você vir seus favoritos, está no navegador pessoal.
- Feche o Live Server (porta 5500) durante a apresentação, para não abrir o ambiente errado por engano.

## 2. Comandos

Rode na pasta do projeto. Nenhum deles precisa de internet.

| Comando | O que faz |
|---|---|
| `npm run demo` | Abre a demonstração: servidor em `127.0.0.1:4321` e janela nova do Edge ou Chrome com um perfil temporário novo |
| `npm run demo -- --dry-run` | Só mostra o que faria: navegador, endereço e perfis antigos que seriam apagados ou mantidos. Não cria, não apaga, não serve e não abre nada |
| `npm run demo -- --playwright` | Plano B: abre o Chromium do Playwright, já instalado, quando o Edge ou o Chrome não abrirem. Mostra uma faixa de "controlado por software automatizado" |
| `npm run serve:local` | Uso pessoal sem internet, em `http://127.0.0.1:5500`, o mesmo endereço do Live Server. Se a porta 5500 estiver ocupada, ele avisa e para, sem trocar de porta |
| `npm run serve` | O comando antigo, que precisa de internet na primeira vez |

Para encerrar a demonstração, feche a janela do navegador e aperte **Ctrl+C** no terminal. Para recomeçar do zero, rode `npm run demo` de novo.

**Perfis temporários:** cada demonstração cria uma pasta `tempofoco-demo-*` na pasta temporária do Windows. Na próxima abertura, o `npm run demo` apaga as antigas, mas só se todas estas condições valerem:
1. A pasta tem o marcador `.tempofoco-demo.json`, criado pelo próprio script.
2. Ela está direto na pasta temporária e não é um atalho.
3. Não está em uso: a demonstração que a criou já fechou e o navegador não está com ela aberta. Antes de apagar, o script renomeia a pasta, e se ela estiver aberta a renomeação falha.

Em qualquer dúvida, a pasta é mantida. Nenhuma outra pasta é tocada.

## 3. Checklist

**Na véspera, no computador da apresentação:**
- [ ] Na pasta do projeto, ainda com internet, rodar uma vez `npm ci` e `npx playwright install chromium`. Eles instalam o Playwright e o Chromium, usados no plano B e nos testes. Se este computador já roda os testes, isso já está feito.
- [ ] Rodar `npm test` e `npm run test:e2e`. Tudo deve passar.
- [ ] Rodar `npm run demo -- --dry-run` e conferir o navegador encontrado.
- [ ] Desligar o Wi-Fi e rodar `npm run demo`. Confirmar que o onboarding aparece. Fazer o roteiro inteiro uma vez.
- [ ] Rodar `npm run demo` de novo e confirmar que começa do zero.
- [ ] Conferir o tema do Windows. O perfil novo segue o tema do sistema, e dá para trocar em Configurações durante a demonstração.

**No dia, 15 minutos antes:**
- [ ] Fechar o Live Server e outras janelas do TempoFoco.
- [ ] `npm run demo`. Deixar a janela no onboarding, com o endereço `127.0.0.1:4321` visível.
- [ ] Não abrir uma segunda aba do TempoFoco.

## 4. Roteiro

É o mesmo roteiro testado em `tests/e2e/presentation.e2e.mjs`, que também passou rodando nessa mesma montagem: porta 4321 e perfil temporário.

1. **Onboarding:** introdução RPG → "Começar jornada".
2. **Caminho:** **📘 Inteligência**. Mostrar o aviso "Todas as áreas continuam liberadas" e "trocar depois em Configurações".
3. **Classe:** o **Mago** aparece como sugerido. Escolher o Mago.
4. **Início personalizado:**
   - o selo "Caminho da Inteligência";
   - a Biblioteca com "🧭 Seu caminho";
   - a Leitura antes da Água na lateral.
   - Recarregar (F5) para mostrar que tudo continua.
5. **Missões:** a Leitura primeiro, com nenhuma missão escondida.
6. **Biblioteca:**
   - cadastrar "O Pequeno Príncipe" (96 páginas);
   - abrir o livro e registrar 96 páginas: **+100 XP**, livro concluído.
7. **Meta Anual:** aba Meta → adicionar o livro → **1/1 concluído**.
8. **Musculação:**
   - "+ Nova ficha" → "Treino A" → Supino reto → salvar;
   - iniciar o treino, registrar séries de 40 kg × 10 e 42,5 kg × 8, e finalizar;
   - abrir Evolução e mostrar o 42,5 kg.
9. **Água e missão:** no Início, registrar 2000 ml, depois Missões → **Concluir Missão** (XP).
10. **Trocar classe:**
    - no cartão do personagem, "Trocar classe" → mostrar Cancelar e Esc → escolher **Guerreiro**;
    - o caminho continua Inteligência.
11. **Nome:** clicar no nome e digitar "Ana Souza". A saudação muda na hora.
12. **Configurações:**
    - "Caminho de desenvolvimento" → **❤️ Saúde**;
    - voltar ao Início: Musculação e Saúde sobem, e a classe e o XP não mudam.
13. **Fechamento:** recarregar. Tudo continua, e o XP do personagem é a soma do livro-razão.

**Evite na demonstração:**
- Os botões +5, +10 e +20 páginas do **Início** só registram a meta diária e não avançam o livro aberto. Para o livro, use a Biblioteca, como no passo 6.
- As áreas "Missões mensais" e "Conquistas" ainda dizem "Em breve".

## 5. Se algo der errado

| Situação | O que fazer |
|---|---|
| Aparece **"O TempoFoco está aberto em outra aba"** sem outra aba aberta. Pode acontecer depois de recarregar com o computador sobrecarregado | Clique em **"Usar nesta aba"**. A página recarrega com os dados atuais, nada se perde e o onboarding não volta |
| Aparece "Esta aba foi pausada" | Mesma coisa: **"Usar nesta aba"** |
| `npm run demo` diz que a porta 4321 está em uso | Há uma demonstração anterior aberta. Feche a janela, dê Ctrl+C no terminal dela e rode de novo |
| O Edge ou o Chrome não abrem | `npm run demo -- --playwright`. Ou abra `http://127.0.0.1:4321` numa janela InPrivate ou anônima: ela também começa vazia |
| O app abriu com dados que não são da demonstração | Confira o endereço: tem que ser `127.0.0.1:4321`, na janela aberta pelo `npm run demo` |
| Algo ficou estranho no meio da demonstração | Feche a janela, Ctrl+C no terminal, `npm run demo` de novo. Recomeça do zero em segundos |
| Sem internet | Tudo acima funciona offline. Só `npm run serve` (o antigo) e `npm ci` precisam de rede |
