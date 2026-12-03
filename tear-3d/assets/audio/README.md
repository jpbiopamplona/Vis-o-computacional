# Áudio e SFX do TearHero (`assets/audio/`)

O motor de áudio híbrido (`assets/tear-hero-audio.js`) funciona **pronto para uso imediatamente** com síntese em tempo real via Web Audio API, e também detecta automaticamente arquivos `.ogg` ou `.mp3` colocados nesta pasta.

Para usar efeitos sonoros e trilhas externas (sem precisar alterar nenhum código), salve os arquivos abaixo nesta pasta (`Vis-o-computacional/tear-3d/assets/audio/`) mantendo os nomes exatos **e liste cada arquivo em `sons.json`** (ex.: `["hit_left.ogg", "victory.mp3"]`). Só os arquivos listados são carregados; com a lista vazia o jogo usa apenas os sons sintetizados, sem gerar erros 404.

## Mapa de Arquivos e Curadoria Recomendada

| Evento no TearHero | Arquivo Esperado (`.ogg` ou `.mp3`) | Descrição Sonora Ideal | Onde Buscar & Palavras-chave | Licença Recomendada |
| :--- | :--- | :--- | :--- | :--- |
| **Acerto Pedal Esq** | `hit_left.ogg` / `.mp3` | Batida percussiva de madeira grave + brilho tonal (Dó / C4) | **OpenGameArt:** pack *100 CC0 SFX* (`rubberduck`) ou `wood impact` / `marimba` | CC0 (Domínio Público) |
| **Acerto Batente** | `hit_center.ogg` / `.mp3` | Impacto firme de madeira/tear (batida do pente) + acorde (Mi / E4) | **Freesound:** `wood loom hit` ou `wood clack` (filtro CC0) | CC0 |
| **Acerto Pedal Dir** | `hit_right.ogg` / `.mp3` | Batida percussiva aguda brilhante (Sol / G4) | **Pixabay Sound Effects:** `wooden percussion hit` / `game hit` | Pixabay Content License |
| **Acerto Perfeito (Layer)** | `hit_perfect.ogg` / `.mp3` | Brilho cristalino curto sobreposto ao acerto | **Pixabay:** `sparkle chime` / **OpenGameArt:** `UI chime` | CC0 / Pixabay |
| **Erro / Nota Perdida** | `miss.ogg` / `.mp3` | Corda desafinada curta / clique seco grave (não estridente) | **Freesound:** `guitar string mute error` ou `soft buzz` (CC0) | CC0 |
| **Navegação Menu (Pedais)** | `ui_move.ogg` / `.mp3` | Clique tátil suave de madeira/interface | **OpenGameArt:** `UI click` (`artisticdude` / `rubberduck`) | CC0 |
| **Confirmação (Batente)** | `ui_confirm.ogg` / `.mp3` | Som positivo de seleção (2 notas ascendentes) | **Pixabay:** `game confirm` / `menu select` | Pixabay / CC0 |
| **Subida de Multiplicador** | `combo_up.ogg` / `.mp3` | Whoosh ascendente brilhante ao atingir 2x, 3x, 4x | **Pixabay:** `game combo` / `level up short` | Pixabay / CC0 |
| **Tear Power Ativado** | `tear_power.ogg` / `.mp3` | Power-up energético/épico com impacto e brilho | **Pixabay:** `game power up` / **Freesound:** `powerup` (CC0) | CC0 / Pixabay |
| **Peça Concluída (100%)** | `victory.ogg` / `.mp3` | Fanfarra alegre e curta de conquista (3–4s) | **OpenGameArt:** `victory fanfare` (CC0) / **Pixabay:** `success fanfare` | CC0 / Pixabay |
| **Trilha Rítmica (Opcional)** | `bgm_groove.ogg` / `.mp3` | Loop instrumental alegre/percussivo (~112 BPM) com tempo bem marcado | **Pixabay Music:** `upbeat acoustic percussion` ou `funk groove loop` | Pixabay Content License |

## Créditos e Licenças (para arquivos CC-BY adicionados localmente)

Priorize sempre arquivos **CC0** (OpenGameArt / Freesound) ou **Pixabay Content License**. Caso adicione algum áudio sob licença **CC-BY**, registre abaixo:

- *(Nenhum arquivo externo CC-BY adicionado no momento — operando com motor Web Audio API nativo.)*
