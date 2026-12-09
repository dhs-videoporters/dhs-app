// =====================================================================
// AVISO "CIERRA TUS INTERVENCIONES" (Ángel 09/12/2026). Va en el Apps Script "Programa DHS".
// Cada 2 horas, de lunes a viernes de 9 a 19 h, a cada técnico que tenga intervenciones de días anteriores
// sin cerrar le llega un correo al móvil con la lista y el enlace a cada una. Sigue llegando hasta que las cierre.
// Misma regla que la ventana de recordatorios de la app (js/tecnico.js): cuenta desde el 26/11/2026, no cuenta
// las cerradas (hecho, facturado, cobrado, cancelado, esperando) ni las "a medias" (tengo que volver), ni las que ya
// tienen otra cita para hoy o más adelante.
// Lo llama avisosAdministradores() (activador de cada 10 minutos); aquí se controla que solo envíe cada 2 horas.
// En PRUEBAS no se manda a los técnicos: va a AVISAR_A con "[PRUEBAS]".
// =====================================================================
const CIERRE_DESDE_ = '2026-11-26';
const CIERRE_CADA_H_ = 2;
const CIERRE_CERRADOS_ = ['hecho', 'facturado', 'cobrado', 'cancelado', 'esperando', 'amedias'];
const CIERRE_APP_ = 'https://dhs-videoporters.github.io/dhs-app/';

function avisosCierre_() {
  const ahora = new Date();
  const dia = Number(Utilities.formatDate(ahora, 'Europe/Madrid', 'u'));          // 1 = lunes … 7 = domingo
  const hora = Number(Utilities.formatDate(ahora, 'Europe/Madrid', 'H'));
  if (dia > 5 || hora < 9 || hora > 19) return;
  const props = PropertiesService.getScriptProperties();
  const ult = Number(props.getProperty('cierre_ultimo') || 0);
  if (ahora.getTime() - ult < CIERRE_CADA_H_ * 3600000 - 5 * 60000) return;
  props.setProperty('cierre_ultimo', String(ahora.getTime()));

  const hoy = Utilities.formatDate(ahora, 'Europe/Madrid', 'yyyy-MM-dd');
  const personal = {};
  (pedir_(BASE + '/dhs_personal?pageSize=300').documents || []).forEach(d => { personal[d.name.split('/').pop()] = aJSON_(d.fields || {}); });
  const porTec = {};
  const r = pedir_(BASE + ':runQuery', { method: 'post', payload: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'dhs_trabajos' }],
    where: { fieldFilter: { field: { fieldPath: 'estado' }, op: 'IN', value: { arrayValue: { values: ['nuevo', 'agendado', 'encurso'].map(x => ({ stringValue: x })) } } } } } }) });
  const abiertos = (r || []).filter(x => x.document).map(x => Object.assign(aJSON_(x.document.fields || {}), { _id: x.document.name.split('/').pop() }));
  abiertos.forEach(t => {
    if (t.demo || CIERRE_CERRADOS_.indexOf(t.estado) >= 0) return;
    const citas = (t.citas || []).filter(c => c && c.fecha);
    // técnicos de las citas pasadas (sin personal = todos los de la cita; en ese caso no se avisa a nadie en concreto)
    const pasadas = citas.filter(c => c.fecha < hoy && c.fecha >= CIERRE_DESDE_);
    if (!pasadas.length) return;
    pasadas.forEach(c => (c.personal || []).forEach(pid => {
      if (citas.some(x => x.fecha >= hoy && (x.personal || []).indexOf(pid) >= 0)) return;   // ya tiene otra cita: no es olvido
      const p = personal[pid]; if (!p || !p.email || p.activo === false) return;
      const L = porTec[pid] = porTec[pid] || [];
      if (L.some(x => x.id === t._id)) return;
      L.push({ id: t._id, numero: t.numero || '', dir: [t.direccion || t.nombre || '', t.poblacion || ''].filter(Boolean).join(', '), fecha: c.fecha, estado: t.estado });
    }));
  });
  const pruebas = ENTORNO !== 'oficial';
  Object.keys(porTec).forEach(pid => {
    const p = personal[pid], L = porTec[pid].sort((a, b) => a.fecha.localeCompare(b.fecha));
    const fd = f => f.slice(8, 10) + '/' + f.slice(5, 7);
    const nombre = String(p.nombre || '').split(' ')[0];
    const filas = L.map(x => '<li style="margin-bottom:8px"><b>' + fd(x.fecha) + '</b> · ' + x.dir.replace(/[<>&]/g, '') + (x.numero ? ' (' + x.numero + ')' : '')
      + ' — <a href="' + CIERRE_APP_ + '#t/' + encodeURIComponent(x.id) + '/' + x.fecha + '">cerrarla</a></li>').join('');
    const html = '<p>Hola ' + nombre + ',</p><p>Tienes <b>' + L.length + ' intervenci' + (L.length === 1 ? 'ón' : 'ones') + ' sin cerrar</b> en la app:</p><ul>' + filas + '</ul>'
      + '<p>Entra en cada una y pulsa <b>Hecho</b> (con lo que has hecho) o <b>Tengo que volver</b>. Este aviso te llegará cada 2 horas hasta que estén cerradas.</p><p>Gracias.<br>DHS Videoporters</p>';
    const texto = 'Hola ' + nombre + ', tienes ' + L.length + ' intervenciones sin cerrar en la app:\n' + L.map(x => '- ' + fd(x.fecha) + ' · ' + x.dir).join('\n') + '\nEntra en la app y ciérralas. Este aviso llega cada 2 horas hasta que estén cerradas.';
    try {
      MailApp.sendEmail({ to: pruebas ? AVISAR_A : p.email, subject: (pruebas ? '[PRUEBAS · iría a ' + p.email + '] ' : '') + '⚠️ Tienes ' + L.length + ' intervenci' + (L.length === 1 ? 'ón' : 'ones') + ' sin cerrar',
        body: texto, htmlBody: html, name: FIRMA, replyTo: AVISAR_A });
    } catch (e) { Logger.log('Aviso cierre ' + pid + ': ' + e); }
  });
}
