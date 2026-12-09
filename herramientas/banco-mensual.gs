// =====================================================================
// BANCO MENSUAL (va en el Apps Script "Programa DHS", DESPUÉS del puente: añade acciones a PUENTE).
// Del 1 al 10 de cada mes la app pide a Joel los 2 archivos del banco del mes anterior:
//   1) el extracto de la cuenta (Norma 43, o Excel/PDF si no hay otro)
//   2) las remesas de recibos del mes (ficheros SEPA, sueltos o en RAR/ZIP)
// Se guardan en el Drive de DHS: «DHS Banco/AAAA-MM» (pruebas: «DHS Banco (pruebas)/AAAA-MM»).
// En cuanto están los dos, la app hace la conciliación (js/conciliacion.js), guarda aquí el Excel y se manda el resumen por correo.
// La carpeta «DHS Banco» se comparte (solo lectura) con la cuenta con la que Claude lee el Drive, por si hay que revisar algo.
// =====================================================================
const BANCO_LECTOR_ = 'angelherrera@corident.es';
const BANCO_TIPOS_ = { extracto: 'EXTRACTO', remesas: 'REMESAS' };

function bancoCarpeta_(mes, crear) {
  if (!/^\d{4}-\d{2}$/.test(String(mes || ''))) throw new Error('Mes no válido.');
  const nombreRaiz = ENT_ === ENTORNOS_.oficial ? 'DHS Banco' : 'DHS Banco (pruebas)';
  let it = DriveApp.getRootFolder().getFoldersByName(nombreRaiz), raiz;
  if (it.hasNext()) raiz = it.next();
  else {
    if (!crear) return null;
    raiz = DriveApp.getRootFolder().createFolder(nombreRaiz);
    try { raiz.addViewer(BANCO_LECTOR_); } catch (e) {}
  }
  it = raiz.getFoldersByName(mes);
  if (it.hasNext()) return it.next();
  return crear ? raiz.createFolder(mes) : null;
}

function bancoListar_(carpeta) {
  const out = { extracto: [], remesas: [] };
  if (!carpeta) return out;
  const fs = carpeta.getFiles();
  while (fs.hasNext()) {
    const f = fs.next(), n = f.getName();
    Object.keys(BANCO_TIPOS_).forEach(t => {
      if (n.indexOf(BANCO_TIPOS_[t] + '__') === 0) out[t].push({ nombre: n.slice(BANCO_TIPOS_[t].length + 2), fecha: f.getDateCreated().toISOString(), tam: f.getSize() });
    });
  }
  return out;
}

// ¿Están ya subidos los dos archivos de ese mes?
PUENTE.bancoEstado = function (d, u) {
  exige_(u, 'cobros', 'ver');
  const L = bancoListar_(bancoCarpeta_(d.mes, false));
  return { mes: d.mes, extracto: L.extracto, remesas: L.remesas, completo: L.extracto.length > 0 && L.remesas.length > 0 };
};

// Subir un archivo: {mes, tipo: 'extracto'|'remesas', nombre, base64}
PUENTE.bancoSubir = function (d, u) {
  exige_(u, 'cobros', 'editar');
  const pref = BANCO_TIPOS_[d.tipo];
  if (!pref) throw new Error('Tipo de archivo no válido.');
  const nombre = String(d.nombre || 'archivo').replace(/[\\/:*?"<>|]/g, '_').slice(0, 120);
  const bytes = Utilities.base64Decode(String(d.base64 || ''));
  if (!bytes.length) throw new Error('El archivo está vacío.');
  if (bytes.length > 25 * 1024 * 1024) throw new Error('El archivo es demasiado grande (máx. 25 MB).');
  const carpeta = bancoCarpeta_(d.mes, true);
  carpeta.createFile(Utilities.newBlob(bytes, 'application/octet-stream', pref + '__' + nombre))
    .setDescription('Subido desde la app por ' + u.email + ' el ' + new Date().toISOString());
  const L = bancoListar_(carpeta);
  const completo = L.extracto.length > 0 && L.remesas.length > 0;
  return { mes: d.mes, extracto: L.extracto, remesas: L.remesas, completo: L.extracto.length > 0 && L.remesas.length > 0 };
};

// Subir un archivo: {mes, tipo: 'extracto'|'remesas', nombre, base64}
PUENTE.bancoSubir = function (d, u) {
  exige_(u, 'cobros', 'editar');
  const pref = BANCO_TIPOS_[d.tipo];
  if (!pref) throw new Error('Tipo de archivo no válido.');
  const nombre = String(d.nombre || 'archivo').replace(/[\\/:*?"<>|]/g, '_').slice(0, 120);
  const bytes = Utilities.base64Decode(String(d.base64 || ''));
  if (!bytes.length) throw new Error('El archivo está vacío.');
  if (bytes.length > 25 * 1024 * 1024) throw new Error('El archivo es demasiado grande (máx. 25 MB).');
  const carpeta = bancoCarpeta_(d.mes, true);
  carpeta.createFile(Utilities.newBlob(bytes, 'application/octet-stream', pref + '__' + nombre))
    .setDescription('Subido desde la app por ' + u.email + ' el ' + new Date().toISOString());
  const L = bancoListar_(carpeta);
  const completo = L.extracto.length > 0 && L.remesas.length > 0;
  // Con los dos archivos: foto de las facturas de Contasimple (desde el 1 de enero del año anterior) para conciliar.
  if (completo) {
    try {
      const anyo = Number(d.mes.slice(0, 4)) - 1;
      const F = PUENTE.facturas({ desde: anyo + '-01-01T00:00:00' }, { email: u.email, direccion: true, permisos: {} });
      const nom = 'FACTURAS__contasimple-' + Utilities.formatDate(new Date(), 'Europe/Madrid', 'yyyy-MM-dd') + '.json';
      const viejo = carpeta.getFilesByName(nom); while (viejo.hasNext()) viejo.next().setTrashed(true);
      carpeta.createFile(nom, JSON.stringify(F), 'application/json');
    } catch (e) { carpeta.createFile('FACTURAS__error.txt', String(e && e.message || e), 'text/plain'); }
    try {
      MailApp.sendEmail({ to: AVISAR_A, subject: 'DHS · Banco de ' + d.mes + ' subido',
        htmlBody: 'Ya están en el Drive (DHS Banco › ' + d.mes + ') el extracto y las remesas del mes. El día 11 se hace la conciliación.' });
    } catch (e) {}
  }
  return { mes: d.mes, extracto: L.extracto, remesas: L.remesas, completo: completo };
};

// Devuelve los archivos del mes (extracto y remesas) en base64 para que la app haga la conciliación.
PUENTE.bancoLeer = function (d, u) {
  exige_(u, 'cobros', 'ver');
  const c = bancoCarpeta_(d.mes, false);
  if (!c) throw new Error('No hay archivos del banco de ' + d.mes + '.');
  const out = [], fs = c.getFiles();
  while (fs.hasNext()) {
    const f = fs.next(), n = f.getName();
    Object.keys(BANCO_TIPOS_).forEach(t => {
      if (n.indexOf(BANCO_TIPOS_[t] + '__') === 0) out.push({ tipo: t, nombre: n.slice(BANCO_TIPOS_[t].length + 2), base64: Utilities.base64Encode(f.getBlob().getBytes()) });
    });
  }
  return { mes: d.mes, archivos: out };
};

// La app ya ha conciliado: guarda el Excel en la carpeta del mes y manda el resumen por correo a Dirección.
PUENTE.bancoConciliado = function (d, u) {
  exige_(u, 'cobros', 'ver');
  const c = bancoCarpeta_(d.mes, true);
  const nom = 'CONCILIACION__' + d.mes + '.xlsx';
  const viejo = c.getFilesByName(nom); while (viejo.hasNext()) viejo.next().setTrashed(true);
  const f = c.createFile(Utilities.newBlob(Utilities.base64Decode(String(d.base64 || '')), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', nom));
  const html = '<p><b>' + (d.cuadra ? '✅ Todo cuadra' : '⚠️ Hay cosas que revisar') + '</b> · conciliación bancaria de ' + d.mes + ' (hecha por ' + u.email + ').</p>'
    + '<pre style="font-family:inherit;white-space:pre-wrap">' + String(d.resumen || '').replace(/[&<>]/g, x => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[x])) + '</pre>'
    + '<p>Excel completo: <a href="' + f.getUrl() + '">' + nom + '</a> (Drive › DHS Banco › ' + d.mes + ')</p>';
  MailApp.sendEmail({ to: AVISAR_A + ',herrerazarzoso@gmail.com', subject: (d.cuadra ? '✅' : '⚠️') + ' DHS · Conciliación bancaria ' + d.mes, htmlBody: html, attachments: [f.getBlob()] });
  return { url: f.getUrl() };
};
