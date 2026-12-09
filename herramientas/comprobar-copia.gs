// =====================================================================
// SIMULACRO DE COPIA (09/12/2026): abre la última copia automática del Drive y la compara con la base de datos en vivo.
// Solo lee. Ejecutar "comprobarCopia" desde el editor y mirar el registro de ejecución.
// =====================================================================
function comprobarCopia() {
  const it = carpeta_().getFiles(); let ult = null;
  while (it.hasNext()) { const f = it.next(); if (f.getName().indexOf('copia-') >= 0 && (!ult || f.getDateCreated() > ult.getDateCreated())) ult = f; }
  if (!ult) { Logger.log('❌ No hay ninguna copia en la carpeta'); return; }
  const copia = JSON.parse(ult.getBlob().getDataAsString());
  const horas = Math.round((Date.now() - ult.getDateCreated().getTime()) / 3600000);
  Logger.log('Última copia: ' + ult.getName() + ' · hace ' + horas + ' h · ' + Math.round(ult.getSize() / 1024) + ' KB');
  let total = 0, malas = 0;
  listarColecciones_('').forEach(col => {
    const vivos = listarDocs_(col).length, enCopia = Object.keys((copia.datos || {})[col] || {}).length;
    total += enCopia;
    const nota = !(col in (copia.datos || {})) ? '❌ NO ESTÁ EN LA COPIA' : vivos === enCopia ? '✔' : '≈ (cambios desde la copia: ' + (vivos - enCopia) + ')';
    if (nota[0] === '❌') malas++;
    Logger.log(col + ': ahora ' + vivos + ' · en la copia ' + enCopia + ' ' + nota);
  });
  Logger.log((malas ? '❌ ' + malas + ' colección(es) sin copiar' : '✔ Todas las colecciones están en la copia') + ' · ' + total + ' documentos en la copia');
}
