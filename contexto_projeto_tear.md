# DOCUMENTO DE CONTEXTO PARA LLM: PROJETO TEAR – RAÍZES DO TEAR

> **DIRETRIZES DE SISTEMA PARA O MODELO DE IA (ANTI-ALUCINAÇÃO):**
> 1. **Escopo Estrito:** Utilize exclusivamente os dados contidos neste documento para responder sobre o "Projeto Tear". Não invente funcionalidades, métricas ou fatos históricos que não estejam descritos aqui.
> 2. **Distinção entre Fatos e Estimativas:** As dimensões físicas do tear e os cálculos de produtividade (manual vs. mecanizado) são **estimativas** declaradas pelos autores, não medições diretas com instrumentos na oficina. Sempre mencione essa ressalva ao citar esses números.
> 3. **Testes de Visão Computacional:** O sistema de gestos foi validado com **câmera simulada** via software; testes com público real e diferentes condições de iluminação constam como trabalhos futuros.
> 4. **Dados Incompletos no Original:** As minibiografias dos autores Antonio Edson Gomes da Silva e Ricardo Hovacker estavam incompletas no documento original. Não invente formações ou cargos para preenchê-las.

---

## 1. METADADOS DO PROJETO

- **Título em Português:** PROJETO TEAR – RAÍZES DO TEAR: HISTÓRIA, TECNOLOGIA E VISÃO COMPUTACIONAL A SERVIÇO DE UM SABER ARTESANAL
- **Título em Inglês:** TEAR PROJECT – ROOTS OF THE LOOM: HISTORY, TECHNOLOGY AND COMPUTER VISION SERVING A CRAFT KNOWLEDGE
- **Tipo de Projeto:** Ação de extensão universitária (Pesquisa aplicada, qualitativa e exploratória).
- **Instituição:** Centro Universitário SENAI São Paulo – Campus Roberto Simonsen.
- **Curso:** Tecnologia em Gestão da Produção Industrial.
- **Ano de Referência:** 2026.
- **Objeto de Estudo Base:** Um tear de pedal de madeira utilizado na produção artesanal de tapetes de retalho de malha em uma oficina na cidade de São Paulo (SP).
- **Palavras-chave:** Tear de pedal; Tecelagem artesanal; História da tecnologia; Visão computacional; Extensão universitária.
- **Links Oficiais Publicados:**
  - **Versão Desktop (Completa):** `https://jpbiopamplona.github.io/Vis-o-computacional/`
  - **Versão Mobile (Celular):** `https://jpbiopamplona.github.io/Vis-o-computacional/celular.html`

---

## 2. RESUMO EXECUTIVO, PROBLEMA E OBJETIVOS

### 2.1. Problema de Pesquisa
O tear de pedal possui grande valor histórico e cultural, mas sua trajetória e funcionamento (como os pedais abrem a cala ou por que o batente compacta a trama) são pouco conhecidos fora do círculo de artesãos. Além disso, a literatura sobre sua história está dispersa e frequentemente em língua estrangeira. 
- **Pergunta orientadora:** Como registrar, explicar e divulgar, de forma acessível e interativa, a história e o funcionamento do tear de pedal usado na produção de tapetes de retalho, conectando suas raízes históricas às tecnologias atuais?

### 2.2. Objetivo Geral
Reconstituir as raízes históricas do tear de pedal e transformar esse conhecimento em materiais digitais interativos de divulgação, tendo como referência um tear em uso em uma oficina de tapetes de retalho em São Paulo.

### 2.3. Objetivos Específicos
- **a)** Levantar e organizar fontes confiáveis sobre a história do tear (da pré-história ao Brasil contemporâneo), classificando-as por grau de confiabilidade.
- **b)** Relacionar a evolução do tear aos conceitos de Gestão da Produção (gargalos, produtividade e automação).
- **c)** Desenvolver um modelo tridimensional (3D) paramétrico e animado do tear da oficina, explicando cada um dos seus 14 componentes.
- **d)** Integrar ao modelo um sistema de controle por gestos baseado em visão computacional (reconhecendo até duas mãos).
- **e)** Publicar os materiais na internet, incluindo uma versão adaptada para celulares.
- **f)** Produzir materiais de apoio: um vídeo animado estilo *draw my life* (1 min e 27 s) e um dossiê de fontes (52 páginas).

### 2.4. Justificativa (Três Dimensões)
1. **Cultural:** A tecelagem manual é um saber transmitido entre gerações (principalmente por mulheres); registrá-la valoriza esse patrimônio (REVISTA TEIAS, [s.d.]).
2. **Acadêmica (Gestão da Produção):** Cada etapa da evolução do tear respondeu a uma restrição produtiva concreta (ex.: manter fios esticados, liberar as mãos, não parar a máquina diante de defeito).
3. **Extensionista:** Promove a interação transformadora entre a universidade e a sociedade (FORPROEX, 2012; Resolução MEC nº 7/2018). Demonstra uma simetria histórica: os cartões perfurados do tear Jacquard inspiraram a computação, e hoje a computação ajuda a contar e valorizar a história do tear manual sem substituí-lo.

---

## 3. REVISÃO DE LITERATURA E HISTÓRIA DO TEAR

### 3.1. Pré-História e Antiguidade
- **Paleolítico Superior (c. 26.000 a 28.000 anos atrás):** Evidências indiretas em fragmentos de argila queimada com impressões de cordas, redes e tramas entrelaçadas nos sítios de Pavlov I e Dolní Věstonice, atual República Tcheca (ADOVASIO; SOFFER; KLÍMA, 1996; SOFFER et al., 2000).
- **Ohalo II (c. 19.000 anos atrás):** Fibras vegetais torcidas encontradas às margens do Mar da Galileia, uma das evidências diretas mais antigas de cordame (NADEL et al., 1994).
- **Egito Antigo (c. 3700 a 3600 a.C.):** Representação mais antiga de um tear no prato de Badari (preservado no Petrie Museum, Londres), mostrando um tear horizontal de chão com duas traves presas ao solo por quatro estacas (UNIVERSITY COLLEGE LONDON, [s.d.]). Do Egito também provém o *Tarkhan Dress*, vestido de linho confirmado por radiocarbono como a roupa tecida mais antiga conhecida (STEVENSON; DEE, 2016).
- **Europa Neolítica e Grécia:** Predomínio do tear vertical de pesos, onde os fios de urdume pendem de uma trave superior e são esticados por pesos de argila (ROTH, 1913).

### 3.2. O Tear Horizontal de Pedal (China à Europa Medieval)
- **Dinastia Han, China (Fim do séc. II a.C.):** Quatro modelos de teares de padronagem com fios de seda e figurinhas de tecelões encontrados no túmulo de Laoguanshan (Chengdu). Constituem a evidência mais antiga de teares de padronagem no mundo e já usavam pedais para acionar os liços (ZHAO et al., 2017).
- **Inovação Produtiva do Pedal:** Deixou as mãos do tecelão livres. Os pés passaram a abrir a cala, enquanto as mãos dedicavam-se a passar a naveta e bater o pente (ENCYCLOPAEDIA BRITANNICA, [s.d.]a).
- **Difusão e Idade Média (Séc. XI):** Passou pelo mundo islâmico (onde surgiu o tear de fosso) e chegou à Europa no século XI. Achados arqueológicos em Gdańsk (Polônia), Novgorod (Rússia) e Haithabu (Alemanha) permitiram reconstruções experimentais (EXARC, 2005; BALL, 2021).
- **Ganho de Produtividade Medido:** Na arqueologia experimental, o mesmo pano levou **19 horas e 27 minutos** no tear de pedal contra **37 horas e 1 minuto** no tear vertical de pesos (velocidade cerca de $1,9$ vez maior e menor exigência de habilidade do operador) (PEPPER, [s.d.]). Isso deslocou a tecelagem do ambiente doméstico para oficinas urbanas e corporações de ofício.

### 3.3. Mecanização, Automação e Gestão da Produção
- **1733 – Lançadeira Volante (John Kay):** Corria sobre um trilho impulsionada por cordão; permitiu que 1 tecelão produzisse tecidos largos mais rápido do que 2 tecelões faziam antes (ENCYCLOPAEDIA BRITANNICA, [s.d.]b).
- **1785 e 1822 – Tear Mecânico:** Patenteado por Edmund Cartwright (1785), operava a $120\text{--}130\text{ batidas/minuto}$ ($1\text{ tear por tecelão}$). Aperfeiçoado por Richard Roberts (1822) com estrutura de ferro fundido (*Lancashire Loom*), atingindo $220\text{--}260\text{ batidas/minuto}$, onde 1 tecelão cuidava de 4 ou mais teares (GRACE'S GUIDE, [s.d.]; POWER LOOM, [s.d.]).
- **1725 a 1804 – Cartões Perfurados e Conexão com a Computação:** Sistemas de seleção de fios iniciados na França por Basile Bouchon (1725), Jean-Baptiste Falcon (1728) e Jacques de Vaucanson (1745) foram consolidados por Joseph-Marie Jacquard em 1804, eliminando o ajudante que puxava cordões (SCIENCE MUSEUM GROUP, [s.d.]a). O princípio influenciou Charles Babbage (Máquina Analítica, c. 1830), Ada Lovelace (1843) e Herman Hollerith (Censo dos EUA de 1890) (COLUMBIA UNIVERSITY, [s.d.]; JSTOR DAILY, [s.d.]). Na França, gerou a revolta dos tecelões de seda de Lyon (*canuts*) em 1831, 1834 e 1848 contra a queda salarial (HERODOTE.NET, [s.d.]).
- **1924 – Sakichi Toyoda e o Conceito de *Jidoka*:** Toyoda desenvolveu o tear automático Tipo G, que trocava a lançadeira sem interromper a produção e parava sozinho ao detectar o rompimento de um fio. Com ele, 1 operário supervisionava de 30 a 50 teares (TOYOTA COMMEMORATIVE MUSEUM OF INDUSTRY AND TECHNOLOGY, [s.d.]). Em 1929, a patente foi licenciada à britânica Platt Brothers, financiando a criação da Toyota Motor Company (SCIENCE MUSEUM GROUP, [s.d.]b). Parar a máquina ao primeiro defeito deu origem ao *jidoka* (autonomação), pilar do Sistema Toyota de Produção ao lado do *just-in-time* (OHNO, 1997).

### 3.4. O Tear no Brasil e a Desmistificação do Alvará de 1785
- **Período Pré-Colonial e Colonial:** Povos indígenas já cultivavam, fiavam e teciam algodão (redes descritas por Pero Vaz de Caminha em 1500) (CONEXÕES, [s.d.]). Os portugueses trouxeram rocas, cardas e o tear de pedal de madeira para produzir panos grossos (vestimenta de escravizados e ensacamento).
- **O Alvará de 5 de janeiro de 1785 (Correção Histórica):** D. Maria I ordenou a extinção de fábricas e teares de **tecidos finos**, abrindo exceção explícita para panos grossos de algodão. 
  - *Fato comprovado pelas fontes Nível A:* O alvará visava reequilibrar o comércio metrópole-colônia na área têxtil, não proibir "toda a indústria" como repetem materiais didáticos (NOVAIS, 1966).
  - *Dados do Inventário de 1786 em Minas Gerais (LIBBY, 1997):* Foram identificados $1.248\text{ teares}$ em $1.242\text{ domicílios}$ (cerca de metade da capitania). Em $94,3\%$ dos domicílios o trabalho era exclusivo de mulheres, e cerca de $95\%$ da produção era pano branco liso de algodão (permitido pela lei). O alvará resultou na apreensão de **no máximo 13 teares**. A proibição foi revogada em 1º de abril de 1808 (BRASIL, 1808; ARQUIVO NACIONAL, [s.d.]).
- **Atualidade e Tapetes de Retalho:** Em Resende Costa (MG), cerca de $2.000\text{ pessoas}$ trabalham com tear manual; o município recebeu Indicação de Procedência do INPI (2021) e o título de Capital Nacional do Artesanato Têxtil (Lei nº 14.929/2024), utilizando retalhos da indústria têxtil no lugar do fio fiado em casa (REDE ARTESOL, [s.d.]). O tapete de retalho também tem tradição documentada na Escandinávia (*trasmatta*) desde o fim do século XVIII (NORDISKA MUSEET, [s.d.]).

---

## 4. METODOLOGIA E DESENVOLVIMENTO TÉCNICO

### 4.1. Levantamento de Campo (O Tear da Oficina)
Foram feitas 10 fotografias (frente, trás, laterais e diagonal) de um tear de madeira em operação em São Paulo.
- **Descrição Visual da Foto do Tear Real (Figura 1):** Estrutura robusta de madeira apoiada em piso de lajotas escuras. Possui um "castelo" superior com alças de couro, dois quadros de liços suspensos por cordões azuis, batente com pente, pedais na parte inferior, encosto e peitoral feitos com tubos claros (tipo PVC/plástico), rolo de urdume na parte traseira/inferior com grandes discos brancos laterais perfurados para travamento, rolo de tecido e diversas tiras de retalho coloridas penduradas na lateral direita da estrutura.

### 4.2. Classificação da Pesquisa Bibliográfica (Dossiê de 52 páginas)
Foram levantadas **153 fontes**, classificadas em 4 níveis de confiabilidade para evitar distorções históricas:
- **Nível A (46 fontes):** Artigos acadêmicos revisados por pares ou documentos primários (prioridade máxima em caso de divergência entre fontes).
- **Nível B:** Instituições de pesquisa, museus ou enciclopédias de referência.
- **Nível C:** Imprensa, divulgação científica ou enciclopédias abertas.
- **Nível D:** Sites comerciais, blogs ou páginas sem autoria verificável.

### 4.3. Modelagem 3D Paramétrica (`three.js` r128)
- **Geometria:** Construída via código com primitivas geométricas (caixas para madeiras, cilindros para tubos/rolos/discos, linhas para fios de urdume, liços, pente e cordões).
- **Dimensões Estimadas (Parametrizadas):** Como não houve medição com trena no local, usou-se a proporção das lajotas do piso (estimadas em $40\text{ cm}$ cada). Os parâmetros iniciais configuráveis pelo usuário são:
  - Largura total: $112\text{ cm}$
  - Profundidade: $115\text{ cm}$
  - Altura do castelo: $165\text{ cm}$
  - Largura de tecelagem: $78\text{ cm}$
  - Seção das peças de madeira: $7\text{ cm}$
- **Estrutura Didática (14 Componentes):** Divididos em 3 grupos (*Estrutura*, *Mecanismo*, *Fios e Tecido*). Cada peça possui um cartão explicativo dividido em: **"O que é"**, **"Para que serve"** e **"Como funciona"**. As setas do teclado percorrem as 14 peças na ordem lógica do caminho do fio (do rolo de urdume ao tapete pronto).
  - *Exemplos de explicações extraídas da interface (Figura 3):*
    - **Pedais (Mecanismo - 8 de 14):** *O que é:* Duas tábuas no chão presas a um eixo. O apoio do eixo fica na frente, fora da estrutura do tear. *Para que serve:* São o comando do tear: o tecelão escolhe com o pé qual quadro desce. *Como funciona:* As pontas de trás ficam embaixo dos quadros, onde os cordões são amarrados. Ao pisar, a ponta desce e puxa o quadro. Alternando esquerdo e direito, cada fio fica uma vez por cima e uma vez por baixo da trama: é o tafetá. *(Nota: A posição dos pedais foi corrigida após validação com fotos para ter o eixo na frente).*
    - **Batente com pente:** *O que é:* Moldura móvel articulada perto do chão, com um pente de lâminas finas por onde passam os fios do urdume. *Para que serve:* Empurra cada passada de trama contra o tecido já feito, deixando o tapete firme e uniforme. *Como funciona:* Depois que a naveta atravessa, o tecelão puxa o batente na sua direção (a batida) e depois o devolve para abrir espaço de novo.
- **Animação do Ciclo de Tecelagem (4 Etapas Sincronizadas):**
  1. Pedal abre a cala.
  2. Naveta passa a trama.
  3. Pente compacta.
  4. Cala troca de lado.
- **Funcionalidades de Interface:** Vistas pré-definidas (Visão geral, Frente, Lateral, Topo), botão "Separar peças" (vista explodida), controle de "Gestos", painel de "Produção", modo "Tela cheia" e destaque visual translúcido/colorido na peça selecionada.

### 4.4. Sistema de Visão Computacional (MediaPipe Hand Landmarker)
- **Funcionamento Técnico:** Executado localmente no navegador do usuário (via HTTPS ou `localhost`), garantindo privacidade pois nenhuma imagem é enviada a servidores externos. Rastreia até **2 mãos** simultaneamente, estimando **21 pontos de referência (landmarks)** por mão a cada quadro.
- **Regras Algorítmicas e Filtros:**
  - *Dedo esticado:* Ponta do dedo mais distante do pulso do que a articulação intermediária.
  - *Gesto de Pinça:* Distância entre polegar e indicador normalizada pelo tamanho da mão, aplicando **histerese** (ativa abaixo de $0,3$ e desativa acima de $0,5$) para evitar trepidações/oscilações.
  - *Estabilidade:* Exige 2 a 3 quadros consecutivos iguais para validar um gesto e aplica suavização exponencial nos movimentos.

#### Quadro 1 – Mapeamento de Gestos Reconhecidos pelo Sistema
| Gesto | Ação no Modelo 3D |
| :--- | :--- |
| **Uma mão aberta** | Gira o tear, acompanhando o movimento da mão. |
| **Duas mãos abertas** | Afastar as mãos aproxima a câmera (zoom in); juntar afasta (zoom out); mover as duas juntas gira o modelo. |
| **Indicador esticado** | Move um cursor na tela e exibe o nome da peça sob ele. |
| **Pinça (polegar e indicador)** | Seleciona a peça sob o cursor e abre sua explicação; se feito no vazio, fecha a explicação. |
| **Punho fechado** | Estado de descanso: permite reposicionar a mão no espaço sem alterar a vista da câmera. |

### 4.5. Testes, Validação e Correção de Bug
- **Ambiente de Teste:** Navegador Chromium automatizado com renderização gráfica por software.
- **Resoluções Testadas:** Desktop ($1440 \times 860\text{ pixels}$ e $1280 \times 800\text{ pixels}$) e Celular ($390 \times 844\text{ pixels}$).
- **Simulação de Câmera:** Alimentada por vídeos pré-gravados operando com uma e duas mãos.
- **Correção Relevante na Validação:** Durante os testes, identificou-se e corrigiu-se uma falha que travava o carregamento da versão mobile (`celular.html`), causada pela execução indevida de uma rotina de inicialização da câmera (que não existe na versão mobile).

---

## 5. SÍNTESE DE DADOS E RESULTADOS (TABELAS DE REFERÊNCIA)

### Quadro 2 – Evolução do Tear e o Gargalo Produtivo Resolvido em Cada Etapa
| Período | Inovação | Gargalo Resolvido | Efeito na Produção |
| :--- | :--- | :--- | :--- |
| **c. 3700 a.C.** | Tear horizontal de chão (Egito) | Manter os fios do urdume esticados | Tecido regular em largura fixa |
| **Séc. II a.C.** | Tear de pedal e de padronagem (China) | Abrir a cala sem usar as mãos | Mãos livres para naveta e pente |
| **Séc. XI** | Tear horizontal de pedal (Europa) | Baixa velocidade do tear de pesos | Cerca de $1,9$ vez mais rápido |
| **1733** | Lançadeira volante (Kay) | Passagem manual da trama em tecidos largos | Um tecelão faz o trabalho de dois |
| **1785 a 1822** | Tear mecânico (Cartwright, Roberts) | Dependência da força humana | $120\text{ a }260\text{ batidas/min}$; vários teares por tecelão |
| **1804** | Cartões perfurados (Jacquard) | Ajudante para formar os padrões | Padronagem automática e programável |
| **1924** | Tear automático tipo G (Toyoda) | Paradas e defeitos não detectados | $30\text{ a }50\text{ teares}$ por operário; origem do *jidoka* |
| **Séc. XX** | Teares sem lançadeira | Massa e velocidade da lançadeira | Mais de $1.500\text{ batidas/min}$ |

*Fontes do Quadro 2: Autores (2026), com base em Zhao et al. (2017), Pepper ([s.d.]), Britannica ([s.d.]b), Columbia University ([s.d.]) e Toyota Commemorative Museum ([s.d.]).*

---

### Tabela 1 – Comparação Estimada de Produção em uma Jornada de 8 Horas
*(Atenção IA: Estes dados são estimativas paramétricas baseadas em relatos de tecelãs e catálogos do fabricante Claltec, excluindo tempo de setup/urdume, corte, emenda de tiras e acabamento).*

| Indicador | Tear de Pedal (Artesã) | Tear Mecanizado |
| :--- | :--- | :--- |
| **Ritmo de referência** | Cerca de $30\text{ cm}$ de tapete por hora | $240\text{ a }360\text{ m}$ por dia (média de $300\text{ m}$) |
| **Produção estimada em 8 horas** | $2,40\text{ m}$ | $300\text{ m}$ |
| **Relação de volume produtivo** | $1$ | Cerca de $125\text{ vezes maior}$ |
| **Densidade adotada no cálculo** | $2\text{ passadas por cm}$ | $2\text{ passadas por cm}$ |
| **Exemplo na simulação (0,3 cm de tapete)** | Levaria $32\text{ segundos}$ na vida real | Levaria $1\text{ segundo}$ na máquina |

---

## 6. PRODUTOS DE DIVULGAÇÃO GERADOS

1. **Aplicação Web Desktop (`index.html`):** Contém modelo 3D paramétrico, animação do ciclo, explicação das 14 peças, controle por visão computacional, painel comparativo de produção e QR Code para acesso mobile.
2. **Aplicação Web Mobile (`celular.html`):** Interface adaptada em tela vertical dividida (modelo 3D interativo no topo e cartões sanfonados com explicação das peças na parte inferior), sem o módulo de visão computacional para otimizar desempenho.
3. **Vídeo Animado (*Draw My Life*):** Duração de $1\text{ minuto e }27\text{ segundos}$, resolução Full HD, com legendas em português e narração em primeira pessoa (gerada por voz sintética, onde o próprio tear conta sua história ao longo de 13 cenas: da pré-história, passando pelo tear vertical grego/europeu, Sakichi Toyoda/Toyota em 1924, o Alvará de 1785 em Minas Gerais, até chegar à oficina em São Paulo).
4. **Dossiê de Fontes:** Documento de 52 páginas reunindo as 153 fontes comentadas e classificadas (A, B, C, D), linha do tempo completa, análise de divergências historiográficas, lacunas mapeadas e roteiro de apresentação.

---

## 7. LIMITAÇÕES DECLARADAS E TRABALHOS FUTUROS

Para garantir transparência científica, os autores registram as seguintes limitações atuais do projeto e recomendações de continuidade:
1. **Medidas Físicas:** As dimensões do modelo 3D foram estimadas por proporção fotográfica (lajotas de $40\text{ cm}$). *Trabalho futuro:* Medir o tear presencialmente na oficina com instrumentos precisos.
2. **Dados de Produtividade:** Os cálculos de ritmo ($30\text{ cm/h}$ vs. $300\text{ m/dia}$) baseiam-se em referências externas e não contabilizam preparação do urdume ou corte de malha. *Trabalho futuro:* Cronometrar o tempo real de tecelagem e contar as passadas por centímetro na oficina estudada.
3. **Validação da Visão Computacional:** Testada em ambiente controlado com câmera simulada. *Trabalho futuro:* Testar com público real em exposições, avaliando diferentes câmeras, distâncias e variações de iluminação.
4. **Voz do Vídeo e Saberes Orais:** A narração do vídeo usou voz sintética e não houve entrevista estruturada com as tecelãs. *Trabalho futuro:* Regravar a narração com a voz dos próprios estudantes e registrar a história oral e os saberes das artesãs da oficina.
5. **Lacunas Historiográficas:** Dificuldade em localizar fontes primárias suficientes sobre teares andinos e sobre a história específica do tapete de fio de malha no Brasil. *Trabalho futuro:* Aprofundar a pesquisa documental especificamente nessas duas frentes.

---
