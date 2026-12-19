# Plano de Arquitetura e Implementação — Kafe Subtitle (Dual Subtitles Addon para Stremio/Nuvio)

## 1. Visão Geral e Objetivo

Construir um addon para **Stremio** e **Nuvio** em **Node.js + TypeScript** que entrega legendas duplas (**Inglês + Português do Brasil**) exibidas simultaneamente na tela.

Como os players padrão só renderizam uma faixa de legenda por vez, o servidor busca legendas EN e PT-BR em múltiplos provedores, ranqueia os pares com maior compatibilidade de sincronia (`videoHash` e release), e faz o **download + merge sob demanda** quando o usuário seleciona a faixa no player, entregando um arquivo **`.ass`** estilizado (com fallback em **`.srt`**).

### Decisões Alinhadas
- **Servidor HTTP:** Fastify puro implementando o protocolo Stremio diretamente, com CORS totalmente liberado (`origin: '*'`).
- **Provedores (v1):** OpenSubtitles REST API v1 + SubDL (em paralelo, com fallback automático e interface modular).
- **Opções no Player:** Top 3 pares ranqueados em `.ass` + 1 opção de fallback em `.srt` (melhor par), com **download e merge lazy** (sob demanda em `/download/:id.:format`) para economizar cota de API e acelerar o carregamento do menu.
- **Layout Visual Padrão (`.ass`):** Ambas na parte inferior empilhadas — **PT-BR em amarelo** embaixo e **EN em branco** logo acima, com contorno escuro e ajuste dinâmico de margem para evitar colisão em falas de 2+ linhas.
- **Configuração:** Via variáveis de ambiente (`.env`), pronto para uso local, VPS ou Docker.

---

## 2. Estrutura de Pastas do Projeto

```text
Kafe-Subtitle/
├── src/
│   ├── config/
│   │   └── env.ts                      # Carregamento e validação do .env com Zod
│   ├── types/
│   │   ├── stremio.ts                  # Tipos do protocolo Stremio (Manifest, SubtitleResponse, ExtraArgs)
│   │   └── subtitle.ts                 # Modelos internos (SubtitleCandidate, SubtitleCue, SubtitlePair)
│   ├── providers/
│   │   ├── provider.interface.ts       # Interface SubtitleProvider (search + download)
│   │   ├── opensubtitles.provider.ts   # Integração OpenSubtitles REST API v1 (hash, imdb, auth opcional)
│   │   ├── subdl.provider.ts           # Integração SubDL API + extração de .zip em memória
│   │   └── provider.manager.ts         # Execução em paralelo, deduplicação e fallback entre provedores
│   ├── matching/
│   │   ├── release-parser.ts           # Extrai tokens de release (resolução, fonte, codec, grupo)
│   │   └── pair-ranker.ts              # Pontuação e seleção dos Top 3 pares (EN + PT-BR)
│   ├── core/
│   │   ├── encoding.ts                 # Detecção de charset (UTF-8 / BOM / Windows-1252) e decodificação
│   │   ├── srt-parser.ts               # Parser robusto de .srt com normalização de quebras e tags
│   │   ├── merger.ts                   # Motor de alinhamento de timestamps (tolerância 450ms + sweep-line)
│   │   ├── ass-generator.ts            # Gerador .ass (PlayRes 1920x1080, estilos PTBR/EN, MarginV dinâmico)
│   │   └── srt-generator.ts            # Gerador .srt de fallback (timeline sem sobreposição)
│   ├── cache/
│   │   └── subtitle-cache.ts           # Cache LRU em memória (descritores + arquivos fundidos + dedupe in-flight)
│   ├── routes/
│   │   ├── manifest.route.ts           # GET /manifest.json
│   │   ├── subtitles.route.ts          # GET /subtitles/:type/:id.json e /subtitles/:type/:id/:extra.json
│   │   ├── download.route.ts           # GET /download/:id.ass e /download/:id.srt
│   │   └── health.route.ts             # GET /health
│   ├── app.ts                          # Configuração da instância Fastify, CORS e registro de rotas
│   └── server.ts                       # Bootstrap HTTP e graceful shutdown
├── tests/
│   ├── core/
│   │   ├── encoding.test.ts
│   │   ├── srt-parser.test.ts
│   │   ├── merger.test.ts
│   │   ├── ass-generator.test.ts
│   │   └── srt-generator.test.ts
│   ├── matching/
│   │   └── pair-ranker.test.ts
│   └── routes/
│       └── addon.integration.test.ts
├── .env.example
├── .gitignore
├── Dockerfile
├── package.json
├── tsconfig.json
├── vitest.config.ts
└── PLAN.md
```

---

## 3. Bibliotecas Recomendadas

| Categoria | Biblioteca | Justificativa |
| :--- | :--- | :--- |
| **HTTP & CORS** | `fastify`, `@fastify/cors` | Baixíssimo overhead, tipagem TypeScript de primeira classe, suporte nativo a `fastify.inject()` para testes de integração e controle total de headers/CORS (`origin: '*'`). |
| **Cliente HTTP** | `fetch` nativo (Node.js 20+) | Dispensa Axios/Got; encapsulado em um helper leve com `AbortSignal.timeout()` e tratamento de rate limit (`429`). |
| **Validação & Config** | `dotenv`, `zod` | Garante falha rápida na inicialização caso alguma variável crítica esteja ausente ou inválida. |
| **Encoding** | `chardet`, `iconv-lite` | Detecta confiavelmente UTF-8, UTF-8 com BOM, UTF-16 e Windows-1252 / ISO-8859-1 (muito comum em legendas PT-BR antigas) sem quebrar acentos (`ç`, `ã`, `é`, `ô`). |
| **Extração ZIP (SubDL)** | `fflate` | Descompressão `.zip` pura em memória, ultra-rápida e sem dependências nativas, necessária porque a API do SubDL entrega legendas compactadas. |
| **Cache em Memória** | `lru-cache` | Cache LRU com TTL configurável e teto de itens/tamanho para evitar vazamento de memória em servidores de longa duração. |
| **Parser SRT & Gerador ASS** | **Implementação própria em TypeScript** | Bibliotecas de SRT/ASS no npm costumam estar abandonadas e quebram com arquivos reais malformados (índices duplicados, timestamps com `.` em vez de `,`, tags HTML mistas). Implementação própria (~150–200 linhas cada) garante controle total sobre `MarginV` dinâmico e 100% de cobertura de testes. |
| **Dev & Testes** | `typescript`, `tsx`, `vitest`, `@types/node` | Execução direta em desenvolvimento (`tsx watch`) e suíte de testes unitários/integração rápida com Vitest. |

---

## 4. Arquitetura de Fluxo (Lazy Download & Cache)

```mermaid
sequenceDiagram
    participant Player as Stremio / Nuvio
    participant API as Fastify Addon
    participant Cache as LRU Cache + In-Flight Map
    participant Providers as OpenSubtitles + SubDL
    participant Core as Merge Engine (ASS / SRT)

    Player->>API: GET /subtitles/movie/tt0133093/videoHash=...&videoSize=...json
    API->>Providers: Busca metadados EN e PT-BR em paralelo
    Providers-->>API: Candidatos EN + PT-BR (sem baixar .srt ainda)
    API->>API: PairRanker pontua e escolhe Top 3 pares
    API->>Cache: Salva descritores dos pares (pairId -> refs EN/PT-BR, TTL 15m)
    API-->>Player: Retorna 3 URLs .ass + 1 URL .srt (/download/:pairId.ass)

    Note over Player,API: Usuário escolhe uma faixa no player
    Player->>API: GET /download/:pairId.ass
    API->>Cache: Verifica cache do arquivo renderizado (TTL 60m)
    alt Cache Hit
        Cache-->>API: Retorna .ass pronto
    else Cache Miss
        API->>Providers: Baixa .srt EN e .srt PT-BR em paralelo
        Providers-->>API: Buffers brutos (.srt / .zip)
        API->>Core: Decode -> Parse -> Merge (450ms) -> Gera .ass
        Core-->>API: Conteúdo .ass UTF-8
        API->>Cache: Armazena .ass renderizado
    end
    API-->>Player: 200 OK (Content-Type: text/x-ssa; charset=utf-8)
```

> **Deduplicação In-Flight:** Se o player fizer requisições simultâneas para o mesmo `/download/:id.ass` (comum em `HEAD` + `GET` ou reconexões de buffer), um `Map<string, Promise<string>>` garante que o download e o merge rodem apenas **uma vez**.

---

## 5. Algoritmo de Merge e Sobreposição de Timestamps (Core)

O motor de merge é dividido em 4 estágios determinísticos:

```mermaid
flowchart TD
    A[Buffers EN e PT-BR] --> B[1. Decode UTF-8 / Win-1252 + Strip BOM]
    B --> C[2. Parse SRT + Sanitização de Tags + Fix Self-Overlaps]
    C --> D[3. Alinhamento por Janela de Tolerância ±450ms]
    D --> E{Formato de Saída}
    E -->|.ass| F[Eventos em 2 Trilhas: Style PTBR + Style EN + MarginV Dinâmico]
    E -->|.srt| G[Sweep-Line: Fatiamento em Intervalos Disjuntos + Merge Micro-Slices]
```

### Estágio 1: Decodificação e Parse Seguro
1. Remove BOM UTF-8 (`0xEF 0xBB 0xBF`) se presente.
2. Verifica se o buffer é UTF-8 válido estrito (`TextDecoder('utf-8', { fatal: true })`). Se falhar, usa `chardet` + `iconv-lite` com fallback para `win1252`.
3. Faz o parse dos blocos SRT aceitando `\r\n` ou `\n`, separador `,` ou `.` nos milissegundos, e ignora blocos vazios ou corrompidos sem abortar o arquivo inteiro.
4. Normaliza tags HTML comuns:
   - Para `.ass`: `<i>...</i>` → `{\i1}...{\i0}`, `<b>...</b>` → `{\b1}...{\b0}`, remove `<font>` conflitantes e tags de posicionamento antigas que quebrariam o layout.
   - Para `.srt`: mantém texto limpo ou formatação mínima compatível.
5. **Correção de auto-sobreposição interna:** ordena os cues de cada idioma por `startMs`. Se `cue[i].endMs > cue[i+1].startMs` dentro do *mesmo* idioma, ajusta `cue[i].endMs = cue[i+1].startMs` (evitando texto duplicado no mesmo idioma).

### Estágio 2: Alinhamento com Janela de Tolerância (`TOLERANCE_MS = 450`)
Percorremos as duas listas ordenadas (`enCues` e `ptCues`) buscando pares que se sobrepõem ou cuja distância entre bordas esteja dentro de `450ms`:
1. **Snapping de Início (`startMs`):** Se `|en.startMs - pt.startMs| <= 450ms` e os intervalos se sobrepõem (ou são adjacentes dentro da janela), ambos os inícios são alinhados para `min(en.startMs, pt.startMs)`. Isso faz as duas legendas aparecerem juntas no mesmo frame, eliminando o efeito de "piscada".
2. **Snapping de Fim (`endMs`):** Se `|en.endMs - pt.endMs| <= 450ms`, ambos os fins são alinhados para `max(en.endMs, pt.endMs)`, garantindo que desapareçam juntas (respeitando sempre o `startMs` do próximo cue do mesmo idioma para não criar sobreposição).
3. **Sobreposição Parcial ou 1-para-N (diferença `> 450ms`):**
   - Ex.: uma fala longa em EN (`00:10.000 -> 00:15.000`) cobre duas falas curtas em PT-BR (`00:10.100 -> 00:12.400` e `00:12.500 -> 00:15.100`).
   - Apenas as bordas dentro da janela (`00:10.100` e `00:15.100`) sofrem snap; a quebra interna (`00:12.400 / 00:12.500`) permanece intacta.
4. **Falas exclusivas de um idioma:** Se um cue não tem nenhum correspondente sobreposto no outro idioma, ele é mantido intacto na sua trilha sem afetar a outra.

### Estágio 3A: Geração `.ass` (Principal)
- **Resolução virtual:** `PlayResX: 1920`, `PlayResY: 1080`, `ScaledBorderAndShadow: yes`, `WrapStyle: 0`.
- **Estilos (cores ASS usam formato `&HAABBGGRR` — BGR, não RGB):**
  - `Style: PTBR` — Amarelo (`&H0000FFFF`), `Alignment=2` (inferior centro), `Fontsize=54`, `Outline=3`, `Shadow=1.5`, `MarginV=35`, `Layer=0`.
  - `Style: EN` — Branco (`&H00FFFFFF`), `Alignment=2` (inferior centro), `Fontsize=46`, `Outline=3`, `Shadow=1.5`, `MarginV=115`, `Layer=1`.
- **Proteção contra colisão em falas de 2+ linhas:** Antes de emitir um `Dialogue` de `EN`, o gerador verifica quantas linhas (`\N`) o cue `PTBR` concorrente possui no mesmo intervalo:
  - Se `PTBR` tem 1 linha → usa `MarginV` padrão (`115`).
  - Se `PTBR` tem 2 linhas → eleva o `MarginV` do evento `EN` (ex.: `175`).
  - Se `PTBR` tem 3+ linhas → eleva para `235`.
  - Isso garante leitura limpa mesmo em diálogos longos, sem depender do algoritmo de colisão inconsistente de cada player.

### Estágio 3B: Geração `.srt` (Fallback via Sweep-Line)
Como `.srt` não possui camadas independentes bem suportadas em todos os players, o gerador `.srt` converte as duas trilhas alinhadas em uma única linha do tempo estritamente sequencial:
1. Coleta todos os pontos de evento (`startMs`, `endMs`) de EN e PT-BR, ordena e remove duplicatas.
2. Para cada fatia `[t[k], t[k+1]]`, identifica o cue EN ativo (se houver) e o cue PT-BR ativo (se houver).
3. **Filtro anti-flicker:** fatias com duração `< 150ms` são absorvidas ou descartadas para evitar flashes imperceptíveis na tela.
4. Mescla fatias consecutivas que possuam exatamente o mesmo par de textos `(enText, ptText)`.
5. Emite cada bloco com EN na linha superior e PT-BR na linha inferior.

---

## 6. Critérios de Ranqueamento de Pares (`PairRanker`)

Para maximizar a sincronia sem baixar arquivos desnecessariamente:
1. **Hash Match (`+100` pts por faixa):** legenda retornada com `moviehash_match: true` para o `videoHash` enviado pelo player.
2. **Match de Release com `filename` (`+40` pts):** comparação de tokens normalizados entre `filename` (quando enviado pelo player) e o nome do release da legenda (fonte: `WEB-DL`/`BluRay`/`WEBRip`, resolução: `1080p`/`2160p`, grupo: `FLUX`/`NTb`/`SPARKS`).
3. **Compatibilidade Cruzada EN ↔ PT-BR (`+35` pts):** bônus forte quando a legenda EN e a legenda PT-BR pertencem ao **mesmo release/fonte** (mesmo que `videoHash` não esteja presente, dois releases iguais têm altíssima chance de estarem em sincronia!).
4. **Qualidade & Sinais Auxiliares:** pequeno bônus por número de downloads/confiabilidade (`+0..10` pts) e leve penalidade para legendas `hearing_impaired` (`-10` pts) quando houver versão limpa disponível.

---

## 7. Roadmap em Etapas Pequenas e Testáveis

### Etapa 1 — Bootstrap do Projeto, Config e Servidor Base
- Inicializar `package.json`, `tsconfig.json`, `vitest.config.ts`, `.env.example`, `.gitignore`.
- Implementar `src/config/env.ts` (Zod), `src/app.ts` (Fastify + CORS `*`), `src/routes/health.route.ts`, `src/routes/manifest.route.ts` e `src/server.ts`.
- **Verificação:** `GET /health` retorna `200 OK`; `GET /manifest.json` retorna manifesto válido do Stremio com headers CORS.

### Etapa 2 — Core Engine (Encoding, Parser SRT, Merger, Geradores ASS e SRT)
- Implementar `encoding.ts`, `srt-parser.ts`, `merger.ts`, `ass-generator.ts` e `srt-generator.ts`.
- Criar suíte completa de testes unitários cobrindo: acentos Windows-1252, SRTs malformados, snaps dentro de `±450ms`, sobreposição 1-para-N, falas exclusivas, ajuste dinâmico de `MarginV` em 2 linhas e sweep-line do fallback `.srt`.
- **Verificação:** `npm test` passando 100% nos testes unitários do core + geração de um `.ass` de exemplo validável no VLC/mpv.

### Etapa 3 — Camada de Provedores (OpenSubtitles v1 + SubDL)
- Implementar `provider.interface.ts`, `opensubtitles.provider.ts`, `subdl.provider.ts` (incluindo extração `.zip` com `fflate`) e `provider.manager.ts`.
- Suportar filmes (`tt1234567`) e séries (`tt1234567:1:2`), além de degradação graciosa se apenas um provedor tiver chave configurada no `.env` ou falhar.
- **Verificação:** Testes unitários com mocks HTTP validando parsing das respostas, extração de `.zip` do SubDL e fallback entre provedores.

### Etapa 4 — Matching & Ranqueamento de Pares
- Implementar `release-parser.ts` e `pair-ranker.ts`.
- Gerar Top 3 pares `.ass` + 1 fallback `.srt` com rótulos claros para o usuário no Stremio/Nuvio (ex.: `Dual EN+PT-BR #1 [Hash Sync]`).
- **Verificação:** Testes unitários garantindo priorização correta de `videoHash` > release compatível > popularidade.

### Etapa 5 — Rotas `/subtitles`, `/download` e Cache LRU
- Implementar `subtitle-cache.ts` (cache de descritores + cache de arquivos fundidos + deduplicação in-flight).
- Implementar `subtitles.route.ts` (suportando `/subtitles/:type/:id.json` e `/subtitles/:type/:id/:extra.json` com parsing de `videoHash`, `videoSize`, `filename`).
- Implementar `download.route.ts` (`/download/:id.ass` e `/download/:id.srt`) com headers corretos (`Content-Type`, `Cache-Control`, `Access-Control-Allow-Origin`).
- **Verificação:** Testes de integração com `fastify.inject()` simulando o fluxo completo Stremio → `/subtitles` → `/download/:id.ass` → cache hit na segunda chamada.

### Etapa 6 — Empacotamento e Teste Real no Stremio / Nuvio
- Criar `Dockerfile` multi-stage leve (Node 20 Alpine) e atualizar documentação de uso no `README.md`.
- Validar build (`npm run build`), testes (`npm test`) e testar o manifesto localmente no Stremio/Nuvio.
