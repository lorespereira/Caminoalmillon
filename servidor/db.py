"""La única fila donde vive todo.

Se usa el mismo proyecto de Supabase que la clínica, con tabla aparte. Diego
lo eligió así para no tener que crear otra cuenta; queda anotado que sus
finanzas personales comparten base con los datos de pacientes, por si algún
día otra persona administra la clínica.
"""

import os
from datetime import datetime, timezone
from typing import Optional

from dotenv import load_dotenv
from supabase import Client, create_client

load_dotenv()

FILA = "diego"          # un solo usuario, una sola fila
TABLA = "camino_estado"

_cliente: Optional[Client] = None


def _db() -> Client:
    global _cliente
    if _cliente is None:
        _cliente = create_client(os.environ["SUPABASE_URL"], os.environ["SUPABASE_KEY"])
    return _cliente


def leer() -> dict:
    r = _db().table(TABLA).select("estado, version").eq("id", FILA).execute()
    if not r.data:
        # Primera vez: la fila todavía no existe. Se devuelve vacío en vez de
        # reventar, y la crea el primer guardado.
        return {"estado": {}, "version": 0}
    f = r.data[0]
    return {"estado": f.get("estado") or {}, "version": f.get("version") or 0}


def guardar(estado: dict) -> int:
    """Escribe el estado y devuelve la versión nueva."""
    nueva = leer()["version"] + 1
    _db().table(TABLA).upsert({
        "id": FILA,
        "estado": estado,
        "version": nueva,
        # La hora se manda armada desde acá: por la API REST un "now()" se
        # guardaría como el texto "now()" y la columna lo rechaza.
        "actualizado": datetime.now(timezone.utc).isoformat(),
    }).execute()
    return nueva


# ── las fotos del tablero ────────────────────────────────────────────────
#
# Van en la MISMA tabla pero en filas propias, con el id "foto:<hex>". No se
# creó una tabla aparte a propósito: Supabase solo acepta DDL desde su panel,
# y eso obligaría a Diego a ir a pegar SQL a mano cada vez que yo cambie algo
# del esquema. Acá no hace falta tocar nada.
#
# Lo que importa es que NO viajan dentro del estado: ese objeto entero se
# manda en cada guardado, y con diecisiete fotos dentro marcar un vaso de
# agua mandaría ochocientos kilobytes. Cada foto se pide una vez por su id y
# el navegador la cachea para siempre, porque un id no se reutiliza.

def guardar_foto(id_: str, mime: str, datos: str) -> None:
    _db().table(TABLA).upsert({
        "id": "foto:" + id_,
        "estado": {"mime": mime, "datos": datos},
        "version": 1,
        "actualizado": datetime.now(timezone.utc).isoformat(),
    }).execute()


def leer_foto(id_: str) -> Optional[dict]:
    r = _db().table(TABLA).select("estado").eq("id", "foto:" + id_).execute()
    if not r.data:
        return None
    e = r.data[0].get("estado") or {}
    return e if e.get("datos") else None


def borrar_foto(id_: str) -> None:
    _db().table(TABLA).delete().eq("id", "foto:" + id_).execute()


def ids_fotos() -> list:
    """Los ids de todas las fotos guardadas, sin traerse los datos.

    Solo la columna "id": traer el estado de cada fila sería traerse las
    fotos enteras en base64 para contarlas.
    """
    r = _db().table(TABLA).select("id").like("id", "foto:%").execute()
    return [f["id"][5:] for f in (r.data or [])]
