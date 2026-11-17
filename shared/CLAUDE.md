# CLAUDE.md — shared/

Este módulo contém utilitários e constantes puras sem dependências locais.

## Regra absoluta
Nenhum arquivo em `shared/` pode importar de qualquer outro módulo do projeto (`domain/`, `application/`, `adapters/`). Toda dependência deve ser zero ou apenas da stdlib do browser/Node.

## constants.js
Constantes imutáveis globais da aplicação:
- `DAYS_LBL` — rótulos curtos dos dias (`['Dom','Seg','Ter',...]`)
- `MONTHS` — nomes dos meses em pt-BR
- `XP_CONFIG` — `XP_PER_LEVEL` (XP necessário = nível × este valor) e `BOOK_COMPLETION_BONUS` (bônus único por livro, Regra #12)
- `HABIT_CONFIGS` — configuração de cada hábito (`water`, `leitura`, `academia`, `creatina`): modo (`amount` ou `boolean`), meta, presets, `storageKey` e a economia de XP (bônus da missão e progresso diário)
- `MUSCLE_GROUPS` — mapa chave→rótulo em pt-BR dos grupos musculares (Musculação, Regra #16)
- `DEFAULT_EXERCISE_CATALOG` — catálogo padrão de exercícios (~30), constante nunca persistida em `localStorage`; IDs fixos `seed-*` (nunca gerados por `uid()`) pra nunca colidir com IDs dinâmicos e permanecerem estáveis entre versões sem migração (Regra #16)

## utils.js
Funções puras sem efeitos colaterais (exceto o contador de IDs):
- `newId()` (Etapa 4) — id de **registro novo**: UUID v4 (`crypto.randomUUID()`; sem ele, `crypto.getRandomValues()`, que existe também em http comum; sem Web Crypto nenhum, `Math.random`). Usado pelas fábricas das entidades e pelas Anotações, só quando o registro não tem id — ids gravados nunca são trocados
- `uid()` — contador numérico em texto (ex: `"42"`). Gerava os ids de registro até a Etapa 4; hoje fica só por compatibilidade. **Não use para ids de registro**
- `raiseUidFloor(ids)` — eleva o contador interno acima do maior ID **puramente numérico** de uma lista plana (UUIDs e textos como `sem-id-…` são ignorados); nunca abaixa. Usado por `setUidFloor` e, no boot de `main.js`, para qualquer fonte de dados fora do `sched_v2` (livros, hábitos, calendário, treinos) — sem isso, IDs dessas fontes podem colidir após um reload (Regra #11)
- `setUidFloor(state)` — após carregar do localStorage, lê os IDs do estado principal (`sched_v2`) e chama `raiseUidFloor` (Regra #11). Continua lendo `tasks`, `routine`, `energy`, `schedule` e `grades` de propósito: são dados históricos do sistema acadêmico removido, preservados em `sched_v2`, e novos IDs não podem colidir com eles
- `fmtD(date)` — formata `Date` para `"YYYY-MM-DD"` na data **local** do aparelho (compatível com `<input type="date">`). Nunca use `toISOString().slice(0,10)` para "hoje": é a data UTC (AUD-01, Regra #20)
- `esc(str)` — escapa `& < > " '` para uso seguro em innerHTML, em texto e em valores de atributo (AUD-18)
- `jsArg(value)` — para um valor dentro de uma string JS entre aspas simples num atributo de evento (`onclick="fn('${jsArg(id)}')"`). Escapa primeiro como string JS e depois como HTML, porque o navegador decodifica as entidades do atributo antes de rodar o JS: `esc()` sozinho não protege ali (AUD-18)
- `legacyIdFor(raw, seen)` — id estável para um registro antigo gravado sem id (Anotações, Calendário): hash de 53 bits do conteúdo bruto, `sem-id-<hash>`. Não depende da posição; registros idênticos (ou uma colisão de hash) ganham sufixo `-1`, `-2` pela ordem. `seen` é um `Map` novo a cada leitura da lista
- `asArray(value)` — normaliza qualquer valor pra array (não-array vira `[]`), sem lançar exceção; usado pelos `_load()` dos casos de uso pra resistir a formato corrompido em `localStorage` (BUG-02 da auditoria técnica)
- `isValidImageUrl(url)` — valida a URL de capa de livro (só `http`/`https`)
