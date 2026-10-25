# CLAUDE.md — shared/

Este módulo contém utilitários e constantes puras sem dependências locais.

## Regra absoluta
Nenhum arquivo em `shared/` pode importar de qualquer outro módulo do projeto (`domain/`, `application/`, `adapters/`). Toda dependência deve ser zero ou apenas da stdlib do browser/Node.

## constants.js
Constantes imutáveis globais da aplicação:
- `DAYS_KEY` — chaves dos dias (`['dom','seg','ter',...]`)
- `DAYS_LBL` — rótulos dos dias (`['Domingo','Segunda',...]`)
- `MONTHS` — nomes dos meses em pt-BR
- `CAT_ICONS` — mapa categoria→emoji para blocos de rotina
- `STAGE_CFG` — configuração de etapas de estudo: `{ pesquisa, leitura, escrita, revisao }` cada com `{ icon, label, w }` onde `w` é o peso proporcional de sessões
- `TASK_COLORS` — array de 10 cores hex para colorir tarefas automaticamente
- `ENERGY_PREF` — mapa nível-de-energia→etapas preferidas: `{ alta: ['pesquisa','escrita'], media: ['leitura'], baixa: ['revisao'] }`
- `PRIO_WEIGHT` / `DIFF_WEIGHT` — mapas `{ alta:3, media:2, baixa:1 }` usados no cálculo de urgência (Regra #1)
- `MUSCLE_GROUPS` — mapa chave→rótulo em pt-BR dos grupos musculares (Musculação, Regra #16)
- `DEFAULT_EXERCISE_CATALOG` — catálogo padrão de exercícios (~30), constante nunca persistida em `localStorage`; IDs fixos `seed-*` (nunca gerados por `uid()`) pra nunca colidir com IDs dinâmicos e permanecerem estáveis entre versões sem migração (Regra #16)

## utils.js
Funções puras sem efeitos colaterais:
- `uid()` — gera ID incremental único como string (ex: `"42"`)
- `raiseUidFloor(ids)` — eleva o contador interno acima do maior ID de uma lista plana; nunca abaixa. Usado por `setUidFloor` e, no boot de `main.js`, para qualquer fonte de dados fora do `sched_v2` (livros, hábitos, calendário) — sem isso, IDs dessas fontes podem colidir após um reload (Regra #11)
- `setUidFloor(state)` — após carregar do localStorage, lê todos os IDs do estado principal (`sched_v2`) e chama `raiseUidFloor` (Regra #11)
- `t2m(hhmm)` — converte `"HH:MM"` para minutos desde meia-noite
- `m2t(mins)` — converte minutos desde meia-noite para `"HH:MM"`
- `addM(hhmm, mins)` — soma minutos a um horário, retorna `"HH:MM"`
- `fmtTime(totalMins)` — formata duração como `"Xh Ymin"` ou `"Ymin"`
- `fmtD(date)` — formata `Date` para `"YYYY-MM-DD"` na data **local** do aparelho (compatível com `<input type="date">`). Nunca use `toISOString().slice(0,10)` para "hoje": é a data UTC (AUD-01).
- `esc(str)` — escapa caracteres HTML (`<>&"`) para uso seguro em innerHTML
- `asArray(value)` — normaliza qualquer valor pra array (não-array vira `[]`), sem lançar exceção; usado pelos `_load()` de `bookUseCases.js`/`reviewUseCases.js`/`habitUseCases.js` pra resistir a formato corrompido em `localStorage` (BUG-02 da auditoria técnica)
