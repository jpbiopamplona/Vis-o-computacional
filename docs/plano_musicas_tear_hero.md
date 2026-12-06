# Plano Técnico — Sistema de Músicas, Notas Longas e Charting no Tear Hero

> **Status:** Plano consolidado e alinhado via entrevista técnica (`/grill-me`). Aguardando autorização para início da implementação.  
> **Escopo:** Versão Desktop (`Vis-o-computacional/tear-3d/index.html` e módulos do Tear Hero) + ferramentas auxiliares de charting (`tools/convert_chart.py` e `chart-editor.html`). A versão mobile (`celular.html`) e o firmware ESP32 (`firmware_esp32.ino`) permanecem inalterados.  
> **Restrição:** Nenhuma alteração de código ou commit git foi realizada nesta etapa.

---

## 1. Resumo das Decisões Alinhadas

| Eixo | Decisão Definida |
| :--- | :--- |
| **Fluxo de Telas** | 3 etapas: `Peça (SELECT_TEMPLATE)` → `Música (SELECT_TRACK)` → `Dificuldade (SELECT_DIFFICULTY)`. Inclui a opção **"Ritmo Livre"** no catálogo para preservar o modo procedural atual. |
| **Sincronização (Clock)** | `AudioContext.currentTime` da Web Audio API como **única fonte da verdade**, com suporte a *lead-in* negativo, `offsetMs` por faixa e pause/resume por `offsetSec`. |
| **Mapeamento (Guitarra)** | **Abordagem híbrida:** conversor Python (`.chart`/`.mid` de Clone Hero/Guitar Hero → `chart.json` de 3 trilhas) + mini editor/calibrador DIY no navegador (`chart-editor.html`) para calibrar `offsetMs`, ajustar notas/sustains ou gravar do zero. |
| **Dificuldades vs. Música** | **Um chart base por música** no `chart.json`, com derivação/redução automática de densidade para *Iniciante*, *Artesão* e *Mestre* (+ velocidade `travelMs` e janelas `perfectMs`/`goodMs`), aceitando sobrescritas manuais por nível quando desejado. |
| **Notas Longas (Sustain)** | Engine suporta sustains nas 3 trilhas, mas o conversor/padrão aloca sustains **nos Pedais (`pedal_esq` / `pedal_dir`)** por ergonomia do batente. **Estilo Guitar Hero:** soltar cedo apenas encerra os pontos extras da cauda, sem quebrar o combo (com tolerância de `~150 ms` no final). |
| **Duração vs. Tecido** | A partida segue **até o fim da música** (com campo opcional `endTime` no `chart.json`). O avanço da trama escala dinamicamente pelo total de notas da faixa para sempre finalizar a peça em 100%, enquanto erros geram marcas artesanais sutis e reduzem a precisão/Rank (`S/A/B/C`). |
| **Seleção de Músicas (UI)** | **Painel dividido (glassmorphism):** card de destaque à esquerda (capa grande, artista, BPM, duração, indicador de prévia) + lista/grade rolável de capas à direita (suportando 8 a 12+ faixas). Navegação completa por pedais (`◀`/`▶`) + batente (`▼`) e mouse/teclado. |
| **Prévia (Refrão)** | Toca o trecho de destaque (`previewStart` / `previewDuration`) em **loop suave** com debounce de `250 ms` e fade-in/out de `300 ms`, disparando tanto no **hover do mouse** quanto ao **focar pelos pedais** (no hover de mouse, faz fade-out ao tirar o cursor). |
| **SFX na Gameplay** | **Estilo Guitar Hero:** sem som tonal nos acertos (deixa a guitarra da música limpa), mantendo som de erro (`miss`) com leve atenuação momentânea da faixa (*ducking*), `combo_up`, `tear_power` e `victory`. |
| **Armazenamento & Git** | Mover `tracks/` para `Vis-o-computacional/tear-3d/assets/tracks/` (pastas padronizadas + `manifest.json`) para ser servido por `iniciar_tudo.sh`/`.bat`, `abrir_local.bat` e Netlify. Adicionar arquivos `.ogg` ao `.gitignore`. |

---

## 2. Estrutura de Diretórios, Migração e `.gitignore`

Atualmente `tracks/` está na raiz do repositório, fora do diretório servido pelo servidor HTTP (`Vis-o-computacional/tear-3d/`). Na implementação, a pasta será movida e padronizada:

```text
esp32_tear_controller/
├── .gitignore                                     # [EDITAR/CRIAR] Ignorar *.ogg (e opcionalmente assets/tracks/**/audio.ogg)
├── tools/
│   └── convert_chart.py                           # [NOVO] Conversor .chart / .mid (5 frets) -> chart.json (3 trilhas)
└── Vis-o-computacional/
    └── tear-3d/
        ├── index.html                             # [EDITAR] Incluir script tear-hero-tracks.js (ou integrar ao áudio/engine)
        ├── chart-editor.html                      # [NOVO] Mini editor/calibrador DIY no navegador (uso local)
        └── assets/
            ├── tear-hardware.js                   # [EDITAR] Release imediato/real nos botões virtuais para sustain
            ├── tear-hero.css                      # [EDITAR] Estilos da tela SELECT_TRACK (painel dividido, capas, equalizer)
            ├── tear-hero-audio.js                 # [EDITAR] Relógio AudioContext.currentTime, playback de faixa, ducking e prévia
            ├── tear-hero-tracks.js                # [NOVO] Loader de manifest.json/chart.json + redutor de dificuldade
            ├── tear-hero.js                       # [EDITAR] Estado SELECT_TRACK, sustains, clock Web Audio e progresso escalado
            └── tracks/                            # [NOVO] Catálogo local de 8 a 12+ músicas (migrado da raiz)
                ├── manifest.json                  # Índice das músicas disponíveis
                ├── 01-linkin-park-faint/
                │   ├── audio.ogg                  # (ignorado no Git)
                │   ├── cover.jpg                  # 512x512 recomendado
                │   └── chart.json                 # Notas da guitarra + sustains + metadados rítmicos
                ├── 02-ramones-blitzkrieg-bop/
                │   ├── audio.ogg
                │   ├── cover.jpg
                │   └── chart.json
                ├── 03-black-sabbath-iron-man/
                │   ├── audio.ogg
                │   ├── cover.jpg
                │   └── chart.json
                └── 04-nirvana-smells-like-teen-spirit/
                    ├── audio.ogg
                    ├── cover.jpg
                    └── chart.json
```

> **Compatibilidade de codec:** `.ogg` (Vorbis) é suportado nativamente em Chrome, Edge e Firefox desktop (alvos do projeto, inclusive pela Web Serial API). O loader aceitará `audio` definido no `manifest.json`, permitindo usar `.ogg` ou `.mp3` transparentemente se algum dia for necessário.

---

## 3. Contratos de Dados (`manifest.json` e `chart.json`)

### 3.1. Catálogo Central (`assets/tracks/manifest.json`)

Permite adicionar novas músicas até 12 (ou mais) apenas criando a pasta e registrando um objeto no JSON, sem editar código JavaScript:

```json
{
  "version": 1,
  "tracks": [
    {
      "id": "01-linkin-park-faint",
      "title": "Faint",
      "artist": "Linkin Park",
      "album": "Meteora",
      "year": 2003,
      "bpm": 135,
      "durationSec": 162,
      "difficultyRating": 3,
      "accentColor": "#e11d48",
      "audio": "assets/tracks/01-linkin-park-faint/audio.ogg",
      "cover": "assets/tracks/01-linkin-park-faint/cover.jpg",
      "chart": "assets/tracks/01-linkin-park-faint/chart.json",
      "previewStart": 48.5,
      "previewDuration": 16.0
    }
  ]
}
```

> A opção **"Ritmo Livre"** (modo procedural atual) é injetada automaticamente pelo frontend no topo ou fim da lista com `isFreeMode: true`, não dependendo de nenhum arquivo `.ogg`.

### 3.2. Mapa Rítmico da Música (`chart.json`)

Schema enxuto, legível e preparado tanto para o conversor Python quanto para o editor DIY:

```json
{
  "version": 1,
  "id": "01-linkin-park-faint",
  "bpm": 135,
  "offsetMs": 0,
  "endTimeMs": null,
  "previewStart": 48.5,
  "previewDuration": 16.0,
  "tempoChanges": [
    { "timeMs": 0, "bpm": 135 }
  ],
  "powerPhrases": [
    { "id": 1, "startMs": 24000, "endMs": 29500 }
  ],
  "notes": [
    { "time": 2400, "lane": 0, "duration": 0 },
    { "time": 2844, "lane": 1, "duration": 0 },
    { "time": 3288, "lane": 2, "duration": 900 }
  ],
  "overrides": {
    "iniciante": null,
    "artesao": null,
    "mestre": null
  }
}
```

* **`time` (ms):** instante exato da nota na guitarra (antes de aplicar `offsetMs`).
* **`lane` (`0 | 1 | 2`):** `0 = pedal_esq`, `1 = batente`, `2 = pedal_dir`.
* **`duration` (ms):** `0` para nota curta; `>= 260` para nota longa (*sustain*).
* **`endTimeMs` (opcional):** se preenchido, encerra a partida suavemente (com fade-out de 1.5s) antes de intros/outros silenciosos longos.
* **`tempoChanges` (opcional):** usado apenas para desenhar as linhas horizontais de batida (*beat grid*) acompanhando mudanças de andamento na pista.
* **`overrides` (opcional):** se alguma música precisar de um chart escrito à mão para um nível específico, basta preencher `overrides.iniciante` (etc.); caso seja `null`, a engine deriva automaticamente a partir de `notes`.

---

## 4. Arquitetura do Motor de Áudio (`tear-hero-audio.js`)

### 4.1. Fonte Única da Verdade (`AudioContext.currentTime`)

* **Lazy Decoding com Cache Recente:**
  * Ao iniciar uma partida com música real, chama `loadTrackBuffer(trackId, audioUrl)` usando `fetch` + `ctx.decodeAudioData`.
  * Mantém em memória no máximo os **2 últimos `AudioBuffer`s** decodificados (LRU simples), evitando consumir centenas de MB de RAM com 12 músicas.
  * Exibe um indicador discreto de carregamento na contagem regressiva caso a decodificação ainda esteja em andamento (localmente leva ~150–400 ms).
* **Agendamento com Lead-in Negativo:**
  * `leadInSec = travelMs / 1000` (ou valor fixo de `1.8s` para garantir visualização limpa das primeiras notas mesmo em músicas que abrem no instante `0.0s`).
  * `trackStartCtxTime = ctx.currentTime + leadInSec`.
  * `sourceNode.start(trackStartCtxTime, 0)`.
  * A qualquer momento durante `PLAYING`:
    ```js
    songTimeMs = (ctx.currentTime - trackStartCtxTime) * 1000 - offsetMs;
    ```
  * A avaliação de acerto no callback de hardware usa o mesmo `ctx.currentTime` (compensando `ctx.outputLatency || 0` quando suportado), eliminando qualquer *drift* entre áudio e vídeo.
* **Pause / Resume Preciso:**
  * `pauseTrack()`: calcula `pausedAtSec = ctx.currentTime - trackStartCtxTime`, para e desconecta o `AudioBufferSourceNode`.
  * `resumeTrack()`: cria novo `AudioBufferSourceNode`; se `pausedAtSec < 0` (pausou durante o lead-in), agenda `start(ctx.currentTime + Math.abs(pausedAtSec), 0)`; senão, `start(ctx.currentTime, pausedAtSec)` e atualiza `trackStartCtxTime = ctx.currentTime - pausedAtSec`.
* **Encerramento Natural e `endTimeMs`:**
  * Monitora o término real via `songTimeMs >= effectiveEndMs` (onde `effectiveEndMs = chart.endTimeMs || buffer.duration * 1000`), aplicando um fade-out suave de `600 ms` se encerrado via `endTimeMs`.

### 4.2. Prévia do Refrão (Streaming Leve)

* Usa um `HTMLAudioElement` dedicado (não ocupa RAM com PCM decodificado) roteado por um `MediaElementAudioSourceNode` → `previewGain` → `masterGain` (ou ramp de `audio.volume` com `requestAnimationFrame` caso haja restrição de reconexão).
* **Fluxo de Disparo:**
  * **Debounce de `250 ms`:** se o usuário passar o cursor rapidamente sobre 5 capas ou pisar rápido nos pedais, cancela o timer anterior e só inicia a prévia onde parou.
  * **Seek para o refrão:** define `audio.currentTime = track.previewStart` (aguardando `loadedmetadata`/`canplay` quando trocar de faixa).
  * **Fade-in / Fade-out de `300 ms`:** evita cliques abruptos no alto-falante.
  * **Loop suave:** quando `audio.currentTime >= previewStart + previewDuration - 0.35`, executa fade-out, retorna para `previewStart` e faz fade-in novamente.
  * **Comportamento hover vs. pedal:**
    * Navegação por **pedal/teclado**: prévia toca em loop continuamente para a faixa focada.
    * **Hover do mouse** em um card: prévia toca para o card sob o cursor; ao sair (`mouseleave`), executa fade-out de `300 ms` (e, se o usuário não clicou, permanece em silêncio até novo hover ou acionamento de pedal).
  * Ao sair da tela `SELECT_TRACK` (ir para Dificuldade, voltar para Peças ou fechar TearHero), `stopPreview()` interrompe imediatamente com fade-out rápido (`150 ms`).

### 4.3. Mixagem e SFX na Gameplay

* Barramento `trackGain` separado de `sfxGain`.
* **Em músicas reais:**
  * Acertos (`PERFEITO`/`BOM`) **não** disparam `hit_left`/`hit_center`/`hit_right` tonais (mantendo a guitarra limpa).
  * **Erro (`miss`):** toca o SFX `miss` (corda abafada) + aplica *ducking* momentâneo no `trackGain` (reduz para `~55%` por `160 ms` e retorna suavemente em `120 ms`), dando feedback tátil/auditivo fiel ao *Guitar Hero*.
  * **Tear Power ativo:** mantém SFX `tear_power` + leve reforço de presença (`trackGain` sobe ~`+8%` com proteção contra clipping via `DynamicsCompressorNode` opcional no master).
* **No modo "Ritmo Livre":** mantém 100% do comportamento atual (groove sintetizado + SFX de marimba nos acertos).

---

## 5. Adaptações na Engine do Jogo (`tear-hero.js` e `tear-hardware.js`)

### 5.1. Máquina de Estados (3 Etapas)

```text
[IDLE]
  │ (botão TearHero)
  ▼
[SELECT_TEMPLATE]    ◄── Pedal Esq/Dir navegam • Batente confirma
  │
  ▼
[SELECT_TRACK]       ◄── Pedal Esq/Dir navegam (com prévia) • Hover mouse (com prévia) • Batente confirma
  │                      (Lista inclui músicas do manifest.json + "Ritmo Livre")
  ▼
[SELECT_DIFFICULTY]  ◄── Pedal Esq/Dir escolhem Iniciante / Artesão / Mestre • Batente inicia
  │                      (Em músicas reais, cards exibem Densidade/Velocidade em vez de BPM fixo)
  ▼
[COUNTDOWN]          ◄── Pré-carrega/decodifica .ogg se necessário + contagem 3-2-1-TECER!
  │
  ▼
[PLAYING] ◄──► [PAUSED]
  │ (fim da música ou endTimeMs; no Ritmo Livre: 100% das 64 fileiras)
  ▼
[RESULTS]            ◄── Peça 100% pronta + Nome da música + Capa miniatura + Score + Precisão + Rank
                         Pedal Esq: Trocar Música • Batente: Jogar Novamente • Pedal Dir: Trocar Dificuldade
```

### 5.2. Redução Automática de Dificuldade (`tear-hero-tracks.js`)

A partir do array `notes` principal do `chart.json` (mapeado pensando no nível **Mestre**):

| Nível | `travelMs` | `perfectMs` | `goodMs` | `minSameLaneMs` | `minAnyLaneMs` | Regra de Redução de Notas |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **Iniciante** | `1850 ms` | `±95 ms` | `±180 ms` | `460 ms` | `340 ms` | Mantém notas de cabeças de tempo/riff principal e sustains longos (`>= 450 ms`), descartando ornamentos e notas muito próximas. |
| **Artesão** | `1450 ms` | `±75 ms` | `±145 ms` | `310 ms` | `220 ms` | Mantém a maioria dos riffs e sustains (`>= 300 ms`), filtrando apenas rajadas rápidas. |
| **Mestre** | `1150 ms` | `±60 ms` | `±120 ms` | `210 ms` | `155 ms` | Chart completo da guitarra, apenas aplicando guarda de segurança física (`>= 210 ms` na mesma trilha por causa do debounce de `50 ms` do ESP32). |

* Se `chart.overrides[diffId]` existir, utiliza-o diretamente (ainda passando pela guarda de segurança mínima do ESP32).
* Em todos os níveis, notas em `powerPhrases` recebem `phraseId` automaticamente para carregar o **Tear Power**.

### 5.3. Mecânica e Renderização de Notas Longas (*Sustain*)

1. **Estrutura em runtime de cada nota:**
   ```js
   {
     id, time, lane, duration,
     endTime: time + duration,
     isSustain: duration >= 260,
     hit: false,
     missed: false,
     holding: false,        // true enquanto jogador mantém a trilha pressionada após acertar a cabeça
     holdCompleted: false,  // true ao atingir endTime - 150ms
     holdReleasedEarly: false,
     holdProgressMs: 0,     // quanto já foi pontuado continuamente
     phraseId
   }
   ```
2. **Ciclo de Vida do Sustain:**
   * **Press dentro da janela (`perfectMs` / `goodMs`):** registra acerto normal (`registerHit`), soma combo e, se `note.isSustain`, marca `note.holding = true`.
   * **Durante `tick()` com `note.holding === true`:**
     * Enquanto `run.laneHeld[note.lane]` for `true`: avança `holdProgressMs`, soma pontuação contínua (ex.: `+45 pts/s × multiplicador`), carrega **Tear Power** suavemente (`+2.2%/s`), gera faíscas contínuas no receptor e mantém a animação/glow ativo no pedal correspondente do tear 3D.
     * Ao atingir `songTime >= note.endTime - 150`: marca `note.holdCompleted = true`, `note.holding = false` e dispara um pequeno burst final de partículas.
   * **Release antes do fim (`songTime < note.endTime - 150`):**
     * Marca `note.holding = false` e `note.holdReleasedEarly = true`.
     * **Não quebra o combo e não conta `miss`** (estilo Guitar Hero). Apenas interrompe os pontos extras e escurece/acinzenta o restante da cauda visual.
3. **Ajuste de Entrada Mouse/Touch:**
   * Em `tear-hero.js` (`pointerdown` no `#th-highway-canvas`): substituir o `setTimeout(..., 120)` por rastreamento real do `pointerId` ativo, disparando `release` em `pointerup` / `pointercancel`.
   * Em `tear-hardware.js` (botões virtuais do HUD): quando `inputInterceptor` (TearHero) estiver ativo, disparar `release` imediatamente no `pointerup`/`pointercancel` (sem o delay de `140 ms`).
4. **Renderização na Pista (`renderHighway`):**
   * Antes de desenhar a cabeça circular da nota, se `note.isSustain`, calcular a projeção em perspectiva do ponto inicial (`uStart = note.holding ? 1.0 : uHead`) até o ponto final (`uEnd = 1 - (note.endTime - run.songTime) / travel`).
   * Desenhar um trapézio/fita luminosa centralizada na trilha (mais larga perto da linha de acerto, afinando em perspectiva ao fundo), com núcleo brilhante branco quando `note.holding === true`, cor padrão da trilha antes do acerto, dourado/arco-íris em *Tear Power* e cinza translúcido se `holdReleasedEarly` ou `missed`.

### 5.4. Progresso da Tecelagem Sincronizado à Música

* Em músicas reais, ao criar `run`, o total de notas jogáveis (`totalChartNotes`) define a taxa de avanço por nota para `weaver`:
  * Cada nota (acertada **ou** perdida) avança `totalRows / totalChartNotes` no progresso visual da trama:
    * **Acerto (`perfect`/`good`):** tece a faixa com alinhamento perfeito e cores vivas.
    * **Erro (`miss`):** aplica a marca sutil de desalinhamento artesanal (`hadMiss = true`) naquela faixa, sem travar o avanço da peça.
  * Ao atingir `songTimeMs >= effectiveEndMs`, finaliza qualquer fração residual para garantir a peça **100% concluída** no mockup final, preservando a **Precisão %** e o **Rank (`S/A/B/C`)** reais como medida de desempenho.
* No modo **"Ritmo Livre"**, mantém o comportamento atual (termina ao atingir `totalRows = 64` acertos).

---

## 6. Design da Tela `SELECT_TRACK` (`tear-hero.css` + `tear-hero.js`)

Layout responsivo em glassmorphism coerente com o sistema visual (`Archivo`, temas claro e escuro):

```text
+----------------------------------------------------------------------------------+
| Etapa 2 de 3 • Repertório Musical                                                |
| Escolha a música para tecer                                                      |
|                                                                                  |
| +-------------------------------+  +-------------------------------------------+ |
| |   [ CAPA GRANDE 220x220 ]     |  | ▶ [capa] Faint              Linkin Park   | |
| |   (ambient glow colorido)     |  |   [capa] Blitzkrieg Bop     Ramones       | |
| |                               |  |   [capa] Iron Man           Black Sabbath | |
| |  Faint                        |  |   [capa] Smells Like Teen…  Nirvana       | |
| |  Linkin Park • 2003           |  |   [ ...  até 12+ faixas com scroll ... ]  | |
| |  135 BPM • 2:42 • ★★★☆☆       |  |   [ ♪  ] Ritmo Livre        Modo Clássico | |
| |  [ılılı Prévia do refrão]     |  |                                           | |
| +-------------------------------+  +-------------------------------------------+ |
|                                                                                  |
| [ ← Trocar peça ]                                      [ Escolher Dificuldade ▼ ]|
|  ◀ Pedal Esq [1/A]: Anterior    ▼ Batente [2/S]: Confirmar    ▶ Pedal Dir [3/D]  |
+----------------------------------------------------------------------------------+
```

* **Fallback de Capa:** caso `cover.jpg` falhe ou ainda não tenha sido baixado para uma nova música, exibe automaticamente uma capa procedural elegante com gradiente na `accentColor` da faixa + iniciais/ícone de guitarra (sem imagem quebrada).
* **Auto-scroll suave:** ao navegar pelos pedais (`pedal_esq` / `pedal_dir`), o item selecionado na lista à direita chama `scrollIntoView({ block: 'nearest', behavior: 'smooth' })`.
* **Indicador visual de prévia:** micro-equalizador animado (`3 barras CSS`) no painel esquerdo e no item tocando quando a prévia estiver ativa.

---

## 7. Pipeline Híbrido de Mapeamento de Guitarra

### 7.1. Conversor Python (`tools/convert_chart.py`)

Ferramenta CLI sem dependências pesadas (parser puro em Python para `.chart` do Moonscraper/Clone Hero, com suporte opcional a `.mid` via `mido` se instalado):

1. **Leitura da trilha de guitarra:** extrai `[SyncTrack]` (BPMs e resolução em *ticks*), `[ExpertSingle]` (ou fallback `HardSingle`/`MediumSingle`) e frases de *Star Power* (`S 2`).
2. **Mapeamento 5 botões → 3 trilhas do Tear:**
   * Preserva o **contorno melódico** (notas mais graves tendem à esquerda `0`, médias ao centro `1`, agudas à direita `2`) evitando repetições artificiais:
     * Verde (`0`) → `0` (`pedal_esq`)
     * Vermelho (`1`) → `0` ou `1` (conforme direção do movimento anterior)
     * Amarelo (`2`) → `1` (`batente`)
     * Azul (`3`) → `1` ou `2` (conforme direção)
     * Laranja (`4`) → `2` (`pedal_dir`)
   * **Acordes (notas simultâneas):** colapsados em **uma única nota** (pois no tear pisar os 2 pedais simultaneamente ativa o Tear Power), priorizando a nota mais aguda (melodia principal).
3. **Ergonomia dos Sustains:**
   * Converte duração em *ticks* para milissegundos (`duration >= 260 ms`).
   * **Regra padrão (`--sustain-lanes=pedals`):** se uma nota longa cair na trilha `1` (batente), realoca inteligentemente para `0` (`pedal_esq`) ou `2` (`pedal_dir`) conforme a altura original do frete, evitando segurar o batente físico (com flag `--sustain-lanes=all` disponível se quiser testar nas 3 trilhas).
4. **Filtro físico do ESP32:** garante intervalo mínimo configurável (`--min-same-lane=210`, `--min-any-lane=155`), preservando notas em cabeças de compasso/tempo forte.
5. **Saída:** gera `chart.json` pronto para copiar na pasta da música.

Exemplo de uso futuro:
```bash
python3 tools/convert_chart.py \
  --input faint.chart \
  --output Vis-o-computacional/tear-3d/assets/tracks/01-linkin-park-faint/chart.json \
  --id 01-linkin-park-faint \
  --offset-ms 0 \
  --preview-start 48.5
```

### 7.2. Mini Editor / Calibrador DIY no Navegador (`Vis-o-computacional/tear-3d/chart-editor.html`)

Página local simples (acessível em `http://localhost:8000/chart-editor.html`) para fechar o ciclo de produção com rapidez:

* **Carregar música e chart:** seleciona qualquer faixa do `manifest.json` (ou faz upload local de `.ogg` + `.json`).
* **Calibrador de `offsetMs`:** toca a música no mesmo `AudioContext.currentTime` com clique de metrônomo opcional e slider/botões `±10 ms` / `±50 ms` para sincronizar na hora um chart convertido.
* **Marcador de Prévia e Fim:** botões *"Marcar início do refrão aqui"* (`previewStart`), *"Testar prévia"* e *"Marcar fim da música"* (`endTimeMs`).
* **Modo Gravação DIY (Teclado `1/2/3` ou Pedais ESP32):**
  * Toca a música em `0.5×`, `0.75×` ou `1.0×` gravando `keydown` + duração até `keyup` (gerando sustains automaticamente quando segurado `>= 260 ms`).
  * Opção de quantização suave ao BPM (1/4, 1/8 ou livre).
* **Timeline visual simples (Canvas):** permite clicar em notas para apagar, mover de trilha (`0/1/2`), ajustar duração de sustain ou regravar apenas um trecho (*punch-in*).
* **Exportação:** botão **"Baixar `chart.json`"** e **"Copiar trecho do `manifest.json`"**.

---

## 8. Plano de Execução por Fases (Para Quando For Aprovado)

### Fase 1 — Infraestrutura de Tracks e Catálogo
- [ ] Mover as 4 faixas de `tracks/` para `Vis-o-computacional/tear-3d/assets/tracks/` com pastas padronizadas (`01-linkin-park-faint`, `02-ramones-blitzkrieg-bop`, `03-black-sabbath-iron-man`, `04-nirvana-smells-like-teen-spirit`).
- [ ] Atualizar `.gitignore` para ignorar `*.ogg` em `assets/tracks/`.
- [ ] Criar `assets/tracks/manifest.json` e o módulo `assets/tear-hero-tracks.js` (loader + cache + redutor automático de dificuldade).

### Fase 2 — Motor de Áudio Sincronizado e Prévia (`tear-hero-audio.js`)
- [ ] Implementar decodificação sob demanda com cache LRU, relógio baseado em `AudioContext.currentTime` (com *lead-in* negativo e `offsetMs`), `pauseTrack()` / `resumeTrack()` e encerramento via `endTimeMs`.
- [ ] Implementar canal de prévia via `HTMLAudioElement` com debounce (`250 ms`), fade-in/out (`300 ms`) e loop do trecho de destaque.
- [ ] Implementar modo SFX estilo Guitar Hero (sem som tonal nos acertos + *ducking* momentâneo no erro + preservação do modo Ritmo Livre).

### Fase 3 — Notas Longas, Progresso Escalado e Tela `SELECT_TRACK` (`tear-hero.js`, `tear-hero.css`, `tear-hardware.js`)
- [ ] Adicionar o estado `SELECT_TRACK` com layout de painel dividido, capas (com fallback), prévia no hover e nos pedais, e opção "Ritmo Livre".
- [ ] Atualizar `SELECT_DIFFICULTY` e `RESULTS` para exibir metadados da música selecionada.
- [ ] Implementar lógica e renderização em perspectiva de **notas longas (sustain)**, incluindo pontuação contínua, partículas e tolerância de soltura de `150 ms` sem quebra de combo.
- [ ] Corrigir eventos de `pointerup`/`pointercancel` no canvas da pista e nos botões virtuais de `tear-hardware.js` para suportar sustain via mouse/toque.
- [ ] Escalar o avanço do `weaver` pelo total de notas do chart e encerrar a partida no fim da música (mantendo 64 fileiras no Ritmo Livre).

### Fase 4 — Ferramentas de Charting (Híbrido)
- [ ] Implementar `tools/convert_chart.py` (parser `.chart`/`.mid`, mapeamento 5→3 trilhas, sustains nos pedais por padrão, filtro físico ESP32).
- [ ] Implementar `Vis-o-computacional/tear-3d/chart-editor.html` (calibrador de offset, marcador de refrão, gravador DIY com sustains e exportação de `chart.json`).

### Fase 5 — Validação e Testes
- [ ] **Sincronização:** validar ausência de *drift* do início ao fim em faixas de 2–6 min, incluindo múltiplos ciclos de Pausar/Retomar.
- [ ] **Sustains:** testar com ESP32 físico (USB/WebSocket), teclado (`1/A`, `2/S`, `3/D`) e mouse, verificando soltura antecipada (sem perder combo) e tolerância final (`150 ms`).
- [ ] **Prévia e Navegação:** testar hover rápido com mouse, saída de cursor, navegação pelos pedais e confirmação pelo batente sem sobreposição de áudios.
- [ ] **Regressão:** validar que o modo **Ritmo Livre**, a cena 3D do tear, os temas claro/escuro e `celular.html` continuam intactos.
