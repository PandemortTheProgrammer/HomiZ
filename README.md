# HomiZ · Inmobiliaria Zugar

Sistema para la inmobiliaria Zugar: un cliente pide una visita a una casa, el broker la confirma, la dueña la renta y administración registra los pagos.

| Parte | Carpeta | Tecnología | En línea |
|---|---|---|---|
| App móvil (clientes, inquilinos y brokers) | `mobile/` | Flutter + Riverpod + Dio | APK de Android |
| API REST | `backend/` | Node.js + Express + TypeScript + PostgreSQL | https://api.zugar.com.mx/api/v1 |
| Sitio público y panel administrativo | `web/` | React + TypeScript + Vite + Tailwind | https://zugar.com.mx y https://zugar.com.mx/admin/ |

La app y el panel solo hablan con la API; la API es la única que usa la base de datos.

## Requisitos

- Node.js 20 o más reciente
- Flutter con Dart 3.13 o más reciente
- PostgreSQL 16 (o Docker para levantarlo con `docker compose`)
- Android Studio o un teléfono Android para correr la app

## Instalación y ejecución local

### 1. Base de datos

Con Docker, desde la raíz del proyecto:

```bash
docker compose up -d
```

Esto crea la base `homiz` con usuario `homiz` y contraseña `homiz_dev` en el puerto 5432. Si tienes PostgreSQL instalado, crea una base llamada `homiz`.

### 2. API (`backend/`)

```bash
cd backend
npm install
cp .env.example .env        # en Windows: copy .env.example .env
npm run secrets             # imprime JWT_ACCESS_SECRET y JWT_REFRESH_SECRET: pégalos en .env
```

En `.env` ajusta `DATABASE_URL` a tu base, por ejemplo `postgres://homiz:homiz_dev@localhost:5432/homiz`. El resto de los valores de `.env.example` funciona para desarrollo: archivos en disco (`STORAGE_DRIVER=local`), correos guardados en `outbox/` (`MAIL_DRIVER=outbox`) y avisos push simulados (`PUSH_DRIVER=mock`).

```bash
npm run db:setup            # crea las tablas y carga los datos de ejemplo
npm run dev                 # API en http://localhost:3000/api/v1
```

Comprueba que responde en http://localhost:3000/api/v1/health.

### 3. Sitio y panel (`web/`)

```bash
cd web
npm install
npm run dev                 # sitio en http://localhost:5500 y panel en http://localhost:5500/admin/
```

### 4. App móvil (`mobile/`)

```bash
cd mobile
flutter pub get
flutter run --dart-define=API_URL=http://10.0.2.2:3000/api/v1
```

`10.0.2.2` es tu computadora vista desde el emulador de Android. En un teléfono físico usa la IP de tu computadora en la red Wi-Fi.

Para ver la app sin levantar la API (datos de ejemplo):

```bash
flutter run --dart-define=DEMO=true
```

Para generar el APK que usa la API publicada:

```bash
flutter build apk --release --dart-define=API_URL=https://api.zugar.com.mx/api/v1
```

## Cuentas de ejemplo

Las crea `npm run db:setup` en desarrollo. Contraseña de todas: `Zugar2026!`

| Correo | Rol |
|---|---|
| `lucia@zugar.example` | Administración |
| `mariana@zugar.example` | Broker |
| `lau.mendez@correo.com` | Inquilina |

## Revisar que compila

```bash
cd backend && npm run build     # TypeScript de la API
cd web && npm run build         # sitio y panel
cd mobile && flutter analyze    # app
```

## Cómo la app llama a la API (Dio)

La app hace sus peticiones HTTP con [Dio](https://pub.dev/packages/dio) en lugar del paquete `http`. Las dos sirven para hacer GET, POST, PATCH y DELETE; elegimos Dio porque trae tres cosas que la app necesita y que con `http` habría que programar a mano:

| Necesidad | Cómo se resuelve con Dio | Archivo |
|---|---|---|
| Mandar el token en cada petición | Un **interceptor** agrega `Authorization: Bearer <token>` antes de que salga cada petición | `mobile/lib/services/network/auth_interceptor.dart` |
| Renovar la sesión sin sacar al usuario | Si la API responde 401, el mismo interceptor pide un token nuevo a `/auth/refresh` y repite la petición. Es un `QueuedInterceptor`: si fallan varias a la vez, se renueva una sola vez | `auth_interceptor.dart` |
| No quedarse esperando para siempre | Tiempo máximo de 15 s para conectar y 20 s para recibir la respuesta | `mobile/lib/services/network/api_client.dart` |

Además, cada error de red o respuesta distinta de 2xx se convierte en un `ApiException` con un mensaje claro para el usuario (`api_exception.dart` y `api_call.dart`), y las pantallas muestran estados de carga, error y vacío.

El camino de una llamada es siempre el mismo:

```
pantalla (screens/) → provider (services/providers/) → repository (services/repositories/) → Dio (services/network/) → API
```

Ejemplo, iniciar sesión en `mobile/lib/services/repositories/auth_repository.dart`:

```dart
final res = await _dio.post<Map<String, dynamic>>('/auth/login', data: {'email': email, 'password': password});
```

## Seguridad

### Qué no se sube al repositorio

El `.gitignore` excluye todo lo que es secreto o se genera al compilar:

- `.env` y `.env.*` (contraseña de la base, secretos de los tokens, llaves de R2, Firebase y Brevo). Solo se sube `.env.example`, sin valores reales.
- `backend/firebase-key.json` y `*firebase-adminsdk*.json` (llave privada del servidor de Firebase).
- `mobile/android/key.properties`, `*.jks` y `*.keystore` (llave para firmar el APK).
- `node_modules/`, `dist/`, `mobile/build/`, `backend/uploads/` y `backend/outbox/`.

En producción, las llaves solo existen en las variables de entorno de Render.

### Sobre la `apiKey` de `firebase_options.dart`

`mobile/lib/services/push/firebase_options.dart` contiene una `apiKey`. **No es una contraseña:** es la configuración pública de cliente que Firebase genera para cada app (Android y web) y que debe ir dentro de la app para que pueda recibir avisos push. Firebase la trata como un identificador del proyecto, no como un secreto. Lo que sí da permisos para enviar avisos es la cuenta de servicio del servidor (`firebase-key.json`), y esa no está en el repositorio.

### Lo que protege el servidor

La app nunca habla con la base de datos; todo pasa por la API, que revisa cada petición:

| Protección | Qué hace | Dónde |
|---|---|---|
| Contraseñas con Argon2id | Nunca se guarda la contraseña, solo su hash | `backend/src/services/password.service.ts` |
| Tokens de sesión | Token de acceso de 15 min + token de renovación que cambia en cada uso; si alguien reutiliza uno viejo, se cierran todas las sesiones de esa cuenta | `services/auth.service.ts`, `services/token.service.ts` |
| Bloqueo por intentos | Tras varios intentos fallidos, la cuenta se bloquea unos minutos | `services/auth.service.ts` |
| Validación de datos | Cada cuerpo y parámetro se valida con **zod** antes de llegar a la lógica; lo inválido se rechaza con 400 | `middlewares/validate.ts` |
| Permisos por rol | Cada ruta exige sesión (`authenticate`) y un permiso del rol (`authorize`); además se revisa que la persona tenga relación con la casa (su broker, su cliente o administración) | `middlewares/authenticate.ts`, `middlewares/authorize.ts`, `middlewares/ownership.ts` |
| Límite de peticiones | Máximo de peticiones por IP y uno más estricto para el inicio de sesión | `middlewares/rate-limit.ts` |
| Encabezados y CORS | `helmet` agrega encabezados de seguridad; solo los dominios de `CORS_ORIGINS` pueden llamar a la API desde el navegador | `app.ts`, `config/cors.ts` |
| Consultas SQL con parámetros | Los valores van como `$1, $2…`, nunca pegados al texto del SQL (evita inyección SQL) | `backend/src/models/` |
| Reglas en la base | Índices únicos que impiden datos duplicados, por ejemplo dos citas a la misma hora en la misma casa | `backend/db/` |

En la app, los tokens se guardan cifrados con `flutter_secure_storage` (`mobile/lib/services/network/token_storage.dart`).

## Publicación

- La API, el sitio y la base de datos están en Render; Render despliega desde la rama `despliegue-en-render`.
- Los archivos (fotos y PDF) van a Cloudflare R2, los avisos push a Firebase Cloud Messaging y los correos se envían con Brevo (`MAIL_DRIVER=brevo`).
- Las llaves y contraseñas solo están en las variables de entorno de Render y en el `.env` local, que no se sube al repositorio (`.gitignore`).

## Equipo

- Khalil Martínez Claudia Samiha
- Martínez Aguilar Santiago
- González Zurita Uriel Antonio
- Miam Santos Joshua Fernando
