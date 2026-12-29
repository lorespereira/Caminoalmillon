"use strict";
/* Camino al millón · todo vive en el teléfono (localStorage) y, si hay URL
   de sincronización, también en la hoja de cálculo. Este archivo no lleva
   ni un dato real: el contenido entra por Importar. */

/* La versión sale del ?v= con el que se pidió este archivo. Se muestra al
   pie del menú: si Diego dice «veo la 14» ya sabemos que es caché y no un
   error nuevo. */
var VERSION = (function(){
  var e = document.currentScript;
  var m = e && e.src && e.src.match(/[?&]v=(\d+)/);
  return m ? m[1] : "?";
})();

var CLAVE = "camino_v2";
var CLAVE_ESCALA = "camino_escala";

/* El tamaño de letra se guarda en ESTE aparato y no en el servidor: lo que
   se lee bien en la pantalla del teléfono no es lo mismo que en la Mac. */
function escalaGuardada(){
  try { return parseFloat(localStorage.getItem(CLAVE_ESCALA)) || 1; } catch(e){ return 1; }
}
function ponerEscala(v){
  document.documentElement.style.setProperty("--escala", v);
  try { localStorage.setItem(CLAVE_ESCALA, v); } catch(e){}
}
ponerEscala(escalaGuardada());
var est = { proyectos: [], items: [], nombre: "", finanzas: {}, fijos: [],
            deseos: [], rueda: {}, habitos: [], habitosV: 0, dias: {} };
var pestana = "inicio";

var TIPOS = { meta: "Metas", pendiente: "Pendientes", texto: "Textos",
              video: "Cola de videos" };
var MESES = ["enero","febrero","marzo","abril","mayo","junio","julio",
             "agosto","septiembre","octubre","noviembre","diciembre"];
var DIAS = ["L","M","X","J","V","S","D"];
var mesVista = null, diaSel = null;

function hoyISO(){
  var d = new Date();
  return d.getFullYear() + "-" + ("0"+(d.getMonth()+1)).slice(-2) + "-" + ("0"+d.getDate()).slice(-2);
}
function conFecha(f){ return est.items.filter(function(i){ return i.fecha === f; }); }

/* ───────── datos ───────── */
function uid(p){ return (p||"i") + Date.now().toString(36) + Math.random().toString(36).slice(2,5); }
/* La verdad vive en el servidor; localStorage quedó como copia local para
   que el app abra al instante y siga sirviendo sin señal. VERSION_DATOS es
   la versión de la fila que leímos: se devuelve al guardar para que el
   servidor avise si el otro aparato escribió mientras tanto. */
var VERSION_DATOS = null;
var guardando = false, otraVezPendiente = false;

function _normalizar(d){
  return { proyectos: (d && d.proyectos) || [], items: (d && d.items) || [],
           nombre: (d && d.nombre) || "", finanzas: (d && d.finanzas) || {},
           fijos: (d && d.fijos) || [],
           /* Ojo: lo que no se nombre acá se PIERDE en cada sincronización.
              _normalizar es la lista blanca del estado, no un simple relleno. */
           deseos: (d && d.deseos) || [],
           rueda: (d && d.rueda) || {}, habitos: (d && d.habitos) || [],
           habitosV: (d && d.habitosV) || 0, dias: (d && d.dias) || {} };
}

function cargar(){
  try { var d = JSON.parse(localStorage.getItem(CLAVE) || "null");
        if (d && d.items) est = _normalizar(d); } catch(e){}
}

function guardar(){
  try { localStorage.setItem(CLAVE, JSON.stringify(est)); } catch(e){}
  subir();
}

/* Trae del servidor. Solo repinta si de verdad cambió algo: si no, cada
   vuelta al app haría parpadear la pantalla y perdería el campo que Diego
   estuviera escribiendo. */
/* ── avisar cuando el servidor tiene código nuevo ───────────────────────
 * Este app se queda abierto días enteros. Los datos se refrescan solos con
 * bajar(), pero el JavaScript que corre es el del día que se abrió: Diego
 * veía anunciada una función y en su pantalla no existía, sin forma de
 * saberlo. Se consulta junto con el estado, que ya se pide al volver a la
 * app, así que no añade ni una vuelta extra. */
var avisoVersion = false;

function revisarVersion(){
  if (avisoVersion || !window.VERSION_APP) return;
  fetch("/api/version", { credentials: "same-origin" })
    .then(function(r){ return r.json(); })
    .then(function(d){
      if (!d || !d.ok || !d.version) return;
      if (d.version <= window.VERSION_APP) return;
      avisoVersion = true;
      var b = el("button", "nuevav");
      b.type = "button";
      b.appendChild(document.createTextNode("Hay una versión nueva de la app"));
      b.appendChild(el("b", null, "Actualizar"));
      b.addEventListener("click", function(){
        /* reload(true) ya no existe en navegadores modernos; lo que de
           verdad fuerza el JS nuevo es cambiar la dirección. */
        location.href = location.pathname + "?v=" + Date.now();
      });
      document.body.appendChild(b);
    })
    .catch(function(){});
}

function bajar(silencioso){
  revisarVersion();
  return fetch("/api/estado", { credentials: "same-origin" })
    .then(function(r){
      if (r.status === 401){ location.href = "/entrar"; throw new Error("sesión"); }
      return r.json();
    })
    .then(function(d){
      if (!d || !d.ok) throw new Error("respuesta rara");
      var antes = JSON.stringify(est);
      var llega = _normalizar(d.estado);
      VERSION_DATOS = d.version;
      if (JSON.stringify(llega) !== antes){
        est = llega;
        try { localStorage.setItem(CLAVE, JSON.stringify(est)); } catch(e){}
        pintar();
        if (!silencioso) aviso("al día · " + hora());
      } else if (!silencioso){
        aviso("al día · " + hora());
      }
    })
    .catch(function(err){
      if (String(err.message) === "sesión") return;
      aviso("sin conexión · se usa lo de este aparato", true);
    });
}

function subir(){
  if (guardando){ otraVezPendiente = true; return; }
  guardando = true; aviso("guardando…");
  fetch("/api/estado", {
    method: "PUT", credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ version: VERSION_DATOS, estado: est })
  })
    .then(function(r){
      if (r.status === 401){ location.href = "/entrar"; return null; }
      return r.json().then(function(d){ return { codigo: r.status, cuerpo: d }; });
    })
    .then(function(x){
      if (!x) return;
      if (x.codigo === 409 && x.cuerpo && x.cuerpo.estado){
        /* El otro aparato guardó primero. Se queda lo del servidor: perder
           el cambio de acá es malo, pero pisar lo que el otro acaba de
           escribir es peor, y acá no hay forma de preguntarle a Diego sin
           interrumpirlo a media edición. */
        est = _normalizar(x.cuerpo.estado);
        VERSION_DATOS = x.cuerpo.version;
        try { localStorage.setItem(CLAVE, JSON.stringify(est)); } catch(e){}
        pintar();
        aviso("se actualizó desde el otro aparato", true);
        return;
      }
      if (x.codigo >= 400){
        aviso("no se pudo guardar", true);
        return;
      }
      VERSION_DATOS = x.cuerpo.version;
      aviso("guardado · " + hora());
    })
    .catch(function(){ aviso("sin conexión · se guardó solo acá", true); })
    .then(function(){
      guardando = false;
      if (otraVezPendiente){ otraVezPendiente = false; subir(); return; }
      if (limpiarPendiente){ limpiarPendiente = false; limpiarFotos(); }
    });
}

/* Las fotos del tablero no viven dentro del estado, así que borrar un deseo
   no se lleva su foto: se quedaba ocupando sitio para siempre sin que nadie
   la vea ni sepa que está. El servidor decide cuáles sobran leyendo el
   estado YA GUARDADO, por eso esto corre después de que el guardado llegue
   y nunca antes: antes, el deseo todavía existiría allá y su foto parecería
   en uso. Si falla no se avisa: es limpieza, no es el trabajo de Diego. */
var limpiarPendiente = false;
function limpiarFotos(){
  fetch("/api/fotos/limpiar", { method: "POST", credentials: "same-origin" })
    .catch(function(){});
}
function proyNombre(pid){
  var p = est.proyectos.find(function(x){ return x.id === pid; });
  return p ? p.nombre : "";
}
function deProyecto(pid, tipo){
  return est.items
    .filter(function(i){ return i.proy === pid && i.tipo === tipo; })
    .sort(function(a,b){ return (a.orden||0) - (b.orden||0); });
}
/* ── la lista detrás de cada cifra ──────────────────────────────────────
 * Se abre en diálogo y no en una pestaña nueva a propósito: esto se mira
 * de pasada desde Inicio y hay que poder cerrarlo y seguir donde estabas.
 * Las pendientes se pueden marcar desde acá mismo, que es para lo que uno
 * abre una lista de pendientes. */
function abrirLista(cual){
  var hoy = hoyISO();
  var pend = pendientesTodos();
  var datos, titulo;
  if (cual === "hoy"){
    datos = pend.filter(function(i){ return i.fecha && i.fecha <= hoy; });
    titulo = "Para hoy";
  } else if (cual === "pend"){
    /* Acá manda TU orden y no la fecha. Las dos vistas tienen trabajos
       distintos: «Para hoy» contesta qué urge, y «Pendientes» es tu lista,
       la que ordenas tú. Si esta también se reordenara sola por fecha,
       arrastrar no serviría de nada: al soltar volvería a saltar. */
    datos = pend.slice().sort(function(a, b){ return (a.orden || 0) - (b.orden || 0); });
    titulo = "Pendientes";
  } else {
    datos = est.items.filter(function(i){ return i.tipo === "pendiente" && i.estado === "hecha"; })
      .sort(function(a, b){ return (b.hechoEl || "") < (a.hechoEl || "") ? -1 : 1; });
    titulo = "Hechas";
  }
  document.getElementById("liTit").textContent = titulo;
  document.getElementById("liN").textContent =
    datos.length + (datos.length === 1 ? " cosa" : " cosas");
  var bo = document.getElementById("liOrd");
  /* Solo en «Pendientes»: en «Para hoy» manda la fecha y en «Hechas» el
     orden no significa nada. */
  bo.style.display = (cual === "pend" && datos.length > 1) ? "" : "none";
  bo.textContent = ordenandoLista ? "listo" : "ordenar";
  bo.className = ordenandoLista ? "liord puesta" : "liord";
  pintarLista(datos, cual);
  document.getElementById("dLista").showModal();
}

/* Arrastrar en la lista. Mismo criterio que el tablero: el dedo mueve la
   fila solo con el modo encendido, porque para que arrastre en vez de
   desplazar la página hay que apagar el scroll ANTES del gesto. */
var ordenandoLista = false;

function arrastrarFila(nodo, caja){
  var vivo = false, px = 0, py = 0;
  nodo.addEventListener("pointerdown", function(e){
    if (e.button != null && e.button !== 0) return;
    vivo = true; px = e.clientX; py = e.clientY;
    try { nodo.setPointerCapture(e.pointerId); } catch (err){}
    nodo.classList.add("agarrada");
    e.preventDefault();
  });
  nodo.addEventListener("pointermove", function(e){
    if (!vivo) return;
    nodo.style.transform = "translateY(" + (e.clientY - py) + "px)";
    var ns = Array.prototype.slice.call(caja.children);
    var otro = null;
    for (var i = 0; i < ns.length; i++){
      if (ns[i] === nodo) continue;
      var r = ns[i].getBoundingClientRect();
      if (e.clientY >= r.top && e.clientY <= r.bottom){ otro = ns[i]; break; }
    }
    if (!otro) return;
    if (ns.indexOf(otro) < ns.indexOf(nodo)) caja.insertBefore(nodo, otro);
    else caja.insertBefore(nodo, otro.nextSibling);
    py = e.clientY;
    nodo.style.transform = "";
  });
  function soltar(){
    if (!vivo) return;
    vivo = false;
    nodo.style.transform = "";
    nodo.classList.remove("agarrada");
    guardarOrdenLista(caja);
  }
  nodo.addEventListener("pointerup", soltar);
  nodo.addEventListener("pointercancel", soltar);
}

function guardarOrdenLista(caja){
  /* Se renumera de diez en diez para dejar sitio entre medias: así, si
     mañana algo entra por otro lado, no hay que tocar toda la lista. */
  var n = 10;
  Array.prototype.forEach.call(caja.children, function(f){
    var id = f.getAttribute("data-id");
    var it = est.items.filter(function(x){ return x.id === id; })[0];
    if (it){ it.orden = n; n += 10; }
  });
  guardar();
}

document.getElementById("liOrd").addEventListener("click", function(){
  ordenandoLista = !ordenandoLista;
  abrirLista("pend");
});

function pintarLista(datos, cual){
  var c = document.getElementById("liCuerpo");
  var hoy = hoyISO();
  c.textContent = "";
  if (!datos.length){
    c.appendChild(el("div", "livacio",
      cual === "hoy" ? "Nada con fecha de hoy. Día limpio."
      : cual === "pend" ? "No te queda nada pendiente."
      : "Todavía no has marcado ninguna."));
    return;
  }
  c.className = "licuerpo" + (ordenandoLista && cual === "pend" ? " ordenando" : "");
  datos.forEach(function(it){
    var f = el("div", "lifila" + (it.estado === "hecha" ? " ok" : ""));
    f.setAttribute("data-id", it.id);
    if (ordenandoLista && cual === "pend"){
      arrastrarFila(f, c);
      f.appendChild(el("span", "liasa", "⠿"));
      f.appendChild(el("div", "linom", it.titulo || ""));
      c.appendChild(f);
      return;
    }
    if (it.estado !== "hecha"){
      var mk = el("button", "limk");
      mk.type = "button";
      mk.title = "Marcar como hecha";
      mk.addEventListener("click", function(){
        it.estado = "hecha"; it.hechoEl = hoy;
        guardar();
        abrirLista(cual);          // se recalcula: la cifra de arriba cambió
        pintar();
      });
      f.appendChild(mk);
    } else f.appendChild(el("span", "limk hecho", "✓"));

    var mid = el("button", "limid");
    mid.type = "button";
    mid.appendChild(el("div", "linom", it.titulo || ""));
    var pie = proyNombre(it.proy);
    if (it.fecha){
      var dd = diasEntre(hoy, it.fecha);
      pie += " · " + (dd < 0 ? "hace " + (-dd) + " días"
                    : dd === 0 ? "hoy" : "en " + dd + " días");
    } else if (it.hechoEl) pie += " · " + fechaCorta(it.hechoEl);
    mid.appendChild(el("div", "lipie" + (it.fecha && it.fecha < hoy ? " tarde" : ""), pie));
    mid.addEventListener("click", function(){
      document.getElementById("dLista").close();
      pestana = it.proy; pintar(); window.scrollTo(0, 0);
    });
    f.appendChild(mid);
    c.appendChild(f);
  });
}

function pendientesTodos(){
  var hoy = hoyISO();
  return est.items
    .filter(function(i){ return i.tipo === "pendiente" && i.estado !== "hecha"; })
    .sort(function(a,b){
      // Lo que tiene fecha de hoy o ya vencida manda; después, el orden normal.
      var fa = (a.fecha && a.fecha <= hoy) ? 0 : 1;
      var fb = (b.fecha && b.fecha <= hoy) ? 0 : 1;
      if (fa !== fb) return fa - fb;
      if (fa === 0 && a.fecha !== b.fecha) return a.fecha < b.fecha ? -1 : 1;
      return (a.orden||0) - (b.orden||0);
    });
}

/* ───────── pintar ───────── */
function el(t, clase, texto){
  var e = document.createElement(t);
  if (clase) e.className = clase;
  if (texto != null) e.textContent = texto;
  return e;
}

function abrirMenu(abierto){
  document.getElementById("menu").classList.toggle("abierto", abierto);
  document.getElementById("velo").classList.toggle("abierto", abierto);
}

function pintarMenu(){
  var nav = document.getElementById("nav");
  nav.textContent = "";

  function entrada(id, icono, nombre, cuenta, tenue){
    var a = el("a", (id === pestana ? "viva" : "") + (tenue ? " tenue" : ""));
    a.appendChild(el("span", "ico", icono));
    a.appendChild(el("span", null, nombre));
    if (cuenta) a.appendChild(el("span", "cuenta", String(cuenta)));
    a.addEventListener("click", function(){
      pestana = id; diaVer = null; abrirMenu(false); pintar(); window.scrollTo(0, 0);
    });
    nav.appendChild(a);
    return a;
  }

  entrada("inicio", "🏠", "Inicio");
  entrada("ley", "✨", "Ley de atracción");
  entrada("dia", "🌱", "Mi día");
  entrada("agenda", "📅", "Agenda");
  entrada("finanzas", "💰", "Finanzas");
  entrada("objetivos", "📊", "Objetivos");
  entrada("progreso", "🏆", "Progreso");

  nav.appendChild(el("div", "sep", "PROYECTOS"));
  est.proyectos.forEach(function(p){
    var n = est.items.filter(function(i){
      return i.proy === p.id && i.tipo === "pendiente" && i.estado !== "hecha"; }).length;
    var partes = p.nombre.split(" ");
    var ico = partes.length > 1 ? partes[0] : "•";
    var txt = partes.length > 1 ? partes.slice(1).join(" ") : p.nombre;
    entrada(p.id, ico, txt, n);
  });

  var nuevo = el("a", "tenue");
  nuevo.appendChild(el("span", "ico", "＋"));
  nuevo.appendChild(el("span", null, "Proyecto nuevo"));
  nuevo.addEventListener("click", function(){
    document.getElementById("pNombre").value = "";
    abrirMenu(false);
    document.getElementById("dProy").showModal();
  });
  nav.appendChild(nuevo);

  nav.appendChild(el("div", "sep", "DATOS"));
  /* Se fue "Sincronizar": los datos viven en el servidor y viajan solos.
     "Respaldar" se queda — un archivo propio en la mano vale, aunque la
     base ya tenga copia. */
  [["🔠", "Tamaño de letra", abrirEscala],
   ["⬇", "Importar", abrirImportar], ["💾", "Respaldar", abrirRespaldo],
   ["🚪", "Salir", function(){ location.href = "/salir"; }]].forEach(function(x){
    var a = el("a", "tenue");
    a.appendChild(el("span", "ico", x[0]));
    a.appendChild(el("span", null, x[1]));
    a.addEventListener("click", function(){ abrirMenu(false); x[2](); });
    nav.appendChild(a);
  });

  var pie = el("div", "versionpie", "versión " + VERSION);
  pie.title = "Si esto no coincide con lo último, es caché: recarga con Cmd+Shift+R";
  nav.appendChild(pie);

  var titulos = { inicio: "Inicio", agenda: "Agenda", finanzas: "Finanzas", objetivos: "Objetivos" };
  document.getElementById("btitulo").textContent =
    titulos[pestana] || proyNombre(pestana) || "Camino al millón";
}

/* Lo que tiene hora va antes y en orden de reloj; lo que no, después y por
   el orden manual de siempre. Una tarea sin hora no es una tarea de las 00:00. */
function porHora(a, b){
  var ha = a.hora || "", hb = b.hora || "";
  if (ha !== hb) return ha && hb ? (ha < hb ? -1 : 1) : (ha ? -1 : 1);
  return (a.orden || 0) - (b.orden || 0);
}

function tarjetaItem(it){
  /* Una meta se dibuja igual esté donde esté. Antes, en la sección de su
     proyecto salía como texto plano y los números solo se podían tocar en
     la pantalla Objetivos: Diego daba por hecho que no eran editables. */
  if (it.tipo === "meta") return filaObjetivo(it);

  var d = el("div", "tarjeta " + it.tipo + (it.estado === "hecha" ? " hecha" : ""));

  if (it.tipo === "texto"){
    var tt = el("div", "tit"); tt.contentEditable = "true"; tt.textContent = it.titulo;
    tt.addEventListener("blur", function(){ editar(it.id, "titulo", tt.textContent); });
    var pre = el("pre", null, it.cuerpo || "");
    pre.contentEditable = "true";
    pre.addEventListener("blur", function(){ editar(it.id, "cuerpo", pre.textContent); });
    var pie = el("div", "pie2");
    var bc = el("button", null, "Copiar");
    bc.addEventListener("click", function(){ copiar(it.cuerpo || "", bc); });
    var bx = el("button", null, "Borrar");
    bx.addEventListener("click", function(){ borrar(it.id); });
    pie.appendChild(bc); pie.appendChild(bx);
    d.appendChild(tt); d.appendChild(pre); d.appendChild(pie);
    return d;
  }

  var m = el("button", "marca", it.estado === "hecha" ? "✓" : "");
  m.addEventListener("click", function(){
    editar(it.id, "estado", it.estado === "hecha" ? "pendiente" : "hecha");
  });
  var cu = el("div", "cuerpo");
  var t = el("div", "tit"); t.contentEditable = "true"; t.textContent = it.titulo;
  t.addEventListener("blur", function(){ editar(it.id, "titulo", t.textContent); });
  cu.appendChild(t);
  var s = el("div", "sub"); s.contentEditable = "true"; s.textContent = it.cuerpo || "";
  s.setAttribute("data-vacio", "detalle…");
  s.addEventListener("blur", function(){ editar(it.id, "cuerpo", s.textContent); });
  cu.appendChild(s);
  if ((pestana === "hoy" || pestana === "agenda") && it.proy)
    cu.appendChild(el("div", "proy", proyNombre(it.proy)));
  if (it.fecha && pestana !== "agenda")
    cu.appendChild(el("div", "cuando", textoFecha(it.fecha)));
  var x = el("button", "x", "×");
  x.addEventListener("click", function(){ borrar(it.id); });
  d.appendChild(m); d.appendChild(cu); d.appendChild(x);
  return d;
}

function seccion(titulo, items, pid, tipo){
  var h = el("h2", null, titulo);
  if (pid){
    var mas = el("button", "mas", "+ agregar");
    mas.addEventListener("click", function(){ nuevoItem(pid, tipo); });
    h.appendChild(mas);
  }
  var frag = document.createDocumentFragment();
  frag.appendChild(h);
  if (!items.length){
    frag.appendChild(el("div", "vacio", "Nada todavía."));
  } else {
    items.forEach(function(i){ frag.appendChild(tarjetaItem(i)); });
  }
  return frag;
}

/* ───────── progreso ─────────
 *
 * Todo lo de acá se CALCULA del estado que ya existe. No hay un contador
 * guardado que pueda desincronizarse ni inflarse: si Diego desmarca algo,
 * los puntos bajan. Un marcador que miente deja de motivar en una semana.
 *
 * Y está pensado a propósito para premiar RESULTADO y no actividad: en
 * noviembre hizo 23 videos para 1 correo, así que un sistema que diera
 * puntos por "hice algo hoy" lo empujaría justo a lo que ya le sobra.
 * Por eso cobrar y facturar valen mucho más que marcar una tarea.
 */

var PUNTOS = [
  ["Pendiente hecha",                 5,  function(){ return hechasTotales(); }],
  ["Video publicado",                15,  function(){ return videosPublicados(); }],
  ["Reseña de Google",               30,  function(){ return valorMeta("resenas de google"); }],
  ["Propuesta cerrada",              40,  function(){ return valorMeta("cerrar 7 de los 14"); }],
  ["Cada S/ 1,000 facturado",        10,  function(){ return Math.floor(valorMeta("facturar") / 1000); }],
  ["Cada S/ 1,000 cobrado",          15,  function(){ return Math.floor(valorMeta("cobrar") / 1000); }],
  ["Cada cuota de deuda pagada",     25,  function(){ return cuotasPagadasEsteMes(); }]
];

var NIVELES = [
  [0,     "Primer paso"],
  [300,   "En marcha"],
  [800,   "Tomando ritmo"],
  [1600,  "Media cuesta"],
  [2800,  "Viento a favor"],
  [4500,  "A la vista"],
  [7000,  "Última milla"],
  [10000, "Millón"]
];

/* El mes de finanzas que vale para esto es el de HOY, no el que Diego esté
   mirando en la pestaña: si está revisando marzo, su deuda no cambió. */
function mesFinActual(){
  var hoy = hoyISO().slice(0, 7);
  if ((est.finanzas || {})[hoy]) return hoy;
  var claves = Object.keys(est.finanzas || {}).sort();
  return claves[claves.length - 1] || hoy;
}

function valorMeta(trozo){
  var m = metasMedibles().filter(function(x){ return _plano(x.titulo).indexOf(trozo) > -1; })[0];
  return m ? (+m.actual || 0) : 0;
}
function hechasTotales(){
  return est.items.filter(function(i){ return i.tipo === "pendiente" && i.estado === "hecha"; }).length;
}
function videosPublicados(){
  return est.items.filter(function(i){ return i.tipo === "video" && i.estado === "hecha"; }).length;
}

function totalPuntos(){
  return PUNTOS.reduce(function(s, p){ return s + p[1] * (p[2]() || 0); }, 0);
}
function nivelDe(xp){
  var i = 0;
  for (var k = 0; k < NIVELES.length; k++) if (xp >= NIVELES[k][0]) i = k;
  var sig = NIVELES[i + 1] || null;
  return { n: i + 1, nombre: NIVELES[i][1], desde: NIVELES[i][0],
           hasta: sig ? sig[0] : NIVELES[i][0], siguiente: sig ? sig[1] : null };
}

/* ── la deuda, sacada de las cuotas que Diego ya escribe ──
 *
 * Los préstamos llevan la cuota en el nombre: "Prestamo IBK (5/36)". De ahí
 * salen las que faltan. OJO: un mismo préstamo puede aparecer dos veces en
 * el mes —la cuota del mes y la puesta al día del anterior— y sumarlas
 * infla la deuda. Se agrupa por nombre + total de cuotas y se queda la más
 * avanzada, que es la que refleja dónde está de verdad.
 */
function deudaDeCuotas(){
  var mes = (est.finanzas || {})[mesFinActual()] || [];
  var vistos = {};
  mes.forEach(function(b){
    (b.gastos || []).forEach(function(g){
      var m = String(g.t || "").match(/\((\d+)\s*\/\s*(\d+)\)/);
      if (!m) return;
      var va = +m[1], total = +m[2], monto = +g.c || 0;
      if (!total || !monto || va > total) return;
      var nombre = String(g.t).split("(")[0].trim();
      var llave = nombre.toLowerCase() + "|" + total;
      if (!vistos[llave] || vistos[llave].va < va){
        vistos[llave] = { nombre: nombre, va: va, total: total, monto: monto };
      }
    });
  });
  var lista = Object.keys(vistos).map(function(k){ return vistos[k]; });
  var falta = 0, pagado = 0;
  lista.forEach(function(p){
    falta += (p.total - p.va) * p.monto;
    pagado += p.va * p.monto;
  });
  return { prestamos: lista.sort(function(a,b){ return (b.total-b.va)*b.monto - (a.total-a.va)*a.monto; }),
           falta: falta, pagado: pagado, total: falta + pagado };
}

/* Valor presente de una anualidad: lo mismo que capitalDe() en mescero.com.
   Con cuota fija, el capital que debes hoy es menos que cuota × cuotas,
   porque esa multiplicación incluye intereses que aún no se generaron. */
function capitalDeuda(cuota, n, tea){
  if (!(n > 0) || !(cuota > 0)) return 0;
  var i = Math.pow(1 + tea / 100, 1 / 12) - 1;   // TEA a tasa mensual efectiva
  if (!(i > 0)) return cuota * n;
  return cuota * (1 - Math.pow(1 + i, -n)) / i;
}

/* La vuelta: con cuánto te prestaron, la cuota y el total de cuotas, se
   deduce la tasa. Diego no tiene las TEAs a la mano pero sí se acuerda de
   cuánto le prestaron, que es un dato mucho más fácil de recordar.

   Se resuelve por bisección porque la ecuación de la anualidad no se puede
   despejar para i. Treinta vueltas bastan: cada una parte el intervalo a la
   mitad, así que el error cae por debajo de una millonésima. */
function teaDesdePrestamo(prestado, cuota, nTotal){
  if (!(prestado > 0) || !(cuota > 0) || !(nTotal > 0)) return 0;
  if (cuota * nTotal <= prestado) return 0;     // sin interés: no hay tasa que hallar
  var bajo = 0, alto = 1;                       // 0% a 100% MENSUAL, de sobra
  for (var k = 0; k < 60; k++){
    var i = (bajo + alto) / 2;
    var vp = i <= 0 ? cuota * nTotal : cuota * (1 - Math.pow(1 + i, -nTotal)) / i;
    if (vp > prestado) bajo = i; else alto = i;  // más tasa = menos valor presente
  }
  var im = (bajo + alto) / 2;
  return (Math.pow(1 + im, 12) - 1) * 100;      // mensual efectiva → TEA
}

function cuotasPagadasEsteMes(){
  var mes = (est.finanzas || {})[mesFinActual()] || [];
  var n = 0;
  mes.forEach(function(b){
    (b.gastos || []).forEach(function(g){
      if (/\(\d+\s*\/\s*\d+\)/.test(String(g.t || "")) && (+g.p || 0) > 0) n++;
    });
  });
  return n;
}

/* ── racha ──
 * Cuenta días seguidos con algo PUBLICADO o terminado, mirando hacia atrás
 * desde hoy. Se permite que hoy todavía no haya nada: la racha de ayer
 * sigue viva hasta que termine el día, si no el contador asustaría cada
 * mañana al abrir.
 */
function diasConActividad(){
  var d = {};
  est.items.forEach(function(i){
    if (i.hechoEl) d[i.hechoEl] = true;
  });
  return d;
}
function racha(){
  var dias = diasConActividad();
  var hoy = new Date(); hoy.setHours(0,0,0,0);
  var cur = new Date(hoy.getTime());
  if (!dias[iso(cur)]) cur.setDate(cur.getDate() - 1);   // hoy todavía cuenta
  var n = 0;
  while (dias[iso(cur)]){ n++; cur.setDate(cur.getDate() - 1); }
  // la mejor racha histórica, para tener contra qué competir
  var orden = Object.keys(dias).sort();
  var mejor = 0, seg = 0, prev = null;
  orden.forEach(function(f){
    var x = new Date(f + "T00:00:00");
    seg = (prev && (x - prev) === 86400000) ? seg + 1 : 1;
    if (seg > mejor) mejor = seg;
    prev = x;
  });
  return { hoy: n, mejor: Math.max(mejor, n) };
}
function iso(d){
  return d.getFullYear() + "-" + ("0"+(d.getMonth()+1)).slice(-2) + "-" + ("0"+d.getDate()).slice(-2);
}

/* ── hitos ── Umbrales reales, no medallas por abrir la app. */
function hitos(){
  var d = deudaDeCuotas();
  return [
    ["🎬", "Diez videos publicados",      videosPublicados(), 10],
    ["⭐", "Diez reseñas de Google",       valorMeta("resenas de google"), 10],
    ["🤝", "Cerrar tu primera propuesta",  valorMeta("cerrar 7 de los 14"), 1],
    ["💵", "S/ 10,000 cobrados",           valorMeta("cobrar"), 10000],
    ["🛍", "S/ 1,727 vendidos en Essenza", valorMeta("llegar a s/ 1,727 vendidos"), 1727],
    ["🏦", "Bajar de S/ 150,000 de deuda", Math.max(0, 200000 - d.falta), 50000],
    ["📈", "Facturar S/ 25,000 en un mes", valorMeta("facturar"), 25000],
    ["⭐", "Cincuenta reseñas",            valorMeta("resenas de google"), 50],
    ["🏦", "Bajar de S/ 100,000 de deuda", Math.max(0, 200000 - d.falta), 100000]
  ].map(function(h){
    return { icono: h[0], titulo: h[1], va: h[2], meta: h[3],
             listo: h[2] >= h[3], pct: Math.min(100, Math.round(h[2] / h[3] * 100)) };
  });
}

/* ── el gráfico que llega a un punto ──
 * Línea con el historial real y, al final, el punto de la meta. Si no hay
 * historial todavía se dibuja igual: del punto de partida al de hoy.
 */
function grafico(m){
  var obj = +m.objetivo || 0;
  var hist = (m.hist || []).slice(-24);
  var puntos = hist.map(function(h){ return +h.v || 0; });
  if (!puntos.length) puntos = [+m.desde || 0, +m.actual || 0];
  if (puntos[puntos.length - 1] !== (+m.actual || 0)) puntos.push(+m.actual || 0);
  if (puntos.length === 1) puntos = [+m.desde || 0, puntos[0]];

  /* Proporción fija y escalado uniforme. Con preserveAspectRatio="none" el
     SVG se estiraba a lo ancho y el punto de la meta salía ovalado. */
  var W = 600, H = 104, P = 16;
  var tope = Math.max(obj, Math.max.apply(null, puntos)) || 1;
  var n = puntos.length;
  var finLinea = W * 0.70;          // el tramo final queda para la meta
  var x = function(i){ return P + (n === 1 ? 0 : (i / (n - 1)) * (finLinea - P)); };
  var y = function(v){ return H - P - (v / tope) * (H - P * 2); };

  var d = puntos.map(function(v, i){
    return (i ? "L" : "M") + x(i).toFixed(1) + " " + y(v).toFixed(1); }).join(" ");
  var xf = x(n - 1), yf = y(puntos[n - 1]), xm = W - P - 8, ym = y(obj);

  var s = '<svg class="graf" viewBox="0 0 ' + W + ' ' + H + '" aria-hidden="true">';
  s += '<line class="gfbase" x1="' + P + '" y1="' + (H - P) + '" x2="' + (W - P) + '" y2="' + (H - P) + '"/>';
  s += '<path class="gfarea" d="' + d + ' L' + xf.toFixed(1) + ' ' + (H - P) +
       ' L' + P + ' ' + (H - P) + ' Z"/>';
  s += '<path class="gfline" d="' + d + '"/>';
  s += '<path class="gfpunt" d="M' + xf.toFixed(1) + ' ' + yf.toFixed(1) +
       ' L' + xm + ' ' + ym.toFixed(1) + '"/>';
  s += '<circle class="gfhoy" cx="' + xf.toFixed(1) + '" cy="' + yf.toFixed(1) + '" r="7"/>';
  s += '<circle class="gfmeta" cx="' + xm + '" cy="' + ym.toFixed(1) + '" r="10"/>';
  /* La etiqueta va encima del punto, salvo cuando el punto está tan arriba
     que no cabe: ahí se pone debajo en vez de salirse del dibujo. */
  var yet = ym - 17 < 14 ? ym + 26 : ym - 17;
  s += '<text class="gfet" x="' + xm + '" y="' + yet.toFixed(1) + '">meta</text>';
  s += '</svg>';
  return s;
}



function pintarProgreso(l){
  var xp = totalPuntos(), niv = nivelDe(xp), r = racha(), d = deudaDeCuotas();

  /* Decir de cuándo son las cifras no es un adorno: si el marcador puede
     estar viejo y no se nota, deja de ser creíble. */
  var cab0 = el("div", "pfresco");
  cab0.appendChild(el("span", null, "Cifras de la clínica, Essenza y Mes Cero · " +
    haceCuanto(est.metricasAl)));
  var br = el("button", "vidbtn", "Traer ahora");
  br.addEventListener("click", function(){
    br.textContent = "trayendo…"; br.disabled = true;
    traerMetricas({ aLaFuerza: true }).then(function(){ pintar(); });
  });
  cab0.appendChild(br);
  l.appendChild(cab0);

  /* ── nivel ── */
  var cab = el("div", "pnivel");
  var izq = el("div");
  izq.appendChild(el("div", "pnlabel", "Nivel " + niv.n));
  izq.appendChild(el("div", "pnnombre", niv.nombre));
  cab.appendChild(izq);
  var der = el("div", "pnxp");
  der.appendChild(el("b", null, nf(xp)));
  der.appendChild(el("span", null, "puntos"));
  cab.appendChild(der);
  if (niv.siguiente){
    var falta = niv.hasta - xp;
    var pct = Math.min(100, Math.round((xp - niv.desde) / (niv.hasta - niv.desde) * 100));
    var ba = el("div", "pbarra");
    var re = el("div", "pbarra-in"); re.style.width = pct + "%";
    ba.appendChild(re); cab.appendChild(ba);
    cab.appendChild(el("div", "pnsig", "Faltan " + nf(falta) + " para «" + niv.siguiente + "»"));
  } else {
    cab.appendChild(el("div", "pnsig", "Llegaste al último nivel."));
  }
  l.appendChild(cab);

  /* ── racha y deuda, lado a lado ── */
  var fila = el("div", "pdos");

  var cr = el("div", "pcaja");
  cr.appendChild(el("div", "pctit", "Racha"));
  var rn = el("div", "pgrande" + (r.hoy ? " viva" : ""));
  rn.appendChild(el("span", "pfuego", r.hoy ? "🔥" : "🌑"));
  rn.appendChild(el("b", null, String(r.hoy)));
  rn.appendChild(el("span", "pun", r.hoy === 1 ? "día" : "días"));
  cr.appendChild(rn);
  cr.appendChild(el("div", "pcpie", r.hoy >= r.mejor && r.hoy > 0
    ? "Es tu mejor racha. No la rompas."
    : "Tu mejor racha: " + r.mejor + (r.mejor === 1 ? " día" : " días")));
  fila.appendChild(cr);

  var cd = el("div", "pcaja");
  cd.appendChild(el("div", "pctit", "Lo que debes"));
  var dn = el("div", "pgrande deuda");
  dn.appendChild(el("b", null, "S/ " + nf(Math.round(d.falta))));
  cd.appendChild(dn);
  if (d.total){
    var pd = Math.round(d.pagado / d.total * 100);
    var bd = el("div", "pbarra");
    var bi = el("div", "pbarra-in deuda"); bi.style.width = pd + "%";
    bd.appendChild(bi); cd.appendChild(bd);
    cd.appendChild(el("div", "pcpie", "Ya pagaste S/ " + nf(Math.round(d.pagado)) +
      " de S/ " + nf(Math.round(d.total)) + " · " + pd + "%"));
  } else {
    cd.appendChild(el("div", "pcpie", "Escribe las cuotas como (5/36) en Finanzas y aparece acá."));
  }
  fila.appendChild(cd);
  l.appendChild(fila);

  /* ── el cuadro de la deuda ──
   *
   * Usa la MISMA matemática que mescero.com: el capital real no es la suma
   * de las cuotas que faltan, es el valor presente de esa anualidad. La
   * diferencia es grande y es la que importa, porque se negocia sobre el
   * capital, no sobre la suma.
   *
   * La TEA de cada préstamo no está en ningún lado de sus datos: se escribe
   * acá y se guarda. Sin ella el cuadro muestra lo que sí es seguro —cuánto
   * falta pagar en total— y deja el capital en blanco en vez de inventarlo.
   */
  if (d.prestamos.length){
    l.appendChild(el("h2", null, "Tu deuda, préstamo por préstamo"));

    var tabla = el("div", "deutabla");
    var cab = el("div", "deufila cab");
    ["Préstamo", "Cuota", "Faltan", "Total a pagar", "Te prestaron", "TEA %", "Capital hoy"]
      .forEach(function(x){ cab.appendChild(el("span", null, x)); });
    tabla.appendChild(cab);

    est.tasas = est.tasas || {};
    var sumaTotal = 0, sumaCapital = 0, hayTodas = true;

    d.prestamos.forEach(function(p){
      var faltan = p.total - p.va;
      var totalPagar = faltan * p.monto;
      sumaTotal += totalPagar;

      var f = el("div", "deufila");
      f.appendChild(el("span", "deunom", p.nombre));
      f.appendChild(el("span", "deunum", nf(p.monto)));
      f.appendChild(el("span", "deunum", faltan + " de " + p.total));
      f.appendChild(el("span", "deunum", nf(totalPagar)));

      /* Dos formas de llegar al mismo sitio: escribir la TEA, o escribir
         cuánto te prestaron y que la TEA se deduzca. Lo segundo es lo que
         la gente sí recuerda. */
      est.prestado = est.prestado || {};
      var celP = el("span", "deunum");
      var inpP = document.createElement("input");
      inpP.className = "deutea"; inpP.type = "text"; inpP.inputMode = "decimal";
      inpP.placeholder = "—";
      inpP.value = est.prestado[p.nombre] != null ? est.prestado[p.nombre] : "";
      inpP.addEventListener("change", function(){
        var v = parseFloat(String(inpP.value).replace(/[, ]/g, ""));
        if (isNaN(v) || v <= 0) delete est.prestado[p.nombre];
        else est.prestado[p.nombre] = v;
        guardar(); pintar();
      });
      celP.appendChild(inpP);
      f.appendChild(celP);

      var deducida = teaDesdePrestamo(+est.prestado[p.nombre] || 0, p.monto, p.total);

      var cel = el("span", "deunum");
      var inp = document.createElement("input");
      inp.className = "deutea" + (deducida > 0 && est.tasas[p.nombre] == null ? " deducida" : "");
      inp.type = "text"; inp.inputMode = "decimal";
      inp.placeholder = deducida > 0 ? deducida.toFixed(1) : "—";
      inp.value = est.tasas[p.nombre] != null ? est.tasas[p.nombre] : "";
      inp.addEventListener("change", function(){
        var v = parseFloat(String(inp.value).replace(",", "."));
        if (isNaN(v) || v <= 0) delete est.tasas[p.nombre];
        else est.tasas[p.nombre] = v;
        guardar(); pintar();
      });
      cel.appendChild(inp);
      f.appendChild(cel);

      /* La escrita a mano manda sobre la deducida: si Diego tiene el dato
         del banco, ese es mejor que cualquier cuenta mía. */
      var tea = +est.tasas[p.nombre] || deducida || 0;
      if (tea > 0){
        var cap = capitalDeuda(p.monto, faltan, tea);
        sumaCapital += cap;
        var c = el("span", "deunum deucap", nf(Math.round(cap)));
        f.appendChild(c);
      } else {
        hayTodas = false;
        f.appendChild(el("span", "deunum deufalta", "falta un dato"));
      }
      tabla.appendChild(f);
    });

    var pie = el("div", "deufila tot");
    pie.appendChild(el("span", "deunom", "Total"));
    pie.appendChild(el("span", "deunum", ""));
    pie.appendChild(el("span", "deunum", ""));
    pie.appendChild(el("span", "deunum", nf(Math.round(sumaTotal))));
    pie.appendChild(el("span", "deunum", ""));
    pie.appendChild(el("span", "deunum deucap",
      hayTodas ? nf(Math.round(sumaCapital)) : "—"));
    tabla.appendChild(pie);
    l.appendChild(tabla);

    if (hayTodas){
      var interes = sumaTotal - sumaCapital;
      l.appendChild(el("div", "deunota",
        "Debes S/ " + nf(Math.round(sumaCapital)) + " de capital. Los otros S/ " +
        nf(Math.round(interes)) + " son intereses que todavía no se han generado: " +
        "si cancelas o negocias una quita, se habla sobre el capital, no sobre la suma de las cuotas."));
    } else {
      l.appendChild(el("div", "deunota",
        "Te falta un dato por préstamo, y vale cualquiera de los dos: la TEA " +
        "(está en tu cronograma o en la app del banco) o, más fácil, CUÁNTO TE " +
        "PRESTARON. Con eso la tasa se deduce sola y el cuadro te dice cuánto debes " +
        "de verdad hoy — que es bastante menos que la suma de las cuotas, porque esa " +
        "suma incluye intereses que todavía no corren."));
    }

    /* Cuánto de lo que entra se va en cuotas. Es el número que decide si
       esto es un mes malo o un problema de estructura. */
    var cuotaMes = d.prestamos.reduce(function(s, p){ return s + p.monto; }, 0);
    var factura = valorMeta("facturar");
    if (cuotaMes){
      var txt = "Tus cuotas suman S/ " + nf(cuotaMes) + " al mes.";
      if (factura > 0){
        txt += " Este mes llevas facturado S/ " + nf(factura) + " — las cuotas son el " +
               Math.round(cuotaMes / factura * 100) + "% de eso.";
      }
      l.appendChild(el("div", "deupeso", txt));
    }

    l.appendChild(el("div", "deunota",
      "Esta es la misma cuenta que hace mescero.com. Si pones estas cifras ahí " +
      "—cuota, cuántas faltan y la TEA— te da además el mes exacto en que sales, " +
      "y cuánto se adelanta esa fecha por cada sol extra que pongas al mes."));
  }

  /* ── los gráficos que llegan a un punto ── */
  var conObjetivo = metasMedibles().filter(function(m){ return +m.objetivo; });
  if (conObjetivo.length){
    l.appendChild(el("h2", null, "Camino de cada meta"));
    conObjetivo.forEach(function(m){
      var c = el("div", "pmeta");
      var ar = el("div", "pmetalto");
      ar.appendChild(el("b", null, m.titulo));
      var pc = Math.min(100, Math.round((+m.actual || 0) / (+m.objetivo) * 100));
      ar.appendChild(el("span", "pmetapct" + (pc >= 100 ? " listo" : ""), pc + "%"));
      c.appendChild(ar);
      var g = document.createElement("div");
      g.className = "pgraf";
      g.innerHTML = grafico(m);
      c.appendChild(g);
      c.appendChild(el("div", "pcpie", "Vas en " + nf(+m.actual || 0) +
        " · la meta es " + nf(+m.objetivo) +
        (pc >= 100 ? " · cumplida" : " · faltan " + nf(+m.objetivo - (+m.actual || 0)))));
      l.appendChild(c);
    });
  }

  /* ── hitos ── */
  l.appendChild(el("h2", null, "Hitos"));
  var g = el("div", "phitos");
  hitos().forEach(function(h){
    var c = el("div", "phito" + (h.listo ? " listo" : ""));
    c.appendChild(el("span", "phicono", h.icono));
    var t = el("div");
    t.appendChild(el("b", null, h.titulo));
    t.appendChild(el("span", "pcpie", h.listo ? "Conseguido" : h.pct + "% · faltan " +
      nf(Math.max(0, h.meta - h.va))));
    c.appendChild(t);
    g.appendChild(c);
  });
  l.appendChild(g);

  /* ── de dónde salen los puntos ── */
  l.appendChild(el("h2", null, "De dónde salen tus puntos"));
  var tb = el("div", "ppuntos");
  PUNTOS.forEach(function(p){
    var n = p[2]() || 0;
    if (!n) return;
    var f = el("div");
    f.appendChild(el("span", null, p[0]));
    f.appendChild(el("span", "ppcant", "×" + nf(n)));
    f.appendChild(el("b", null, nf(n * p[1])));
    tb.appendChild(f);
  });
  l.appendChild(tb);
  l.appendChild(el("p", "pnota", "Los puntos se calculan de tus datos reales cada vez que abres. " +
    "Nada se guarda aparte: si desmarcas algo, bajan. Cobrar y facturar valen más que marcar " +
    "una tarea a propósito — producir nunca fue tu problema."));
}

/* ───────── cola de videos ───────── */

/* El próximo por publicar de un proyecto: el de menor número que no esté
   marcado. Es el que el app muestra en grande. */
function proximoVideo(pid){
  return deProyecto(pid, "video")
    .filter(function(v){ return v.estado !== "hecha"; })
    .sort(function(a, b){ return (+a.numero || 0) - (+b.numero || 0); })[0] || null;
}

function textoCompleto(v){
  return ((v.cuerpo || "") + (v.hashtags ? "\n\n" + v.hashtags : "")).trim();
}

/* Copiar al portapapeles. La API moderna falla en algunos navegadores si
   no viene de un toque directo, así que queda el textarea de respaldo. */
function copiar(texto, boton){
  var ok = function(){
    var antes = boton.textContent;
    boton.textContent = "✓ copiado";
    setTimeout(function(){ boton.textContent = antes; }, 1600);
  };
  if (navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(texto).then(ok).catch(function(){ aViejo(); });
  } else { aViejo(); }
  function aViejo(){
    var a = document.createElement("textarea");
    a.value = texto; a.style.position = "fixed"; a.style.opacity = "0";
    document.body.appendChild(a); a.select();
    try { document.execCommand("copy"); ok(); } catch(e){ alert("No se pudo copiar."); }
    a.remove();
  }
}

function tarjetaVideo(v, destacado){
  var c = el("div", "vid" + (destacado ? " toca" : "") + (v.estado === "hecha" ? " ya" : ""));

  var alto = el("div", "vidalto");
  alto.appendChild(el("span", "vidnum", "#" + (v.numero || "?")));
  alto.appendChild(el("b", "vidtit", v.titulo || ""));
  if (v.objetivo) alto.appendChild(el("span", "vidtag " + String(v.objetivo).toLowerCase(), v.objetivo));
  if (v.duracion) alto.appendChild(el("span", "viddur", v.duracion));
  c.appendChild(alto);

  if (destacado || v.estado === "hecha"){
    if (v.cuerpo){
      var tx = el("pre", "vidtexto", textoCompleto(v));
      c.appendChild(tx);
    }
    var acc = el("div", "vidacc");
    if (v.cuerpo){
      var bc = el("button", "vidbtn copiar", "Copiar texto");
      bc.addEventListener("click", function(){ copiar(textoCompleto(v), bc); });
      acc.appendChild(bc);
    }
    if (v.estado !== "hecha"){
      var bp = el("button", "vidbtn listo", "Ya lo subí");
      bp.addEventListener("click", function(){ editar(v.id, "estado", "hecha"); });
      acc.appendChild(bp);
    } else {
      acc.appendChild(el("span", "vidfecha", "subido el " + (v.hechoEl || "?")));
    }
    var ed = el("button", "vidbtn chico", "Editar");
    ed.addEventListener("click", function(){ abrirVideo(v.proy, v); });
    acc.appendChild(ed);
    var bo = el("button", "vidbtn chico", "Borrar");
    bo.addEventListener("click", function(){ borrar(v.id); });
    acc.appendChild(bo);
    c.appendChild(acc);
  }
  return c;
}

function seccionVideos(pid){
  var frag = document.createDocumentFragment();
  var todos = deProyecto(pid, "video")
    .sort(function(a, b){ return (+a.numero || 0) - (+b.numero || 0); });
  var faltan = todos.filter(function(v){ return v.estado !== "hecha"; });
  var prox = faltan[0] || null;

  var h = el("h2", null, "Cola de videos");
  var mas = el("button", "mas", "+ agregar");
  mas.addEventListener("click", function(){ abrirVideo(pid, null); });
  h.appendChild(mas);
  h.appendChild(el("span", "vidcuenta", faltan.length + " por subir"));
  frag.appendChild(h);

  if (!prox){
    frag.appendChild(el("div", "vacio", "Se acabó la cola. Toca escribir la tanda siguiente."));
  } else {
    frag.appendChild(el("div", "vidhoy", "Hoy toca este"));
    frag.appendChild(tarjetaVideo(prox, true));
  }
  var resto = faltan.slice(1);
  if (resto.length){
    frag.appendChild(el("div", "vidluego", "Después"));
    resto.forEach(function(v){ frag.appendChild(tarjetaVideo(v, false)); });
  }
  return frag;
}

/* ───────── ley de atracción ─────────
 *
 * Un tablero de visión. Dos cosas de la práctica que condicionan el diseño:
 * se escribe EN PRESENTE —"tengo", no "quiero tener"— y hay que tenerlo
 * delante a diario, por eso también asoma en Inicio.
 *
 * El avance NO es una barra que él arrastra a mano: sale de los pasos que va
 * marcando. Un número que uno mismo se pone sin que nada lo respalde deja de
 * significar algo en una semana.
 */
/* null = no se puede medir todavía. Diecisiete de los veintitrés deseos no
   tenían pasos y todos marcaban 0 %: el tablero se leía como un fracaso y el
   promedio no significaba nada. Sin pasos no hay porcentaje, hay un aviso. */
function avanceDeseo(d){
  if (d.logrado) return 1;
  var ps = d.pasos || [];
  if (!ps.length) return null;
  return ps.filter(function(x){ return x.ok; }).length / ps.length;
}
function avanceOcero(d){ var a = avanceDeseo(d); return a == null ? 0 : a; }

/* La foto puede ser un id del servidor (lo nuevo) o un data: pegado dentro
   del estado (lo viejo, de antes de que existiera /foto). Se aceptan las dos
   para no romper lo que ya había. */
function urlFoto(f){
  if (!f) return "";
  return f.indexOf("data:") === 0 ? f : "/foto/" + f;
}

function fondoDeseo(nodo, d){
  if (d.foto){
    var i = el("div", "img");
    i.style.backgroundImage = "url(" + urlFoto(d.foto) + ")";
    nodo.appendChild(i);
  } else {
    var s = el("div", "sinfoto");
    s.appendChild(el("span", null, (d.titulo || "✨").trim().slice(0, 2)));
    nodo.appendChild(s);
  }
  nodo.appendChild(el("div", "velo2"));
}

/* El siguiente paso es el primero sin hacer. Si tienen fecha mandan las
   fechas; los que no tienen van al final, porque un paso sin cuándo no
   puede reclamar el turno. */
function proximoPaso(d){
  var ps = (d.pasos || []).filter(function(x){ return !x.ok && (x.t || "").trim(); });
  if (!ps.length) return null;
  ps = ps.slice().sort(function(a, b){
    var fa = a.f || "9999-99-99", fb = b.f || "9999-99-99";
    return fa < fb ? -1 : fa > fb ? 1 : 0;
  });
  return ps[0];
}

/* El COLOR de cada pieza sale del id, no del azar: así el tablero se ve
   igual cada vez que se abre. Un collage que se recoloca solo en cada visita
   marea y deja de reconocerse.
   El TAMAÑO ya no: era un mosaico de piezas de 2, 3 y 4 filas y, con quince,
   comparar unas con otras costaba —parecía que las grandes importaban más,
   y no es así: todas son lo mismo. Ahora todas miden igual. */
function semilla(s){
  var h = 0;
  for (var i = 0; i < (s || "").length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}
var PALETAS = [["#15161A", "#E8B25C"], ["#E8B25C", "#1A1509"],
               ["#2A2217", "#F1ECE2"], ["#1F2127", "#D98E3C"]];

function tarjetaDeseo(d){
  var a = avanceDeseo(d);
  var s = semilla(d.id || d.titulo);
  var b = el("button", "deseo" + (d.logrado ? " logrado" : "") +
                       (d.foto ? "" : " letras"));
  if (d.foto){
    fondoDeseo(b, d);
  } else {
    /* Sin foto no es un hueco: es una pieza de solo tipografía, que en un
       tablero de verdad conviven con las fotos. */
    var pal = PALETAS[s % PALETAS.length];
    b.style.background = pal[0];
    b.style.color = pal[1];
  }
  if (d.logrado) b.appendChild(el("div", "sello", "logrado"));
  else if (a == null) b.appendChild(el("div", "pct falta", "ponle pasos"));
  else b.appendChild(el("div", "pct", Math.round(a * 100) + "%"));
  var c = el("div", "cont");
  c.appendChild(el("div", "tt", d.titulo || ""));
  if (d.porque) c.appendChild(el("div", "pq", d.porque));
  /* Lo que de verdad hace falta ver de un vistazo no es el 40%: es qué toca
     ahora. El tablero deja de ser un cuadro bonito y pasa a decirte algo. */
  var sig = proximoPaso(d);
  if (sig && !d.logrado){
    var txt = sig.t;
    if (sig.f){
      var dd = diasEntre(hoyISO(), sig.f);
      txt += " · " + (dd < 0 ? "se pasó por " + (-dd) + " d"
                    : dd === 0 ? "hoy" : "en " + dd + " d");
    }
    var sp = el("div", "sig" + (sig.f && diasEntre(hoyISO(), sig.f) < 0 ? " tarde" : ""), txt);
    c.appendChild(sp);
  }
  b.appendChild(c);
  if (!d.foto) c.style.color = "inherit";
  var ba = el("div", "barra");
  var in_ = el("i"); in_.style.width = (avanceOcero(d) * 100) + "%";
  ba.appendChild(in_); b.appendChild(ba);
  b.addEventListener("click", function(){ if (!ordenando) abrirDeseo(d.id); });

  /* Botón propio y visible. Tocar la pieza ya abría el editor, pero nada lo
     decía: en un tablero uno espera mirar, no que todo sea un botón. */
  var ed = el("span", "deseoed", "editar");
  b.appendChild(ed);
  return b;
}

/* ── leerlas todas, una por una ──────────────────────────────────────────
 * El libro no dice "ten un tablero": dice que lo leas y lo sientas todos los
 * días. El tablero suelto se mira dos segundos y se pasa de largo; una por
 * una, a pantalla completa y con su "por qué" delante, se lee de verdad.
 * Avanza con la flecha, con el espacio o tocando la pantalla, y lleva cuenta
 * para que se sepa cuánto falta y no se abandone a la mitad. */
var lecN = 0, lecLista = [];

function abrirLectura(){
  lecLista = (est.deseos || []).filter(function(d){ return !d.logrado; });
  if (!lecLista.length) lecLista = (est.deseos || []).slice();
  if (!lecLista.length) return;
  lecN = 0;
  document.getElementById("dLectura").showModal();
  pintarLectura();
}

function pintarLectura(){
  var c = document.getElementById("lecCuerpo");
  if (lecN >= lecLista.length){
    c.textContent = "";
    c.className = "leccuerpo fin";
    c.appendChild(el("div", "lecfin", "✦"));
    c.appendChild(el("div", "lectt", "Las leíste todas"));
    c.appendChild(el("div", "lecpq",
      "Son " + lecLista.length + ". Mañana otra vez: es lo único que el libro "
      + "pide todos los días."));
    document.getElementById("lecN").textContent = "";
    document.getElementById("lecSig").textContent = "Cerrar";
    return;
  }
  var d = lecLista[lecN];
  c.textContent = "";
  c.className = "leccuerpo";
  c.style.backgroundImage = d.foto ? "url(" + urlFoto(d.foto) + ")" : "";
  var velo = el("div", "lecvelo"); c.appendChild(velo);
  var caja = el("div", "lecin");
  caja.appendChild(el("div", "lectt", d.titulo || ""));
  if (d.porque) caja.appendChild(el("div", "lecpq", d.porque));
  var sig = proximoPaso(d);
  if (sig) caja.appendChild(el("div", "lecpaso", "lo siguiente · " + sig.t));
  c.appendChild(caja);
  document.getElementById("lecN").textContent = (lecN + 1) + " de " + lecLista.length;
  document.getElementById("lecSig").textContent = "Siguiente";
}

function avanzaLectura(){
  if (lecN >= lecLista.length){ document.getElementById("dLectura").close(); return; }
  lecN++; pintarLectura();
}
document.getElementById("lecSig").addEventListener("click", avanzaLectura);
document.getElementById("lecCuerpo").addEventListener("click", avanzaLectura);
document.getElementById("dLectura").addEventListener("keydown", function(e){
  if (e.key === " " || e.key === "ArrowRight" || e.key === "Enter"){
    e.preventDefault(); avanzaLectura();
  }
});

/* Ordenar a mano. Va con un botón que enciende el modo y no con "mantener
   pulsado" porque en el teléfono las dos cosas pelean: para que el dedo
   arrastre la pieza en vez de desplazar la página hay que apagar el scroll
   ANTES de que empiece el gesto, y eso no se puede decidir a mitad de un
   toque largo. Con el modo encendido queda claro qué hace cada toque. */
var ordenando = false;

function piezaBajo(grid, yo, x, y){
  var ns = grid.children;
  for (var i = 0; i < ns.length; i++){
    if (ns[i] === yo) continue;
    var r = ns[i].getBoundingClientRect();
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return ns[i];
  }
  return null;
}

function guardarOrden(grid){
  var mapa = {};
  (est.deseos || []).forEach(function(d){ mapa[d.id] = d; });
  var nuevo = [];
  Array.prototype.forEach.call(grid.children, function(n){
    var d = mapa[n.getAttribute("data-id")];
    if (d){ nuevo.push(d); delete mapa[d.id]; }
  });
  /* Lo que no estuviera en la pantalla no se pierde: va al final. */
  Object.keys(mapa).forEach(function(k){ nuevo.push(mapa[k]); });
  est.deseos = nuevo;
  guardar();
}

function arrastrable(nodo, grid){
  var vivo = false, px = 0, py = 0;

  nodo.addEventListener("pointerdown", function(e){
    if (e.button != null && e.button !== 0) return;
    vivo = true; px = e.clientX; py = e.clientY;
    try { nodo.setPointerCapture(e.pointerId); } catch (err){}
    nodo.classList.add("agarrada");
    e.preventDefault();
  });

  nodo.addEventListener("pointermove", function(e){
    if (!vivo) return;
    nodo.style.transform = "translate(" + (e.clientX - px) + "px," +
                           (e.clientY - py) + "px) scale(1.05)";
    var otro = piezaBajo(grid, nodo, e.clientX, e.clientY);
    if (!otro) return;
    var ns = Array.prototype.slice.call(grid.children);
    if (ns.indexOf(otro) < ns.indexOf(nodo)) grid.insertBefore(nodo, otro);
    else grid.insertBefore(nodo, otro.nextSibling);
    /* La pieza acaba de cambiar de sitio: si no se reinicia el origen, el
       desplazamiento se suma al salto y la pieza se va volando. */
    px = e.clientX; py = e.clientY;
    nodo.style.transform = "scale(1.05)";
  });

  function soltar(){
    if (!vivo) return;
    vivo = false;
    nodo.style.transform = "";
    nodo.classList.remove("agarrada");
    guardarOrden(grid);
  }
  nodo.addEventListener("pointerup", soltar);
  nodo.addEventListener("pointercancel", soltar);
}

function pintarLey(l){
  var ds = est.deseos || [];
  var h = el("h2", null, "Lo que estoy construyendo");
  var ord = el("button", "mas" + (ordenando ? " leer" : ""),
               ordenando ? "listo" : "ordenar");
  ord.addEventListener("click", function(){ ordenando = !ordenando; pintar(); });
  h.appendChild(ord);
  var leer = el("button", "mas leer", "leerlas todas");
  leer.addEventListener("click", function(){ abrirLectura(); });
  h.appendChild(leer);
  var mas = el("button", "mas", "+ agregar");
  mas.addEventListener("click", function(){ abrirDeseo(null); });
  h.appendChild(mas);
  l.appendChild(h);

  if (!ds.length){
    l.appendChild(el("p", "leyintro",
      "Acá va todo lo que quieres, escrito EN PRESENTE, como si ya fuera tuyo. " +
      "No «quiero un consultorio propio» sino «tengo mi consultorio propio». " +
      "Ponle una foto y los pasos para llegar: el avance de cada uno sale de " +
      "los pasos que vas marcando, no de una barra que muevas tú."));
    var tm = el("button", "vidbtn copiar", "Traer mis metas de los proyectos");
    tm.addEventListener("click", traerMetas);
    l.appendChild(tm);
    return;
  }

  var logrados = ds.filter(function(d){ return d.logrado; }).length;
  var medibles = ds.filter(function(d){ return avanceDeseo(d) != null; });
  var media = medibles.length
    ? medibles.reduce(function(s, d){ return s + avanceDeseo(d); }, 0) / medibles.length : 0;
  var tot = el("div", "leytotal");
  tot.appendChild(el("div", "n", medibles.length ? Math.round(media * 100) + "%" : "—"));
  var dd = el("div", "d");
  dd.appendChild(el("b", null, ds.length + (ds.length === 1 ? " cosa" : " cosas") +
    " en camino · " + logrados + (logrados === 1 ? " lograda" : " logradas")));
  dd.appendChild(el("span", null, medibles.length < ds.length
    ? (ds.length - medibles.length) + " sin pasos todavía · el avance sale de los pasos"
    : "Léelas en voz alta. En presente. Todos los días."));
  tot.appendChild(dd);
  l.appendChild(tot);

  if (ordenando){
    l.appendChild(el("div", "ordenaviso",
      "Arrastra las piezas al sitio que quieras. Se guarda solo. " +
      "Mientras ordenas, tocar una no la abre."));
  }

  /* El orden es el que él puso, y punto. Antes se ordenaba solo —primero lo
     más avanzado, los logrados al final— y eso hacía imposible un orden a
     mano: marcabas un paso y la pieza se mudaba sola. */
  var g = el("div", "leygrid" + (ordenando ? " ordenando" : ""));
  ds.forEach(function(d){
    var t = tarjetaDeseo(d);
    t.setAttribute("data-id", d.id);
    if (ordenando) arrastrable(t, g);
    g.appendChild(t);
  });
  l.appendChild(g);
}

/* Convierte las metas que ya escribió en los proyectos en deseos, sin
   duplicar las que ya estén. Le ahorra volver a teclear lo que ya dijo. */
function traerMetas(){
  var ya = (est.deseos || []).map(function(d){ return (d.titulo || "").toLowerCase(); });
  var nuevas = est.items.filter(function(i){
    return i.tipo === "meta" && ya.indexOf((i.titulo || "").toLowerCase()) < 0;
  });
  if (!nuevas.length){ aviso("no hay metas nuevas que traer"); return; }
  nuevas.forEach(function(i){
    est.deseos.push({ id: uid("d"), titulo: i.titulo, porque: i.cuerpo || "",
                      foto: "", pasos: [], logrado: i.estado === "hecha", logradoEl: "" });
  });
  guardar(); pintar();
  aviso(nuevas.length + " metas traídas · ponles foto y pasos");
}

/* ───────── mi día ─────────
 *
 * Dos cosas que no estaban en ninguna parte del app: cómo está él, y los
 * hábitos que sostienen todo lo demás. El resto de pantallas miden el
 * negocio; esta mide a la persona que lo lleva.
 */
var AREAS = [
  ["salud",     "Salud"],      ["dinero",   "Dinero"],
  ["trabajo",   "Trabajo"],    ["familia",  "Familia"],
  ["descanso",  "Descanso"],   ["mente",    "Mente"],
  ["aprender",  "Aprender"],   ["diversion","Diversión"]
];

var HABITOS_BASE = [
  { id: "agua",    nombre: "Agua",              tipo: "contador", meta: 8,  ico: "💧" },
  { id: "dormir",  nombre: "Dormir",            tipo: "horas",    meta: 7,  ico: "😴" },
  { id: "banarme", nombre: "Bañarme",           tipo: "si",       meta: 1,  ico: "🚿" },
  { id: "emilia",  nombre: "Bañar a Emilia",    tipo: "si",       meta: 1,  ico: "👶" },
  { id: "mover",   nombre: "Entrenar",          tipo: "si",       meta: 1,  ico: "🏃" },
  { id: "leer",    nombre: "Leer",              tipo: "si",       meta: 1,  ico: "📖" },
  { id: "correo",  nombre: "Revisar el correo", tipo: "si",       meta: 1,  ico: "📧" },
  { id: "finanzas",nombre: "Actualizar finanzas", tipo: "si",     meta: 1,  ico: "💰" },
  { id: "video",   nombre: "Subir el video de Mes Cero", tipo: "si", meta: 1, ico: "🎬" },
  { id: "pantalla",nombre: "Primera hora sin celular",  tipo: "si", meta: 1, ico: "📵" }
];
var HABITOS_V = 2;   // subir esto suma los nuevos sin tocar los suyos

function habitos(){
  if (!est.habitos || !est.habitos.length){
    est.habitos = JSON.parse(JSON.stringify(HABITOS_BASE));
    est.habitosV = HABITOS_V;
  } else if ((est.habitosV || 1) < HABITOS_V){
    /* Se añaden los que falten y NO se tocan los suyos: si borró uno a
       propósito, volver a ponérselo cada vez que yo amplíe la lista sería
       pelearme con él. Por eso la versión se guarda una sola vez. */
    var hay = {};
    est.habitos.forEach(function(h){ hay[h.id] = 1; });
    HABITOS_BASE.forEach(function(h){
      if (!hay[h.id]) est.habitos.push(JSON.parse(JSON.stringify(h)));
    });
    est.habitosV = HABITOS_V;
  }
  return est.habitos;
}
function diaDe(f){ est.dias = est.dias || {}; return (est.dias[f] = est.dias[f] || {}); }

/* ── qué día se está anotando ────────────────────────────────────────────
 * Un hábito no se cumple cuando uno lo anota: se cumple cuando uno lo hace.
 * Si tomaste los ocho vasos el martes y te acordaste de marcarlo el
 * miércoles, obligarte a que el martes quede en cero vuelve la tira un
 * registro de tu memoria y no de tu vida, y la racha se rompe por nada.
 * Por eso Mi día se puede mover de fecha. Hacia adelante no: marcar mañana
 * lo que todavía no hiciste es la única forma de que esto deje de servir. */
var diaVer = null;
function diaMirado(){ return diaVer || hoyISO(); }

function masDias(f, n){
  var d = new Date(f + "T12:00:00");
  d.setDate(d.getDate() + n);
  return d.getFullYear() + "-" + _dd(d.getMonth() + 1) + "-" + _dd(d.getDate());
}

function nombreDia(f){
  if (f === hoyISO()) return "Hoy";
  if (f === masDias(hoyISO(), -1)) return "Ayer";
  var t = new Date(f + "T12:00:00")
    .toLocaleDateString("es-PE", { weekday: "long", day: "numeric", month: "long" });
  return t.charAt(0).toUpperCase() + t.slice(1);
}
function valHabito(f, id){ return +((est.dias || {})[f] || {})[id] || 0; }
function cumplido(h, v){ return h.tipo === "si" ? v >= 1 : v >= (+h.meta || 1); }

/* ── los días en que toca cada hábito ────────────────────────────────────
 * "Escribir a Pacientes" es de lunes a viernes. Sin esto, el domingo contaba
 * como fallado: la tira salía con huecos que no eran huecos y la racha se
 * rompía cada fin de semana sin que Diego hiciera nada mal. Un hábito que te
 * castiga por cumplirlo se termina borrando.
 *
 * h.sem es una lista de días (0 domingo … 6 sábado). Sin h.sem = todos los
 * días, que es como nacieron los doce que ya tiene. */
var DIAS_SEM = [["L",1],["M",2],["X",3],["J",4],["V",5],["S",6],["D",0]];

function diaSemana(f){ return new Date(f + "T12:00:00").getDay(); }

function toca(h, f){
  if (!h.sem || !h.sem.length) return true;
  return h.sem.indexOf(diaSemana(f)) !== -1;
}

/* Los que tocan ese día, que es sobre los que se cuenta y se puntúa. */
function habitosDe(f){
  return habitos().filter(function(h){ return toca(h, f); });
}

function nombraSem(h){
  if (!h.sem || !h.sem.length || h.sem.length === 7) return "";
  var s = h.sem.slice().sort();
  if (s.join() === "1,2,3,4,5") return "lun a vie";
  if (s.join() === "0,6") return "fines de semana";
  return DIAS_SEM.filter(function(x){ return s.indexOf(x[1]) !== -1; })
                 .map(function(x){ return x[0]; }).join(" ");
}

/* La racha cuenta hacia atrás desde ayer y se corta en el primer día que
   falte. Hoy no cuenta en contra: a las nueve de la mañana todavía no ha
   fallado nadie, y una racha que se rompe sola al amanecer no motiva. */
function rachaHabito(h){
  var n = 0, d = new Date(), saltados = 0;
  d.setDate(d.getDate() - 1);
  for (var i = 0; i < 400; i++){
    var f = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    /* Un día en que no tocaba no suma ni corta: se pasa de largo. Así un
       hábito de lunes a viernes mantiene la racha a través del domingo. */
    if (!toca(h, f)){
      d.setDate(d.getDate() - 1);
      if (++saltados > 14) break;   // ni un hábito de un solo día se busca eterno
      continue;
    }
    saltados = 0;
    if (!cumplido(h, valHabito(f, h.id))) break;
    n++; d.setDate(d.getDate() - 1);
  }
  var hoy = hoyISO();
  if (toca(h, hoy) && cumplido(h, valHabito(hoy, h.id))) n++;
  return n;
}

/* La rueda, dibujada en SVG a mano. Un polígono de ocho puntas donde cada
   punta va a su nota: de un vistazo se ve qué lado de la vida está hundido,
   que es justo para lo que sirve el ejercicio. */
function dibujarRueda(valores, lado){
  var ns = "http://www.w3.org/2000/svg";
  var svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 " + lado + " " + lado);
  svg.setAttribute("width", "100%");
  var cx = lado / 2, cy = lado / 2, R = lado * 0.34;

  function punto(i, v){
    var a = (Math.PI * 2 * i / AREAS.length) - Math.PI / 2;
    var r = R * Math.max(0.04, v / 10);
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
  }
  [2, 4, 6, 8, 10].forEach(function(n){
    var c = document.createElementNS(ns, "circle");
    c.setAttribute("cx", cx); c.setAttribute("cy", cy);
    c.setAttribute("r", R * n / 10);
    c.setAttribute("fill", "none");
    c.setAttribute("stroke", n === 10 ? "#3B3F49" : "#2A2C33");
    svg.appendChild(c);
  });
  AREAS.forEach(function(a, i){
    var ang = (Math.PI * 2 * i / AREAS.length) - Math.PI / 2;
    var ln = document.createElementNS(ns, "line");
    ln.setAttribute("x1", cx); ln.setAttribute("y1", cy);
    ln.setAttribute("x2", cx + Math.cos(ang) * R);
    ln.setAttribute("y2", cy + Math.sin(ang) * R);
    ln.setAttribute("stroke", "#2A2C33");
    svg.appendChild(ln);

    var tx = document.createElementNS(ns, "text");
    var rr = R * 1.22;
    tx.setAttribute("x", cx + Math.cos(ang) * rr);
    tx.setAttribute("y", cy + Math.sin(ang) * rr);
    tx.setAttribute("fill", "#968E80");
    tx.setAttribute("font-size", Math.round(lado * 0.042));
    tx.setAttribute("text-anchor", Math.abs(Math.cos(ang)) < 0.3 ? "middle"
                                 : (Math.cos(ang) > 0 ? "start" : "end"));
    tx.setAttribute("dominant-baseline", "middle");
    tx.textContent = a[1];
    svg.appendChild(tx);
  });

  var pts = AREAS.map(function(a, i){ return punto(i, +valores[a[0]] || 0).join(","); });
  var pol = document.createElementNS(ns, "polygon");
  pol.setAttribute("points", pts.join(" "));
  pol.setAttribute("fill", "rgba(232,178,92,.26)");
  pol.setAttribute("stroke", "#E8B25C");
  pol.setAttribute("stroke-width", "2.5");
  pol.setAttribute("stroke-linejoin", "round");
  svg.appendChild(pol);

  AREAS.forEach(function(a, i){
    var p = punto(i, +valores[a[0]] || 0);
    var c = document.createElementNS(ns, "circle");
    c.setAttribute("cx", p[0]); c.setAttribute("cy", p[1]);
    c.setAttribute("r", 4); c.setAttribute("fill", "#E8B25C");
    svg.appendChild(c);
  });
  return svg;
}

/* El recuadro de Inicio. Existe porque entrar a otra pantalla para marcar
   que te bañaste es exactamente el trámite que hace que nadie marque nada.
   Acá se tacha de un toque, sin salir de la primera pantalla. */
function widgetHoy(){
  var hoy = hoyISO(), dia = diaDe(hoy), hs = habitosDe(hoy);
  var caja = el("div", "ladohoy");
  var cab = el("div", "lhcab");
  var hechos = hs.filter(function(h){ return cumplido(h, +dia[h.id] || 0); }).length;
  cab.appendChild(el("b", null, "Hoy"));
  cab.appendChild(el("span", "lhn", hechos + "/" + hs.length));
  var ir = el("button", "lhver", "ajustar");
  ir.addEventListener("click", function(){ pestana = "dia"; diaVer = null; pintar(); window.scrollTo(0,0); });
  cab.appendChild(ir);
  caja.appendChild(cab);

  hs.forEach(function(h){
    var v = +dia[h.id] || 0, ok = cumplido(h, v);

    /* El agua va como vasos que se tocan, no como un +/-: ocho vasos
       dibujados se leen de un vistazo y marcarlos cuesta un dedo. */
    if (h.tipo === "contador" && h.meta <= 12){
      var f = el("div", "lhfila agua");
      f.appendChild(el("span", "lhico", h.ico || "•"));
      var col = el("div", "lhmid");
      col.appendChild(el("div", "lhnom" + (ok ? " ok" : ""), h.nombre));
      var vasos = el("div", "lhvasos");
      for (var i = 1; i <= h.meta; i++){
        (function(n){
          var b = el("button", "vaso" + (n <= v ? " lleno" : ""));
          b.title = n + " de " + h.meta;
          b.addEventListener("click", function(){
            dia[h.id] = (v === n ? n - 1 : n); guardar(); pintar();
          });
          vasos.appendChild(b);
        })(i);
      }
      col.appendChild(vasos);
      f.appendChild(col);
      f.appendChild(el("span", "lhcuenta", v + "/" + h.meta));
      caja.appendChild(f);
      return;
    }

    if (h.tipo === "horas"){
      var f2 = el("div", "lhfila");
      f2.appendChild(el("span", "lhico", h.ico || "•"));
      f2.appendChild(el("div", "lhmid", null));
      f2.lastChild.appendChild(el("div", "lhnom" + (ok ? " ok" : ""), h.nombre));
      var acc = el("div", "lhacc");
      [["−", -0.5], ["+", 0.5]].forEach(function(x){
        var b = el("button", "lhb", x[0]);
        b.addEventListener("click", function(){
          dia[h.id] = Math.max(0, Math.round((v + x[1]) * 2) / 2); guardar(); pintar();
        });
        acc.appendChild(b);
      });
      acc.appendChild(el("span", "lhcuenta", v + "h"));
      f2.appendChild(acc);
      caja.appendChild(f2);
      return;
    }

    var f3 = el("button", "lhfila toca" + (ok ? " ok" : ""));
    f3.appendChild(el("span", "lhico", h.ico || "•"));
    f3.appendChild(el("div", "lhmid", null));
    f3.lastChild.appendChild(el("div", "lhnom" + (ok ? " ok" : ""), h.nombre));
    f3.appendChild(el("span", "lhmk" + (ok ? " ok" : ""), ok ? "✓" : ""));
    f3.addEventListener("click", function(){
      dia[h.id] = ok ? 0 : 1; guardar(); pintar();
    });
    caja.appendChild(f3);
  });
  return caja;
}

function pintarMiDia(l){
  var hoy = hoyISO();
  est.rueda = est.rueda || {};
  var val = est.rueda.areas = est.rueda.areas || {};
  /* Las ocho barras arrancaban en 0 y el polígono salía aplastado: una rueda
     sin responder decía "tu vida es un cero". Lo no respondido se DIBUJA en 5
     —el centro— pero no se guarda ni cuenta hasta que él mueve la barra. */
  function nota(a){ return val[a] == null ? 5 : +val[a]; }
  function dibujo(){
    var o = {};
    AREAS.forEach(function(a){ o[a[0]] = nota(a[0]); });
    return o;
  }

  /* ── la rueda ── */
  var h = el("h2", null, "Tu rueda de la vida");
  l.appendChild(h);
  l.appendChild(el("p", "leyintro",
    "Ponle nota del 0 al 10 a cada lado de tu vida, sin pensarlo mucho. " +
    "No es para sacar buena nota: es para ver de un vistazo qué lado está hundido."));

  var caja = el("div", "ruedacaja");
  var lienzoR = el("div", "ruedasvg");
  function repintarRueda(){
    lienzoR.textContent = "";
    lienzoR.appendChild(dibujarRueda(dibujo(), 400));
  }
  repintarRueda();
  caja.appendChild(lienzoR);

  var barras = el("div", "ruedabarras");
  AREAS.forEach(function(a){
    var f = el("div", "rfila");
    f.appendChild(el("span", "ret", a[1]));
    var r = document.createElement("input");
    r.type = "range"; r.min = 0; r.max = 10; r.step = 1;
    r.value = nota(a[0]);
    var n = el("span", "rnum", String(r.value));
    r.addEventListener("input", function(){
      val[a[0]] = +r.value; n.textContent = r.value; repintarRueda();
    });
    r.addEventListener("change", function(){
      est.rueda.fecha = hoy; guardar();
    });
    f.appendChild(r); f.appendChild(n);
    barras.appendChild(f);
  });
  caja.appendChild(barras);
  l.appendChild(caja);

  /* El promedio y "lo más hundido" solo salen con la rueda completa: con tres
     lados respondidos el más bajo es el azar, no un diagnóstico. */
  var faltan = AREAS.filter(function(a){ return val[a[0]] == null; });
  if (faltan.length){
    l.appendChild(el("div", "ruedapie",
      faltan.length === AREAS.length
        ? "Todavía sin responder. Mueve las ocho barras: treinta segundos."
        : "Te faltan " + faltan.length + ": " +
          faltan.map(function(a){ return a[1]; }).join(", ") + "."));
  } else {
    var notas = AREAS.map(function(a){ return +val[a[0]]; });
    var media = notas.reduce(function(s, x){ return s + x; }, 0) / notas.length;
    var peor = AREAS[notas.indexOf(Math.min.apply(null, notas))];
    l.appendChild(el("div", "ruedapie",
      "Promedio " + media.toFixed(1) + " de 10. Lo más hundido: " + peor[1] +
      ". Ahí es donde un cambio chico se nota más."));
  }

  /* ── los hábitos del día ── */
  var fv = diaMirado(), esHoy = fv === hoy;

  var h2 = el("h2", null, nombreDia(fv));
  var masH = el("button", "mas", "+ hábito");
  masH.addEventListener("click", function(){ abrirHabito(null); });
  h2.appendChild(masH);
  l.appendChild(h2);

  var nav = el("div", "dianav");
  var atras = el("button", "dianavb", "‹ día anterior");
  atras.addEventListener("click", function(){
    diaVer = masDias(fv, -1); pintar();
  });
  nav.appendChild(atras);
  var ade = el("button", "dianavb", "día siguiente ›");
  /* Hacia adelante solo hasta hoy. */
  ade.disabled = esHoy;
  ade.addEventListener("click", function(){
    var n = masDias(fv, 1);
    diaVer = (n === hoy) ? null : n;
    pintar();
  });
  nav.appendChild(ade);
  if (!esHoy){
    var vhoy = el("button", "dianavb ahora", "volver a hoy");
    vhoy.addEventListener("click", function(){ diaVer = null; pintar(); });
    nav.appendChild(vhoy);
  }
  l.appendChild(nav);

  /* Que no se marque ayer creyendo que es hoy: el aviso es el seguro. */
  if (!esHoy){
    l.appendChild(el("div", "diaotro",
      "Estás anotando " + nombreDia(fv).toLowerCase() +
      ", no hoy. Lo que marques aquí cuenta para ese día y la racha se recalcula sola."));
  }

  var dia = diaDe(fv);
  var tocan = habitosDe(fv), hoyNo = habitos().length - tocan.length;
  var caja2 = el("div", "habitos");
  tocan.forEach(function(hb){
    var v = +dia[hb.id] || 0;
    var ok = cumplido(hb, v);
    var f = el("div", "hab" + (ok ? " ok" : ""));
    var ico = el("button", "hico tocable", hb.ico || "•");
    ico.title = "Cambiar nombre, emoji o medida";
    ico.addEventListener("click", function(){ abrirHabito(hb.id); });
    f.appendChild(ico);

    var mid = el("button", "hmid tocable");
    mid.addEventListener("click", function(){ abrirHabito(hb.id); });
    mid.appendChild(el("div", "hnom", hb.nombre));
    var r = rachaHabito(hb);
    mid.appendChild(el("div", "hsub",
      hb.tipo === "si" ? (ok ? "hecho" : "pendiente")
      : v + (hb.tipo === "horas" ? " h" : "") + " de " + hb.meta +
        (hb.tipo === "contador" ? "" : " h")));
    f.appendChild(mid);

    if (r > 0){
      var ra = el("span", "hracha", "🔥 " + r);
      ra.title = r + (r === 1 ? " día seguido" : " días seguidos");
      f.appendChild(ra);
    }

    var acc = el("div", "hacc");
    if (hb.tipo === "si"){
      var b = el("button", "hmk" + (ok ? " ok" : ""), ok ? "✓" : "");
      b.addEventListener("click", function(){
        dia[hb.id] = ok ? 0 : 1; guardar(); pintar();
      });
      acc.appendChild(b);
    } else {
      var paso = hb.tipo === "horas" ? 0.5 : 1;
      [["−", -paso], ["+", paso]].forEach(function(x){
        var b = el("button", "hbtn", x[0]);
        b.addEventListener("click", function(){
          dia[hb.id] = Math.max(0, Math.round((v + x[1]) * 2) / 2);
          guardar(); pintar();
        });
        acc.appendChild(b);
      });
    }
    f.appendChild(acc);
    caja2.appendChild(f);
  });
  l.appendChild(caja2);

  var hechos = tocan.filter(function(hb){ return cumplido(hb, +dia[hb.id] || 0); }).length;
  l.appendChild(el("div", "ruedapie",
    hechos + " de " + tocan.length + (esHoy ? " hoy." : " ese día.") +
    (tocan.length && hechos === tocan.length ? "  Día completo." : "") +
    (hoyNo ? "  " + hoyNo + (hoyNo === 1 ? " hábito no toca" : " hábitos no tocan") +
             " este día; siguen ahí." : "")));

  /* ── las últimas dos semanas, HÁBITO POR HÁBITO ──
     La tira del total decía "4 de 11" y nada más: no se veía CUÁL se sostiene
     y cuál se abandona siempre, que es justo lo que hay que mirar para quitar
     un hábito o cambiarlo de hora. */
  var fechas = [];
  for (var i = 13; i >= 0; i--){
    var dd = new Date(); dd.setDate(dd.getDate() - i);
    fechas.push(new Date(dd.getTime() - dd.getTimezoneOffset() * 60000)
                  .toISOString().slice(0, 10));
  }
  l.appendChild(el("div", "leyrot", "últimas dos semanas"));
  var tabla = el("div", "habhist");
  habitos().forEach(function(hb){
    var fila = el("div", "hhfila");
    fila.appendChild(el("span", "hhico", hb.ico || "•"));
    var tira = el("div", "hhtira");
    var n = 0, deCuantos = 0;
    fechas.forEach(function(f){
      /* Día que no tocaba: casilla apagada, ni verde ni hueco. Contarlo como
         fallo es exactamente el error que esto viene a arreglar. */
      if (!toca(hb, f)){
        var nt = el("button", "hdia notoca" + (f === fv ? " mirado" : ""));
        nt.type = "button";
        nt.title = hb.nombre + " · " + nombreDia(f) + " · no toca";
        nt.addEventListener("click", function(){
          diaVer = (f === hoy) ? null : f; pintar(); window.scrollTo(0, 0);
        });
        tira.appendChild(nt);
        return;
      }
      deCuantos++;
      var ok = cumplido(hb, valHabito(f, hb.id));
      if (ok) n++;
      /* Tocar la casilla lleva a ese día. Es el gesto natural: uno ve el
         hueco del martes y lo toca, en vez de contar flechas hacia atrás. */
      var c = el("button", "hdia" + (ok ? " si" : "") +
                           (f === hoy ? " hoy" : "") + (f === fv ? " mirado" : ""));
      c.type = "button";
      c.title = hb.nombre + " · " + nombreDia(f) + (ok ? " · hecho" : " · no") +
                "\nTócalo para anotar ese día";
      c.addEventListener("click", function(){
        diaVer = (f === hoy) ? null : f;
        pintar(); window.scrollTo(0, 0);
      });
      tira.appendChild(c);
    });
    fila.appendChild(tira);
    var et = el("span", "hhn", n + "/" + deCuantos);
    var ns = nombraSem(hb);
    if (ns) et.title = hb.nombre + " · solo " + ns;
    fila.appendChild(et);
    tabla.appendChild(fila);
  });
  l.appendChild(tabla);
  l.appendChild(el("div", "ruedapie",
    "Un hábito en 0 de 14 no es falta de disciplina: casi siempre está mal " +
    "puesto. Cámbialo de hora, hazlo más chico, o quítalo."));
}

/* ───────── el cuadro de un hábito ─────────
 *
 * Antes esto eran tres prompt() seguidos y el emoji no se podía elegir: todo
 * hábito suyo nacía con un punto y había que pedírmelo a mí para cambiarlo.
 * Sirve igual para crear y para editar, incluidos los diez que vienen puestos.
 */
/* El catálogo entero, por categorías y con buscador en español.
   Antes eran 38 elegidos a dedo. El problema no era la cantidad sino que
   el hábito de uno casi nunca estaba: si quieres marcar "tocar guitarra"
   no hay nada parecido en 38 iconos y toca pegarlo a mano desde otro lado.
   Cada entrada es "emoji y sus palabras"; de ahí sale la búsqueda. */
var EMOCAT = [
["Salud", "💧 agua tomar vaso|😴 dormir sueno descanso|🛌 cama siesta acostarse|🧘 meditar yoga calma|🧠 mente cerebro cabeza|💊 pastilla medicina remedio|💉 vacuna inyeccion|🩺 doctor salud consulta|🦷 diente muela dental|🪥 cepillo dientes lavar|🧴 crema protector piel|🚿 ducha banarse|🛁 tina bano|🧼 jabon lavar manos|👁️ ojo vista|🦴 hueso|🫀 corazon organo|🫁 pulmon respirar|🩹 curita herida|🤒 enfermo fiebre|🤧 resfrio estornudo|😷 mascarilla|🩸 sangre|⚖️ peso balanza|🚭 no fumar dejar cigarro|🍺 alcohol cerveza|🚽 bano|🦻 audifono oido|🍃 respirar aire|🧷 aguja costura"],
["Deporte", "🏃 correr trote|🚶 caminar paso|🥾 caminata excursion|🏋️ pesas gimnasio|🤸 ejercicio gimnasia|🧗 escalar|🚴 bicicleta ciclismo|🏊 nadar natacion|⚽ futbol pelota|🏀 basquet|🎾 tenis|🏐 voley|🏓 pingpong|🥊 box pelea|🥋 karate artes marciales|🏸 badminton|⛳ golf|🎣 pescar|🏄 surf|⛷️ esqui|🏂 snowboard|🤾 handball|🛹 patineta|🥇 medalla oro primero|🏆 copa trofeo ganar|🎽 camiseta deporte|👟 zapatilla correr|💪 fuerza musculo|🧎 estirar|🤼 equipo luchar"],
["Comida", "🥗 ensalada verde|🍎 manzana fruta|🍌 platano|🍊 naranja|🍓 fresa|🍇 uva|🍉 sandia|🥑 palta aguacate|🥦 brocoli verdura|🥕 zanahoria|🌽 choclo maiz|🥔 papa|🍅 tomate|🥚 huevo|🥛 leche|🧀 queso|🍞 pan|🍚 arroz|🍗 pollo|🥩 carne|🐟 pescado|🍤 frito tempura|🍲 sopa caldo|🍝 pasta fideos|🍕 pizza|🍔 hamburguesa|🌮 taco|🍟 papas fritas|🍫 chocolate|🍬 dulce caramelo|🍰 torta pastel|🍦 helado|🍪 galleta|☕ cafe|🍵 te infusion|🧃 jugo|🥤 gaseosa bebida|🍷 vino|🥜 mani frutos secos|🍽️ comer plato|🥄 cuchara|🔪 cocinar cuchillo|🧊 hielo|🧂 sal"],
["Casa", "🏠 casa hogar|🛏️ cama tender|🧹 barrer limpiar|🧺 ropa lavar canasta|👕 ropa camisa|👖 pantalon|🧦 medias|👞 zapato|🪣 balde limpieza|🧯 extintor|🔧 arreglar llave|🔨 martillo|🪛 destornillador|🪜 escalera|🪴 planta maceta regar|🌱 brote sembrar|🚪 puerta|🪟 ventana|🛋️ sala sofa|🖼️ cuadro|🕯️ vela|💡 luz foco|🔌 enchufe|🗑️ basura|📦 caja orden|🧰 herramientas|🛒 compras mercado|🧾 recibo boleta|🔑 llave|🐕 perro pasear|🐈 gato|🐠 pez pecera|🛋 silla descansar"],
["Trabajo", "💼 trabajo maletin|💻 computadora laptop|⌨️ teclado escribir|🖥️ monitor|🖱️ mouse|🖨️ imprimir|📧 correo email|📨 enviar mensaje|📞 llamar telefono|📱 celular|📵 sin celular apagar|📝 anotar nota|✍️ escribir|📖 leer libro|📚 libros estudiar|📒 cuaderno|📋 lista tareas|✅ hecho listo|☑️ marcar|📅 calendario fecha|🗓️ agenda planear|⏰ alarma despertar|⏱️ cronometro tiempo|⌛ reloj arena|📊 grafico datos|📈 subir crecer|📉 bajar caer|🎯 meta objetivo|🧮 calcular cuentas|🔍 buscar revisar|📌 fijar pin|📎 clip|🗂️ archivar carpeta|🏢 oficina|🎓 estudiar grado|🗣️ hablar presentar|🎤 microfono cantar|🎬 video grabar|📸 foto camara|📹 filmar|🎥 cine|✏️ lapiz|🖊️ lapicero|🖌️ pintar brocha|⚙️ ajustes|🧪 probar test|🔬 investigar microscopio|💬 conversar chat"],
["Dinero", "💰 dinero plata ahorro|💵 billete dolar|🪙 moneda sol|💳 tarjeta credito|🏦 banco|🧾 recibo factura|💸 gastar pagar|🤑 ganar plata|🏧 cajero|🛍️ compra tienda|🎁 regalo|💲 dolar signo|💴 yen|💶 euro|💷 libra|📝 contrato firmar|📈 invertir subir|📊 presupuesto"],
["Animo", "😀 feliz sonrisa|😄 alegre reir|😊 contento|🙂 bien|😌 tranquilo calma|🥰 amor carino|😍 encanta|🤩 asombro genial|😎 chevere lentes|🤗 abrazo|🤔 pensar duda|😐 normal igual|😕 confundido|😢 triste llorar|😭 llanto|😤 molesto|😡 enojo rabia|😱 susto|😨 miedo|😰 ansiedad nervios|🥱 bostezo cansancio|🤯 explotar abrumado|🥳 celebrar fiesta|😇 santo|🙏 gracias rezar orar|❤️ corazon amor|🧡 corazon naranja|💛 corazon amarillo|💚 corazon verde|💙 corazon azul|💜 corazon morado|🖤 corazon negro|💔 roto corazon|✨ brillo magia|🔥 fuego racha|⭐ estrella|🌟 destacar|👍 bien aprobado|👎 mal|👏 aplauso|🙌 celebrar manos|✊ puno animo|🤞 suerte dedos|👌 ok perfecto|🤝 acuerdo trato"],
["Naturaleza", "☀️ sol dia manana|🌙 luna noche|🌞 sol cara|🌝 luna llena|⛅ nublado|☁️ nube|🌧️ lluvia|⛈️ tormenta|❄️ frio nieve|🌈 arcoiris|🌊 mar ola|🏔️ montana|🌋 volcan|🏜️ desierto|🏖️ playa|🌳 arbol|🌲 pino|🌴 palmera|🍀 trebol suerte|🌸 flor|🌻 girasol|🌹 rosa|🌿 hierba|🐦 pajaro|🦋 mariposa|🐝 abeja|🐢 tortuga|🐇 conejo|🐘 elefante|🦁 leon|🐬 delfin|🐳 ballena|🐎 caballo|🌍 mundo tierra|🪐 planeta|⚡ energia rayo|💨 viento aire|🌊 agua mar"],
["Viaje", "✈️ avion viaje|🚗 auto carro|🚌 bus|🚕 taxi|🚲 bicicleta|🛵 moto scooter|🚆 tren|🚇 metro|🚢 barco|🚀 cohete lanzar|🧳 maleta viaje|🗺️ mapa|🧭 brujula rumbo|📍 lugar ubicacion|🏨 hotel|⛺ carpa camping|🎡 parque|🎢 montana rusa|🛂 migraciones|🎫 entrada ticket|⛽ gasolina|🅿️ estacionar|🚦 semaforo|🛣️ carretera ruta|🏝️ isla vacaciones"],
["Cosas", "🎵 musica nota|🎶 cancion|🎧 audifonos escuchar|🎸 guitarra|🎹 piano teclado|🥁 bateria tambor|🎺 trompeta|🎻 violin|🎮 videojuego|🕹️ juego palanca|🎲 dado azar|♟️ ajedrez|🧩 rompecabezas|🎨 arte pintar|🧵 coser hilo|🧶 tejer lana|🪡 aguja coser|🎭 teatro|🎪 circo|📺 television|📻 radio|🔭 telescopio|🔋 bateria cargar|🔦 linterna|🧲 iman|⚗️ quimica|🛡️ escudo proteger|🗝️ llave vieja|🔒 cerrar candado|🔓 abrir|🎈 globo|🎉 fiesta|🎂 cumpleanos torta|💍 anillo|👑 corona|💎 diamante|🪞 espejo|🧸 peluche|🪁 cometa|📿 rosario|🧿 amuleto"],
["Simbolos", "✅ listo hecho|❌ no error|⭕ circulo|❗ importante|❓ duda pregunta|➕ mas sumar|➖ menos restar|✖️ por multiplicar|➗ dividir|🔁 repetir|🔂 una vez|🔄 actualizar|▶️ empezar|⏸️ pausa|⏹️ parar|⏭️ siguiente|⬆️ subir arriba|⬇️ bajar abajo|➡️ derecha|⬅️ izquierda|🔔 aviso campana|🔕 silencio|♻️ reciclar|⚠️ cuidado|🚫 prohibido|💯 cien perfecto|🆕 nuevo|🆗 ok|🔠 letras|🔢 numeros|1️⃣ uno|2️⃣ dos|3️⃣ tres|⏳ tiempo|⌚ reloj|🕐 hora|💤 dormir zzz|🏁 meta final|⚪ punto"]
];

/* De ahí se arma lo plano: la lista para pintar y las palabras para buscar. */
var EMOJIS = [];
var EMOPAL = {};
EMOCAT.forEach(function(c){
  c[2] = [];
  c[1].split("|").forEach(function(t){
    var ps = t.trim().split(/\s+/);
    var e = ps.shift();
    if (!EMOPAL[e]) EMOJIS.push(e);
    EMOPAL[e] = (EMOPAL[e] ? EMOPAL[e] + " " : "") + ps.join(" ");
    c[2].push(e);
  });
});
var TIPOS_HAB = [["si","sí o no"],["contador","contar"],["horas","horas"]];
var habEd = null;

function abrirHabito(id){
  var h = id ? habitos().find(function(x){ return x.id === id; }) : null;
  habEd = h ? JSON.parse(JSON.stringify(h))
            : { id: uid("h"), nombre: "", tipo: "si", meta: 1, ico: "✅" };
  document.getElementById("hbTit").textContent = h ? "Editar hábito" : "Hábito nuevo";
  document.getElementById("hbNombre").value = habEd.nombre;
  document.getElementById("hbIco").value = habEd.ico || "";
  document.getElementById("hbMeta").value = habEd.meta || 1;
  document.getElementById("hbBorrar").style.display = h ? "" : "none";
  emoCat = "Todos"; emoQ = ""; document.getElementById("hbBusca").value = "";
  pintarEmojis(); pintarTipos(); pintarSem();
  document.getElementById("dHabito").showModal();
}

var emoCat = "Todos", emoQ = "";

/* Buscar sin tildes: nadie escribe "limon" con tilde en un buscador, y
   quien la escribe tampoco debería quedarse sin resultados. */
function sinTildes(t){
  return t.normalize ? t.normalize("NFD").replace(/[\u0300-\u036f]/g, "") : t;
}

function pintarEmojis(){
  pintarEmoCats();
  var c = document.getElementById("hbEmojis");
  c.textContent = "";
  var q = sinTildes(emoQ.toLowerCase()).trim();
  var lista;
  if (q){
    lista = EMOJIS.filter(function(e){
      return sinTildes(EMOPAL[e]).indexOf(q) !== -1;
    });
  } else if (emoCat === "Todos"){
    lista = EMOJIS;
  } else {
    var cat = EMOCAT.filter(function(x){ return x[0] === emoCat; })[0];
    lista = cat ? cat[2] : EMOJIS;
  }
  if (!lista.length){
    c.appendChild(el("div", "emovacio", "Ninguno con «" + emoQ + "». Ponlo a mano arriba."));
    return;
  }
  var puesto = null;
  lista.forEach(function(e){
    var b = el("button", "emobtn" + (e === habEd.ico ? " puesta" : ""), e);
    b.type = "button";
    b.title = EMOPAL[e] || "";
    if (e === habEd.ico) puesto = b;
    b.addEventListener("click", function(){
      habEd.ico = e;
      document.getElementById("hbIco").value = e;
      pintarEmojis();
    });
    c.appendChild(b);
  });
  /* Con cuarenta iconos el elegido se veía; con cuatrocientos puede estar
     a diez vueltas de rueda y uno no sabe cuál tiene puesto. */
  if (puesto && puesto.scrollIntoView) puesto.scrollIntoView({ block: "nearest" });
}

function pintarEmoCats(){
  var c = document.getElementById("hbCats");
  if (!c) return;
  c.textContent = "";
  ["Todos"].concat(EMOCAT.map(function(x){ return x[0]; })).forEach(function(n){
    var b = el("button", "emocat" + (n === emoCat && !emoQ ? " puesta" : ""), n);
    b.type = "button";
    b.addEventListener("click", function(){
      emoCat = n; emoQ = "";
      document.getElementById("hbBusca").value = "";
      pintarEmojis();
    });
    c.appendChild(b);
  });
}

document.getElementById("hbBusca").addEventListener("input", function(){
  emoQ = this.value;
  pintarEmojis();
});
/* El buscador vive dentro del <form method="dialog">: un Enter ahí cerraba
   el diálogo guardando a medias. */
document.getElementById("hbBusca").addEventListener("keydown", function(e){
  if (e.key === "Enter") e.preventDefault();
});
document.getElementById("hbIco").addEventListener("input", function(){
  habEd.ico = this.value.trim();
  pintarEmojis();
});

/* Los siete días, para marcar en cuáles toca. Atajos arriba porque
   "lun a vie" es el caso de nueve de cada diez y tocarlo cinco veces para
   algo tan común invita a no usarlo. */
function pintarSem(){
  var c = document.getElementById("hbSem");
  c.textContent = "";
  var todos = !habEd.sem || !habEd.sem.length || habEd.sem.length === 7;

  [["todos los días", null], ["lun a vie", [1,2,3,4,5]], ["fin de semana", [0,6]]]
    .forEach(function(a){
      var puesta = a[1] === null ? todos
        : (habEd.sem || []).slice().sort().join() === a[1].slice().sort().join();
      var b = el("button", "semfast" + (puesta ? " puesta" : ""), a[0]);
      b.type = "button";
      b.addEventListener("click", function(){
        if (a[1] === null) delete habEd.sem; else habEd.sem = a[1].slice();
        pintarSem();
      });
      c.appendChild(b);
    });

  var fila = el("div", "semdias");
  DIAS_SEM.forEach(function(x){
    var puesto = todos || habEd.sem.indexOf(x[1]) !== -1;
    var b = el("button", "semd" + (puesto ? " puesta" : ""), x[0]);
    b.type = "button";
    b.addEventListener("click", function(){
      /* Partir de los siete cuando no había nada: si no, el primer toque
         dejaría el hábito con un solo día, que nunca es lo que se quiere. */
      var ds = (habEd.sem && habEd.sem.length) ? habEd.sem.slice() : [0,1,2,3,4,5,6];
      var i = ds.indexOf(x[1]);
      if (i === -1) ds.push(x[1]); else ds.splice(i, 1);
      if (!ds.length) return;      // sin ningún día el hábito no existe
      if (ds.length === 7) delete habEd.sem; else habEd.sem = ds;
      pintarSem();
    });
    fila.appendChild(b);
  });
  c.appendChild(fila);
}

function pintarTipos(){
  var c = document.getElementById("hbTipos");
  c.textContent = "";
  TIPOS_HAB.forEach(function(x){
    var b = el("button", "objop" + (x[0] === habEd.tipo ? " puesta" : ""), x[1]);
    b.type = "button";
    b.addEventListener("click", function(){
      habEd.tipo = x[0];
      if (x[0] === "si") habEd.meta = 1;
      else if (!habEd.meta || habEd.meta < 2) habEd.meta = x[0] === "horas" ? 7 : 8;
      document.getElementById("hbMeta").value = habEd.meta;
      pintarTipos();
    });
    c.appendChild(b);
  });
  /* El "cuántos al día" solo tiene sentido si se cuenta algo: en un sí/no
     pedir una meta es una pregunta sin respuesta posible. */
  var sino = habEd.tipo === "si";
  document.getElementById("hbMetaLbl").style.display = sino ? "none" : "";
  document.getElementById("hbMetaLbl").firstChild.textContent =
    habEd.tipo === "horas" ? "Cuántas horas al día" : "Cuántos al día";
}

document.getElementById("hbBorrar").addEventListener("click", function(){
  if (!habEd) return;
  if (!confirm("¿Quitar «" + (habEd.nombre || "") + "»? Lo registrado se conserva.")) return;
  est.habitos = habitos().filter(function(x){ return x.id !== habEd.id; });
  habEd = null;
  document.getElementById("dHabito").close("x");
  guardar(); pintar();
});

document.getElementById("dHabito").addEventListener("close", function(){
  if (this.returnValue !== "ok" || !habEd){ habEd = null; return; }
  habEd.nombre = document.getElementById("hbNombre").value.trim();
  if (!habEd.nombre){ habEd = null; return; }
  habEd.ico = (document.getElementById("hbIco").value.trim() || "•").slice(0, 4);
  habEd.meta = habEd.tipo === "si" ? 1
             : Math.max(1, +document.getElementById("hbMeta").value || 1);
  var hs = habitos();
  var i = hs.findIndex(function(x){ return x.id === habEd.id; });
  if (i < 0) hs.push(habEd); else hs[i] = habEd;
  habEd = null;
  guardar(); pintar();
});

function pintarInicio(l){
  var hoy = hoyISO();
  var sal = el("div", "saludo");
  sal.appendChild(el("div", "fechahoy",
    new Date().toLocaleDateString("es-PE", { weekday:"long", day:"numeric", month:"long" })));
  sal.appendChild(el("h1", null, est.nombre ? "Hola " + est.nombre : "Hola"));
  var pend = pendientesTodos();
  var deHoy = pend.filter(function(i){ return i.fecha && i.fecha <= hoy; });
  sal.appendChild(el("p", "frase",
    !pend.length ? "No te queda nada pendiente."
    : deHoy.length ? "Estos son tus quehaceres del día."
    : "Hoy no hay nada con fecha. Esto es lo que sigue."));
  l.appendChild(sal);

  var total = est.items.filter(function(i){ return i.tipo === "pendiente"; }).length;
  var hechas = total - pend.length;
  /* Las tres cifras se tocan y abren su lista. Antes eran un marcador:
     decían 18 pendientes y para saber CUÁLES había que ir proyecto por
     proyecto. Un número sin la forma de llegar a lo que cuenta no sirve. */
  var r = el("div", "resumen");
  [[String(deHoy.length), "para hoy", "hoy"],
   [String(pend.length), "pendientes", "pend"],
   [String(hechas) + "/" + total, "hechas", "hechas"]].forEach(function(x){
    var d = el("button", "rescifra");
    d.type = "button";
    d.appendChild(el("span", "n", x[0]));
    d.appendChild(el("span", "e", x[1]));
    d.addEventListener("click", function(){ abrirLista(x[2]); });
    r.appendChild(d);
  });
  l.appendChild(r);

  var rej = el("div", "iniciogrid");
  var col = el("div", "inicioppal");
  rej.appendChild(col);
  rej.appendChild(widgetHoy());
  l.appendChild(rej);
  l = col;              // de aquí abajo todo cuelga de la columna principal

  /* El tablero, delante cada mañana. Es el punto entero de la ley de
     atracción: si hay que ir a buscarlo, no se mira. */
  var vivos = (est.deseos || []).filter(function(d){ return !d.logrado; });
  if ((est.deseos || []).length){
    var rot = el("div", "leyrot", "lo que estoy construyendo");
    var lb = el("button", "mas leer", "leerlas");
    lb.addEventListener("click", function(){ abrirLectura(); });
    rot.appendChild(lb);
    var vt = el("button", "mas", "ver todo");
    vt.addEventListener("click", function(){ pestana = "ley"; pintar(); window.scrollTo(0,0); });
    rot.appendChild(vt);
    l.appendChild(rot);
    var band = el("div", "leyband");
    (vivos.length ? vivos : est.deseos).forEach(function(d){
      var m = el("button", "leymini");
      fondoDeseo(m, d);
      m.appendChild(el("div", "tt", d.titulo || ""));
      var ba = el("div", "barra");
      var i2 = el("i"); i2.style.width = (avanceOcero(d) * 100) + "%";
      ba.appendChild(i2); m.appendChild(ba);
      m.addEventListener("click", function(){ abrirDeseo(d.id); });
      band.appendChild(m);
    });
    l.appendChild(band);
  }

  /* El video del día, en la primera pantalla. Es lo que Diego venía
     preguntándome cada mañana por chat; acá lo tiene sin preguntar. */
  est.proyectos.forEach(function(pr){
    var v = proximoVideo(pr.id);
    if (!v) return;
    var a = el("div", "avisovid");
    a.appendChild(el("span", "avisopro", pr.nombre));
    a.appendChild(el("b", null, "#" + (v.numero || "?") + " · " + (v.titulo || "")));
    var b = el("button", "vidbtn copiar", "Copiar texto");
    b.addEventListener("click", function(){ copiar(textoCompleto(v), b); });
    a.appendChild(b);
    var ir = el("button", "vidbtn", "Ver");
    ir.addEventListener("click", function(){ pestana = pr.id; pintar(); });
    a.appendChild(ir);
    l.appendChild(a);
  });

  pintarHoy(l);
}

function pintarHoy(l){
  var pend = pendientesTodos();
  if (!pend.length){
    l.appendChild(el("div", "vacio", est.items.length
      ? "No queda nada pendiente. Cuando se acaba la cola toca producir, no improvisar."
      : "Vacío. Toca Importar abajo para traer todo lo tuyo."));
  } else {
    var p = pend[0];
    var c = el("div", "hoy1");
    c.appendChild(el("div", "et", "Hoy toca"));
    c.appendChild(el("div", "t", p.titulo));
    if (p.cuerpo) c.appendChild(el("div", "n", p.cuerpo));
    if (p.proy) c.appendChild(el("div", "p", proyNombre(p.proy)));
    var b = el("button", "b", "Ya lo hice");
    b.addEventListener("click", function(){ editar(p.id, "estado", "hecha"); });
    c.appendChild(b);
    l.appendChild(c);

    /* Arriba podía decir «2 para hoy» y acá salía una sola cosa. La tarjeta
       grande se queda con una —para eso es, para enfocar— pero ahora dice
       cuántas más hay en vez de callárselo. */
    var hoy2 = hoyISO();
    var masHoy = pend.filter(function(i){ return i.fecha && i.fecha <= hoy2; }).length - 1;
    if (masHoy > 0){
      var m = el("button", "hoymas",
        "y " + masHoy + (masHoy === 1 ? " más para hoy" : " más para hoy"));
      m.type = "button";
      m.addEventListener("click", function(){ abrirLista("hoy"); });
      l.appendChild(m);
    }
  }

  /* Acá había una barra que decía «11 de 22 hechas». Es EXACTAMENTE la
     tercera cifra de arriba, que además ahora abre su lista. Dos veces el
     mismo número en una pantalla no informa: hace dudar de cuál es el bueno. */
  l.appendChild(nubeAviso);

  if (pend.length > 1){
    l.appendChild(seccion("Lo que viene", pend.slice(1, 9), null, null));
  }

  /* Apuntar sin salir de Inicio. Va al final y no arriba: lo primero que uno
     quiere de esta pantalla es ver, no escribir. */
  var ap = el("button", "apuntar", "+ Apuntar algo");
  ap.type = "button";
  ap.addEventListener("click", function(){ nuevoItem(null, "pendiente"); });
  l.appendChild(ap);
}

function textoFecha(f){
  var p = f.split("-");
  var d = new Date(+p[0], +p[1]-1, +p[2]);
  var hoy = hoyISO();
  if (f === hoy) return "hoy";
  var ayer = new Date(); ayer.setDate(ayer.getDate()+1);
  var man = ayer.getFullYear()+"-"+("0"+(ayer.getMonth()+1)).slice(-2)+"-"+("0"+ayer.getDate()).slice(-2);
  if (f === man) return "mañana";
  return d.getDate() + " de " + MESES[d.getMonth()];
}

/* Un color estable por proyecto, sacado de su id. Así cada frente se
   reconoce de un vistazo sin tener que elegir colores a mano. */
function colorProy(pid){
  var h = 0;
  for (var i = 0; i < pid.length; i++) h = (h * 31 + pid.charCodeAt(i)) % 360;
  var oscuro = matchMedia && matchMedia("(prefers-color-scheme: dark)").matches;
  return oscuro ? "hsl(" + h + ",48%,70%)" : "hsl(" + h + ",55%,34%)";
}
function fondoProy(pid){
  var h = 0;
  for (var i = 0; i < pid.length; i++) h = (h * 31 + pid.charCodeAt(i)) % 360;
  var oscuro = matchMedia && matchMedia("(prefers-color-scheme: dark)").matches;
  return oscuro ? "hsl(" + h + ",30%,19%)" : "hsl(" + h + ",62%,95%)";
}

function pintarAgenda(l){
  var hoy = hoyISO();
  if (!mesVista) mesVista = hoy.slice(0, 7);
  if (!diaSel) diaSel = hoy;
  var anio = +mesVista.split("-")[0], mes = +mesVista.split("-")[1] - 1;

  var cab = el("div", "mescab");
  var ant = el("button", null, "‹"); ant.addEventListener("click", function(){ mover(-1); });
  var sig = el("button", null, "›"); sig.addEventListener("click", function(){ mover(1); });
  var bh = el("button", "hoyb", "hoy");
  bh.addEventListener("click", function(){ mesVista = hoy.slice(0,7); diaSel = hoy; pintar(); });
  cab.appendChild(ant);
  cab.appendChild(el("div", "nom", MESES[mes] + " " + anio));
  if (sinMes){
    var av = el("div", "finvacio");
    av.appendChild(el("b", null, MESES[mes] + " de " + anio + " todavía no está en tu hoja"));
    av.appendChild(el("span", null,
      "La app no lo inventa: en cuanto crees ese mes en tu libro de Google aparece acá solo. " +
      "Si ya lo creaste, toca «↻ mi hoja " + anio + "»."));
    setTimeout(function(){
      var c = document.querySelector(".mescab");
      if (c && c.parentNode) c.parentNode.insertBefore(av, c.nextSibling);
    }, 0);
  }
  cab.appendChild(sig); cab.appendChild(bh);
  l.appendChild(cab);

  var caja = el("div", "rejilla");
  var tabla = el("div", "mes");
  var cs = el("div", "cabsem");
  ["Lun","Mar","Mié","Jue","Vie","Sáb","Dom"].forEach(function(d){ cs.appendChild(el("div", null, d)); });
  tabla.appendChild(cs);

  var primero = new Date(anio, mes, 1);
  var desplazar = (primero.getDay() + 6) % 7;
  var ultimo = new Date(anio, mes + 1, 0).getDate();
  var total = desplazar + ultimo;
  var semanas = Math.ceil(total / 7);

  for (var w = 0; w < semanas; w++){
    var fila = el("div", "semana");
    for (var c = 0; c < 7; c++){
      var d = w * 7 + c - desplazar + 1;
      if (d < 1 || d > ultimo){ fila.appendChild(el("div", "celda fuera")); continue; }
      var iso = anio + "-" + ("0"+(mes+1)).slice(-2) + "-" + ("0"+d).slice(-2);
      var cls = "celda" + (iso === hoy ? " hoy" : "") + (iso === diaSel ? " viva" : "");
      var cel = el("button", cls);
      cel.appendChild(el("div", "num", String(d)));

      var deEse = conFecha(iso).sort(porHora);
      deEse.slice(0, 3).forEach(function(it){
        var ch = el("div", "chip" + (it.estado === "hecha" ? " listo" : ""));
        if (it.hora) ch.appendChild(el("span", "h", it.hora + " "));
        ch.appendChild(document.createTextNode(it.titulo));
        ch.style.color = colorProy(it.proy || "x");
        ch.style.background = fondoProy(it.proy || "x");
        ch.title = (it.hora ? it.hora + " · " : "") + it.titulo +
                   (it.cuerpo ? " · " + it.cuerpo : "");
        cel.appendChild(ch);
      });
      if (deEse.length > 3) cel.appendChild(el("div", "masdia", "+" + (deEse.length - 3) + " más"));

      (function(f){ cel.addEventListener("click", function(){ diaSel = f; pintar(); }); })(iso);
      fila.appendChild(cel);
    }
    tabla.appendChild(fila);
  }
  caja.appendChild(tabla);
  l.appendChild(caja);

  var sel = el("div", "diasel", textoFecha(diaSel) === "hoy" ? "Hoy" : textoFecha(diaSel));
  var mas = el("button", "mas", "+ agregar");
  mas.addEventListener("click", function(){ nuevoItem("", "pendiente", diaSel); });
  sel.appendChild(mas);
  l.appendChild(sel);

  var lista = conFecha(diaSel).sort(porHora);
  var sinH = lista.filter(function(x){ return !x.hora; });
  var conH = lista.filter(function(x){ return x.hora; });

  if (sinH.length){
    if (conH.length) l.appendChild(el("div", "sinhora", "sin hora"));
    sinH.forEach(function(it){ l.appendChild(tarjetaItem(it)); });
  } else if (!conH.length){
    l.appendChild(el("div", "vacio", "Nada este día. Toca una hora para agregar."));
  }
  l.appendChild(rejillaHoras(diaSel, conH));
}

/* La rejilla del día. Se muestra de 6 a 23 porque es la franja en la que él
   trabaja, pero si hay algo fuera de ese rango la rejilla se estira hasta
   incluirlo: una tarea agendada que no aparece es peor que una fila de más. */
function rejillaHoras(iso, items){
  var DESDE = 6, HASTA = 23;
  items.forEach(function(it){
    var h = parseInt(it.hora.slice(0, 2), 10);
    if (!isNaN(h)){ DESDE = Math.min(DESDE, h); HASTA = Math.max(HASTA, h); }
  });
  var ahora = new Date();
  var esHoy = iso === new Date(ahora.getTime() - ahora.getTimezoneOffset()*60000)
                        .toISOString().slice(0,10);
  var caja = el("div", "horas");

  for (var h = DESDE; h <= HASTA; h++){
    var hh = ("0" + h).slice(-2);
    var cls = "horafila" + (h % 3 === 0 ? " pico" : "") +
              (esHoy && h === ahora.getHours() ? " ahora" : "");
    var fila = el("div", cls);
    fila.appendChild(el("div", "horaet", hh + ":00"));
    var cont = el("div", "horacont");

    items.filter(function(it){ return it.hora.slice(0, 2) === hh; }).forEach(function(it){
      var b = el("button", "horaitem" + (it.estado === "hecha" ? " hecha" : ""));
      var mk = el("span", "mrk", it.estado === "hecha" ? "✓" : "");
      mk.addEventListener("click", function(ev){
        ev.stopPropagation();
        editar(it.id, "estado", it.estado === "hecha" ? "pendiente" : "hecha");
      });
      b.appendChild(mk);
      b.appendChild(el("span", "txt", it.hora + "  " + it.titulo));
      if (it.proy) b.appendChild(el("span", "pr", proyNombre(it.proy)));
      b.addEventListener("click", function(){ editarHora(it); });
      cont.appendChild(b);
    });

    var mas = el("button", "horamas", "+");
    (function(hora){
      mas.addEventListener("click", function(){ nuevoItem("", "pendiente", iso, hora); });
    })(hh + ":00");
    cont.appendChild(mas);

    fila.appendChild(cont);
    caja.appendChild(fila);
  }
  return caja;
}

/* Tocar una tarea de la rejilla deja cambiarle la hora o quitársela. Sin esto
   habría que borrarla y volver a crearla solo para moverla media hora. */
function editarHora(it){
  var v = prompt("¿A qué hora?  (vacío = quitar la hora)\n\n" + it.titulo, it.hora || "");
  if (v === null) return;
  v = v.trim();
  if (v && !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)){
    alert("La hora va como 08:30 o 14:00.");
    return;
  }
  editar(it.id, "hora", v);
  pintar();
}

var mesFin = null;
var camposMes = [];     // redibujar el valor de cada celda sin rehacer el DOM
var refrescosMes = [];  // recalcular cabeceras, totales y resúmenes

function refrescarMes(){
  camposMes.forEach(function(fn){ fn(); });
  refrescosMes.forEach(function(fn){ fn(); });
}

/* Un gasto de una cuenta que es ingreso de otra —el sueldo que el
   consultorio le paga -- se mueve en los dos lados a la vez.
   gasto.costo ↔ ingreso.proyectado   ·   gasto.pagado ↔ ingreso.recibido */
function espejar(fila, esGasto){
  if (!fila.tr) return;
  var cuentas = est.finanzas[mesFin] || [];
  for (var i = 0; i < cuentas.length; i++){
    var lados = [["gastos", true], ["ingresos", false]];
    for (var j = 0; j < lados.length; j++){
      var filas = cuentas[i][lados[j][0]] || [];
      for (var k = 0; k < filas.length; k++){
        var o = filas[k];
        if (o === fila || o.tr !== fila.tr) continue;
        var otroEsGasto = lados[j][1];
        if (otroEsGasto === esGasto) continue;     // el par siempre es gasto↔ingreso
        /* Copiar «sin fórmula» encima de una fórmula destruye el desglose del
           otro lado. Si el origen no trae operación, la del destino se
           conserva mientras siga dando el mismo número. */
        var pares = esGasto
          ? [["p", "c"], ["r", "p"]]      // destino ingreso ← origen gasto
          : [["c", "p"], ["p", "r"]];     // destino gasto   ← origen ingreso
        pares.forEach(function(par){
          var dest = par[0], ori = par[1];
          var v = +fila[ori] || 0;
          o[dest] = v;
          var fOri = fila[ori + "_f"];
          if (fOri){ o[dest + "_f"] = fOri; return; }
          var fDest = o[dest + "_f"];
          if (!fDest) return;
          var vale;
          try { vale = calcular(fDest); } catch (e){ vale = null; }
          if (vale === null){ delete o[dest + "_f"]; return; }
          if (Math.abs(vale - v) <= 0.005) return;        // sigue cuadrando
          /* No se tira un desglose de 14 montos porque el otro lado cambió
             de 4337 a 4338: se le agrega la diferencia como una línea más,
             que él puede editar o borrar en el desglose. */
          var dif = Math.round((v - vale) * 100) / 100;
          o[dest + "_f"] = fDest + (dif < 0 ? "-" + Math.abs(dif) : "+" + dif);
        });
        return;
      }
    }
  }
}

function nf(x){
  return (Math.round((+x || 0) * 100) / 100).toLocaleString("es-PE",
    { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}
function cuentasDe(mes){
  if (!est.finanzas) est.finanzas = {};
  if (!est.fijos) est.fijos = [];
  if (!est.finanzas[mes]) est.finanzas[mes] = [];
  return est.finanzas[mes];
}
function sumar(filas, campo){
  return filas.reduce(function(t, f){ return t + (+f[campo] || 0); }, 0);
}

/* Las mismas cuentas que hace su hoja desde hace años:
   dinero actual   = inicio + cobrado − pagado
   proyectado fin  = inicio + proyectado de ingresos − proyectado de gastos  */
function cuadre(c){
  var inicio = +c.inicio || 0;
  var gProy = sumar(c.gastos, "c"),  gReal = sumar(c.gastos, "p");
  var iProy = sumar(c.ingresos, "p"), iReal = sumar(c.ingresos, "r");
  return { inicio: inicio, gProy: gProy, gReal: gReal, iProy: iProy, iReal: iReal,
           actual: inicio + iReal - gReal, fin: inicio + iProy - gProy };
}

/* Una celda puede llevar una operación, como en su hoja:
   15+20+8, 250*3.5, (300*7)-500-150. Se guarda la fórmula además del
   resultado, para poder volver y sumarle un gasto más.
   Nada de eval(): un intérprete chico de + − × ÷ y paréntesis. */
function calcular(txt){
  var s = String(txt == null ? "" : txt).trim().replace(/^=/, "")
            .replace(/,/g, "").replace(/[×x]/gi, "*").replace(/÷/g, "/");
  if (!s) return 0;
  var i = 0;
  function espacios(){ while (s[i] === " ") i++; }
  function numero(){
    espacios();
    var ini = i;
    while (i < s.length && /[0-9.]/.test(s[i])) i++;
    if (i === ini) throw new Error("falta un número");
    var n = parseFloat(s.slice(ini, i));
    if (isNaN(n)) throw new Error("número raro");
    return n;
  }
  function factor(){
    espacios();
    if (s[i] === "-"){ i++; return -factor(); }
    if (s[i] === "+"){ i++; return factor(); }
    if (s[i] === "("){
      i++;
      var v = suma();
      espacios();
      if (s[i] !== ")") throw new Error("falta cerrar paréntesis");
      i++;
      return v;
    }
    return numero();
  }
  function producto(){
    var v = factor();
    for (;;){
      espacios();
      if (s[i] === "*"){ i++; v *= factor(); }
      else if (s[i] === "/"){ i++; var d = factor(); v = d ? v / d : 0; }
      else return v;
    }
  }
  function suma(){
    var v = producto();
    for (;;){
      espacios();
      if (s[i] === "+"){ i++; v += producto(); }
      else if (s[i] === "-"){ i++; v -= producto(); }
      else return v;
    }
  }
  var r = suma();
  espacios();
  if (i < s.length) throw new Error("sobra «" + s.slice(i) + "»");
  if (!isFinite(r)) throw new Error("resultado imposible");
  return Math.round(r * 100) / 100;
}

/* Parte una suma en sus sumandos, respetando paréntesis:
   "15+20+(3*2)-5" → ["15", "20", "(3*2)", "-5"] */
function partirSuma(expr){
  var s = String(expr || "").replace(/^=/, "").replace(/,/g, "").trim();
  if (!s) return [];
  var partes = [], actual = "", hondo = 0;
  for (var i = 0; i < s.length; i++){
    var ch = s[i];
    if (ch === "(") hondo++;
    if (ch === ")") hondo--;
    var anterior = s[i - 1];
    var esSigno = (ch === "+" || ch === "-") && hondo === 0 && i > 0
                  && !/[+\-*/(]/.test(anterior || "");
    if (esSigno){
      partes.push(actual.trim());
      actual = (ch === "-" ? "-" : "");
    } else {
      actual += ch;
    }
  }
  if (actual.trim()) partes.push(actual.trim());
  return partes.filter(function(x){ return x !== ""; });
}

var desgloseActual = null;

/* Cada línea del desglose es {m: monto u operación, d: descripción, dia: "14"}.
   Se guarda en <clave>_d, al lado de <clave>_f que sigue siendo la fórmula
   plana —para que escribir «+50» en la celda siga funcionando. */
function lineasDe(obj, clave){
  var det = obj[clave + "_d"];
  var partes = partirSuma(obj[clave + "_f"] || (obj[clave] ? String(obj[clave]) : ""));
  if (Array.isArray(det) && det.length === partes.length){
    return det.map(function(x, n){
      return { m: partes[n], d: x && x.d ? x.d : "", dia: x && x.dia ? x.dia : "" };
    });
  }
  return partes.map(function(p){ return { m: p, d: "", dia: "" }; });
}

function abrirDesglose(obj, clave, etiqueta, alGuardar){
  desgloseActual = { obj: obj, clave: clave, alGuardar: alGuardar,
                     lineas: lineasDe(obj, clave) };
  if (!desgloseActual.lineas.length) desgloseActual.lineas = [{ m: "", d: "", dia: "" }];
  document.getElementById("deTit").textContent = etiqueta;
  pintarDesglose();
  document.getElementById("dDesglose").showModal();
}

function pintarDesglose(){
  var cont = document.getElementById("deLista");
  cont.textContent = "";
  desgloseActual.lineas.forEach(function(ln, n){
    var fila = el("div", "delinea");
    fila.appendChild(el("span", "i", String(n + 1)));

    var dia = el("input", "dia");
    dia.value = ln.dia || "";
    dia.placeholder = "día";
    dia.addEventListener("input", function(){ desgloseActual.lineas[n].dia = dia.value; });

    var desc = el("input", "desc");
    desc.value = ln.d || "";
    desc.placeholder = "en qué fue";
    desc.addEventListener("input", function(){ desgloseActual.lineas[n].d = desc.value; });

    var monto = el("input", "monto");
    monto.value = ln.m || "";
    monto.placeholder = "0";
    var vale = el("span", "vale");
    function recalcular(){
      try { vale.textContent = nf(calcular(monto.value)); vale.className = "vale"; }
      catch (e){ vale.textContent = "?"; vale.className = "vale mala"; }
    }
    monto.addEventListener("input", function(){
      desgloseActual.lineas[n].m = monto.value; recalcular(); sumarDesglose();
    });
    recalcular();

    [dia, desc, monto].forEach(function(campoX){
      campoX.addEventListener("keydown", function(ev){
        if (ev.key !== "Enter") return;
        ev.preventDefault();
        desgloseActual.lineas.splice(n + 1, 0, { m: "", d: "", dia: "" });
        pintarDesglose();
        var sigs = cont.querySelectorAll(".delinea");
        if (sigs[n + 1]) sigs[n + 1].querySelector(".dia").focus();
      });
    });

    var x = el("button", null, "×");
    x.type = "button";
    x.addEventListener("click", function(){
      desgloseActual.lineas.splice(n, 1);
      if (!desgloseActual.lineas.length) desgloseActual.lineas = [{ m: "", d: "", dia: "" }];
      pintarDesglose(); sumarDesglose();
    });

    fila.appendChild(dia); fila.appendChild(desc);
    fila.appendChild(monto); fila.appendChild(vale); fila.appendChild(x);
    cont.appendChild(fila);
  });
  sumarDesglose();
}

function sumarDesglose(){
  var total = 0;
  desgloseActual.lineas.forEach(function(ln){
    try { total += calcular(ln.m); } catch (e){}
  });
  document.getElementById("deTotal").textContent = "S/ " + nf(total);
  return total;
}

document.getElementById("deMas").addEventListener("click", function(){
  desgloseActual.lineas.push({ m: "", d: "", dia: "" });
  pintarDesglose();
  var filas = document.getElementById("deLista").querySelectorAll(".delinea");
  if (filas.length) filas[filas.length - 1].querySelector(".dia").focus();
});

document.getElementById("dDesglose").addEventListener("close", function(){
  if (this.returnValue !== "ok" || !desgloseActual) return;
  var utiles = desgloseActual.lineas.filter(function(ln){ return String(ln.m).trim() !== ""; });
  var o = desgloseActual.obj, k = desgloseActual.clave;
  if (!utiles.length){
    o[k] = 0; delete o[k + "_f"]; delete o[k + "_d"];
  } else {
    var expr = utiles.map(function(ln){ return String(ln.m).trim(); }).join("+").replace(/\+-/g, "-");
    var v;
    try { v = calcular(expr); } catch (e){ alert("Alguna línea no se entiende."); return; }
    o[k] = v;
    var varias = utiles.length > 1 || /[+\-*/()]/.test(utiles[0].m.replace(/^-/, ""));
    if (varias) o[k + "_f"] = expr; else delete o[k + "_f"];
    var hayDetalle = utiles.some(function(ln){ return (ln.d || "").trim() || (ln.dia || "").trim(); });
    if (hayDetalle){
      o[k + "_d"] = utiles.map(function(ln){
        return { d: (ln.d || "").trim(), dia: (ln.dia || "").trim() };
      });
    } else delete o[k + "_d"];
  }
  guardar();
  if (desgloseActual.alGuardar) desgloseActual.alGuardar();
  desgloseActual = null;
});

/* La hoja de Google manda. Diego lo decidió así el 25-dic-2026: si la app
   también dejara escribir, cada refresco automático borraría lo escrito acá
   sin avisar, y un día aparecería una cifra cambiada sin saber por qué.
   Mejor que no se pueda editar que poder editar en falso. */
var FIN_SOLO_LECTURA = true;

function campo(obj, clave, numerico, alCambiar){
  var e = el("input", numerico ? "n" : null);
  if (FIN_SOLO_LECTURA){
    e.readOnly = true;
    e.classList.add("solectura");
    e.title = "Se edita en tu hoja de Google, no acá";
    if (numerico){
      var ver = function(){ e.value = obj[clave] ? nf(obj[clave]) : ""; };
      ver(); camposMes.push(ver);
    } else e.value = obj[clave] || "";
    return e;
  }
  if (!numerico){
    e.value = obj[clave] || "";
    e.addEventListener("change", function(){
      obj[clave] = e.value; guardar(); if (alCambiar) alCambiar();
    });
    return e;
  }
  /* Separador de miles al verlo; al editarlo sale la operación si la hay,
     o el número pelado si no. */
  var claveF = clave + "_f";
  e.inputMode = "text";
  e.placeholder = "0";
  function mostrar(){
    e.value = obj[clave] ? nf(obj[clave]) : "";
    e.classList.toggle("conformula", !!obj[claveF]);
    e.title = obj[claveF] ? "= " + obj[claveF] : "";
  }
  mostrar();
  camposMes.push(mostrar);
  e.addEventListener("focus", function(){
    var hayFormula = !!obj[claveF];
    e.value = hayFormula ? obj[claveF] : (obj[clave] ? String(obj[clave]) : "");
    setTimeout(function(){
      /* Con una suma dentro, seleccionar todo era un desastre: la primera
         tecla borraba los 19 montos. Con fórmula, el cursor va al final
         para poder escribir «+50». Con un número suelto sí se selecciona,
         que es lo cómodo para reemplazarlo. */
      if (hayFormula) e.setSelectionRange(e.value.length, e.value.length);
      else e.select();
    }, 0);
  });
  e.addEventListener("blur", function(){
    var txt = String(e.value).trim();
    var v;
    try { v = calcular(txt); }
    catch (err){
      e.classList.add("mala");
      e.title = "No entiendo «" + txt + "»: " + err.message;
      setTimeout(function(){ e.classList.remove("mala"); mostrar(); }, 1800);
      return;
    }
    var limpio = txt.replace(/^=/, "").replace(/,/g, "").trim();
    var esOperacion = /[+\-*/()]/.test(limpio.replace(/^-/, ""));
    var cambio = Math.abs(v - (+obj[clave] || 0)) > 0.0001 || (obj[claveF] || "") !== (esOperacion ? limpio : "");
    obj[clave] = v;
    if (esOperacion) obj[claveF] = limpio; else delete obj[claveF];
    mostrar();
    if (cambio){ guardar(); if (alCambiar) alCambiar(); }
  });
  return e;
}

function celdaNum(obj, clave, repintar, etiqueta){
  var td = el("td");
  var caja = el("div", "celdaN");
  caja.appendChild(el("span", "sol", "S/"));
  var inp = campo(obj, clave, true, repintar);
  caja.appendChild(inp);

  var abrir = function(){
    abrirDesglose(obj, clave, etiqueta || "Desglose", function(){ refrescarMes(); });
  };
  inp.addEventListener("dblclick", abrir);
  if (obj[clave + "_f"]){
    var sig = el("button", "sigma", "Σ");
    sig.type = "button";
    sig.title = "Ver el desglose de esta suma";
    sig.addEventListener("click", abrir);
    caja.appendChild(sig);
  }
  td.appendChild(caja);
  return td;
}

function tablaFin(cuenta, lado, repintar, registrar){
  var esGasto = lado === "gastos";
  var filas = cuenta[lado];
  var kA = esGasto ? "c" : "p", kB = esGasto ? "p" : "r";

  var cont = el("div", "lado");
  var h4 = el("h4", null, esGasto ? "Gastos" : "Ingresos");
  var elTot = el("span", "tot");
  h4.appendChild(elTot);
  cont.appendChild(h4);
  registrar(function(){
    elTot.textContent = "S/ " + nf(sumar(filas, kB)) + " de " + nf(sumar(filas, kA));
  });

  var tb = el("table", "fin");
  ["c1","c2","c3","c4"].forEach(function(c){
    var col = el("col", c); tb.appendChild(col);
  });
  var thead = el("thead"), trh = el("tr");
  [esGasto ? "Tipo de gasto" : "Tipo de ingreso",
   esGasto ? "Costo" : "Proyectado",
   esGasto ? "Pagado" : "Recibido",
   "Falta"].forEach(function(x){ trh.appendChild(el("th", null, x)); });
  thead.appendChild(trh); tb.appendChild(thead);

  var tbody = el("tbody");
  filas.forEach(function(f, n){
    var tr = el("tr");

    var td1 = el("td", "conx");
    var cajaT = el("div", "celdaT");
    var inTxt = campo(f, "t", false);
    inTxt.className = "txt";
    cajaT.appendChild(inTxt);
    if (f.tr){
      var lazo = el("span", "lazo", "⇄");
      lazo.title = "Va junto con «" + (f.tr_con || "la otra cuenta") + "»";
      cajaT.appendChild(lazo);
    }
    var inQ = campo(f, "q", false);
    inQ.className = "q";
    inQ.placeholder = "—";
    inQ.title = "Cuota: por ejemplo 5/30";
    cajaT.appendChild(inQ);
    td1.appendChild(cajaT);
    var q = el("button", "quita", "×");
    q.addEventListener("click", function(){ filas.splice(n, 1); guardar(); repintar(); });
    td1.appendChild(q);
    tr.appendChild(td1);

    var nom = function(){ return (f.t || "Sin nombre"); };
    tr.appendChild(celdaNum(f, kA, function(){ espejar(f, esGasto); refrescarMes(); },
                            nom() + " · " + (esGasto ? "Costo" : "Proyectado")));
    tr.appendChild(celdaNum(f, kB, function(){ espejar(f, esGasto); refrescarMes(); },
                            nom() + " · " + (esGasto ? "Pagado" : "Recibido")));

    var td4 = el("td", "falta");
    tr.appendChild(td4);
    registrar(function(){
      var x = +f[kA] || 0, y = +f[kB] || 0, d = x - y;
      var est2 = (x > 0 && Math.abs(d) < 0.005) ? "pagado" : (y > 0 ? "parcial" : "");
      tr.className = est2;
      td4.className = "falta" + (est2 === "pagado" ? " ok" : "");
      td4.textContent = est2 === "pagado" ? "✓ listo" : (d ? "S/ " + nf(d) : "—");
    });
    tbody.appendChild(tr);
  });
  tb.appendChild(tbody);
  cont.appendChild(tb);

  var mas = el("button", "fila-mas", esGasto ? "+ gasto" : "+ ingreso");
  mas.addEventListener("click", function(){
    filas.push(esGasto ? { t: "", c: 0, p: 0 } : { t: "", p: 0, r: 0 });
    guardar(); repintar();
  });
  cont.appendChild(mas);
  return cont;
}

/* Los objetivos no son una lista nueva: son las metas que ya tiene en cada
   proyecto, con tres números encima (dónde está, a dónde va, para cuándo).
   Van en el propio item, así que viajan por la hoja como cualquier otro campo. */
/* ¿Esta meta la mueve el puente solo? Hace falta saberlo para avisarlo en
   pantalla: una cifra que cambia sola sin decirlo parece un fallo. */
function fuenteDe(m){
  if (m.manual) return null;
  var t = _plano(m.titulo);
  for (var i = 0; i < FUENTE_METAS.length; i++)
    if (t.indexOf(FUENTE_METAS[i][0]) !== -1) return FUENTE_METAS[i][1];
  return null;
}

function metasMedibles(){
  return est.items.filter(function(i){ return i.tipo === "meta"; })
    .sort(function(a, b){
      var fa = a.hasta || "9999", fb = b.hasta || "9999";
      if (fa !== fb) return fa < fb ? -1 : 1;
      return (a.orden || 0) - (b.orden || 0);
    });
}

/* La barra va de 0 a la meta, como cualquiera espera: 7 reseñas de 50 son
   14%, no 0%. El punto de partida se usa solo para el «+N desde tal día». */
function avance(m){
  var a = (+m.actual || 0), meta = (+m.objetivo || 0);
  if (m.objetivo === "" || m.objetivo == null || !meta) return null;
  return Math.max(0, Math.min(100, Math.round(a / meta * 100)));
}

/* ── ¿vas a tiempo? ───────────────────────────────────────────────────────
 * Un porcentaje solo no decide nada: 16 de 50 reseñas es bueno si quedan
 * seis meses y malo si queda una semana. Esto saca los tres números que sí
 * sirven: cuánto falta, cuántos días quedan, y cuánto toca por semana.
 * El "deberías ir en" solo sale cuando se sabe desde cuándo se mide: con un
 * punto de partida inventado, decirle a alguien que va atrasado es mentirle. */
function _dd(n){ return (n < 10 ? "0" : "") + n; }

/* El último día del mes en curso. Las metas "al mes" no vencen en una fecha
   escrita: vencen el 31, y el 1 vuelven a empezar de cero, igual que la
   cifra que las alimenta (ingresos_mes es el mes en curso, no el acumulado).
   Con una fecha fija quedaban vencidas para siempre al día siguiente. */
function finMes(){
  var h = new Date(hoyISO() + "T12:00:00");
  var f = new Date(h.getFullYear(), h.getMonth() + 1, 0, 12);
  return f.getFullYear() + "-" + _dd(f.getMonth() + 1) + "-" + _dd(f.getDate());
}

function fechaLimite(m){ return m.mensual ? finMes() : (m.hasta || ""); }

/* ── poner una fecha sin pelearse con el calendario ─────────────────────
 * Un <input type="date"> por fila obliga a abrir el calendario del sistema
 * y navegar mes a mes para algo que casi siempre es "fin de marzo". Con
 * cincuenta y seis pasos más las metas, eso es lo que hace que las fechas
 * no se pongan. Los atajos van a FIN DE MES a propósito: así las escribe
 * Diego cuando las escribe a mano —31, 30, 28— y así piensa los plazos. */
function _ultimoDelMes(desplaza){
  var h = new Date(hoyISO() + "T12:00:00");
  var d = new Date(h.getFullYear(), h.getMonth() + 1 + desplaza, 0, 12);
  return d.getFullYear() + "-" + _dd(d.getMonth() + 1) + "-" + _dd(d.getDate());
}

function fechaCorta(f){
  if (!f) return "sin fecha";
  var M = ["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"];
  var d = new Date(f + "T12:00:00");
  var anio = d.getFullYear() === new Date(hoyISO() + "T12:00:00").getFullYear()
           ? "" : " " + String(d.getFullYear()).slice(2);
  return d.getDate() + " " + M[d.getMonth()] + anio;
}

var ATAJOS = [
  ["fin de este mes", function(){ return _ultimoDelMes(0); }],
  ["fin del que viene", function(){ return _ultimoDelMes(1); }],
  /* _ultimoDelMes(N) es el último día de dentro de N meses, así que "en 3
     meses" es 3 y no 2: con 2 daba el 28 de febrero desde diciembre. */
  ["en 3 meses", function(){ return _ultimoDelMes(3); }],
  ["en 6 meses", function(){ return _ultimoDelMes(6); }],
  ["fin de año", function(){ return hoyISO().slice(0, 4) + "-12-31"; }],
  ["en un año", function(){ return _ultimoDelMes(12); }]
];

/* ctx: { titulo, valor, mensual, conMensual, poner(iso), alMes(bool) } */
var fechaCtx = null, calMes = null;

var MESES_L = ["enero","febrero","marzo","abril","mayo","junio","julio",
               "agosto","setiembre","octubre","noviembre","diciembre"];

function desplazaMes(ym, n){
  var p = ym.split("-");
  var d = new Date(+p[0], +p[1] - 1 + n, 1, 12);
  return d.getFullYear() + "-" + _dd(d.getMonth() + 1);
}

/* Un calendario propio y no el <input type="date"> del sistema. El nativo
   obliga a ESCRIBIR dd/mm/aaaa —el botoncito del calendario está escondido y
   en el teléfono abre una ruedita— y poner cincuenta y seis fechas así es lo
   que hace que no se pongan. Acá se toca el día y listo. */
function pintarCalendario(){
  var c = document.getElementById("feCal");
  c.textContent = "";
  var p = calMes.split("-"), anio = +p[0], mes = +p[1] - 1;

  var cab = el("div", "calcab");
  var ant = el("button", "calnav", "‹"); ant.type = "button";
  ant.addEventListener("click", function(){ calMes = desplazaMes(calMes, -1); pintarCalendario(); });
  var sig = el("button", "calnav", "›"); sig.type = "button";
  sig.addEventListener("click", function(){ calMes = desplazaMes(calMes, 1); pintarCalendario(); });
  cab.appendChild(ant);
  cab.appendChild(el("span", "calmes", MESES_L[mes] + " " + anio));
  cab.appendChild(sig);
  c.appendChild(cab);

  var rej = el("div", "calrej");
  ["L","M","X","J","V","S","D"].forEach(function(n){ rej.appendChild(el("span", "caldow", n)); });

  /* La semana empieza en lunes, como se lee acá. getDay() devuelve 0 para
     domingo, así que hay que correrlo. */
  var hueco = (new Date(anio, mes, 1).getDay() + 6) % 7;
  for (var i = 0; i < hueco; i++) rej.appendChild(el("span", "calvac"));

  var ultimo = new Date(anio, mes + 1, 0).getDate();
  for (var n = 1; n <= ultimo; n++){
    (function(dia){
      var f = anio + "-" + _dd(mes + 1) + "-" + _dd(dia);
      var cls = "caldia";
      if (f === hoyISO()) cls += " hoy";
      if (!fechaCtx.mensual && f === fechaCtx.valor) cls += " puesta";
      else if (f < hoyISO()) cls += " pasado";
      var b = el("button", cls, String(dia));
      b.type = "button";
      b.addEventListener("click", function(){ eligeFecha(f, false); });
      rej.appendChild(b);
    })(n);
  }
  c.appendChild(rej);
}

function abrirFecha(ctx){
  fechaCtx = ctx;
  document.getElementById("feTit").textContent = ctx.titulo || "¿Para cuándo?";
  calMes = (ctx.valor || hoyISO()).slice(0, 7);
  pintarFecha();
  document.getElementById("dFecha").showModal();
}

function pintarFecha(){
  var c = document.getElementById("feAtajos");
  c.textContent = "";
  var hoy = hoyISO();

  /* En diciembre "fin de este mes" y "fin de año" son el mismo día. Dos
     botones idénticos ocupan sitio y hacen dudar de cuál es cuál, así que
     el repetido no se dibuja. */
  var vistas = {};
  ATAJOS.forEach(function(a){
    var f = a[1]();
    if (vistas[f]) return;
    vistas[f] = 1;
    var b = el("button", "feop" + (!fechaCtx.mensual && f === fechaCtx.valor ? " puesta" : ""));
    b.type = "button";
    b.appendChild(el("span", "fenom", a[0]));
    b.appendChild(el("span", "fever", fechaCorta(f)));
    b.addEventListener("click", function(){ eligeFecha(f, false); });
    c.appendChild(b);
  });

  if (fechaCtx.conMensual){
    var m = el("button", "feop ancho" + (fechaCtx.mensual ? " puesta" : ""));
    m.type = "button";
    m.appendChild(el("span", "fenom", "al mes, y vuelve a empezar"));
    m.appendChild(el("span", "fever", "del 1 al " + fechaCorta(finMes())));
    m.addEventListener("click", function(){ eligeFecha("", true); });
    c.appendChild(m);
  }

  pintarCalendario();
  var pie = document.getElementById("fePie");
  var ref = fechaCtx.mensual ? finMes() : fechaCtx.valor;
  if (ref){
    var dd = diasEntre(hoy, ref);
    pie.textContent = dd < 0 ? "se pasó hace " + (-dd) + " días"
                    : dd === 0 ? "es hoy"
                    : "faltan " + dd + " día" + (dd === 1 ? "" : "s");
  } else pie.textContent = "sin fecha no se puede saber si vas a tiempo";
}

function eligeFecha(f, mensual){
  fechaCtx.valor = f; fechaCtx.mensual = !!mensual;
  fechaCtx.poner(f, !!mensual);
  document.getElementById("dFecha").close();
  pintar();
}

document.getElementById("feQuitar").addEventListener("click", function(){
  eligeFecha("", false);
});

function diasEntre(a, b){
  if (!a || !b) return null;
  return Math.round((new Date(b + "T12:00:00") - new Date(a + "T12:00:00")) / 86400000);
}

/* Visitas por día, sacadas SOLO del último mes presente en el historial.
   Es imprescindible: el 1 de enero el contador vuelve a cero, y si se
   midiera de punta a punta el "ritmo" saldría negativo el primer día del
   mes y la meta se declararía hundida sin que pasara nada. */
function ritmoDiario(m){
  var h = porDia(m.hist);
  if (h.length < 2) return null;
  var ult = h[h.length - 1].f.slice(0, 7);
  h = h.filter(function(p){ return p.f.slice(0, 7) === ult; });
  if (h.length < 2) return null;
  var dias = Math.max(1, (+h[h.length-1].f.slice(8)) - (+h[0].f.slice(8)));
  return (h[h.length-1].v - h[0].v) / dias;
}

function diasDelMesDe(iso){
  return new Date(+iso.slice(0,4), +iso.slice(5,7), 0).getDate();
}

function ritmo(m){
  var p = avance(m);
  if (p === null) return { estado: "sinnumeros" };
  if (p >= 100) return { estado: "logrado" };

  var falta = (+m.objetivo || 0) - (+m.actual || 0);

  /* Cifra que se reinicia cada mes, con la meta puesta en un mes FUTURO.
     Es el caso de la compuerta: 2,500 visitas EN ENERO. Lo de diciembre no
     es avance hacia esa cifra —en enero se empieza de cero otra vez—, es
     solo la prueba de a qué ritmo va. Por eso acá no se comparan totales
     sino visitas por día, que es lo único que se traslada de un mes a otro. */
  if (m.reinicia && m.hasta){
    var r = ritmoDiario(m);
    var dm = diasDelMesDe(m.hasta);
    var q = { reinicia: true, dias: diasEntre(hoyISO(), m.hasta),
              necesita: (+m.objetivo || 0) / dm, falta: falta };
    if (r == null){ q.estado = "sinritmo"; return q; }
    q.diario = r;
    q.proyecta = Math.round(r * dm);
    q.veces = r > 0 ? q.necesita / r : null;
    q.estado = q.proyecta >= (+m.objetivo || 0) ? "aldia" : "atrasada";
    return q;
  }

  /* Una meta mensual sí se puede juzgar sin historial: el punto de partida
     es cero y el día 1, no hay nada que suponer. Es la única donde el
     "deberías ir en" es exacto. */
  if (m.mensual){
    var pri = hoyISO().slice(0, 8) + "01", fin = finMes();
    var tot = diasEntre(pri, fin), ido = diasEntre(pri, hoyISO());
    var q = { falta: falta, mensual: true, dias: diasEntre(hoyISO(), fin) };
    q.porSemana = falta / Math.max(1, q.dias) * 7;
    q.esperado = (+m.objetivo || 0) * Math.min(1, (ido + 1) / (tot + 1));
    q.estado = (+m.actual || 0) + 0.0001 >= q.esperado ? "aldia" : "atrasada";
    return q;
  }

  var d = diasEntre(hoyISO(), m.hasta);
  if (d === null) return { estado: "sinfecha", falta: falta };
  if (d < 0) return { estado: "vencida", falta: falta, dias: -d };

  var r = { falta: falta, dias: d, porSemana: falta / Math.max(1, d) * 7, estado: "" };

  var h = m.hist || [];
  var ini  = h.length ? h[0].f : null;
  var base = (m.desde != null && m.desde !== "") ? +m.desde : (h.length ? +h[0].v : null);
  if (ini && base != null){
    var total = diasEntre(ini, m.hasta), ido = diasEntre(ini, hoyISO());
    if (total > 0){
      r.esperado = base + ((+m.objetivo || 0) - base) * Math.min(1, ido / total);
      r.estado = (+m.actual || 0) + 0.0001 >= r.esperado ? "aldia" : "atrasada";
    }
  }
  if (!r.estado) r.estado = "encurso";
  return r;
}

/* Una cifra que se lee de un vistazo: 3.1 por semana, no 3.142857. */
function nd(x){
  var a = Math.abs(x);
  if (a >= 10) return nf(Math.round(x));
  return (Math.round(x * 10) / 10).toString().replace(".0", "");
}

function textoRitmo(m){
  var r = ritmo(m);
  if (r.estado === "logrado")    return ["aldia",     "lograda"];
  if (r.estado === "sinritmo")   return ["sinfecha",
    "la cifra se reinicia cada mes · faltan registros para saber el ritmo"];
  if (r.reinicia){
    var cola = "necesitas " + nd(r.necesita) + "/día y traes " + nd(r.diario);
    if (r.estado === "aldia")
      return ["aldia", "al día · a este ritmo cierra en " + nf(r.proyecta) + "  ·  " + cola];
    return ["atrasada", "a este ritmo cierra en " + nf(r.proyecta) + " de " +
                        nf(+m.objetivo || 0) + "  ·  " + cola];
  }
  if (r.estado === "sinnumeros") return ["",          ""];
  if (r.estado === "sinfecha")   return ["sinfecha",  "sin fecha · ponle una y te digo si vas a tiempo"];
  if (r.estado === "vencida")    return ["atrasada",  "venció hace " + r.dias + " día" + (r.dias === 1 ? "" : "s") +
                                                      " · faltaron " + nd(r.falta)];
  var cola = r.dias === 0 ? (r.mensual ? "último día del mes" : "vence hoy")
           : "quedan " + r.dias + " día" + (r.dias === 1 ? "" : "s") +
             (r.mensual ? " del mes" : "") +
             " · " + nd(r.porSemana) + " por semana";
  if (r.estado === "atrasada")
    return ["atrasada", "atrasada · deberías ir en " + nd(r.esperado) + " · " + cola];
  if (r.estado === "aldia")
    return ["aldia", "al día · " + cola];
  return ["", cola];
}

/* ── el gráfico de una meta ──────────────────────────────────────────────
 * Curva suave con relleno, dibujada a mano en SVG como la rueda. Nada de
 * librerías: son treinta líneas y cargar 80 KB para una línea de quince
 * puntos no se paga.
 *
 * La interpolación es monótona (Fritsch–Carlson) y no una spline cualquiera:
 * una spline normal SE PASA entre dos puntos, y en una meta eso dibujaría
 * reseñas que nunca existieron. La monótona no inventa máximos.
 *
 * La escala se ajusta a los datos y NO al objetivo a propósito. La compuerta
 * va 223 de 2,500: metiendo el objetivo en la escala, la curva sería una
 * raya pegada al suelo y no se vería si sube o baja. Lo que falta para la
 * meta ya lo dice el texto del ritmo, con número y todo. */
function _tangentes(xs, ys){
  var n = xs.length, d = [], m = [];
  for (var i = 0; i < n - 1; i++) d.push((ys[i+1] - ys[i]) / ((xs[i+1] - xs[i]) || 1));
  m.push(d[0]);
  for (var i = 1; i < n - 1; i++){
    if (d[i-1] * d[i] <= 0) m.push(0);                 // un pico: tangente plana
    else m.push((d[i-1] + d[i]) / 2);
  }
  m.push(d[n-2]);
  for (var i = 0; i < n - 1; i++){
    if (d[i] === 0){ m[i] = 0; m[i+1] = 0; continue; }
    var a = m[i] / d[i], b = m[i+1] / d[i];
    var h = Math.sqrt(a*a + b*b);
    if (h > 3){ m[i] = 3 * a * d[i] / h; m[i+1] = 3 * b * d[i] / h; }
  }
  return m;
}

function graficoMeta(m, ancho, alto){
  var h = (m.hist || []).filter(function(p){ return p && p.f && p.v != null; });
  if (h.length < 2) return null;
  if (h.length > 40) h = h.slice(-40);

  var ns = "http://www.w3.org/2000/svg";
  var svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 " + ancho + " " + alto);
  svg.setAttribute("width", "100%");
  svg.setAttribute("height", alto);
  svg.setAttribute("class", "grf");

  var t0 = new Date(h[0].f + "T12:00:00").getTime();
  var t1 = new Date(h[h.length-1].f + "T12:00:00").getTime();
  var vs = h.map(function(p){ return +p.v; });
  var lo = Math.min.apply(null, vs), hi = Math.max.apply(null, vs);
  if (hi === lo){ hi = lo + 1; lo = lo - 1; }
  var P = 6, W = ancho - P * 2, H = alto - P * 2;
  var xs = h.map(function(p){
    var t = new Date(p.f + "T12:00:00").getTime();
    return P + (t1 === t0 ? W : W * (t - t0) / (t1 - t0));
  });
  var ys = vs.map(function(v){ return P + H - H * (v - lo) / (hi - lo); });

  var mt = _tangentes(xs, ys);
  var dd = "M " + xs[0] + " " + ys[0];
  for (var i = 0; i < xs.length - 1; i++){
    var dx = (xs[i+1] - xs[i]) / 3;
    dd += " C " + (xs[i] + dx) + " " + (ys[i] + mt[i] * dx) + " " +
                  (xs[i+1] - dx) + " " + (ys[i+1] - mt[i+1] * dx) + " " +
                  xs[i+1] + " " + ys[i+1];
  }

  var uid = "g" + (m.id || "x").replace(/[^a-z0-9]/gi, "");
  var defs = document.createElementNS(ns, "defs");
  var lg = document.createElementNS(ns, "linearGradient");
  lg.setAttribute("id", uid); lg.setAttribute("x1","0"); lg.setAttribute("y1","0");
  lg.setAttribute("x2","0"); lg.setAttribute("y2","1");
  [["0%", ".38"], ["100%", "0"]].forEach(function(a){
    var st = document.createElementNS(ns, "stop");
    st.setAttribute("offset", a[0]);
    st.setAttribute("stop-color", "var(--tono)");
    st.setAttribute("stop-opacity", a[1]);
    lg.appendChild(st);
  });
  defs.appendChild(lg); svg.appendChild(defs);

  var area = document.createElementNS(ns, "path");
  area.setAttribute("d", dd + " L " + xs[xs.length-1] + " " + (P+H) + " L " + xs[0] + " " + (P+H) + " Z");
  area.setAttribute("fill", "url(#" + uid + ")");
  area.setAttribute("class", "grfarea");
  svg.appendChild(area);

  var lin = document.createElementNS(ns, "path");
  lin.setAttribute("d", dd);
  lin.setAttribute("fill", "none");
  lin.setAttribute("stroke", "var(--tono)");
  lin.setAttribute("stroke-width", "2");
  lin.setAttribute("stroke-linecap", "round");
  lin.setAttribute("stroke-linejoin", "round");
  lin.setAttribute("class", "grflinea");
  svg.appendChild(lin);

  var pt = document.createElementNS(ns, "circle");
  pt.setAttribute("cx", xs[xs.length-1]); pt.setAttribute("cy", ys[ys.length-1]);
  pt.setAttribute("r", "3.4"); pt.setAttribute("fill", "var(--tono)");
  pt.setAttribute("class", "grfpunto");
  svg.appendChild(pt);

  svg.setAttribute("aria-label", h.length + " registros, de " + nf(vs[0]) + " a " + nf(vs[vs.length-1]));
  return svg;
}

/* ── la compuerta, en grande ─────────────────────────────────────────────
 * Esta no es una meta más y por eso no vale el gráfico genérico: su cifra
 * (visitas_mes) SE REINICIA EL DÍA 1. Dibujar la curva de diciembre
 * estirada hasta el 31 de enero daría un aterrizaje de 324 visitas que no
 * va a existir, porque en enero se empieza otra vez en cero.
 *
 * Lo que de verdad se compara son RITMOS: cuántas visitas al día trae hoy
 * contra cuántas necesita al día para pasar la compuerta. Por eso el eje X
 * son los días DEL MES y no un calendario corrido: encima del mismo eje
 * caben la curva real de diciembre y la recta que haría falta en enero. */
function porDia(hist){
  var m = {};
  (hist || []).forEach(function(p){ if (p && p.f && p.v != null) m[p.f] = +p.v; });
  return Object.keys(m).sort().map(function(f){ return { f: f, v: m[f] }; });
}

function graficoCompuerta(m){
  var h = porDia(m.hist);
  if (h.length < 2) return null;
  var meta = +m.objetivo || 0, fin = m.hasta;
  if (!meta || !fin) return null;

  /* Los mismos números que el texto de la fila: si el gráfico y la frase
     de abajo se calcularan por separado, un día dirían cosas distintas. */
  var q = ritmo(m);
  if (!q.reinicia || q.diario == null) return null;
  var diasMes = diasDelMesDe(fin);
  var ritmo_ = q.diario, hace = q.proyecta, necesita = q.necesita, veces = q.veces || 0;

  var caja = el("div", "cmp");
  var cab = el("div", "cmpcab");
  cab.appendChild(el("b", null, "La compuerta del 31 de enero"));
  cab.appendChild(el("span", null, "la cifra se reinicia el día 1 · lo que se compara es el ritmo"));
  caja.appendChild(cab);

  var ns = "http://www.w3.org/2000/svg";
  var W = 680, H = 250, P = 34, PB = 26;
  var svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 " + W + " " + H);
  svg.setAttribute("width", "100%"); svg.setAttribute("class", "grf cmpsvg");

  function X(d){ return P + (W - P - 14) * (d - 1) / (diasMes - 1); }
  function Y(v){ return H - PB - (H - PB - 18) * Math.min(1, v / meta); }

  function crea(t, a){
    var n = document.createElementNS(ns, t);
    for (var k in a) n.setAttribute(k, a[k]);
    return n;
  }
  /* Cuatro líneas de referencia: sin ellas no se sabe si la curva de abajo
     son cien visitas o mil. */
  [0, .25, .5, .75, 1].forEach(function(f){
    svg.appendChild(crea("line", {x1:P, y1:Y(meta*f), x2:W-14, y2:Y(meta*f),
      stroke:"var(--raya)", "stroke-width":1}));
    var t = crea("text", {x:P-8, y:Y(meta*f)+4, "text-anchor":"end", class:"cmpeje"});
    t.textContent = nf(Math.round(meta*f));
    svg.appendChild(t);
  });

  // la recta que haría falta en enero
  svg.appendChild(crea("line", {x1:X(1), y1:Y(0), x2:X(diasMes), y2:Y(meta),
    stroke:"var(--tono)", "stroke-width":2, "stroke-dasharray":"7 6",
    opacity:".85", class:"cmpmeta"}));
  // a dónde llega enero con el ritmo de hoy
  svg.appendChild(crea("line", {x1:X(1), y1:Y(0), x2:X(diasMes), y2:Y(hace),
    stroke:"#E0674F", "stroke-width":2.5, "stroke-linecap":"round", class:"cmpreal"}));
  // y la curva de diciembre, que es de donde sale ese ritmo
  var dd = "M " + X(h[0].f.slice(8)) + " " + Y(h[0].v);
  h.forEach(function(p){ dd += " L " + X(+p.f.slice(8)) + " " + Y(p.v); });
  svg.appendChild(crea("path", {d:dd, fill:"none", stroke:"var(--tenue)",
    "stroke-width":1.5, "stroke-dasharray":"2 4", class:"cmpdic"}));

  var et = crea("text", {x:X(diasMes)-4, y:Y(hace)-10, "text-anchor":"end", class:"cmpet"});
  et.textContent = nf(hace);
  svg.appendChild(et);
  var em = crea("text", {x:X(diasMes)-4, y:Y(meta)+20, "text-anchor":"end", class:"cmpetm"});
  em.textContent = nf(meta);
  svg.appendChild(em);

  [1, Math.round(diasMes/2), diasMes].forEach(function(d){
    var t = crea("text", {x:X(d), y:H-6, "text-anchor":"middle", class:"cmpeje"});
    t.textContent = d;
    svg.appendChild(t);
  });
  caja.appendChild(svg);

  var pie = el("div", "cmppie");
  [[nd(ritmo_) + "/día", "lo que traes hoy"],
   [nd(necesita) + "/día", "lo que haría falta"],
   [(veces >= 10 ? Math.round(veces) : nd(veces)) + "×", "la diferencia"]
  ].forEach(function(x){
    var d = el("div");
    d.appendChild(el("b", null, x[0]));
    d.appendChild(el("span", null, x[1]));
    pie.appendChild(d);
  });
  caja.appendChild(pie);
  return caja;
}

function colorAvance(p){
  if (p === null) return "var(--raya)";
  if (p >= 100) return "var(--listo)";
  if (p >= 50) return "var(--tono)";
  return "var(--ambar)";
}

/* De dónde sale sola cada meta. La clave es el campo que devuelve
   ?que=metricas; el título se compara sin tildes ni mayúsculas. */
var FUENTE_METAS = [
  ["resenas de google", "clinica", "resenas"],
  ["facturar", "clinica", "ingresos_mes"],
  /* "cobrar" se fue el 17-dic. Se alimentaba de por_cobrar, y Diego aclaró
     que ese número NO es deuda cobrable: son saldos de presupuestos que se
     pagan conforme avanza el tratamiento, más pacientes sin confirmar. Una
     meta que se mueve sola con una cifra que no significa lo que dice es
     peor que una meta a mano. */
  ["cerrar presupuestos", "clinica", "propuestas_cerradas"],
  /* La cifra que de verdad mide Mes Cero: cuánta gente puso SUS cifras.
     Las visitas se pueden inflar con un robot; esta no. */
  ["pone sus cifras", "mescero", "embudo.propias"],
  ["llegar a s/ 1,727 vendidos", "essenza", "vendido"],
  ["gift cards", "clinica", "giftcards"],
  ["plan sonrisa", "clinica", "membresias"],
  /* Mes Cero llega anidado: su puente devuelve visitas y buscador por
     separado, por eso el campo lleva punto. Y es visitas_mes y no nada
     de Search Console a propósito: Search Console solo ve las búsquedas
     de Google, y el tráfico de Mes Cero viene del enlace de TikTok. */
  ["compuerta", "mescero", "visitas.visitas_mes"]
];

/* Saca un campo que puede venir anidado: "visitas.visitas_mes". */
function _campoHondo(obj, ruta){
  var partes = ruta.split(".");
  for (var i = 0; i < partes.length && obj != null; i++) obj = obj[partes[i]];
  return obj;
}

function _plano(x){
  return String(x || "").toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

/* ───────── traer las cifras de afuera ─────────
 *
 * Antes esto solo pasaba si Diego iba a Objetivos y pulsaba ↻. Con el
 * marcador de Progreso eso ya no sirve: si los puntos y las barras solo
 * se mueven cuando uno se acuerda de pedirlo, no motivan nada. Ahora se
 * trae solo al abrir el app y al volver a él.
 *
 * Con freno, eso sí: el puente es un Apps Script y tarda lo suyo, así
 * que no se consulta más de una vez cada media hora salvo que se pida a
 * mano. Y solo se guarda si de verdad cambió algo, para no pelearse con
 * el otro aparato por una escritura que no cambia nada.
 */

var CADA = 30 * 60 * 1000;          // media hora
var trayendo = false;

function aplicarMetricas(d){
  var cambios = [];
  metasMedibles().forEach(function(m){
    var t = _plano(m.titulo);
    FUENTE_METAS.forEach(function(f){
      if (t.indexOf(f[0]) === -1) return;
      var origen = d[f[1]];
      if (!origen || origen.error) return;
      var v = null;
      if (f[2] === "por_cobrar_cobrado"){
        /* La meta es cobrar 10,000 de los 19,850: lo cobrado es lo que
           bajó la deuda desde el punto de partida, no el saldo. */
        var base = +m.base_cobranza || 19850;
        if (m.base_cobranza == null) m.base_cobranza = base;
        v = Math.max(0, Math.round((base - (+origen.por_cobrar || 0)) * 100) / 100);
      } else if (f[2] === "propuestas_cerradas"){
        var b2 = +m.base_propuestas || 14;
        if (m.base_propuestas == null) m.base_propuestas = b2;
        v = Math.max(0, b2 - (+origen.propuestas_sin_respuesta || 0));
      } else {
        v = +_campoHondo(origen, f[2]);
      }
      if (v == null || isNaN(v)) return;
      /* Si Diego la puso a mano, no se le pisa. Antes el puente le borraba
         el número en la siguiente vuelta, sin avisar: por eso parecía que
         la meta "no se dejaba cambiar". */
      if (m.manual) return;
      if (Math.abs((+m.actual || 0) - v) < 0.005) return;
      if (m.desde == null || m.desde === "") m.desde = m.actual || 0;
      m.hist = (m.hist || []).concat([{ f: hoyISO(), v: v }]).slice(-40);
      cambios.push({ titulo: m.titulo, de: +m.actual || 0, a: v });
      m.actual = v;
    });
  });
  return cambios;
}

function fallosDe(d){
  var f = [];
  ["clinica", "essenza", "mescero"].forEach(function(k){
    if (!d[k]) return;
    if (d[k].error) f.push(k + ": " + d[k].error);
    else if (d[k].visitas && d[k].visitas.error) f.push(k + ": " + d[k].visitas.error);
  });
  return f;
}

function traerMetricas(opciones){
  var o = opciones || {};
  if (trayendo) return Promise.resolve(null);
  if (!o.aLaFuerza && est.metricasAl && Date.now() - est.metricasAl < CADA){
    return Promise.resolve(null);
  }
  trayendo = true;
  if (o.aviso) aviso("trayendo cifras…");
  return fetch("/api/metricas", { credentials: "same-origin" })
    .then(function(r){ return r.json(); })
    .then(function(d){
      if (!d || !d.ok) throw new Error("respuesta rara");
      var cambios = aplicarMetricas(d);
      est.metricasAl = Date.now();
      /* Siempre se guarda la hora, aunque no cambie ningún número: si no,
         se volvería a consultar el puente cada vez que se abre el app. */
      guardar(); pintar();
      return { cambios: cambios, fallos: fallosDe(d) };
    })
    .catch(function(err){
      if (o.aviso) aviso("no se pudieron traer las cifras", true);
      return { error: err.message || "falló" };
    })
    .then(function(r){ trayendo = false; return r; });
}

/* El botón de Objetivos: igual que el automático pero sin freno y
   contando en voz alta lo que cambió. */
/* Sin botón se consulta en silencio: lo llama también el "volver a
   automática" de una meta suelta, donde no hay botón que poner en espera
   ni tiene sentido soltarle un alert con el resumen de todas. */
function actualizarMetas(boton){
  var antes = boton ? boton.textContent : "";
  if (boton){ boton.textContent = "consultando…"; boton.disabled = true; }
  return traerMetricas({ aLaFuerza: true }).then(function(r){
    if (boton){ boton.textContent = antes; boton.disabled = false; }
    if (!r) return;
    if (!boton){ pintar(); return; }
    if (r.error){ alert("No se pudo consultar: " + r.error); return; }
    var msg = r.cambios.length
      ? "Actualizadas " + r.cambios.length + ":\n\n" + r.cambios.map(function(c){
          return c.titulo.slice(0, 34) + ": " + nf(c.de) + " → " + nf(c.a); }).join("\n")
      : "Todo estaba al día, no cambió nada.";
    if (r.fallos.length) msg += "\n\nNo respondieron:\n" + r.fallos.join("\n");
    alert(msg);
  });
}

function haceCuanto(ms){
  if (!ms) return "nunca";
  var s = Math.round((Date.now() - ms) / 1000);
  if (s < 90) return "hace un momento";
  var m = Math.round(s / 60);
  if (m < 60) return "hace " + m + " min";
  var h = Math.round(m / 60);
  if (h < 24) return "hace " + h + (h === 1 ? " hora" : " horas");
  var d = Math.round(h / 24);
  return "hace " + d + (d === 1 ? " día" : " días");
}

function pintarObjetivos(l){
  var metas = metasMedibles();
  if (!metas.length){
    l.appendChild(el("div", "vacio",
      "Todavía no hay metas. Agrégalas en la sección Metas de cada proyecto."));
    return;
  }

  /* Una meta sin número no es una meta: es una decisión o un principio.
     "TikTok es el canal" o "que la clínica no dependa solo de mí" nunca van
     a tener un 40%. Mezcladas con las medibles ensuciaban las tres cifras de
     arriba y cada una mostraba un "falta ponerle números" que no era cierto:
     no le faltan, no le tocan. Van aparte, al pie, sin barra. */
  var conNumeros = metas.filter(function(m){ return avance(m) !== null; });
  var principios = metas.filter(function(m){ return avance(m) === null; });
  var logradas  = conNumeros.filter(function(m){ return avance(m) >= 100; }).length;
  var atrasadas = conNumeros.filter(function(m){
    var e = ritmo(m).estado; return e === "atrasada" || e === "vencida";
  }).length;

  var cab = el("div", "mescab");
  cab.appendChild(el("div", "nom", "Objetivos"));
  var ba = el("button", "hoyb traer", "↻ traer cifras");
  ba.title = "Leer los números de la clínica y de la tienda";
  ba.addEventListener("click", function(){ actualizarMetas(ba); });
  cab.appendChild(ba);
  l.appendChild(cab);

  var res = el("div", "obresumen");
  [[String(conNumeros.length), "metas medibles"],
   [String(logradas), logradas === 1 ? "lograda" : "logradas"],
   [String(atrasadas), atrasadas === 1 ? "atrasada" : "atrasadas"]].forEach(function(p){
    var d = el("div");
    d.appendChild(el("span", "n", p[0]));
    d.appendChild(el("span", "e", p[1]));
    res.appendChild(d);
  });
  l.appendChild(res);

  /* Lo que vence en el mes y medio que viene, arriba y junto, aunque sea de
     proyectos distintos. Agrupado solo por proyecto, la compuerta del 31 de
     enero quedaba enterrada entre metas sin fecha que no corren. */
  var pronto = conNumeros.filter(function(m){
    var d = diasEntre(hoyISO(), fechaLimite(m));
    return d !== null && d <= 45 && avance(m) < 100;
  }).sort(function(a, b){ return (fechaLimite(a) < fechaLimite(b)) ? -1 : 1; });

  if (pronto.length){
    l.appendChild(el("div", "obgrupo urge", "vence pronto"));
    var cp = el("div", "obtabla");
    pronto.forEach(function(m){ cp.appendChild(filaObjetivo(m, true)); });
    l.appendChild(cp);
  }

  var cmp = conNumeros.filter(function(m){ return m.reinicia && m.hasta; })[0];
  if (cmp){
    var gc = graficoCompuerta(cmp);
    if (gc) l.appendChild(gc);
  }

  var sug = conNumeros.filter(function(m){ return m.fechaSug; }).length;
  if (sug){
    l.appendChild(el("div", "obaviso",
      sug + (sug === 1 ? " fecha la puse yo y falta que la mires"
                       : " fechas las puse yo y faltan que las mires") +
      ". Cámbiala si no te cuadra, o tócale el «propuesta ✓» para darla por buena."));
  }

  var porProy = {};
  conNumeros.forEach(function(m){
    if (pronto.indexOf(m) !== -1) return;
    (porProy[m.proy] = porProy[m.proy] || []).push(m);
  });

  est.proyectos.forEach(function(p){
    var lista = porProy[p.id];
    if (!lista) return;
    l.appendChild(el("div", "obgrupo", p.nombre));
    var caja = el("div", "obtabla");
    lista.forEach(function(m){ caja.appendChild(filaObjetivo(m)); });
    l.appendChild(caja);
  });

  if (principios.length){
    l.appendChild(el("div", "obgrupo", "decisiones tomadas"));
    var cd = el("div", "obtabla");
    principios.forEach(function(m){ cd.appendChild(filaPrincipio(m)); });
    l.appendChild(cd);
  }
}

/* Un principio se lee y ya. Ni barra, ni «hoy», ni «meta»: lo único que
   necesita es poder editarse y poder irse cuando deja de valer. */
function filaPrincipio(m){
  var fila = el("div", "obfila simple");
  var izq = el("div");
  var nom = el("div", "nom", m.titulo);
  nom.contentEditable = "true";
  nom.addEventListener("blur", function(){
    if (nom.textContent.trim() && nom.textContent !== m.titulo){
      m.titulo = nom.textContent.trim(); guardar();
    }
  });
  izq.appendChild(nom);
  if (m.cuerpo) izq.appendChild(el("div", "nota", m.cuerpo));
  var pr = (est.proyectos || []).filter(function(p){ return p.id === m.proy; })[0];
  var pie = pr ? pr.nombre : "";
  var dd = diasEntre(hoyISO(), m.hasta);
  if (dd !== null) pie += (pie ? " · " : "") +
    (dd < 0 ? "era para hace " + (-dd) + " días"
            : dd === 0 ? "es para hoy" : "en " + dd + " días");
  if (pie) izq.appendChild(el("div", "obde", pie));
  fila.appendChild(izq);
  var ponle = el("button", "obvolver", "ponerle números");
  ponle.title = "Si en realidad sí se puede medir, dale una meta y pasa arriba";
  ponle.addEventListener("click", function(){
    m.objetivo = 1; m.actual = m.actual || 0; guardar(); pintar();
  });
  fila.appendChild(ponle);
  var qt = el("button", "obx", "×");
  qt.title = "Borrar";
  qt.addEventListener("click", function(){ borrar(m.id); });
  fila.appendChild(qt);
  return fila;
}

function filaObjetivo(m, conProyecto){
  var fila = el("div", "obfila");

  var izq = el("div");
  var nom = el("div", "nom", m.titulo);
  nom.contentEditable = "true";
  nom.addEventListener("blur", function(){
    if (nom.textContent.trim() && nom.textContent !== m.titulo){
      m.titulo = nom.textContent.trim(); guardar();
    }
  });
  izq.appendChild(nom);
  if (m.cuerpo) izq.appendChild(el("div", "nota", m.cuerpo));
  if (conProyecto){
    var pr = (est.proyectos || []).filter(function(p){ return p.id === m.proy; })[0];
    if (pr) izq.appendChild(el("div", "obde", pr.nombre));
  }

  /* Decir de dónde sale el número. Una cifra que cambia sola sin avisar
     parece un fallo; y una que Diego escribió y el puente revirtió en la
     vuelta siguiente es peor: parece que la meta no se deja editar. */
  var marca = el("div", "obmarca");
  function pintarMarca(){
    marca.textContent = "";
    var f = fuenteDe(m);
    if (f){
      var a = el("span", "obauto", "se actualiza sola · " + f);
      a.title = "Lo trae el puente. Si escribes el número a mano, se queda el tuyo.";
      marca.appendChild(a);
    } else if (m.manual){
      var v = el("button", "obvolver", "↻ volver a automática");
      v.addEventListener("click", function(){
        m.manual = false; guardar(); pintarMarca(); actualizarMetas();
      });
      marca.appendChild(v);
    }
  }
  pintarMarca();
  izq.appendChild(marca);
  fila.appendChild(izq);

  var barra, pieTxt, ritTxt;
  function refrescar(){
    var p = avance(m);
    barra.style.width = (p === null ? 0 : p) + "%";
    barra.style.background = colorAvance(p);
    pieTxt.textContent = p === null ? "falta ponerle números"
      : p + "%" + (m.objetivo ? "  ·  " + nf(m.actual || 0) + " de " + nf(m.objetivo) : "");
    /* Debajo del porcentaje va lo que de verdad se decide con esto: si el
       ritmo de hoy llega o no llega a la fecha. */
    var t = textoRitmo(m);
    ritTxt.className = "obrit " + t[0];
    ritTxt.textContent = t[1];
  }

  function cifra(etiqueta, clave){
    var c = el("div", "obcifra");
    c.appendChild(el("span", "et", etiqueta));
    var inp = el("input");
    inp.inputMode = "decimal";
    inp.placeholder = "—";
    inp.value = m[clave] != null && m[clave] !== "" ? nf(m[clave]) : "";
    inp.addEventListener("focus", function(){
      inp.value = m[clave] != null && m[clave] !== "" ? String(m[clave]) : "";
      setTimeout(function(){ inp.select(); }, 0);
    });
    inp.addEventListener("blur", function(){
      var txt = inp.value.trim();
      var v;
      if (txt === ""){ v = ""; } else { try { v = calcular(txt); } catch (e){ v = +txt || 0; } }
      var cambio = String(m[clave] == null ? "" : m[clave]) !== String(v);
      if (clave === "actual" && cambio && v !== ""){
        if (m.desde == null || m.desde === "") m.desde = m.actual != null ? m.actual : 0;
        m.hist = (m.hist || []).concat([{ f: hoyISO(), v: v }]).slice(-40);
        /* Lo escrito a mano manda: si no, el puente lo revertía solo. */
        if (fuenteDe(m)) m.manual = true;
      }
      m[clave] = v;
      inp.value = v === "" ? "" : nf(v);
      if (cambio){ guardar(); refrescar(); }
    });
    c.appendChild(inp);
    return c;
  }

  fila.appendChild(cifra("hoy", "actual"));
  fila.appendChild(cifra("meta", "objetivo"));


  var zona = el("div", "obbarra");
  var linea = el("div", "linea");
  barra = el("i");
  linea.appendChild(barra);
  var pie = el("div", "pie");
  pieTxt = el("span");
  pie.appendChild(pieTxt);
  var mov = el("b");
  var h = m.hist || [];
  if (h.length > 1){
    var d = (+h[h.length - 1].v) - (+h[0].v);
    mov.textContent = (d >= 0 ? "+" : "") + nf(d) + " desde " + h[0].f.slice(5);
  }
  pie.appendChild(mov);
  ritTxt = el("div", "obrit");
  zona.appendChild(linea); zona.appendChild(pie);
  var g = graficoMeta(m, 190, 44);
  if (g){
    var cg = el("div", "grfcaja");
    cg.appendChild(g);
    zona.appendChild(cg);
  }
  zona.appendChild(ritTxt);
  fila.appendChild(zona);

  var fe = el("div", "obfecha");
  /* Un botón que abre los atajos, en vez del calendario del sistema. */
  var bFe = el("button", "obfe" + (m.fechaSug ? " sug" : "") + (m.mensual ? " mes" : ""),
                m.mensual ? "al mes" : fechaCorta(m.hasta));
  bFe.type = "button";
  bFe.title = "Cambiar la fecha";
  bFe.addEventListener("click", function(){
    abrirFecha({
      titulo: m.titulo, valor: m.hasta || "", mensual: !!m.mensual, conMensual: true,
      poner: function(f, mensual){
        m.hasta = f; m.mensual = mensual;
        if (m.fechaSug) delete m.fechaSug;   // tocarla ya es revisarla
        guardar();
      }
    });
  });
  fe.appendChild(bFe);
  /* Las fechas que puse yo van marcadas hasta que Diego las mire. Una fecha
     inventada por mí y una decidida por él no valen lo mismo. */
  if (m.fechaSug){
    var ok = el("button", "obsug", "propuesta ✓");
    ok.type = "button";
    ok.title = "Esta fecha la puse yo. Tócala para darla por buena, o cámbiala.";
    ok.addEventListener("click", function(){ delete m.fechaSug; guardar(); pintar(); });
    fe.appendChild(ok);
  }
  fila.appendChild(fe);

  var qt = el("button", "obx", "×");
  qt.title = "Borrar esta meta";
  qt.addEventListener("click", function(){ borrar(m.id); });
  fila.appendChild(qt);

  refrescar();
  return fila;
}

/* Trae las finanzas del libro de Google de ese año. Solo lectura: la app
   nunca escribe en su libro, que lleva años y no se toca sin pensarlo. */
function traerDeLaHoja(anio, boton){
  var antes = boton.textContent;
  boton.textContent = "trayendo…"; boton.disabled = true;
  fetch("/api/finanzas?anio=" + encodeURIComponent(anio), { credentials: "same-origin" })
    .then(function(r){ return r.json(); })
    .then(function(d){
      if (!d || !d.ok) throw new Error((d && d.error) || "respuesta rara");
      var meses = Object.keys(d.finanzas || {});
      if (!meses.length) throw new Error("ese libro no trajo meses");
      if (!confirm("Tu libro de " + anio + " tiene " + meses.length +
                   " meses.\n\nEsto reemplaza las finanzas de " + anio +
                   " en la app. Lo que hayas editado acá y no esté en la hoja se pierde.\n\n¿Seguir?")){
        boton.textContent = antes; boton.disabled = false; return;
      }
      meses.forEach(function(m){ est.finanzas[m] = d.finanzas[m]; });
      if (d.fijos && d.fijos.length) est.fijos = d.fijos;
      guardar(); pintar();
    })
    .catch(function(err){
      alert("No se pudo traer: " + err.message);
      boton.textContent = antes; boton.disabled = false;
    });
}

/* Se consulta la hoja al entrar, no en cada repintado: son siete segundos y
   70 KB por consulta, y pintarFinanzas() corre también al cambiar de mes o
   al abrir un desglose. Con un minuto de gracia basta para que se sienta en
   vivo sin machacar el Apps Script. */
var finTraido = 0, finTrayendo = false;

function refrescarHoja(anio){
  if (finTrayendo || Date.now() - finTraido < 60000) return;
  finTrayendo = true;
  fetch("/api/finanzas?anio=" + encodeURIComponent(anio), { credentials: "same-origin" })
    .then(function(r){ return r.json(); })
    .then(function(d){
      finTraido = Date.now();
      if (!d || !d.ok || !d.finanzas) return;
      /* Solo se guarda y se repinta si de verdad cambió algo: si no, cada
         minuto habría una escritura al servidor y un parpadeo de pantalla. */
      var antes = JSON.stringify(est.finanzas) + JSON.stringify(est.fijos || []);
      Object.keys(d.finanzas).forEach(function(m){ est.finanzas[m] = d.finanzas[m]; });
      if (d.fijos && d.fijos.length) est.fijos = d.fijos;
      if (JSON.stringify(est.finanzas) + JSON.stringify(est.fijos || []) === antes) return;
      guardar();
      if (pestana === "finanzas"){ pintar(); aviso("tu hoja cambió · actualizado"); }
    })
    .catch(function(){ finTraido = Date.now(); })   // sin conexión: no insistir
    .then(function(){ finTrayendo = false; });
}

function pintarFinanzas(l){
  camposMes = []; refrescosMes = [];
  refrescarHoja(+(mesFin || hoyISO()).split("-")[0]);
  var sinMes = FIN_SOLO_LECTURA && !(est.finanzas || {})[mesFin || hoyISO().slice(0,7)];
  var hoy = hoyISO();
  if (!mesFin) mesFin = hoy.slice(0, 7);
  var anio = +mesFin.split("-")[0], mes = +mesFin.split("-")[1] - 1;
  var repintar = function(){ pintar(); };   // solo cuando cambia la estructura

  var cab = el("div", "mescab");
  var ant = el("button", null, "‹");
  ant.addEventListener("click", function(){ moverFin(-1); });
  var sig = el("button", null, "›");
  sig.addEventListener("click", function(){ moverFin(1); });
  var bh = el("button", "hoyb", "hoy");
  bh.addEventListener("click", function(){ mesFin = hoy.slice(0,7); pintar(); });
  var bt = el("button", "hoyb traer", "↻ mi hoja " + anio);
  bt.title = "Tu hoja de Google manda. Esto la vuelve a consultar ahora mismo.";
  bt.addEventListener("click", function(){
    finTraido = 0;                       // saltarse el minuto de gracia
    bt.textContent = "consultando…"; bt.disabled = true;
    refrescarHoja(anio);
    setTimeout(function(){ bt.textContent = "↻ mi hoja " + anio; bt.disabled = false; }, 9000);
  });
  cab.appendChild(ant);
  cab.appendChild(el("div", "nom", MESES[mes] + " " + anio));
  cab.appendChild(sig); cab.appendChild(bh); cab.appendChild(bt);
  l.appendChild(cab);

  var cuentas = cuentasDe(mesFin);
  if (!cuentas.length){
    var v = el("div", "vacio",
      "Este mes está vacío. Agrega una cuenta para proyectar lo que esperas que entre y salga.");
    l.appendChild(v);
  }

  cuentas.forEach(function(c, idx){
    var caja = el("div", "ctabox");
    var refrescos = [];
    var registrar = function(fn){ refrescos.push(fn); };
    var refrescar = function(){ refrescos.forEach(function(fn){ fn(); }); };
    refrescosMes.push(refrescar);

    var h3 = el("h3", null, c.nombre);
    var elPct = el("span", "pct");
    h3.appendChild(elPct);
    var x = el("button", "x", "×");
    x.addEventListener("click", function(){
      if (!confirm("¿Quitar la cuenta «" + c.nombre + "» de " + MESES[mes] + "?")) return;
      cuentas.splice(idx, 1); guardar(); repintar();
    });
    h3.appendChild(x);
    caja.appendChild(h3);

    var barra = el("div", "barra-cta");
    var ib = el("i");
    barra.appendChild(ib);
    caja.appendChild(barra);
    registrar(function(){
      var q2 = cuadre(c);
      var p2 = q2.gProy ? Math.round(q2.gReal / q2.gProy * 100) : 0;
      elPct.textContent = p2 + "% pagado";
      ib.style.width = Math.min(p2, 100) + "%";
    });

    var doble = el("div", "doble");
    doble.appendChild(tablaFin(c, "gastos", repintar, registrar));
    doble.appendChild(tablaFin(c, "ingresos", repintar, registrar));
    caja.appendChild(doble);

    var ini = el("div", "inicio-mes");
    ini.appendChild(el("span", null, "Inicio del mes"));
    ini.appendChild(el("span", "sol", "S/"));
    ini.appendChild(campo(c, "inicio", true, refrescar));
    caja.appendChild(ini);

    var res = el("div", "resumen-c");
    var valores = [];
    ["Total ingresos", "Total gastos", "Dinero actual", "Proyectado fin de mes"].forEach(function(et, n){
      var d = el("div", n === 3 ? "destacado" : null);
      d.appendChild(el("span", "e", et));
      var v = el("span", "v");
      v.appendChild(el("span", "sol", "S/"));
      var txt = document.createTextNode("");
      v.appendChild(txt);
      d.appendChild(v); res.appendChild(d);
      valores.push({ v: v, txt: txt });
    });
    registrar(function(){
      var q2 = cuadre(c);
      var datos = [[q2.iReal, ""], [q2.gReal, ""],
                   [q2.actual, q2.actual < 0 ? "mal" : "bien"],
                   [q2.fin, q2.fin < 0 ? "mal" : "bien"]];
      valores.forEach(function(o, n){
        o.txt.nodeValue = " " + nf(datos[n][0]);
        o.v.className = "v" + (datos[n][1] ? " " + datos[n][1] : "");
      });
    });
    caja.appendChild(res);
    refrescar();
    l.appendChild(caja);
  });

  var nueva = el("button", "fila-mas", "+ cuenta nueva en " + MESES[mes]);
  nueva.addEventListener("click", function(){
    var n = prompt("¿Cómo se llama la cuenta?", "");
    if (!n) return;
    cuentas.push({ nombre: n, inicio: 0, gastos: [], ingresos: [] });
    guardar(); repintar();
  });
  l.appendChild(nueva);

  if (est.fijos && est.fijos.length){
    l.appendChild(el("h2", null, "Gastos fijos"));
    var caja2 = el("div", "ctabox");
    var tb = el("table", "fin");
    var trh = el("tr");
    ["Concepto", "Monto", "Cuota", "Falta", ""].forEach(function(x){ trh.appendChild(el("th", null, x)); });
    var th = el("thead"); th.appendChild(trh); tb.appendChild(th);
    var tbody = el("tbody");
    est.fijos.forEach(function(f, n){
      var tr = el("tr");
      var t1 = el("td"); t1.appendChild(campo(f, "concepto", false)); tr.appendChild(t1);
      var t2 = el("td"); t2.appendChild(campo(f, "monto", true, repintar)); tr.appendChild(t2);
      var t3 = el("td"); t3.appendChild(campo(f, "cuota", false)); tr.appendChild(t3);
      var t4 = el("td"); t4.appendChild(campo(f, "falta", true, repintar)); tr.appendChild(t4);
      var t5 = el("td");
      var q2 = el("button", "quita", "×");
      q2.addEventListener("click", function(){ est.fijos.splice(n, 1); guardar(); repintar(); });
      t5.appendChild(q2); tr.appendChild(t5);
      tbody.appendChild(tr);
    });
    tb.appendChild(tbody);
    caja2.appendChild(tb);
    var mas2 = el("button", "fila-mas", "+ gasto fijo");
    mas2.addEventListener("click", function(){
      est.fijos.push({ concepto: "", monto: 0, cuota: "", notas: "", falta: 0 });
      guardar(); repintar();
    });
    caja2.appendChild(mas2);
    l.appendChild(caja2);
  }
}

/* «5/30» pasa a «6/30». Lo que no tenga esa forma se deja igual. */
function siguienteCuota(q){
  var m = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(String(q || ""));
  if (!m) return q || "";
  var va = +m[1] + 1, de = +m[2];
  return Math.min(va, de) + "/" + de;
}

function moverFin(n){
  var a = +mesFin.split("-")[0], m = +mesFin.split("-")[1] - 1 + n;
  var d = new Date(a, m, 1);
  var nuevo = d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2);

  /* Heredar el mes anterior SOLO si la app manda. Con la hoja de Google de
     por medio esto era una trampa: al pasar a enero la app se inventaba el
     mes copiando diciembre, lo guardaba, y Diego veía cifras fabricadas
     creyendo que eran las de su hoja. Un mes que no está en la hoja tiene
     que verse vacío y decirlo. */
  if (!FIN_SOLO_LECTURA && !est.finanzas[nuevo] && est.finanzas[mesFin]){
    est.finanzas[nuevo] = est.finanzas[mesFin].map(function(c){
      var fijos = c.gastos.filter(function(g){ return (g.q || "").trim(); })
        .map(function(g){
          var copia = { t: g.t, c: +g.c || 0, p: 0, q: siguienteCuota(g.q) };
          if (g.c_f) copia.c_f = g.c_f;
          return copia;
        });
      return { nombre: c.nombre, inicio: Math.round(cuadre(c).fin * 100) / 100,
               gastos: fijos, ingresos: [] };
    });
    guardar();
  }
  mesFin = nuevo;
  pintar();
}

function mover(n){
  var a = +mesVista.split("-")[0], m = +mesVista.split("-")[1] - 1 + n;
  var d = new Date(a, m, 1);
  mesVista = d.getFullYear() + "-" + ("0"+(d.getMonth()+1)).slice(-2);
  pintar();
}

/* ── el alto real del recuadro del día ──────────────────────────────────
 * Dos cosas lo rompían y las dos se ven igual: "no se desplaza bien".
 *   1. El título con las pestañas (.tope) también está pegado arriba, así
 *      que un top fijo metía la cabecera del recuadro por debajo de él y el
 *      contador "5/12" desaparecía justo al marcar.
 *   2. Con la página arriba del todo el recuadro NO empieza a 14px del
 *      borde: empieza donde lo pone la rejilla. Darle 100vh de alto lo
 *      pasaba de la pantalla y el último hábito quedaba cortado por debajo,
 *      sin barra que lo alcanzara, que era el síntoma original.
 * Por eso el alto se mide al desplazar: siempre llega justo al pie de la
 * pantalla, esté la página donde esté. */
function ajustaLado(){
  var tope = document.querySelector(".tope");
  var alto = tope ? tope.offsetHeight : 0;
  document.documentElement.style.setProperty("--tope", alto + "px");
  var caja = document.querySelector(".ladohoy");
  if (!caja) return;
  if (window.innerWidth < 980){ caja.style.maxHeight = ""; return; }
  var arriba = Math.max(caja.getBoundingClientRect().top, alto + 14);
  caja.style.maxHeight = Math.max(240, window.innerHeight - arriba - 14) + "px";
}
var ladoPend = false;
function pideAjuste(){
  if (ladoPend) return;
  ladoPend = true;
  requestAnimationFrame(function(){ ladoPend = false; ajustaLado(); });
}
window.addEventListener("scroll", pideAjuste, { passive: true });
window.addEventListener("resize", pideAjuste);

/* La animación de entrada va SOLO al cambiar de pestaña, no en cada repintado.
   pintar() se llama entero cada vez que se marca un hábito o se toca un paso;
   animar ahí haría que la pantalla parpadeara a cada toque, que es lo
   contrario de fluido. */
var ultimaPestana = null;

function pintar(){
  pintarMenu();
  var l = document.getElementById("lienzo");
  l.textContent = "";
  var cambio = (pestana !== ultimaPestana);
  ultimaPestana = pestana;
  l.classList.remove("entra");
  if (cambio){
    void l.offsetWidth;        // reiniciar la animación: sin esto no vuelve a correr
    l.classList.add("entra");
  }
  l.className = "hoja-c" + (pestana === "finanzas" || pestana === "objetivos" ||
                            pestana === "ley" ? " ancha" : "");

  if (pestana === "inicio"){
    pintarInicio(l);
    ajustaLado();
  } else if (pestana === "agenda"){
    pintarAgenda(l);
  } else if (pestana === "finanzas"){
    pintarFinanzas(l);
  } else if (pestana === "objetivos"){
    pintarObjetivos(l);
  } else if (pestana === "progreso"){
    pintarProgreso(l);
  } else if (pestana === "ley"){
    pintarLey(l);
  } else if (pestana === "dia"){
    pintarMiDia(l);
  } else {
    /* Los videos van primero: es lo que Diego abre a mirar cada mañana.
       Si no hay ninguno en ese proyecto, la sección ni aparece. */
    if (deProyecto(pestana, "video").length) l.appendChild(seccionVideos(pestana));
    ["meta", "pendiente", "texto"].forEach(function(t){
      l.appendChild(seccion(TIPOS[t], deProyecto(pestana, t), pestana, t));
    });
  }
}

/* ───────── acciones ───────── */
function editar(id, campo, valor){
  var it = est.items.find(function(x){ return x.id === id; });
  if (!it) return;
  if (it[campo] === valor) return;
  it[campo] = valor;
  if (campo === "estado") it.hechoEl = valor === "hecha" ? new Date().toISOString().slice(0,10) : "";
  guardar();
  if (campo === "estado") pintar();
}
function borrar(id){
  var it = est.items.find(function(x){ return x.id === id; });
  if (!it) return;
  if (!confirm("¿Borrar «" + (it.titulo || "").slice(0, 60) + "»?")) return;
  est.items = est.items.filter(function(x){ return x.id !== id; });
  guardar(); pintar();
}
/* ───────── el diálogo de un deseo ─────────
 *
 * Se edita sobre una COPIA y solo se vuelca al guardar: si cancela a mitad,
 * no queda media foto ni medio paso metidos en sus datos.
 */
var deseoEd = null;

function abrirDeseo(id){
  var d = id ? (est.deseos || []).find(function(x){ return x.id === id; }) : null;
  deseoEd = d ? JSON.parse(JSON.stringify(d))
              : { id: uid("d"), titulo: "", porque: "", foto: "", pasos: [],
                  logrado: false, logradoEl: "" };
  document.getElementById("dsTit").textContent = d ? "Editar" : "Algo que quiero";
  document.getElementById("dsTitulo").value = deseoEd.titulo;
  document.getElementById("dsPorque").value = deseoEd.porque;
  document.getElementById("dsBorrar").style.display = d ? "" : "none";
  pintarFotoDeseo(); pintarPasosDeseo(); pintarLogroDeseo();
  document.getElementById("dDeseo").showModal();
}

function pintarFotoDeseo(){
  var pv = document.getElementById("dsPrev");
  pv.style.backgroundImage = deseoEd.foto ? "url(" + urlFoto(deseoEd.foto) + ")" : "";
  document.getElementById("dsFotoNo").style.display = deseoEd.foto ? "" : "none";
}

/* Manda la imagen al servidor y se queda solo con el id. Antes el data: se
   metía dentro del estado y viajaba entero en cada guardado. */
function subirFoto(cuerpo, aviso_){
  aviso(aviso_ || "subiendo la foto…");
  return fetch("/api/foto", { method: "POST", credentials: "same-origin",
                              headers: {"Content-Type": "application/json"},
                              body: JSON.stringify(cuerpo) })
    .then(function(r){ return r.json().then(function(j){
      if (!r.ok) throw new Error(j.detail || "no se pudo"); return j; }); })
    .then(function(j){
      if (deseoEd.foto && deseoEd.foto !== j.id) limpiarPendiente = true;
      deseoEd.foto = j.id;
      pintarFotoDeseo();
      aviso("foto lista · " + Math.round(j.bytes / 1024) + " KB");
    })
    .catch(function(e){ aviso(String(e.message || e), true); });
}

function pedirEnlaceFoto(){
  var u = prompt("Pega el enlace de la imagen.\n\n" +
                 "Sirve cualquiera que termine en .jpg o .png. Para buscar gratis:\n" +
                 "unsplash.com · pexels.com · pixabay.com\n\n" +
                 "(clic derecho sobre la imagen → Copiar dirección de imagen)");
  if (!u || !u.trim()) return;
  subirFoto({ url: u.trim() }, "trayendo la imagen…");
}

function pintarLogroDeseo(){
  var c = document.getElementById("dsLogro");
  c.textContent = deseoEd.logrado
    ? "✓ Logrado" + (deseoEd.logradoEl ? " el " + deseoEd.logradoEl : "") + " · tocar para deshacer"
    : "Marcar como LOGRADO";
  c.style.borderColor = deseoEd.logrado ? "var(--tono)" : "var(--linea)";
}
document.getElementById("dsLogro").addEventListener("click", function(){
  deseoEd.logrado = !deseoEd.logrado;
  deseoEd.logradoEl = deseoEd.logrado ? new Date().toISOString().slice(0, 10) : "";
  pintarLogroDeseo();
});

/* Los pasos, en orden de cuándo tocan. Los que no tienen fecha van al final
   —igual que en proximoPaso()— porque un paso sin cuándo no puede reclamar
   un turno. El orden NO se recalcula mientras se escribe el texto: si la
   fila saltara de sitio a media palabra sería imposible escribir. Se ordena
   al poner una fecha y al guardar, que es cuando no molesta. */
function ordenaPasos(ps){
  return (ps || []).slice().sort(function(a, b){
    var fa = a.f || "9999-99-99", fb = b.f || "9999-99-99";
    return fa < fb ? -1 : fa > fb ? 1 : 0;
  });
}

function pintarPasosDeseo(){
  var c = document.getElementById("dsPasos");
  c.textContent = "";
  (deseoEd.pasos || []).forEach(function(ps, i){
    var f = el("div", "dspaso");
    var mk = el("button", "mk" + (ps.ok ? " ok" : ""), ps.ok ? "✓" : "");
    mk.type = "button";
    mk.addEventListener("click", function(){ ps.ok = !ps.ok; pintarPasosDeseo(); });
    var tx = document.createElement("input");
    tx.type = "text"; tx.value = ps.t || ""; tx.placeholder = "qué hay que hacer";
    tx.addEventListener("input", function(){ ps.t = tx.value; });
    /* El deseo no lleva fecha —no se audita un deseo— pero el paso sí: un
       paso sin cuándo no es un paso, es una intención. Mismo selector de
       atajos que las metas: acá hay cincuenta y seis fechas y con el
       calendario del sistema no se ponen nunca. */
    var fe = el("button", "dsfe" + (ps.f ? "" : " vacia"), fechaCorta(ps.f));
    fe.type = "button";
    fe.title = "Para cuándo este paso";
    fe.addEventListener("click", function(){
      abrirFecha({
        titulo: ps.t || "Este paso", valor: ps.f || "", conMensual: false,
        poner: function(f){
          ps.f = f;
          deseoEd.pasos = ordenaPasos(deseoEd.pasos);
          pintarPasosDeseo();
        }
      });
    });
    var qt = el("button", "qt", "×"); qt.type = "button";
    qt.addEventListener("click", function(){
      deseoEd.pasos.splice(i, 1); pintarPasosDeseo();
    });
    f.appendChild(mk); f.appendChild(tx); f.appendChild(fe); f.appendChild(qt);
    c.appendChild(f);
  });
}
document.getElementById("dsMasPaso").addEventListener("click", function(){
  deseoEd.pasos = deseoEd.pasos || [];
  deseoEd.pasos.push({ t: "", ok: false, f: "" });
  pintarPasosDeseo();
  var ins = document.getElementById("dsPasos").querySelectorAll("input");
  if (ins.length) ins[ins.length - 1].focus();
});

document.getElementById("dsFotoBtn").addEventListener("click", function(){
  document.getElementById("dsArchivo").click();
});
document.getElementById("dsFotoUrl").addEventListener("click", pedirEnlaceFoto);
document.getElementById("dsFotoNo").addEventListener("click", function(){
  if (deseoEd.foto) limpiarPendiente = true;
  deseoEd.foto = ""; pintarFotoDeseo();
});

/* La foto se ENCOGE antes de guardarla. El estado entero viaja en cada
   guardado: una foto de teléfono tal cual son 3 MB y con cinco el app se
   arrastra. A 560 px de lado y calidad 0.72 pesa ~40 KB y en una tarjeta de
   224 px se ve igual de bien. */
document.getElementById("dsArchivo").addEventListener("change", function(ev){
  var f = ev.target.files && ev.target.files[0];
  if (!f) return;
  var lector = new FileReader();
  lector.onload = function(){
    var img = new Image();
    img.onload = function(){
      var LADO = 900;   // el servidor la vuelve a encoger a 760
      var r = Math.min(1, LADO / Math.max(img.width, img.height));
      var cv = document.createElement("canvas");
      cv.width = Math.round(img.width * r); cv.height = Math.round(img.height * r);
      cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
      var datos;
      try { datos = cv.toDataURL("image/jpeg", 0.82); }
      catch(e){ aviso("no se pudo leer esa imagen", true); return; }
      subirFoto({ datos: datos });
    };
    /* Aquí caían las fotos del iPhone en la Mac. Safari sabe pintar un HEIC
       en un <img>, así que desde el teléfono esto funcionaba; Chrome no, y
       el único mensaje era "ese archivo no es una imagen", que además era
       mentira. Ahora, si el navegador no sabe abrirlo, se manda el archivo
       tal cual y lo convierte el servidor, que sí sabe de HEIC. */
    img.onerror = function(){
      if (f.size > 11 * 1024 * 1024){
        aviso("esa foto pesa demasiado para mandarla sin encoger", true);
        return;
      }
      subirFoto({ datos: lector.result }, "el navegador no abre ese formato · lo convierte el servidor…");
    };
    img.src = lector.result;
  };
  lector.readAsDataURL(f);
  ev.target.value = "";
});

document.getElementById("dsBorrar").addEventListener("click", function(){
  if (!deseoEd) return;
  if (!confirm("¿Borrar «" + (deseoEd.titulo || "").slice(0, 60) + "»?")) return;
  est.deseos = (est.deseos || []).filter(function(x){ return x.id !== deseoEd.id; });
  if (deseoEd.foto) limpiarPendiente = true;
  deseoEd = null;
  document.getElementById("dDeseo").close("x");
  guardar(); pintar();
});

document.getElementById("dDeseo").addEventListener("close", function(){
  if (this.returnValue !== "ok" || !deseoEd) { deseoEd = null; return; }
  deseoEd.titulo = document.getElementById("dsTitulo").value.trim();
  deseoEd.porque = document.getElementById("dsPorque").value.trim();
  if (!deseoEd.titulo){ deseoEd = null; return; }
  deseoEd.pasos = ordenaPasos(
    (deseoEd.pasos || []).filter(function(x){ return (x.t || "").trim(); }));
  est.deseos = est.deseos || [];
  var i = est.deseos.findIndex(function(x){ return x.id === deseoEd.id; });
  if (i < 0) est.deseos.push(deseoEd); else est.deseos[i] = deseoEd;
  deseoEd = null;
  guardar(); pintar();
});

var pendienteNuevo = null;
/* Elegir proyecto solo cuando no se sabe cuál. Desde un proyecto no tiene
   sentido preguntarlo —ya estás dentro— pero desde Inicio sí: si no, para
   apuntar algo hay que entrar primero a algún sitio, y lo que se apunta de
   pasada no llega a apuntarse nunca. */
function pintarProyNuevo(){
  var c = document.getElementById("nProy");
  if (!c) return;
  c.textContent = "";
  if (pendienteNuevo.proy){ c.style.display = "none"; return; }
  c.style.display = "";
  (est.proyectos || []).forEach(function(pr){
    var b = el("button", "nprop" + (pr.id === pendienteNuevoProy ? " puesta" : ""), pr.nombre);
    b.type = "button";
    b.addEventListener("click", function(){ pendienteNuevoProy = pr.id; pintarProyNuevo(); });
    c.appendChild(b);
  });
}

var pendienteNuevoProy = null;

function nuevoItem(pid, tipo, fecha, hora){
  pendienteNuevo = { proy: pid, tipo: tipo, fecha: fecha || "", hora: hora || "" };
  if (!pid){
    /* Por defecto lo personal: es lo que uno apunta de pasada desde Inicio.
       Si no existiera ese proyecto, el primero de la lista. */
    var mio = (est.proyectos || []).filter(function(x){ return /m[ií]o/i.test(x.nombre); })[0];
    if (!pendienteNuevoProy)
      pendienteNuevoProy = (mio || (est.proyectos || [])[0] || {}).id || "";
  }
  document.getElementById("nTit").textContent =
    pid ? "Agregar en " + TIPOS[tipo] : "Apuntar algo";
  document.getElementById("nTitulo").value = "";
  document.getElementById("nCuerpo").value = "";
  document.getElementById("nFecha").value = pendienteNuevo.fecha || "";
  document.getElementById("nHora").value = pendienteNuevo.hora || "";
  pintarProyNuevo();
  document.getElementById("dNuevo").showModal();
}
document.getElementById("dNuevo").addEventListener("close", function(){
  if (this.returnValue !== "ok" || !pendienteNuevo) return;
  var t = document.getElementById("nTitulo").value.trim();
  if (!t) return;
  var max = est.items.reduce(function(m,x){ return Math.max(m, x.orden||0); }, 0);
  est.items.push({ id: uid(), proy: pendienteNuevo.proy || pendienteNuevoProy,
    tipo: pendienteNuevo.tipo,
    titulo: t, cuerpo: document.getElementById("nCuerpo").value, estado: "pendiente",
    fecha: document.getElementById("nFecha").value || "",
    hora: document.getElementById("nHora").value || "", orden: max + 10 });
  pendienteNuevo = null;
  guardar(); pintar();
});
document.getElementById("dProy").addEventListener("close", function(){
  if (this.returnValue !== "ok") return;
  var n = document.getElementById("pNombre").value.trim();
  if (!n) return;
  var id = uid("p");
  est.proyectos.push({ id: id, nombre: n });
  pestana = id; guardar(); pintar();
});

function copiar(texto, boton){
  var antes = boton.textContent;
  function ok(){ boton.textContent = "Copiado ✓"; boton.classList.add("ok");
    setTimeout(function(){ boton.textContent = antes; boton.classList.remove("ok"); }, 1500); }
  if (navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(texto).then(ok, plan);
  } else { plan(); }
  function plan(){
    var a = document.createElement("textarea"); a.value = texto;
    a.style.position = "fixed"; a.style.opacity = "0";
    document.body.appendChild(a); a.select();
    try { document.execCommand("copy"); ok(); } catch(e){}
    document.body.removeChild(a);
  }
}

/* ───────── pie ───────── */
function abrirEscala(){
  var actual = escalaGuardada();
  var opciones = [["Normal", 1], ["Grande", 1.15], ["Más grande", 1.3]];
  var cuerpo = document.getElementById("eOpciones");
  cuerpo.innerHTML = "";
  opciones.forEach(function(o){
    var b = el("button", "escalaop" + (Math.abs(actual - o[1]) < 0.01 ? " puesta" : ""), o[0]);
    b.type = "button";
    b.style.fontSize = (o[1] * 17) + "px";
    b.addEventListener("click", function(){
      ponerEscala(o[1]);
      abrirEscala();          // se repinta para mover la marca de cuál está puesto
    });
    cuerpo.appendChild(b);
  });
  if (!document.getElementById("dEscala").open) document.getElementById("dEscala").showModal();
}

var HASH_POR_DEFECTO =
  "#deudas #salirdedeudas #finanzaspersonales #educacionfinanciera #finanzasperu";

/* Agregar o editar un video sin pasar por mi terminal. Hasta ahora la cola
   se llenaba solo desde acá afuera, así que cuando se acababa Diego volvía
   a depender de que yo se la rellenara. */
var videoEditando = null, videoProy = null, videoObjetivo = "VALOR";

function abrirVideo(pid, v){
  videoEditando = v || null;
  videoProy = pid;
  videoObjetivo = (v && v.objetivo) || "VALOR";

  var faltaNum = 1;
  deProyecto(pid, "video").forEach(function(x){
    if ((+x.numero || 0) >= faltaNum) faltaNum = (+x.numero || 0) + 1;
  });

  document.getElementById("vTit").textContent = v ? "Editar video" : "Video nuevo";
  document.getElementById("vNum").value = v ? (v.numero || "") : faltaNum;
  document.getElementById("vTitulo").value = v ? (v.titulo || "") : "";
  document.getElementById("vDur").value = v ? (v.duracion || "") : "";
  document.getElementById("vTexto").value = v ? (v.cuerpo || "") : "";
  document.getElementById("vHash").value = v ? (v.hashtags || "") : HASH_POR_DEFECTO;
  pintarObjetivos2();
  document.getElementById("dVideo").showModal();
}

function pintarObjetivos2(){
  var c = document.getElementById("vObj");
  c.innerHTML = "";
  ["VIRAL", "VALOR", "VENDE"].forEach(function(o){
    var b = el("button", "objop" + (o === videoObjetivo ? " puesta" : ""), o);
    b.type = "button";
    b.addEventListener("click", function(){ videoObjetivo = o; pintarObjetivos2(); });
    c.appendChild(b);
  });
}

document.getElementById("dVideo").addEventListener("close", function(){
  if (this.returnValue !== "ok") return;
  var num = parseInt(document.getElementById("vNum").value, 10);
  var titulo = document.getElementById("vTitulo").value.trim();
  if (!titulo){ alert("Ponle un título."); return; }

  var datos = {
    titulo: titulo,
    cuerpo: document.getElementById("vTexto").value,
    hashtags: document.getElementById("vHash").value.trim(),
    numero: isNaN(num) ? 0 : num,
    duracion: document.getElementById("vDur").value.trim(),
    objetivo: videoObjetivo
  };

  if (videoEditando){
    Object.keys(datos).forEach(function(k){ videoEditando[k] = datos[k]; });
  } else {
    datos.id = uid("vid");
    datos.proy = videoProy;
    datos.tipo = "video";
    datos.orden = 100 + datos.numero;
    datos.estado = "pendiente";
    datos.fecha = ""; datos.hechoEl = "";
    est.items.push(datos);
  }
  videoEditando = null;
  guardar(); pintar();
});

function abrirImportar(){
  document.getElementById("tTit").textContent = "Importar";
  document.getElementById("tAyuda").textContent =
    "Pega acá lo que te pasaron. «Agregar» lo suma a lo que ya tienes; " +
    "«Reemplazar» borra todo y deja solo esto.";
  document.getElementById("tTexto").value = "";
  document.getElementById("tTexto").readOnly = false;
  document.getElementById("tOk").hidden = false;
  document.getElementById("tSumar").hidden = false;
  document.getElementById("dTexto").showModal();
}
function abrirRespaldo(){
  document.getElementById("tTit").textContent = "Respaldo";
  document.getElementById("tAyuda").textContent =
    "Cópialo y guárdalo. Con esto recuperas todo si cambias de teléfono.";
  document.getElementById("tTexto").value = JSON.stringify(est);
  document.getElementById("tTexto").readOnly = true;
  document.getElementById("tOk").hidden = true;
  document.getElementById("tSumar").hidden = true;
  document.getElementById("dTexto").showModal();
  document.getElementById("tTexto").select();
}
document.getElementById("dTexto").addEventListener("close", function(){
  var modo = this.returnValue;
  if (modo !== "ok" && modo !== "sumar") return;
  var crudo = document.getElementById("tTexto").value.trim();
  if (!crudo) return;
  var d;
  try { d = JSON.parse(crudo); }
  catch(e){ alert("Ese texto no se entiende. Cópialo completo."); return; }
  if (!d || !Array.isArray(d.items)){ alert("Falta la lista de elementos."); return; }

  if (modo === "ok"){
    if (est.items.length && !confirm("Esto borra tus " + est.items.length +
        " elementos y deja solo lo pegado. ¿Seguro?")) return;
    est = { proyectos: d.proyectos || [], items: d.items, nombre: d.nombre || "",
            finanzas: d.finanzas || est.finanzas, fijos: d.fijos || est.fijos };
  } else {
    // Sumar: proyectos que no existan, e ids nuevos para no pisar nada.
    var hay = {}; est.proyectos.forEach(function(p){ hay[p.id] = true; });
    (d.proyectos || []).forEach(function(p){ if (!hay[p.id]) est.proyectos.push(p); });
    var max = est.items.reduce(function(m,x){ return Math.max(m, x.orden||0); }, 0);
    var nuevos = 0;
    d.items.forEach(function(x){
      if (!x || !x.titulo) return;
      est.items.push({ id: uid(), proy: x.proy || "", tipo: x.tipo || "pendiente",
        titulo: x.titulo, cuerpo: x.cuerpo || "", estado: x.estado || "pendiente",
        orden: (typeof x.orden === "number") ? x.orden : max + 10 * (++nuevos) });
    });
  }
  pestana = "inicio";
  guardar(); pintar();
});

/* ───────── aviso de guardado ───────── */
/* Lo que había acá era la sincronización contra la hoja de Google: un
   botón que Diego tenía que acordarse de pulsar, una dirección que pegar
   a mano, y las finanzas que NO viajaban. Se fue entero cuando los datos
   pasaron al servidor. Las funciones que hablan con el servidor están
   arriba, junto a cargar() y guardar(). */
var nubeAviso = el("div", "nube");
function aviso(t, mal){ nubeAviso.textContent = t || ""; nubeAviso.className = "nube" + (mal ? " mal" : ""); }
function hora(){ return new Date().toLocaleTimeString("es-PE", {hour:"2-digit", minute:"2-digit"}); }

/* Al volver al app se mira si el otro aparato cambió algo. Silencioso: si
   no cambió nada no dice nada, para no llenar la pantalla de avisos. */
document.addEventListener("visibilitychange", function(){
  if (document.visibilityState !== "visible") return;
  /* Primero lo propio y después lo de afuera: si el otro aparato cambió
     algo, eso tiene que llegar antes de que las cifras lo pisen. */
  bajar(true).then(function(){ traerMetricas({}); });
});
window.addEventListener("online", function(){ bajar(true).then(function(){ traerMetricas({}); }); });

/* ───────── arranque ───────── */
document.getElementById("bMenu").addEventListener("click", function(){ abrirMenu(true); });
document.getElementById("velo").addEventListener("click", function(){ abrirMenu(false); });

try {
  cargar(); pintar();
} catch (err) {
  document.getElementById("lienzo").innerHTML =
    '<div class="vacio">Algo falló al dibujar la app.<br><br>' +
    'Cierra la app del todo y vuelve a abrirla. Si sigue igual, mándale esto a Claude:<br><br>' +
    '<code style="font-size:11px">' + String(err && err.message) + '</code></div>';
}
bajar(true).then(function(){ traerMetricas({}); });
if ("serviceWorker" in navigator){
  window.addEventListener("load", function(){ navigator.serviceWorker.register("/sw.js").catch(function(){}); });
}
