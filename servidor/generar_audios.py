"""Genera los audios de una tanda de guiones con ElevenLabs y los deja listos.

Uso:
    python generar_audios.py --voces                 lista las voces de la cuenta
    python generar_audios.py --tanda 6 --voz <id>    genera los diez audios
    python generar_audios.py --tanda 6 --voz <id> --solo 37,38

Hace tres cosas, en este orden:

  1. Pide el audio a ElevenLabs con el texto hablado del guion.
  2. Lo NIVELA a -16 LUFS con ffmpeg. Este paso no es opcional: ElevenLabs
     entrega a unos -27 dB y los videos terminados de Diego están entre -16
     y -18, así que sin nivelar la voz sale muy baja. Subir ganancia a secas
     satura porque el pico ya viene en -5; loudnorm lo resuelve sin tocar la
     duración.
  3. Informa la duración real de cada uno, para cotejarla con la estimada.

Lo que NO hace: cotejar palabra por palabra contra el guion. Eso pedía
whisper, y en esta Mac no hay un Python donde torch instale. La trampa
histórica —dos numerales pegados que ElevenLabs lee como un solo número—
está evitada en origen: en la tanda 6 todas las cifras van escritas en
letras.
"""

import argparse
import os
import re
import subprocess
import sys
import urllib.request
from pathlib import Path

from dotenv import load_dotenv

AQUI = Path(__file__).parent
load_dotenv(AQUI / ".env")

API = os.environ.get("ELEVENLABS_API_KEY", "")
GUIONES = Path.home() / "Desktop" / "💸 Mes Cero" / "2 · Guiones"
AUDIOS = Path.home() / "Desktop" / "💸 Mes Cero" / "3 · Audios"


def _pedir(url: str, datos: bytes = None, metodo: str = "GET") -> bytes:
    if not API:
        sys.exit("Falta ELEVENLABS_API_KEY en servidor/.env")
    r = urllib.request.Request(url, data=datos, method=metodo,
                               headers={"xi-api-key": API,
                                        "Content-Type": "application/json",
                                        "Accept": "*/*"})
    with urllib.request.urlopen(r, timeout=180) as resp:
        return resp.read()


def listar_voces() -> int:
    import json
    d = json.loads(_pedir("https://api.elevenlabs.io/v1/voices"))
    for v in d.get("voices", []):
        etiquetas = ", ".join(f"{k}={x}" for k, x in (v.get("labels") or {}).items())
        print(f"  {v['voice_id']}  {v['name']:22} {etiquetas}")
    return 0


def leer_guiones(tanda: str) -> list:
    """Saca de cada bloque el número, el nombre de archivo y lo HABLADO.

    Lo hablado es lo que va entre la línea de ═ que cierra la cabecera y el
    COMENTARIO FIJADO. Las flechas de destino ('→ apunta a:') viven en la
    cabecera a propósito, para que nunca entren al audio por accidente.
    """
    arch = GUIONES / f"PEGAR EN ELEVENLABS - tanda {tanda}.txt"
    if not arch.exists():
        sys.exit(f"No está {arch}")
    texto = arch.read_text(encoding="utf-8")

    bloques = []
    patron = re.compile(r"^(\d+)\s*·\s*(.+?)\n(archivo:\s*(\S+).*?)$", re.M)
    for m in patron.finditer(texto):
        numero, titulo, _, archivo = m.groups()
        resto = texto[m.end():]
        # el cuerpo arranca tras la línea de ═ que cierra la cabecera
        corte = resto.find("═══")
        cuerpo = resto[corte:] if corte >= 0 else resto
        cuerpo = cuerpo.split("\n", 1)[1] if "\n" in cuerpo else cuerpo
        fin = cuerpo.find("COMENTARIO FIJADO")
        if fin >= 0:
            cuerpo = cuerpo[:fin]
        cuerpo = re.sub(r"\n{3,}", "\n\n", cuerpo).strip()
        if cuerpo:
            bloques.append({"n": int(numero), "titulo": titulo.strip(),
                            "archivo": archivo, "texto": cuerpo})
    return bloques


def generar(b: dict, voz: str, destino: Path) -> Path:
    import json
    cuerpo = json.dumps({
        "text": b["texto"],
        "model_id": "eleven_multilingual_v2",
        # Estos son los ajustes EXACTOS con los que Diego genera desde la
        # web, leídos del nombre del archivo que descarga: "pvc_s50_sim75".
        # Con 0.55 y 0.8 los audios le sonaron raros y hubo que tirarlos.
        # No cambiarlos sin volver a comparar contra uno hecho a mano.
        "voice_settings": {"stability": 0.50, "similarity_boost": 0.75,
                           "style": 0.0, "use_speaker_boost": True},
    }).encode("utf-8")
    # 44.1 kHz y no los 48 que da por defecto: así coinciden con los que
    # Diego baja de la web y con todas las tandas anteriores.
    audio = _pedir(f"https://api.elevenlabs.io/v1/text-to-speech/{voz}"
                   "?output_format=mp3_44100_128", cuerpo, "POST")
    crudo = destino / f"{b['n']}-crudo-{b['archivo']}"
    crudo.write_bytes(audio)
    return crudo


def nivelar(crudo: Path, final: Path) -> None:
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-i", str(crudo),
         "-af", "loudnorm=I=-16:TP=-1.5:LRA=11", "-ar", "44100", "-b:a", "192k", str(final)],
        check=True)
    crudo.unlink()


def duracion(p: Path) -> float:
    s = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                        "-of", "default=nw=1:nk=1", str(p)],
                       capture_output=True, text=True, check=True)
    return float(s.stdout.strip())


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--voces", action="store_true")
    ap.add_argument("--tanda", default="6")
    ap.add_argument("--voz", default="")
    ap.add_argument("--solo", default="", help="números separados por coma")
    a = ap.parse_args()

    if a.voces:
        return listar_voces()
    if not a.voz:
        sys.exit("Falta --voz. Córrelo con --voces para ver los ids.")

    bloques = leer_guiones(a.tanda)
    if a.solo:
        quiere = {int(x) for x in a.solo.split(",")}
        bloques = [b for b in bloques if b["n"] in quiere]
    if not bloques:
        sys.exit("No se encontró ningún guion.")

    destino = AUDIOS / f"tanda {a.tanda}"
    destino.mkdir(parents=True, exist_ok=True)

    letras = sum(len(b["texto"]) for b in bloques)
    print(f"  {len(bloques)} guiones · {letras:,} caracteres de cuota\n")

    for b in bloques:
        final = destino / f"{b['n']}-{b['archivo']}"
        if final.exists():
            print(f"  #{b['n']} ya estaba, se salta")
            continue
        print(f"  #{b['n']} {b['titulo'][:46]} … ", end="", flush=True)
        try:
            crudo = generar(b, a.voz, destino)
            nivelar(crudo, final)
            print(f"{duracion(final):.1f} s")
        except urllib.error.HTTPError as e:
            cuerpo = e.read().decode("utf-8", "ignore")[:200]
            print(f"\n    ✗ ElevenLabs respondió {e.code}: {cuerpo}")
            if e.code == 401:
                print("      (la llave no sirve)")
            if e.code == 429:
                print("      (se acabó la cuota de caracteres del mes)")
            return 1
    print(f"\n  Quedaron en: {destino}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
