#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
PROJETO TEAR – RAÍZES DO TEAR
Ponte de Comunicação: Hardware (ESP32 via USB Serial ou BLE) -> WebSocket -> Navegador (Three.js)

Instalação de dependências:
    pip install -r requirements.txt
    ou: pip install pyserial websockets bleak

Uso:
    python bridge_serial_ws.py                        # Automático (USB Serial ou BLE "Tear-ESP32")
    python bridge_serial_ws.py --mode ble               # Força somente Bluetooth Low Energy
    python bridge_serial_ws.py --mode serial            # Força somente USB Serial
    python bridge_serial_ws.py --port COM3              # Porta serial específica (Windows)
    python bridge_serial_ws.py --port /dev/ttyUSB0      # Porta serial específica (Linux)
"""

import argparse
import asyncio
import json
import logging
import threading
import time
from typing import Any, Optional, Set

import serial
import serial.tools.list_ports
import websockets

try:
    from bleak import BleakClient, BleakScanner
    from bleak.exc import BleakError
    BLEAK_AVAILABLE = True
except ImportError:
    BleakClient = None
    BleakScanner = None
    BleakError = Exception
    BLEAK_AVAILABLE = False

# Configuração de logging
logging.basicConfig(
    level=logging.INFO,
    format="[%(asctime)s] [%(levelname)s] %(message)s",
    datefmt="%H:%M:%S"
)
logger = logging.getLogger("TearBridge")

# UUIDs do Nordic UART Service (NUS) configurados no firmware do ESP32
BLE_DEFAULT_NAME = "Tear-ESP32"
NUS_SERVICE_UUID = "6e400001-b5a3-f393-e0a9-e50e24dcca9e"
NUS_TX_CHAR_UUID = "6e400003-b5a3-f393-e0a9-e50e24dcca9e"

# Conjunto de clientes WebSocket conectados (browsers)
connected_clients: Set[Any] = set()

# Fila assíncrona para encaminhar dados do hardware ao WebSocket
event_queue: asyncio.Queue = asyncio.Queue()

# Controle de transporte ativo no modo automático para evitar eventos duplicados
serial_connected_event = threading.Event()


def enqueue_hardware_line(raw_line: str, source: str, loop: asyncio.AbstractEventLoop) -> None:
    """Valida se a linha recebida é um JSON válido e encaminha para a fila WebSocket."""
    line = raw_line.strip()
    if not line:
        return

    try:
        json.loads(line)
        logger.info(f"[HARDWARE -> {source}]: {line}")
        asyncio.run_coroutine_threadsafe(event_queue.put(line), loop)
    except json.JSONDecodeError:
        logger.debug(f"[{source} LOG]: {line}")


def detect_esp32_port() -> str:
    """Detecta automaticamente uma porta serial compatível com ESP32 / USB Serial."""
    ports = list(serial.tools.list_ports.comports())
    if not ports:
        return ""

    logger.info("Portas seriais encontradas:")
    for p in ports:
        logger.info(f"  - {p.device}: {p.description} [{p.hwid}]")

    # Portas "Serial padrão por link Bluetooth" do Windows (BTHENUM) não são o ESP32 pela USB
    def is_bluetooth(p) -> bool:
        desc = f"{p.description} {p.hwid}".lower()
        return "bthenum" in desc or "bluetooth" in desc

    ports = [p for p in ports if not is_bluetooth(p)]

    # Chips USB-serial usados nas placas ESP32 (CP210x, CH340/CH9102, FTDI) e USB nativo da Espressif (303A)
    keywords = ["cp210", "ch340", "ch341", "ch910", "ftdi", "silicon labs", "wch", "303a", "esp32", "usb serial", "usb-serial", "usb"]
    for k in keywords:
        for p in ports:
            desc = f"{p.device} {p.description} {p.hwid}".lower()
            if k in desc:
                return p.device

    # Ignora portas ttyS* virtuais/legadas no Linux
    valid_ports = [p.device for p in ports if not p.device.startswith("/dev/ttyS")]
    if valid_ports:
        return valid_ports[0]

    return ""


def serial_reader_thread(
    port_name: str,
    baud_rate: int,
    loop: asyncio.AbstractEventLoop,
    stop_event: threading.Event,
    auto_detect: bool = False
) -> None:
    """Thread dedicada à leitura síncrona contínua da porta Serial sem bloquear o loop asyncio."""
    current_port = port_name
    while not stop_event.is_set():
        try:
            if auto_detect:
                detected = detect_esp32_port()
                current_port = detected if detected else ""

            if not current_port:
                serial_connected_event.clear()
                for _ in range(30):
                    if stop_event.is_set():
                        break
                    time.sleep(0.1)
                continue

            logger.info(f"Conectando à porta serial {current_port} a {baud_rate} baud...")
            with serial.Serial(current_port, baud_rate, timeout=1.0) as ser:
                serial_connected_event.set()
                logger.info(f"Porta serial {current_port} conectada com sucesso!")
                ser.reset_input_buffer()

                while not stop_event.is_set():
                    if ser.in_waiting > 0:
                        raw_line = ser.readline().decode("utf-8", errors="replace")
                        enqueue_hardware_line(raw_line, "SERIAL", loop)
                    else:
                        time.sleep(0.005)

        except (serial.SerialException, OSError, Exception) as e:
            serial_connected_event.clear()
            logger.warning(f"Aviso de conexão serial ({current_port}): {e}")
            logger.info("Tentando reconectar à porta serial em 3 segundos...")
            for _ in range(30):
                if stop_event.is_set():
                    break
                time.sleep(0.1)
        finally:
            serial_connected_event.clear()


async def find_ble_device(ble_name: str):
    """Procura o ESP32 via BLE pelo nome ou pelo UUID do serviço Nordic UART (Linux e Windows)."""
    def _match(device, adv_data) -> bool:
        name = (device.name or adv_data.local_name or "").strip()
        if name == ble_name:
            return True
        service_uuids = [u.lower() for u in (adv_data.service_uuids or [])]
        return NUS_SERVICE_UUID in service_uuids

    return await BleakScanner.find_device_by_filter(_match, timeout=5.0)


async def ble_reader_task(ble_name: str, loop: asyncio.AbstractEventLoop, mode: str) -> None:
    """Tarefa assíncrona para descobrir, conectar e ler notificações BLE do ESP32."""
    if not BLEAK_AVAILABLE:
        logger.warning(
            "Biblioteca 'bleak' não encontrada. O suporte BLE está desativado. "
            "Instale com: pip install bleak"
        )
        return

    logger.info(f"Monitoramento BLE ativo (procurando por '{ble_name}')...")

    while True:
        # No modo automático, prioriza a USB Serial se ela estiver conectada para evitar duplicidade
        if mode == "auto" and serial_connected_event.is_set():
            await asyncio.sleep(1.0)
            continue

        try:
            device = await find_ble_device(ble_name)
            if device is None:
                await asyncio.sleep(2.0)
                continue

            if mode == "auto" and serial_connected_event.is_set():
                continue

            logger.info(f"Dispositivo BLE encontrado: {device.name or ble_name} [{device.address}]. Conectando...")
            disconnected_event = asyncio.Event()
            ble_buffer = ""

            def on_disconnect(_client):
                logger.warning("Conexão BLE encerrada pelo dispositivo.")
                loop.call_soon_threadsafe(disconnected_event.set)

            def on_notify(_sender, data: bytearray):
                nonlocal ble_buffer
                ble_buffer += data.decode("utf-8", errors="replace")
                while "\n" in ble_buffer:
                    line, ble_buffer = ble_buffer.split("\n", 1)
                    enqueue_hardware_line(line, "BLE", loop)

                # Caso uma mensagem JSON completa chegue sem quebra de linha
                stripped = ble_buffer.strip()
                if stripped.startswith("{") and stripped.endswith("}"):
                    enqueue_hardware_line(stripped, "BLE", loop)
                    ble_buffer = ""

            async with BleakClient(device, disconnected_callback=on_disconnect, timeout=10.0) as client:
                await client.start_notify(NUS_TX_CHAR_UUID, on_notify)
                logger.info(f"Conectado ao ESP32 via BLE ({device.address})! Aguardando sensores...")

                while not disconnected_event.is_set():
                    if mode == "auto" and serial_connected_event.is_set():
                        logger.info("USB Serial conectada; liberando conexão BLE para evitar eventos duplicados.")
                        break
                    await asyncio.sleep(0.5)

        except (BleakError, asyncio.TimeoutError, OSError) as e:
            logger.warning(f"Aviso de conexão BLE: {e}. Tentando novamente em 3 segundos...")
            await asyncio.sleep(3.0)
        except Exception as e:
            logger.warning(f"Erro inesperado no BLE: {e}. Tentando novamente em 5 segundos...")
            await asyncio.sleep(5.0)


async def broadcast_loop() -> None:
    """Consome eventos da fila de hardware e envia para todos os navegadores conectados."""
    while True:
        message = await event_queue.get()
        if connected_clients:
            tasks = [asyncio.create_task(client.send(message)) for client in connected_clients]
            await asyncio.gather(*tasks, return_exceptions=True)
            logger.info(f"[BROADCAST WS -> {len(connected_clients)} cliente(s)]: {message}")
        event_queue.task_done()


async def ws_handler(websocket) -> None:
    """Gerencia a conexão de cada cliente WebSocket (página Three.js)."""
    client_addr = websocket.remote_address
    logger.info(f"Novo cliente conectado ao WebSocket: {client_addr}")
    connected_clients.add(websocket)

    welcome_msg = json.dumps({
        "event": "connection_established",
        "message": "Ponte Hardware ESP32 (Serial/BLE) conectada com sucesso ao Three.js."
    })
    await websocket.send(welcome_msg)

    try:
        async for message in websocket:
            logger.info(f"[BROWSER -> WS]: {message}")
    except websockets.exceptions.ConnectionClosed:
        pass
    finally:
        connected_clients.discard(websocket)
        logger.info(f"Cliente desconectado do WebSocket: {client_addr}")


async def main() -> None:
    parser = argparse.ArgumentParser(description="Ponte Serial/BLE ESP32 para WebSocket (Projeto Tear)")
    parser.add_argument(
        "--mode",
        choices=["auto", "ble", "serial"],
        default="auto",
        help="Transporte do ESP32: 'auto' (Serial ou BLE), 'ble' ou 'serial'. Padrão: auto"
    )
    parser.add_argument(
        "--ble-name",
        type=str,
        default=BLE_DEFAULT_NAME,
        help=f"Nome do dispositivo BLE do ESP32. Padrão: {BLE_DEFAULT_NAME}"
    )
    parser.add_argument("--port", type=str, default=None, help="Porta serial (ex: COM3, /dev/ttyUSB0). Padrão: auto-detecção")
    parser.add_argument("--baud", type=int, default=115200, help="Velocidade da porta serial. Padrão: 115200")
    parser.add_argument("--ws-host", type=str, default="0.0.0.0", help="Host do WebSocket. Padrão: 0.0.0.0")
    parser.add_argument("--ws-port", type=int, default=8765, help="Porta do WebSocket. Padrão: 8765")
    args = parser.parse_args()

    effective_mode = "serial" if args.port else args.mode
    loop = asyncio.get_running_loop()
    stop_event = threading.Event()
    tasks = [asyncio.create_task(broadcast_loop())]

    if effective_mode in ("auto", "serial"):
        initial_port: Optional[str] = args.port
        if not initial_port:
            initial_port = detect_esp32_port()
            if not initial_port:
                logger.info(
                    "Nenhuma porta serial detectada no momento. "
                    "A ponte aguardará conexão via Bluetooth (BLE) ou USB..."
                )
                initial_port = ""

        ser_thread = threading.Thread(
            target=serial_reader_thread,
            args=(initial_port, args.baud, loop, stop_event, args.port is None),
            daemon=True
        )
        ser_thread.start()

    if effective_mode in ("auto", "ble"):
        tasks.append(asyncio.create_task(ble_reader_task(args.ble_name, loop, effective_mode)))

    logger.info(f"Iniciando Servidor WebSocket em ws://{args.ws_host}:{args.ws_port} (modo: {effective_mode})")
    try:
        async with websockets.serve(ws_handler, args.ws_host, args.ws_port):
            await asyncio.gather(*tasks)
    finally:
        stop_event.set()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        logger.info("Encerrando ponte Serial/BLE-WebSocket...")
