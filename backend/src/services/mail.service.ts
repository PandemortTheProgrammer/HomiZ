/* =============================================================================
 * services/mail.service.ts · Envío de correos
 * -----------------------------------------------------------------------------
 * Exporta sendMail(mensaje). La usan: auth.service.ts (contraseña temporal,
 * recuperación), lead.service.ts (confirmación de solicitudes) y otros.
 * ========================================================================== */

// mkdir: crea carpetas. writeFile: escribe archivos (para el modo "outbox").
import { mkdir, writeFile } from 'node:fs/promises';

// path: armar rutas de archivos.
import path from 'node:path';

// nodemailer: librería para enviar correo por SMTP. Transporter: el "cartero" ya configurado.
import nodemailer, { type Transporter } from 'nodemailer';

// env: MAIL_DRIVER, SMTP_*, MAIL_FROM, MAIL_OUTBOX_DIR, isTest.
import { env } from '../config/env.js';

// logger: registra envíos y fallos.
import { logger } from '../config/logger.js';

/*
 * Envío de correos.
 * - MAIL_DRIVER=smtp: se envía de verdad por SMTP (Gmail: smtp.gmail.com, puerto 465, con una «contraseña de aplicación»).
 * - MAIL_DRIVER=brevo: se envía por la API HTTPS de Brevo (BREVO_API_KEY + MAIL_FROM verificado). Para servidores que
 *   bloquean SMTP, como el plan gratuito de Render.
 * - MAIL_DRIVER=outbox (por omisión): cada correo se guarda como archivo en MAIL_OUTBOX_DIR para revisarlo en desarrollo.
 * En pruebas se guarda en memoria (sentMail).
 */
// MailMessage: un correo.
export interface MailMessage {
  to: string;      // destinatario
  subject: string; // asunto
  text: string;    // cuerpo en texto plano (con saltos de línea)
  /** Enlace principal: en el correo HTML se muestra como botón */
  action?: { label: string; url: string };
}

// sentMail: los últimos 50 correos "enviados" (lo leen las pruebas automáticas).
export const sentMail: MailMessage[] = [];

// transport: conexión SMTP, se crea una sola vez y se reutiliza.
let transport: Transporter | null = null;
// smtp() → el transporter configurado con los datos del .env.
//   secure: true en el puerto 465 (SSL directo).
//   *Timeout: límites de espera en milisegundos para no quedarse colgado.
function smtp(): Transporter {
  transport ??= nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_PORT === 465,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });
  return transport;
}

// escape(texto): convierte & < > " en entidades HTML para que el texto no rompa ni inyecte HTML.
const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Versión HTML sencilla: el texto con saltos de línea y el enlace principal como botón. */
function html(m: MailMessage): string {
  const body = escape(m.text).replace(/\n/g, '<br>');
  const button = m.action
    ? `<p style="margin:24px 0"><a href="${escape(m.action.url)}" style="background:#1F5BDB;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600">${escape(m.action.label)}</a></p>`
    : '';
  return `<div style="font-family:Arial,sans-serif;font-size:15px;color:#1B2A44;max-width:560px">${body}${button}<p style="color:#5A6A82;font-size:13px">Inmobiliaria Zugar · Homiz</p></div>`;
}

/** Esperas entre intentos: una caída breve de la red no debe perder el correo con la contraseña temporal. */
// 3 s, 15 s y 60 s → hasta 4 intentos en total.
const RETRY_MS = [3_000, 15_000, 60_000];

// sender(): remitente separado en nombre y correo. "Zugar <a@b.com>" → { name: 'Zugar', email: 'a@b.com' }.
function sender(): { name: string; email: string } {
  const from = env.MAIL_FROM || `Inmobiliaria Zugar <${env.SMTP_USER}>`;
  const m = from.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  return m ? { name: m[1] || 'Inmobiliaria Zugar', email: m[2].trim() } : { name: 'Inmobiliaria Zugar', email: from.trim() };
}

// brevo(mensaje): envía por la API HTTPS de Brevo (POST https://api.brevo.com/v3/smtp/email).
// Funciona donde el servidor bloquea los puertos de correo (plan gratuito de Render). Si Brevo responde error, lanza
// uno con el mismo formato que nodemailer (responseCode) para que deliver() decida si reintenta.
async function brevo(message: MailMessage): Promise<void> {
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ sender: sender(), to: [{ email: message.to }], subject: message.subject, textContent: message.text, htmlContent: html(message) }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) {
    // 400/401/403: datos o llave rechazados (no se reintenta); 429 y 5xx: pasajeros (se reintenta).
    const permanent = res.status < 500 && res.status !== 429;
    throw Object.assign(new Error(`Brevo respondió ${res.status}: ${(await res.text()).slice(0, 300)}`), {
      code: permanent ? 'EENVELOPE' : 'EBREVO',
    });
  }
}

// deliver(mensaje): envía (SMTP o Brevo) con reintentos. Nunca lanza error (solo registra).
async function deliver(message: MailMessage): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      if (env.MAIL_DRIVER === 'brevo') await brevo(message);
      // from: MAIL_FROM o, si está vacío, "Inmobiliaria Zugar <SMTP_USER>".
      else await smtp().sendMail({ from: env.MAIL_FROM || `Inmobiliaria Zugar <${env.SMTP_USER}>`, to: message.to, subject: message.subject, text: message.text, html: html(message) });
      logger.info({ subject: message.subject, attempt: attempt + 1 }, 'Correo enviado');
      return;
    } catch (err) {
      const e = err as { code?: string; responseCode?: number; message: string };
      // Clave o destinatario rechazados: repetir no lo arregla
      const permanent = e.code === 'EAUTH' || e.code === 'EENVELOPE' || (e.responseCode ?? 0) >= 500;
      if (permanent || attempt === RETRY_MS.length) {
        logger.error({ err: e.message, code: e.code, subject: message.subject, attempts: attempt + 1 }, 'No se pudo enviar el correo');
        return;
      }
      logger.warn({ err: e.message, code: e.code, subject: message.subject, attempt: attempt + 1 }, 'Falló el envío del correo; se reintenta');
      // Espera antes del siguiente intento.
      await new Promise((ok) => setTimeout(ok, RETRY_MS[attempt]));
    }
  }
}

/** No lanza error ni hace esperar a quien llama: el correo sale aparte y, si falla, se reintenta y se registra. */
export async function sendMail(message: MailMessage): Promise<void> {
  // Guarda en memoria (máximo 50; shift quita el más viejo).
  sentMail.push(message);
  if (sentMail.length > 50) sentMail.shift();
  // En pruebas no se envía nada.
  if (env.isTest) return;
  if (env.MAIL_DRIVER === 'smtp' || env.MAIL_DRIVER === 'brevo') {
    // "void": se lanza el envío sin esperarlo (la petición HTTP responde ya).
    void deliver(message);
    return;
  }
  // Modo outbox: guarda el correo como .txt en la carpeta (nombre = fecha y hora sin ":" ni ".").
  const dir = path.resolve(env.MAIL_OUTBOX_DIR);
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}.txt`);
  await writeFile(file, `Para: ${message.to}\nAsunto: ${message.subject}\n\n${message.text}\n`, 'utf8');
  logger.info({ file: path.basename(file) }, 'Correo de desarrollo guardado en la bandeja local (MAIL_DRIVER=outbox)');
}
