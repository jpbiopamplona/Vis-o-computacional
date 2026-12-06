# Raízes do Tear

Modelo 3D interativo do tear de pedal do projeto de extensão (SENAI Roberto Simonsen), com história, produção, circuito dos pedais e o jogo TearHero.

Publicado em: https://raizes-do-tear-desafio.netlify.app (pasta `tear-3d`, ver `netlify.toml`).

## Como o site está organizado

- **Início** (`index.html`): o tear ao fundo (só gira sozinho se ligar em Mais → "Girar o tear sozinho"), com dois caminhos: *Explorar o tear* (principal) e *Jogar TearHero* (extra), além do link para o ranking.
- **Explorar**:
  - Clique numa peça para ver o que ela faz, ou use "Ver as peças uma a uma".
  - O ciclo de 4 passos fica embaixo.
  - Vistas e "Separar peças" ficam no alto à direita.
  - As abas ao lado:
    - **História:** linha do tempo com 8 momentos e fontes; "Ver no tear" destaca a peça.
    - **Produção:** tempo por tapete, artesã × máquina.
    - **Circuito:** controle dos pedais (USB/ESP32 ou botões virtuais) e o simulador da corrente.
    - **Mais:** modelo SENAI/tradicional, gestos pela câmera, velocidade, lista de peças, medidas e QR code para o celular.
- **Jogar**:
  1. Quem é você: "Já tenho ID" ou "Primeira vez", com cadastro e ID gerado.
  2. Música.
  3. Nível.
  4. Jogo e resultado, que vai para o ranking; "Próxima pessoa" encerra a conta para o próximo visitante.

  As etapas de peça e música só aparecem quando há o que escolher.
- **Celular** (`celular.html`): peças, ciclo, história, produção e link do ranking. O jogo fica só no computador.
- `ranking.html`, `cadastro.html` e `caminho_corrente_pedais.html` continuam funcionando sozinhas.

Atalhos: `H` história, `P` produção, `1/2/3` (ou `A/S/D`) pedais e batente, `Esc` volta.

## Arquivos principais (`tear-3d/assets`)

| Arquivo | Papel |
| --- | --- |
| `tear.js` | Modelo 3D paramétrico (three.js), peças, vistas, ciclo e produção |
| `ui.js` | Tela inicial, abas, linha do tempo e lugar do controle dos pedais |
| `jogo.js` | Fluxo "Quem é você" → TearHero → ranking |
| `historia.js` | Os 8 marcos da linha do tempo, com fontes |
| `conta.js` | Cadastro, ID e ranking no Supabase (só funções RPC) |
| `tear-hardware.js` | ESP32 por USB (Web Serial) e Bluetooth (Web Bluetooth), diagnóstico e pedais virtuais |
| `tear-hero*.js` | Motor do TearHero, partituras, áudio e catálogo de músicas |
| `gestos.js` | Controle por gestos (MediaPipe) |

## Músicas do TearHero

O catálogo fica em `assets/tracks/manifest.json`.

- **No site (pastas `pd-*`):** 6 melodias em **domínio público** com arranjo e gravação do próprio projeto, gerados por `tools/gerar_musicas.py`:
  - Ciranda, Cirandinha
  - Brilha, Brilha, Estrelinha
  - Bate o Sino
  - Ode à Alegria
  - Minueto em Sol
  - Na Gruta do Rei da Montanha

  Para mudar ou acrescentar uma música, edite a lista `MUSICAS` no script e rode `python3 tools/gerar_musicas.py`.
- **Músicas comerciais do Antonio** (Linkin Park, Ramones…): os `audio.ogg` **não vão para o Git nem para o site público**. No computador do estande, com os arquivos na pasta da faixa, elas aparecem sozinhas. O jogo só mostra uma música quando o áudio dela existe.

Em todas as músicas e no Ritmo Livre as notas seguem a ordem do tear: **pedal esquerdo → batente → pedal direito → batente**. O ritmo vem da melodia. O recorde das músicas fica salvo no navegador; o Ritmo Livre vai para o ranking online.

## ESP32 (pedais e batente)

O site conecta direto com o ESP32 pela aba **Circuito**, no Chrome ou Edge:

- **Conectar USB:** Web Serial.
- **Conectar Bluetooth:** Web Bluetooth, com o nome `Tear-ESP32`.

O firmware é o `firmware_esp32/firmware_esp32.ino` e compila no pacote esp32 3.x e 4.x. O passo a passo e a tabela de problemas estão em [docs/ESP32_CONEXAO.md](docs/ESP32_CONEXAO.md). A ponte Python (`bridge/`) virou opcional (`iniciar_com_ponte.bat`).

## Rodar localmente

```bash
./iniciar_tudo.sh        # ou iniciar_tudo.bat no Windows
# abre http://localhost:8000/index.html
```
