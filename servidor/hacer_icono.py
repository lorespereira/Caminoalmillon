"""Dibuja el icono de Camino al millón: un fajo de tres billetes de S/1M.

Se dibuja con Pillow y no se convierte desde SVG porque en esta Mac no hay
ningún convertidor (rsvg, inkscape, magick) y las capturas de Chrome sin
ventana no están saliendo. Dibujar a mano es más largo de leer pero no
depende de nada que se pueda romper.

Todo se calcula sobre L (el lado en píxeles), así que el mismo código da el
de 192, el de 512 y el enmascarable sin cambiar una sola medida a mano.
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

AQUI = Path(__file__).parent
FUTURA = "/System/Library/Fonts/Supplemental/Futura.ttc"

NEGRO = (21, 22, 26, 255)
ORO = (232, 178, 92, 255)
ORO_MEDIO = (168, 127, 60, 255)
ORO_HONDO = (111, 85, 41, 255)


def _fuente(px: int) -> ImageFont.FreeTypeFont:
    # El índice 1 del .ttc es Futura Medium; el 0 es el Condensed, más flaco
    # de lo que conviene cuando el icono mide 60 píxeles en el teléfono.
    try:
        return ImageFont.truetype(FUTURA, px, index=1)
    except Exception:
        return ImageFont.truetype(FUTURA, px)


def _centrar(d: ImageDraw.ImageDraw, texto: str, f, cx: float, cy: float, color):
    izq, arr, der, aba = d.textbbox((0, 0), texto, font=f)
    d.text((cx - (der + izq) / 2, cy - (aba + arr) / 2), texto, font=f, fill=color)


def dibujar(L: int, margen: float = 0.0) -> Image.Image:
    """margen encoge el contenido hacia el centro, para el icono enmascarable:
    Android le recorta las esquinas a su gusto y hay que dejarle sitio."""
    img = Image.new("RGBA", (L, L), NEGRO)
    d = ImageDraw.Draw(img)

    e = 1 - margen            # cuánto del lado ocupa el dibujo
    cx = L / 2

    ancho = 0.90 * L * e
    alto = 0.33 * ancho       # proporción de billete: largo y fino
    x0 = cx - ancho / 2

    # De las capas de abajo solo se ve el CANTO. Dibujarlas con el mismo alto
    # que la de arriba convertía el fajo en un bloque macizo, como una placa
    # sobre un pedestal; asomando un canto fino se leen como papel.
    asoma = alto * 0.17
    pila = alto + 2 * asoma
    y0 = (L - pila) / 2       # la pila entera va centrada, no el billete solo

    # De atrás hacia adelante: más angostas y más oscuras conforme se hunden.
    # Arrancan a media altura del billete de arriba para que la parte de
    # encima quede tapada y solo sobresalga el borde inferior.
    #
    # Las dos cosas que las separan de un relieve macizo: van CORRIDAS a un
    # lado —un fajo de billetes sueltos nunca queda perfectamente alineado—
    # y llevan un filo negro que marca dónde termina cada papel. Centradas y
    # sin filo, el dibujo se leía como una placa sobre un pedestal.
    filo = max(1, int(L * 0.009))
    for color, enc, n, corre in [(ORO_HONDO, 0.12, 2, -0.045),
                                 (ORO_MEDIO, 0.06, 1, 0.035)]:
        a = ancho * (1 - enc)
        c = cx + ancho * corre
        d.rounded_rectangle([c - a / 2, y0 + alto * 0.5,
                             c + a / 2, y0 + alto + asoma * n],
                            radius=max(2, alto * 0.10), fill=color,
                            outline=NEGRO, width=filo)

    # El billete de arriba, el que lleva la cifra.
    d.rounded_rectangle([x0, y0, x0 + ancho, y0 + alto],
                        radius=max(2, alto * 0.10), fill=ORO)

    # Marco interior. Es lo que hace que se lea "billete" y no "rectángulo":
    # sin él, el dibujo parecía una cámara de fotos.
    ins = alto * 0.13
    d.rounded_rectangle([x0 + ins, y0 + ins, x0 + ancho - ins, y0 + alto - ins],
                        radius=max(1, alto * 0.05), outline=NEGRO,
                        width=max(1, int(L * 0.005)))

    _centrar(d, "S/1M", _fuente(int(alto * 0.50)), cx, y0 + alto * 0.5, NEGRO)

    # La denominación chiquita en las dos esquinas opuestas: a tamaño de
    # teléfono no se lee, pero aporta la textura que termina de venderlo
    # como billete y no como un rectángulo con letras.
    if L >= 180:
        f = _fuente(max(7, int(alto * 0.15)))
        d.text((x0 + ins * 1.9, y0 + ins * 1.7), "1M", font=f, fill=NEGRO)
        iz, ar, de, ab = d.textbbox((0, 0), "1M", font=f)
        d.text((x0 + ancho - ins * 1.9 - (de - iz), y0 + alto - ins * 1.7 - (ab - ar)),
               "1M", font=f, fill=NEGRO)
    return img


def recortar_esquinas(img: Image.Image) -> Image.Image:
    """Esquinas redondeadas para el icono de la pestaña y el de iOS."""
    L = img.size[0]
    mascara = Image.new("L", (L, L), 0)
    ImageDraw.Draw(mascara).rounded_rectangle([0, 0, L - 1, L - 1],
                                              radius=int(L * 0.22), fill=255)
    fuera = Image.new("RGBA", (L, L), (0, 0, 0, 0))
    fuera.paste(img, (0, 0), mascara)
    return fuera


if __name__ == "__main__":
    salida = AQUI / "estatico"
    # iOS redondea él mismo el apple-touch-icon, así que ese va cuadrado:
    # si se entrega ya redondeado, el sistema recorta dos veces y queda feo.
    dibujar(192).save(salida / "icon-192.png")
    dibujar(512).save(salida / "icon-512.png")
    # El enmascarable deja 20% de aire porque Android recorta a su antojo.
    dibujar(512, margen=0.20).save(salida / "icon-512-maskable.png")
    recortar_esquinas(dibujar(64)).save(salida / "favicon-64.png")
    for f in sorted(salida.glob("icon-*.png")) + [salida / "favicon-64.png"]:
        print(f"  ✓ {f.name}  {f.stat().st_size:,} bytes")
