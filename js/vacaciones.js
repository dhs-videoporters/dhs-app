// DHS App — 🏖️ Vacaciones (Ángel 9/12/2026): días de vacaciones de cada trabajador, cuántos ha cogido y cuántos le quedan.
// Se cuentan en días LABORABLES (lunes a viernes, sin festivos): 22 al año por defecto (= 30 naturales), se puede cambiar por persona.
// Las vacaciones son ausencias con motivo «Vacaciones» (las mismas que se ven en gris en el calendario).
// Los festivos se guardan también como ausencias, con personalId "_festivo" (no salen en ninguna columna).
(function(){
  const esc = t => String(t ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const D = () => window.DHS;
  const iso = d => d.toLocaleDateString("sv-SE");
  const dia = s => new Date(s + "T12:00");
  const fmt = s => dia(s).toLocaleDateString("es-ES", {weekday:"short", day:"numeric", month:"short"});
  const POR_DEFECTO = 22;
  const esVac = a => /vacacion/i.test(a.motivo || "");
  const n1 = x => String(Math.round(x * 10) / 10).replace(".", ",");

  // Días laborables de una ausencia dentro de un año (medio día si es solo una parte del día)
  function dias(a, anyo, fest){
    const ini = a.desde > anyo + "-01-01" ? a.desde : anyo + "-01-01", fin = (a.hasta || a.desde) < anyo + "-12-31" ? (a.hasta || a.desde) : anyo + "-12-31";
    if(fin < ini) return 0;
    let n = 0;
    for(let d = dia(ini); iso(d) <= fin; d.setDate(d.getDate() + 1)){
      const w = d.getDay(); if(w === 0 || w === 6 || fest.has(iso(d))) continue;
      n += a.horaIni ? 0.5 : 1;
    }
    return n;
  }

  async function abrir(tecnicos, alCambiar){
    const {db, S} = D(), yo = S.usuario.email.toLowerCase();
    const puedeEditar = S.puede("calendario","editar"), puedePersonal = S.puede("ajustes","editar") || S.direccion;
    let anyo = String(new Date().getFullYear());
    const fondo = document.createElement("div"); fondo.className = "preg-fondo";
    fondo.innerHTML = `<div class="preg-caja vac-caja" role="dialog" aria-modal="true"><div id="vacCuerpo"><p class="vacio">Cargando…</p></div>
      <div class="preg-bot"><button class="btn" id="vacX">Cerrar</button></div></div>`;
    document.body.appendChild(fondo);
    let cambiado = false;
    const cerrar = () => { fondo.remove(); if(cambiado && alCambiar) alCambiar(); };
    fondo.querySelector("#vacX").onclick = cerrar;
    fondo.addEventListener("click", e => { if(e.target === fondo) cerrar(); });

    async function pintar(){
      const cuerpo = fondo.querySelector("#vacCuerpo");
      const AUS = []; (await db.collection("dhs_ausencias").get()).forEach(d => AUS.push({id:d.id, ...d.data()}));
      const fest = new Set(AUS.filter(a => a.personalId === "_festivo").map(a => a.desde));
      const festAnyo = AUS.filter(a => a.personalId === "_festivo" && a.desde.startsWith(anyo)).sort((a,b) => a.desde.localeCompare(b.desde));
      const hoy = iso(new Date());
      const filas = tecnicos.map(([k, p]) => {
        const V = AUS.filter(a => a.personalId === k && esVac(a) && a.desde <= anyo + "-12-31" && (a.hasta || a.desde) >= anyo + "-01-01").sort((a,b) => a.desde.localeCompare(b.desde));
        const base = Number(p.vacAnyo) || POR_DEFECTO;
        // 9/12: si entró a mitad de año, le tocan en proporción a los días trabajados ese año (redondeado a medio día)
        const alta = p.fechaAlta || "", diasAnyo = Math.round((dia(anyo + "-12-31") - dia(anyo + "-01-01")) / 864e5) + 1;
        const desdeAlta = alta > anyo + "-12-31" ? 0 : alta > anyo + "-01-01" ? Math.round((dia(anyo + "-12-31") - dia(alta)) / 864e5) + 1 : diasAnyo;
        const tiene = desdeAlta < diasAnyo ? Math.round(base * desdeAlta / diasAnyo * 2) / 2 : base;
        const prop = desdeAlta < diasAnyo ? `${base} × ${Math.round(desdeAlta)}/${diasAnyo} días (entró el ${fmt(alta)}) = ${n1(base * desdeAlta / diasAnyo)}` : "";
        const L = V.map(a => ({a, n:dias(a, anyo, fest), pasada:(a.hasta || a.desde) < hoy}));
        const cogidas = L.filter(x => x.pasada).reduce((s,x) => s + x.n, 0), previstas = L.filter(x => !x.pasada).reduce((s,x) => s + x.n, 0);
        return {k, p, tiene, base, prop, alta, L, cogidas, previstas, quedan:tiene - cogidas - previstas};
      });
      cuerpo.innerHTML = `<div class="cab-lista"><h3>🏖️ Vacaciones</h3><select id="vacAnyo">${[0,1,-1].map(d => String(new Date().getFullYear() + d)).sort().map(y => `<option ${y === anyo ? "selected" : ""}>${y}</option>`).join("")}</select></div>
        <p class="vacio">Se cuentan días laborables (lunes a viernes, sin festivos). ${POR_DEFECTO} laborables al año equivalen a 30 naturales. Si alguien entró a mitad de año, pon su fecha de alta y le tocan en proporción.</p>
        <table class="tabla-fi vac-tabla"><thead><tr><th>Trabajador</th><th>Entró</th><th>Al año</th><th>Le tocan en ${anyo}</th><th>Disfrutadas</th><th>Apuntadas (futuras)</th><th>Le quedan</th></tr></thead><tbody>
        ${filas.map(f => `<tr><td><span class="punto" style="background:${esc(f.p.color||"#2f6fd6")}"></span> <b>${esc(f.p.nombre)}</b></td>
          <td>${puedePersonal ? `<input type="date" class="vac-alta" data-k="${esc(f.k)}" value="${esc(f.alta)}">` : (f.alta ? esc(fmt(f.alta)) : "—")}</td>
          <td>${puedePersonal ? `<input type="number" class="vac-tiene" data-k="${esc(f.k)}" value="${f.base}" min="0" max="40" step="0.5" style="width:64px">` : f.base}</td>
          <td><b>${n1(f.tiene)}</b>${f.prop ? `<br><span class="vacio" style="font-size:12px">${esc(f.prop)}</span>` : ""}</td>
          <td>${n1(f.cogidas)}</td><td>${n1(f.previstas)}</td>
          <td><b class="${f.quedan < 0 ? "ko" : ""}">${n1(f.quedan)}</b></td></tr>
          <tr class="vac-det"><td colspan="7">${f.L.length ? f.L.map(x => `<span class="vac-per ${x.pasada ? "pasada" : ""}">${esc(fmt(x.a.desde))}${(x.a.hasta || x.a.desde) !== x.a.desde ? " → " + esc(fmt(x.a.hasta)) : ""}${x.a.horaIni ? " (" + esc(x.a.horaIni) + "–" + esc(x.a.horaFin) + ")" : ""} · <b>${n1(x.n)} día${x.n === 1 ? "" : "s"}</b>${puedeEditar ? ` <button type="button" class="vac-borrar" data-id="${esc(x.a.id)}" title="Borrar">✕</button>` : ""}</span>`).join("") : `<span class="vacio">Sin vacaciones apuntadas en ${anyo}.</span>`}</td></tr>`).join("")}
        </tbody></table>
        ${puedeEditar ? `<div class="bloque vac-nueva"><h4>Apuntar vacaciones</h4>
          <div class="vac-form"><select id="vacQuien">${tecnicos.map(([k,p]) => `<option value="${esc(k)}">${esc(p.nombre)}</option>`).join("")}</select>
          <label>Del <input type="date" id="vacDesde"></label> <label>al <input type="date" id="vacHasta"></label>
          <button class="btn" id="vacOk" disabled>Apuntar</button></div>
          <p id="vacCuenta" class="vacio">Elige las fechas y te digo cuántos días son.</p></div>` : ""}
        <details class="bloque vac-fest"><summary>🎉 Festivos de ${anyo} (${festAnyo.length}) — no cuentan como vacaciones</summary>
          ${festAnyo.length ? `<p>${festAnyo.map(a => `<span class="vac-per">${esc(fmt(a.desde))}${a.nota ? " · " + esc(a.nota) : ""}${puedeEditar ? ` <button type="button" class="vac-borrar" data-id="${esc(a.id)}" title="Quitar">✕</button>` : ""}</span>`).join("")}</p>` : `<p class="vacio">No hay festivos apuntados para ${anyo}. Apúntalos para que las vacaciones se cuenten bien.</p>`}
          ${puedeEditar ? `<p class="vac-form"><input type="date" id="festDia"> <input id="festNota" placeholder="Qué fiesta es (opcional)"> <button class="btn sec" id="festOk">Añadir festivo</button></p>` : ""}
        </details>
        <p class="vacio" id="vacMsg"></p>`;
      const msg = t => cuerpo.querySelector("#vacMsg").textContent = t;
      const reg = accion => db.collection("dhs_registro").add({por:yo, en:firebase.firestore.FieldValue.serverTimestamp(), accion, coleccion:"dhs_ausencias"});
      cuerpo.querySelector("#vacAnyo").onchange = e => { anyo = e.target.value; pintar(); };
      // Días que le tocan a cada uno
      cuerpo.querySelectorAll(".vac-tiene").forEach(i => i.onchange = async () => {
        const v = Number(i.value); if(!(v >= 0)) return;
        try{ await db.collection("dhs_personal").doc(i.dataset.k).update({vacAnyo:v}); await reg("vacaciones al año de " + i.dataset.k + ": " + v); pintar(); }
        catch(e){ msg("No se ha podido guardar (" + (e.code||e) + ")."); }
      });
      cuerpo.querySelectorAll(".vac-alta").forEach(i => i.onchange = async () => {
        try{ await db.collection("dhs_personal").doc(i.dataset.k).update({fechaAlta:i.value || null}); await reg("fecha de alta de " + i.dataset.k + ": " + (i.value || "—")); pintar(); }
        catch(e){ msg("No se ha podido guardar (" + (e.code||e) + ")."); }
      });
      // Borrar un periodo o un festivo
      cuerpo.querySelectorAll(".vac-borrar").forEach(b => b.onclick = async () => {
        const a = AUS.find(x => x.id === b.dataset.id); if(!a) return;
        const quien = a.personalId === "_festivo" ? "el festivo" : "las vacaciones de " + ((tecnicos.find(([k]) => k === a.personalId)||[,{}])[1].nombre || "");
        if(!await DHS_PREGUNTA("¿Borrar " + quien + " del " + fmt(a.desde) + ((a.hasta||a.desde) !== a.desde ? " al " + fmt(a.hasta) : "") + "?", "Borrar", "No")) return;
        try{ await db.collection("dhs_ausencias").doc(a.id).delete(); await reg("baja " + (a.personalId === "_festivo" ? "festivo " : "vacaciones ") + a.desde + "→" + (a.hasta||a.desde)); cambiado = true; pintar(); }
        catch(e){ msg("No se ha podido borrar (" + (e.code||e) + ")."); }
      });
      if(puedeEditar){
        const q = s => cuerpo.querySelector(s), bOk = q("#vacOk");
        let propuesta = null;
        const contar = () => {
          const k = q("#vacQuien").value, de = q("#vacDesde").value, a = q("#vacHasta").value || de;
          bOk.disabled = true; propuesta = null;
          if(!de) return q("#vacCuenta").textContent = "Elige las fechas y te digo cuántos días son.";
          if(a < de) return q("#vacCuenta").textContent = "⚠️ La fecha final es anterior a la inicial.";
          const f = filas.find(x => x.k === k);
          let n = 0, nat = 0; for(let d = dia(de); iso(d) <= a; d.setDate(d.getDate() + 1)){ nat++; const w = d.getDay(); if(w !== 0 && w !== 6 && !fest.has(iso(d))) n++; }
          const nY = dias({desde:de, hasta:a}, anyo, fest);   // si cruza de año, solo cuentan aquí los del año que se mira
          const quedan = f && nY ? f.quedan - nY : null;
          const pisa = AUS.filter(x => x.personalId === k && x.desde <= a && (x.hasta || x.desde) >= de);
          q("#vacCuenta").innerHTML = `Del ${esc(fmt(de))} al ${esc(fmt(a))}: <b>${n} día${n === 1 ? "" : "s"} laborable${n === 1 ? "" : "s"}</b> (${nat} naturales).` +
            (nY && nY !== n ? ` De ellos, ${n1(nY)} de ${anyo} y ${n1(n - nY)} del otro año.` : "") +
            (quedan !== null ? ` En ${anyo} le quedarían <b class="${quedan < 0 ? "ko" : ""}">${n1(quedan)}</b>.` : "") +
            (quedan !== null && quedan < 0 ? ` <b class="ko">⚠️ Se pasa de los días que tiene.</b>` : "") +
            (pisa.length ? ` <b class="ko">⚠️ Ya tiene algo apuntado esos días (${pisa.map(x => esc(x.motivo)).join(", ")}).</b>` : "");
          if(n > 0){ propuesta = {k, de, a, n}; bOk.disabled = false; }
        };
        ["#vacQuien","#vacDesde","#vacHasta"].forEach(s => q(s).onchange = () => { if(s === "#vacDesde" && !q("#vacHasta").value) q("#vacHasta").value = q("#vacDesde").value; contar(); });
        bOk.onclick = async () => {
          if(!propuesta) return; bOk.disabled = true;
          const nom = (tecnicos.find(([k]) => k === propuesta.k)||[,{}])[1].nombre || "";
          try{
            const r = await db.collection("dhs_ausencias").add({personalId:propuesta.k, desde:propuesta.de, hasta:propuesta.a, motivo:"Vacaciones", dias:propuesta.n, modificado:{por:yo, en:firebase.firestore.FieldValue.serverTimestamp()}});
            await db.collection("dhs_registro").add({por:yo, en:firebase.firestore.FieldValue.serverTimestamp(), accion:"alta", coleccion:"dhs_ausencias", docId:r.id, nombre:nom + " · Vacaciones " + propuesta.de + "→" + propuesta.a + " (" + propuesta.n + " días)"});
            cambiado = true; pintar();
          }catch(e){ msg("No se ha podido guardar (" + (e.code||e) + ")."); bOk.disabled = false; }
        };
        q("#festOk").onclick = async () => {
          const d = q("#festDia").value; if(!d) return msg("Elige el día del festivo.");
          if(fest.has(d)) return msg("Ese día ya está como festivo.");
          try{ await db.collection("dhs_ausencias").add({personalId:"_festivo", desde:d, hasta:d, motivo:"Festivo", nota:q("#festNota").value.trim(), modificado:{por:yo, en:firebase.firestore.FieldValue.serverTimestamp()}}); await reg("alta festivo " + d); cambiado = true; pintar(); }
          catch(e){ msg("No se ha podido guardar (" + (e.code||e) + ")."); }
        };
      }
    }
    pintar().catch(e => fondo.querySelector("#vacCuerpo").innerHTML = `<p>No se han podido leer las vacaciones (${esc(e.code||e)}).</p>`);
  }
  window.DHS_VAC = {abrir, dias};
})();
