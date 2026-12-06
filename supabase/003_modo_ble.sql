-- Partidas jogadas com o ESP32 pelo Bluetooth passam a ser registradas como modo 'ble'.
alter table public.partidas_tearhero drop constraint partidas_tearhero_modo_check;
alter table public.partidas_tearhero add constraint partidas_tearhero_modo_check check (modo in ('virtual','usb','bridge','ble'));
