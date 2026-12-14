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
