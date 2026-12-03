# Homiz · App de Inmobiliaria Zugar

Aplicación móvil para que los clientes de **Inmobiliaria Zugar** (Cancún, Quintana Roo) y su personal se comuniquen en un solo lugar. El cliente crea solicitudes, platica con su asesor, recibe casas propuestas y agenda visitas. El personal atiende las solicitudes y confirma, reprograma o cancela las citas desde el teléfono.

Proyecto final de **Desarrollo de Aplicaciones Móviles**, Licenciatura en Ingeniería en Tecnologías de la Información e Innovación Digital, Universidad Tecnológica de Cancún.

**Equipo:**

- Khalil Martínez Claudia Samiha
- Martínez Aguilar Santiago
- González Zurita Uriel Antonio
- Miam Santos Joshua Fernando

| Enlace | Dónde |
|---|---|
| Diseño (mockups) | [Figma · App móvil · Pantallas](https://www.figma.com/design/iH3wK2hCoicxVU7yVhurlE) |
| API en producción | `https://api.zugar.com.mx/api/v1` (Render) |
| App | Google Play · prueba interna · versión 1.0.1 (6) |

---

## Qué hace la app

| Módulo | Cliente | Personal (broker, administración, dueña) |
|---|---|---|
| Cuenta | Registro, inicio de sesión, recuperación de contraseña, perfil y borrado de cuenta | Inicio de sesión y perfil |
| Inicio | Próxima cita y acceso a sus solicitudes | Pendientes: citas por confirmar y solicitudes nuevas |
| Solicitudes | Cinco motivos (visita, rentar, comprar, publicar, otro), folio, estado y mensajes | Tomar, responder, proponer casas y agendar cita |
| Citas | Catálogo de casas, pedir visita, aceptar otra fecha, cancelar | Confirmar, rechazar, reprogramar y marcar como realizada |
| Avisos | Notificaciones en tiempo real (WebSocket) y push (Firebase) | Igual |

Las solicitudes **«publicar mi propiedad»** y **«otro»** solo las atiende la dueña, por mensajes dentro de la app.

---

## Arquitectura

```
App móvil (Flutter)      Panel y sitio web (React + Vite)
        │  HTTPS + WebSocket          │  HTTPS + WebSocket
        └──────────────┬──────────────┘
                       ▼
     API REST (Node.js + Express + TypeScript) · /api/v1
     middlewares → routes → controllers → services → models
                       │
        ┌──────────────┼──────────────────┐
        ▼              ▼                  ▼
   PostgreSQL     Cloudflare R2     Firebase (push) / correo
```

La app y el panel nunca se conectan a la base de datos: todo pasa por la API, que revisa el token, el rol y los datos de cada petición.

## Estructura del repositorio

| Carpeta | Contenido |
|---|---|
| `mobile/` | App Flutter. `lib/screens` (pantallas), `lib/widgets` (componentes), `lib/services` (API, estado con Riverpod, tiempo real, push), `lib/models` (clases de datos). |
| `backend/` | API REST. `src/` (código por capas) y `db/` (esquema y migraciones SQL en orden). |
| `web/` | Sitio público y panel de administración. |
| `docker-compose.yml` | PostgreSQL para desarrollo. |

Cada carpeta tiene un `LEEME.md` que explica sus archivos.

## Tecnologías

- **Móvil:** Flutter 3 / Dart 3, Riverpod, go_router, Dio, freezed + json_serializable, flutter_secure_storage, Firebase Messaging.
- **API:** Node.js 20, Express 5, TypeScript, Zod, JWT, Argon2, pg, ws.
- **Datos y servicios:** PostgreSQL, Cloudflare R2, Firebase Cloud Messaging.
- **Despliegue:** Render (API) y Google Play (app).

---

## Cómo replicar el proyecto (instalación y ejecución)

### Requisitos

| Programa | Para qué | Cómo revisar que está |
|---|---|---|
| Git | Clonar el repositorio | `git --version` |
| Flutter 3.x (trae Dart 3) | Compilar y correr la app | `flutter --version` |
| Android Studio con un emulador Android | Ver la app (o un teléfono Android con depuración USB) | `flutter devices` |
| Node.js 20+ y Docker | Solo si quieres correr tu propia API (paso opcional) | `node -v` · `docker -v` |

Antes de empezar, corre `flutter doctor`: todo lo de **Flutter** y **Android toolchain** debe salir con ✓ (si pide aceptar licencias: `flutter doctor --android-licenses`).

### Correr la app paso a paso (desde cero)

La app se conecta a la API que ya está en producción, así que **no hace falta instalar base de datos ni servidor**. El repositorio ya trae todo lo necesario para compilar, incluido `mobile/android/app/google-services.json` (configuración de Firebase) y el código generado de los modelos.

**1. Clonar el repositorio y entrar a la app**

```bash
git clone https://github.com/PandemortTheProgrammer/HomiZ.git
cd HomiZ/mobile
```

**2. Descargar las dependencias**

```bash
flutter pub get
```

**3. Encender el emulador**

Abre Android Studio → **Device Manager** → ▶ en un emulador (o conecta tu teléfono por USB). Revisa que aparezca:

```bash
flutter devices
```

**4. Correr la app conectada a la API real**

```bash
flutter run --dart-define=API_URL=https://api.zugar.com.mx/api/v1
```

Si hay varios dispositivos, agrega `-d` con el nombre que mostró `flutter devices` (por ejemplo `-d emulator-5554`). La primera compilación tarda unos minutos.

En la app, toca **Registrarse** para crear una cuenta de cliente y probar solicitudes, citas y avisos.

**Opción sin internet: modo demo** (datos de ejemplo, sin API):

```bash
flutter run --dart-define=DEMO=true
```

Se entra con cualquier contraseña: `cliente@demo.mx` (cliente), `broker@demo.mx` (broker) o `admin@demo.mx` (dueña).

**Si algo falla**

| Mensaje | Solución |
|---|---|
| `No connected devices` | Enciende el emulador (paso 3) y vuelve a correr `flutter devices`. |
| Error de Gradle o de dependencias | `flutter clean`, luego `flutter pub get` y otra vez el paso 4. |
| La app abre pero no carga datos | Revisa que escribiste bien el `--dart-define=API_URL=...` del paso 4. |
| Cambiaste un modelo (`lib/models/`) | `dart run build_runner build --delete-conflicting-outputs` |

### Opcional: correr tu propia API y base de datos

Solo si quieres el sistema completo en tu computadora (desde la carpeta `HomiZ`).

### 1. Base de datos y API

```bash
docker compose up -d              # PostgreSQL en el puerto 5432
cd backend
npm install
cp .env.example .env              # llena DATABASE_URL y los secretos (npm run secrets los genera)
npm run db:setup                  # crea las tablas y carga los datos de ejemplo
npm run dev                       # API en http://localhost:3000/api/v1
```

### 2. App móvil con tu API local

```bash
cd mobile
flutter pub get
flutter run                       # sin API_URL, el emulador usa la API local (10.0.2.2:3000)
```

**Versión para Google Play** (la dirección de la API es obligatoria):

```bash
flutter build appbundle --release --dart-define=API_URL=https://api.zugar.com.mx/api/v1
```

### 3. Panel web (opcional)

```bash
cd web
npm install
npm run dev                       # busca la API en el puerto 3000 del mismo equipo
```

---

## Dónde se cumple cada criterio de la lista de verificación

Rutas relativas a la raíz del repositorio. En la app, `lib/` = `mobile/lib/`.

### 1. Repositorio

| Criterio | Dónde |
|---|---|
| 1.1 Historial de commits | Pestaña **Commits** del repositorio en GitHub. |
| 1.2 Participación del equipo | Pestaña **Insights → Contributors** en GitHub. |
| 1.3 README con instalación | Este archivo, sección [Cómo replicar el proyecto](#cómo-replicar-el-proyecto-instalación-y-ejecución): requisitos, pasos desde `git clone` hasta `flutter run` contra la API real, modo demo, solución de errores comunes y, opcionalmente, la base de datos, la API y el panel locales. |
| 1.4 Organización | [`.gitignore`](.gitignore) excluye `build/`, `node_modules/`, `.env`, la llave privada de Firebase del servidor y la llave de firma. El trabajo se hace en ramas y se integra a `main` con Pull Requests. |

### 2. Diseño de interfaz

| Criterio | Dónde |
|---|---|
| 2.1 Navegación | [`lib/screens/app_router.dart`](mobile/lib/screens/app_router.dart): rutas con go_router, pestañas con historial propio y redirección según la sesión (sin sesión → login). |
| 2.2 Consistencia visual | [`lib/widgets/theme/`](mobile/lib/widgets/theme/): `app_theme.dart` (tema único), `app_colors.dart`, `app_text_styles.dart` (Poppins) y `app_spacing.dart`. |
| 2.3 Usabilidad | Carga, error y vacío: [`lib/widgets/common/states.dart`](mobile/lib/widgets/common/states.dart). Validación de formularios: [`lib/services/utils/validators.dart`](mobile/lib/services/utils/validators.dart) (correo, teléfono, contraseña, presupuesto). Mensajes de éxito con `SnackBar` en las pantallas. |
| 2.4 Organización de UI | Una pantalla por archivo en [`lib/screens/`](mobile/lib/screens/) (por módulo: auth, home, requests, appointments, notifications, profile) y componentes reutilizables en [`lib/widgets/`](mobile/lib/widgets/) (common, appointments, requests, home). |

### 3. Backend y consumo de API

| Criterio | Dónde |
|---|---|
| 3.1 Servicio funcional | API propia en [`backend/`](backend/), desplegada en `https://api.zugar.com.mx/api/v1`. |
| 3.2 Autenticación | App: [`lib/screens/auth/`](mobile/lib/screens/auth/) y [`lib/services/repositories/auth_repository.dart`](mobile/lib/services/repositories/auth_repository.dart). API: [`backend/src/services/auth.service.ts`](backend/src/services/auth.service.ts) (JWT, Argon2, bloqueo tras 5 intentos) y [`backend/src/middlewares/authenticate.ts`](backend/src/middlewares/authenticate.ts). |
| 3.3 Operaciones en datos | [`lib/services/repositories/requests_repository.dart`](mobile/lib/services/repositories/requests_repository.dart): crear solicitud, leer, editar (`edit`, `update`) y eliminar (`remove`, `unpropose`). Citas: pedir, consultar y cancelar en `appointments_repository.dart`. |
| 3.4 Peticiones HTTP | Cliente Dio en [`lib/services/network/api_client.dart`](mobile/lib/services/network/api_client.dart); los repositorios usan GET, POST, PATCH y DELETE. |
| 3.5 Manejo de JSON | [`lib/models/`](mobile/lib/models/): clases con `fromJson` (freezed + json_serializable, y `request_models.dart` escrito a mano). Los repositorios devuelven modelos, no mapas. |
| 3.6 Errores y estados | Tiempos de espera de 15 s y 20 s en `api_client.dart`; códigos distintos de 200 y falta de red se convierten en mensajes claros en [`lib/services/network/api_exception.dart`](mobile/lib/services/network/api_exception.dart); la sesión vencida se renueva sola en `auth_interceptor.dart`. Estados de carga, error y vacío en `states.dart`. |
| 3.7 Programación asíncrona | `async`/`await` en todos los repositorios; los providers de [`lib/services/providers/`](mobile/lib/services/providers/) exponen `AsyncValue` y las pantallas eligen qué mostrar con `switch` sobre `AsyncData`, `AsyncError` y carga (por ejemplo, `lib/screens/appointments/appointment_detail_page.dart`), sin bloquear la interfaz. |
| 3.8 Seguridad básica | Sin llaves en el repositorio (ver `.gitignore`). En el servidor: validación con Zod ([`backend/src/middlewares/validate.ts`](backend/src/middlewares/validate.ts)), permisos por rol (`authorize.ts`), límite de peticiones (`rate-limit.ts`) y contraseñas con Argon2. Tokens cifrados en el teléfono (`token_storage.dart`). |
| 3.9 Separación de capas | La interfaz (`screens/`, `widgets/`) nunca llama a Dio: lo hacen los repositorios de [`lib/services/repositories/`](mobile/lib/services/repositories/). En la API: routes → controllers → services → models. |
| 3.10 Datos visibles | Inicio, solicitudes, citas y avisos en [`lib/screens/`](mobile/lib/screens/): folios, estados, fechas en español y dinero con formato (`lib/services/utils/formatters.dart`). |

### 4. Almacenamiento de datos

| Criterio | Dónde |
|---|---|
| 4.1 Modelo de datos | App: [`lib/models/`](mobile/lib/models/). Base de datos: [`backend/db/001_schema.sql`](backend/db/001_schema.sql) y migraciones siguientes (tablas, llaves primarias y foráneas, tipos ENUM). |
| 4.2 Persistencia | Los datos viven en PostgreSQL, así que se conservan al cerrar la app. La sesión se guarda cifrada con flutter_secure_storage (`token_storage.dart`): al volver a abrir, la app entra sin pedir la contraseña. |
| 4.3 Operaciones completas | Desde la app: guardar (crear solicitud, pedir cita, enviar mensaje), consultar (listas y detalles), editar (`Editar mi información`, perfil) y borrar (cancelar cita, quitar casa propuesta, eliminar cuenta). |
| 4.4 Integridad de datos | Antes de guardar: `validators.dart` en la app y Zod en la API. En la base: correo único, `CHECK` en precios y montos, una misma casa no se propone dos veces (`UNIQUE (lead_id, property_id)`) y un broker no tiene dos citas a la misma hora (índice único). |

---

## Seguridad

Los archivos con credenciales (`.env`, `backend/firebase-key.json`, `key.properties`, `*.jks`) **no se suben al repositorio**. Cada quien usa los suyos a partir de `.env.example`.

`mobile/android/app/google-services.json` **sí se sube**: es la configuración pública de la app en Firebase (viaja dentro del APK, no da acceso de administrador) y sin ella el proyecto no compila al clonarlo.
