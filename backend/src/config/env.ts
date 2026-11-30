/* =============================================================================
 * config/env.ts · Configuración del servidor (lee y valida el archivo .env)
 * -----------------------------------------------------------------------------
 * ¿Qué hace?
 *   1. Carga backend/.env en process.env (con dotenv).
 *   2. Si FCM_KEY_FILE apunta al JSON de Firebase, copia de ahí los datos de push.
 *   3. Valida TODAS las variables con zod: tipo, valores por omisión y reglas.
 *      Si algo falta o está mal, imprime el error y el servidor NO arranca.
 *   4. Exporta "env": un objeto ya limpio y con tipos para usar en todo el proyecto.
 *
 * Lo importan casi todos los archivos: server.ts, database.ts, cors.ts, storage.ts,
 * mail.service.ts, push.service.ts, token.service.ts, daily.job.ts, etc.
 * Para ver todas las variables con ejemplos: backend/.env.example.
 * ========================================================================== */

// 'dotenv/config': al importarse, lee el archivo .env y mete cada línea CLAVE=valor en process.env.
// No exporta nada; solo se importa por ese efecto.
import 'dotenv/config';

// readFileSync: lee un archivo del disco de forma síncrona (aquí, el JSON de Firebase).
import { readFileSync } from 'node:fs';

// path: utilidades de rutas de archivos. path.resolve convierte una ruta relativa en absoluta.
import path from 'node:path';

// z (zod): librería para describir y validar datos. Aquí define cómo debe ser cada variable del .env.
import { z } from 'zod';

/* Variables de entorno validadas al arrancar: si falta algo obligatorio, el servidor no inicia. */

// secret(nombre): regla reutilizable para secretos → texto de al menos 32 caracteres.
// Si es más corto, el mensaje dice cómo generar uno (npm run secrets → config/generate-secrets.ts).
const secret = (name: string) =>
  z.string().min(32, `${name} debe tener al menos 32 caracteres (usa: npm run secrets)`);

/*
 * schema: la "forma" esperada de process.env.
 * - z.enum([...])        → solo acepta esos valores.
 * - z.coerce.number()    → el .env siempre es texto; coerce lo convierte a número.
 * - .int().positive()    → entero mayor que 0.
 * - .default(x)          → si la variable no está en el .env, se usa x.
 * - .min(1, 'mensaje')   → obligatoria (no puede estar vacía).
 */
const schema = z.object({
  // Ambiente: development (tu compu), test (pruebas automáticas) o production (Render).
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  // Puerto donde escucha la API (server.ts).
  PORT: z.coerce.number().int().positive().default(3000),
  // Dirección de PostgreSQL: postgres://usuario:contraseña@host:5432/base (database.ts).
  DATABASE_URL: z.string().min(1, 'Falta DATABASE_URL'),
  // Secretos para firmar los tokens de sesión (token.service.ts). Deben ser distintos entre sí.
  JWT_ACCESS_SECRET: secret('JWT_ACCESS_SECRET'),
  JWT_REFRESH_SECRET: secret('JWT_REFRESH_SECRET'),
  // Duración del token de acceso ("15m" = 15 minutos).
  JWT_ACCESS_TTL: z.string().default('15m'),
  // Días que dura la sesión guardada (refresh token) antes de pedir login otra vez.
  JWT_REFRESH_DAYS: z.coerce.number().int().positive().default(30),
  // Intentos de login fallidos antes de bloquear la cuenta, y minutos de bloqueo (auth.service.ts).
  LOGIN_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
  LOGIN_LOCK_MINUTES: z.coerce.number().int().positive().default(15),
  // Revisiones de contraseña a la vez (cada una ~19 MiB) y cuántas pueden esperar en fila (password.service.ts)
  PASSWORD_HASH_CONCURRENCY: z.coerce.number().int().positive().default(2),
  PASSWORD_QUEUE_MAX: z.coerce.number().int().positive().default(200),
  // Minutos que vale la contraseña temporal / enlace de recuperación.
  PASSWORD_RESET_MINUTES: z.coerce.number().int().positive().default(60),
  // Límite de peticiones (middlewares/rate-limit.ts).
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(600), // por IP, sin sesión (con sesión: 3,000 por persona)
  RATE_LIMIT_LOGIN_MAX: z.coerce.number().int().positive().default(20),
  // Sitios que pueden llamar a la API desde el navegador, separados por coma (cors.ts).
  CORS_ORIGINS: z.string().default(''),
  APP_RESET_URL: z.string().default('http://localhost:5500/admin/#/login'), // el panel abre «Crea tu nueva contraseña» con ?token=
  // Enlace de la app Homiz para los clientes (crear o recuperar contraseña: ?reset=<código>&email=)
  APP_CLIENT_URL: z.string().default('http://localhost:5600/'),
  // Sitio público (para enlazar el aviso de privacidad y «Eliminar mi cuenta» desde la app). Vacío = el del panel (APP_RESET_URL).
  SITE_URL: z.string().default(''),
  // Carpeta donde se guardan los correos cuando MAIL_DRIVER=outbox (mail.service.ts).
  MAIL_OUTBOX_DIR: z.string().default('outbox'),
  // Correo: «outbox» guarda cada correo como archivo (desarrollo); «smtp» lo envía (p. ej. Gmail con contraseña de aplicación);
  // «brevo» lo envía por la API HTTPS de Brevo (sirve en servidores que bloquean SMTP, como el plan gratuito de Render).
  MAIL_DRIVER: z.enum(['outbox', 'smtp', 'brevo']).default('outbox'),
  // Llave de la API de Brevo (Settings → SMTP & API → API Keys). Solo con MAIL_DRIVER=brevo.
  BREVO_API_KEY: z.string().default(''),
  // Datos del servidor de correo SMTP.
  SMTP_HOST: z.string().default('smtp.gmail.com'),
  SMTP_PORT: z.coerce.number().int().positive().default(465),
  SMTP_USER: z.string().default(''),
  SMTP_PASS: z.string().default(''),
  // Remitente que ve la persona ("Zugar <correo@...>"). Vacío = SMTP_USER.
  MAIL_FROM: z.string().default(''),
  // Dirección pública de la API (para armar enlaces a /api/v1/files/... en modo local).
  API_PUBLIC_URL: z.string().default('http://localhost:3000'),
  // Dónde se guardan fotos y PDF: carpeta local o Cloudflare R2 (storage.ts).
  STORAGE_DRIVER: z.enum(['local', 'r2']).default('local'),
  STORAGE_LOCAL_DIR: z.string().default('uploads'),
  // Minutos que vale un enlace firmado para ver o subir un archivo.
  STORAGE_URL_MINUTES: z.coerce.number().int().positive().default(15),
  // Credenciales del bucket de Cloudflare R2 (solo si STORAGE_DRIVER=r2).
  R2_ACCOUNT_ID: z.string().default(''),
  R2_ACCESS_KEY_ID: z.string().default(''),
  R2_SECRET_ACCESS_KEY: z.string().default(''),
  R2_BUCKET: z.string().default(''),
  // Push: "mock" no envía nada (desarrollo); "fcm" usa Firebase (push.service.ts).
  PUSH_DRIVER: z.enum(['mock', 'fcm']).default('mock'),
  // Ruta al JSON de la cuenta de servicio de Firebase (ej. firebase-key.json) o los datos sueltos.
  FCM_KEY_FILE: z.string().default(''),
  FCM_PROJECT_ID: z.string().default(''),
  FCM_CLIENT_EMAIL: z.string().default(''),
  FCM_PRIVATE_KEY: z.string().default(''),
  // Tareas diarias (jobs/daily.job.ts): encendidas o no, y a qué hora (formato cron: "0 7 * * *" = 7:00 diario).
  JOBS_ENABLED: z.enum(['true', 'false']).default('true'),
  JOBS_CRON: z.string().default('0 7 * * *'),
  // Zona horaria del negocio (fechas de vencimiento, horarios de visita).
  TZ_APP: z.string().default('America/Cancun'),
  // Solicitudes sin broker: prioridad del asesor de la casa, espera de administración en el pool y aviso a la dueña
  // (services/lead-window.service.ts)
  LEAD_PRIORITY_MINUTES: z.coerce.number().int().positive().default(120),
  LEAD_ADMIN_WAIT_MINUTES: z.coerce.number().int().nonnegative().default(30),
  LEAD_ESCALATE_MINUTES: z.coerce.number().int().positive().default(240),
  // Ubicación de las casas (enlace de Google Maps → coordenadas). Sin clave se usa Nominatim (OpenStreetMap).
  // (services/maps.service.ts)
  GOOGLE_MAPS_API_KEY: z.string().default(''),
  NOMINATIM_URL: z.string().default('https://nominatim.openstreetmap.org'),
})
  /*
   * .refine(condición, { message }): reglas que involucran VARIAS variables a la vez.
   * Si la condición da false, la validación falla con ese mensaje.
   */
  // Si se eligió R2, deben estar sus 4 credenciales.
  .refine((e) => e.STORAGE_DRIVER !== 'r2' || (e.R2_ACCOUNT_ID && e.R2_ACCESS_KEY_ID && e.R2_SECRET_ACCESS_KEY && e.R2_BUCKET), {
    message: 'Con STORAGE_DRIVER=r2 se requieren R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY y R2_BUCKET',
  })
  // Si se envía correo real, hacen falta usuario y contraseña SMTP.
  .refine((e) => e.MAIL_DRIVER !== 'smtp' || (e.SMTP_USER && e.SMTP_PASS), {
    message: 'Con MAIL_DRIVER=smtp se requieren SMTP_USER y SMTP_PASS (en Gmail, una contraseña de aplicación)',
  })
  // Con Brevo hacen falta la llave y el remitente (un correo verificado en Brevo).
  .refine((e) => e.MAIL_DRIVER !== 'brevo' || (e.BREVO_API_KEY && /@/.test(e.MAIL_FROM || e.SMTP_USER)), {
    message: 'Con MAIL_DRIVER=brevo se requieren BREVO_API_KEY y MAIL_FROM (remitente verificado en Brevo)',
  })
  // Si se usa Firebase, hacen falta sus 3 datos (o el archivo, que los llena más abajo).
  .refine((e) => e.PUSH_DRIVER !== 'fcm' || (e.FCM_PROJECT_ID && e.FCM_CLIENT_EMAIL && e.FCM_PRIVATE_KEY), {
    message: 'Con PUSH_DRIVER=fcm se requiere FCM_KEY_FILE (JSON de Firebase) o FCM_PROJECT_ID, FCM_CLIENT_EMAIL y FCM_PRIVATE_KEY',
  })
  /* Producción: nada de configuración de pruebas (ver docs/produccion.md) */
  // En producción no se permiten comodines en CORS.
  .refine((e) => e.NODE_ENV !== 'production' || !e.CORS_ORIGINS.includes('*'), {
    message: 'En producción CORS_ORIGINS lleva los dominios exactos (sin «*»), p. ej. https://zugar.com.mx,https://app.zugar.com.mx',
  })
  // En producción la API debe tener https.
  .refine((e) => e.NODE_ENV !== 'production' || /^https:\/\//.test(e.API_PUBLIC_URL), { message: 'En producción API_PUBLIC_URL debe empezar con https://' })
  // En producción: archivos en R2 y correos reales (SMTP o Brevo).
  .refine((e) => e.NODE_ENV !== 'production' || (e.STORAGE_DRIVER === 'r2' && e.MAIL_DRIVER !== 'outbox'), {
    message: 'En producción los archivos van en R2 (STORAGE_DRIVER=r2) y los correos se envían de verdad (MAIL_DRIVER=smtp o brevo)',
  })
  // Los dos secretos de JWT no pueden ser iguales.
  .refine((e) => e.JWT_ACCESS_SECRET !== e.JWT_REFRESH_SECRET, { message: 'JWT_ACCESS_SECRET y JWT_REFRESH_SECRET deben ser distintos' })
  // En producción la conexión a la base debe ir cifrada.
  .refine((e) => e.NODE_ENV !== 'production' || !/[?&]sslmode=disable/.test(e.DATABASE_URL), { message: 'En producción la conexión a PostgreSQL debe ir cifrada (sin sslmode=disable)' });

/* Firebase: en lugar de copiar los datos a .env, FCM_KEY_FILE puede apuntar al JSON de la cuenta de servicio
   (Firebase → Configuración del proyecto → Cuentas de servicio → Generar nueva clave privada). */
// Esto corre ANTES de validar, para que los datos leídos del JSON ya estén en process.env.
if (process.env.FCM_KEY_FILE) {
  try {
    // Lee el archivo (ej. backend/firebase-key.json) y lo convierte de texto JSON a objeto.
    const key = JSON.parse(readFileSync(path.resolve(process.env.FCM_KEY_FILE), 'utf8')) as Record<string, string>;
    // "||=" asigna solo si la variable está vacía: lo que ya venga en el .env tiene prioridad.
    process.env.FCM_PROJECT_ID ||= key.project_id;
    process.env.FCM_CLIENT_EMAIL ||= key.client_email;
    process.env.FCM_PRIVATE_KEY ||= key.private_key;
  } catch {
    // No existe el archivo o no es JSON válido → se detiene el servidor con un mensaje claro.
    console.error(`No se pudo leer FCM_KEY_FILE (${process.env.FCM_KEY_FILE}). Revisa la ruta del archivo de Firebase.`);
    process.exit(1);
  }
}

// safeParse: valida sin lanzar excepción; devuelve { success, data } o { success: false, error }.
const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  // prettifyError arma un texto legible con cada variable que falló y por qué.
  console.error('Configuración inválida:\n' + z.prettifyError(parsed.error));
  process.exit(1);
}

/**
 * env: la configuración final que importan los demás archivos.
 * - ...parsed.data → todas las variables ya validadas (con números como números, etc.).
 * - corsOrigins    → CORS_ORIGINS convertida en lista: "a, b," → ["a", "b"] (trim quita espacios, filter(Boolean) quita vacíos).
 * - isProduction   → atajo: true si NODE_ENV es "production".
 * - isTest         → atajo: true si NODE_ENV es "test" (pruebas automáticas).
 */
export const env = {
  ...parsed.data,
  corsOrigins: parsed.data.CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean),
  isProduction: parsed.data.NODE_ENV === 'production',
  isTest: parsed.data.NODE_ENV === 'test',
};
