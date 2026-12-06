/*
 * PROJETO TEAR – RAÍZES DO TEAR
 * Firmware ESP32 (ESP-WROOM-32) – leitura dos pedais e do batente
 * Versão 2
 *
 * ESTE é o firmware que o site usa. (O antigo, com servos e Wi‑Fi, foi para firmware_legado/.)
 *
 * Ligações (sensor NA entre o pino e o GND; o pull-up é interno):
 *   GPIO 18 -> Pedal esquerdo
 *   GPIO 19 -> Pedal direito
 *   GPIO 21 -> Batente (pente)
 *   GPIO 2  -> LED da placa: aceso = Bluetooth conectado; pisca a cada acionamento
 *
 * Compila no pacote "esp32" da Espressif 3.x e 4.x (Arduino IDE: Placa "ESP32 Dev Module").
 *
 * Saídas (as duas ao mesmo tempo):
 *   - USB Serial 115200 baud, uma linha JSON por evento
 *   - Bluetooth LE "Tear-ESP32" (Nordic UART Service), a mesma linha em pedaços de até 20 bytes
 *
 * Eventos:
 *   {"sensor":"pedal_esq","action":"press"}   / "release"
 *   {"event":"hello",...}  ao ligar e sempre que receber "ping" (pela USB ou pelo Bluetooth)
 *
 * Testar sem o site: abra o Monitor Serial (115200, "Nova linha"), digite ping e pise nos pedais.
 * Feche o Monitor Serial antes de conectar pelo site: só um programa usa a porta por vez.
 */

#include <Arduino.h>
#include <esp_arduino_version.h>

// O pacote "esp32" 4.x trocou a biblioteca de Bluetooth (BLE.h + BLEStream).
// Este firmware compila nos dois: 3.x (BLEDevice.h) e 4.x (BLE.h).
#if ESP_ARDUINO_VERSION_MAJOR >= 4
  #define TEAR_BLE_V4 1
  #include <BLE.h>
#else
  #define TEAR_BLE_V4 0
  #include <BLEDevice.h>
  #include <BLEServer.h>
  #include <BLEUtils.h>
  #include <BLE2902.h>
#endif

#define FW_VERSAO 2

const uint8_t PIN_PEDAL_ESQ = 18;
const uint8_t PIN_PEDAL_DIR = 19;
const uint8_t PIN_BATENTE   = 21;
const uint8_t PIN_LED       = 2;

const unsigned long DEBOUNCE_MS = 50;
const unsigned long FLASH_MS    = 90;

#define BLE_NOME "Tear-ESP32"
// Nordic UART Service (o site e a ponte Python procuram por ele)
#define SERVICE_UUID "6E400001-B5A3-F393-E0A9-E50E24DCCA9E"
#define CHAR_UUID_RX "6E400002-B5A3-F393-E0A9-E50E24DCCA9E"
#define CHAR_UUID_TX "6E400003-B5A3-F393-E0A9-E50E24DCCA9E"

volatile bool pediuHello = false;
unsigned long flashAte = 0;

struct Sensor {
  uint8_t pino;
  const char* id;
  int ultimaLeitura;
  int estadoEstavel;
  unsigned long mudouEm;
};

Sensor sensores[] = {
  {PIN_PEDAL_ESQ, "pedal_esq", HIGH, HIGH, 0},
  {PIN_PEDAL_DIR, "pedal_dir", HIGH, HIGH, 0},
  {PIN_BATENTE,   "batente",   HIGH, HIGH, 0}
};
const size_t N_SENSORES = sizeof(sensores) / sizeof(sensores[0]);

// =====================================================================
// Bluetooth – pacote esp32 4.x (BLEStream: Nordic UART pronto, divide as
// mensagens pelo tamanho do pacote e volta a anunciar sozinho)
// =====================================================================
#if TEAR_BLE_V4
BLEStream bleSerial;
String bleEntrada;

void bleIniciar() {
  BTStatus st = bleSerial.begin(BLE_NOME);
  if (!st) {
    Serial.print("{\"event\":\"erro\",\"msg\":\"BLE nao iniciou: ");
    Serial.print(st.toString());
    Serial.println("\"}");
  }
}
bool bleConectado() { return bleSerial.isConnected(); }
void bleEnviar(const String& linha) {
  if (!bleSerial.isConnected()) return;
  String payload = linha + "\n";
  bleSerial.write((const uint8_t*)payload.c_str(), payload.length());
}
void bleLoop() {
  while (bleSerial.available()) {
    int c = bleSerial.read();
    if (c < 0) break;
    if (c == '\n' || c == '\r') {
      bleEntrada.trim();
      if (bleEntrada == "ping" || bleEntrada == "?") pediuHello = true;
      bleEntrada = "";
    } else if (bleEntrada.length() < 32) {
      bleEntrada += (char)c;
    }
  }
}

// =====================================================================
// Bluetooth – pacote esp32 2.x / 3.x (BLEDevice)
// =====================================================================
#else
const size_t BLE_PEDACO = 20;  // cabe em qualquer pacote BLE (MTU padrão 23 - 3)
BLEServer* servidor = nullptr;
BLECharacteristic* txChar = nullptr;
volatile bool bleLigado = false;
volatile bool reiniciarAnuncio = false;
unsigned long desconectouEm = 0;

class ServidorCallbacks : public BLEServerCallbacks {
  void onConnect(BLEServer*) override { bleLigado = true; }
  void onDisconnect(BLEServer*) override {
    bleLigado = false;
    desconectouEm = millis();
    reiniciarAnuncio = true;  // volta a anunciar no loop (fora do callback)
  }
};

class RxCallbacks : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic* c) override {
    String v = String(c->getValue().c_str());
    v.trim();
    if (v == "ping" || v == "?") pediuHello = true;
  }
};

void bleIniciar() {
  BLEDevice::init(BLE_NOME);
  BLEDevice::setMTU(185);
  servidor = BLEDevice::createServer();
  servidor->setCallbacks(new ServidorCallbacks());
  BLEService* servico = servidor->createService(SERVICE_UUID);
  txChar = servico->createCharacteristic(CHAR_UUID_TX, BLECharacteristic::PROPERTY_NOTIFY);
  txChar->addDescriptor(new BLE2902());
  BLECharacteristic* rx = servico->createCharacteristic(
    CHAR_UUID_RX, BLECharacteristic::PROPERTY_WRITE | BLECharacteristic::PROPERTY_WRITE_NR);
  rx->setCallbacks(new RxCallbacks());
  servico->start();
  BLEAdvertising* anuncio = BLEDevice::getAdvertising();
  anuncio->addServiceUUID(SERVICE_UUID);
  anuncio->setScanResponse(true);
  anuncio->setMinPreferred(0x06);
  anuncio->setMinPreferred(0x12);
  BLEDevice::startAdvertising();
}
bool bleConectado() { return bleLigado; }
void bleEnviar(const String& linha) {
  if (!bleLigado || txChar == nullptr) return;
  String payload = linha + "\n";
  for (size_t i = 0; i < payload.length(); i += BLE_PEDACO) {
    size_t n = payload.length() - i;
    if (n > BLE_PEDACO) n = BLE_PEDACO;
    txChar->setValue((uint8_t*)payload.c_str() + i, n);
    txChar->notify();
    delay(3);  // dá tempo à pilha BLE entre os pedaços
  }
}
void bleLoop() {
  if (reiniciarAnuncio && millis() - desconectouEm > 300) {
    reiniciarAnuncio = false;
    BLEDevice::startAdvertising();
  }
}
#endif

// ---------- saída ----------
void enviar(const String& linha) {
  Serial.println(linha);
  bleEnviar(linha);
}

void enviarHello() {
  String s = "{\"event\":\"hello\",\"fw\":\"tear-sensores\",\"versao\":";
  s += FW_VERSAO;
  s += ",\"ble\":\"" BLE_NOME "\",\"bt\":";
  s += bleConectado() ? "true" : "false";
  for (size_t i = 0; i < N_SENSORES; i++) {
    s += ",\"";
    s += sensores[i].id;
    s += "\":";
    s += (sensores[i].estadoEstavel == LOW) ? "1" : "0";
  }
  s += "}";
  enviar(s);
}

// ---------- USB: comandos ----------
String entrada;
void lerSerial() {
  while (Serial.available()) {
    char ch = (char)Serial.read();
    if (ch == '\n' || ch == '\r') {
      entrada.trim();
      if (entrada == "ping" || entrada == "?") enviarHello();
      entrada = "";
    } else if (entrada.length() < 32) {
      entrada += ch;
    }
  }
}

// ---------- setup / loop ----------
void setup() {
  Serial.begin(115200);
  pinMode(PIN_LED, OUTPUT);
  digitalWrite(PIN_LED, LOW);

  for (size_t i = 0; i < N_SENSORES; i++) {
    pinMode(sensores[i].pino, INPUT_PULLUP);
    int l = digitalRead(sensores[i].pino);
    sensores[i].ultimaLeitura = l;
    sensores[i].estadoEstavel = l;
    sensores[i].mudouEm = millis();
  }

  bleIniciar();
  delay(200);
  enviarHello();
}

void loop() {
  unsigned long agora = millis();

  lerSerial();

  bleLoop();
  if (pediuHello) { pediuHello = false; enviarHello(); }

  for (size_t i = 0; i < N_SENSORES; i++) {
    int l = digitalRead(sensores[i].pino);
    if (l != sensores[i].ultimaLeitura) {
      sensores[i].ultimaLeitura = l;
      sensores[i].mudouEm = agora;
    }
    if (agora - sensores[i].mudouEm > DEBOUNCE_MS && l != sensores[i].estadoEstavel) {
      sensores[i].estadoEstavel = l;
      bool acionado = (l == LOW);  // INPUT_PULLUP: LOW = contato fechado com o GND
      if (acionado) flashAte = agora + FLASH_MS;
      String msg = "{\"sensor\":\"";
      msg += sensores[i].id;
      msg += "\",\"action\":\"";
      msg += acionado ? "press" : "release";
      msg += "\"}";
      enviar(msg);
    }
  }

  // LED: aceso com Bluetooth conectado; inverte rapidamente a cada acionamento
  bool flash = agora < flashAte;
  digitalWrite(PIN_LED, (bleConectado() != flash) ? HIGH : LOW);
}
