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
var est = { proyectos: [], items: [], nombre: "", finanzas: {}, fijos: [] };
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
           fijos: (d && d.fijos) || [] };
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
function bajar(silencioso){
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
      if (otraVezPendiente){ otraVezPendiente = false; subir(); }
    });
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
      pestana = id; abrirMenu(false); pintar(); window.scrollTo(0, 0);
    });
    nav.appendChild(a);
    return a;
  }

  entrada("inicio", "🏠", "Inicio");
  entrada("agenda", "📅", "Agenda");
  entrada("finanzas", "💰", "Finanzas");
  entrada("objetivos", "📊", "Objetivos");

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

function tarjetaItem(it){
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
  var r = el("div", "resumen");
  [[String(deHoy.length), "para hoy"], [String(pend.length), "pendientes"],
   [String(hechas) + "/" + total, "hechas"]].forEach(function(x){
    var d = el("div");
    d.appendChild(el("span", "n", x[0]));
    d.appendChild(el("span", "e", x[1]));
    r.appendChild(d);
  });
  l.appendChild(r);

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
  }

  var tot = est.items.filter(function(i){ return i.tipo === "pendiente"; }).length;
  var hechas = tot - pend.length;
  var a = el("div", "avance");
  a.appendChild(el("span", null, hechas + " de " + tot + " hechas"));
  var ba = el("span", "barra"); var ib = el("i");
  ib.style.width = tot ? (hechas / tot * 100) + "%" : "0";
  ba.appendChild(ib); a.appendChild(ba);
  l.appendChild(a);
  l.appendChild(nubeAviso);

  if (pend.length > 1){
    l.appendChild(seccion("Lo que viene", pend.slice(1, 9), null, null));
  }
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

      var deEse = conFecha(iso).sort(function(a,b){ return (a.orden||0)-(b.orden||0); });
      deEse.slice(0, 3).forEach(function(it){
        var ch = el("div", "chip" + (it.estado === "hecha" ? " listo" : ""), it.titulo);
        ch.style.color = colorProy(it.proy || "x");
        ch.style.background = fondoProy(it.proy || "x");
        ch.title = it.titulo + (it.cuerpo ? " · " + it.cuerpo : "");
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

  var lista = conFecha(diaSel).sort(function(a,b){ return (a.orden||0)-(b.orden||0); });
  if (!lista.length) l.appendChild(el("div", "vacio", "Nada este día."));
  else lista.forEach(function(it){ l.appendChild(tarjetaItem(it)); });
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

function campo(obj, clave, numerico, alCambiar){
  var e = el("input", numerico ? "n" : null);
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
  ["cobrar", "clinica", "por_cobrar_cobrado"],
  ["cerrar 7 de los 14", "clinica", "propuestas_cerradas"],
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

function actualizarMetas(boton){
  var antes = boton.textContent;
  boton.textContent = "consultando…"; boton.disabled = true;
  /* Antes esto iba directo al Apps Script con la dirección guardada en
     cada aparato. Ahora la guarda el servidor: un solo sitio, y el
     teléfono no lleva ninguna llave encima. */
  fetch("/api/metricas", { credentials: "same-origin" })
    .then(function(r){ return r.json(); })
    .then(function(d){
      if (!d || !d.ok) throw new Error("respuesta rara");
      var fallos = [];
      ["clinica", "essenza"].forEach(function(k){
        if (d[k] && d[k].error) fallos.push(k + ": " + d[k].error);
      });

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
          if (Math.abs((+m.actual || 0) - v) < 0.005) return;
          if (m.desde == null || m.desde === "") m.desde = m.actual || 0;
          m.hist = (m.hist || []).concat([{ f: hoyISO(), v: v }]).slice(-40);
          cambios.push(m.titulo.slice(0, 34) + ": " + nf(m.actual || 0) + " → " + nf(v));
          m.actual = v;
        });
      });

      guardar(); pintar();
      var msg = cambios.length
        ? "Actualizadas " + cambios.length + ":\n\n" + cambios.join("\n")
        : "Todo estaba al día, no cambió nada.";
      if (fallos.length) msg += "\n\nNo respondieron:\n" + fallos.join("\n");
      alert(msg);
    })
    .catch(function(err){
      alert("No se pudo consultar: " + err.message);
      boton.textContent = antes; boton.disabled = false;
    });
}

function pintarObjetivos(l){
  var metas = metasMedibles();
  if (!metas.length){
    l.appendChild(el("div", "vacio",
      "Todavía no hay metas. Agrégalas en la sección Metas de cada proyecto."));
    return;
  }

  var conNumeros = metas.filter(function(m){ return avance(m) !== null; });
  var logradas = conNumeros.filter(function(m){ return avance(m) >= 100; }).length;
  var medio = conNumeros.length
    ? Math.round(conNumeros.reduce(function(t, m){ return t + avance(m); }, 0) / conNumeros.length)
    : 0;

  var cab = el("div", "mescab");
  cab.appendChild(el("div", "nom", "Objetivos"));
  var ba = el("button", "hoyb traer", "↻ traer cifras");
  ba.title = "Leer los números de la clínica y de la tienda";
  ba.addEventListener("click", function(){ actualizarMetas(ba); });
  cab.appendChild(ba);
  l.appendChild(cab);

  var res = el("div", "obresumen");
  [[String(metas.length), "metas"],
   [conNumeros.length + " de " + metas.length, "con número"],
   [medio + "%", "avance medio"]].forEach(function(p){
    var d = el("div");
    d.appendChild(el("span", "n", p[0]));
    d.appendChild(el("span", "e", p[1]));
    res.appendChild(d);
  });
  l.appendChild(res);

  var porProy = {};
  metas.forEach(function(m){ (porProy[m.proy] = porProy[m.proy] || []).push(m); });

  est.proyectos.forEach(function(p){
    var lista = porProy[p.id];
    if (!lista) return;
    l.appendChild(el("div", "obgrupo", p.nombre));
    var caja = el("div", "obtabla");
    lista.forEach(function(m){ caja.appendChild(filaObjetivo(m)); });
    l.appendChild(caja);
  });
}

function filaObjetivo(m){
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
  fila.appendChild(izq);

  var barra, pieTxt;
  function refrescar(){
    var p = avance(m);
    barra.style.width = (p === null ? 0 : p) + "%";
    barra.style.background = colorAvance(p);
    pieTxt.textContent = p === null ? "falta ponerle números"
      : p + "%" + (m.objetivo ? "  ·  " + nf(m.actual || 0) + " de " + nf(m.objetivo) : "");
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
  zona.appendChild(linea); zona.appendChild(pie);
  fila.appendChild(zona);

  var fe = el("div", "obfecha");
  var inFe = el("input");
  inFe.type = "date";
  inFe.value = m.hasta || "";
  inFe.addEventListener("change", function(){ m.hasta = inFe.value; guardar(); pintar(); });
  fe.appendChild(inFe);
  fila.appendChild(fe);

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

function pintarFinanzas(l){
  camposMes = []; refrescosMes = [];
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
  var bt = el("button", "hoyb traer", "↓ mi hoja " + anio);
  bt.title = "Traer las finanzas de " + anio + " desde tu libro de Google";
  bt.addEventListener("click", function(){ traerDeLaHoja(anio, bt); });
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

  /* Un mes futuro vacío no arranca en blanco: hereda las cuentas con el
     proyectado del mes anterior como inicio, y arrastra los gastos que
     llevan cuota (las deudas y los fijos) con la cuota ya avanzada y el
     pagado en cero. Lo de una sola vez no se copia. */
  if (!est.finanzas[nuevo] && est.finanzas[mesFin]){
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

function pintar(){
  pintarMenu();
  var l = document.getElementById("lienzo");
  l.textContent = "";
  l.className = "hoja-c" + (pestana === "finanzas" || pestana === "objetivos" ? " ancha" : "");

  if (pestana === "inicio"){
    pintarInicio(l);
  } else if (pestana === "agenda"){
    pintarAgenda(l);
  } else if (pestana === "finanzas"){
    pintarFinanzas(l);
  } else if (pestana === "objetivos"){
    pintarObjetivos(l);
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
var pendienteNuevo = null;
function nuevoItem(pid, tipo, fecha){
  pendienteNuevo = { proy: pid, tipo: tipo, fecha: fecha || "" };
  document.getElementById("nTit").textContent = "Agregar en " + TIPOS[tipo];
  document.getElementById("nTitulo").value = "";
  document.getElementById("nCuerpo").value = "";
  document.getElementById("nFecha").value = pendienteNuevo.fecha || "";
  document.getElementById("dNuevo").showModal();
}
document.getElementById("dNuevo").addEventListener("close", function(){
  if (this.returnValue !== "ok" || !pendienteNuevo) return;
  var t = document.getElementById("nTitulo").value.trim();
  if (!t) return;
  var max = est.items.reduce(function(m,x){ return Math.max(m, x.orden||0); }, 0);
  est.items.push({ id: uid(), proy: pendienteNuevo.proy, tipo: pendienteNuevo.tipo,
    titulo: t, cuerpo: document.getElementById("nCuerpo").value, estado: "pendiente",
    fecha: document.getElementById("nFecha").value || "", orden: max + 10 });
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
  if (document.visibilityState === "visible") bajar(true);
});
window.addEventListener("online", function(){ bajar(true); });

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
bajar(true);
if ("serviceWorker" in navigator){
  window.addEventListener("load", function(){ navigator.serviceWorker.register("/sw.js").catch(function(){}); });
}
