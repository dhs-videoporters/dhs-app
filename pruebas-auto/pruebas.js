#!/usr/bin/env node
// Pruebas automáticas de la DHS App (09/12/2026). Se ejecutan solas antes de publicar la oficial (herramientas/hacer-oficial.sh)
// y no dejan publicar si algo falla. Sin datos reales: todo lo que usan es inventado (IBAN de prueba con dígitos de control válidos).
//   node pruebas-auto/pruebas.js
const fs = require("fs"), path = require("path"), vm = require("vm");
const RAIZ = path.join(__dirname, ".."), JS = path.join(RAIZ, "js");
let fallos = 0, ok = 0;
const prueba = (nombre, fn) => { try{ fn(); ok++; console.log("  ✔ " + nombre); }catch(e){ fallos++; console.log("  ✖ " + nombre + "\n      " + (e && e.message || e)); } };
const igual = (a, b, txt) => { if(a !== b) throw new Error((txt || "") + " esperaba " + JSON.stringify(b) + " y salió " + JSON.stringify(a)); };
const cierto = (v, txt) => { if(!v) throw new Error(txt || "falso"); };

// Carga un archivo de la app en un entorno mínimo (sin navegador) y devuelve su window
function cargar(...archivos){
  const ventana = {}, ctx = {window:ventana, console, setTimeout, clearTimeout, TextDecoder, Blob:function(){}, URL:{createObjectURL:() => ""},
    document:{querySelector:() => null, querySelectorAll:() => [], createElement:() => ({style:{}, appendChild(){}, setAttribute(){}}), head:{appendChild(){}}, body:{appendChild(){}}},
    location:{search:"", hash:""}, localStorage:{getItem:() => null, setItem(){}}, navigator:{}, firebase:{firestore:{FieldValue:{serverTimestamp:() => null}}}};
  ctx.self = ctx.window; vm.createContext(ctx);
  for(const a of archivos) vm.runInContext(fs.readFileSync(path.join(JS, a), "utf8"), ctx, {filename:a});
  return ventana;
}

console.log("1) Todos los archivos se pueden leer (sin errores de sintaxis)");
const archivos = fs.readdirSync(JS).filter(f => f.endsWith(".js"));
for(const f of archivos) prueba(f, () => new vm.Script(fs.readFileSync(path.join(JS, f), "utf8"), {filename:f}));

console.log("2) Ningún archivo pisa el nombre de otro (el fallo del 09/12: window.DHS_BANCO)");
prueba("nombres globales únicos", () => {
  const quien = {};
  for(const f of archivos.filter(f => !/^config-/.test(f))){   // las dos configuraciones (oficial / pruebas) son a propósito la misma variable
    const t = fs.readFileSync(path.join(JS, f), "utf8");
    for(const m of t.matchAll(/window\.([A-Za-z_$][\w$]*)\s*=(?!=)/g)){
      const n = m[1]; if(["DHS_PREGUNTA"].includes(n) && quien[n] === f) continue;
      if(quien[n] && quien[n] !== f) throw new Error("window." + n + " se define en " + quien[n] + " y en " + f);
      quien[n] = f;
    }
  }
});
prueba("las dos páginas cargan los mismos archivos", () => {
  const src = h => [...fs.readFileSync(path.join(RAIZ, h), "utf8").matchAll(/js\/([\w-]+\.js)/g)].map(m => m[1]).filter(f => !/^config-/.test(f)).sort().join(",");
  igual(src("index.html"), src("pruebas/index.html"), "index.html (oficial) y pruebas/index.html:");
});
prueba("todo archivo de js/ está cargado en la página (o es de configuración)", () => {
  const html = fs.readFileSync(path.join(RAIZ, "pruebas/index.html"), "utf8");
  const sueltos = archivos.filter(f => !html.includes("js/" + f) && !/^config-/.test(f));
  if(sueltos.length) throw new Error("no se cargan: " + sueltos.join(", "));
});

// IBAN de prueba con dígitos de control correctos
function ibanPrueba(entidad, cuenta){ const bban = entidad + cuenta; const n = (bban + "ES00").replace(/[A-Z]/g, c => c.charCodeAt(0) - 55); let m = 0; for(const d of n) m = (m * 10 + +d) % 97; return "ES" + String(98 - m).padStart(2, "0") + bban; }

console.log("3) Números de cuenta");
const W1 = cargar("bancos.js");
prueba("IBAN válido / no válido", () => { const ib = ibanPrueba("0081", "0014010000000001"); cierto(W1.DHS_BANCO.valido(ib), "debería ser válido"); cierto(!W1.DHS_BANCO.valido(ib.slice(0, -1) + "9"), "debería ser no válido"); });

console.log("4) Remesas SEPA (Cuaderno 19-14)");
const W2 = cargar("remesas.js");
const IB_EMP = ibanPrueba("0081", "0014010000000001");
const recibosPrueba = [
  {ref:"F-2027-00010000000000", mandato:"PRUEBA1", secuencia:"FRST", importe:121, fechaMandato:"2027-01-02", deudor:"Comunidad Prueba Ñandú 1", iban:ibanPrueba("2100", "0000000000000001"), concepto:"DHS · Factura F-2027-0001"},
  {ref:"F-2027-00020000000001", mandato:"PRUEBA2", secuencia:"RCUR", importe:54.45, fechaMandato:"2026-05-01", deudor:"Comunidad Prueba 2", iban:ibanPrueba("0182", "0000000000000002"), concepto:"DHS · Factura F-2027-0002"}];
let fichero;
prueba("identificador de acreedor desde el NIF", () => igual(W2.DHS_REM.idAcreedor("B21922653"), "ES07000B21922653"));
prueba("genera el fichero", () => { fichero = W2.DHS_REM.generar({acreedor:"ES07000B21922653", nombre:"DHS VIDEOPORTERS SL", iban:IB_EMP, fechaCobro:"2027-01-15", creado:new Date(2027, 0, 12, 10, 0, 0), recibos:recibosPrueba}); });
prueba("600 posiciones por línea y registros en orden", () => {
  const L = fichero.split("\r\n").filter(Boolean);
  igual(L.map(l => l.slice(0, 2)).join(","), "01,02,03,03,04,05,99");
  L.forEach((l, i) => igual(l.length, 600, "línea " + (i + 1)));
});
prueba("totales y recuentos", () => {
  const L = fichero.split("\r\n").filter(Boolean), z = L[L.length - 1];
  igual(+z.slice(2, 19), 17545, "importe total en céntimos:"); igual(+z.slice(19, 27), 2, "nº recibos:"); igual(+z.slice(27, 37), 7, "nº registros:");
});
prueba("sin Ñ ni acentos en el fichero", () => cierto(!/[^\x20-\x7E\r\n]/.test(fichero), "hay caracteres no permitidos"));

console.log("5) Conciliación");
const W3 = cargar("conciliacion.js");
prueba("lee la remesa que genera la app", () => { const r = W3.DHS_CONC._leerN19(fichero, "REMESA_PRUEBA_0000000001.txt"); igual(r.recs.length, 2); igual(r.rem.total, 175.45); igual(r.recs[0].escrita, "F-2027-0001"); });
prueba("remesa abonada + recibo devuelto + factura cruzada", () => {
  const r = W3.DHS_CONC._leerN19(fichero, "REMESA_PRUEBA_0000000001.txt");
  const linea22 = (f, c, dh, imp) => ("22" + "    " + "0001" + f + f + c + "000" + dh + String(Math.round(imp * 100)).padStart(14, "0") + "0".repeat(10) + " ".repeat(28)).padEnd(80);
  const n43 = ["11" + "0081" + "0014" + "0000000001".padEnd(70), linea22("270115", "06", "2", 175.45), linea22("270120", "14", "1", 54.45), "2301" + "DEVOLUCION RECIBO COMUNIDAD PRUEBA 2".padEnd(76), "88"].join("\r\n");
  const movs = W3.DHS_CONC._leerN43(n43);
  const F = [{numero:"F-2027-0001", fecha:"2027-01-02", total:121, pendiente:0, cliente:"Comunidad Prueba Nandu 1"}, {numero:"F-2027-0002", fecha:"2027-01-02", total:54.45, pendiente:0, cliente:"Comunidad Prueba 2"}];
  const R = W3.DHS_CONC._conciliar("2027-01", [r.rem], r.recs, movs, F);
  cierto(R.grupos[0].abono, "la remesa debería aparecer abonada");
  igual(R.devs.length, 1, "devoluciones:"); igual(R.devs[0].recibo && R.devs[0].recibo.numero || R.devs[0].recibo.escrita, "F-2027-0002", "recibo devuelto:");
  igual(R.recs.filter(x => x.cruce === "OK").length, 2, "recibos cruzados con su factura:");
});

console.log("6) Facturas");
const W4 = cargar("facturas.js");
prueba("totales con IVA 21 %, descuento y redondeo", () => {
  const T = W4.DHS_FACT.totales([{concepto:"a", cantidad:2, precio:10.10, descuento:0, iva:21}, {concepto:"b", cantidad:1, precio:100, descuento:10, iva:21}]);
  igual(T.base, 110.2); igual(T.cuota, 23.14); igual(T.total, 133.34);
});

prueba("numeración de facturas: sigue a Contasimple (2026-0231) y en 2027 empieza en 2027-0001", () => {
  igual(W4.DHS_FACT._numeroFact("F", "2026", 1), "2026-0231"); igual(W4.DHS_FACT._numeroFact("F", "2027", 1), "2027-0001"); igual(W4.DHS_FACT._numeroFact("R", "2026", 1), "R-2026-0001"); });

console.log("7) Aviso del banco por quincenas");
const W5 = cargar("banco-aviso.js");
const av = f => { const r = W5.DHS_BANCOMES._avisoDeHoy(new Date(f + "T12:00")); return r ? r.periodo.id + "/" + r.n : "-"; };
prueba("antes del 15/12/2026 no avisa", () => { igual(av("2026-12-10"), "-"); igual(av("2026-12-14"), "-"); igual(av("2026-12-01"), "-"); });
prueba("15/12/2026 (martes): 1.ª quincena de diciembre 15, 16, 17", () => { igual(av("2026-12-15"), "2026-12-A/0"); igual(av("2026-12-16"), "2026-12-A/1"); igual(av("2026-12-17"), "2026-12-A/2"); igual(av("2026-12-18"), "-"); });
prueba("1/1/2027 (viernes): 2.ª quincena de diciembre, verde · lunes 4 amarillo · martes 5 rojo · miércoles 6 nada", () => {
  igual(av("2027-01-01"), "2026-12-B/0"); igual(av("2027-01-02"), "-"); igual(av("2027-01-04"), "2026-12-B/1"); igual(av("2027-01-05"), "2026-12-B/2"); igual(av("2027-01-06"), "-"); });
prueba("15/1/2027 (viernes): 1.ª quincena de enero 15, 18, 19", () => { igual(av("2027-01-15"), "2027-01-A/0"); igual(av("2027-01-18"), "2027-01-A/1"); igual(av("2027-01-19"), "2027-01-A/2"); });
prueba("15/5/2027 (sábado): empieza el lunes 17", () => { igual(av("2027-05-15"), "-"); igual(av("2027-05-17"), "2027-05-A/0"); igual(av("2027-05-19"), "2027-05-A/2"); });
prueba("quincenas: fechas", () => { const q = W5.DHS_BANCOMES._quincena(2027, 1, "B"); igual(q.hasta.getDate(), 28); igual(W5.DHS_BANCOMES._quincena(2027, 0, "A").hasta.getDate(), 14); });

console.log("\n" + (fallos ? "✖ " + fallos + " prueba(s) fallida(s), " + ok + " bien. NO SE PUBLICA." : "✔ Todas bien (" + ok + ")."));
process.exit(fallos ? 1 : 0);
