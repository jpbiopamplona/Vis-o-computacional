#!/usr/bin/env python3
"""
Conversor Híbrido Tear Hero (.chart / .mid -> chart.json de 3 trilhas)

Converte charts de guitarra de 5 botões (Clone Hero / Moonscraper .chart ou
Guitar Hero / Rock Band .mid) para o formato chart.json de 3 trilhas do Tear Hero:
  - Lane 0: pedal_esq
  - Lane 1: batente
  - Lane 2: pedal_dir

Sem dependências externas obrigatórias (usa `mido` se instalado para .mid, ou
parser SMF em Python puro como fallback automático).

Exemplo de uso:
  python3 tools/convert_chart.py \
    --input faint.chart \
    --output tear-3d/assets/tracks/01-linkin-park-faint/chart.json \
    --id 01-linkin-park-faint \
    --offset-ms 0 \
    --preview-start 48.5
"""

from __future__ import annotations

import argparse
import json
import os
import re
import struct
import sys
from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple


DIFFICULTY_ORDER = ["Expert", "Hard", "Medium", "Easy"]

MIDI_DIFF_BASE_PITCH = {
    "Expert": 96,  # 96=G, 97=R, 98=Y, 99=B, 100=O
    "Hard": 84,    # 84..88
    "Medium": 72,  # 72..76
    "Easy": 60,    # 60..64
}
MIDI_STAR_POWER_PITCH = 116


@dataclass
class RawNote:
    tick: int
    fret: int  # 0..4 (ou 7 = open)
    sustain_ticks: int = 0


@dataclass
class RawStarPower:
    tick: int
    length_ticks: int


@dataclass
class TempoPoint:
    tick: int
    bpm: float


class TempoMap:
    """Converte ticks musicais em milissegundos suportando múltiplas mudanças de BPM."""

    def __init__(self, resolution: int, tempo_points: List[TempoPoint]):
        self.resolution = max(1, int(resolution))
        sorted_pts = sorted(tempo_points, key=lambda p: p.tick)
        if not sorted_pts or sorted_pts[0].tick > 0:
            first_bpm = sorted_pts[0].bpm if sorted_pts else 120.0
            sorted_pts.insert(0, TempoPoint(0, first_bpm))

        # Deduplica múltiplos eventos no mesmo tick (mantém o último)
        deduped: List[TempoPoint] = []
        for pt in sorted_pts:
            if deduped and deduped[-1].tick == pt.tick:
                deduped[-1] = pt
            else:
                deduped.append(pt)

        # Pré-computa tempo acumulado em ms para cada segmento
        self.segments: List[Tuple[int, float, float]] = []  # (tick, time_ms, bpm)
        acc_ms = 0.0
        for idx, pt in enumerate(deduped):
            if idx > 0:
                prev_tick, prev_ms, prev_bpm = self.segments[-1]
                dt_ticks = pt.tick - prev_tick
                ms_per_tick = (60000.0 / max(20.0, prev_bpm)) / self.resolution
                acc_ms = prev_ms + dt_ticks * ms_per_tick
            self.segments.append((pt.tick, acc_ms, max(20.0, float(pt.bpm))))

    def tick_to_ms(self, tick: int) -> float:
        # Busca último segmento com seg_tick <= tick
        lo, hi = 0, len(self.segments) - 1
        while lo < hi:
            mid = (lo + hi + 1) // 2
            if self.segments[mid][0] <= tick:
                lo = mid
            else:
                hi = mid - 1
        seg_tick, seg_ms, seg_bpm = self.segments[lo]
        ms_per_tick = (60000.0 / seg_bpm) / self.resolution
        return seg_ms + (tick - seg_tick) * ms_per_tick

    def to_chart_tempo_changes(self) -> List[Dict[str, float]]:
        return [
            {"timeMs": round(seg_ms), "bpm": round(seg_bpm, 2)}
            for (_, seg_ms, seg_bpm) in self.segments
        ]

    @property
    def initial_bpm(self) -> float:
        return round(self.segments[0][2], 2)

    def beat_strength_at_tick(self, tick: int) -> float:
        """Retorna peso musical baseado no alinhamento à grade de tempos (ticks)."""
        res = self.resolution
        bar_ticks = res * 4
        if tick % bar_ticks == 0:
            return 3.5  # Cabeça de compasso (tempo 1)
        if tick % (res * 2) == 0:
            return 2.8  # Tempo 3
        if tick % res == 0:
            return 2.2  # Semínima (tempos 2 e 4)
        half = max(1, res // 2)
        if tick % half == 0:
            return 1.2  # Colcheia
        return 0.4      # Semicolcheia / ornamento


# =========================================================================
# PARSER .chart (Moonscraper / Clone Hero)
# =========================================================================
def parse_chart_file(path: str, preferred_diff: str) -> Tuple[int, Dict[str, str], List[TempoPoint], List[RawNote], List[RawStarPower], str]:
    with open(path, "r", encoding="utf-8-sig", errors="replace") as f:
        lines = f.readlines()

    sections: Dict[str, List[str]] = {}
    current_sec: Optional[str] = None

    for raw_line in lines:
        line = raw_line.strip()
        if not line or line in ("{", "}"):
            continue
        sec_match = re.match(r"^\[(.+)\]$", line)
        if sec_match:
            current_sec = sec_match.group(1).strip()
            sections.setdefault(current_sec, [])
            continue
        if current_sec is not None:
            sections[current_sec].append(line)

    # [Song]
    meta: Dict[str, str] = {}
    for line in sections.get("Song", []):
        if "=" in line:
            k, v = line.split("=", 1)
            meta[k.strip()] = v.strip().strip('"')

    resolution = int(float(meta.get("Resolution", "192")))

    # [SyncTrack]
    tempo_points: List[TempoPoint] = []
    for line in sections.get("SyncTrack", []):
        m = re.match(r"^(\d+)\s*=\s*B\s+(\d+)", line)
        if m:
            tick = int(m.group(1))
            bpm = int(m.group(2)) / 1000.0
            if bpm > 0:
                tempo_points.append(TempoPoint(tick, bpm))

    # Escolhe seção de guitarra seguindo ordem de fallback
    start_idx = DIFFICULTY_ORDER.index(preferred_diff) if preferred_diff in DIFFICULTY_ORDER else 0
    search_order = DIFFICULTY_ORDER[start_idx:] + DIFFICULTY_ORDER[:start_idx]

    chosen_sec = None
    for diff_name in search_order:
        cand = f"{diff_name}Single"
        if cand in sections and sections[cand]:
            chosen_sec = cand
            break

    if not chosen_sec:
        raise ValueError(
            "Nenhuma trilha de guitarra ([ExpertSingle], [HardSingle], [MediumSingle] ou [EasySingle]) encontrada no .chart."
        )

    raw_notes: List[RawNote] = []
    star_powers: List[RawStarPower] = []

    for line in sections[chosen_sec]:
        m_note = re.match(r"^(\d+)\s*=\s*N\s+(\d+)\s+(\d+)", line)
        if m_note:
            tick = int(m_note.group(1))
            fret = int(m_note.group(2))
            sustain = int(m_note.group(3))
            if fret in (0, 1, 2, 3, 4, 7):
                raw_notes.append(RawNote(tick, fret, sustain))
            continue

        m_sp = re.match(r"^(\d+)\s*=\s*S\s+(\d+)\s+(\d+)", line)
        if m_sp:
            tick = int(m_sp.group(1))
            sp_type = int(m_sp.group(2))
            length = int(m_sp.group(3))
            if sp_type == 2 and length > 0:
                star_powers.append(RawStarPower(tick, length))

    return resolution, meta, tempo_points, raw_notes, star_powers, chosen_sec


# =========================================================================
# PARSER .mid (mido opcional + fallback SMF em Python puro)
# =========================================================================
def _read_vlq(buf: bytes, pos: int) -> Tuple[int, int]:
    val = 0
    while True:
        b = buf[pos]
        pos += 1
        val = (val << 7) | (b & 0x7F)
        if not (b & 0x80):
            break
    return val, pos


def _parse_midi_pure_python(path: str) -> Tuple[int, List[Tuple[str, List[Tuple[int, str, Tuple]]]]]:
    """Parser SMF (Standard MIDI File) mínimo e confiável em Python puro."""
    with open(path, "rb") as f:
        data = f.read()

    if len(data) < 14 or data[0:4] != b"MThd":
        raise ValueError("Arquivo MIDI inválido (cabeçalho MThd ausente).")

    header_len = struct.unpack(">I", data[4:8])[0]
    _fmt, num_tracks, division = struct.unpack(">HHH", data[8:14])
    if division & 0x8000:
        raise ValueError("MIDI em formato SMPTE não suportado; use PPQ padrão.")
    resolution = division

    pos = 8 + header_len
    tracks_out: List[Tuple[str, List[Tuple[int, str, Tuple]]]] = []

    for _ in range(num_tracks):
        if pos + 8 > len(data) or data[pos:pos + 4] != b"MTrk":
            break
        trk_len = struct.unpack(">I", data[pos + 4:pos + 8])[0]
        trk_start = pos + 8
        trk_end = min(len(data), trk_start + trk_len)
        pos = trk_end

        p = trk_start
        abs_tick = 0
        running_status = 0
        track_name = ""
        events: List[Tuple[int, str, Tuple]] = []

        while p < trk_end:
            delta, p = _read_vlq(data, p)
            abs_tick += delta
            if p >= trk_end:
                break

            status = data[p]
            if status & 0x80:
                p += 1
                if status < 0xF0:
                    running_status = status
            else:
                status = running_status

            if status == 0xFF:  # Meta event
                if p >= trk_end:
                    break
                meta_type = data[p]
                p += 1
                length, p = _read_vlq(data, p)
                payload = data[p:p + length]
                p += length
                if meta_type == 0x03:  # Track Name
                    track_name = payload.decode("utf-8", errors="replace").strip()
                elif meta_type == 0x51 and len(payload) == 3:  # Set Tempo
                    us_per_beat = (payload[0] << 16) | (payload[1] << 8) | payload[2]
                    if us_per_beat > 0:
                        events.append((abs_tick, "tempo", (60_000_000.0 / us_per_beat,)))
                elif meta_type == 0x2F:  # End of Track
                    break
            elif status in (0xF0, 0xF7):  # SysEx
                length, p = _read_vlq(data, p)
                p += length
            else:
                msg_type = status & 0xF0
                if msg_type in (0xC0, 0xD0):  # 1 data byte
                    p += 1
                else:  # 2 data bytes
                    if p + 1 >= trk_end:
                        break
                    d1, d2 = data[p], data[p + 1]
                    p += 2
                    if msg_type == 0x90 and d2 > 0:
                        events.append((abs_tick, "note_on", (d1, d2)))
                    elif msg_type == 0x80 or (msg_type == 0x90 and d2 == 0):
                        events.append((abs_tick, "note_off", (d1,)))

        tracks_out.append((track_name, events))

    return resolution, tracks_out


def parse_midi_file(path: str, preferred_diff: str) -> Tuple[int, Dict[str, str], List[TempoPoint], List[RawNote], List[RawStarPower], str]:
    tempo_points: List[TempoPoint] = []
    tracks_parsed: List[Tuple[str, List[Tuple[int, str, Tuple]]]] = []

    try:
        import mido  # type: ignore

        mid = mido.MidiFile(path)
        resolution = mid.ticks_per_beat
        for trk in mid.tracks:
            abs_tick = 0
            trk_name = trk.name or ""
            evts: List[Tuple[int, str, Tuple]] = []
            for msg in trk:
                abs_tick += msg.time
                if msg.type == "track_name":
                    trk_name = msg.name
                elif msg.type == "set_tempo" and msg.tempo > 0:
                    evts.append((abs_tick, "tempo", (60_000_000.0 / msg.tempo,)))
                elif msg.type == "note_on" and msg.velocity > 0:
                    evts.append((abs_tick, "note_on", (msg.note, msg.velocity)))
                elif msg.type == "note_off" or (msg.type == "note_on" and msg.velocity == 0):
                    evts.append((abs_tick, "note_off", (msg.note,)))
            tracks_parsed.append((trk_name, evts))
    except ImportError:
        resolution, tracks_parsed = _parse_midi_pure_python(path)

    # Coleta tempos de todas as faixas (geralmente faixa 0)
    for _, evts in tracks_parsed:
        for tick, kind, args in evts:
            if kind == "tempo":
                tempo_points.append(TempoPoint(tick, args[0]))

    # Seleciona faixa PART GUITAR (ou fallback T1 GEMS / primeira faixa com notas GH)
    guitar_events = None
    guitar_track_name = ""
    for name, evts in tracks_parsed:
        upper = name.upper()
        if "PART GUITAR" in upper or "T1 GEMS" in upper:
            guitar_events = evts
            guitar_track_name = name
            break

    if guitar_events is None:
        # Fallback: pega a faixa com mais note_on na faixa 60..100
        best_count = 0
        for name, evts in tracks_parsed:
            cnt = sum(1 for (_, k, a) in evts if k == "note_on" and 60 <= a[0] <= 100)
            if cnt > best_count:
                best_count = cnt
                guitar_events = evts
                guitar_track_name = name or "MIDI"

    if not guitar_events:
        raise ValueError("Nenhuma faixa de guitarra encontrada no arquivo .mid.")

    # Reconstrói intervalos (note_on -> note_off)
    active_pitches: Dict[int, int] = {}
    pitch_spans: List[Tuple[int, int, int]] = []  # (start_tick, pitch, dur_ticks)
    for tick, kind, args in guitar_events:
        if kind == "note_on":
            pitch = args[0]
            if pitch in active_pitches:
                st = active_pitches.pop(pitch)
                pitch_spans.append((st, pitch, max(0, tick - st)))
            active_pitches[pitch] = tick
        elif kind == "note_off":
            pitch = args[0]
            if pitch in active_pitches:
                st = active_pitches.pop(pitch)
                pitch_spans.append((st, pitch, max(0, tick - st)))

    start_idx = DIFFICULTY_ORDER.index(preferred_diff) if preferred_diff in DIFFICULTY_ORDER else 0
    search_order = DIFFICULTY_ORDER[start_idx:] + DIFFICULTY_ORDER[:start_idx]

    raw_notes: List[RawNote] = []
    chosen_label = ""
    for diff_name in search_order:
        base = MIDI_DIFF_BASE_PITCH[diff_name]
        cands = [
            RawNote(st, pitch - base, dur)
            for (st, pitch, dur) in pitch_spans
            if base <= pitch <= base + 4
        ]
        if cands:
            raw_notes = sorted(cands, key=lambda n: (n.tick, n.fret))
            chosen_label = f"{guitar_track_name}:{diff_name}"
            break

    if not raw_notes:
        raise ValueError("Nenhuma nota de guitarra (Expert/Hard/Medium/Easy) encontrada no .mid.")

    star_powers = sorted(
        [RawStarPower(st, dur) for (st, pitch, dur) in pitch_spans if pitch == MIDI_STAR_POWER_PITCH and dur > 0],
        key=lambda sp: sp.tick,
    )

    return resolution, {}, tempo_points, raw_notes, star_powers, chosen_label


# =========================================================================
# MAPEAMENTO 5 FRETS -> 3 TRILHAS DO TEAR + ERGONOMIA + FILTRO ESP32
# =========================================================================
def collapse_chords(raw_notes: List[RawNote], tempo_map: TempoMap) -> Tuple[List[Tuple[float, int, float, int]], int]:
    """
    Agrupa notas simultâneas (acordes em janela de 15ms) em uma única nota,
    priorizando a nota mais aguda (melodia principal) e o maior sustain do acorde.
    Retorna lista de (time_ms, fret, duration_ms, tick) e contagem de acordes colapsados.
    """
    if not raw_notes:
        return [], 0

    converted = []
    for n in sorted(raw_notes, key=lambda r: (r.tick, r.fret)):
        t_ms = tempo_map.tick_to_ms(n.tick)
        dur_ms = (tempo_map.tick_to_ms(n.tick + n.sustain_ticks) - t_ms) if n.sustain_ticks > 0 else 0.0
        converted.append((t_ms, n.fret, max(0.0, dur_ms), n.tick))

    groups: List[List[Tuple[float, int, float, int]]] = []
    for item in converted:
        if groups and abs(item[0] - groups[-1][0][0]) <= 15.0:
            groups[-1].append(item)
        else:
            groups.append([item])

    collapsed: List[Tuple[float, int, float, int]] = []
    chord_count = 0
    for grp in groups:
        if len(grp) > 1:
            chord_count += 1
        # Prioriza nota mais aguda entre 0..4 (melodia); open(7) tem prioridade menor num acorde
        best_melody = max(grp, key=lambda x: (-1 if x[1] == 7 else x[1]))
        max_dur = max(x[2] for x in grp)
        collapsed.append((best_melody[0], best_melody[1], max_dur, best_melody[3]))

    return collapsed, chord_count


def map_5_to_3_lanes(
    events: List[Tuple[float, int, float, int]],
    sustain_lanes: str,
    min_sustain_ms: int,
) -> List[Dict]:
    """
    Mapeia 5 botões da guitarra (0..4) para as 3 trilhas do Tear (0, 1, 2)
    preservando o contorno melódico e aplicando ergonomia dos sustains nos pedais.
    """
    mapped: List[Dict] = []
    prev_fret: Optional[int] = None
    prev_lane: int = 1

    for time_ms, fret, dur_ms, tick in events:
        if fret == 0:
            lane = 0
        elif fret == 4:
            lane = 2
        elif fret == 2 or fret == 7:
            lane = 1
        elif fret == 1:  # Vermelho -> 0 ou 1 conforme direção do movimento
            if prev_fret is None:
                lane = 0
            elif prev_fret == 1:
                lane = prev_lane if prev_lane in (0, 1) else 0
            elif prev_fret < 1:
                lane = 1  # subindo do Verde
            else:
                lane = 0  # descendo do Amarelo/Azul/Laranja
        elif fret == 3:  # Azul -> 1 ou 2 conforme direção do movimento
            if prev_fret is None:
                lane = 2
            elif prev_fret == 3:
                lane = prev_lane if prev_lane in (1, 2) else 2
            elif prev_fret < 3:
                lane = 2  # subindo
            else:
                lane = 1  # descendo do Laranja
        else:
            lane = 1

        clean_dur = round(dur_ms) if dur_ms >= min_sustain_ms else 0

        # Ergonomia: por padrão aloca sustains nos Pedais (0 ou 2), evitando segurar o batente
        if clean_dur >= min_sustain_ms and sustain_lanes == "pedals" and lane == 1:
            if fret <= 1:
                lane = 0
            elif fret >= 3:
                lane = 2
            else:
                # Fret 2 (amarelo) ou open: alterna contra a trilha anterior para fluidez
                lane = 0 if prev_lane == 2 else 2

        mapped.append({
            "time": round(time_ms),
            "lane": lane,
            "duration": clean_dur,
            "tick": tick,
            "fret": fret,
        })
        prev_fret = fret
        prev_lane = lane

    return mapped


def apply_esp32_physical_filter(
    notes: List[Dict],
    tempo_map: TempoMap,
    min_same_lane: int,
    min_any_lane: int,
    min_sustain_ms: int,
) -> List[Dict]:
    """
    Aplica filtro físico do ESP32 preservando cabeças de compasso, tempos fortes e sustains,
    e recorta caudas de sustain para não sobreporem a próxima nota da mesma trilha.
    """
    kept: List[Dict] = []
    last_lane_t = [-999999, -999999, -999999]
    last_any_t = -999999

    def weight(n: Dict) -> float:
        w = tempo_map.beat_strength_at_tick(n["tick"])
        if n["duration"] >= min_sustain_ms:
            w += 2.0
        return w

    for n in notes:
        t = n["time"]
        lane = n["lane"]
        fits_any = (t - last_any_t) >= min_any_lane
        fits_same = (t - last_lane_t[lane]) >= min_same_lane

        if fits_any and fits_same:
            kept.append(n)
            last_any_t = t
            last_lane_t[lane] = t
        elif kept:
            # Se a nota atual cai numa cabeça de tempo forte e a anterior era ornamento,
            # substitui a anterior se respeitar o intervalo contra a penúltima nota.
            prev = kept[-1]
            prev_prev_t = kept[-2]["time"] if len(kept) > 1 else -999999
            if weight(n) > weight(prev) + 0.8 and (t - prev_prev_t) >= min_any_lane:
                kept[-1] = n
                last_any_t = t
                last_lane_t = [-999999, -999999, -999999]
                for item in kept[-12:]:
                    last_lane_t[item["lane"]] = item["time"]

    # Recorta caudas de sustain com folga de 165ms antes da próxima nota da mesma trilha
    for i, cur in enumerate(kept):
        if cur["duration"] < min_sustain_ms:
            cur["duration"] = 0
            continue
        for j in range(i + 1, len(kept)):
            if kept[j]["lane"] == cur["lane"]:
                max_dur = kept[j]["time"] - cur["time"] - 165
                cur["duration"] = min(cur["duration"], max_dur) if max_dur >= min_sustain_ms else 0
                break

    return [
        {"time": int(n["time"]), "lane": int(n["lane"]), "duration": int(n["duration"])}
        for n in kept
    ]


def slugify_id(raw: str) -> str:
    s = re.sub(r"[^a-zA-Z0-9]+", "-", raw.lower()).strip("-")
    return s or "custom-track"


def convert_file(
    input_path: str,
    output_path: str,
    track_id: Optional[str] = None,
    offset_ms: int = 0,
    end_time_ms: Optional[int] = None,
    preview_start: Optional[float] = None,
    preview_duration: float = 16.0,
    preferred_diff: str = "Expert",
    sustain_lanes: str = "pedals",
    min_sustain_ms: int = 260,
    min_same_lane: int = 210,
    min_any_lane: int = 155,
) -> Tuple[Dict, Dict]:
    ext = os.path.splitext(input_path)[1].lower()
    if ext == ".chart":
        resolution, meta, tempo_points, raw_notes, star_powers, source_label = parse_chart_file(
            input_path, preferred_diff
        )
    elif ext in (".mid", ".midi"):
        resolution, meta, tempo_points, raw_notes, star_powers, source_label = parse_midi_file(
            input_path, preferred_diff
        )
    else:
        raise ValueError(f"Formato não suportado: '{ext}'. Use .chart ou .mid.")

    tempo_map = TempoMap(resolution, tempo_points)
    collapsed, chord_count = collapse_chords(raw_notes, tempo_map)
    mapped = map_5_to_3_lanes(collapsed, sustain_lanes=sustain_lanes, min_sustain_ms=min_sustain_ms)
    filtered = apply_esp32_physical_filter(
        mapped,
        tempo_map=tempo_map,
        min_same_lane=min_same_lane,
        min_any_lane=min_any_lane,
        min_sustain_ms=min_sustain_ms,
    )

    # Frases de Star Power -> powerPhrases
    power_phrases = []
    for idx, sp in enumerate(sorted(star_powers, key=lambda s: s.tick), start=1):
        start_ms = round(tempo_map.tick_to_ms(sp.tick))
        end_ms = round(tempo_map.tick_to_ms(sp.tick + sp.length_ticks))
        if end_ms > start_ms:
            power_phrases.append({"id": idx, "startMs": start_ms, "endMs": end_ms})

    # Deriva offset/preview padrão dos metadados do .chart se não passados explicitamente
    chart_offset_ms = offset_ms
    if chart_offset_ms == 0 and "Offset" in meta:
        try:
            chart_offset_ms = round(float(meta["Offset"]) * 1000.0)
        except ValueError:
            pass

    final_preview_start = preview_start
    if final_preview_start is None:
        if "PreviewStart" in meta:
            try:
                final_preview_start = max(0.0, float(meta["PreviewStart"]))
            except ValueError:
                final_preview_start = 30.0
        else:
            final_preview_start = 30.0

    if not track_id:
        parent_name = os.path.basename(os.path.dirname(os.path.abspath(output_path)))
        if parent_name and parent_name not in ("tracks", "assets", "tear-3d"):
            track_id = slugify_id(parent_name)
        else:
            track_id = slugify_id(os.path.splitext(os.path.basename(input_path))[0])

    chart_json = {
        "version": 1,
        "id": track_id,
        "bpm": tempo_map.initial_bpm,
        "offsetMs": int(chart_offset_ms),
        "endTimeMs": int(end_time_ms) if end_time_ms is not None else None,
        "previewStart": round(float(final_preview_start), 2),
        "previewDuration": round(float(preview_duration), 2),
        "tempoChanges": tempo_map.to_chart_tempo_changes(),
        "powerPhrases": power_phrases,
        "notes": filtered,
        "overrides": {
            "iniciante": None,
            "artesao": None,
            "mestre": None,
        },
    }

    out_dir = os.path.dirname(os.path.abspath(output_path))
    if out_dir:
        os.makedirs(out_dir, exist_ok=True)
    with open(output_path, "w", encoding="utf-8") as f:
        json.dump(chart_json, f, indent=2, ensure_ascii=False)
        f.write("\n")

    lane_counts = [sum(1 for n in filtered if n["lane"] == l) for l in range(3)]
    sustain_count = sum(1 for n in filtered if n["duration"] >= min_sustain_ms)
    sustain_by_lane = [
        sum(1 for n in filtered if n["lane"] == l and n["duration"] >= min_sustain_ms)
        for l in range(3)
    ]
    stats = {
        "sourceSection": source_label,
        "rawNotes": len(raw_notes),
        "collapsedChords": chord_count,
        "afterChordCollapse": len(collapsed),
        "outputNotes": len(filtered),
        "sustains": sustain_count,
        "sustainByLane": sustain_by_lane,
        "laneCounts": lane_counts,
        "powerPhrases": len(power_phrases),
        "tempoChanges": len(chart_json["tempoChanges"]),
        "initialBpm": chart_json["bpm"],
        "lastNoteSec": round(filtered[-1]["time"] / 1000.0, 2) if filtered else 0.0,
    }
    return chart_json, stats


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(
        description="Converte arquivos .chart (Clone Hero) ou .mid (Guitar Hero) para chart.json de 3 trilhas do Tear Hero."
    )
    parser.add_argument("--input", "-i", required=True, help="Caminho do arquivo .chart ou .mid de entrada")
    parser.add_argument("--output", "-o", required=True, help="Caminho do chart.json de saída")
    parser.add_argument("--id", default=None, help="ID da música no catálogo (ex.: 01-linkin-park-faint)")
    parser.add_argument("--offset-ms", type=int, default=0, help="Ajuste de sincronização em ms (padrão: 0)")
    parser.add_argument("--end-time-ms", type=int, default=None, help="Encerramento antecipado opcional em ms")
    parser.add_argument("--preview-start", type=float, default=None, help="Início da prévia do refrão em segundos")
    parser.add_argument("--preview-duration", type=float, default=16.0, help="Duração da prévia em segundos (padrão: 16)")
    parser.add_argument(
        "--difficulty",
        choices=DIFFICULTY_ORDER,
        default="Expert",
        help="Trilha preferencial no arquivo de origem (fallback automático se ausente)",
    )
    parser.add_argument(
        "--sustain-lanes",
        choices=["pedals", "all"],
        default="pedals",
        help="Alocação ergonômica de notas longas: 'pedals' (padrão, lanes 0 e 2) ou 'all' (todas as 3 trilhas)",
    )
    parser.add_argument("--min-sustain-ms", type=int, default=260, help="Duração mínima em ms para virar nota longa (padrão: 260)")
    parser.add_argument("--min-same-lane", type=int, default=210, help="Intervalo mínimo ESP32 na mesma trilha em ms (padrão: 210)")
    parser.add_argument("--min-any-lane", type=int, default=155, help="Intervalo mínimo entre quaisquer notas em ms (padrão: 155)")
    parser.add_argument("--quiet", action="store_true", help="Oculta resumo detalhado da conversão")

    args = parser.parse_args(argv)

    try:
        _, stats = convert_file(
            input_path=args.input,
            output_path=args.output,
            track_id=args.id,
            offset_ms=args.offset_ms,
            end_time_ms=args.end_time_ms,
            preview_start=args.preview_start,
            preview_duration=args.preview_duration,
            preferred_diff=args.difficulty,
            sustain_lanes=args.sustain_lanes,
            min_sustain_ms=args.min_sustain_ms,
            min_same_lane=args.min_same_lane,
            min_any_lane=args.min_any_lane,
        )
    except Exception as exc:
        print(f"Erro na conversão: {exc}", file=sys.stderr)
        return 1

    if not args.quiet:
        print(f"OK! Chart gerado em: {args.output}")
        print(f"  Trilha origem     : {stats['sourceSection']}")
        print(f"  BPM inicial       : {stats['initialBpm']} ({stats['tempoChanges']} mudanças de tempo)")
        print(f"  Notas brutas      : {stats['rawNotes']} ({stats['collapsedChords']} acordes colapsados -> {stats['afterChordCollapse']})")
        print(f"  Notas finais      : {stats['outputNotes']} (duração até {stats['lastNoteSec']}s)")
        print(f"  Distribuição      : Pedal Esq={stats['laneCounts'][0]} | Batente={stats['laneCounts'][1]} | Pedal Dir={stats['laneCounts'][2]}")
        print(f"  Sustains (>=260ms): {stats['sustains']} (Esq={stats['sustainByLane'][0]}, Bat={stats['sustainByLane'][1]}, Dir={stats['sustainByLane'][2]})")
        print(f"  Frases Tear Power : {stats['powerPhrases']}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
