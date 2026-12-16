"""Camino al millón · el organizador personal de Diego, con servidor.

Por qué existe este archivo: la versión anterior era un sitio estático en
GitHub Pages y guardaba todo en el navegador. Eso significaba una copia en
la Mac y otra en el iPhone, separadas, con un botón «Sincronizar» que había
que acordarse de pulsar — y las finanzas no se sincronizaban en absoluto,
así que vivían sin respaldo en un solo aparato.

Acá los datos viven en la base y los dos aparatos leen la misma fila. No hay
nada que sincronizar porque hay una sola copia. Es el mismo molde que la
intranet de la clínica, que lleva un año funcionando así sin que Diego tenga
que hacer nada.

La pantalla NO se reescribió: index.html y app.js son los mismos de antes.
Ahí está el parser de fórmulas, el cuadro de finanzas, los desgloses y las
cuotas. Lo único que cambió es de dónde salen y a dónde van los datos.
"""

import hmac
import os
import time
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, Form, HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from starlette.middleware.sessions import SessionMiddleware

import db

load_dotenv()

AQUI = Path(__file__).parent
CLAVE = os.environ.get("CLAVE", "")
SECRETO = os.environ.get("SESSION_SECRET_KEY", "")

# El número sube a mano en cada despliegue que toque app.js o el CSS. El app
# lo muestra al pie del menú: si Diego dice «veo la 25» y esperábamos la 26,
# el problema es caché y no un error nuevo. Esa pista ahorró horas.
VERSION_APP = 37

app = FastAPI(title="Camino al millón")
app.add_middleware(SessionMiddleware, secret_key=SECRETO or "solo-para-local",
                   session_cookie="camino", max_age=60 * 60 * 24 * 90,
                   same_site="lax", https_only=False)
app.mount("/estatico", StaticFiles(directory=AQUI / "estatico"), name="estatico")
plantillas = Jinja2Templates(directory=str(AQUI / "plantillas"))


# ───────────────────────── quién entra ─────────────────────────

_intentos: dict[str, list[float]] = {}


def _demasiados_intentos(ip: str) -> bool:
    """Cinco intentos por minuto y basta.

    Es un solo usuario con una sola clave: sin esto, cualquiera con la
    dirección podría probar claves toda la noche sin que nada lo frene.
    """
    ahora = time.time()
    recientes = [t for t in _intentos.get(ip, []) if ahora - t < 60]
    _intentos[ip] = recientes + [ahora]
    return len(recientes) >= 5


def _entro(request: Request) -> bool:
    return bool(request.session.get("diego"))


@app.get("/entrar", response_class=HTMLResponse)
def pantalla_entrar(request: Request):
    if _entro(request):
        return RedirectResponse("/", status_code=303)
    return plantillas.TemplateResponse("entrar.html", {"request": request, "error": None})


@app.post("/entrar", response_class=HTMLResponse)
def hacer_entrar(request: Request, clave: str = Form("")):
    ip = request.client.host if request.client else "?"
    if _demasiados_intentos(ip):
        return plantillas.TemplateResponse(
            "entrar.html",
            {"request": request, "error": "Demasiados intentos. Espera un minuto."},
            status_code=429)
    # compare_digest y no == : comparar cadenas normalmente tarda distinto
    # según cuántas letras coincidan, y eso filtra la clave de a poquito.
    if not CLAVE or not hmac.compare_digest(clave, CLAVE):
        return plantillas.TemplateResponse(
            "entrar.html", {"request": request, "error": "Clave incorrecta."},
            status_code=401)
    request.session["diego"] = True
    return RedirectResponse("/", status_code=303)


@app.get("/salir")
def salir(request: Request):
    request.session.clear()
    return RedirectResponse("/entrar", status_code=303)


# ───────────────────────── la pantalla ─────────────────────────

@app.get("/", response_class=HTMLResponse)
def inicio(request: Request):
    if not _entro(request):
        return RedirectResponse("/entrar", status_code=303)
    html = (AQUI / "plantillas" / "app.html").read_text(encoding="utf-8")
    return HTMLResponse(html.replace("{{VERSION}}", str(VERSION_APP)))


@app.get("/sw.js")
def service_worker():
    """El service worker tiene que servirse desde la raíz.

    Si saliera de /estatico/ su alcance quedaría limitado a esa carpeta y no
    podría controlar la página principal — el app dejaría de instalarse.
    """
    return FileResponse(AQUI / "estatico" / "sw.js", media_type="application/javascript")


@app.get("/manifest.webmanifest")
def manifiesto():
    return FileResponse(AQUI / "estatico" / "manifest.webmanifest",
                        media_type="application/manifest+json")


# ───────────────────────── los datos ─────────────────────────

@app.get("/api/estado")
def leer_estado(request: Request):
    if not _entro(request):
        raise HTTPException(status_code=401, detail="no autorizado")
    fila = db.leer()
    return {"ok": True, "version": fila["version"], "estado": fila["estado"]}


@app.put("/api/estado")
async def escribir_estado(request: Request):
    if not _entro(request):
        raise HTTPException(status_code=401, detail="no autorizado")
    cuerpo = await request.json()
    estado = cuerpo.get("estado")
    if not isinstance(estado, dict):
        raise HTTPException(status_code=400, detail="falta el estado")

    # Guardar vacío encima de algo lleno nunca es lo que Diego quiso: es un
    # aparato recién instalado que todavía no leyó. Se rechaza.
    actual = db.leer()
    if not estado.get("items") and not estado.get("finanzas") and actual["version"] > 0:
        raise HTTPException(status_code=409, detail="no se guarda un estado vacío")

    visto = cuerpo.get("version")
    if visto is not None and visto != actual["version"]:
        # El otro aparato guardó mientras este editaba. No se pisa: se le
        # devuelve lo bueno para que lo muestre y vuelva a intentar.
        return JSONResponse(status_code=409, content={
            "ok": False, "motivo": "desactualizado",
            "version": actual["version"], "estado": actual["estado"]})

    nueva = db.guardar(estado)
    return {"ok": True, "version": nueva}


# ──────────── lo que vive en otros lados ────────────
#
# El Apps Script es el puente a las cosas que no están en esta base: el libro
# de finanzas de Diego en Google, y las cifras en vivo de la clínica, Essenza
# y Mes Cero. Su dirección la guarda el SERVIDOR y no cada aparato, que es
# como estaba antes: así el teléfono no lleva ninguna llave encima y, si hay
# que cambiarla, se cambia en un solo sitio.

PUENTE = os.environ.get("PUENTE_URL", "")


def _pedir_al_puente(params: dict) -> dict:
    import json
    import urllib.parse
    import urllib.request

    if not PUENTE:
        raise HTTPException(status_code=503, detail="falta configurar PUENTE_URL")
    url = PUENTE + ("&" if "?" in PUENTE else "?") + urllib.parse.urlencode(params)
    try:
        # El Apps Script responde con un 302 hacia googleusercontent; urllib
        # lo sigue solo. Tarda lo suyo, de ahí los 60 segundos.
        with urllib.request.urlopen(url, timeout=60) as r:
            return json.loads(r.read().decode("utf-8"))
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"el puente no respondió: {e}")


@app.get("/api/metricas")
def api_metricas(request: Request):
    if not _entro(request):
        raise HTTPException(status_code=401, detail="no autorizado")
    return _pedir_al_puente({"que": "metricas"})


@app.get("/api/finanzas")
def api_finanzas(request: Request, anio: str = ""):
    if not _entro(request):
        raise HTTPException(status_code=401, detail="no autorizado")
    if not anio.isdigit():
        raise HTTPException(status_code=400, detail="año inválido")
    return _pedir_al_puente({"que": "finanzas", "anio": anio})


@app.get("/salud")
def salud():
    """Para el ping que lo mantiene despierto. No toca la base a propósito:
    si el ping consultara Supabase, gastaría cuota cada diez minutos."""
    return {"ok": True}
