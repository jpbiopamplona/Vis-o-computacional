# Plano de Implementação e Atualização — Projeto Tear & Modo TearHero

> **Status:** Plano aprovado após alinhamento de requisitos (pronto para implementação).  
> **Escopo:** Versão Desktop (`Vis-o-computacional/tear-3d/index.html` e assets associados). A versão mobile (`celular.html`) permanece inalterada.  
> **Restrição:** Nenhum commit git deve ser realizado nesta etapa.

---

## 1. Visão Geral e Objetivos

Este documento detalha o plano técnico para duas frentes no repositório `esp32_tear_controller`:

1. **Atualizações de Layout e Interface (`index.html` e `tear.css`):**
   - Inserir o botão **TearHero** dentro da barra de navegação de ferramentas (junto a *Separar peças*, *Gestos* e *Produção*).
   - Centralizar as duas barras de navegação (`.seg` de **Vistas** e `.seg` de **Ferramentas**) empilhadas no centro superior.
   - Reposicionar o modal **Produção / Modo Manual (`#prod`)** acima do HUD **Controle do Tear (`#hw-status-badge`)**, eliminando a sobreposição atual entre os dois painéis no canto inferior direito.

2. **Nova Experiência Gamificada — TearHero:**
   - Criar um modo de jogo rítmico inspirado em *Guitar Hero*, controlado pelos sensores físicos do ESP32 (`pedal_esq`, `batente`, `pedal_dir`) e também compatível com o modo virtual (mouse e teclado `1/A`, `2/S`, `3/D`).
   - Integrar o jogo como um **overlay translúcido (glassmorphism)** sobre o modelo 3D do tear, animando o tear e revelando em tempo real o tecido colorido sendo tecido.
   - Estruturar um **catálogo interno e escalável de templates de peças** (tecidos, roupas, acessórios, peças de decoração e utilitários), iniciando na v1 com o template colorido da **logo do SENAI** e um seletor de dificuldade/ritmo navegável pelos pedais e confirmado pelo batente.
   - Adicionar **efeitos visuais estimulantes** e um **sistema de áudio híbrido** (pronto para SFX/trilhas de Pixabay, Freesound e OpenGameArt, com fallback sintetizado via Web Audio API).

---

## 2. Resumo das Decisões de Design Alinhadas

| Eixo | Decisão Definida |
| :--- | :--- |
| **Apresentação Visual** | Overlay integrado sobre a cena 3D (glassmorphism), mantendo o tear 3D visível, animado e exibindo a trama colorida em tempo real + mini-preview 2D. |
| **Geração de Notas** | Padrões livres estilo *Guitar Hero* nas 3 trilhas (`pedal_esq`, `batente`, `pedal_dir`), priorizando desafio rítmico (incluindo sequências rápidas e notas consecutivas). |
| **Ativação do Tear Power** | Manual por combo físico (`pedal_esq` + `pedal_dir` simultâneos) ou tecla `Espaço`/botão na tela quando barra ≥ 50%, com opção de ativação automática ao atingir 100%. |
| **Áudio e SFX** | Motor híbrido: suporte nativo a arquivos locais MP3/OGG curados de Pixabay/Freesound/OpenGameArt + fallback imediato via Web Audio API. |
| **Progressão e Encerramento** | Progresso por peça completa (sem Game Over punitivo); acertos tecem novas fileiras coloridas, erros geram desalinhamento sutil na trama e zeram o multiplicador. Ao atingir 100%, exibe resumo final com ranking (`S/A/B/C`). |
| **Seleção Inicial (Pedais + Batente)** | Carrossel com `"Tecido SENAI"` como único template jogável na v1 (base escalável para futuras categorias) + seletor de dificuldade (**Iniciante**, **Artesão**, **Mestre**), ambos navegados com `pedal_esq`/`pedal_dir` e confirmados com `batente`. |
| **Layout da Topbar e `#prod`** | Título à esquerda, as duas navs empilhadas e centralizadas no centro superior, menu (`burger`) à direita; modal `#prod` ancorado acima do HUD do ESP32 (`bottom: 205px; right: 20px`), subindo até perto do topo direito. |
| **Estética** | Respeita rigorosamente o sistema visual existente (`Archivo`, tokens CSS `--glass`, `--bg1`, `--bg2`, `--accent`, `--line`, `--shadow`, suporte automático a temas claro e escuro). |

---

## 3. Parte 1 — Atualizações de Layout e UI

### 3.1. Inclusão do TearHero na Nav de Ferramentas

No arquivo `Vis-o-computacional/tear-3d/index.html`, adicionar o botão `#hero-btn` dentro da segunda `.seg` (`aria-label="Ferramentas"`), mantendo o mesmo padrão de acessibilidade (`aria-pressed`):

```html
<div class="seg glass" role="group" aria-label="Ferramentas">
  <button id="explode-btn" aria-pressed="false">Separar peças</button>
  <button id="cam-btn2">Gestos</button>
  <button id="prod-btn" aria-pressed="true">Produção</button>
  <button id="hero-btn" aria-pressed="false">TearHero</button>
  <button id="full-btn">Tela cheia</button>
  <a href="caminho_corrente_pedais.html" ...>⚡ Circuito</a>
</div>
```

### 3.2. Centralização das Duas Navs na `.topbar`

Atualmente (`.topbar` em `Vis-o-computacional/tear-3d/assets/tear.css`), a barra superior usa `justify-content: space-between` com o bloco `.tools` empurrado para a direita, o que ocupa o topo direito e limita o espaço vertical acima do HUD do ESP32.

**Nova estrutura desktop (`> 900px`) em CSS Grid de 3 colunas:**

```text
+---------------------------------------------------------------------------------------------------+
| [Título: Tear de pedal]        [ Visão geral | Frente | Lateral | Topo ]                 [ ≡ ]    |
| [Subtítulo compacto...]  [ Separar | Gestos | Produção | TearHero | Tela cheia | ⚡ ]             |
+---------------------------------------------------------------------------------------------------+
|                                                                             +-------------------+ |
|                                                                             | Modal Produção /  | |
|                                  [ Modelo 3D do Tear ]                      | Modo Manual       | |
|                                                                             | (#prod)           | |
|                                                                             | bottom: 205px     | |
|                                                                             +-------------------+ |
|                                                                                                   |
|                                                                             +-------------------+ |
|                    [ Ciclo de tecelagem (#cycle) ]                          | Controle do Tear  | |
|                                                                             | (#hw-status-badge)| |
+---------------------------------------------------------------------------------------------------+
```

**Regras CSS planejadas em `tear.css`:**
- `.topbar`:
  - `display: grid; grid-template-columns: 1fr auto 1fr; align-items: start; gap: 12px;`
  - Coluna 1 (`header > div:first-child`): alinhada à esquerda (`justify-self: start`), com `.sub` mantido legível e compacto (`max-width: 280px`).
  - Coluna 2 (`.tools-center` ou `.nav-stack`): container central (`justify-self: center; display: flex; flex-direction: column; align-items: center; gap: 6px;`) abrigando as duas `.seg` empilhadas (Vistas em cima, Ferramentas com TearHero embaixo).
  - Coluna 3 (`#panel-btn`): alinhado à direita (`justify-self: end`).
- Benefício imediato: o lado direito da tela fica livre desde `top: 72px` até a base da viewport.

### 3.3. Reposicionamento do Modal Produção / Modo Manual (`#prod`)

Atualmente:
- `#prod` está em `bottom: 86px; right: calc(20px + var(--pw)); max-height: calc(100% - 190px);`.
- `#hw-status-badge` (criado em `tear-hardware.js`) está fixo em `bottom: 20px; right: 20px;` com altura média de ~165px–175px, cobrindo a parte inferior de `#prod`.

**Correção planejada:**
1. Em `tear.css`, alterar `#prod` no desktop para:
   - `bottom: 205px;` (garantindo folga visual de ~16px–24px acima do `#hw-status-badge`).
   - `right: calc(20px + var(--pw));`
   - `max-height: calc(100vh - 285px);` (permitindo que o modal suba até `~80px` do topo direito, abaixo apenas do botão `#panel-btn`, com scroll interno suave caso os *Parâmetros e referências* sejam expandidos).
2. **Prevenção de colisão com `#cam` (câmera de Gestos):**
   - Quando a câmera de gestos (`#cam`) estiver ativa, posicioná-la em `top: 126px; left: 20px;` (ou deslocar `#cam` para a esquerda de `#prod`: `right: calc(354px + var(--pw)); top: 76px;`) quando `#prod` estiver visível, garantindo que `#cam`, `#prod` e `#hw-status-badge` nunca se sobreponham.
3. **Alinhamento fino com `#panel` aberto (`--pw`):**
   - Opcionalmente sincronizar a margem direita de `#hw-status-badge` com a variável `--pw` (ou manter transição suave) para coerência quando o menu lateral abrir.
4. **Visibilidade durante o TearHero:**
   - Ao entrar no modo **TearHero**, ocultar temporariamente `#prod`, `#info` e `#cycle` (via classe `body.hero-on`) para manter a tela limpa e focada no jogo e no tear 3D; ao sair do TearHero, restaurar automaticamente o estado anterior desses painéis.

---

## 4. Parte 2 — Arquitetura Modular do TearHero

Para manter o projeto leve, sem etapa de build (Vanilla HTML/CSS/JS, compatível com GitHub Pages, Netlify e abertura local), o TearHero será organizado em módulos coesos dentro de `Vis-o-computacional/tear-3d/assets/`:

```text
Vis-o-computacional/tear-3d/
├── index.html                        # [EDITAR] Botão TearHero, topbar centralizada, links CSS/JS e container #tear-hero-root
└── assets/
    ├── tear.css                      # [EDITAR] Grid da topbar, navs centralizadas, #prod acima do HUD ESP32, regra body.hero-on
    ├── tear.js                       # [EDITAR] Extensão controlada de window.loomHardware (textura dinâmica, cores de flash, câmera)
    ├── tear-hardware.js              # [EDITAR] Barramento de eventos de sensor + interceptação limpa quando TearHero está ativo
    ├── tear-hero.css                 # [NOVO] Estilos glassmorphism do TearHero (menu, highway 3D-feel, HUD, partículas, resultados)
    ├── tear-hero-templates.js        # [NOVO] Registro escalável de templates + Template v1 "Tecido SENAI" colorido
    ├── tear-hero-audio.js            # [NOVO] Motor de áudio híbrido (MP3/OGG + Web Audio API fallback)
    ├── tear-hero.js                  # [NOVO] Engine rítmica, state machine, scoring, Tear Power, renderização da pista e efeitos visuais
    └── audio/                        # [NOVO] Pasta para arquivos MP3/OGG curados de Pixabay/Freesound/OpenGameArt (opcional no runtime devido ao fallback)
        └── README.md                 # Créditos, licenças (CC0/Pixabay/CC-BY) e lista de mapeamento dos arquivos
```

### 4.1. Pontos de Integração nos Arquivos Existentes

#### A) `assets/tear-hardware.js`
Hoje `handleHardwareEvent(data)` aciona diretamente `window.loomHardware` para controlar o ciclo manual do tear. Para integrar o TearHero sem duplicar leitura serial/WebSocket/teclado:
- Expor `window.loomInputBus` (ou método `window.loomHardwareInput.setInterceptor(fn)`):
  - Sempre que chegar um evento `{ sensor, action }` (via Web Serial, WebSocket, clique no HUD virtual ou teclado `1/A`, `2/S`, `3/D`), atualizar os LEDs visuais do HUD (`hwState` + `updateHUD()`).
  - Se houver um interceptor ativo (modo **TearHero** ligado), encaminhar `{ sensor, action, timestamp: performance.now(), state: { ...hwState } }` para o TearHero e retornar sem executar a máquina de estados do modo manual tradicional.
- Garantir que o combo físico **`pedal_esq` + `pedal_dir` simultâneos** funcione mesmo com pequenas diferenças de milissegundos (janela de chord de `120ms` gerenciada no `tear-hero.js`).

#### B) `assets/tear.js`
Adicionar à API existente `window.loomHardware` apenas os ganchos necessários para o TearHero conversar com o modelo 3D:
- `setClothTextureCanvas(canvas)`: substitui a textura `map` de `clothMesh` e `clothRoll` por uma `THREE.CanvasTexture` vinculada ao canvas progressivo do template atual, retornando um handle `markClothDirty()` para atualizar `texture.needsUpdate = true` a cada acerto sem realocar geometria.
- `restoreDefaultCloth()`: restaura as texturas originais `TX.cloth` e `TX.clothRoll` ao sair do TearHero.
- `triggerHeroWeaveStep(sensor, colorHex, quality)`:
  - Dispara um micro-movimento ágil e satisfatório no modelo 3D (pedal esquerdo/direito desce ou batente golpeia + avanço de `T` proporcional à fileira tecida).
  - Acende o emissivo do pedal/batente com a cor da trilha correspondente (`colorHex`) e intensidade extra quando `Tear Power` estiver ativo.
- `setHeroCamera(active)`: ao entrar no TearHero, executa um `tweenTo(...)` suave posicionando o tear 3D ligeiramente à direita/ângulo frontal-isométrico para dar destaque ao tecido colorido sendo produzido enquanto a pista rítmica fica na região esquerda/central-esquerda; ao sair, retorna à vista anterior.
- `setHeroGlow(active)`: intensifica suavemente a luz de recorte (`rim`) ou adiciona pulso emissivo durante o **Tear Power**.

---

## 5. Parte 3 — Design Detalhado da Experiência e Mecânicas do TearHero

### 5.1. Identidade Visual e Mapeamento das 3 Trilhas

Respeitando o design glassmorphism e a tipografia `Archivo` do projeto, cada sensor recebe uma cor vibrante de alto contraste (testada em modo claro e escuro) + forma/ícone próprio para acessibilidade:

| Trilha | Sensor ESP32 | Atalhos Virtuais | Cor Principal | Brilho (Hit/Glow) | Ícone / Papel no Menu |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1 (Esquerda)** | `pedal_esq` | `1` ou `A` | Azul Elétrico `#3498db` | `#74c0fc` | `◀` Navegar Anterior |
| **2 (Centro)** | `batente` | `2` ou `S` | Esmeralda `#2ecc71` | `#69f0ae` | `▼` Confirmar / Selecionar |
| **3 (Direita)** | `pedal_dir` | `3` ou `D` | Âmbar Solar `#f39c12` | `#ffd166` | `▶` Navegar Próximo |

> **Coerência com o projeto atual:** Em `tear.js`, `flashPedal` já utiliza `#3498db` e `flashBeater` utiliza `#2ecc71`. Manter essas cores e adicionar `#f39c12` para o Pedal Direito preserva a familiaridade visual de quem já usou o modo ESP32.

### 5.2. Fluxo de Telas (Máquina de Estados)

```text
[IDLE / Desligado]
       │ (clique no botão "TearHero" na nav)
       ▼
[SELECT_TEMPLATE]  ◄── Pedal Esq (◀) / Pedal Dir (▶) navegam no carrossel
       │               Batente (▼) confirma o template ("Tecido SENAI")
       ▼
[SELECT_DIFFICULTY] ◄── Pedal Esq (◀) / Pedal Dir (▶) escolhem Iniciante / Artesão / Mestre
       │                Batente (▼) confirma e inicia
       ▼
[COUNTDOWN (3, 2, 1, TECER!)]
       │
       ▼
[PLAYING] ◄──► [PAUSED] (tecla Esc ou botão Pausar)
       │ (peça atinge 100% tecida)
       ▼
[RESULTS] ──► Mostra peça colorida pronta + Score + Precisão + Combo + Rank (S/A/B/C)
              Pedal Esq: Voltar aos Templates | Batente: Jogar Novamente | Pedal Dir: Trocar Dificuldade
```

- **Navegação 100% "Hands-Free" (pelo tear físico):** todos os menus do TearHero exibem legendas discretas no rodapé do card: `[Pedal Esq ◀]  [Batente: Confirmar]  [▶ Pedal Dir]`, permitindo jogar uma exposição inteira sem precisar tocar no mouse.
- **Compatibilidade total com mouse/teclado:** todos os cards e botões também respondem a clique direto e teclas `1/A`, `2/S`, `3/D`, `Espaço` e `Esc`.

### 5.3. Layout do Overlay durante a Partida (`PLAYING`)

```text
+---------------------------------------------------------------------------------------------------+
| [Topbar compacta / Botão Sair do TearHero + Som On/Off + Pausar]                                  |
+---------------------------------------------------------------------------------------------------+
|  +---------------------------+                                                                    |
|  |  SCORE: 14.850    [x4]    |                     [ Tear 3D ao fundo, ângulo aberto ]            |
|  |  COMBO: 32                |                     [ Tecido colorido SENAI crescendo ]            |
|  |  TEAR POWER [██████░░]75% |                     [ no rolo frontal em tempo real   ]            |
|  +---------------------------+                                                                    |
|  |     \   |   |   /         |                                         +------------------------+ |
|  |      \ ●|   |  /          |                                         | Mini-Preview 2D        | |
|  |       \ | ● | /           |                                         | Tecido SENAI (68%)     | |
|  |        \|   |/ ●          |                                         | [====================] | |
|  |  ═══════╪═══╪═══════      |  <-- Linha de Acerto (Hit Line)         +------------------------+ |
|  |   (◀)   (▼)   (▶)         |                                                                    |
|  |   Esq   Bat   Dir         |                                         +------------------------+ |
|  |  [PERFEITO! +400]         |                                         | Controle do Tear (ESP) | |
|  +---------------------------+                                         +------------------------+ |
+---------------------------------------------------------------------------------------------------+
```

- A pista rítmica é desenhada em um `<canvas>` de alta resolução (suporte `devicePixelRatio`) com leve perspectiva em trapézio (estilo *highway* do Guitar Hero), fundo translúcido escuro-glass que não bloqueia a visão do tear 3D ao lado.

### 5.4. Níveis de Dificuldade e Gerador de Padrões Livres

Como definido, as notas seguem **padrões livres estilo Guitar Hero**, gerados de forma determinística/musical por batidas (beats) a partir de um gerador de chart parametrizável:

| Dificuldade | BPM | Velocidade da Pista | Janela `PERFEITO` | Janela `BOM` | Características dos Padrões |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **Iniciante** | 88 BPM | Lenta (`1.9s` na tela) | `±90 ms` | `±175 ms` | Notas isoladas bem espaçadas, transições suaves entre trilhas |
| **Artesão** | 112 BPM | Média (`1.45s` na tela) | `±75 ms` | `±145 ms` | Alternâncias rápidas, duplas consecutivas na mesma trilha, sincopados |
| **Mestre** | 138 BPM | Rápida (`1.15s` na tela) | `±60 ms` | `±120 ms` | Sequências intensas (rajadas, escadas `1-2-3-2-1`, troca rápida de ritmo) |

- **Proteção física (debounce ESP32):** o firmware (`firmware_esp32.ino`) usa `DEBOUNCE_DELAY_MS = 50`. Portanto, o gerador de padrões garante um intervalo mínimo de segurança entre duas notas na *mesma* trilha (`>= 220ms` mesmo no nível Mestre), evitando que o debounce físico impeça acertos humanos reais.
- **Notas Especiais de Tear Power:** sequências especiais de notas (ex: blocos de 5 a 8 notas marcadas com contorno estrelado/dourado) concedem bônus extra na barra de **Tear Power** ao completar toda a frase sem erro, exatamente como as *Star Power Phrases* do Guitar Hero.

### 5.5. Pontuação, Multiplicador, Tear Power e Ranking

- **Pontuação base por acerto:**
  - `PERFEITO`: `+100 pts` × multiplicador ativo
  - `BOM`: `+60 pts` × multiplicador ativo
  - `ERRO` (nota perdida ou acionamento fora de janela): `+0 pts`, reseta combo e multiplicador para `1x`, adiciona marca sutil de desalinhamento na fileira atual.
- **Multiplicador de Combo:**
  - `0–9` acertos seguidos → `1x`
  - `10–19` acertos seguidos → `2x`
  - `20–29` acertos seguidos → `3x`
  - `30+` acertos seguidos → `4x`
- **Mecânica de Tear Power:**
  - Cada acerto enche a barra (`+4%` por Perfeito, `+2.5%` por Bom, `+15%` ao completar uma frase dourada).
  - **Ativação:**
    - A partir de **50%**, a barra pulsa indicando `"PRONTO! Pise os 2 pedais ou Espaço"`.
    - Pressionar `pedal_esq` + `pedal_dir` simultaneamente (janela `120ms`), pressionar `Espaço`, ou clicar no botão na HUD ativa o **Tear Power**.
    - Toggle configurável no menu/HUD: **"Auto-ativar Tear Power em 100%"** (ligado por padrão para facilitar em feiras/demonstrações com iniciantes).
  - **Efeito:** dobra o multiplicador atual (`2x`, `4x`, `6x`, até **`8x`**!), drena a barra gradualmente ao longo de ~8–10 segundos (proporcional à carga acumulada) e ativa o estado visual/sonoro *Overdrive*.
- **Critério de Conclusão e Ranking Final:**
  - A partida termina quando o jogador tece `100%` das fileiras do template (ex: ~60 a 80 notas acertadas — ajustado para durar cerca de 60–90 segundos por partida).
  - **Ranking:**
    - **S**: precisão `≥ 95%`
    - **A**: precisão `≥ 85%`
    - **B**: precisão `≥ 70%`
    - **C**: precisão `< 70%`

### 5.6. Efeitos Visuais Estimulantes

Todos renderizados a 60fps sem pesar a GPU (Canvas 2D + CSS GPU-accelerated + emissivo leve no Three.js):
1. **Explosão de Partículas (Fios e Faíscas):** cada `PERFEITO` gera 14–20 partículas luminosas na cor da trilha (ou dourado/arco-íris no Tear Power) que sobem e se dissipam com gravidade suave; `BOM` gera 8 partículas.
2. **Shockwave (Anel de Impacto):** anel expansivo no receptor da linha inferior sincronizado ao momento exato do acerto.
3. **Feedback Textual Animado:** pop-up elástico (`PERFEITO!`, `BOM!`, `ERROU`, `COMBO x10!`, `TEAR POWER 2×!`) com escala e fade-out.
4. **Rastro de Chamas / Energia no Combo Alto:** a partir de `3x`/`4x`, os receptores na base ganham aura pulsante.
5. **Estado Overdrive (Tear Power):** borda luminosa dourada/magenta ao redor da pista, raios sutis subindo nas laterais da pista, partículas contínuas e pulso emissivo nos componentes do tear 3D.
6. **Feedback de Erro Não-Destrutivo:** micro-tremor horizontal (`shake` de 150ms) na trilha errada + flash discreto vermelho na borda do receptor.
7. **Celebração de Peça Concluída:** chuva de confetes coloridos em canvas sobre o modal de resultados exibindo o tecido colorido da logo do SENAI finalizado.

---

## 6. Parte 4 — Arquitetura Escalável de Templates & Template Logo SENAI

### 6.1. Contrato Interno Escalável (`tear-hero-templates.js`)

O sistema será projetado como um **registro desacoplado de templates** (`window.TearHeroTemplates`), permitindo cadastrar novos tecidos, roupas, acessórios, peças de decoração ou utilitários sem alterar uma única linha da engine do jogo:

```javascript
/**
 * Schema padrão de um Template TearHero
 */
const TemplateSchemaExample = {
  id: 'tecido-senai',
  name: 'Tecido SENAI',
  category: 'tecido', // 'tecido' | 'roupa' | 'acessorio' | 'decoracao' | 'utilitario'
  categoryLabel: 'Tecido Artesanal',
  description: 'Trama multicolorida de retalhos com o emblema institucional do SENAI tecido ao centro.',
  badgeColor: '#e30613',
  canvasWidth: 512,
  canvasHeight: 512,
  totalRows: 64,              // Número de fileiras (passadas) para completar 100% da peça
  rowsPerHit: {
    perfect: 1.0,             // 1 acerto perfeito = 1 fileira completa nítida
    good: 0.85                // acerto bom = avança com leve variação de textura
  },
  palette: ['#005CA9', '#E30613', '#F59E0B', '#10B981', '#EC4899', '#8B5CF6', '#FFFFFF'],
  /**
   * Gera a imagem completa de referência (target) em um offscreen canvas.
   * Assim, tanto o mini-preview quanto a revelação linha a linha na textura 3D
   * consomem a mesma fonte de verdade, aplicando efeito realista de trama têxtil.
   */
  renderFullDesign(ctx, width, height) { /* desenho procedural colorido */ },
  /**
   * Opcional: renderiza a silhueta/molde da peça pronta na tela de resultados
   * (ex: tapete retangular, camiseta, bolsa, almofada, caminho de mesa).
   */
  renderFinishedMockup(sourceCanvas, targetCtx, width, height) { /* ... */ }
};
```

**API pública do módulo `window.TearHeroTemplates`:**
- `register(templateDef)`: valida e registra um template no catálogo.
- `getAll()`: retorna a lista ordenada de templates disponíveis.
- `getById(id)`: busca template por ID.
- `getCategories()`: retorna as categorias suportadas (`tecido`, `roupa`, `acessorio`, `decoracao`, `utilitario`) para filtragem futura.
- `createWeaveRenderer(template)`: instancia o motor de revelação linha-a-linha:
  - Mantém um `targetCanvas` (arte colorida completa pré-renderizada com textura de trama e urdume) e um `liveCanvas` (inicia como urdume cru / tecido base cinza-claro).
  - Método `weaveNextRow({ quality, hadMiss })`: copia a próxima faixa horizontal do `targetCanvas` para o `liveCanvas` com efeito de entrelaçamento de fios (simulando passadas reais da naveta). Se `hadMiss` for verdadeiro, aplica um leve deslocamento horizontal de 2–4px ou variação de tensão naquela fileira, dando autenticidade artesanal sem arruinar a peça.
  - Método `getProgress()`: retorna `0..1`.

### 6.2. Especificação do Template v1 — Tecido Colorido com Logo SENAI

- **Regra obrigatória:** todas as peças produzidas no modo TearHero devem ser **coloridas**.
- **Composição visual da arte procedural (`renderFullDesign`):**
  1. **Fundo de Retalhos Coloridos (Trama Artesanal):** listras horizontais vibrantes e harmônicas simulando tiras de retalho (azul royal, turquesa, coral, amarelo-ouro, esmeralda, magenta suave, creme), com micro-textura de fios entrelaçados (urdume vertical + sombra de cada passada horizontal) compatível com a estética de `clothCanvas()` em `tear.js`.
  2. **Faixa Central Institucional SENAI:**
     - Emoldurada por barras geométricas coloridas (padrão zigue-zague/chevron artesanal nas bordas superior e inferior da faixa).
     - Bloco de alto contraste com a identidade visual **SENAI** desenhada de forma nítida via Canvas 2D (retângulo de destaque com tipografia geométrica forte `SENAI` em estilo bold condensado + filetes característicos das cores institucionais azul `#005CA9` / vermelho `#E30613` e branco), garantindo 100% de nitidez sem depender de imagens externas que possam quebrar offline ou gerar erro de CORS em `WebGL` (`CanvasTexture`).
  3. **Mapeamento 3D no Tear:**
     - Ao tecer, o `liveCanvas` atualiza dinamicamente o `TX.cloth` (faixa plana que atravessa o peitoral) e `TX.clothRoll` (rolo de tecido frontal), fazendo a logo colorida do SENAI surgir gradualmente no próprio modelo 3D conforme o usuário acerta as notas!
  4. **Tela de Conclusão:** exibe a peça pronta em alta definição (com franjas laterais/acabamento artesanal renderizado em canvas) e botão opcional **"Baixar imagem da peça (.png)"** para o visitante guardar uma lembrança do que teceu.

### 6.3. Escalabilidade Futura (Sem Refatoração)

Para adicionar novos templates no futuro (ex.: *Bolsa Ecobag Geométrica*, *Almofada Tropical*, *Cachecol Arco-Íris*, *Jogo Americano Floral*):
1. Basta criar um objeto seguindo `TemplateSchemaExample` e chamar `window.TearHeroTemplates.register(...)`.
2. O carrossel de seleção, a navegação por pedais/batente, o mini-preview 2D, o mapeamento 3D no tear e a tela de conclusão passarão a suportar o novo item automaticamente.

---

## 7. Parte 5 — Curadoria de Áudio (Pixabay, Freesound, OpenGameArt) e Motor Híbrido

### 7.1. Arquitetura do Motor de Áudio (`tear-hero-audio.js`)

- Utiliza **Web Audio API** (`AudioContext`, `GainNode` master + canais separados de `SFX` e `BGM` + controle de Mute/Volume na interface).
- Ao inicializar, tenta pré-carregar (via `fetch` + `decodeAudioData`) os arquivos configurados em `Vis-o-computacional/tear-3d/assets/audio/`.
- **Fallback automático transparente:** se qualquer arquivo `.mp3`/`.ogg` ainda não estiver baixado na pasta (ou falhar o carregamento em ambiente offline/local `file://`), o motor dispara automaticamente o som correspondente **sintetizado em tempo real** via osciladores, filtros e ruído filtrado da Web Audio API (com latência `< 10ms`).
- **Desbloqueio de AudioContext:** inicializado no primeiro clique do usuário ou no primeiro acionamento de tecla/sensor, respeitando políticas de autoplay dos navegadores modernos.

### 7.2. Mapa de Efeitos Sonoros e Curadoria Recomendada

A tabela abaixo lista os arquivos esperados em `Vis-o-computacional/tear-3d/assets/audio/`, seus termos exatos de busca e recomendações de licença nas plataformas **Pixabay**, **Freesound** e **OpenGameArt**:

| Evento no TearHero | Arquivo Esperado | Descrição Sonora Ideal | Onde Buscar & Palavras-chave | Licença Recomendada | Fallback Web Audio API |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Acerto Pedal Esq** | `hit_left.ogg` / `.mp3` | Batida percussiva de madeira grave + brilho tonal (nota Dó/C4) | **OpenGameArt:** pack *100 CC0 SFX* (autor `rubberduck`) ou busca `wood impact` / `marimba` | CC0 (Domínio Público) | Sintetizador marimba/madeira (`261.6 Hz`) + transiente curto |
| **Acerto Batente** | `hit_center.ogg` / `.mp3` | Impacto firme de madeira/tear (batida do pente) + acorde harmônico (Mi/E4) | **Freesound:** `wood loom hit` ou `wood clack` (filtro CC0) | CC0 | Pulso percussivo madeira + nota `329.6 Hz` |
| **Acerto Pedal Dir** | `hit_right.ogg` / `.mp3` | Batida percussiva aguda brilhante (nota Sol/G4) | **Pixabay Sound Effects:** `wooden percussion hit` / `game hit` | Pixabay Content License | Sintetizador marimba/madeira (`392.0 Hz`) |
| **Acerto Perfeito (Layer)** | `hit_perfect.ogg` / `.mp3` | Brilho cristalino curto sobreposto ao hit | **Pixabay:** `sparkle chime` / **OpenGameArt:** `UI chime` | CC0 / Pixabay | Harmônico agudo curto (`1046 Hz` fade 90ms) |
| **Erro / Nota Perdida** | `miss.ogg` / `.mp3` | Corda desafinada curta / clique seco grave (não estridente) | **Freesound:** `guitar string mute error` ou `soft buzz` (CC0) | CC0 | Onda dente-de-serra filtrada descendente (`140 → 95 Hz`, 120ms) |
| **Navegação Menu (Pedais)** | `ui_move.ogg` / `.mp3` | Clique tátil suave de madeira/interface | **OpenGameArt:** `UI click` (`artisticdude` / `rubberduck`) | CC0 | Click filtrado (`600 Hz`, 35ms) |
| **Confirmação (Batente)** | `ui_confirm.ogg` / `.mp3` | Som positivo de seleção (2 notas ascendentes) | **Pixabay:** `game confirm` / `menu select` | Pixabay / CC0 | Arpejo rápido 2 notas (`C5 → G5`) |
| **Subida de Multiplicador** | `combo_up.ogg` / `.mp3` | Whoosh ascendente brilhante ao atingir 2x, 3x, 4x | **Pixabay:** `game combo` / `level up short` | Pixabay / CC0 | Arpejo ascendente rápido (`C5-E5-G5`) |
| **Tear Power Ativado** | `tear_power.ogg` / `.mp3` | Power-up energético/épico com impacto e brilho | **Pixabay:** `game power up` / **Freesound:** `powerup` (CC0) | CC0 / Pixabay | Acorde brilhante + sweep passa-baixa (`350ms`) |
| **Peça Concluída (100%)** | `victory.ogg` / `.mp3` | Fanfarra alegre e curta de conquista (3–4s) | **OpenGameArt:** `victory fanfare` (CC0) / **Pixabay:** `success fanfare` | CC0 / Pixabay | Fanfarra maior sintetizada (`C5-E5-G5-C6`) |
| **Trilha Rítmica (Opcional)** | `bgm_groove.ogg` / `.mp3` | Loop instrumental alegre/percussivo (~112 BPM) com tempo bem marcado | **Pixabay Music:** `upbeat acoustic percussion` ou `funk groove loop` | Pixabay Content License | Metrônomo/batida rítmica suave sincronizada ao BPM da dificuldade |

> **Nota sobre licenças:** Priorizar sempre arquivos **CC0** (OpenGameArt/Freesound) e **Pixabay Content License** (uso livre sem exigência de atribuição obrigatória). Caso algum arquivo **CC-BY** seja escolhido, registrar autor, título e link no arquivo `Vis-o-computacional/tear-3d/assets/audio/README.md`.

---

## 8. Parte 6 — Plano de Execução por Fases

### Fase 1 — Atualização de Layout (`index.html` e `tear.css`)
- [ ] Adicionar botão `#hero-btn` ("TearHero") na `.seg` de Ferramentas em `Vis-o-computacional/tear-3d/index.html`.
- [ ] Reestruturar `.topbar` para Grid 3 colunas com as duas `.seg` (Vistas e Ferramentas) empilhadas e centralizadas no centro superior, título à esquerda e `#panel-btn` à direita.
- [ ] Reposicionar `#prod` para `bottom: 205px; right: calc(20px + var(--pw)); max-height: calc(100vh - 285px);` para eliminar totalmente a sobreposição com `#hw-status-badge`.
- [ ] Ajustar posicionamento de `#cam` (Gestos) para não colidir com `#prod` quando ambos estiverem abertos simultaneamente.
- [ ] Adicionar classes de estado `body.hero-on` para ocultar painéis concorrentes durante o jogo.

### Fase 2 — Hooks de Integração (`tear-hardware.js` e `tear.js`)
- [ ] Adicionar mecanismo de interceptação de eventos de sensores em `tear-hardware.js` (`window.loomHardwareInput`) preservando Web Serial, WebSocket, botões virtuais e atalhos `1/A`, `2/S`, `3/D`.
- [ ] Estender `window.loomHardware` em `tear.js` com:
  - `setClothTextureCanvas(canvas)` e `restoreDefaultCloth()`
  - `triggerHeroWeaveStep(sensor, colorHex, isPowerActive)`
  - `setHeroCamera(active)` e `setHeroGlow(active)`

### Fase 3 — Sistema Escalável de Templates & Tecido SENAI (`tear-hero-templates.js`)
- [ ] Implementar o registro `window.TearHeroTemplates` com contrato extensível para futuras categorias.
- [ ] Desenvolver o template colorido **`tecido-senai`** (fundo multicolorido em trama artesanal + logo SENAI de alto contraste desenhada internamente em Canvas 2D).
- [ ] Implementar `createWeaveRenderer(template)` para revelação progressiva linha a linha (com efeito sutil de desalinhamento em erros e atualização em tempo real do canvas 2D/3D).

### Fase 4 — Motor de Áudio Híbrido (`tear-hero-audio.js` e `assets/audio/`)
- [ ] Implementar `window.TearHeroAudio` com pré-carregamento assíncrono de arquivos em `assets/audio/`, controle de volume/mute e fallback imediato via Web Audio API.
- [ ] Criar `Vis-o-computacional/tear-3d/assets/audio/README.md` com o guia de curadoria (Pixabay, Freesound, OpenGameArt) e espaço para créditos/licenças.

### Fase 5 — Engine do Jogo e Interface Overlay (`tear-hero.js` e `tear-hero.css`)
- [ ] Criar contêiner `#tear-hero-root` em `index.html` e estilização glassmorphism em `tear-hero.css` (suporte completo a tema claro e escuro).
- [ ] Implementar a máquina de estados (`SELECT_TEMPLATE` → `SELECT_DIFFICULTY` → `COUNTDOWN` → `PLAYING` → `PAUSED` → `RESULTS`) totalmente navegável por `pedal_esq`, `pedal_dir` e `batente`.
- [ ] Implementar o gerador de padrões livres estilo Guitar Hero para os 3 níveis (**Iniciante**, **Artesão**, **Mestre**), respeitando o intervalo mínimo compatível com o debounce de 50ms do ESP32.
- [ ] Implementar a pista rítmica em Canvas 2D com perspectiva, janelas de acerto (`PERFEITO`/`BOM`/`ERRO`), sistema de combo/multiplicador (`1x`–`4x`), barra e ativação do **Tear Power** (combo `pedal_esq + pedal_dir` / `Espaço` ≥ 50% + auto-ativação opcional em 100%, dobrando até `8x`).
- [ ] Implementar o sistema de partículas, shockwaves, textos flutuantes, efeito overdrive, mini-preview 2D do tecido e tela final com resumo, ranking (`S/A/B/C`), confetes e download opcional da peça pronta em `.png`.

### Fase 6 — Validação e Testes
- [ ] **Layout:** testar em `1440×900`, `1366×768` e `1280×800` verificando:
  - As duas navs perfeitamente centralizadas e sem quebra inesperada.
  - Modal `#prod` (expandido e minimizado) totalmente visível acima de `#hw-status-badge`, sem qualquer sobreposição.
  - Coexistência limpa com `#cam` (Gestos) e `#panel` (Menu lateral).
- [ ] **Modos de Entrada:**
  - Testar navegação de menus e partida completa no Modo Virtual (teclado `1/A`, `2/S`, `3/D`, `Espaço`, `Esc` e cliques).
  - Testar com ESP32 conectado via Web Serial API (e fallback WebSocket), validando resposta dos 3 sensores e ativação do Tear Power com os dois pedais simultâneos.
- [ ] **Estética e Temas:** testar alternância entre tema claro (`light`) e escuro (`dark`), garantindo contraste das notas, textos e logo colorida do SENAI.
- [ ] **Ciclo de Vida:** entrar e sair do TearHero múltiplas vezes confirmando que o tecido padrão do tear 3D, a câmera, a animação automática/manual e os painéis (`#prod`, `#cycle`) são restaurados sem vazamento de memória ou listeners duplicados.
- [ ] **Integridade:** confirmar que `celular.html` não sofreu regressões e que nenhum commit foi criado sem autorização.
