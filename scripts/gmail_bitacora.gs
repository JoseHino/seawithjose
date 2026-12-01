/**
 * Parte de condiciones del mar · Apps Script de Gmail (cuenta de Jose)
 *
 * Hace tres cosas:
 *  1. Cada 5 minutos busca los correos enviados a la dirección +bitacora y, por cada uno, pide a GitHub un borrador
 *     (evento «revista» de revista-borrador.yml). Lo escrito en el correo llega a la IA como notas.
 *     Si el asunto lleva un número (2026-11-05) se usa; si no, sale un número especial con la fecha de hoy.
 *     Solo hace caso a los correos que manda Jose (REMITENTE); el resto los marca y no hace nada.
 *  2. Los lunes, a partir de las 05:00 de Madrid, pide el borrador de la semana (evento «revista» con auto=true)
 *     una sola vez. Es el arranque principal: los cron de GitHub llegan con muchas horas de retraso.
 *  3. Página web con el botón «Aprobar y enviar» (doGet): el enlace de la incidencia y de la vista previa la abre
 *     con ?n=<número>&v=<versión>; al pulsar el botón lanza el evento «revista-aprobar» y GitHub publica y
 *     programa el envío en Brevo (lunes 13:30; si ya ha pasado esa hora, sale en el momento).
 *
 * Necesita, en Configuración del proyecto → Propiedades del script, GITHUB_TOKEN = un token de GitHub con
 * permiso «Contents: Read and write» solo en el repositorio JoseHino/seawithjose.
 *
 * Puesta en marcha:
 *  - Pegar este código, guardar, elegir la función «configurar» y pulsar Ejecutar (pide permisos).
 *  - Implementar → Nueva implementación → tipo «Aplicación web»; Ejecutar como: «Yo»; Quién tiene acceso:
 *    «Solo yo» (así solo Jose, con su cuenta de Google, puede aprobar). Copiar la URL que acaba en /exec y
 *    guardarla en GitHub como variable del repositorio REVISTA_APROBAR_URL.
 *  - Si se cambia el código después: Implementar → Gestionar implementaciones → editar (lápiz) → Versión: nueva
 *    (así la URL no cambia).
 */

const DIRECCION = 'josemariahf612+bitacora@gmail.com';
const REMITENTE = 'josemariahf612@gmail.com';
const REPO = 'JoseHino/seawithjose';
const ETIQUETA = 'Bitacora-pedido';
const HORA_LUNES = 5;   // a partir de esta hora de Madrid se pide el borrador del lunes

function despachar(evento, datos) {
  const token = PropertiesService.getScriptProperties().getProperty('GITHUB_TOKEN');
  if (!token) throw new Error('Falta GITHUB_TOKEN en las propiedades del script.');
  return UrlFetchApp.fetch('https://api.github.com/repos/' + REPO + '/dispatches', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' },
    payload: JSON.stringify({ event_type: evento, client_payload: datos })
  });
}

function borradorDelLunes() {
  const props = PropertiesService.getScriptProperties();
  const ahora = new Date();
  const hoy = Utilities.formatDate(ahora, 'Europe/Madrid', 'yyyy-MM-dd');
  const diaSemana = Utilities.formatDate(ahora, 'Europe/Madrid', 'u');        // 1 = lunes
  const hora = Number(Utilities.formatDate(ahora, 'Europe/Madrid', 'H'));
  if (diaSemana !== '1' || hora < HORA_LUNES || props.getProperty('LUNES_PEDIDO') === hoy) return;
  const r = despachar('revista', { numero: hoy, notas: '', auto: true });
  if (r.getResponseCode() === 204) {
    props.setProperty('LUNES_PEDIDO', hoy);
    console.log('Borrador del lunes pedido: ' + hoy);
  } else {
    console.error('GitHub contestó ' + r.getResponseCode() + ': ' + r.getContentText());   // se reintenta en 5 min
  }
}

function revisar() {
  borradorDelLunes();
  const etiqueta = GmailApp.getUserLabelByName(ETIQUETA) || GmailApp.createLabel(ETIQUETA);
  const hilos = GmailApp.search('to:' + DIRECCION + ' -label:' + ETIQUETA + ' newer_than:2d');
  hilos.forEach(function (hilo) {
    const mensajes = hilo.getMessages().filter(function (m) {
      return (m.getTo() + ' ' + m.getCc()).toLowerCase().indexOf(DIRECCION) >= 0;
    });
    const m = mensajes[mensajes.length - 1];
    if (!m || m.getFrom().toLowerCase().indexOf(REMITENTE) < 0) {
      hilo.addLabel(etiqueta);                       // de otra persona: no se hace nada
      return;
    }
    const asunto = m.getSubject() || '';
    const cuerpo = (m.getPlainBody() || '').split(/\n>|\nEl .+escribió:|\nOn .+wrote:/)[0].trim().slice(0, 3000);
    const encontrado = asunto.match(/\d{4}-\d{2}-(?:\d{2}|[12])\b/);
    const numero = encontrado ? encontrado[0] : Utilities.formatDate(new Date(), 'Europe/Madrid', 'yyyy-MM-dd');
    const r = despachar('revista', { numero: numero, notas: (asunto + '\n' + cuerpo).trim() });
    if (r.getResponseCode() === 204) {
      hilo.addLabel(etiqueta);
      console.log('Borrador pedido: ' + numero);
    } else {
      console.error('GitHub contestó ' + r.getResponseCode() + ': ' + r.getContentText());   // se reintenta en 5 min
    }
  });
}

function configurar() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('revisar').timeBased().everyMinutes(5).create();
  revisar();
}

// ───────────── Botón «Aprobar y enviar» ─────────────
function esc_(t) {
  return String(t || '').replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function doGet(e) {
  const p = (e && e.parameter) || {};
  const n = String(p.n || '');
  const v = String(p.v || '');
  let cuerpo;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(n) || !/^\d+$/.test(v)) {
    cuerpo = '<h1>Enlace incompleto</h1><p>Abre el botón desde la incidencia del borrador.</p>';
  } else {
    const vista = 'https://seawithjose.es/revista/borradores/' + n + '-v' + v + '-es.html';
    cuerpo =
      '<p class="eti">Parte de condiciones del mar</p>' +
      '<h1>Nº ' + esc_(n) + ' · versión ' + esc_(v) + '</h1>' +
      '<p>Al aprobarlo se publica en la web y se programa el envío para el lunes a las 13:30 ' +
      '(si ya ha pasado esa hora, sale en el momento).</p>' +
      '<p><a href="' + vista + '" target="_blank">Ver la vista previa</a></p>' +
      '<button id="b" onclick="aprobar()">Aprobar y enviar</button>' +
      '<p id="m"></p>' +
      '<script>function aprobar(){var b=document.getElementById("b"),m=document.getElementById("m");' +
      'b.disabled=true;b.textContent="Enviando…";' +
      'google.script.run.withSuccessHandler(function(t){b.textContent="Aprobado";m.textContent=t;})' +
      '.withFailureHandler(function(err){b.disabled=false;b.textContent="Aprobar y enviar";m.textContent="No ha funcionado: "+err.message;})' +
      '.aprobar(' + JSON.stringify(n) + ',' + JSON.stringify(v) + ');}</script>';
  }
  const html = '<!doctype html><html lang="es"><head><meta charset="utf-8"><style>' +
    'body{font:16px/1.5 Arial,Helvetica,sans-serif;color:#0B2D52;max-width:520px;margin:40px auto;padding:0 20px}' +
    '.eti{font-size:12px;letter-spacing:1px;text-transform:uppercase;color:#6b7280;margin:0}' +
    'h1{font-size:26px;margin:4px 0 14px}a{color:#0B2D52}' +
    'button{font:bold 17px Arial,sans-serif;background:#FFC20E;color:#0B2D52;border:0;border-radius:6px;padding:14px 26px;cursor:pointer}' +
    'button:disabled{opacity:.6;cursor:default}#m{margin-top:14px}' +
    '</style></head><body>' + cuerpo + '</body></html>';
  return HtmlService.createHtmlOutput(html).setTitle('Aprobar el Parte del mar')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function aprobar(n, v) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(n) || !/^\d+$/.test(v)) throw new Error('Número o versión no válidos.');
  const r = despachar('revista-aprobar', { numero: n, version: v });
  if (r.getResponseCode() !== 204) throw new Error('GitHub contestó ' + r.getResponseCode() + ': ' + r.getContentText());
  return 'Hecho. En un par de minutos se publica y verás la confirmación en la incidencia de GitHub.';
}
