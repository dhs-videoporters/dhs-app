/**
 * DHS App — Copia de seguridad automática diaria (de lunes a viernes, a las 20:00).
 * Se instala UNA vez en script.google.com con la cuenta dhsvideoporters@gmail.com.
 * Guarda una copia completa de la base de datos (Firestore) en Google Drive y avisa por correo si falla.
 *
 * Instalación: pega este archivo, ejecuta la función "instalar" y acepta los permisos.
 */

// ---- Ajustes ----
const PROYECTO = 'dhs-camaras';          // OFICIAL desde el 25/10/2026 (antes 'dhs-pruebas')
const ENTORNO = 'oficial';               // 'pruebas' / 'oficial'
const CARPETA = 'DHS · Copias app';      // carpeta de Google Drive donde se guardan
const SEMANAS_A_GUARDAR = 12;            // las copias más antiguas se borran
const AVISAR_A = 'dhsvideoporters@gmail.com';
const HORA = 20;                         // de lunes a viernes a partir de las 20:00

const BASE = 'https://firestore.googleapis.com/v1/projects/' + PROYECTO + '/databases/(default)/documents';

/** Ejecutar una sola vez: programa la copia de cada día laborable y hace una copia de prueba. */
function instalar() {
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'copiaSemanal') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('copiaSemanal').timeBased().everyDays(1).atHour(HORA).create();   // TODOS los días (10/12/2026; antes solo L-V)
  copiaSemanal();
}

/** Hace la copia completa (de toda la base oficial: app, cámaras y cobros). Se ejecuta sola de lunes a viernes.
 *  27/12: aún más rápida: TODA la base se lee con una sola consulta paginada de 1000 en 1000 (antes se preguntaba
 *  documento a documento si tenía subcolecciones y, al crecer la base, pasaba de los 6 minutos: fallos del 17/12 y 26/12).
 *  31/10: rápida (las subcolecciones se piden de 50 en 50 a la vez; antes era una petición por documento y pasaba de los 6 minutos de Google)
 *  y PRIMERO la copia, DESPUÉS las facturas de proveedores, solo si sobra tiempo. */
function copiaSemanal() {
  const inicio = Date.now();
  try {
    const copia = { app: 'dhs-app', entorno: ENTORNO, fecha: new Date().toISOString(), por: 'copia automática (diaria)', datos: {} };
    const r = leerTodo_(copia.datos);
    const total = r.total;
    const carpeta = carpeta_();
    const nombre = 'dhs-app-' + (ENTORNO === 'pruebas' ? 'PRUEBAS-' : '') + 'copia-' + copia.fecha.slice(0, 10) + '.json';
    carpeta.createFile(nombre, JSON.stringify(copia), 'application/json');
    limpiar_(carpeta);
    apuntarEnRegistro_(total);
    Logger.log('Copia hecha: ' + nombre + ' (' + total + ' documentos + ' + r.sub + ' de subcolecciones, ' + Math.round((Date.now() - inicio) / 1000) + ' s)');
  } catch (e) {
    MailApp.sendEmail(AVISAR_A, '⚠ DHS App: ha fallado la copia de seguridad de hoy',
      'No se ha podido hacer la copia automática de ' + PROYECTO + '.\n\nError: ' + e + '\n\nHaz una copia manual desde la app (Ajustes › Copias) y avisa a Claude.');
    throw e;
  }
  // Después de la copia: leer facturas de proveedores nuevas, solo mientras quede margen
  try {
    if (typeof leerFacturasProveedores_ === 'function')
      for (let i = 0; i < 5 && Date.now() - inicio < 3.5 * 60 * 1000; i++) { const r = leerFacturasProveedores_(PROYECTO); if (!r.quedan || !r.leidas) break; }
  } catch (e) { Logger.log('Proveedores: ' + e); }
}

/** Lee TODA la base (colecciones y subcolecciones) con una consulta sin colección ("kindless"), de 1000 en 1000 por orden de nombre.
 *  Rellena destino con el mismo formato de siempre: destino[col][id] = { datos, [sub]: { idSub: campos } }. */
function leerTodo_(destino) {
  const raiz = 'projects/' + PROYECTO + '/databases/(default)/documents/';
  const todos = [];
  let ultimo = null;
  for (let vuelta = 0; vuelta < 500; vuelta++) {
    const q = { from: [{ allDescendants: true }], orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }], limit: 1000 };
    if (ultimo) q.startAt = { values: [{ referenceValue: ultimo }], before: false };
    const filas = pedir_(BASE + ':runQuery', { method: 'post', payload: JSON.stringify({ structuredQuery: q }) });
    const docs = (Array.isArray(filas) ? filas : [filas]).filter(f => f.document).map(f => f.document);
    docs.forEach(d => todos.push(d));
    if (docs.length < 1000) break;
    ultimo = docs[docs.length - 1].name;
  }
  // Primero los documentos de primer nivel, después los de las subcolecciones (así el padre ya existe)
  const partes = d => d.name.slice(raiz.length).split('/');
  let total = 0, sub = 0, sueltos = 0;
  todos.forEach(d => { const p = partes(d); if (p.length === 2) { (destino[p[0]] = destino[p[0]] || {})[p[1]] = { datos: aJSON_(d.fields || {}) }; total++; } });
  todos.forEach(d => {
    const p = partes(d);
    if (p.length !== 4) { if (p.length > 4) sueltos++; return; }
    const padre = destino[p[0]] && destino[p[0]][p[1]];
    if (!padre) { sueltos++; return; }                       // subcolección de un documento que no existe (como antes, no se copia)
    (padre[p[2]] = padre[p[2]] || {})[p[3]] = aJSON_(d.fields || {}); sub++;
  });
  if (sueltos) Logger.log('Aviso: ' + sueltos + ' documentos sin padre o a más de 2 niveles, no copiados (igual que antes).');
  return { total: total, sub: sub, leidos: todos.length };
}

/** PRUEBA (solo lectura): lee la base con el método nuevo y lo compara con la última copia guardada en Drive. No escribe nada. */
function probarCopiaRapida() {
  const t0 = Date.now(), datos = {};
  const r = leerTodo_(datos);
  const seg = Math.round((Date.now() - t0) / 1000);
  const it = carpeta_().getFiles(); let ult = null;
  while (it.hasNext()) { const f = it.next(); if (/^dhs-app-copia-/.test(f.getName()) && (!ult || f.getDateCreated() > ult.getDateCreated())) ult = f; }
  const vieja = JSON.parse(ult.getBlob().getDataAsString()).datos;
  const lineas = [];
  Object.keys(Object.assign({}, vieja, datos)).sort().forEach(c => {
    const a = Object.keys(vieja[c] || {}).length, b = Object.keys(datos[c] || {}).length;
    const subs = o => Object.values(o || {}).reduce((n, d) => n + Object.keys(d).filter(k => k !== 'datos').reduce((m, k) => m + Object.keys(d[k]).length, 0), 0);
    lineas.push(c + ': copia ' + ult.getName().slice(14, 24) + ' = ' + a + ' (+' + subs(vieja[c]) + ' sub) · ahora = ' + b + ' (+' + subs(datos[c]) + ' sub)');
  });
  Logger.log('Método nuevo: ' + r.total + ' documentos + ' + r.sub + ' de subcolecciones en ' + seg + ' s\n' + lineas.join('\n'));
}

/** Muchas peticiones a Firestore a la vez (de 50 en 50). Devuelve las respuestas en el mismo orden. */
function pedirVarios_(lista) {
  const cab = { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'X-Goog-User-Project': PROYECTO }, out = [];
  for (let i = 0; i < lista.length; i += 50) {
    const trozo = lista.slice(i, i + 50).map(q => Object.assign({ headers: cab, contentType: 'application/json', muteHttpExceptions: true, method: 'get' }, q));
    UrlFetchApp.fetchAll(trozo).forEach(r => {
      if (r.getResponseCode() >= 300) throw new Error(r.getResponseCode() + ' ' + r.getContentText().slice(0, 300));
      out.push(JSON.parse(r.getContentText() || '{}'));
    });
  }
  return out;
}

function pedir_(url, opciones) {
  const r = UrlFetchApp.fetch(url, Object.assign({
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'X-Goog-User-Project': PROYECTO },
    contentType: 'application/json', muteHttpExceptions: true
  }, opciones || {}));
  if (r.getResponseCode() >= 300) throw new Error(r.getResponseCode() + ' ' + r.getContentText().slice(0, 300));
  return JSON.parse(r.getContentText() || '{}');
}
function listarColecciones_(ruta) {
  const url = BASE + (ruta ? '/' + ruta : '') + ':listCollectionIds';
  let ids = [], token = '';
  do {
    const r = pedir_(url, { method: 'post', payload: JSON.stringify({ pageSize: 100, pageToken: token }) });
    ids = ids.concat(r.collectionIds || []); token = r.nextPageToken || '';
  } while (token);
  return ids;
}
function listarDocs_(ruta) {
  let docs = [], token = '';
  do {
    const r = pedir_(BASE + '/' + ruta + '?pageSize=300' + (token ? '&pageToken=' + encodeURIComponent(token) : ''));
    docs = docs.concat(r.documents || []); token = r.nextPageToken || '';
  } while (token);
  return docs;
}
// Valores de Firestore -> mismo formato que la copia manual de la app (fechas como {__fecha: ms})
function valor_(v) {
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return { __fecha: Date.parse(v.timestampValue) };
  if ('mapValue' in v) return aJSON_(v.mapValue.fields || {});
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(valor_);
  if ('referenceValue' in v) return v.referenceValue;
  if ('geoPointValue' in v) return v.geoPointValue;
  return null;
}
function aJSON_(campos) { const o = {}; Object.keys(campos).forEach(k => o[k] = valor_(campos[k])); return o; }
function carpeta_() {
  const it = DriveApp.getFoldersByName(CARPETA);
  return it.hasNext() ? it.next() : DriveApp.createFolder(CARPETA);
}
function limpiar_(carpeta) {
  const limite = Date.now() - SEMANAS_A_GUARDAR * 7 * 86400000;
  const it = carpeta.getFiles();
  while (it.hasNext()) { const f = it.next(); if (/^dhs-app-.*copia-/.test(f.getName()) && f.getDateCreated().getTime() < limite) f.setTrashed(true); }
}
// Deja constancia en el registro de la app (así el aviso de "hace X días" se pone a cero).
function apuntarEnRegistro_(total) {
  pedir_(BASE + '/dhs_registro', { method: 'post', payload: JSON.stringify({ fields: {
    accion: { stringValue: 'copia de seguridad' }, coleccion: { stringValue: 'todas' },
    por: { stringValue: 'copia automática (diaria)' }, n: { integerValue: String(total) },
    en: { timestampValue: new Date().toISOString() }
  } }) });
}
