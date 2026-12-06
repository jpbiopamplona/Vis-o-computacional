/**
 * ATENÇÃO: firmware ANTIGO (servos + Wi‑Fi). NÃO é o usado pelo site.
 * O site usa firmware_esp32/firmware_esp32.ino, que envia os eventos dos pedais.
 *
 * ============================================================================
 * PROJETO TEAR – RAÍZES DO TEAR (SENAI Roberto Simonsen / Extensão)
 * Firmware de Controle e Autonomação (Jidoka) para ESP32
 * ============================================================================
 * Ciclo de Tecelagem (4 etapas sincronizadas):
 *   1. Pedal abre a cala (Liços alternados)
 *   2. Naveta passa a trama
 *   3. Batente com pente compacta a trama
 *   4. Cala troca de lado
 * ============================================================================
 */

#include <WiFi.h>
#include <WebServer.h>
#include <ESP32Servo.h>

// ==========================================
// CONFIGURAÇÕES DE REDE WI-FI (Ponto de Acesso ou Estação)
// ==========================================
const char* AP_SSID = "Tear-Industrial-AP";
const char* AP_PASS = "tear1234";

WebServer server(80);

// ==========================================
// DEFINIÇÃO DE PINOS (GPIOs do ESP32)
// ==========================================
#define PIN_SERVO_LICOS    18  // Servo dos Quadros de Liços / Pedais
#define PIN_SERVO_BATENTE  19  // Servo do Batente com Pente
#define PIN_SERVO_NAVETA   21  // Servo ou atuador da Naveta/Lançadeira

#define PIN_SENSOR_FIO     22  // Sensor Jidoka: Quebra de fio (Pull-up)
#define PIN_BOTAO_START    23  // Botão físico Iniciar/Parar
#define PIN_LED_STATUS      2  // LED indicador de operação (On-board)
#define PIN_LED_JIDOKA      4  // LED indicador de alerta Jidoka (falha de fio)

// ==========================================
// OBJETOS E VARIÁVEIS DE ATUADORES
// ==========================================
Servo servoLicos;
Servo servoBatente;
Servo servoNaveta;

// Posições angulares dos servos (graus)
const int LICO_CALA_A    = 45;   // Quadro 1 sobe / Quadro 2 desce
const int LICO_CALA_B    = 135;  // Quadro 2 sobe / Quadro 1 desce
const int BATENTE_RECUO  = 20;   // Batente aberto para passagem da naveta
const int BATENTE_BATIDA = 110;  // Batente empurrando contra o tecido
const int NAVETA_ESQ     = 30;   // Naveta no lado esquerdo
const int NAVETA_DIR     = 150;  // Naveta no lado direito

// ==========================================
// MÁQUINA DE ESTADOS DO CICLO DE TECELAGEM
// ==========================================
enum EstadoTear {
  TEAR_PARADO,
  ETAPA1_ABRE_CALA,
  ETAPA2_PASSA_NAVETA,
  ETAPA3_BATE_PENTE,
  ETAPA4_TROCA_CALA,
  TEAR_ERRO_JIDOKA
};

EstadoTear estadoAtual = TEAR_PARADO;
bool calaAtual = false;          // false = Cala A, true = Cala B
bool navetaLado = false;        // false = Esquerda -> Direita, true = Direita -> Esquerda

// ==========================================
// GESTÃO DA PRODUÇÃO E MÉTRICAS
// ==========================================
unsigned long totalPassadas = 0;
const float PASSADAS_POR_CM = 2.0; // Parâmetro referencial do projeto (2 batidas/cm)
float cmTecidos = 0.0;

// Temporização não bloqueante com millis()
unsigned long tempoUltimaTransicao = 0;
unsigned int tempoEtapaMs = 600; // Velocidade ajustável (ms por etapa)

// ==========================================
// FUNÇÕES DE CONTROLE DOS ATUADORES
// ==========================================
void inicializarAtuadores() {
  servoLicos.attach(PIN_SERVO_LICOS);
  servoBatente.attach(PIN_SERVO_BATENTE);
  servoNaveta.attach(PIN_SERVO_NAVETA);

  // Posição inicial segura
  servoLicos.write(LICO_CALA_A);
  servoBatente.write(BATENTE_RECUO);
  servoNaveta.write(NAVETA_ESQ);
}

void pararTear() {
  estadoAtual = TEAR_PARADO;
  digitalWrite(PIN_LED_STATUS, LOW);
  servoBatente.write(BATENTE_RECUO);
  Serial.println(F("[TEAR] Ciclo interrompido / Parado."));
}

void dispararAlertaJidoka() {
  estadoAtual = TEAR_ERRO_JIDOKA;
  digitalWrite(PIN_LED_STATUS, LOW);
  digitalWrite(PIN_LED_JIDOKA, HIGH);
  servoBatente.write(BATENTE_RECUO);
  Serial.println(F("[JIDOKA] ALERTA: Fio rompido ou em falta detectado!"));
  Serial.println(F("[JIDOKA] Máquina parada preventivamente conforme princípio Toyoda."));
}

// ==========================================
// INTERFACE WEB EMBARCADA
// ==========================================
String gerarHTML() {
  String html = "<!DOCTYPE html><html lang='pt-BR'><head><meta charset='UTF-8'>";
  html += "<meta name='viewport' content='width=device-width, initial-scale=1.0'>";
  html += "<title>Painel do Tear - ESP32</title>";
  html += "<style>";
  html += "body{font-family:Segoe UI,sans-serif;background:#1e1e24;color:#f0f0f0;text-align:center;margin:0;padding:20px;}";
  html += ".card{background:#2b2b36;max-width:480px;margin:auto;padding:24px;border-radius:12px;box-shadow:0 4px 15px rgba(0,0,0,0.5);}";
  html += "h1{color:#ffaa00;margin-top:0;font-size:22px;}";
  html += ".status{font-size:18px;margin:15px 0;padding:10px;border-radius:8px;}";
  html += ".ok{background:#2e7d32;color:#fff;} .alert{background:#c62828;color:#fff;} .idle{background:#555;color:#fff;}";
  html += ".metrics{display:flex;justify-content:space-around;margin:20px 0;}";
  html += ".box{background:#1e1e24;padding:12px;border-radius:8px;width:45%;}";
  html += ".box h3{margin:0;font-size:28px;color:#4fc3f7;} .box p{margin:5px 0 0;font-size:13px;color:#aaa;}";
  html += "button{padding:12px 24px;margin:6px;font-size:16px;border:none;border-radius:6px;cursor:pointer;font-weight:bold;}";
  html += ".btn-start{background:#00c853;color:#000;} .btn-stop{background:#d50000;color:#fff;} .btn-reset{background:#ff9100;color:#000;}";
  html += "</style>";
  html += "<script>setInterval(()=>{fetch('/status').then(r=>r.json()).then(d=>{";
  html += "document.getElementById('pass').innerText=d.passadas;";
  html += "document.getElementById('cm').innerText=d.cm.toFixed(1);";
  html += "document.getElementById('st').innerText=d.estado;";
  html += "});}, 1000);</script></head><body>";
  
  html += "<div class='card'>";
  html += "<h1>Projeto Tear &ndash; Painel ESP32</h1>";
  html += "<p>Automa&ccedil;&atilde;o e Jidoka (Sakichi Toyoda)</p>";
  
  String stClass = (estadoAtual == TEAR_ERRO_JIDOKA) ? "alert" : (estadoAtual == TEAR_PARADO ? "idle" : "ok");
  String stTxt = (estadoAtual == TEAR_ERRO_JIDOKA) ? "PARADA JIDOKA (FIO ROMPIDO)" : (estadoAtual == TEAR_PARADO ? "PARADO" : "EM TECELAGEM");
  
  html += "<div id='st' class='status " + stClass + "'>" + stTxt + "</div>";
  
  html += "<div class='metrics'>";
  html += "<div class='box'><h3 id='pass'>" + String(totalPassadas) + "</h3><p>Batidas / Passadas</p></div>";
  html += "<div class='box'><h3 id='cm'>" + String(cmTecidos, 1) + "</h3><p>Comprimento (cm)</p></div>";
  html += "</div>";

  html += "<div>";
  html += "<a href='/start'><button class='btn-start'>INICIAR</button></a>";
  html += "<a href='/stop'><button class='btn-stop'>PARAR</button></a>";
  html += "<a href='/reset'><button class='btn-reset'>RESET</button></a>";
  html += "</div>";
  html += "</div></body></html>";
  return html;
}

void configurarRotasWeb() {
  server.on("/", HTTP_GET, []() {
    server.send(200, "text/html", gerarHTML());
  });

  server.on("/start", HTTP_GET, []() {
    if (estadoAtual != TEAR_ERRO_JIDOKA) {
      estadoAtual = ETAPA1_ABRE_CALA;
      tempoUltimaTransicao = millis();
      digitalWrite(PIN_LED_STATUS, HIGH);
    }
    server.sendHeader("Location", "/");
    server.send(303);
  });

  server.on("/stop", HTTP_GET, []() {
    pararTear();
    server.sendHeader("Location", "/");
    server.send(303);
  });

  server.on("/reset", HTTP_GET, []() {
    totalPassadas = 0;
    cmTecidos = 0;
    digitalWrite(PIN_LED_JIDOKA, LOW);
    if (estadoAtual == TEAR_ERRO_JIDOKA) estadoAtual = TEAR_PARADO;
    server.sendHeader("Location", "/");
    server.send(303);
  });

  server.on("/status", HTTP_GET, []() {
    String json = "{";
    json += "\"passadas\":" + String(totalPassadas) + ",";
    json += "\"cm\":" + String(cmTecidos) + ",";
    json += "\"estado\":\"" + String(estadoAtual == TEAR_ERRO_JIDOKA ? "FALHA JIDOKA" : (estadoAtual == TEAR_PARADO ? "PARADO" : "TECENDO")) + "\"";
    json += "}";
    server.send(200, "application/json", json);
  });

  server.begin();
}

// ==========================================
// SETUP
// ==========================================
void setup() {
  Serial.begin(115200);
  delay(500);

  pinMode(PIN_SENSOR_FIO, INPUT_PULLUP);
  pinMode(PIN_BOTAO_START, INPUT_PULLUP);
  pinMode(PIN_LED_STATUS, OUTPUT);
  pinMode(PIN_LED_JIDOKA, OUTPUT);

  digitalWrite(PIN_LED_STATUS, LOW);
  digitalWrite(PIN_LED_JIDOKA, LOW);

  inicializarAtuadores();

  // Ponto de Acesso Wi-Fi do ESP32
  WiFi.softAP(AP_SSID, AP_PASS);
  Serial.println(F("\n======================================"));
  Serial.println(F(" PROJETO TEAR: CONTROLE ESP32 ATIVO   "));
  Serial.print(F(" Conecte ao Wi-Fi: ")); Serial.println(AP_SSID);
  Serial.print(F(" Acesse no navegador: http://")); Serial.println(WiFi.softAPIP());
  Serial.println(F("======================================\n"));

  configurarRotasWeb();
}

// ==========================================
// LOOP PRINCIPAL
// ==========================================
void loop() {
  server.handleClient();
  unsigned long agora = millis();

  // 1. Verificação contínua do princípio Jidoka (Sensor de quebra de fio)
  // LOW = fio presente / HIGH = rompido (ou conforme o tipo de sensor adotado)
  bool fioRompido = (digitalRead(PIN_SENSOR_FIO) == HIGH);
  if (fioRompido && estadoAtual != TEAR_ERRO_JIDOKA && estadoAtual != TEAR_PARADO) {
    dispararAlertaJidoka();
    return;
  }

  // 2. Controle do Ciclo de 4 Etapas
  if (estadoAtual != TEAR_PARADO && estadoAtual != TEAR_ERRO_JIDOKA) {
    if (agora - tempoUltimaTransicao >= tempoEtapaMs) {
      tempoUltimaTransicao = agora;

      switch (estadoAtual) {
        case ETAPA1_ABRE_CALA:
          // Etapa 1: Pedal aciona liços e abre a cala
          servoLicos.write(calaAtual ? LICO_CALA_B : LICO_CALA_A);
          servoBatente.write(BATENTE_RECUO); // Garante que o pente dê passagem
          Serial.println(F("[CICLO - 1/4] Pedal acionado: Cala aberta."));
          estadoAtual = ETAPA2_PASSA_NAVETA;
          break;

        case ETAPA2_PASSA_NAVETA:
          // Etapa 2: A naveta atravessa a cala de um lado a outro
          navetaLado = !navetaLado;
          servoNaveta.write(navetaLado ? NAVETA_DIR : NAVETA_ESQ);
          Serial.println(F("[CICLO - 2/4] Naveta disparada através da cala."));
          estadoAtual = ETAPA3_BATE_PENTE;
          break;

        case ETAPA3_BATE_PENTE:
          // Etapa 3: Batente com pente vai à frente e compacta a trama
          servoBatente.write(BATENTE_BATIDA);
          totalPassadas++;
          cmTecidos = totalPassadas / PASSADAS_POR_CM;
          Serial.print(F("[CICLO - 3/4] Batente compactou trama. Total passadas: "));
          Serial.print(totalPassadas);
          Serial.print(F(" | Tecido: "));
          Serial.print(cmTecidos, 1);
          Serial.println(F(" cm"));
          estadoAtual = ETAPA4_TROCA_CALA;
          break;

        case ETAPA4_TROCA_CALA:
          // Etapa 4: Troca a cala e recua o pente para travar a passada
          calaAtual = !calaAtual;
          servoLicos.write(calaAtual ? LICO_CALA_B : LICO_CALA_A);
          servoBatente.write(BATENTE_RECUO);
          Serial.println(F("[CICLO - 4/4] Cala trocada e batente recuado. Ciclo completo."));
          estadoAtual = ETAPA1_ABRE_CALA;
          break;

        default:
          break;
      }
    }
  }
}