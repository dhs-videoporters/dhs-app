// Aviso mensual del banco + conciliación automática (Ángel 09/12/2026).
// Cada vez que Joel abre la app, si faltan los 2 archivos del banco del mes anterior (extracto y remesas), sale la ventana:
//   días 1-3 verde · 4-7 amarillo · 8-10 rojo y YA NO SE PUEDE CERRAR (no se puede trabajar sin subirlos)
//   a partir del 11, si siguen sin estar, la app sigue bloqueada hasta que se suban.
// En cuanto están los dos, la app hace sola la conciliación bancaria (js/conciliacion.js) y enseña el resultado.
// Los archivos van por el puente al Drive de DHS («DHS Banco/AAAA-MM»).
(function(){
  const QUIEN = ["dhsvideoporters@gmail.com"];        // Joel (cuenta de la oficina)
  const D = () => window.DHS;
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const MESES = ["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];
  const mesDe = d => ({id: d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"), nombre: MESES[d.getMonth()] + " " + d.getFullYear(), corto: MESES[d.getMonth()], desde: d});
  const mesAnterior = hoy => mesDe(new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1));
  const aBase64 = f => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] || ""); r.onerror = () => ko(r.error); r.readAsDataURL(f); });

  function nivel(dia){
    // Días 1-7 se puede dejar para luego, pero hay que esperar 5 segundos por cada día del mes (día 1: 5 s, día 7: 35 s).
    if(dia <= 3)  return {color:"verde",    bloquea:false, espera:5 * dia, txt:`Tienes hasta el día 10. Cada día que pase tendrás que esperar más para cerrar esta ventana: súbelos y te lo quitas de encima.`};
    if(dia <= 7)  return {color:"amarillo", bloquea:false, espera:5 * dia, txt:`Quedan ${10 - dia} días: <b>el día 8 la app ya no te dejará trabajar sin subirlos.</b>`};
    if(dia <= 9)  return {color:"rojo",     bloquea:true,  txt:`<b>Ya no se puede seguir sin subirlos.</b> Si el día 10 no están, la app se queda bloqueada hasta que los subas.`};
    if(dia === 10) return {color:"rojo",    bloquea:true,  txt:`<b>Hoy es el último día.</b> Sin los archivos no se puede trabajar.`};
    return {color:"rojo", bloquea:true, txt:`<b>Fuera de plazo (era hasta el día 10).</b> La app está bloqueada hasta que subas los archivos.`};
  }

  // Al entrar: solo Joel, y solo si falta algo del mes anterior.
  async function avisoAlEntrar(){
    const {S} = D(); if(!S.usuario) return;
    let prueba = false; try{ prueba = new URLSearchParams(location.search).get("banco"); }catch(e){}
    if(!(QUIEN.includes(S.usuario.email.toLowerCase()) || (prueba && S.direccion))) return;
    if(!S.puede("cobros", "editar") || document.querySelector(".banco-aviso")) return;
    const hoy = new Date(); if(prueba && /^\d+$/.test(prueba)) hoy.setDate(+prueba);   // en pruebas: ?banco=8 simula el día 8
    const mes = mesAnterior(hoy);
    let est; try{ est = await window.DHS_PRES.llamar("bancoEstado", {mes: mes.id}); }catch(e){ est = {extracto:[], remesas:[], completo:false, error:e.message}; }
    if(est.completo) return;
    ventana(mes, est, nivel(hoy.getDate()));
  }

  // Desde Economía (Ángel o Joel), cuando quieran: elegir mes, subir y conciliar. Siempre se puede cerrar.
  async function abrir(){
    const mes = mesAnterior(new Date());
    let est; try{ est = await window.DHS_PRES.llamar("bancoEstado", {mes: mes.id}); }catch(e){ est = {extracto:[], remesas:[], completo:false, error:e.message}; }
    ventana(mes, est, {color:"neutro", bloquea:false, txt:"", manual:true});
  }

  function ventana(mes, est, N){
    document.querySelectorAll(".banco-aviso").forEach(x => x.remove());
    const fondo = document.createElement("div"); fondo.className = "preg-fondo rec-tec banco-aviso ba-" + N.color;
    const linea = L => L && L.length ? `<span class="ba-ok">✅ Subido: ${L.map(x => esc(x.nombre)).join(", ")}</span>` : `<span class="ba-no">⏳ Falta</span>`;
    fondo.innerHTML = `<div class="preg-caja" role="dialog" aria-modal="true">
      <div class="ba-semaforo">${N.manual ? "🏦 Banco y conciliación" : N.color === "verde" ? "🟢 A tiempo" : N.color === "amarillo" ? "🟡 Date prisa" : "🔴 Obligatorio"}</div>
      <h3>${N.manual ? "Conciliación bancaria" : "Aviso: sube los 2 archivos del banco de " + esc(mes.nombre)}</h3>
      ${N.manual ? `<p>Mes: <input type="month" id="baMes" value="${mes.id}"></p>` : `<p>${N.txt}</p>`}
      <ol class="ba-pasos">
        <li><b>Extracto de la cuenta</b> de todo ${esc(mes.corto)}: Sabadell › Cuentas › Movimientos › Descargar, en <b>Norma 43</b> (si no sale, en Excel).
          <div id="baEstExt">${linea(est.extracto)}</div>
          <input type="file" id="baExt" accept=".txt,.n43,.aeb,.csv,.xls,.xlsx"></li>
        <li><b>Remesas de recibos</b> de ${esc(mes.corto)}: Sabadell › Ficheros › Seguimiento de ficheros › en cada remesa ⋮ › <b>Descargar</b>. Puedes elegir varios archivos a la vez o un ZIP (RAR no).
          <div id="baEstRem">${linea(est.remesas)}</div>
          <input type="file" id="baRem" multiple accept=".txt,.xml,.zip,.c19,.q19"></li>
      </ol>
      ${est.error ? `<p class="vacio">⚠️ No se ha podido comprobar lo subido (${esc(est.error)}).</p>` : ""}
      <p class="vacio" id="baMsg"></p>
      <div id="baRes"></div>
      <div class="preg-bot"><button class="btn" id="baSubir">⬆️ Subir${est.completo ? "" : " y conciliar"}</button>
        ${est.completo ? `<button class="btn sec" id="baConc">🔄 Conciliar</button>` : ""}
        ${N.bloquea ? "" : `<button class="btn sec" id="baLuego">${N.manual ? "Cerrar" : "Ahora no"}</button>`}</div></div>`;
    document.body.appendChild(fondo);
    const $ = s => fondo.querySelector(s), msg = t => $("#baMsg").textContent = t;
    const mesSel = () => { const v = $("#baMes") && $("#baMes").value; if(!v) return mes; const [y, m] = v.split("-").map(Number); return mesDe(new Date(y, m - 1, 1)); };
    if($("#baLuego")){
      const b = $("#baLuego"); b.onclick = () => fondo.remove();
      let quedan = N.espera || 0;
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
      caja.innerHTML = `<div class="ba-semaforo">✅ Archivos subidos${N.manual ? "" : " · ya no te lo pedirá hasta el mes que viene"}</div><div id="baRes"></div>
        <div class="preg-bot"><button class="btn sec" id="baXls">⬇️ Excel</button><button class="btn" id="baFin">Cerrar</button></div>`;
      window.DHS_CONC.pintar(caja.querySelector("#baRes"), R);
      caja.querySelector("#baXls").onclick = () => window.DHS_CONC.descargar(R);
    }catch(e){
      caja.innerHTML = `<div class="ba-semaforo">✅ Archivos subidos</div><h3>No se ha podido hacer la conciliación</h3><p>${esc(e.message || e)}</p><p class="vacio">Los archivos ya están guardados; se puede repetir desde Economía › 🏦 Conciliar banco.</p><div class="preg-bot"><button class="btn" id="baFin">Cerrar</button></div>`;
    }
    caja.querySelector("#baFin").onclick = () => fondo.remove();
  }

  window.DHS_BANCOMES = { avisoAlEntrar, abrir };
})();
