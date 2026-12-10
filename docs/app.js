"use strict";
/* Camino al millón · todo vive en el teléfono (localStorage) y, si hay URL
   de sincronización, también en la hoja de cálculo. Este archivo no lleva
   ni un dato real: el contenido entra por Importar. */

var CLAVE = "camino_v2";
var CLAVE_URL = "camino_url_nube";
var est = { proyectos: [], items: [] };
var pestana = "hoy";

var TIPOS = { meta: "Metas", pendiente: "Pendientes", texto: "Textos" };

/* ───────── datos ───────── */
function uid(p){ return (p||"i") + Date.now().toString(36) + Math.random().toString(36).slice(2,5); }
function cargar(){
  try { var d = JSON.parse(localStorage.getItem(CLAVE) || "null");
        if (d && d.items) est = { proyectos: d.proyectos || [], items: d.items }; } catch(e){}
}
function guardar(){
  try { localStorage.setItem(CLAVE, JSON.stringify(est)); } catch(e){}
  subir();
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
  return est.items
    .filter(function(i){ return i.tipo === "pendiente" && i.estado !== "hecha"; })
    .sort(function(a,b){ return (a.orden||0) - (b.orden||0); });
}

/* ───────── pintar ───────── */
function el(t, clase, texto){
  var e = document.createElement(t);
  if (clase) e.className = clase;
  if (texto != null) e.textContent = texto;
  return e;
}

function pintarPestanas(){
  var c = document.getElementById("pestanas");
  c.textContent = "";
  var lista = [{ id: "hoy", nombre: "☀️ Hoy" }].concat(est.proyectos);
  lista.forEach(function(p){
    var b = el("button", p.id === pestana ? "viva" : null, p.nombre);
    if (p.id !== "hoy"){
      var n = est.items.filter(function(i){
        return i.proy === p.id && i.tipo === "pendiente" && i.estado !== "hecha"; }).length;
      if (n) b.appendChild(el("span", "n", n));
    }
    b.addEventListener("click", function(){ pestana = p.id; pintar(); window.scrollTo(0,0); });
    c.appendChild(b);
  });
  var mas = el("button", null, "+");
  mas.addEventListener("click", function(){
    document.getElementById("pNombre").value = "";
    document.getElementById("dProy").showModal();
  });
  c.appendChild(mas);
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
  if (pestana === "hoy" && it.proy) cu.appendChild(el("div", "proy", proyNombre(it.proy)));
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

function pintar(){
  document.getElementById("fecha").textContent =
    new Date().toLocaleDateString("es-PE", { weekday:"long", day:"numeric", month:"long" });
  pintarPestanas();
  var l = document.getElementById("lienzo");
  l.textContent = "";

  if (pestana === "hoy"){
    pintarHoy(l);
  } else {
    ["meta", "pendiente", "texto"].forEach(function(t){
      l.appendChild(seccion(TIPOS[t], deProyecto(pestana, t), pestana, t));
    });
  }
  l.appendChild(pieBotones());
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
function nuevoItem(pid, tipo){
  pendienteNuevo = { proy: pid, tipo: tipo };
  document.getElementById("nTit").textContent = "Agregar en " + TIPOS[tipo];
  document.getElementById("nTitulo").value = "";
  document.getElementById("nCuerpo").value = "";
  document.getElementById("dNuevo").showModal();
}
document.getElementById("dNuevo").addEventListener("close", function(){
  if (this.returnValue !== "ok" || !pendienteNuevo) return;
  var t = document.getElementById("nTitulo").value.trim();
  if (!t) return;
  var max = est.items.reduce(function(m,x){ return Math.max(m, x.orden||0); }, 0);
  est.items.push({ id: uid(), proy: pendienteNuevo.proy, tipo: pendienteNuevo.tipo,
    titulo: t, cuerpo: document.getElementById("nCuerpo").value, estado: "pendiente",
    orden: max + 10 });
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
function pieBotones(){
  var p = el("div", "pie");
  [["Importar", abrirImportar], ["Respaldar", abrirRespaldo],
   ["Sincronizar", abrirNube]].forEach(function(par){
    var b = el("button", null, par[0]);
    b.addEventListener("click", par[1]);
    p.appendChild(b);
  });
  return p;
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
    est = { proyectos: d.proyectos || [], items: d.items };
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
  pestana = "hoy";
  guardar(); pintar();
});

/* ───────── sincronización ───────── */
var nubeAviso = el("div", "nube");
var subiendo = false, pendienteSubir = false;
function urlNube(){ try { return localStorage.getItem(CLAVE_URL) || ""; } catch(e){ return ""; } }
function aviso(t, mal){ nubeAviso.textContent = t || ""; nubeAviso.className = "nube" + (mal ? " mal" : ""); }
function hora(){ return new Date().toLocaleTimeString("es-PE", {hour:"2-digit", minute:"2-digit"}); }

function bajar(){
  var u = urlNube();
  if (!u){ aviso("solo en este aparato"); return Promise.resolve(); }
  aviso("buscando cambios…");
  return fetch(u).then(function(r){ return r.json(); }).then(function(d){
    if (!d || !d.ok) throw new Error();
    est = { proyectos: d.proyectos || [], items: d.items || [] };
    try { localStorage.setItem(CLAVE, JSON.stringify(est)); } catch(e){}
    pintar(); aviso("al día · " + hora());
  }).catch(function(){ aviso("sin conexión con la hoja · se usa lo de este aparato", true); });
}
function subir(){
  var u = urlNube();
  if (!u) return;
  if (subiendo){ pendienteSubir = true; return; }
  subiendo = true; aviso("guardando…");
  fetch(u, { method:"POST", body: JSON.stringify(est) })
    .then(function(){ aviso("guardado · " + hora()); })
    .catch(function(){ aviso("no se pudo guardar en la hoja", true); })
    .then(function(){ subiendo = false; if (pendienteSubir){ pendienteSubir = false; subir(); } });
}
function abrirNube(){
  document.getElementById("sUrl").value = urlNube();
  document.getElementById("dNube").showModal();
}
document.getElementById("dNube").addEventListener("close", function(){
  if (this.returnValue !== "ok") return;
  var u = document.getElementById("sUrl").value.trim();
  try { localStorage.setItem(CLAVE_URL, u); } catch(e){}
  if (!u){ aviso("solo en este aparato"); return; }

  // Al conectar por primera vez, mirar ANTES de escribir. Si no, el aparato
  // vacío (la Mac recién instalada) subiría el vacío y borraría la hoja.
  aviso("conectando…");
  fetch(u).then(function(r){ return r.json(); }).then(function(d){
    var remoto = (d && d.items) ? d.items : [];
    if (remoto.length){
      if (est.items.length && !confirm(
          "La hoja ya tiene " + remoto.length + " elementos y este aparato tiene " +
          est.items.length + ".\n\nSe queda con lo de la hoja. ¿Continuar?")) {
        try { localStorage.removeItem(CLAVE_URL); } catch(e){}
        aviso("sin conectar · respalda y vuelve a intentar", true);
        return;
      }
      est = { proyectos: d.proyectos || [], items: remoto };
      try { localStorage.setItem(CLAVE, JSON.stringify(est)); } catch(e){}
      pintar(); aviso("conectado · " + remoto.length + " elementos de la hoja");
    } else if (est.items.length){
      subir();                                  // la hoja está vacía: la llenamos
    } else {
      aviso("conectado · hoja vacía");
    }
  }).catch(function(){
    try { localStorage.removeItem(CLAVE_URL); } catch(e){}
    aviso("no se pudo conectar · revisa la dirección", true);
  });
});
document.addEventListener("visibilitychange", function(){
  if (document.visibilityState === "visible" && urlNube()) bajar();
});

/* ───────── arranque ───────── */
cargar(); pintar();
if (urlNube()) bajar(); else aviso("solo en este aparato");
if ("serviceWorker" in navigator){
  window.addEventListener("load", function(){ navigator.serviceWorker.register("sw.js").catch(function(){}); });
}
