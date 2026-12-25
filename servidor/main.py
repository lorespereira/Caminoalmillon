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
from fastapi.responses import (FileResponse, HTMLResponse, JSONResponse,
                               RedirectResponse, Response)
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
VERSION_APP = 75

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


# ──────────────── las fotos del tablero ────────────────
#
# Viven fuera del estado para que no viajen en cada guardado (esquema.sql lo
# explica). Entran por dos puertas: la del teléfono, que manda la imagen ya
# encogida, y la del enlace, donde el servidor la descarga y la encoge él.

import base64
import secrets as _secrets


# El iPhone guarda las fotos en HEIC, que Pillow sola no sabe abrir. Sin esto
# una foto del teléfono entraba por el "except" de abajo y se guardaba cruda
# pero etiquetada como JPEG: subía bien, no daba error, y en el tablero salía
# el recuadro roto. Peor que fallar.
try:
    from pillow_heif import register_heif_opener
    register_heif_opener()
    HEIC = True
except Exception:          # si la rueda no instaló, el resto sigue funcionando
    HEIC = False


# Las primeras letras del archivo dicen qué es de verdad. El navegador manda
# el tipo que le da la gana y el servidor no debería creerle.
_FIRMAS = (
    (b"\xff\xd8\xff", "image/jpeg"),
    (b"\x89PNG\r\n\x1a\n", "image/png"),
    (b"GIF87a", "image/gif"),
    (b"GIF89a", "image/gif"),
)


def _tipo_real(crudo: bytes) -> str:
    for firma, mime in _FIRMAS:
        if crudo.startswith(firma):
            return mime
    if crudo[:4] == b"RIFF" and crudo[8:12] == b"WEBP":
        return "image/webp"
    if crudo[4:12] in (b"ftypheic", b"ftypheix", b"ftyphevc", b"ftypmif1", b"ftypmsf1"):
        return "image/heic"
    return ""


def _encoger(crudo: bytes, lado: int = 760) -> tuple:
    """Devuelve (bytes, mime), siempre JPEG cuando se puede abrir.

    Si no se puede, NO se inventa el tipo: se devuelve el que digan los
    primeros bytes del archivo, y si no se reconoce ninguno se avisa. Antes
    acá se devolvía todo como "image/jpeg" pasara lo que pasara, y un HEIC
    terminaba guardado como un JPEG que no era: el navegador no lo pintaba y
    no había forma de saber por qué."""
    try:
        import io
        from PIL import Image
        img = Image.open(io.BytesIO(crudo))
        img = img.convert("RGB")
        r = min(1.0, lado / max(img.width, img.height))
        if r < 1.0:
            img = img.resize((int(img.width * r), int(img.height * r)), Image.LANCZOS)
        sal = io.BytesIO()
        img.save(sal, "JPEG", quality=78, optimize=True)
        return sal.getvalue(), "image/jpeg"
    except Exception:
        mime = _tipo_real(crudo)
        if mime == "image/heic" and not HEIC:
            raise HTTPException(
                status_code=400,
                detail="es una foto HEIC del iPhone y el servidor no pudo abrirla; "
                       "mándala como JPG o avísame")
        if not mime:
            raise HTTPException(status_code=400, detail="eso no parece una imagen")
        return crudo, mime


@app.post("/api/foto")
async def subir_foto(request: Request):
    """Recibe {datos: "<base64>", mime} o {url: "..."} y devuelve su id."""
    if not _entro(request):
        raise HTTPException(status_code=401, detail="no autorizado")
    cuerpo = await request.json()
    url = (cuerpo.get("url") or "").strip()

    if url:
        if not url.startswith(("http://", "https://")):
            raise HTTPException(status_code=400, detail="el enlace tiene que empezar por http")
        try:
            import httpx
            async with httpx.AsyncClient(follow_redirects=True, timeout=25) as c:
                r = await c.get(url, headers={"User-Agent": "Mozilla/5.0 CaminoAlMillon"})
            r.raise_for_status()
        except Exception as e:
            raise HTTPException(status_code=400, detail=f"no se pudo traer la imagen: {e}")
        if not r.headers.get("content-type", "").startswith("image/"):
            raise HTTPException(status_code=400, detail="ese enlace no es una imagen")
        crudo = r.content
    else:
        datos = cuerpo.get("datos") or ""
        if "," in datos[:64]:
            datos = datos.split(",", 1)[1]      # viene como data:image/jpeg;base64,…
        try:
            crudo = base64.b64decode(datos)
        except Exception:
            raise HTTPException(status_code=400, detail="imagen ilegible")

    if len(crudo) > 12 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="la imagen pesa demasiado")

    chico, mime = _encoger(crudo)
    fid = _secrets.token_hex(10)
    db.guardar_foto(fid, mime, base64.b64encode(chico).decode())
    return {"ok": True, "id": fid, "bytes": len(chico)}


@app.post("/api/fotos/limpiar")
def limpiar_fotos(request: Request):
    """Borra las fotos que ya no usa ningún deseo del tablero.

    La lista de las que SÍ se usan se arma acá, leyendo el estado de verdad,
    y no se recibe del cliente: una lista mandada desde afuera con un deseo
    de menos por un error de sincronización borraría una foto en uso, y de
    esas no hay copia en ninguna parte.
    """
    if not _entro(request):
        raise HTTPException(status_code=401, detail="no autorizado")
    estado = db.leer()["estado"] or {}
    usadas = {d.get("foto") for d in (estado.get("deseos") or []) if d.get("foto")}
    todas = db.ids_fotos()
    sueltas = [f for f in todas if f not in usadas]
    for f in sueltas:
        db.borrar_foto(f)
    return {"ok": True, "guardadas": len(todas), "en_uso": len(usadas),
            "borradas": len(sueltas), "ids": sueltas}


@app.get("/foto/{fid}")
def ver_foto(fid: str, request: Request):
    if not _entro(request):
        raise HTTPException(status_code=401, detail="no autorizado")
    f = db.leer_foto(fid)
    if not f:
        raise HTTPException(status_code=404, detail="no existe")
    # Un id no se reutiliza nunca, así que el navegador puede guardarla para
    # siempre y no volver a pedirla.
    return Response(content=base64.b64decode(f["datos"]),
                    media_type=f.get("mime") or "image/jpeg",
                    headers={"Cache-Control": "public, max-age=31536000, immutable"})


@app.get("/api/version")
def api_version(request: Request):
    """Qué versión del código sirve el servidor ahora mismo.

    Existe porque el app se queda abierto días: los datos se sincronizan
    solos, pero el JavaScript que corre es el del día que se abrió. Sin esto
    Diego ve una función nueva anunciada y en su pantalla no está, y no hay
    forma de que lo sepa."""
    return {"ok": True, "version": VERSION_APP}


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
