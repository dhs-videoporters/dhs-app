// Aviso mensual del banco (Ángel 09/12/2026).
// Del día 1 al 10 de cada mes, cada vez que Joel abre la app sale una ventana pidiéndole los 2 archivos
// del banco del mes anterior: el extracto (Norma 43) y las remesas de recibos. Sale hasta que estén los dos.
// Se suben por el puente al Drive de DHS («DHS Banco/AAAA-MM») y el día 11 Claude hace la conciliación.
(function(){
  const QUIEN = ["dhsvideoporters@gmail.com"];        // Joel (cuenta de la oficina)
  const DIA_MAX = 10;
  const D = () => window.DHS;
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const MESES = ["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];

  function mesAnterior(hoy){ const d = new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1); return {id: d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"), nombre: MESES[d.getMonth()] + " " + d.getFullYear(), desde: d}; }
  const aBase64 = f => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] || ""); r.onerror = () => ko(r.error); r.readAsDataURL(f); });

  async function avisoAlEntrar(forzar){
    const {S} = D();
    if(!S.usuario) return;
    let prueba = false; try{ prueba = new URLSearchParams(location.search).get("banco") === "1" && S.direccion; }catch(e){}
    const hoy = new Date();
    if(!forzar && !prueba && (!QUIEN.includes(S.usuario.email.toLowerCase()) || hoy.getDate() > DIA_MAX)) return;
    if(!S.puede("cobros", "editar") || document.querySelector(".banco-aviso")) return;
    const mes = mesAnterior(hoy);
    let est; try{ est = await window.DHS_PRES.llamar("bancoEstado", {mes: mes.id}); }catch(e){ est = {extracto:[], remesas:[], completo:false, error: e.message}; }
    if(est.completo && !forzar) return;
    abrir(mes, est, hoy);
  }

  function abrir(mes, est, hoy){
    const quedan = DIA_MAX - hoy.getDate();
    const fondo = document.createElement("div"); fondo.className = "preg-fondo rec-tec banco-aviso";
    const linea = (t, L) => L.length ? `<span class="ba-ok">✅ Subido: ${L.map(x => esc(x.nombre)).join(", ")}</span>` : `<span class="ba-no">⏳ Falta</span>`;
    fondo.innerHTML = `<div class="preg-caja" role="dialog" aria-modal="true">
      <h3>🏦 Aviso: sube los 2 archivos del banco de ${esc(mes.nombre)}</h3>
      <p>Hay que subirlos <b>antes del día ${DIA_MAX}</b>${quedan > 0 ? ` (quedan ${quedan} días)` : " (es hoy)"}. El día 11 se revisa que todo cuadre: facturas cobradas, remesas y devoluciones.</p>
      <ol class="ba-pasos">
        <li><b>Extracto de la cuenta</b> del 1 al último día de ${esc(MESES[mes.desde.getMonth()])}: en Sabadell › Cuentas › Movimientos › Descargar, en formato <b>Norma 43</b> (si no sale, en Excel).
          <div>${linea("extracto", est.extracto || [])}</div>
          <input type="file" id="baExt" accept=".txt,.n43,.aeb,.csv,.xls,.xlsx,.pdf,.zip,.rar"></li>
        <li><b>Remesas de recibos</b> cobradas en ${esc(MESES[mes.desde.getMonth()])}: en Sabadell › Ficheros › Seguimiento de ficheros, en cada remesa ⋮ › <b>Descargar</b> (puedes elegir varios a la vez o un RAR/ZIP con todos).
          <div>${linea("remesas", est.remesas || [])}</div>
          <input type="file" id="baRem" multiple accept=".txt,.xml,.zip,.rar,.c19,.q19"></li>
      </ol>
      ${est.error ? `<p class="vacio">⚠️ No se ha podido comprobar lo subido (${esc(est.error)}).</p>` : ""}
      <p class="vacio" id="baMsg"></p>
      <div class="preg-bot"><button class="btn" id="baSubir">⬆️ Subir</button> <button class="btn sec" id="baLuego">Ahora no</button></div></div>`;
    document.body.appendChild(fondo);
    const msg = t => fondo.querySelector("#baMsg").textContent = t;
    fondo.querySelector("#baLuego").onclick = () => fondo.remove();
    fondo.querySelector("#baSubir").onclick = async () => {
      const ext = [...fondo.querySelector("#baExt").files], rem = [...fondo.querySelector("#baRem").files];
      if(!ext.length && !rem.length) return msg("Elige primero el archivo o archivos.");
      const btn = fondo.querySelector("#baSubir"); btn.disabled = true;
      let r = est, n = 0;
      try{
        for(const [tipo, L] of [["extracto", ext], ["remesas", rem]]) for(const f of L){
          if(f.size > 20 * 1024 * 1024) throw new Error(f.name + " es demasiado grande");
          msg("Subiendo " + f.name + "… (" + (++n) + "/" + (ext.length + rem.length) + ")");
          r = await window.DHS_PRES.llamar("bancoSubir", {mes: mes.id, tipo, nombre: f.name, base64: await aBase64(f)});
        }
        try{ await D().db.collection("dhs_registro").add({por: D().S.usuario.email.toLowerCase(), en: firebase.firestore.FieldValue.serverTimestamp(), accion: "archivos del banco de " + mes.id + " subidos (" + n + ")", coleccion: "banco"}); }catch(e){}
        fondo.remove();
        if(r.completo) alertaOk(mes); else abrir(mes, r, new Date());
      }catch(e){ msg("❌ No se ha podido subir: " + (e.message || e)); btn.disabled = false; }
    };
  }

  function alertaOk(mes){
    const f = document.createElement("div"); f.className = "preg-fondo rec-tec banco-aviso";
    f.innerHTML = `<div class="preg-caja"><h3 style="color:#15803d">✅ ¡Gracias! Banco de ${esc(mes.nombre)} subido</h3><p>Ya están el extracto y las remesas. No te lo volverá a pedir hasta el mes que viene.</p><div class="preg-bot"><button class="btn" id="baFin">Vale</button></div></div>`;
    document.body.appendChild(f); f.querySelector("#baFin").onclick = () => f.remove();
  }

  window.DHS_BANCO = { avisoAlEntrar, abrir: () => avisoAlEntrar(true) };
})();
