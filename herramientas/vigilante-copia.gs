// =====================================================================
// VIGILANTE DE LA COPIA (Ángel 10/12/2026). Lo llama avisosAdministradores() (cada 10 minutos).
// Cada mañana, a partir de las 9, comprueba que existe la copia de la noche anterior en Drive «DHS · Copias app».
// Si no está (o es de hace más de 30 horas), manda UN correo a la oficina y a Ángel. Así se detecta también
// el caso en que la copia ni siquiera arranca (sin error no llegaría ningún aviso).
// =====================================================================
const VIGILA_A_ = 'dhsvideoporters@gmail.com,herrerazarzoso@gmail.com';
function vigilarCopia_() {
  const ahora = new Date();
  if (Number(Utilities.formatDate(ahora, 'Europe/Madrid', 'H')) < 9) return;
  const hoy = Utilities.formatDate(ahora, 'Europe/Madrid', 'yyyy-MM-dd');
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('vigila_copia') === hoy) return;          // una vez al día
  props.setProperty('vigila_copia', hoy);
  const it = carpeta_().getFiles(); let ult = null;
  while (it.hasNext()) { const f = it.next(); if (f.getName().indexOf('copia-') >= 0 && (!ult || f.getDateCreated() > ult.getDateCreated())) ult = f; }
  const horas = ult ? (ahora.getTime() - ult.getDateCreated().getTime()) / 3600000 : 9999;
  if (horas <= 30 && ult.getSize() > 100 * 1024) return;          // hay copia de anoche y no está vacía
  const que = !ult ? 'No hay ninguna copia en la carpeta «' + CARPETA + '».'
    : horas > 30 ? 'La última copia es de hace ' + Math.round(horas) + ' horas (' + ult.getName() + ').'
    : 'La copia de anoche está casi vacía (' + Math.round(ult.getSize() / 1024) + ' KB).';
  MailApp.sendEmail({ to: VIGILA_A_, subject: '⚠️ DHS App: anoche NO se hizo la copia de seguridad',
    body: que + '\n\nRevisar en script.google.com › Programa DHS › Activadores que exista «copiaSemanal» y en Ejecuciones si ha dado error. '
      + 'Mientras tanto se puede descargar una copia a mano desde la app: Ajustes › Copias › Descargar.\n\nDHS App' });
}
