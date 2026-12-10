// Conciliación bancaria (Ángel 09/12/2026). La hace la app sola en cuanto están subidos el extracto y las remesas.
// Lee de «DHS Banco/AAAA-MM» (por el puente): el extracto (Norma 43 o Excel) y las remesas SEPA (Cuaderno 19-14, .txt o ZIP),
// y las facturas (las nuestras, dhs_facturas, y hasta el 10/04/2027 también las de Contasimple). Cruza: remesa ↔ abono en el banco, recibo ↔ factura, devoluciones, dobles cargos,
// otros ingresos ↔ factura y facturas pendientes. Enseña el resultado, lo guarda en Excel en el mismo Drive y avisa por correo.
// Solo lee: no toca el banco, ni Contasimple, ni los cobros.
(function(){
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const eur = n => (Number(n) || 0).toLocaleString("es-ES", {minimumFractionDigits:2, maximumFractionDigits:2}) + " €";
  const fd = d => d ? d.toLocaleDateString("es-ES", {day:"2-digit", month:"2-digit", year:"numeric"}) : "";
  const cargar = (src, glob) => new Promise((ok, ko) => { if(window[glob]) return ok(window[glob]); const s = document.createElement("script"); s.src = src; s.onload = () => ok(window[glob]); s.onerror = () => ko(new Error("No se ha podido cargar " + src.split("/").pop())); document.head.appendChild(s); });
  const JSZip = () => cargar("https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js", "JSZip");
  const XLSX = () => cargar("https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js", "XLSX");

  const f = (l, a, b) => l.slice(a - 1, b).trim();
  const D8 = s => new Date(+s.slice(0,4), +s.slice(4,6) - 1, +s.slice(6,8));
  const D6 = s => new Date(2000 + +s.slice(0,2), +s.slice(2,4) - 1, +s.slice(4,6));
  const dias = (a, b) => Math.round((a - b) / 86400000);
  const limpio = s => s.replace(/�/g, "Ñ");
  function texto(bytes){ try{ return new TextDecoder("utf-8", {fatal:true}).decode(bytes); }catch(e){ return new TextDecoder("latin1").decode(bytes); } }

  // ---------- SEPA 19-14 ----------
  function leerN19(txt, nombre){
    const L = txt.split(/\r?\n/).filter(l => l.trim());
    if(!L.length || !L[0].startsWith("0119143")) return null;
    const ref = (nombre.match(/(\d{10})\D*$/) || [, nombre])[1];
    const rem = {ref, enviada:null, grupos:[], total:0, n:0}, recs = []; let fecha = null;
    for(const l of L){
      const t = l.slice(0, 2);
      if(t === "01" && /^\d{8}/.test(f(l, 116, 123))) rem.enviada = D8(f(l, 116, 123));
      else if(t === "02") fecha = D8(f(l, 46, 53));
      else if(t === "03"){
        const r = f(l, 11, 45);
        recs.push({remesa:ref, cobro:fecha, ref:r, escrita: r.length > 10 && /^\d{10}$/.test(r.slice(-10)) ? r.slice(0, -10) : r,
          mandato:limpio(f(l, 46, 80)), tipo:f(l, 81, 84), importe:+f(l, 89, 99) / 100, deudor:limpio(f(l, 119, 188)), concepto:limpio(f(l, 442, 581))});
      }
      else if(t === "04") rem.grupos.push({cobro:D8(f(l, 38, 45)), total:+f(l, 46, 62) / 100, n:+f(l, 63, 70)});
      else if(t === "99"){ rem.total = +f(l, 3, 19) / 100; rem.n = +f(l, 20, 27); }
    }
    return {rem, recs};
  }

  // ---------- Norma 43 ----------
  const COMUNES = {"01":"Talones/reintegros","02":"Ingresos","03":"Recibos domiciliados","04":"Transferencias","05":"Préstamos","06":"Remesas de efectos","11":"Cajeros","12":"Tarjetas","14":"Devoluciones e impagados","15":"Nóminas/Seg. Social","17":"Intereses/comisiones","99":"Varios"};
  function leerN43(txt){
    const movs = [];
    for(const l of txt.split(/\r?\n/)){
      const t = l.slice(0, 2);
      if(t === "22"){
        const imp = +f(l, 29, 42) / 100 * (f(l, 28, 28) === "1" ? -1 : 1);
        movs.push({fecha:D6(f(l, 11, 16)), comun:f(l, 23, 24), importe:imp, texto:f(l, 65, 80), doc:f(l, 43, 52)});
      } else if(t === "23" && movs.length) movs[movs.length - 1].texto += " " + limpio(f(l, 5, 42)) + " " + limpio(f(l, 43, 80));
    }
    movs.forEach(m => { m.texto = m.texto.replace(/\s+/g, " ").trim(); m.tipo = COMUNES[m.comun] || m.comun; });
    return movs;
  }
  // Excel de movimientos (si no hay Norma 43): busca columnas de fecha, concepto e importe (o cargo/abono)
  async function leerExcelMovs(buf){
    const X = await XLSX(), wb = X.read(buf, {type:"array", cellDates:true});
    const filas = X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], {header:1, defval:"", raw:true});
    const k = s => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    const iCab = filas.findIndex(r => r.some(c => /fecha/.test(k(c))) && r.some(c => /importe|cargo|abono|haber|debe/.test(k(c))));
    if(iCab < 0) return [];
    const cab = filas[iCab].map(k), col = re => cab.findIndex(c => re.test(c));
    const cF = col(/^f.*(operacion|fecha)/) >= 0 ? col(/^f.*(operacion|fecha)/) : col(/fecha/), cC = col(/concepto|descrip|movimiento/), cI = col(/^importe/), cD = col(/cargo|debe/), cH = col(/abono|haber/);
    const num = v => typeof v === "number" ? v : Number(String(v).replace(/\./g, "").replace(",", ".").replace(/[^\d.-]/g, "")) || 0;
    const fec = v => v instanceof Date ? v : (m => m ? new Date(+(m[3].length === 2 ? "20" + m[3] : m[3]), m[2] - 1, +m[1]) : null)(String(v).match(/(\d{1,2})[\/-](\d{1,2})[\/-](\d{2,4})/));
    return filas.slice(iCab + 1).map(r => ({fecha:fec(r[cF]), texto:String(r[cC] ?? ""), importe: cI >= 0 ? num(r[cI]) : num(r[cH]) - Math.abs(num(r[cD])), comun:"", doc:""}))
      .filter(m => m.fecha && m.importe).map(m => ({...m, comun: /devol|impag|rechaz/i.test(m.texto) && m.importe < 0 ? "14" : "", tipo: /transf/i.test(m.texto) ? "Transferencias" : /remesa|adeudo|recibo/i.test(m.texto) ? "Recibos/remesas" : /tpv|tarjeta/i.test(m.texto) ? "Tarjetas/TPV" : ""}));
  }

  // ---------- Facturas ----------
  function clave(s){ const m = String(s || "").trim().replace(/^[A-Za-z]+-?/, "").match(/^(20)?(\d{2})[-/ ]?0*(\d{1,4})$/); return m ? m[2] + "-" + (+m[3]) : null; }
  const sinPrefijo = s => String(s || "").toUpperCase().replace(/CDAD|PROP|C\.?P\.?\b|COMUNIDAD|PROPIETARIOS/g, "").replace(/[^A-Z0-9]/g, "");

  // ---------- Conciliar ----------
  function conciliar(mes, rems, recs, movs, facturas){
    const [y, mo, mitad] = mes.split("-"), fin = mitad === "A" ? new Date(+y, +mo - 1, 14) : new Date(+y, +mo, 0), av = [];   // "AAAA-MM-A" = 1-14 · "-B" o sin letra = hasta fin de mes
    const aviso = (tipo, quien, importe, que, grave) => av.push({tipo, quien, importe, que, grave: !!grave});
    if(!movs.length) aviso("Extracto", "", null, "No se ha podido leer el extracto: sin él no se ven abonos ni devoluciones.", true);
    if(!facturas.length) aviso("Facturas", "", null, "No hay facturas para cruzar.", true);
    rems.forEach(r => { const s = Math.round(recs.filter(x => x.remesa === r.ref).reduce((a, x) => a + x.importe, 0) * 100) / 100;
      if(Math.abs(s - r.total) > 0.005) aviso("Remesa", r.ref, s, `La suma de recibos no es el total del fichero (${eur(r.total)})`, true); });
    const usados = new Set(), grupos = [];
    rems.forEach(r => r.grupos.forEach(g => {
      const i = movs.findIndex((m, i) => !usados.has(i) && m.importe > 0 && Math.abs(m.importe - g.total) < 0.005 && dias(m.fecha, g.cobro) >= -3 && dias(m.fecha, g.cobro) <= 7);
      if(i >= 0) usados.add(i);
      grupos.push({...g, remesa:r.ref, enviada:r.enviada, abono: i >= 0 ? movs[i] : null});
      if(movs.length && i < 0 && g.cobro <= fin) aviso("Remesa", "Remesa del " + fd(g.cobro), g.total, "No aparece el abono en el extracto del banco", true);
    }));
    const devs = [];
    movs.forEach((m, i) => {
      if(m.importe >= 0 || !(m.comun === "14" || /DEVOL|IMPAGAD|RECHAZ/i.test(m.texto))) return;
      usados.add(i);
      const c = recs.filter(x => Math.abs(x.importe + m.importe) < 0.005), T = m.texto.toUpperCase();
      const x = c.find(x => x.deudor.toUpperCase().split(/\s+/).some(w => w.length > 3 && T.includes(w))) || c[0] || null;
      if(x) x.devuelto = m.fecha;
      devs.push({mov:m, recibo:x});
      aviso("Devolución", x ? x.deudor : m.texto, -m.importe, `Recibo DEVUELTO el ${fd(m.fecha)}: hay que reclamarlo` + (x ? "" : " (no se sabe de qué recibo: mirar el texto)"), true);
    });
    const porClave = {}; facturas.forEach(F => { const k = clave(F.numero); if(k) (porClave[k] = porClave[k] || []).push(F); });
    if(facturas.length) recs.forEach(r => {
      const cand = porClave[clave(r.escrita)] || [], ok = cand.find(F => Math.abs((F.total || 0) - r.importe) < 0.01);
      if(ok){ r.factura = ok; r.cruce = "OK"; return; }
      if(cand.length){ r.factura = cand[0]; r.cruce = "Importe distinto: la factura es de " + eur(cand[0].total); }
      else {
        const mism = facturas.filter(F => Math.abs((F.total || 0) - r.importe) < 0.01), nom = sinPrefijo(r.deudor).slice(0, 8);
        const fino = mism.filter(F => nom.length > 3 && sinPrefijo(F.cliente).includes(nom));
        if(fino.length === 1){ r.factura = fino[0]; r.cruce = "Encontrada por importe y comunidad (el nº escrito en el recibo está mal)"; }
        else if(mism.length === 1){ r.factura = mism[0]; r.cruce = "Probable, solo por importe: COMPROBAR"; }
        else { r.factura = null; r.cruce = "SIN FACTURA ENCONTRADA"; }
      }
      aviso("Recibo", r.deudor, r.importe, `${r.cruce} (nº escrito «${r.escrita}», cobro ${fd(r.cobro)})`, r.cruce.startsWith("SIN") || r.cruce.startsWith("Importe"));
    });
    const g = {}, vistos = new Set();
    recs.forEach(x => { if(x.factura) (g["f" + x.factura.numero] = g["f" + x.factura.numero] || []).push(x); (g["c" + x.deudor + x.importe] = g["c" + x.deudor + x.importe] || []).push(x); });
    Object.entries(g).forEach(([k, L]) => { const id = L.map(x => recs.indexOf(x)).sort().join(",");
      if(L.length > 1 && !vistos.has(id) && !L.slice(0, -1).every(x => x.devuelto)){ vistos.add(id);
        aviso("Doble cargo", L[0].deudor, L[0].importe, (k[0] === "f" ? "Misma factura " + L[0].factura.numero : "Mismo importe y comunidad") + " cobrada " + L.length + " veces: " + L.map(x => fd(x.cobro)).join(", "), true); } });
    const otros = movs.map((m, i) => ({m, i})).filter(({m, i}) => !usados.has(i) && m.importe > 0).map(({m}) => {
      const c = facturas.filter(F => Math.abs((F.total || 0) - m.importe) < 0.01);
      return {mov:m, factura: c.length === 1 ? c[0] : null, nota: c.length === 1 ? "Una factura con ese importe" : c.length ? c.length + " facturas con ese importe" : "Sin factura con ese importe"};
    });
    const hoy = new Date();
    const pend = facturas.filter(F => (F.pendiente || 0) > 0.01 && !F.rectificativa).map(F => ({...F, dias: F.fecha ? dias(hoy, new Date(F.fecha)) : null})).sort((a, b) => (a.fecha || "").localeCompare(b.fecha || ""));
    pend.filter(F => F.dias > 60).forEach(F => aviso("Pendiente", F.cliente, F.pendiente, `Factura ${F.numero} sin cobrar desde hace ${F.dias} días`));
    return {mes, grupos:grupos.sort((a, b) => a.cobro - b.cobro), recs:recs.sort((a, b) => a.cobro - b.cobro || a.deudor.localeCompare(b.deudor)), devs, otros, pend, avisos:av, movs,
      total: recs.reduce((a, x) => a + x.importe, 0), devuelto: devs.reduce((a, d) => a - d.mov.importe, 0), pendiente: pend.reduce((a, F) => a + F.pendiente, 0)};
  }

  // ---------- Leer los archivos del Drive y conciliar ----------
  async function hacer(mes, progreso){
    const p = t => progreso && progreso(t);
    p("Leyendo los archivos del banco…");
    const A = await window.DHS_PRES.llamar("bancoLeer", {mes});
    const rems = [], recs = [], movs = [], noLeidos = [];
    const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
    async function uno(nombre, bytes, tipo){
      const low = nombre.toLowerCase();
      if(low.endsWith(".zip")){ const Z = await (await JSZip()).loadAsync(bytes); for(const [n, e] of Object.entries(Z.files)) if(!e.dir) await uno(n, await e.async("uint8array"), tipo); return; }
      if(/\.(xlsx?|csv)$/.test(low)){ const L = await leerExcelMovs(bytes); if(L.length) movs.push(...L); else noLeidos.push(nombre); return; }
      if(low.endsWith(".rar") || low.endsWith(".pdf")){ noLeidos.push(nombre); return; }
      const t = texto(bytes), r = leerN19(t, nombre);
      if(r){ rems.push(r.rem); recs.push(...r.recs); return; }
      if(t.startsWith("11") && /\n22/.test(t)){ movs.push(...leerN43(t)); return; }
      noLeidos.push(nombre);
    }
    for(const x of A.archivos) await uno(x.nombre, b64(x.base64), x.tipo);
    // Facturas: las nuestras (dhs_facturas) y, durante el cambio, también las de Contasimple.
    // Ángel 09/12/2026: leer de los dos sitios 4 meses; desde el 10/04/2027, solo las nuestras.
    const HASTA_CONTASIMPLE = "2027-04-10";
    p("Leyendo nuestras facturas…");
    const y = +mes.slice(0, 4), facturas = [], vistas = new Set();
    (await window.DHS.db.collection("dhs_facturas").get()).forEach(d => { const x = d.data(), T = x.totales || {};
      vistas.add(x.numero);
      facturas.push({numero:x.numero, fecha:x.fecha, total:T.total || 0, pendiente: x.cobrada ? 0 : (T.total || 0), cliente:(x.cliente || {}).nombre || "", rectificativa: x.serie === "R", origen:"app"}); });
    if(new Date().toISOString().slice(0, 10) < HASTA_CONTASIMPLE){
      p("Leyendo las facturas de Contasimple…");
      try{ (await window.DHS_PRES.llamar("facturas", {desde: (y - 1) + "-01-01T00:00:00"})).forEach(F => { if(!vistas.has(F.numero)) facturas.push({...F, origen:"contasimple"}); }); }
      catch(e){ throw new Error("No se han podido leer las facturas de Contasimple: " + e.message); }
    }
    p("Cruzando…");
    const R = conciliar(mes, rems, recs, movs, facturas);
    noLeidos.forEach(n => R.avisos.unshift({tipo:"Archivo", quien:n, importe:null, que: /\.rar$/i.test(n) ? "Es un RAR: no se puede abrir aquí. Hay que subir las remesas sueltas (.txt) o en ZIP." : /\.pdf$/i.test(n) ? "Es un PDF: hay que subir el extracto en Norma 43 o Excel." : "No se ha podido leer este archivo.", grave:true}));
    p("Guardando el Excel…");
    const xlsx = await excel(R);
    let ok = R.avisos.filter(a => a.grave).length === 0;
    try{ await window.DHS_PRES.llamar("bancoConciliado", {mes, base64: xlsx.b64, resumen: resumenTexto(R), cuadra: ok}); }catch(e){ R.avisos.push({tipo:"Aviso", quien:"", importe:null, que:"No se ha podido guardar el Excel en el Drive (" + e.message + ")", grave:false}); }
    R.xlsx = xlsx; return R;
  }

  function resumenTexto(R){
    const g = R.avisos.filter(a => a.grave);
    return [`Conciliación ${R.mes}: ${g.length ? "HAY " + g.length + " COSAS QUE REVISAR" : "todo cuadra"}.`,
      `Remesas: ${R.grupos.length} · Recibos: ${R.recs.length} (${eur(R.total)}) · Devueltos: ${R.devs.length} (${eur(R.devuelto)}) · Pendiente de cobro: ${R.pend.length} facturas (${eur(R.pendiente)})`,
      ...R.avisos.map(a => `- [${a.tipo}] ${a.quien}${a.importe != null ? " · " + eur(a.importe) : ""}: ${a.que}`)].join("\n");
  }

  async function excel(R){
    const X = await XLSX(), wb = X.utils.book_new();
    const hoja = (nombre, filas, anchos) => { const ws = X.utils.json_to_sheet(filas.length ? filas : [{"":"(nada)"}]); ws["!cols"] = anchos.map(w => ({wch:w})); X.utils.book_append_sheet(wb, ws, nombre); };
    const fn = F => F ? F.numero : "";
    hoja("Resumen", [{"Concepto":"Mes","Valor":R.mes},{"Concepto":"Remesas (fechas de cobro)","Valor":R.grupos.length},{"Concepto":"Recibos","Valor":R.recs.length},{"Concepto":"Total recibos","Valor":Math.round(R.total*100)/100},
      {"Concepto":"Recibos devueltos","Valor":R.devs.length},{"Concepto":"Importe devuelto","Valor":Math.round(R.devuelto*100)/100},{"Concepto":"Facturas pendientes de cobro","Valor":R.pend.length},
      {"Concepto":"Importe pendiente","Valor":Math.round(R.pendiente*100)/100},{"Concepto":"Cosas a revisar","Valor":R.avisos.filter(a => a.grave).length}], [32, 18]);
    hoja("Avisos", R.avisos.map(a => ({"Tipo":a.tipo, "Quién / qué":a.quien, "Importe":a.importe, "Qué pasa":a.que, "Grave":a.grave ? "Sí" : ""})), [14, 40, 12, 90, 7]);
    hoja("Remesas", R.grupos.map(g => ({"Fecha cobro":g.cobro, "Remesa":g.remesa, "Enviada":g.enviada, "Recibos":g.n, "Total":g.total, "Abonado en banco":g.abono ? g.abono.importe : null, "Fecha abono":g.abono ? g.abono.fecha : null, "Cuadra":g.abono ? "Sí" : (R.movs.length ? "NO ESTÁ EN EL BANCO" : "sin extracto")})), [12, 14, 12, 8, 12, 14, 12, 20]);
    hoja("Recibos", R.recs.map(x => ({"Fecha cobro":x.cobro, "Remesa":x.remesa, "Comunidad":x.deudor, "Nº escrito":x.escrita, "Factura":fn(x.factura), "Fecha factura":x.factura ? x.factura.fecha : "", "Total factura":x.factura ? x.factura.total : null, "Importe recibo":x.importe, "Cruce":x.cruce || "", "Devuelto":x.devuelto || null})), [12, 13, 38, 15, 12, 12, 12, 12, 50, 12]);
    hoja("Devoluciones", R.devs.map(d => ({"Fecha":d.mov.fecha, "Importe":-d.mov.importe, "Texto del banco":d.mov.texto, "Recibo de":d.recibo ? d.recibo.deudor : "¿?", "Cobro":d.recibo ? d.recibo.cobro : null, "Factura":fn(d.recibo && d.recibo.factura)})), [12, 12, 60, 38, 12, 12]);
    hoja("Otros ingresos", R.otros.map(o => ({"Fecha":o.mov.fecha, "Importe":o.mov.importe, "Tipo":o.mov.tipo, "Texto del banco":o.mov.texto, "Factura":fn(o.factura), "Cliente":o.factura ? o.factura.cliente : "", "Nota":o.nota})), [12, 12, 18, 60, 12, 34, 28]);
    hoja("Pendientes de cobro", R.pend.map(F => ({"Factura":F.numero, "Fecha":F.fecha, "Cliente":F.cliente, "Total":F.total, "Pendiente":F.pendiente, "Días":F.dias})), [12, 12, 40, 12, 12, 7]);
    hoja("Movimientos", R.movs.map(m => ({"Fecha":m.fecha, "Tipo":m.tipo, "Importe":m.importe, "Texto":m.texto})), [12, 22, 12, 70]);
    const arr = X.write(wb, {bookType:"xlsx", type:"array"});
    let s = ""; const u = new Uint8Array(arr); for(let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return {b64: btoa(s), blob: new Blob([arr], {type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}), nombre: "Conciliacion_DHS_" + R.mes + ".xlsx"};
  }

  // ---------- Pantalla del resultado ----------
  function pintar(el, R){
    const graves = R.avisos.filter(a => a.grave), leves = R.avisos.filter(a => !a.grave);
    el.innerHTML = `<h3>${graves.length ? "⚠️ Conciliación de " + esc(R.mes) + ": hay " + graves.length + " cosa" + (graves.length === 1 ? "" : "s") + " que revisar" : "✅ Conciliación de " + esc(R.mes) + ": todo cuadra"}</h3>
      <div class="conc-cajas">
        <div><b>${R.grupos.length}</b><span>remesas</span></div>
        <div><b>${R.recs.length}</b><span>recibos · ${eur(R.total)}</span></div>
        <div class="${R.devs.length ? "mal" : ""}"><b>${R.devs.length}</b><span>devueltos · ${eur(R.devuelto)}</span></div>
        <div><b>${R.pend.length}</b><span>pendientes · ${eur(R.pendiente)}</span></div>
      </div>
      ${graves.length ? `<h4>Revisar</h4><ul class="conc-av">${graves.map(a => `<li class="mal"><b>${esc(a.tipo)}</b> ${esc(a.quien)}${a.importe != null ? " · " + eur(a.importe) : ""}<br><span>${esc(a.que)}</span></li>`).join("")}</ul>` : ""}
      ${leves.length ? `<details><summary>Otros avisos (${leves.length})</summary><ul class="conc-av">${leves.map(a => `<li><b>${esc(a.tipo)}</b> ${esc(a.quien)}${a.importe != null ? " · " + eur(a.importe) : ""}<br><span>${esc(a.que)}</span></li>`).join("")}</ul></details>` : ""}
      <p class="vacio">El Excel completo (remesas, recibos con su factura, devoluciones, otros ingresos y pendientes) queda guardado en el Drive de DHS, en «DHS Banco › ${esc(R.mes)}», y se ha enviado el resumen por correo.</p>`;
  }
  function descargar(R){ const a = document.createElement("a"); a.href = URL.createObjectURL(R.xlsx.blob); a.download = R.xlsx.nombre; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); }

  window.DHS_CONC = { hacer, pintar, descargar, _leerN19: leerN19, _leerN43: leerN43, _conciliar: conciliar };
})();
