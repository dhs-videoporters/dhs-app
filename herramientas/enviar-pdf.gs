// =====================================================================
// ENVIAR UN PDF POR CORREO desde el Gmail de DHS (10/12/2026). Va en el Apps Script "Programa DHS", después del puente.
// Lo usan los presupuestos propios (ya no salen de Contasimple). {para, asunto, texto, nombre, base64}
// =====================================================================
PUENTE.enviarPdf = function (d, u) {
  exige_(u, 'precios', 'editar');
  const para = String(d.para || '').trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(para)) throw new Error('Correo de destino no válido.');
  const pdf = Utilities.newBlob(Utilities.base64Decode(String(d.base64 || '')), 'application/pdf', String(d.nombre || 'documento.pdf').replace(/[\\/:*?"<>|]/g, '_'));
  if (!pdf.getBytes().length) throw new Error('El PDF está vacío.');
  MailApp.sendEmail({ to: para, subject: String(d.asunto || 'Presupuesto'), body: String(d.texto || ''), name: 'DHS Videoporters',
    replyTo: 'dhsvideoporters@gmail.com', attachments: [pdf] });
  return { enviado: true };
};

// Siguiente número de presupuesto que daría Contasimple (SOLO LECTURA), para seguir la misma serie en la app (10/12/2026).
PUENTE.siguientePresupuestoCS = function (d, u) {
  exige_(u, 'precios', 'editar');
  const tk = csToken_(), f = formatoPresupuesto_(tk);
  return { numero: numero_(cs_(tk, 'get', '/accounting/estimates/nextEstimateNumber/' + f.id)) };
};
