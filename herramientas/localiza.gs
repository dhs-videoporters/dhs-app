// ---------- Furgoneta (GPS de Localiza) — Ángel 10/11/2026 ----------
// Va AL FINAL de Código.gs del Apps Script "Programa DHS" (sustituye entero al bloque anterior de la furgoneta).
// Propiedades del script: LOCALIZA_USR y LOCALIZA_PASS = el usuario y la clave con los que se entra en la web de Localiza.
// Entra en la web como lo haría una persona, lee la clave interna que usa su propia web y pide los datos.
// Solo lee (no cambia nada en Localiza). Solo para Dirección. Localiza da las posiciones en radianes: aquí se pasan a grados.
function localizaApi_(nueva) {
  const pr = PropertiesService.getScriptProperties(), usr = pr.getProperty('LOCALIZA_USR'), pass = pr.getProperty('LOCALIZA_PASS');
  if (!usr || !pass) throw new Error('Falta poner el usuario y la clave de Localiza en las propiedades del script.');
  const W = 'https://iotsensores.com', cache = CacheService.getScriptCache();
  let api = nueva ? null : cache.get('localiza_api2');
  if (!api) {
    const galletas = {};
    const guardar = r => { let sc = r.getAllHeaders()['Set-Cookie']; if (!sc) return; (Array.isArray(sc) ? sc : [sc]).forEach(c => { const p = String(c).split(';')[0].split('='); galletas[p[0].trim()] = p.slice(1).join('='); }); };
    const cab = () => ({ Cookie: Object.keys(galletas).map(k => k + '=' + galletas[k]).join('; ') });
    const r0 = UrlFetchApp.fetch(W + '/onlinetrack/', { muteHttpExceptions: true, followRedirects: false }); guardar(r0);
    const h0 = r0.getContentText(), oculto = n => { const m = h0.match(new RegExp('name="' + n + '"[^>]*value="([^"]*)"')); return m ? m[1] : ''; };
    const r1 = UrlFetchApp.fetch(W + '/onlinetrack/ValidacionUsuarios/Validacion.asp', { method: 'post', headers: cab(), followRedirects: false, muteHttpExceptions: true,
      payload: { url_ot: oculto('url_ot'), url_return: oculto('url_return'), url_returnDosFases: oculto('url_returnDosFases'), UserName: usr, UserPass: pass } });
    guardar(r1);
    let loc = r1.getAllHeaders()['Location'];
    for (let i = 0; loc && i < 4; i++) { const url = /^https?:/.test(loc) ? loc : W + (loc.charAt(0) === '/' ? '' : '/onlinetrack/ValidacionUsuarios/') + loc;
      const r = UrlFetchApp.fetch(url, { headers: cab(), followRedirects: false, muteHttpExceptions: true }); guardar(r); loc = r.getAllHeaders()['Location']; }
    const h = UrlFetchApp.fetch(W + '/onlinetrack/Google/map_options.asp', { headers: cab(), muteHttpExceptions: true }).getContentText();
    const i = h.search(/"fn"\s*:\s*"devicelist"/);
    if (i < 0) throw new Error('No se ha podido entrar en Localiza: revisa el usuario y la clave en las propiedades del script.');
    const seg = h.slice(Math.max(0, i - 400), i + 100);
    const au = (seg.match(/"?usr"?\s*:\s*['"]([^'"]+)/) || [])[1], ap = (seg.match(/"UserPass"\s*:\s*['"]([^'"]+)/) || [])[1];
    if (!au || !ap) throw new Error('Localiza ha cambiado su web: avisa a Claude.');
    // 13/11: se guardan también las galletas de la sesión (15 min)
    api = JSON.stringify([au, ap, cab().Cookie]); cache.put('localiza_api2', api, 900);
  }
  const [au, ap, galleta] = JSON.parse(api);
  return function (datos) {
    const r = UrlFetchApp.fetch(W + '/Utilidades/APIManager.aspx', { method: 'post', headers: { Cookie: galleta || '' }, payload: Object.assign({ usr: au, UserPass: ap }, datos), muteHttpExceptions: true });
    try { return JSON.parse(r.getContentText() || 'null'); } catch (e) { return null; }
  };
}
const gradosLoc_ = x => { x = Number(x); return Math.abs(x) <= Math.PI ? x * 180 / Math.PI : x; };
function vehiculosLoc_() {
  let pedir = localizaApi_(), L = pedir({ fn: 'devicelist' });
  if (!L || !L.length) { pedir = localizaApi_(true); L = pedir({ fn: 'devicelist' }); }
  if (!L) throw new Error('Localiza no ha devuelto datos. Prueba otra vez en un minuto.');
  return { pedir: pedir, L: L };
}
PUENTE.furgoneta = function (d, u) {
  if (!u.direccion) throw new Error('No tienes permiso para esto.');
  return vehiculosLoc_().L.map(x => ({
    id: x.id, nombre: x.Nombre, lat: gradosLoc_(x.Latitud), lon: gradosLoc_(x.Longitud), velocidad: Number(x.Velocidad) || 0,
    fecha: x.FechaGPS, rumbo: Number(x.Rumbo) || 0, satelites: Number(x.Satelites) || 0, validez: x.Validez
  }));
};
// Recorrido de un día (d.fecha = "2026-11-10"): puntos [lat, lon, "hora", velocidad, kms]
PUENTE.recorrido = function (d, u) {
  if (!u.direccion) throw new Error('No tienes permiso para esto.');
  const f = String(d.fecha || '').match(/^\d{4}-\d{2}-\d{2}$/) ? d.fecha : Utilities.formatDate(new Date(), 'Europe/Madrid', 'yyyy-MM-dd');
  // 9/12: si es hoy, hasta ahora (por si Localiza no devuelve nada con una hora de fin que aún no ha llegado)
  const hoyM = Utilities.formatDate(new Date(), 'Europe/Madrid', 'yyyy-MM-dd');
  const fin = f === hoyM ? Utilities.formatDate(new Date(), 'Europe/Madrid', 'yyyy-MM-dd HH:mm:ss') : f + ' 23:59:59';
  const v = vehiculosLoc_();
  // 13/11: deviceid TIENE que ir como texto (si va como número Localiza devuelve vacío)
  const ruta = (pedir, x) => { const P = pedir({ fn: 'routes', deviceid: String(x.id), startdate: f + ' 00:00:00', enddate: fin, rs: 'JSON' }); return Array.isArray(P) ? P : []; };
  let nueva = null;   // si sale vacío, se vuelve a entrar en la web una vez (la sesión puede haber caducado)
  return v.L.map(x => {
    let P = ruta(v.pedir, x);
    if (!P.length && f !== hoyM) { nueva = nueva || localizaApi_(true); P = ruta(nueva, x); }
    // 9/12: Localiza NO da el recorrido del día en curso (solo de días ya acabados). Para hoy se usan las posiciones
    // que apunta furgoApuntar_() cada 10 minutos (con el activador de avisos).
    if (!P.length && f === hoyM) {
      let M = [];
      try { const dd = pedir_(BASE + '/dhs_furgo/' + f); M = (aJSON_(dd.fields || {}).puntos || []).filter(p => String(p.id) === String(x.id)); } catch (e) {}
      return { id: x.id, nombre: x.Nombre, muestras: true, puntos: M.map(p => [p.lat, p.lon, String(p.fecha || ''), Number(p.vel) || 0, 0]) };
    }
    return { id: x.id, nombre: x.Nombre, puntos: P.map(p => [gradosLoc_(p.Latitud), gradosLoc_(p.Longitud), String(p.Fecha || ''), Number(p.Velocidad) || 0, Number(p.Kms) || 0]) };
  });
};

// Cada 10 min (desde avisosAdministradores), de lunes a viernes de 7 a 20 h: apunta dónde está cada furgoneta en
// dhs_furgo/AAAA-MM-DD (campo puntos), para poder ver el recorrido de HOY (Localiza solo lo da al acabar el día).
function furgoApuntar_() {
  const ahora = new Date(), h = Number(Utilities.formatDate(ahora, 'Europe/Madrid', 'H')), dow = Number(Utilities.formatDate(ahora, 'Europe/Madrid', 'u'));
  if (dow > 5 || h < 7 || h >= 20) return;
  const f = Utilities.formatDate(ahora, 'Europe/Madrid', 'yyyy-MM-dd');
  const vals = vehiculosLoc_().L.map(x => ({ mapValue: { fields: {
    id: { stringValue: String(x.id) }, nombre: { stringValue: String(x.Nombre || '') },
    lat: { doubleValue: gradosLoc_(x.Latitud) }, lon: { doubleValue: gradosLoc_(x.Longitud) },
    fecha: { stringValue: String(x.FechaGPS || '') }, vel: { doubleValue: Number(x.Velocidad) || 0 } } } }));
  if (!vals.length) return;
  pedir_(BASE + ':commit', { method: 'post', payload: JSON.stringify({ writes: [{ transform: {
    document: BASE.split('/v1/')[1] + '/dhs_furgo/' + f,
    fieldTransforms: [{ fieldPath: 'puntos', appendMissingElements: { values: vals } }] } }] }) });
}
