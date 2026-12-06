#!/usr/bin/env python3
"""
Gera as músicas do TearHero que podem ir para o site público.

Todas são melodias em DOMÍNIO PÚBLICO (folclore e compositores mortos há mais de 70 anos),
com arranjo e gravação sintetizados aqui mesmo pelo projeto. Nada é copiado de gravações
existentes. Para cada música, o script escreve, em tear-3d/assets/tracks/pd-XX-nome/:
  musica.ogg   áudio do arranjo
  chart.json   partitura do jogo (uma nota por nota da melodia; o jogo filtra por nível
               e põe as trilhas na ordem do tear: pedal esq → batente → pedal dir → batente)
  capa.jpg     capa com padrão de tecelagem
e põe as músicas no começo de tear-3d/assets/tracks/manifest.json.

Uso:  python3 tools/gerar_musicas.py      (precisa de numpy, Pillow e ffmpeg)
"""
import json
import math
import os
import subprocess
import tempfile
import wave

import numpy as np
from PIL import Image, ImageDraw, ImageFont

SR = 44100
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TRACKS = os.path.join(RAIZ, "tear-3d", "assets", "tracks")
rng = np.random.default_rng(7)

# ----------------------------------------------------------------- notas
NOMES = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}


def midi(n):
    """'F#4' -> 66"""
    letra, resto = n[0], n[1:]
    acid = 0
    while resto and resto[0] in "#b":
        acid += 1 if resto[0] == "#" else -1
        resto = resto[1:]
    return 12 * (int(resto) + 1) + NOMES[letra] + acid


def hz(m):
    return 440.0 * 2 ** ((m - 69) / 12)


QUALIDADES = {"": [0, 4, 7], "m": [0, 3, 7], "7": [0, 4, 7, 10], "m7": [0, 3, 7, 10]}


def acorde(nome, oitava=3):
    raiz = nome[0]
    i = 1
    if len(nome) > 1 and nome[1] in "#b":
        i = 2
    q = nome[i:]
    base = midi(nome[:i] + str(oitava))
    return [base + k for k in QUALIDADES[q]]


# ------------------------------------------------------------ instrumentos
def env_adsr(n, a, d, s, r):
    e = np.ones(n) * s
    na, nd, nr = int(a * SR), int(d * SR), int(r * SR)
    na = max(1, min(na, n))
    e[:na] = np.linspace(0, 1, na)
    if nd > 0 and na < n:
        k = min(nd, n - na)
        e[na:na + k] = np.linspace(1, s, nd)[:k]
    if nr > 0:
        k = min(nr, n)
        e[-k:] *= np.linspace(1, 0, k)
    return e


def piano(f, dur, vel=1.0):
    n = int((dur + 0.6) * SR)
    t = np.arange(n) / SR
    y = np.zeros(n)
    for k in range(1, 9):
        fk = f * k * (1 + 0.0004 * k * k)
        if fk > SR / 2.2:
            break
        y += np.sin(2 * np.pi * fk * t) * (1 / k ** 1.4) * np.exp(-t * (1.2 + 0.55 * k))
    y *= env_adsr(n, 0.004, 0, 1, 0.08)
    # abafa depois da duração
    corte = int(dur * SR)
    if corte < n:
        y[corte:] *= np.exp(-np.arange(n - corte) / SR * 9)
    return y * vel


def sanfona(f, dur, vel=1.0):
    n = int((dur + 0.08) * SR)
    t = np.arange(n) / SR
    vib = 1 + 0.004 * np.sin(2 * np.pi * 5.3 * t)
    y = np.zeros(n)
    for det in (-0.0025, 0.0025):
        ph = 2 * np.pi * f * (1 + det) * np.cumsum(vib) / SR
        for k in range(1, 13):
            if f * k > SR / 2.2:
                break
            y += np.sin(k * ph) * (0.9 / k) * (1 if k % 2 else 0.55)
    y *= env_adsr(n, 0.03, 0.08, 0.8, 0.07) * (1 + 0.06 * np.sin(2 * np.pi * 4 * t))
    return y * vel * 0.35


def caixinha(f, dur, vel=1.0):
    n = int((dur + 1.2) * SR)
    t = np.arange(n) / SR
    y = (np.sin(2 * np.pi * f * t) + 0.35 * np.sin(2 * np.pi * f * 2.0 * t) * np.exp(-t * 3)
         + 0.18 * np.sin(2 * np.pi * f * 3.98 * t) * np.exp(-t * 6))
    y *= np.exp(-t * 2.2) * env_adsr(n, 0.002, 0, 1, 0.05)
    return y * vel


def cordas(f, dur, vel=1.0):
    n = int((dur + 0.15) * SR)
    t = np.arange(n) / SR
    vib = 1 + 0.003 * np.sin(2 * np.pi * 5.6 * t) * np.minimum(1, t / 0.4)
    ph = 2 * np.pi * f * np.cumsum(vib) / SR
    y = np.zeros(n)
    for k in range(1, 14):
        if f * k > SR / 2.2:
            break
        y += np.sin(k * ph) / k
    y *= env_adsr(n, 0.06, 0.1, 0.85, 0.12)
    return y * vel * 0.32


def palheta(f, dur, vel=1.0):  # som de fagote/clarinete para o tema grave
    n = int((dur + 0.06) * SR)
    t = np.arange(n) / SR
    y = np.zeros(n)
    for k in range(1, 16, 2):
        if f * k > SR / 2.2:
            break
        y += np.sin(2 * np.pi * f * k * t) / (k ** 1.1)
    y += 0.3 * np.sin(2 * np.pi * f * 2 * t)
    y *= env_adsr(n, 0.02, 0.05, 0.85, 0.05)
    return y * vel * 0.4


def pizz(f, dur=0.3, vel=1.0):
    n = int(0.5 * SR)
    t = np.arange(n) / SR
    y = (np.sin(2 * np.pi * f * t) + 0.4 * np.sin(4 * np.pi * f * t) + 0.15 * np.sin(6 * np.pi * f * t))
    return y * np.exp(-t * 9) * env_adsr(n, 0.003, 0, 1, 0.02) * vel


def baixo(f, dur=0.8, vel=1.0):
    n = int((min(dur, 1.2) + 0.1) * SR)
    t = np.arange(n) / SR
    y = np.sin(2 * np.pi * f * t) + 0.35 * np.sin(4 * np.pi * f * t) + 0.12 * np.sin(6 * np.pi * f * t)
    return y * np.exp(-t * 3.2) * env_adsr(n, 0.006, 0, 1, 0.05) * vel


def pad(freqs, dur, vel=1.0):
    n = int((dur + 0.3) * SR)
    t = np.arange(n) / SR
    y = np.zeros(n)
    for f in freqs:
        for k in (1, 2, 3):
            y += np.sin(2 * np.pi * f * k * t + rng.uniform(0, 6)) / (k * k)
    return y * env_adsr(n, 0.25, 0.2, 0.7, 0.3) * vel * 0.12


def ruido(n, lo, hi):
    x = rng.standard_normal(n)
    X = np.fft.rfft(x)
    fr = np.fft.rfftfreq(n, 1 / SR)
    X[(fr < lo) | (fr > hi)] = 0
    y = np.fft.irfft(X, n)
    return y / (np.abs(y).max() + 1e-9)


def bumbo(vel=1.0):  # zabumba / bumbo
    n = int(0.35 * SR)
    t = np.arange(n) / SR
    f = 45 + 80 * np.exp(-t * 30)
    y = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 11)
    return y * env_adsr(n, 0.004, 0, 1, 0.02) * vel * 0.7


def caixa(vel=1.0):
    vel *= 0.6
    n = int(0.2 * SR)
    t = np.arange(n) / SR
    return (ruido(n, 900, 7000) * 0.7 + np.sin(2 * np.pi * 190 * t) * 0.4) * np.exp(-t * 22) * vel


def triangulo(vel=1.0, aberto=False):
    n = int((0.5 if aberto else 0.12) * SR)
    t = np.arange(n) / SR
    y = sum(np.sin(2 * np.pi * f * t) * a for f, a in ((4200, 1), (6100, .6), (8000, .4)))
    return y * np.exp(-t * (6 if aberto else 30)) * vel * 0.3


def guizos(vel=1.0):  # sininhos (Bate o Sino)
    n = int(0.12 * SR)
    t = np.arange(n) / SR
    return ruido(n, 5000, 14000) * np.exp(-t * 35) * vel * 0.6


def tímpano(f, vel=1.0):
    n = int(0.9 * SR)
    t = np.arange(n) / SR
    y = np.sin(2 * np.pi * f * t) + 0.5 * np.sin(2 * np.pi * f * 1.5 * t) * np.exp(-t * 4)
    return y * np.exp(-t * 4) * env_adsr(n, 0.004, 0, 1, 0.05) * vel


# ------------------------------------------------------------- montagem
class Faixa:
    def __init__(self, segundos):
        self.L = np.zeros(int(segundos * SR) + SR * 3)
        self.R = np.zeros_like(self.L)

    def put(self, sinal, t, gan=1.0, pan=0.0):
        i = int(t * SR)
        j = min(len(self.L), i + len(sinal))
        if j <= i:
            return
        s = sinal[: j - i] * gan
        self.L[i:j] += s * (1 - max(0, pan))
        self.R[i:j] += s * (1 + min(0, pan))


class Relogio:
    """Converte tempo musical (batidas) em segundos, com mudanças de andamento."""

    def __init__(self, mudancas):  # [(batida, bpm)]
        self.m = sorted(mudancas)

    def seg(self, b):
        t, b0, bpm = 0.0, 0.0, self.m[0][1]
        for bb, novo in self.m[1:]:
            if b <= bb:
                break
            t += (bb - b0) * 60 / bpm
            b0, bpm = bb, novo
        return t + (b - b0) * 60 / bpm

    def bpm(self, b):
        atual = self.m[0][1]
        for bb, novo in self.m:
            if b >= bb:
                atual = novo
        return atual


def expandir(melodia, transp=0):
    """[('C4', 1), (None, .5) ...] -> [(midi|None, batidas)]"""
    return [((midi(n) + transp) if n else None, d) for n, d in melodia]


def renderizar(m):
    rel = Relogio(m["tempo"])
    total_b = m["intro"] + sum(sec["batidas"] for sec in m["secoes"]) + m["final"]
    fx = Faixa(rel.seg(total_b) + 1)
    notas_chart = []
    estilo = m["estilo"]
    compasso = m["compasso"]

    # intro: percussão / acorde
    b = 0.0
    primeiro = m["secoes"][0]["acordes"][0][0]
    for k in range(int(m["intro"])):
        acomp(fx, rel, estilo, b + k, compasso, primeiro, k % compasso, intro=True)
    b = m["intro"]

    for sec in m["secoes"]:
        inst = sec["inst"]
        transp = sec.get("transp", 0)
        gan = sec.get("ganho", 1.0)
        # melodia
        pos = b
        for nota, d in expandir(sec["melodia"], transp):
            if nota is not None:
                t0, t1 = rel.seg(pos), rel.seg(pos + d)
                fx.put(INSTR[inst](hz(nota), (t1 - t0) * 0.95, 1.0), t0, 0.8 * gan)
                if sec.get("chart", True):
                    notas_chart.append((t0, (t1 - t0), d))
            pos += d
        # acompanhamento
        pos = b
        for nome, d in sec["acordes"]:
            for k in range(int(round(d * 2))):  # meias batidas
                bb = pos + k / 2
                if abs(bb - round(bb)) < 1e-6:
                    acomp(fx, rel, estilo, bb, compasso, nome, int(round(bb - b)) % compasso)
            fx.put(pad([hz(x) for x in acorde(nome, 4)], rel.seg(pos + d) - rel.seg(pos)), rel.seg(pos), 1.0 * sec.get("pad", 1.0), 0.2)
            pos += d
        b += sec["batidas"]

    # final: acorde longo
    ult = m["secoes"][-1]["acordes"][-1][0]
    t = rel.seg(b)
    for x in acorde(ult, 3):
        fx.put(piano(hz(x), 2.5, 0.8), t, 0.35)
    fx.put(baixo(hz(acorde(ult, 2)[0]), 2.0), t, 0.7)
    fx.put(bumbo(0.9), t, 0.6)
    fim = t + 3.0

    L, R = fx.L[: int(fim * SR)], fx.R[: int(fim * SR)]
    # reverb simples (ecos curtos) para dar ar
    for atraso, g in ((0.031, 0.22), (0.047, 0.18), (0.071, 0.14), (0.113, 0.1)):
        d = int(atraso * SR)
        L[d:] += R[:-d] * g
        R[d:] += L[:-d] * g
    pico = max(np.abs(L).max(), np.abs(R).max())
    L, R = np.tanh(L / pico * 1.4) * 0.9, np.tanh(R / pico * 1.4) * 0.9
    fade = int(0.05 * SR)
    L[-fade:] *= np.linspace(1, 0, fade)
    R[-fade:] *= np.linspace(1, 0, fade)
    return L, R, notas_chart, rel, fim


def acomp(fx, rel, estilo, b, compasso, nome, tempo_no_compasso, intro=False):
    t = rel.seg(b)
    meia = rel.seg(b + 0.5) - t
    raiz = acorde(nome, 2)[0]
    notas = acorde(nome, 3)
    if estilo == "ciranda":  # zabumba no tempo, triângulo nas colcheias, baixo alternado
        fx.put(bumbo(1.0 if tempo_no_compasso == 0 else 0.6), t, 0.55)
        fx.put(triangulo(0.6), t, 0.35, 0.4)
        fx.put(triangulo(0.9, aberto=True), t + meia, 0.3, 0.4)
        if not intro:
            fx.put(baixo(hz(raiz if tempo_no_compasso == 0 else raiz + 7)), t, 0.5)
    elif estilo == "valsa":  # baixo no 1, acorde no 2 e 3
        if tempo_no_compasso == 0:
            if not intro:
                fx.put(baixo(hz(raiz)), t, 0.6)
            fx.put(bumbo(0.5), t, 0.3)
        else:
            for x in notas:
                fx.put(pizz(hz(x + 12), 0.3, 0.5), t, 0.18, -0.3)
            fx.put(triangulo(0.3), t, 0.15, 0.4)
    elif estilo == "marcha":  # baixo 1 e 3, acorde 2 e 4, chimbal nas colcheias
        forte = tempo_no_compasso % 2 == 0
        if forte:
            fx.put(bumbo(0.9), t, 0.5)
            if not intro:
                fx.put(baixo(hz(raiz if tempo_no_compasso == 0 else raiz + 7)), t, 0.55)
        else:
            fx.put(caixa(0.7), t, 0.25, -0.1)
            if not intro:
                for x in notas:
                    fx.put(piano(hz(x + 12), meia, 0.5), t, 0.16, -0.2)
        fx.put(triangulo(0.4), t + meia, 0.18, 0.4)
    elif estilo == "sino":  # guizos nas colcheias + marcha leve
        fx.put(guizos(0.8), t, 0.25, 0.5)
        fx.put(guizos(0.6), t + meia, 0.2, 0.5)
        if tempo_no_compasso % 2 == 0:
            fx.put(bumbo(0.8), t, 0.45)
            if not intro:
                fx.put(baixo(hz(raiz if tempo_no_compasso == 0 else raiz + 7)), t, 0.55)
        else:
            fx.put(caixa(0.5), t, 0.2)
            if not intro:
                for x in notas:
                    fx.put(piano(hz(x + 12), meia, 0.45), t, 0.14, -0.2)
    elif estilo == "caixinha":  # ninar: baixo suave e arpejo
        if not intro:
            if tempo_no_compasso == 0:
                fx.put(baixo(hz(raiz), 1.0, 0.6), t, 0.45)
            fx.put(caixinha(hz(notas[tempo_no_compasso % len(notas)] + 12), 0.5, 0.5), t + meia, 0.12, -0.4)
        fx.put(triangulo(0.25), t, 0.1, 0.4)
    elif estilo == "grieg":  # pizzicato grave em todos os tempos, tímpano no 1
        fx.put(pizz(hz(raiz + (0 if tempo_no_compasso % 2 == 0 else 7)), 0.3, 0.9), t, 0.5)
        if tempo_no_compasso == 0:
            fx.put(tímpano(hz(raiz), 0.8), t, 0.45)
        if not intro and tempo_no_compasso in (1, 3):
            for x in notas:
                fx.put(pizz(hz(x + 12), 0.3, 0.5), t, 0.15, -0.3)


INSTR = {"piano": piano, "sanfona": sanfona, "caixinha": caixinha, "cordas": cordas, "palheta": palheta}

# --------------------------------------------------------------- músicas
CIRANDA_L = [
    [("D4", .5), ("G4", .5), ("G4", .5), ("B4", .5), ("B4", .5), ("D5", .5), ("D5", 1)],
    [("C5", .5), ("B4", .5), ("A4", .5), ("D5", .5), ("B4", .5), ("A4", .5), ("G4", 1)],
    [("B4", .5), ("D5", .5), ("C5", .5), ("B4", .5), ("A4", .5), ("F#4", .5), ("D4", 1)],
    [("C5", .5), ("A4", .5), ("B4", .5), ("G4", .5), ("A4", .5), ("F#4", .5), ("G4", 1)],
]
CIRANDA_A = [("G", 4), ("C", 1), ("D", 1), ("G", 2), ("G", 1), ("C", 1), ("D", 2), ("C", 1), ("G", 1), ("D", 1), ("G", 1)]
CIRANDA_M = sum(CIRANDA_L, [])

ESTRELA_A = [("C4", 1), ("C4", 1), ("G4", 1), ("G4", 1), ("A4", 1), ("A4", 1), ("G4", 2),
             ("F4", 1), ("F4", 1), ("E4", 1), ("E4", 1), ("D4", 1), ("D4", 1), ("C4", 2)]
ESTRELA_B = [("G4", 1), ("G4", 1), ("F4", 1), ("F4", 1), ("E4", 1), ("E4", 1), ("D4", 2)] * 2
ESTRELA_M = ESTRELA_A + ESTRELA_B + ESTRELA_A
ESTRELA_AC_A = [("C", 2), ("F", 1), ("C", 1), ("F", 2), ("C", 2), ("F", 2), ("C", 2), ("G", 2), ("C", 2)]
ESTRELA_AC_B = [("C", 2), ("F", 2), ("C", 2), ("G", 2)] * 2
ESTRELA_AC = ESTRELA_AC_A + ESTRELA_AC_B + ESTRELA_AC_A

SINO_M = [
    ("E4", 1), ("E4", 1), ("E4", 2), ("E4", 1), ("E4", 1), ("E4", 2), ("E4", 1), ("G4", 1), ("C4", 1.5), ("D4", .5), ("E4", 4),
    ("F4", 1), ("F4", 1), ("F4", 1.5), ("F4", .5), ("F4", 1), ("E4", 1), ("E4", 1), ("E4", .5), ("E4", .5),
    ("E4", 1), ("D4", 1), ("D4", 1), ("E4", 1), ("D4", 2), ("G4", 2),
    ("E4", 1), ("E4", 1), ("E4", 2), ("E4", 1), ("E4", 1), ("E4", 2), ("E4", 1), ("G4", 1), ("C4", 1.5), ("D4", .5), ("E4", 4),
    ("F4", 1), ("F4", 1), ("F4", 1.5), ("F4", .5), ("F4", 1), ("E4", 1), ("E4", 1), ("E4", .5), ("E4", .5),
    ("G4", 1), ("G4", 1), ("F4", 1), ("D4", 1), ("C4", 4),
]
SINO_AC = [("C", 16), ("F", 4), ("C", 4), ("D7", 4), ("G7", 4), ("C", 16), ("F", 4), ("C", 4), ("G7", 4), ("C", 4)]

ODE_A = [("E4", 1), ("E4", 1), ("F4", 1), ("G4", 1), ("G4", 1), ("F4", 1), ("E4", 1), ("D4", 1),
         ("C4", 1), ("C4", 1), ("D4", 1), ("E4", 1)]
ODE_M = (ODE_A + [("E4", 1.5), ("D4", .5), ("D4", 2)]
         + ODE_A + [("D4", 1.5), ("C4", .5), ("C4", 2)]
         + [("D4", 1), ("D4", 1), ("E4", 1), ("C4", 1), ("D4", 1), ("E4", .5), ("F4", .5), ("E4", 1), ("C4", 1),
            ("D4", 1), ("E4", .5), ("F4", .5), ("E4", 1), ("D4", 1), ("C4", 1), ("D4", 1), ("G3", 2)]
         + ODE_A + [("D4", 1.5), ("C4", .5), ("C4", 2)])
ODE_AC = ([("C", 4), ("G", 4), ("C", 4), ("G", 4)] + [("C", 4), ("G", 4), ("C", 4), ("G", 2), ("C", 2)]
          + [("G", 2), ("C", 2), ("G", 2), ("C", 2), ("G", 2), ("C", 2), ("Am", 2), ("D", 2)]
          + [("C", 4), ("G", 4), ("C", 4), ("G", 2), ("C", 2)])


def transpor_ac(ac, semitons):
    nomes = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
    saida = []
    for nome, d in ac:
        i = 2 if len(nome) > 1 and nome[1] == "#" else 1
        r = (nomes.index(nome[:i]) + semitons) % 12
        saida.append((nomes[r] + nome[i:], d))
    return saida


MINUETO_M = (
    [("D5", 1), ("G4", .5), ("A4", .5), ("B4", .5), ("C5", .5), ("D5", 1), ("G4", 1), ("G4", 1),
     ("E5", 1), ("C5", .5), ("D5", .5), ("E5", .5), ("F#5", .5), ("G5", 1), ("G4", 1), ("G4", 1),
     ("C5", 1), ("D5", .5), ("C5", .5), ("B4", .5), ("A4", .5), ("B4", 1), ("C5", .5), ("B4", .5), ("A4", .5), ("G4", .5),
     ("F#4", 1), ("G4", .5), ("A4", .5), ("B4", .5), ("G4", .5), ("A4", 3)]
    + [("D5", 1), ("G4", .5), ("A4", .5), ("B4", .5), ("C5", .5), ("D5", 1), ("G4", 1), ("G4", 1),
       ("E5", 1), ("C5", .5), ("D5", .5), ("E5", .5), ("F#5", .5), ("G5", 1), ("G4", 1), ("G4", 1),
       ("C5", 1), ("D5", .5), ("C5", .5), ("B4", .5), ("A4", .5), ("B4", 1), ("C5", .5), ("B4", .5), ("A4", .5), ("G4", .5),
       ("A4", 1), ("B4", .5), ("A4", .5), ("G4", .5), ("F#4", .5), ("G4", 3)]
)
MINUETO_AC = [("G", 3), ("G", 3), ("C", 3), ("G", 3), ("C", 3), ("G", 3), ("D", 3), ("D", 3),
              ("G", 3), ("G", 3), ("C", 3), ("G", 3), ("C", 3), ("G", 3), ("D", 3), ("G", 3)]

REI_P1 = [("B3", .5), ("C#4", .5), ("D4", .5), ("E4", .5), ("F#4", .5), ("D4", .5), ("F#4", 1),
          ("F4", .5), ("C#4", .5), ("F4", 1), ("E4", .5), ("C4", .5), ("E4", 1),
          ("B3", .5), ("C#4", .5), ("D4", .5), ("E4", .5), ("F#4", .5), ("D4", .5), ("F#4", .5), ("B4", .5),
          ("A4", .5), ("F#4", .5), ("D4", .5), ("F#4", .5), ("A4", 2)]
REI_P2 = [("F#4", .5), ("G#4", .5), ("A4", .5), ("B4", .5), ("C#5", .5), ("A4", .5), ("C#5", 1),
          ("C5", .5), ("G#4", .5), ("C5", 1), ("B4", .5), ("G4", .5), ("B4", 1),
          ("F#4", .5), ("G#4", .5), ("A4", .5), ("B4", .5), ("C#5", .5), ("A4", .5), ("C#5", .5), ("F#5", .5),
          ("E5", .5), ("C#5", .5), ("A4", .5), ("C#5", .5), ("E5", 2)]
REI_AC1 = [("Bm", 4), ("F#", 4), ("Bm", 4), ("D", 4)]
REI_AC2 = [("F#m", 4), ("C#", 4), ("F#m", 4), ("A", 4)]


def sec(melodia, acordes, inst, **kw):
    bat = sum(d for _, d in melodia)
    assert abs(bat - sum(d for _, d in acordes)) < 1e-6, (inst, bat, sum(d for _, d in acordes))
    return dict(melodia=melodia, acordes=acordes, inst=inst, batidas=bat, **kw)


MUSICAS = [
    dict(id="pd-01-ciranda-cirandinha", titulo="Ciranda, Cirandinha", artista="Folclore brasileiro",
         ano=None, cor="#e0a028", estilo="ciranda", compasso=2, intro=4, final=0, tempo=[(0, 92)], dificuldade=1,
         secoes=[sec(CIRANDA_M, CIRANDA_A, "sanfona"), sec(CIRANDA_M, CIRANDA_A, "sanfona"),
                 sec(CIRANDA_M, CIRANDA_A, "piano", transp=12, ganho=0.8),
                 sec(CIRANDA_M, CIRANDA_A, "sanfona"), sec(CIRANDA_M, CIRANDA_A, "sanfona")]),
    dict(id="pd-02-brilha-brilha-estrelinha", titulo="Brilha, Brilha, Estrelinha", artista="Melodia tradicional (séc. XVIII)",
         ano=1761, cor="#5b7fd6", estilo="caixinha", compasso=4, intro=4, final=0, tempo=[(0, 84)], dificuldade=1,
         secoes=[sec(ESTRELA_M, ESTRELA_AC, "caixinha", transp=12), sec(ESTRELA_M, ESTRELA_AC, "piano", transp=12, ganho=0.9)]),
    dict(id="pd-03-bate-o-sino", titulo="Bate o Sino (Jingle Bells)", artista="James Lord Pierpont",
         ano=1857, cor="#c0392b", estilo="sino", compasso=4, intro=4, final=0, tempo=[(0, 100)], dificuldade=2,
         secoes=[sec(SINO_M, SINO_AC, "piano", transp=12), sec(SINO_M, SINO_AC, "sanfona", transp=12)]),
    dict(id="pd-04-ode-a-alegria", titulo="Ode à Alegria", artista="Ludwig van Beethoven",
         ano=1824, cor="#2e8b57", estilo="marcha", compasso=4, intro=4, final=0, tempo=[(0, 96)], dificuldade=2,
         secoes=[sec(ODE_M, transpor_ac(ODE_AC, 2), "cordas", transp=14),
                 sec(ODE_M, transpor_ac(ODE_AC, 2), "piano", transp=14)]),
    dict(id="pd-05-minueto-em-sol", titulo="Minueto em Sol", artista="Christian Petzold",
         ano=1725, cor="#8e5bd6", estilo="valsa", compasso=3, intro=3, final=0, tempo=[(0, 108)], dificuldade=3,
         secoes=[sec(MINUETO_M, MINUETO_AC, "piano"), sec(MINUETO_M, MINUETO_AC, "cordas", ganho=0.9)]),
    dict(id="pd-06-na-gruta-do-rei-da-montanha", titulo="Na Gruta do Rei da Montanha", artista="Edvard Grieg",
         ano=1875, cor="#7a3b2e", estilo="grieg", compasso=4, intro=4, final=0,
         tempo=[(0, 84), (36, 92), (68, 102), (100, 112)], dificuldade=4,
         secoes=[sec(REI_P1, REI_AC1, "palheta", transp=-12), sec(REI_P2, REI_AC2, "palheta", transp=-12),
                 sec(REI_P1, REI_AC1, "cordas"), sec(REI_P2, REI_AC2, "cordas"),
                 sec(REI_P1, REI_AC1, "cordas", ganho=1.1), sec(REI_P2, REI_AC2, "cordas", ganho=1.1),
                 sec(REI_P1, REI_AC1, "sanfona", transp=12, ganho=0.9), sec(REI_P2, REI_AC2, "sanfona", transp=12, ganho=0.9)]),
]


# ----------------------------------------------------------------- saída
def salvar_ogg(L, R, destino):
    pcm = (np.stack([L, R], 1) * 32767).astype(np.int16)
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
        caminho = tmp.name
    with wave.open(caminho, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", caminho, "-c:a", "libvorbis", "-q:a", "4", destino], check=True)
    os.unlink(caminho)


def capa(m, destino):
    W = 600
    img = Image.new("RGB", (W, W), "#1d1a24")
    d = ImageDraw.Draw(img)
    cor = tuple(int(m["cor"][i:i + 2], 16) for i in (1, 3, 5))
    cores = [cor, (240, 232, 214), tuple(int(c * 0.55) for c in cor), (214, 160, 60), (240, 232, 214)]
    y = 0
    k = 0
    while y < W:  # faixas de tapete de retalho
        h = int(rng.integers(10, 34))
        d.rectangle([0, y, W, y + h], fill=cores[k % len(cores)])
        for x in range(0, W, 8):  # textura da trama
            d.line([x, y, x, y + h], fill=tuple(max(0, c - 18) for c in cores[k % len(cores)]), width=1)
        y += h
        k += 1
    d.rectangle([40, 360, W - 40, W - 40], fill=(29, 26, 36))
    try:
        f1 = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 40)
        f2 = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 24)
    except OSError:
        f1 = f2 = ImageFont.load_default()
    titulo = m["titulo"]
    linhas, atual = [], ""
    for palavra in titulo.split():
        teste = (atual + " " + palavra).strip()
        if d.textlength(teste, font=f1) > W - 120 and atual:
            linhas.append(atual)
            atual = palavra
        else:
            atual = teste
    linhas.append(atual)
    yy = 380
    for ln in linhas[:3]:
        d.text((60, yy), ln, font=f1, fill=(255, 255, 255))
        yy += 48
    d.text((60, W - 90), m["artista"], font=f2, fill=cor)
    img.save(destino, quality=86)


def main():
    manifest_path = os.path.join(TRACKS, "manifest.json")
    with open(manifest_path, encoding="utf-8") as fh:
        manifest = json.load(fh)
    outras = [t for t in manifest["tracks"] if not str(t.get("id", "")).startswith("pd-")]
    novas = []
    for m in MUSICAS:
        pasta = os.path.join(TRACKS, m["id"])
        os.makedirs(pasta, exist_ok=True)
        L, R, notas, rel, fim = renderizar(m)
        salvar_ogg(L, R, os.path.join(pasta, "musica.ogg"))
        capa(m, os.path.join(pasta, "capa.jpg"))
        bpm0 = m["tempo"][0][1]
        chart_notes = []
        for (t0, dur_s, batidas) in notas:
            dur_ms = round(dur_s * 1000 * 0.85) if batidas >= 1.5 else 0
            chart_notes.append({"time": round(t0 * 1000), "lane": 0, "duration": dur_ms})
        for i, n in enumerate(chart_notes):
            n["lane"] = [0, 1, 2, 1][i % 4]
        inicio_sec2 = rel.seg(m["intro"] + m["secoes"][0]["batidas"])
        chart = {
            "version": 1, "id": m["id"], "bpm": bpm0, "offsetMs": 0, "endTimeMs": None,
            "previewStart": round(inicio_sec2, 2), "previewDuration": 14.0,
            "tempoChanges": [{"timeMs": round(rel.seg(b) * 1000), "bpm": bpm} for b, bpm in m["tempo"]],
            "powerPhrases": [], "notes": chart_notes,
            "overrides": {"iniciante": None, "artesao": None, "mestre": None},
        }
        with open(os.path.join(pasta, "chart.json"), "w", encoding="utf-8") as fh:
            json.dump(chart, fh, ensure_ascii=False, indent=1)
        novas.append({
            "id": m["id"], "title": m["titulo"], "artist": m["artista"],
            "album": "Arranjo Raízes do Tear (domínio público)", "year": m["ano"],
            "bpm": bpm0, "durationSec": round(fim), "difficultyRating": m["dificuldade"],
            "accentColor": m["cor"],
            "audio": f"assets/tracks/{m['id']}/musica.ogg",
            "cover": f"assets/tracks/{m['id']}/capa.jpg",
            "chart": f"assets/tracks/{m['id']}/chart.json",
            "previewStart": chart["previewStart"], "previewDuration": 14.0,
            "license": "Melodia em domínio público; arranjo e gravação do projeto Raízes do Tear",
        })
        print(f"{m['id']}: {fim:.0f} s, {len(chart_notes)} notas")
    manifest["tracks"] = novas + outras
    with open(manifest_path, "w", encoding="utf-8") as fh:
        json.dump(manifest, fh, ensure_ascii=False, indent=2)
        fh.write("\n")


if __name__ == "__main__":
    main()
