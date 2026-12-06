# Ligar o ESP32 ao site (USB e Bluetooth)

O site conecta direto com o ESP32 no **Chrome ou Edge**, sem Python:

- **Conectar USB:** Web Serial, pelo cabo.
- **Conectar Bluetooth:** Web Bluetooth, sem fio, com o nome **Tear-ESP32**.

Os dois botões ficam na aba **Circuito**.

## 1. Gravar o firmware certo

| Arquivo | Para que serve |
| --- | --- |
| `firmware_esp32/firmware_esp32.ino` | **Este é o certo.** Lê os pedais e o batente e envia pela USB e pelo Bluetooth. |
| `firmware_legado/esp32_tear_controller/…` | Antigo (servos + Wi‑Fi). **Não envia os pedais**; o site não funciona com ele. |

No Arduino IDE:

1. Em *Gerenciador de Placas*, instale **esp32 (Espressif Systems)**. As versões 3.x e 4.x servem; o firmware compila nas duas.
2. Placa: **ESP32 Dev Module**. Porta: a do ESP32.
3. Abra `firmware_esp32/firmware_esp32.ino` e clique em **Carregar**. Se ficar em "Connecting…", segure o botão **BOOT** da placa até começar a gravar.

Ligações: cada chave entre o pino e o **GND**. O pull-up é interno.

| Pino | Sensor |
| --- | --- |
| GPIO 18 | Pedal esquerdo |
| GPIO 19 | Pedal direito |
| GPIO 21 | Batente |
| GPIO 2 | LED da placa: pisca a cada acionamento e fica aceso com o Bluetooth conectado |

## 2. Testar sem o site (opcional)

1. Abra o **Monitor Serial** a **115200 baud**, com o final de linha em **Nova linha**.
2. Digite `ping` e aperte Enter. Deve aparecer `{"event":"hello","fw":"tear-sensores","versao":2,…}`.
3. Pise nos pedais. Deve aparecer `{"sensor":"pedal_esq","action":"press"}` e depois `"release"`.
4. **Feche o Monitor Serial** antes de usar o site.

## 3. Conectar no site

- **USB:**
  1. Clique em **Conectar USB** e escolha a porta *CP210x*, *CH340* ou *USB Serial*.
  2. O site manda um `ping` e mostra "ESP32 pronto via USB".
  3. Da próxima vez, ao ligar o cabo, ele conecta sozinho.
- **Bluetooth:**
  1. Ligue o Bluetooth do computador.
  2. Clique em **Conectar Bluetooth** e escolha **Tear-ESP32**. Não precisa parear nas configurações do Windows.
  3. Se a conexão cair, o site tenta voltar sozinho 4 vezes.

Use um dos dois de cada vez: conectar um desliga o outro.

## 4. Mensagens do site e o que fazer

| Mensagem | Causa | O que fazer |
| --- | --- | --- |
| "A porta USB está em uso" | Outro programa abriu a porta | Feche o Monitor Serial do Arduino e a janela "Ponte ESP32" (Python). |
| "Nenhuma porta escolhida…" / lista vazia | Cabo só de energia ou falta de driver | Troque por um cabo de dados. Instale o driver **CP210x** (Silicon Labs) ou **CH340** (WCH), conforme o chip da placa. |
| "O ESP32 respondeu, mas com outro programa" | Está com o firmware antigo ou outro | Grave o `firmware_esp32.ino`. |
| "A porta abriu, mas o ESP32 não respondeu" | Porta errada, ESP32 travado ou sem firmware | Aperte **EN/RST** na placa. Confira a porta escolhida e grave o firmware. |
| "Nenhum Tear-ESP32 escolhido" (Bluetooth) | O ESP32 não está anunciando | Confira o firmware e se o ESP32 está ligado. Feche a ponte Python: o ESP32 aceita só uma conexão Bluetooth. |
| "O Bluetooth do computador está desligado" | Adaptador desligado | Ligue o Bluetooth no Windows. |
| Sem botões de conexão | Navegador sem suporte | Use **Chrome ou Edge** no computador. Firefox e Safari não têm Web Serial nem Web Bluetooth. No Linux, o Bluetooth do Chrome pode precisar de `chrome://flags/#enable-experimental-web-platform-features`. |

Embaixo dos botões aparece o diagnóstico, por exemplo `Firmware v2 · último: pedal esq ↓`.

## 5. Ponte Python (opcional)

Antes era preciso rodar `bridge/bridge_serial_ws.py`. Hoje não é mais.

O `iniciar_tudo.bat` só abre o servidor do site. Para usar a ponte, rode `iniciar_com_ponte.bat` (ou `./iniciar_tudo.sh --ponte`). Ela só funciona com o site em `http://localhost:8000`. Enquanto ela estiver aberta, a USB do ESP32 fica ocupada.
