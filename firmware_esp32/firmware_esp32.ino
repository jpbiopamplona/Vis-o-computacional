/*
 * PROJETO TEAR – RAÍZES DO TEAR
 * Firmware ESP-WROOM-32 para Leitura de Sensores Físicos do Tear
 * 
 * Hardware:
 * - ESP-WROOM-32 alimentado via USB (PC ou fonte 5V)
 * - 3 Sensores Passivos NA/NO (Reed Switch ou Fim de Curso):
 *   - GPIO 18: Pedal Esquerdo (Quadro 1 / Abertura da cala)
 *   - GPIO 19: Pedal Direito (Quadro 2 / Troca da cala)
 *   - GPIO 21: Batente com Pente (Batida / Compactação da trama)
 * - GPIO 2 (LED interno): Aceso quando conectado via Bluetooth (BLE)
 * 
 * Configuração:
 * - INPUT_PULLUP interno (Active LOW: LOW = Acionado, HIGH = Repouso)
 * - Debounce por software (50ms) não-bloqueante via millis()
 * - Comunicação dupla simultânea:
 *   - Serial USB a 115200 baud
 *   - Bluetooth Low Energy (BLE - Nordic UART Service) com nome "Tear-ESP32"
 */

#include <Arduino.h>
#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <BLE2902.h>

// Definição dos pinos GPIO
const uint8_t PIN_PEDAL_ESQ = 18;
const uint8_t PIN_PEDAL_DIR = 19;
const uint8_t PIN_BATENTE   = 21;
const uint8_t PIN_LED_BLE   = 2;  // LED on-board da maioria dos ESP-WROOM-32

// Tempo de debounce em milissegundos
const unsigned long DEBOUNCE_DELAY_MS = 50;

// Configuração BLE (Nordic UART Service - NUS)
#define BLE_DEVICE_NAME "Tear-ESP32"
#define SERVICE_UUID    "6E400001-B5A3-F393-E0A9-E50E24DCCA9E"
#define CHAR_UUID_RX    "6E400002-B5A3-F393-E0A9-E50E24DCCA9E"
#define CHAR_UUID_TX    "6E400003-B5A3-F393-E0A9-E50E24DCCA9E"

BLEServer* pServer = nullptr;
BLECharacteristic* pTxCharacteristic = nullptr;
volatile bool bleConnected = false;

// Estrutura para gerenciar cada sensor
struct Sensor {
  uint8_t pin;
  const char* id;
  int lastReading;
  int stableState;
  unsigned long lastDebounceTime;
};

// Instanciação dos 3 sensores
Sensor sensores[] = {
  {PIN_PEDAL_ESQ, "pedal_esq", HIGH, HIGH, 0},
  {PIN_PEDAL_DIR, "pedal_dir", HIGH, HIGH, 0},
  {PIN_BATENTE,   "batente",   HIGH, HIGH, 0}
};

const size_t NUM_SENSORES = sizeof(sensores) / sizeof(sensores[0]);

// Callbacks de conexão/desconexão BLE
class TearBLEServerCallbacks : public BLEServerCallbacks {
  void onConnect(BLEServer* server) override {
    bleConnected = true;
    digitalWrite(PIN_LED_BLE, HIGH);
    Serial.println("{\"event\":\"ble_connected\"}");
  }

  void onDisconnect(BLEServer* server) override {
    bleConnected = false;
    digitalWrite(PIN_LED_BLE, LOW);
    Serial.println("{\"event\":\"ble_disconnected\"}");
    // Reinicia o advertising para permitir reconexão automática
    server->getAdvertising()->start();
  }
};

// Envia evento JSON pela Serial USB e, se conectado, via BLE Notify
void sendEvent(const char* jsonMsg) {
  Serial.println(jsonMsg);

  if (bleConnected && pTxCharacteristic != nullptr) {
    String payload = String(jsonMsg) + "\n";
    pTxCharacteristic->setValue((uint8_t*)payload.c_str(), payload.length());
    pTxCharacteristic->notify();
  }
}

void setupBLE() {
  BLEDevice::init(BLE_DEVICE_NAME);
  BLEDevice::setMTU(128);

  pServer = BLEDevice::createServer();
  pServer->setCallbacks(new TearBLEServerCallbacks());

  BLEService* pService = pServer->createService(SERVICE_UUID);

  // Característica TX (ESP32 -> Notebook/Navegador via Notify)
  pTxCharacteristic = pService->createCharacteristic(
    CHAR_UUID_TX,
    BLECharacteristic::PROPERTY_NOTIFY
  );
  pTxCharacteristic->addDescriptor(new BLE2902());

  // Característica RX (Notebook/Navegador -> ESP32, reservada para comandos futuros)
  pService->createCharacteristic(
    CHAR_UUID_RX,
    BLECharacteristic::PROPERTY_WRITE
  );

  pService->start();

  BLEAdvertising* pAdvertising = BLEDevice::getAdvertising();
  pAdvertising->addServiceUUID(SERVICE_UUID);
  pAdvertising->setScanResponse(true);
  pAdvertising->setMinPreferred(0x06);
  pAdvertising->setMinPreferred(0x12);
  BLEDevice::startAdvertising();
}

void setup() {
  // Inicialização da porta serial
  Serial.begin(115200);
  while (!Serial && millis() < 1000); // Aguarda porta serial caso necessário

  pinMode(PIN_LED_BLE, OUTPUT);
  digitalWrite(PIN_LED_BLE, LOW);

  // Configuração dos pinos com resistor pull-up interno
  for (size_t i = 0; i < NUM_SENSORES; i++) {
    pinMode(sensores[i].pin, INPUT_PULLUP);
    int initialReading = digitalRead(sensores[i].pin);
    sensores[i].lastReading = initialReading;
    sensores[i].stableState = initialReading;
    sensores[i].lastDebounceTime = millis();
  }

  // Inicialização do Bluetooth Low Energy (BLE)
  setupBLE();

  // Notifica inicialização do ESP32
  Serial.println("{\"event\":\"system_ready\",\"board\":\"ESP-WROOM-32\",\"baud\":115200,\"ble\":\"" BLE_DEVICE_NAME "\"}");
}

void loop() {
  unsigned long currentMillis = millis();

  for (size_t i = 0; i < NUM_SENSORES; i++) {
    int reading = digitalRead(sensores[i].pin);

    // Se o valor bruto lido mudou, reinicia a contagem de debounce
    if (reading != sensores[i].lastReading) {
      sensores[i].lastDebounceTime = currentMillis;
      sensores[i].lastReading = reading;
    }

    // Se a leitura permaneceu estável por mais tempo que o debounce configurado
    if ((currentMillis - sensores[i].lastDebounceTime) > DEBOUNCE_DELAY_MS) {
      // Se o estado estável confirmado for diferente do estado anterior
      if (reading != sensores[i].stableState) {
        sensores[i].stableState = reading;

        // Com INPUT_PULLUP:
        // LOW  -> sensor fechou contato com GND (pressionado/acionado)
        // HIGH -> sensor abriu contato (liberado/repouso)
        const char* action = (sensores[i].stableState == LOW) ? "press" : "release";

        // Monta e envia o evento em formato JSON enxuto (Serial + BLE)
        char msg[64];
        snprintf(msg, sizeof(msg), "{\"sensor\":\"%s\",\"action\":\"%s\"}", sensores[i].id, action);
        sendEvent(msg);
      }
    }
  }
}
