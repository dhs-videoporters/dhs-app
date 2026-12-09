// Remesas de recibos SEPA (Ángel 09/12/2026). La app prepara el fichero de la remesa (Cuaderno 19-14, adeudos directos CORE,
// el mismo formato que acepta Sabadell) con todos los recibos dentro. Ángel solo lo sube en Sabadell › Ficheros y lo firma.
// NUNCA entra en el banco: solo genera el archivo.
// - Recibos: nuestras facturas domiciliadas sin cobrar y, durante la transición, las de Contasimple pendientes (se eligen a mano).
// - Mandato de cada comunidad en dhs_bancos/{comunidad}.mandato = {ref, fecha, usado}: la 1ª vez va como FRST, después RCUR.
// - Cada remesa queda guardada en dhs_remesas (qué recibos, importes, fecha de cobro) para no cobrar dos veces lo mismo.
(function(){
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const D = () => window.DHS;
  const eur = n => (Number(n) || 0).toLocaleString("es-ES", {minimumFractionDigits:2, maximumFractionDigits:2}) + " €";
  const r2 = x => Math.round(x * 100) / 100;
  // SEPA solo admite letras básicas: sin acentos, Ñ → N, y en mayúsculas para los nombres
  const sepa = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[ñÑ]/g, "N").replace(/[^A-Za-z0-9\/\-?:().,'+ ]/g, " ").replace(/\s+/g, " ").trim();
  const A = (s, n) => sepa(s).slice(0, n).padEnd(n, " ");       // alfanumérico, relleno a la derecha
  const N = (v, n) => String(v).padStart(n, "0").slice(-n);      // numérico, ceros a la izquierda
  const ymd = d => d.replace(/-/g, "");

  // Identificador de acreedor SEPA a partir del NIF (ES + 2 dígitos de control + "000" + NIF)
  function idAcreedor(nif, sufijo){
    const n = String(nif || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
    const num = (n + "ES00").replace(/[A-Z]/g, c => c.charCodeAt(0) - 55);
    let m = 0; for(const d of num) m = (m * 10 + Number(d)) % 97;
    return "ES" + String(98 - m).padStart(2, "0") + (sufijo || "000") + n;
  }

  // Fichero Cuaderno 19-14 (600 posiciones por línea, CRLF). R = {acreedor, nombre, iban, fechaCobro (AAAA-MM-DD), creado (Date), idFichero, recibos:[…]}
  // recibo = {ref, mandato, secuencia: FRST|RCUR, importe, fechaMandato (AAAA-MM-DD), deudor, iban, concepto}
  function generar(R){
    const L = [], linea = s => { if(s.length !== 600) throw new Error("Línea de " + s.length + " posiciones"); L.push(s); };
    const c = R.creado, f8 = c.getFullYear() + N(c.getMonth() + 1, 2) + N(c.getDate(), 2);
    const ibanA = R.iban.replace(/\s/g, "").toUpperCase(), entidad = ibanA.slice(4, 8), oficina = ibanA.slice(8, 12);
    const idF = R.idFichero || ("PRE" + f8 + N(c.getHours(), 2) + N(c.getMinutes(), 2) + N(c.getSeconds(), 2) + N(c.getMilliseconds(), 3) + "00000");
    linea(("01" + "19143" + "001" + A(R.acreedor, 35) + A(R.nombre, 70) + f8 + A(idF, 35) + entidad + oficina).padEnd(600, " "));
    linea(("02" + "19143" + "002" + A(R.acreedor, 35) + ymd(R.fechaCobro) + A(R.nombre, 70) + " ".repeat(50 + 50 + 40) + "  " + A(ibanA, 34)).padEnd(600, " "));
    let tot = 0;
    for(const r of R.recibos){
      const cent = Math.round(r.importe * 100); if(!(cent > 0)) throw new Error("Importe no válido en " + r.deudor);
      tot += cent;
      linea(("03" + "19143" + "003" + A(r.ref, 35) + A(r.mandato, 35) + A(r.secuencia, 4) + "    " + N(cent, 11) + ymd(r.fechaMandato) + " ".repeat(11)
        + A(String(r.deudor).toUpperCase(), 70) + " ".repeat(50 + 50 + 40) + "  " + " " + " ".repeat(36) + " ".repeat(35) + "A" + A(r.iban.replace(/\s/g, "").toUpperCase(), 34) + "    " + A(r.concepto, 140)).padEnd(600, " "));
    }
    const n = R.recibos.length;
    linea(("04" + A(R.acreedor, 35) + ymd(R.fechaCobro) + N(tot, 17) + N(n, 8) + N(n + 2, 10)).padEnd(600, " "));
    linea(("05" + A(R.acreedor, 35) + N(tot, 17) + N(n, 8) + N(n + 3, 10)).padEnd(600, " "));
    linea(("99" + N(tot, 17) + N(n, 8) + N(n + 5, 10)).padEnd(600, " "));
    return L.join("\r\n") + "\r\n";
  }

  // Siguiente día laborable + 2 (margen para que el banco lo procese)
  function fechaPorDefecto(){
    const d = new Date(); let k = 0;
    while(k < 2){ d.setDate(d.getDate() + 1); if(d.getDay() % 6) k++; }
    return d.toLocaleDateString("sv-SE");
  }

  // ---------- Pantalla ----------
  async function vista(el, volver){
    const {db, S} = D();
    if(!S.puede("cobros", "editar")){ el.innerHTML = `<div class="panel">Sin permiso.</div>`; return; }
    el.innerHTML = `<div class="panel"><p class="vacio">Preparando los recibos…</p></div>`;
    let E = {}, C, BAN = {}, propias = [], cs = [], enRemesa = new Set(), errCS = "";
    try{
      const e = await db.collection("dhs_bancos").doc("_empresa").get(); E = e.exists ? e.data() : {};
      C = await window.DHS_COM.datos();
      (await db.collection("dhs_bancos").get()).forEach(d => { if(d.id[0] !== "_") BAN[d.id] = d.data(); });
      (await db.collection("dhs_remesas").get()).forEach(d => (d.data().recibos || []).forEach(r => enRemesa.add(r.origen + ":" + r.numero)));
      (await db.collection("dhs_facturas").where("cobrada", "==", false).get()).forEach(d => { const x = d.data(); if(x.forma === "domiciliado" && x.serie === "F") propias.push(x); });
    }catch(e){ el.innerHTML = `<div class="panel"><h2>🏦 Remesa de recibos</h2><p>No se ha podido cargar (${esc(e.code || e.message)}).${e.code === "permission-denied" ? " Falta publicar la regla de «dhs_remesas»." : ""}</p><button class="btn sec" id="rmV">‹ Volver</button></div>`; el.querySelector("#rmV").onclick = volver; return; }
    // Contasimple (hasta abril de 2027): facturas pendientes de clientes con cuenta
    if(new Date().toISOString().slice(0, 10) < "2027-04-10"){
      try{ const porCs = {}; Object.entries(C.coms).forEach(([k, c]) => { if(c.csId) porCs[String(c.csId)] = k; });
        (await window.DHS_PRES.llamar("facturas", {})).forEach(f => { if(!f.rectificativa && (f.pendiente || 0) > 0.01) cs.push({...f, comunidadId: porCs[String(f.clienteId)] || null}); }); }
      catch(e){ errCS = e.message || String(e); }
    }
    const filas = [];
    propias.forEach(f => filas.push({origen:"app", numero:f.numero, fecha:f.fecha, comunidadId:f.comunidadId, nombre:(f.cliente || {}).nombre, importe:(f.totales || {}).total || 0, marcar:true}));
    cs.forEach(f => filas.push({origen:"cs", numero:f.numero, fecha:f.fecha, comunidadId:f.comunidadId, nombre:f.cliente, importe:f.pendiente, marcar:false, enHoja:f.enHoja, devuelto:f.devuelto}));
    filas.forEach(x => { const b = x.comunidadId ? BAN[x.comunidadId] : null, c = x.comunidadId ? C.coms[x.comunidadId] : null;
      x.iban = b && b.iban; x.mand = b && b.mandato; x.deudor = (b && b.titular) || (c && (c.razonSocial || c.nombre)) || x.nombre;
      x.ya = enRemesa.has(x.origen + ":" + x.numero);
      x.falta = !x.comunidadId ? "sin comunidad en la app" : !x.iban ? "sin número de cuenta" : !window.DHS_BANCO.valido(x.iban) ? "IBAN no válido" : x.ya ? "ya está en una remesa" : "";
      if(x.falta) x.marcar = false; });
    filas.sort((a, b) => (a.falta ? 1 : 0) - (b.falta ? 1 : 0) || (a.fecha || "").localeCompare(b.fecha || ""));
    const listo = !!(E.nif && E.iban && E.nombre);
    el.innerHTML = `<div class="panel">
      <div class="cab-lista"><h2>🏦 Remesa de recibos</h2><button class="btn sec" id="rmV">‹ Volver</button></div>
      <p class="vacio">Marca los recibos a cobrar y pulsa «Preparar fichero». Se descarga un archivo que subes en <b>Sabadell › Ficheros › Enviar ficheros</b> (Adeudos directos CORE). La app no entra en el banco.</p>
      ${!listo ? `<p class="aviso-cal">Faltan los datos de la empresa (nombre, NIF e IBAN) en Facturas › ⚙️ Datos de la empresa.</p>` : ""}
      ${errCS ? `<p class="aviso-cal">No se han podido leer las facturas de Contasimple: ${esc(errCS)}</p>` : ""}
      <div class="fi-barra" style="margin:8px 0;gap:10px;flex-wrap:wrap">
        <label>Fecha de cobro <input type="date" id="rmFecha" value="${fechaPorDefecto()}"></label>
        <input id="rmQ" placeholder="Filtrar por comunidad o nº de factura…" style="flex:1;min-width:180px">
        <label class="chk"><input type="checkbox" id="rmTodos"> Ver también los que no se pueden cobrar</label></div>
      <p id="rmTot" style="font-size:16px"></p>
      <div style="overflow-x:auto"><table class="tabla-fi"><thead><tr><th></th><th>Factura</th><th>Fecha</th><th>Comunidad / deudor</th><th>Cuenta</th><th>Importe</th><th></th></tr></thead><tbody id="rmLin"></tbody></table></div>
      <p style="margin-top:10px"><button class="btn" id="rmOk" ${listo ? "" : "disabled"}>⬇️ Preparar fichero de la remesa</button> <span class="vacio" id="rmMsg"></span></p></div>`;
    const q = s => el.querySelector(s), m = t => q("#rmMsg").textContent = t;
    q("#rmV").onclick = volver;
    const pintar = () => {
      const f = q("#rmQ").value.trim().toLowerCase(), todos = q("#rmTodos").checked;
      q("#rmLin").innerHTML = filas.map((x, i) => ({x, i})).filter(({x}) => (todos || !x.falta) && (!f || (x.deudor + " " + x.numero).toLowerCase().includes(f))).map(({x, i}) => `<tr class="${x.falta ? "gris" : ""}">
        <td>${x.falta ? "" : `<input type="checkbox" data-i="${i}" ${x.marcar ? "checked" : ""}>`}</td>
        <td>${esc(x.numero)} ${x.origen === "cs" ? `<span class="tag gris">Contasimple</span>` : ""}${x.enHoja ? ` <span class="tag azul">en la hoja</span>` : ""}${x.devuelto ? ` <span class="tag aviso">devuelto</span>` : ""}</td>
        <td>${esc(x.fecha ? new Date(x.fecha + "T12:00").toLocaleDateString("es-ES") : "")}</td><td>${esc(x.deudor || "")}</td>
        <td>${x.iban ? "…" + esc(String(x.iban).slice(-4)) : ""} ${x.mand && x.mand.usado ? "" : x.iban ? `<span class="tag gris" title="Primer cobro con este mandato">1ª vez</span>` : ""}</td>
        <td><b>${eur(x.importe)}</b></td><td>${x.falta ? `<span class="vacio">${esc(x.falta)}</span>` : ""}</td></tr>`).join("") || `<tr><td colspan="7" class="vacio">No hay recibos para cobrar.</td></tr>`;
      el.querySelectorAll("#rmLin input[type=checkbox]").forEach(c => c.onchange = () => { filas[c.dataset.i].marcar = c.checked; total(); });
      total();
    };
    const total = () => { const S2 = filas.filter(x => x.marcar); q("#rmTot").innerHTML = `<b>${S2.length}</b> recibo${S2.length === 1 ? "" : "s"} · total <b>${eur(S2.reduce((n, x) => n + x.importe, 0))}</b>`; };
    q("#rmQ").oninput = pintar; q("#rmTodos").onchange = pintar; pintar();
    q("#rmOk").onclick = async () => {
      const sel = filas.filter(x => x.marcar), fecha = q("#rmFecha").value;
      if(!sel.length) return m("Marca al menos un recibo.");
      if(!fecha || fecha <= new Date().toLocaleDateString("sv-SE")) return m("La fecha de cobro tiene que ser posterior a hoy.");
      const tot = r2(sel.reduce((n, x) => n + x.importe, 0));
      if(!await DHS_PREGUNTA(`Se prepara la remesa de ${sel.length} recibo${sel.length === 1 ? "" : "s"} por ${eur(tot)} con cobro el ${new Date(fecha + "T12:00").toLocaleDateString("es-ES")}. Luego la subes tú en Sabadell. ¿Seguir?`, "Preparar", "Revisar")) return;
      q("#rmOk").disabled = true; m("Preparando…");
      try{
        const hoy = new Date().toLocaleDateString("sv-SE"), creado = new Date(), yo = S.usuario.email.toLowerCase(), en = firebase.firestore.FieldValue.serverTimestamp();
        const recibos = sel.map((x, i) => {
          const c = C.coms[x.comunidadId] || {}, mand = x.mand && x.mand.ref ? x.mand : {ref: sepa((c.nombre || x.deudor).toUpperCase()).replace(/[^A-Z0-9]/g, "").slice(0, 30) || x.comunidadId, fecha: hoy, usado:false};
          return {origen:x.origen, numero:x.numero, comunidadId:x.comunidadId, deudor:x.deudor, importe:r2(x.importe), iban:x.iban, mandato:mand.ref, fechaMandato:mand.fecha || hoy,
            secuencia: mand.usado ? "RCUR" : "FRST", ref: x.numero + N(i, 10), concepto: (E.nombre || "DHS VIDEOPORTERS") + " · Factura " + x.numero};
        });
        const texto = generar({acreedor: E.sepaAcreedor || idAcreedor(E.nif), nombre: (E.nombre || "").replace(/\./g, ""), iban: E.iban, fechaCobro: fecha, creado, recibos});
        const id = "REM-" + creado.toISOString().replace(/\D/g, "").slice(0, 14);
        await db.collection("dhs_remesas").doc(id).set({id, fechaCobro:fecha, total:tot, n:recibos.length, creado:{por:yo, en}, modificado:{por:yo, en},
          recibos: recibos.map(r => ({origen:r.origen, numero:r.numero, comunidadId:r.comunidadId, deudor:r.deudor, importe:r.importe, mandato:r.mandato, secuencia:r.secuencia, cuenta4:String(r.iban).slice(-4)}))});
        for(const r of recibos) if(r.secuencia === "FRST")
          await db.collection("dhs_bancos").doc(r.comunidadId).set({mandato:{ref:r.mandato, fecha:r.fechaMandato, usado:true}, modificado:{por:yo, en}}, {merge:true});
        try{ await db.collection("dhs_registro").add({por:yo, en, accion:"remesa " + id + " preparada: " + recibos.length + " recibos, " + eur(tot) + ", cobro " + fecha, coleccion:"dhs_remesas", docId:id}); }catch(e){}
        const blob = new Blob([texto], {type:"text/plain"}), a = document.createElement("a");
        a.href = URL.createObjectURL(blob); a.download = "REMESA_DHS_" + fecha.replace(/-/g, "") + "_" + recibos.length + "recibos.txt"; document.body.appendChild(a); a.click(); a.remove();
        m(`✔️ Fichero descargado (${recibos.length} recibos, ${eur(tot)}). Súbelo en Sabadell › Ficheros y fírmalo.`);
        setTimeout(() => vista(el, volver), 2500);
      }catch(e){ m("❌ No se ha podido preparar: " + (e.message || e.code || e)); q("#rmOk").disabled = false; }
    };
  }

  window.DHS_REM = {vista, generar, idAcreedor, _sepa: sepa};
})();
