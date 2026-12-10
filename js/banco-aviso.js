// Aviso del banco + conciliación automática (Ángel 09/12/2026; cambiado el 10/12/2026).
// Sabadell solo deja sacar 30 días de extracto, así que va por QUINCENAS (2 veces al mes):
//   · a partir del día 1 se pide la 2.ª quincena del mes anterior (del 15 al último día)
//   · a partir del día 15 se pide la 1.ª quincena del mes (del 1 al 14)
// Cada aviso dura 3 días laborables seguidos (si el 1 o el 15 cae en fin de semana, empieza el lunes):
//   1.º verde · 2.º amarillo · 3.º rojo. NUNCA bloquea: se cierra con «Ahora no». Fuera de esos 3 días no sale.
// Empieza el 15 de diciembre de 2026. Solo a Joel (cuenta de la oficina) y solo si falta algo de esa quincena.
// En cuanto están los dos archivos, la app hace sola la conciliación (js/conciliacion.js) y enseña el resultado.
// Los archivos van por el puente al Drive de DHS («DHS Banco/AAAA-MM-A» o «-B»).
(function(){
  const QUIEN = ["dhsvideoporters@gmail.com"];        // Joel (cuenta de la oficina)
  const DESDE = "2026-12-15";
  const D = () => window.DHS;
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const MESES = ["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];
  const ymd = d => d.toLocaleDateString("sv-SE");
  const aBase64 = f => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] || ""); r.onerror = () => ko(r.error); r.readAsDataURL(f); });

  // Quincena: "AAAA-MM-A" = del 1 al 14 · "AAAA-MM-B" = del 15 al último día
  function quincena(y, m, mitad){        // m = 0..11
    const desde = new Date(y, m, mitad === "A" ? 1 : 15), hasta = mitad === "A" ? new Date(y, m, 14) : new Date(y, m + 1, 0);
    const mes = MESES[m];
    return {id: y + "-" + String(m + 1).padStart(2, "0") + "-" + mitad, desde, hasta, corto: "del " + desde.getDate() + " al " + hasta.getDate() + " de " + mes,
      nombre: (mitad === "A" ? "1.ª" : "2.ª") + " quincena de " + mes + " " + y + " (del " + desde.getDate() + " al " + hasta.getDate() + ")"};
  }
  const laborable = d => d.getDay() !== 0 && d.getDay() !== 6;
  // Los 3 días laborables del aviso que empieza el día "dia" de ese mes
  function ventanaDias(y, m, dia){
    const d = new Date(y, m, dia), L = [];
    while(L.length < 3){ if(laborable(d)) L.push(ymd(d)); d.setDate(d.getDate() + 1); }
    return L;
  }
  // ¿Toca aviso hoy? → {periodo, n: 0 verde | 1 amarillo | 2 rojo} o null
  function avisoDeHoy(hoy){
    const h = ymd(hoy); if(h < DESDE) return null;
    const y = hoy.getFullYear(), m = hoy.getMonth();
    let i = ventanaDias(y, m, 1).indexOf(h);
    if(i >= 0){ const p = new Date(y, m - 1, 1); return {periodo: quincena(p.getFullYear(), p.getMonth(), "B"), n: i}; }
    i = ventanaDias(y, m, 15).indexOf(h);
    if(i >= 0) return {periodo: quincena(y, m, "A"), n: i};
    return null;
  }
  function nivel(n){
    return [{color:"verde",    txt:"Súbelos hoy y te lo quitas de encima."},
            {color:"amarillo", txt:"Segundo día de aviso: mañana sale en rojo."},
            {color:"rojo",     txt:"<b>Último día de aviso.</b> Súbelos hoy para que la conciliación de esta quincena salga a tiempo."}][n];
  }
  // Últimas quincenas (para elegir a mano desde Economía)
  function ultimasQuincenas(hoy, cuantas){
    const L = []; let y = hoy.getFullYear(), m = hoy.getMonth(), mitad = hoy.getDate() >= 15 ? "A" : "B";
    if(mitad === "B"){ m--; if(m < 0){ m = 11; y--; } }
    while(L.length < cuantas){ L.push(quincena(y, m, mitad)); if(mitad === "B") mitad = "A"; else { mitad = "B"; m--; if(m < 0){ m = 11; y--; } } }
    return L;
  }

  // Al entrar: solo Joel, solo en los 3 días de aviso y solo si falta algo de esa quincena.
  async function avisoAlEntrar(){
    const {S} = D(); if(!S.usuario) return;
    let prueba = null; try{ prueba = new URLSearchParams(location.search).get("banco"); }catch(e){}
    if(!(QUIEN.includes(S.usuario.email.toLowerCase()) || (prueba && S.direccion))) return;
    if(!S.puede("cobros", "editar") || document.querySelector(".banco-aviso")) return;
    const hoy = prueba && /^\d{4}-\d{2}-\d{2}$/.test(prueba) ? new Date(prueba + "T12:00") : new Date();   // en pruebas: ?banco=2027-01-04 simula ese día
    const A = avisoDeHoy(hoy); if(!A) return;
    let est; try{ est = await window.DHS_PRES.llamar("bancoEstado", {mes: A.periodo.id}); }catch(e){ est = {extracto:[], remesas:[], completo:false, error:e.message}; }
    if(est.completo) return;
    ventana(A.periodo, est, nivel(A.n));
  }

  // Desde Economía (Ángel o Joel), cuando quieran: elegir quincena, subir y conciliar.
  async function abrir(periodo){
    const p = periodo || ultimasQuincenas(new Date(), 1)[0];
    let est; try{ est = await window.DHS_PRES.llamar("bancoEstado", {mes: p.id}); }catch(e){ est = {extracto:[], remesas:[], completo:false, error:e.message}; }
    ventana(p, est, {color:"neutro", txt:"", manual:true});
  }

  function ventana(mes, est, N){
    document.querySelectorAll(".banco-aviso").forEach(x => x.remove());
    const fondo = document.createElement("div"); fondo.className = "preg-fondo rec-tec banco-aviso ba-" + N.color;
    const linea = L => L && L.length ? `<span class="ba-ok">✅ Subido: ${L.map(x => esc(x.nombre)).join(", ")}</span>` : `<span class="ba-no">⏳ Falta</span>`;
    fondo.innerHTML = `<div class="preg-caja" role="dialog" aria-modal="true">
      <div class="ba-semaforo">${N.manual ? "🏦 Banco y conciliación" : N.color === "verde" ? "🟢 Aviso del banco" : N.color === "amarillo" ? "🟡 Segundo aviso" : "🔴 Último aviso"}</div>
      <h3>${N.manual ? "Conciliación bancaria" : "Aviso: sube los 2 archivos del banco de la " + esc(mes.nombre)}</h3>
      ${N.manual ? `<p>Quincena: <select id="baMes">${ultimasQuincenas(new Date(), 8).map(q => `<option value="${q.id}" ${q.id === mes.id ? "selected" : ""}>${esc(q.nombre)}</option>`).join("")}</select></p>` : `<p>${N.txt}</p>`}
      <ol class="ba-pasos">
        <li><b>Extracto de la cuenta</b> ${esc(mes.corto)}: Sabadell › Cuentas › Movimientos › elegir esas fechas › Descargar, en <b>Norma 43</b> (si no sale, en Excel).
          <div id="baEstExt">${linea(est.extracto)}</div>
          <input type="file" id="baExt" accept=".txt,.n43,.aeb,.csv,.xls,.xlsx"></li>
        <li><b>Remesas de recibos</b> cobradas ${esc(mes.corto)}: Sabadell › Ficheros › Seguimiento de ficheros › en cada remesa ⋮ › <b>Descargar</b>. Puedes elegir varios archivos a la vez o un ZIP (RAR no).
          <div id="baEstRem">${linea(est.remesas)}</div>
          <input type="file" id="baRem" multiple accept=".txt,.xml,.zip,.c19,.q19"></li>
      </ol>
      ${est.error ? `<p class="vacio">⚠️ No se ha podido comprobar lo subido (${esc(est.error)}).</p>` : ""}
      <p class="vacio" id="baMsg"></p>
      <div id="baRes"></div>
      <div class="preg-bot"><button class="btn" id="baSubir">⬆️ Subir${est.completo ? "" : " y conciliar"}</button>
        ${est.completo ? `<button class="btn sec" id="baConc">🔄 Conciliar</button>` : ""}
        <button class="btn sec" id="baLuego">${N.manual ? "Cerrar" : "Ahora no"}</button></div></div>`;
    document.body.appendChild(fondo);
    const $ = s => fondo.querySelector(s), msg = t => $("#baMsg").textContent = t;
    const mesSel = () => { const v = $("#baMes") && $("#baMes").value; if(!v) return mes; const [y, m, mi] = v.split("-"); return quincena(+y, +m - 1, mi); };
    if($("#baLuego")){
      const b = $("#baLuego"); b.onclick = () => fondo.remove();
      let quedan = 0;   // sin espera: es solo un aviso (10/12/2026)
      if(quedan > 0){ b.disabled = true; const txt = b.textContent;
        const t = setInterval(() => { if(!document.body.contains(b)) return clearInterval(t);
          b.textContent = quedan > 0 ? txt + " (" + quedan + ")" : txt; if(quedan-- <= 0){ b.disabled = false; clearInterval(t); } }, 1000);
        b.textContent = txt + " (" + quedan + ")"; }
    }
    if($("#baMes")) $("#baMes").onchange = async () => { const m = mesSel(); msg("Comprobando…"); try{ const e = await window.DHS_PRES.llamar("bancoEstado", {mes: m.id}); fondo.remove(); ventana(m, e, N); }catch(e){ msg("⚠️ " + e.message); } };
    if($("#baConc")) $("#baConc").onclick = () => conciliar(mesSel(), fondo, N);
    $("#baSubir").onclick = async () => {
      const m = mesSel(), ext = [...$("#baExt").files], rem = [...$("#baRem").files];
      if(!ext.length && !rem.length) return msg("Elige primero el archivo o archivos.");
      if([...ext, ...rem].some(x => /\.rar$/i.test(x.name))) return msg("Los RAR no se pueden leer: sube los archivos sueltos o en ZIP.");
      const btn = $("#baSubir"); btn.disabled = true;
      let r = est, n = 0;
      try{
        for(const [tipo, L] of [["extracto", ext], ["remesas", rem]]) for(const x of L){
          if(x.size > 20 * 1024 * 1024) throw new Error(x.name + " es demasiado grande");
          msg("Subiendo " + x.name + "… (" + (++n) + "/" + (ext.length + rem.length) + ")");
          r = await window.DHS_PRES.llamar("bancoSubir", {mes: m.id, tipo, nombre: x.name, base64: await aBase64(x)});
        }
        try{ await D().db.collection("dhs_registro").add({por: D().S.usuario.email.toLowerCase(), en: firebase.firestore.FieldValue.serverTimestamp(), accion: "archivos del banco de " + m.id + " subidos (" + n + ")", coleccion: "banco"}); }catch(e){}
        if(!r.completo){ fondo.remove(); ventana(m, r, N); return; }
        conciliar(m, fondo, N);
      }catch(e){ msg("❌ No se ha podido subir: " + (e.message || e)); btn.disabled = false; }
    };
  }

  async function conciliar(mes, fondo, N){
    const caja = fondo.querySelector(".preg-caja");
    caja.innerHTML = `<div class="ba-semaforo">🏦 Conciliación bancaria</div><h3>Conciliando ${esc(mes.nombre)}…</h3><p class="vacio" id="baProg">Empezando…</p>`;
    try{
      const R = await window.DHS_CONC.hacer(mes.id, t => { const p = caja.querySelector("#baProg"); if(p) p.textContent = t; });
      caja.innerHTML = `<div class="ba-semaforo">✅ Archivos subidos${N.manual ? "" : " · ya no te lo pedirá hasta la próxima quincena"}</div><div id="baRes"></div>
        <div class="preg-bot"><button class="btn sec" id="baXls">⬇️ Excel</button><button class="btn" id="baFin">Cerrar</button></div>`;
      window.DHS_CONC.pintar(caja.querySelector("#baRes"), R);
      caja.querySelector("#baXls").onclick = () => window.DHS_CONC.descargar(R);
    }catch(e){
      caja.innerHTML = `<div class="ba-semaforo">✅ Archivos subidos</div><h3>No se ha podido hacer la conciliación</h3><p>${esc(e.message || e)}</p><p class="vacio">Los archivos ya están guardados; se puede repetir desde Economía › 🏦 Conciliar banco.</p><div class="preg-bot"><button class="btn" id="baFin">Cerrar</button></div>`;
    }
    caja.querySelector("#baFin").onclick = () => fondo.remove();
  }

  window.DHS_BANCOMES = { avisoAlEntrar, abrir, _avisoDeHoy: avisoDeHoy, _quincena: quincena };
})();
