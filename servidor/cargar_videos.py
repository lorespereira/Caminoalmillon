"""Mete la cola de videos de Mes Cero en el estado del app.

El texto de cada uno sale de los guiones de la tanda 5
(~/Desktop/💸 Mes Cero/2 · Guiones/) y del registro de publicaciones. Se
escribe acá y no a mano en el app porque son párrafos largos con saltos de
línea y hashtags, y Diego los va a COPIAR, no a escribir.

Es idempotente: si un video ya está cargado, se deja como está — no se le
pisa el estado "hecha" a uno que ya publicó.
"""

import json
import os
import sys

from dotenv import load_dotenv
from supabase import create_client

load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env"))

HASH = "#deudas #salirdedeudas #finanzaspersonales #educacionfinanciera #finanzasperu"

VIDEOS = [
    dict(numero=32, titulo="La tarjeta que no usas te sigue cobrando",
         objetivo="VALOR", duracion="33 s", cuerpo="""Tienes una tarjeta guardada en un cajón, sin usar, con saldo cero. Crees que no te cuesta nada.

Muchas siguen cobrando membresía anual aunque no las uses. Y si esa membresía se carga y no la pagas porque ni revisas el estado de cuenta, se convierte en mora.

Mora por una tarjeta que no usaste. Y eso sí entra a tu historial.

Si tienes tarjetas dormidas, revisa si tienen membresía. Y si no la vas a usar, ciérrala formalmente y pide la constancia.

mescero.com"""),

    dict(numero=33, titulo="«Doce cuotas sin intereses» no es sin costo",
         objetivo="VIRAL", duracion="42 s", cuerpo="""Compras en doce cuotas sin intereses. Suena gratis. No lo es.

Primero: muchas veces el precio al contado es más barato. Si no preguntas el precio en efectivo, no sabes qué estás pagando de más.

Segundo, y es lo que de verdad importa: esas doce cuotas ocupan tu línea de crédito durante un año entero. Si después necesitas la tarjeta para algo urgente, ya no la tienes.

Y tercero: si un mes no llegas, se acabó el «sin intereses». Pasa a la tasa normal de la tarjeta.

Sin intereses no es sin riesgo.

Estamos en diciembre. Mándaselo a alguien antes de que firme.

mescero.com"""),

    dict(numero=34, titulo="El orden en que pagas casi nunca decide nada",
         objetivo="VALOR", duracion="33 s", cuerpo="""Todo el mundo discute si pagar primero la deuda con la tasa más alta o la más chica.

Con números reales, en un caso de tres deudas, la diferencia entre los dos métodos fue de ochenta y ocho soles. En total.

Lo que sí cambia la vida es si abandonas el plan a los tres meses. Y ahí gana el que te deja ver una deuda muerta pronto, aunque sea la chica.

La brecha solo se vuelve grande si tienes una tarjeta cara con saldo grande.

En mescero.com corres los dos con tus números y dejas de adivinar."""),

    dict(numero=35, titulo="No pagues una quita sin papel",
         objetivo="VENDE", duracion="35 s", cuerpo="""Te llaman y te ofrecen liquidar tu deuda con un descuento grande. Tienes la plata. Antes de transferir, una sola cosa.

Nunca pagues sin la carta de liquidación por escrito. Con el monto, con la fecha, y con la constancia de que la deuda queda saldada.

Si pagas sin papel, pueden seguir cobrándote el resto, y tú no tienes con qué demostrar lo que acordaron.

Pídela por correo o por la app. Si se niegan a dártela por escrito, eso ya te dijo todo lo que necesitabas saber.

Información general, no asesoría legal.

mescero.com"""),

    dict(numero=36, titulo="¿Ya prescribió tu deuda? — el recorte del 30",
         objetivo="VIRAL", duracion="34 s", cuerpo="""En el Perú una deuda común prescribe a los diez años. Si firmaste un pagaré, a los tres.

Pero el reloj no corre desde que pediste el préstamo: corre desde tu último pago. Y cualquier abono, por chico que sea, lo reinicia desde cero.

La pregunta no es cuántos años pasaron. Es qué día pagaste por última vez.

Pásaselo a quien le estén cobrando una deuda vieja.

Esto es información general, no asesoría legal.

mescero.com/prescribio""",
         hashtags="#deudas #prescripcion #salirdedeudas #educacionfinanciera #finanzasperu"),
]


def main() -> int:
    c = create_client(os.environ["SUPABASE_URL"], os.environ["SUPABASE_KEY"])
    fila = c.table("camino_estado").select("estado, version").eq("id", "diego").execute().data[0]
    est = fila["estado"]
    items = est.get("items", [])

    ya = {i.get("numero") for i in items if i.get("tipo") == "video"}
    nuevos = 0
    for v in VIDEOS:
        if v["numero"] in ya:
            continue
        items.append({
            "id": f"vid{v['numero']}",
            "proy": "mescero",
            "tipo": "video",
            "titulo": v["titulo"],
            "cuerpo": v["cuerpo"],
            "hashtags": v.get("hashtags", HASH),
            "numero": v["numero"],
            "objetivo": v["objetivo"],
            "duracion": v["duracion"],
            "orden": 100 + v["numero"],
            "estado": "pendiente",
            "fecha": "",
            "hechoEl": "",
        })
        nuevos += 1

    if not nuevos:
        print("  no había ninguno nuevo que cargar")
        return 0

    est["items"] = items
    c.table("camino_estado").upsert(
        {"id": "diego", "estado": est, "version": fila["version"] + 1}).execute()

    d = c.table("camino_estado").select("estado, version").eq("id", "diego").execute().data[0]
    vids = [i for i in d["estado"]["items"] if i.get("tipo") == "video"]
    print(f"  ✓ {nuevos} cargados · versión {d['version']} · {len(d['estado']['items'])} piezas en total")
    for v in sorted(vids, key=lambda x: x["numero"]):
        print(f"    #{v['numero']}  {v['objetivo']:5}  {v['titulo'][:46]}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
