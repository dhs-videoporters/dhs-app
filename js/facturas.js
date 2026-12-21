// DHS App — 🧾 Facturas propias (Ángel 9/12/2026): sustituyen a Contasimple desde el 1/1/2027.
// - Numeración correlativa sin huecos por serie y año: F-2027-0001 (facturas) y R-2027-0001 (rectificativas).
//   El número sale de dhs_contadores (solo puede subir de 1 en 1) dentro de una transacción: dos personas a la vez no repiten número.
// - Una factura emitida NO se cambia ni se borra (lo impiden también las reglas): solo se marca cobrada o se rectifica.
// - IVA 21 % por defecto (se respeta el de la línea si viene de un presupuesto con otro).
// - Fin de mes: «📦 Facturas del mes» = todos los PDF + libro de facturas emitidas en Excel (para la gestoría).
// - Verifactu: no obligatorio hasta octubre de 2028 (pymes); entonces habrá que adaptar esto o volver a un programa homologado.
// Datos de la empresa (y su IBAN) en dhs_bancos/_empresa (no en el código: el repositorio es público).
(function(){
  const esc = t => String(t ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const D = () => window.DHS;
  const r2 = x => Math.round((Number(x) || 0) * 100) / 100;
  const eur = n => (Number(n)||0).toLocaleString("es-ES", {style:"currency", currency:"EUR"});
  const num = s => { const t = String(s ?? "").trim().replace(/\s/g, ""); if(!t) return 0; return Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t) || 0; };
  const hoy = () => new Date().toLocaleDateString("sv-SE");
  const fch = s => s ? new Date(s + "T12:00").toLocaleDateString("es-ES") : "";
  const sinAc = s => (s||"").normalize("NFD").replace(/[̀-ͯ]/g,"").toLowerCase();
  const FORMAS = {tarjeta:"💳 Tarjeta (TPV)", transferencia:"🏦 Transferencia", domiciliado:"🔄 Recibo domiciliado", efectivo:"💶 Efectivo"};
  const FORMAS_PDF = {tarjeta:"Tarjeta", transferencia:"Transferencia bancaria", domiciliado:"Recibo domiciliado", efectivo:"Efectivo"};
  const COL = "dhs_facturas";

  // ---------- Cálculos ----------
  function totales(lineas){
    const porIva = {};
    let base = 0;
    (lineas || []).forEach(l => {
      const b = r2(num(l.cantidad) * num(l.precio) * (1 - num(l.descuento) / 100));
      base += b; const t = String(l.iva ?? 21); porIva[t] = r2((porIva[t] || 0) + b);
    });
    const ivas = Object.entries(porIva).map(([t, b]) => ({tipo:Number(t), base:r2(b), cuota:r2(b * Number(t) / 100)}));
    const cuota = r2(ivas.reduce((n, x) => n + x.cuota, 0));
    return {base:r2(base), ivas, cuota, total:r2(base + cuota)};
  }

  // ---------- Datos de la empresa ----------
  let EMP = null;
  async function empresa(forzar){
    if(EMP && !forzar) return EMP;
    try{ const d = await D().db.collection("dhs_bancos").doc("_empresa").get(); EMP = d.exists ? d.data() : {}; }catch(e){ EMP = {}; }
    return EMP;
  }

  // ---------- Librerías (solo cuando hacen falta) ----------
  const cargar = (src, glob) => new Promise((ok, ko) => { if(window[glob]) return ok(window[glob]); const s = document.createElement("script"); s.src = src; s.onload = () => ok(window[glob]); s.onerror = () => ko(new Error("No se ha podido cargar " + src.split("/").pop())); document.head.appendChild(s); });
  const jsPDF = async () => (await cargar("https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js", "jspdf")).jsPDF;
  const JSZip = () => cargar("https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js", "JSZip");
  let LOGO = null;
  async function logo(){
    if(LOGO !== null) return LOGO;
    try{ const src = document.querySelector(".marca img, img[alt='DHS Videoporters']").src.replace(/logo\.png.*$/, "icono-512.png");
      const b = await (await fetch(src)).blob();
      LOGO = await new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(b); }); }catch(e){ LOGO = ""; }
    return LOGO;
  }

  // ---------- PDF de una factura (diseño 9/12: banda azul con el logo, ficha del cliente, tabla y total destacados) ----------
  const AZUL = [30, 42, 69], AZUL2 = [47, 111, 214], GRIS = [244, 246, 249], GRIS_T = [107, 119, 133];
  async function pdf(f){
    const J = await jsPDF(), E = await empresa(), img = await logo();
    const doc = new J({unit:"mm", format:"a4"}), W = 210, H = 297, M = 16;
    const t = (x, y, s, o) => doc.text(String(s ?? ""), x, y, o || {});
    const n2 = x => (Number(x)||0).toLocaleString("es-ES", {minimumFractionDigits:2, maximumFractionDigits:2});
    const fuente = (st, tam, col) => { doc.setFont("helvetica", st); doc.setFontSize(tam); doc.setTextColor(...(col || [33, 37, 41])); };
    const rect = f.serie === "R", pres = f.tipo === "presupuesto";   // presupuestos propios (10/12/2026) usan el mismo diseño
    // Banda superior
    doc.setFillColor(...AZUL); doc.rect(0, 0, W, 44, "F");
    doc.setFillColor(...AZUL2); doc.rect(0, 44, W, 1.2, "F");
    if(img){ try{ doc.addImage(img, "PNG", M, 7, 30, 30); }catch(e){} }
    fuente("bold", 13, [255,255,255]); t(M + 36, 15, E.nombre || "");
    fuente("normal", 8.5, [210, 218, 230]);
    [ "NIF " + (E.nif || ""), E.direccion, [E.cp, E.poblacion].filter(Boolean).join(" ") + (E.provincia ? " (" + E.provincia + ")" : ""), [E.telefono, E.email].filter(Boolean).join("  ·  ")]
      .filter(x => x && x.trim() && x.trim() !== "NIF").forEach((s, i) => t(M + 36, 21 + i * 4.3, s));
    fuente("bold", rect ? 15 : 22, [255,255,255]); t(W - M, 17, pres ? "PRESUPUESTO" : rect ? "FACTURA RECTIFICATIVA" : "FACTURA", {align:"right"});
    fuente("normal", 9, [210, 218, 230]); t(W - M, 25, "Número", {align:"right"});
    fuente("bold", 12, [255,255,255]); t(W - M, 31, f.numero, {align:"right"});
    fuente("normal", 9, [210, 218, 230]); t(W - M, 38, "Fecha  " + fch(f.fecha), {align:"right"});
    // Cliente (ficha) y datos de pago
    let y = 54;
    const c = f.cliente || {};
    doc.setFillColor(...GRIS); doc.roundedRect(M, y, 104, 30, 2, 2, "F"); doc.setFillColor(...AZUL2); doc.rect(M, y, 1.4, 30, "F");
    fuente("bold", 7.5, GRIS_T); t(M + 5, y + 6, pres ? "PRESUPUESTO PARA" : "FACTURAR A");
    fuente("bold", 11); doc.text(doc.splitTextToSize(c.nombre || "", 94), M + 5, y + 12);
    fuente("normal", 9); if(c.nif || !pres) t(M + 5, y + 18, "NIF " + (c.nif || "")); else if(c.telefono) t(M + 5, y + 18, "Tel. " + c.telefono);
    doc.text(doc.splitTextToSize([c.direccion, [c.cp, c.poblacion].filter(Boolean).join(" ")].filter(Boolean).join(" · "), 94), M + 5, y + 23);
    const x2 = M + 110, w2 = W - M - x2;
    doc.setFillColor(...GRIS); doc.roundedRect(x2, y, w2, 30, 2, 2, "F");
    const meta = (pres ? [f.referencia ? ["Referencia", f.referencia] : null, ["Validez", f.validez || "30 días"]] : [["Forma de pago", FORMAS_PDF[f.forma] || ""], f.referencia ? ["Referencia", f.referencia] : null]).filter(Boolean);
    meta.forEach(([k, v], i) => { fuente("bold", 7.5, GRIS_T); t(x2 + 5, y + 7 + i * 11, k.toUpperCase()); fuente("normal", 10); t(x2 + 5, y + 12 + i * 11, doc.splitTextToSize(String(v), w2 - 9)[0]); });
    y += 38;
    if(rect && f.rectifica){
      doc.setFillColor(255, 243, 224); doc.roundedRect(M, y - 4, W - 2*M, 11, 2, 2, "F");
      fuente("normal", 8.5, [140, 70, 0]); doc.text(doc.splitTextToSize("Rectifica la factura " + f.rectifica.numero + " de " + fch(f.rectifica.fecha) + ". Motivo: " + (f.rectifica.motivo || ""), W - 2*M - 6), M + 3, y + 2.5); y += 13;
    }
    // Tabla de líneas
    const X = {c:M + 3, q:122, p:142, d:158, i:170, t:W - M - 3};
    const cab = () => { doc.setFillColor(...AZUL); doc.rect(M, y - 5, W - 2*M, 8, "F"); fuente("bold", 8.5, [255,255,255]);
      t(X.c, y, "CONCEPTO"); t(X.q, y, "CANT.", {align:"right"}); t(X.p, y, "PRECIO", {align:"right"}); t(X.d, y, "DTO.", {align:"right"}); t(X.i, y, "IVA", {align:"right"}); t(X.t, y, "IMPORTE", {align:"right"}); y += 8; };
    cab();
    f.lineas.forEach((l, k) => {
      fuente("normal", 9.5); const lin = doc.splitTextToSize(String(l.concepto || ""), 92), h = lin.length * 4.6 + 3.4;
      if(y + h > 236){ doc.addPage(); y = 22; cab(); fuente("normal", 9.5); }
      if(k % 2){ doc.setFillColor(...GRIS); doc.rect(M, y - 4.6, W - 2*M, h, "F"); }
      doc.text(lin, X.c, y);
      t(X.q, y, n2(l.cantidad).replace(/,00$/, ""), {align:"right"}); t(X.p, y, n2(l.precio), {align:"right"});
      t(X.d, y, num(l.descuento) ? n2(l.descuento).replace(/,00$/, "") + "%" : "", {align:"right"}); t(X.i, y, (l.iva ?? 21) + "%", {align:"right"});
      fuente("bold", 9.5); t(X.t, y, n2(num(l.cantidad) * num(l.precio) * (1 - num(l.descuento)/100)), {align:"right"});
      y += h;
    });
    doc.setDrawColor(...AZUL); doc.setLineWidth(0.4); doc.line(M, y - 2.5, W - M, y - 2.5);
    // Totales (derecha) y pago / notas (izquierda)
    y += 6; if(y > 230){ doc.addPage(); y = 25; }
    const T = f.totales, xt = 128, wT = W - M - xt; let ty = y;
    const fila = (a, b) => { fuente("normal", 9.5, GRIS_T); t(xt + 3, ty, a); fuente("normal", 10); t(W - M - 3, ty, b, {align:"right"}); ty += 6.5; };
    fila("Base imponible", n2(T.base) + " €");
    T.ivas.forEach(x => fila("IVA " + x.tipo + "%" + (T.ivas.length > 1 ? " (base " + n2(x.base) + ")" : ""), n2(x.cuota) + " €"));
    doc.setFillColor(...AZUL); doc.roundedRect(xt, ty - 4, wT, 11, 1.5, 1.5, "F");
    fuente("bold", 11, [255,255,255]); t(xt + 3, ty + 3.2, "TOTAL"); fuente("bold", 13, [255,255,255]); t(W - M - 3, ty + 3.4, n2(T.total) + " €", {align:"right"});
    let py = y - 4;
    if(pres){ /* sin datos de pago */ }
    else if(f.forma === "transferencia" && E.iban){
      doc.setDrawColor(...AZUL2); doc.setLineWidth(0.3); doc.roundedRect(M, py, 104, 19, 2, 2, "S");
      fuente("bold", 7.5, GRIS_T); t(M + 4, py + 5.5, "PAGO POR TRANSFERENCIA");
      fuente("bold", 10.5); t(M + 4, py + 11.5, grupos4(E.iban));
      fuente("normal", 8, GRIS_T); t(M + 4, py + 16, "Indicad el número de factura en el concepto."); py += 23;
    } else if(f.forma === "domiciliado"){
      fuente("normal", 9, GRIS_T); t(M, py + 4, "Se cargará en su cuenta" + (f.ibanCliente ? " acabada en " + String(f.ibanCliente).slice(-4) : "") + "."); py += 9;
    }
    if(f.notas){ fuente("normal", 9, [60, 66, 74]); const nl = doc.splitTextToSize(f.notas, 104); doc.text(nl, M, py + 4); }
    // Pie en todas las páginas
    const pags = doc.getNumberOfPages();
    for(let i = 1; i <= pags; i++){
      doc.setPage(i);
      doc.setDrawColor(220); doc.setLineWidth(0.2); doc.line(M, H - 16, W - M, H - 16);
      fuente("normal", 7.5, GRIS_T);
      const pie = [E.nombre, "NIF " + (E.nif || ""), [E.direccion, E.cp, E.poblacion].filter(Boolean).join(", "), E.registro].filter(Boolean).join("  ·  ");
      doc.text(doc.splitTextToSize(pie, W - 2*M - 20), M, H - 11);
      if(E.pie) doc.text(doc.splitTextToSize(E.pie, W - 2*M - 20), M, H - 7);
      t(W - M, H - 11, "Página " + i + " de " + pags, {align:"right"});
    }
    return doc.output("blob");
  }
  const nombrePdf = f => f.numero + " " + String((f.cliente||{}).nombre || "").replace(/[\\/:*?"<>|]/g, "").slice(0, 40) + ".pdf";
  async function descargar(f){ const a = document.createElement("a"); a.href = URL.createObjectURL(await pdf(f)); a.download = nombrePdf(f); document.body.appendChild(a); a.click(); a.remove(); }

  // ---------- Emitir (número correlativo dentro de una transacción) ----------
  // Numeración (Ángel 10/12/2026): las facturas siguen la serie de Contasimple sin saltos, con su mismo formato AAAA-NNNN.
  // La última de Contasimple en 2026 fue la 2026-0230, así que la app sigue con la 2026-0231. Desde 2027, 2027-0001.
  // (La F-2026-0001, emitida antes del cambio, queda como serie aparte.) Rectificativas: serie propia R-AAAA-NNNN.
  const BASE_FACT = {2026: 230};
  const numeroFact = (serie, anyo, n) => serie === "R" ? "R-" + anyo + "-" + String(n).padStart(4, "0") : anyo + "-" + String((BASE_FACT[anyo] || 0) + n).padStart(4, "0");
  async function emitir(datos){
    const {db, S} = D(), yo = S.usuario.email.toLowerCase();
    const anyo = datos.fecha.slice(0, 4), serie = datos.serie || "F", cId = (serie === "R" ? "fact-R-" : "fact-N-") + anyo;
    return db.runTransaction(async tx => {
      const cRef = db.collection("dhs_contadores").doc(cId), c = await tx.get(cRef);
      const n = c.exists ? c.data().valor + 1 : 1;
      // Correlativo también en fechas: no puede ir con fecha anterior a la de la factura anterior de la serie
      if(n > 1){ const prev = await tx.get(db.collection(COL).doc(numeroFact(serie, anyo, n - 1)));
        if(prev.exists && prev.data().fecha > datos.fecha) throw new Error("La factura anterior (" + prev.data().numero + ") tiene fecha " + fch(prev.data().fecha) + ": esta no puede ir con una fecha anterior."); }
      const numero = numeroFact(serie, anyo, n);
      const fRef = db.collection(COL).doc(numero);
      if((await tx.get(fRef)).exists) throw new Error("El número " + numero + " ya existe. Vuelve a intentarlo.");
      if(c.exists) tx.update(cRef, {valor:n}); else tx.set(cRef, {valor:1});
      const f = {...datos, serie, anyo, n, numero, totales:totales(datos.lineas), cobrada:!!datos.cobrada, cobradaEl:datos.cobrada ? datos.fecha : null,
        creado:{por:yo, en:firebase.firestore.FieldValue.serverTimestamp()}, modificado:{por:yo, en:firebase.firestore.FieldValue.serverTimestamp()}};
      tx.set(fRef, f);
      return f;
    });
  }

  // ---------- Editor de factura nueva (o rectificativa) ----------
  // pre: {cliente, lineas, forma, referencia, presupuestoId, trabajoId, comunidadId, cobrada, rectifica:{factura}}
  async function editor(el, pre, volver){
    pre = pre || {};
    const {db, S} = D(), C = await window.DHS_COM.datos(), E = await empresa();
    const rect = pre.rectifica || null;
    const nombres = {}; Object.entries(C.coms).forEach(([k,c]) => { let n = (c.nombre || k) + (c.poblacion ? " (" + c.poblacion + ")" : ""); while(nombres[n]) n += " ·"; nombres[n] = k; });
    let cli = pre.cliente || {nombre:"", nif:"", direccion:"", cp:"", poblacion:""}, comunidadId = pre.comunidadId || null;
    let lineas = (pre.lineas || []).map(l => ({concepto:l.concepto || "", cantidad:l.cantidad ?? 1, precio:l.precio ?? 0, descuento:l.descuento || 0, iva:l.iva ?? 21}));
    if(!lineas.length) lineas = [{concepto:"", cantidad:1, precio:0, descuento:0, iva:21}];
    let iban = null;
    const ibanDe = async k => { try{ const d = await db.collection("dhs_bancos").doc(k).get(); return d.exists && d.data().iban ? d.data().iban : null; }catch(e){ return null; } };
    if(comunidadId) iban = await ibanDe(comunidadId);
    let forma = pre.forma || (iban ? "domiciliado" : "transferencia");
    // Catálogo (Ángel 21/12/2026): al escribir el concepto salen los productos que coinciden y al elegir uno pone su precio e IVA
    let CAT = {}; try{ CAT = window.DHS_PRES && window.DHS_PRES.catalogo ? await window.DHS_PRES.catalogo() : {}; }catch(e){}
    const sinAc = x => String(x || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const CATL = Object.entries(CAT).filter(([k, p]) => p.activo !== false && p.nombre);
    const fila = (l, i) => `<tr data-i="${i}"><td style="position:relative"><input class="fl-c" value="${esc(l.concepto)}" placeholder="Concepto (escribe para buscar en el catálogo)" autocomplete="off"><div class="res-local oculto fl-res"></div></td>
      <td><input class="fl-q" inputmode="decimal" value="${esc(String(l.cantidad).replace(".", ","))}" style="width:60px"></td>
      <td><input class="fl-p" inputmode="decimal" value="${esc(String(l.precio).replace(".", ","))}" style="width:90px"></td>
      <td><input class="fl-d" inputmode="decimal" value="${esc(String(l.descuento || "").replace(".", ","))}" style="width:50px" placeholder="0"></td>
      <td><select class="fl-i">${[21,10,4,0].map(t => `<option ${Number(l.iva) === t ? "selected" : ""}>${t}</option>`).join("")}</select></td>
      <td class="fl-t"></td><td><button type="button" class="vac-borrar fl-x" title="Quitar">✕</button></td></tr>`;
    el.innerHTML = `<div class="panel">
      <div class="cab-lista"><h2>${rect ? "↩️ Rectificar " + esc(rect.numero) : "🧾 Nueva factura"}</h2><button class="btn sec" id="fvVolver">‹ Volver</button></div>
      ${!E.nombre || !E.nif ? `<p class="aviso-cal">Faltan los datos de la empresa (nombre, NIF, dirección, IBAN): ponlos en Facturas › ⚙️ Datos de la empresa antes de emitir.</p>` : ""}
      ${rect ? `<p class="aviso-cal">Una factura emitida no se cambia: se hace esta rectificativa (serie R) que la corrige. Por defecto anula la original entera (importes en negativo); si solo corriges una parte, deja solo la diferencia.</p>
        <label class="campo"><span>Motivo de la rectificación *</span><input id="fvMotivo" placeholder="Ej.: error en el importe, devolución…"></label>` : ""}
      <div class="rejilla" style="margin-top:8px">
        <div class="bloque"><h3>Cliente</h3>
          ${rect ? "" : `<input id="fvBus" list="dlFv" placeholder="Buscar comunidad o cliente… (o rellena abajo si es particular)" style="width:100%"><datalist id="dlFv">${Object.keys(nombres).map(n => `<option value="${esc(n)}">`).join("")}</datalist>`}
          <label class="campo"><span>Nombre / razón social *</span><input id="fvNom" value="${esc(cli.nombre)}"></label>
          <label class="campo"><span>NIF / DNI *</span><input id="fvNif" value="${esc(cli.nif)}"></label>
          <label class="campo"><span>Dirección *</span><input id="fvDir" value="${esc(cli.direccion)}"></label>
          <label class="campo"><span>CP</span><input id="fvCp" value="${esc(cli.cp || "")}" style="width:90px"></label>
          <label class="campo"><span>Población *</span><input id="fvPob" value="${esc(cli.poblacion)}"></label></div>
        <div class="bloque"><h3>Factura</h3>
          <label class="campo"><span>Fecha</span><input type="date" id="fvFecha" value="${hoy()}"></label>
          <label class="campo"><span>Forma de pago</span><select id="fvForma">${Object.entries(FORMAS).map(([k,n]) => `<option value="${k}" ${k === forma ? "selected" : ""}>${n}</option>`).join("")}</select></label>
          <p class="vacio" id="fvIban"></p>
          <label class="chk"><input type="checkbox" id="fvCobrada" ${pre.cobrada ? "checked" : ""}> Ya está cobrada</label>
          <label class="campo"><span>Referencia (sale en la factura)</span><input id="fvRef" value="${esc(pre.referencia || "")}" placeholder="Ej.: Presupuesto P-2026-0405"></label>
          <label class="campo"><span>Notas (salen en la factura)</span><textarea id="fvNotas" rows="2">${esc(pre.notas || "")}</textarea></label></div>
      </div>
      <h3 style="margin-top:12px">Líneas</h3>
      <div style="overflow-x:auto"><table class="tabla-fi fv-lin"><thead><tr><th>Concepto</th><th>Cant.</th><th>Precio €</th><th>Dto. %</th><th>IVA %</th><th>Importe</th><th></th></tr></thead><tbody id="fvLin">${lineas.map(fila).join("")}</tbody></table></div>
      <p><button type="button" class="btn sec" id="fvMas">+ Línea</button></p>
      <p id="fvTot" style="text-align:right;font-size:16px"></p>
      <p><button class="btn" id="fvEmitir">${rect ? "Emitir rectificativa" : "Emitir factura"}</button> <span class="vacio" id="fvMsg"></span></p></div>`;
    const q = s => el.querySelector(s), m = x => q("#fvMsg").textContent = x;
    q("#fvVolver").onclick = volver;
    const leer = () => { lineas = [...el.querySelectorAll("#fvLin tr")].map(tr => ({concepto:tr.querySelector(".fl-c").value.trim(), cantidad:num(tr.querySelector(".fl-q").value), precio:num(tr.querySelector(".fl-p").value), descuento:num(tr.querySelector(".fl-d").value), iva:Number(tr.querySelector(".fl-i").value)})); };
    const recalc = () => { leer(); el.querySelectorAll("#fvLin tr").forEach((tr, i) => { const l = lineas[i]; tr.querySelector(".fl-t").textContent = eur(l.cantidad * l.precio * (1 - l.descuento/100)); });
      const T = totales(lineas); q("#fvTot").innerHTML = `Base ${eur(T.base)} · ${T.ivas.map(x => "IVA " + x.tipo + "% " + eur(x.cuota)).join(" · ")} · <b>Total ${eur(T.total)}</b>`; };
    const enlazar = () => { el.querySelectorAll("#fvLin input, #fvLin select").forEach(i => i.oninput = i.onchange = recalc);
      el.querySelectorAll(".fl-x").forEach(b => b.onclick = () => { b.closest("tr").remove(); recalc(); });
      el.querySelectorAll("#fvLin .fl-c").forEach(inp => {
        const tr = inp.closest("tr"), res = tr.querySelector(".fl-res");
        inp.oninput = () => { recalc();
          const qq = sinAc(inp.value.trim()); if(qq.length < 2 || !CATL.length){ res.classList.add("oculto"); return; }
          const L = CATL.filter(([k, p]) => sinAc(p.nombre + " " + (p.descripcion || "")).includes(qq)).slice(0, 12);
          if(!L.length){ res.classList.add("oculto"); return; }
          res.innerHTML = L.map(([k, p]) => `<div class="r-item" data-k="${esc(k)}"><b>${esc(p.nombre)}</b><span>${eur(p.precio)}${p.grupo ? " · " + esc(p.grupo) : ""}</span></div>`).join("");
          // flotando sobre la página (dentro de la tabla con scroll quedaría recortada)
          const rc = inp.getBoundingClientRect();
          Object.assign(res.style, {position:"fixed", left:rc.left + "px", top:(rc.bottom + 2) + "px", width:Math.max(rc.width, 340) + "px", zIndex:1000, marginTop:"0"});
          res.classList.remove("oculto");
          res.querySelectorAll(".r-item").forEach(d => d.onmousedown = e => { e.preventDefault(); const p = CAT[d.dataset.k];
            inp.value = p.nombre; tr.querySelector(".fl-p").value = String(p.precio ?? 0).replace(".", ",");
            const iv = [21, 10, 4, 0].includes(Number(p.iva)) ? Number(p.iva) : 21; tr.querySelector(".fl-i").value = String(iv);
            res.classList.add("oculto"); recalc(); tr.querySelector(".fl-q").focus(); });
        };
        inp.onblur = () => setTimeout(() => res.classList.add("oculto"), 150);
      }); };
    q("#fvMas").onclick = () => { leer(); lineas.push({concepto:"", cantidad:1, precio:0, descuento:0, iva:21}); q("#fvLin").innerHTML = lineas.map(fila).join(""); enlazar(); recalc(); };
    const pintaIban = () => { const fo = q("#fvForma").value;
      q("#fvIban").textContent = fo === "domiciliado" ? (iban ? "Se cargará en la cuenta del cliente …" + iban.slice(-4) : "⚠️ Este cliente no tiene cuenta guardada: ponla en su ficha o elige otra forma de pago.")
        : fo === "transferencia" ? (E.iban ? "En la factura sale vuestro IBAN para que os transfieran." : "⚠️ Falta vuestro IBAN en Datos de la empresa.") : ""; };
    q("#fvForma").onchange = pintaIban;
    if(q("#fvBus")) q("#fvBus").onchange = async e => { const k = nombres[e.target.value]; if(!k) return; const c = C.coms[k]; comunidadId = k;
      q("#fvNom").value = c.razonSocial || c.nombre || ""; q("#fvNif").value = c.nif || ""; q("#fvDir").value = c.direccion || c.nombre || ""; q("#fvCp").value = c.cp || ""; q("#fvPob").value = c.poblacion || "";
      iban = await ibanDe(k); if(iban) q("#fvForma").value = "domiciliado"; pintaIban(); };
    enlazar(); recalc(); pintaIban();
    q("#fvEmitir").onclick = async () => {
      recalc();
      const cliente = {nombre:q("#fvNom").value.trim(), nif:q("#fvNif").value.trim().toUpperCase(), direccion:q("#fvDir").value.trim(), cp:q("#fvCp").value.trim(), poblacion:q("#fvPob").value.trim()};
      if(!E.nombre || !E.nif) return m("Faltan los datos de la empresa.");
      if(!cliente.nombre || !cliente.nif || !cliente.direccion || !cliente.poblacion) return m("Faltan datos del cliente (nombre, NIF, dirección y población son obligatorios en una factura).");
      const L = lineas.filter(l => l.concepto && l.cantidad);
      if(!L.length) return m("Pon al menos una línea.");
      const fo = q("#fvForma").value; if(fo === "domiciliado" && !iban) return m("Para domiciliar hace falta la cuenta del cliente.");
      const motivo = rect ? q("#fvMotivo").value.trim() : ""; if(rect && !motivo) return m("Escribe el motivo de la rectificación.");
      const fecha = q("#fvFecha").value || hoy(), T = totales(L);
      if(!await DHS_PREGUNTA(`Se va a emitir la ${rect ? "rectificativa" : "factura"} de ${eur(T.total)} a ${cliente.nombre} con fecha ${fch(fecha)}. Una vez emitida no se puede cambiar ni borrar (solo rectificar). ¿Seguir?`, "Emitir", "Revisar")) return;
      q("#fvEmitir").disabled = true; m("Emitiendo…");
      try{
        const f = await emitir({serie:rect ? "R" : "F", fecha, cliente, comunidadId, lineas:L, forma:fo, ibanCliente:fo === "domiciliado" ? iban : null,
          cobrada:q("#fvCobrada").checked, referencia:q("#fvRef").value.trim(), notas:q("#fvNotas").value.trim(),
          presupuestoId:pre.presupuestoId || null, trabajoId:pre.trabajoId || null,
          rectifica:rect ? {numero:rect.numero, fecha:rect.fecha, motivo} : null});
        await db.collection("dhs_registro").add({por:S.usuario.email.toLowerCase(), en:firebase.firestore.FieldValue.serverTimestamp(), accion:"factura emitida " + f.numero + " (" + eur(f.totales.total) + ")", coleccion:COL, docId:f.numero, nombre:cliente.nombre});
        if(pre.alEmitir) try{ await pre.alEmitir(f); }catch(e){}
        m("✔️ Emitida " + f.numero + ". Descargando el PDF…"); await descargar(f); volver();
      }catch(e){ m("No se ha podido emitir: " + (e.message || e.code || e)); q("#fvEmitir").disabled = false; }
    };
  }

  // ---------- Datos de la empresa (para el PDF) ----------
  // El IBAN se guarda junto (para validarlo y compararlo) pero se enseña siempre en grupos de 4: ES65 0081 0014 …
  const grupos4 = s => String(s || "").replace(/\s/g, "").toUpperCase().replace(/(.{4})/g, "$1 ").trim();
  async function datosEmpresa(el, volver){
    const {db, S} = D(), E = await empresa(true);
    const campos = [["nombre","Razón social *"],["nif","NIF *"],["direccion","Dirección *"],["cp","CP"],["poblacion","Población *"],["provincia","Provincia"],["telefono","Teléfono"],["email","Correo"],["iban","IBAN (sale en las facturas por transferencia)"],["registro","Datos registrales (Registro Mercantil…), opcional"],["pie","Texto al pie (opcional)"]];
    el.innerHTML = `<div class="panel"><div class="cab-lista"><h2>⚙️ Datos de la empresa</h2><button class="btn sec" id="deVolver">‹ Volver</button></div>
      <p class="vacio">Salen en todas las facturas. Se guardan en la base de datos (no en el programa).</p>
      ${campos.map(([k,n]) => `<label class="campo"><span>${esc(n)}</span><input data-k="${k}" value="${esc(k === "iban" ? grupos4(E[k]) : (E[k] || ""))}"></label>`).join("")}
      <p><button class="btn" id="deOk">Guardar</button> <span class="vacio" id="deMsg"></span></p></div>`;
    el.querySelector("#deVolver").onclick = volver;
    const ib = el.querySelector('[data-k="iban"]'); ib.onblur = () => ib.value = grupos4(ib.value);
    el.querySelector("#deOk").onclick = async () => {
      const d = {}; el.querySelectorAll("[data-k]").forEach(i => d[i.dataset.k] = i.value.trim());
      d.iban = d.iban.replace(/\s/g, "").toUpperCase();
      if(d.iban && window.DHS_BANCO && !window.DHS_BANCO.valido(d.iban)) return el.querySelector("#deMsg").textContent = "Ese IBAN no es válido.";
      try{ await db.collection("dhs_bancos").doc("_empresa").set({...d, modificado:{por:S.usuario.email.toLowerCase(), en:firebase.firestore.FieldValue.serverTimestamp()}}); EMP = null; volver(); }
      catch(e){ el.querySelector("#deMsg").textContent = "No se ha podido guardar (" + (e.code||e) + ")."; }
    };
  }

  // ---------- Lista: facturas del mes ----------
  let mesSel = hoy().slice(0, 7), filtro = "";
  async function vista(el){
    const {db, S} = D(), edita = S.puede("cobros","editar");
    el.innerHTML = `<div class="panel"><p class="vacio">Cargando facturas…</p></div>`;
    const L = [];
    try{ (await db.collection(COL).where("fecha", ">=", mesSel + "-01").where("fecha", "<=", mesSel + "-31").get()).forEach(d => L.push(d.data())); }
    catch(e){ el.innerHTML = `<div class="panel"><h2>🧾 Facturas</h2><p>No se pueden leer las facturas (${esc(e.code||e)}).${e.code === "permission-denied" ? " Falta publicar las reglas de Firestore para «dhs_facturas»." : ""}</p></div>`; return; }
    L.sort((a,b) => (a.serie + a.numero).localeCompare(b.serie + b.numero));
    const V = L.filter(f => !filtro || sinAc([f.numero, f.cliente && f.cliente.nombre, f.cliente && f.cliente.nif, f.referencia].join(" ")).includes(sinAc(filtro)));
    const sum = k => r2(L.reduce((n,f) => n + (f.totales[k] || 0), 0));
    const pend = r2(L.filter(f => !f.cobrada).reduce((n,f) => n + f.totales.total, 0));
    const meses = []; for(let i = 0; i < 18; i++){ const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i); meses.push(d.toLocaleDateString("sv-SE").slice(0,7)); }
    if(!meses.includes(mesSel)) meses.unshift(mesSel);
    el.innerHTML = `<div class="panel">
      <div class="cab-lista"><h2>🧾 Facturas</h2><span>${edita ? `<button class="btn" id="fvNueva">+ Nueva factura</button> ` : ""}<button class="btn sec" id="fvMes">📦 Facturas del mes</button> ${edita && window.DHS_REM ? `<button class="btn sec" id="fvRem">🏦 Remesa de recibos</button> ` : ""}${edita ? `<button class="btn sec" id="fvEmp">⚙️ Datos de la empresa</button>` : ""}</span></div>
      <div class="fi-barra" style="margin:8px 0"><select id="fvSelMes">${meses.map(x => `<option value="${x}" ${x === mesSel ? "selected" : ""}>${new Date(x + "-15").toLocaleDateString("es-ES", {month:"long", year:"numeric"})}</option>`).join("")}</select>
        <input id="fvQ" placeholder="Buscar número, cliente, NIF…" value="${esc(filtro)}" style="flex:1;min-width:180px"></div>
      <p><b>${L.length}</b> factura${L.length === 1 ? "" : "s"} · base ${eur(sum("base"))} · IVA ${eur(sum("cuota"))} · <b>total ${eur(sum("total"))}</b>${pend ? ` · <span class="tag aviso">sin cobrar ${eur(pend)}</span>` : ""}</p>
      <div class="lista">${V.map(f => `<div class="fila fila-fact ${f.serie === "R" ? "rect" : ""}" data-n="${esc(f.numero)}">
        <div class="f-nombre">${esc(f.numero)} · ${esc(f.cliente && f.cliente.nombre)} <span class="vacio">· ${esc(fch(f.fecha))} · ${esc((FORMAS[f.forma]||"").replace(/^\S+ /, ""))}</span></div>
        <div class="f-sub">${f.rectifica ? "↩️ Rectifica " + esc(f.rectifica.numero) + " · " + esc(f.rectifica.motivo) + " · " : ""}${f.referencia ? esc(f.referencia) + " · " : ""}${esc((f.lineas||[]).map(l => l.concepto).join(", ").slice(0, 100))}</div>
        <div class="f-tags"><span class="pdf-bots"><button class="btn sec mini-btn fvPdf" title="Descargar PDF">⬇️ PDF</button>${edita && f.serie === "F" ? `<button class="btn sec mini-btn fvRect" title="Rectificar">↩️</button>` : ""}</span>
          <b>${eur(f.totales.total)}</b> ${f.cobrada ? `<span class="tag est-p-aceptado">✅ Cobrada${f.cobradaEl ? " " + esc(fch(f.cobradaEl)) : ""}</span>` : (edita ? `<button class="btn sec mini-btn fvCob">Marcar cobrada</button>` : `<span class="tag est-p-pendiente">⏳ Sin cobrar</span>`)}</div></div>`).join("") || `<p class="vacio">No hay facturas en este mes.</p>`}</div>
      <p class="vacio" id="fvMsgL"></p></div>`;
    const q = s => el.querySelector(s), m = x => q("#fvMsgL").textContent = x, de = b => L.find(f => f.numero === b.closest(".fila-fact").dataset.n);
    q("#fvSelMes").onchange = e => { mesSel = e.target.value; vista(el); };
    q("#fvQ").onchange = e => { filtro = e.target.value; vista(el); };
    if(q("#fvNueva")) q("#fvNueva").onclick = () => editor(el, {}, () => vista(el));
    if(q("#fvEmp")) q("#fvEmp").onclick = () => datosEmpresa(el, () => vista(el));
    if(q("#fvRem")) q("#fvRem").onclick = () => window.DHS_REM.vista(el, () => vista(el));
    el.querySelectorAll(".fvPdf").forEach(b => b.onclick = async () => { b.disabled = true; try{ await descargar(de(b)); }catch(e){ m("No se ha podido hacer el PDF: " + (e.message||e)); } b.disabled = false; });
    el.querySelectorAll(".fvRect").forEach(b => b.onclick = () => { const f = de(b);
      editor(el, {rectifica:f, cliente:f.cliente, comunidadId:f.comunidadId, forma:f.forma, referencia:"Rectifica la factura " + f.numero,
        lineas:f.lineas.map(l => ({...l, cantidad:-num(l.cantidad)}))}, () => vista(el)); });
    el.querySelectorAll(".fvCob").forEach(b => b.onclick = async () => { const f = de(b);
      if(!await DHS_PREGUNTA("¿Marcar " + f.numero + " (" + eur(f.totales.total) + ") como cobrada hoy?", "Sí, cobrada", "No")) return;
      try{ await db.collection(COL).doc(f.numero).update({cobrada:true, cobradaEl:hoy(), modificado:{por:S.usuario.email.toLowerCase(), en:firebase.firestore.FieldValue.serverTimestamp()}}); vista(el); }
      catch(e){ m("No se ha podido guardar (" + (e.code||e) + ")."); } });
    // Fin de mes: ZIP con todos los PDF + libro de facturas emitidas (Excel)
    q("#fvMes").onclick = async () => {
      if(!L.length) return m("No hay facturas en este mes.");
      q("#fvMes").disabled = true;
      try{
        const Z = new (await JSZip())();
        for(let i = 0; i < L.length; i++){ m("Preparando " + (i+1) + " de " + L.length + "…"); Z.file(nombrePdf(L[i]), await pdf(L[i])); }
        const X = await new Promise((ok, ko) => { if(window.XLSX) return ok(window.XLSX); const s = document.createElement("script"); s.src = "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js"; s.onload = () => ok(window.XLSX); s.onerror = ko; document.head.appendChild(s); });
        const filas = L.map(f => ({"Número":f.numero, "Fecha":fch(f.fecha), "Tipo":f.serie === "R" ? "Rectificativa" : "Factura", "Rectifica a":f.rectifica ? f.rectifica.numero : "",
          "Cliente":f.cliente.nombre, "NIF":f.cliente.nif, "Dirección":[f.cliente.direccion, f.cliente.cp, f.cliente.poblacion].filter(Boolean).join(", "),
          "Base imponible":f.totales.base, "Tipo IVA":f.totales.ivas.map(x => x.tipo + "%").join(" / "), "Cuota IVA":f.totales.cuota, "Total":f.totales.total,
          "Forma de pago":FORMAS_PDF[f.forma] || "", "Cobrada":f.cobrada ? "Sí" : "No"}));
        filas.push({"Número":"TOTAL", "Base imponible":sum("base"), "Cuota IVA":sum("cuota"), "Total":sum("total")});
        const ws = X.utils.json_to_sheet(filas), wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, "Facturas emitidas");
        Z.file("Libro facturas emitidas " + mesSel + ".xlsx", X.write(wb, {bookType:"xlsx", type:"array"}));
        const a = document.createElement("a"); a.href = URL.createObjectURL(await Z.generateAsync({type:"blob"})); a.download = "DHS facturas " + mesSel + ".zip"; document.body.appendChild(a); a.click(); a.remove();
        m("✔️ Descargado: " + L.length + " PDF y el libro en Excel. Envíaselo a la gestoría.");
      }catch(e){ m("No se ha podido preparar: " + (e.message||e)); }
      q("#fvMes").disabled = false;
    };
  }

  window.DHS_FACT = {vista, editor, totales, pdf, descargar, _numeroFact: numeroFact};
})();
