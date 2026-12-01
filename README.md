# sisfumi-web

Sisfumi APP es una plataforma web para la gestión integral de servicios de fumigación. Permite centralizar clientes, planeación de visitas, facturación, permisos, técnicos, notificaciones y configuración operativa en una sola interfaz.

## Características principales

- Gestión de clientes y fichas de servicio.
- Planeación de visitas con calendario y sincronización con Google Calendar.
- Control de permisos, soportes y aprobación de visitas.
- Facturación, cobros y seguimiento de pagos.
- Administración de técnicos, usuarios, zonas, aliados y tipos de servicio.
- Panel de estadísticas, reportes y búsqueda global.
- Asistente interno local con Ollama para consultas operativas de solo lectura.
- Sitio público informativo con páginas de inicio, servicios, contacto y privacidad.

## Tecnologías

- Vue 3
- Vite
- TypeScript
- Pinia
- Vue Router
- Firebase Authentication, Firestore, Functions y Storage
- Tailwind CSS
- Chart.js

## Configuración de Firebase y Google Calendar

## Ollama para desarrollo

El asistente usa `VITE_OLLAMA_URL` y por defecto consulta Ollama en `http://127.0.0.1:11434`. Para otros usuarios no se debe publicar directamente el puerto de Ollama: la opción de producción requiere un servidor central con autenticación o una Cloud Function/proxy que valide al usuario antes de reenviar la solicitud al modelo.

### Configurar Ollama en un computador

1. Instala Ollama para Windows desde [ollama.com/download/windows](https://ollama.com/download/windows).
2. Abre PowerShell en la raíz del proyecto y ejecuta:

	```powershell
	powershell -ExecutionPolicy Bypass -File .\scripts\setup-ollama.ps1
	```

3. Comprueba que el modelo exista:

	```powershell
	ollama list
	```

Debe aparecer `sisfumi-assistant`. Después inicia la aplicación con `npm run dev`.

La aplicación necesita la configuración del proyecto Firebase y el ID de cliente OAuth de Google. La API key de Firebase es un valor de configuración del cliente, no un secreto de backend, pero se mantiene fuera del código fuente para evitar publicar credenciales de configuración y facilitar el uso de distintos proyectos.

1. Copia `.env.example` como `.env.local`.
2. En Firebase Console, abre el proyecto `sisfumi2`, ve a **Configuración del proyecto > Tus aplicaciones** y copia la API key web en `VITE_FIREBASE_API_KEY`.

3. En Google Cloud Console, abre el proyecto `sisfumi2` y ve a **APIs y servicios > Credenciales**.
4. Crea o selecciona un **ID de cliente OAuth 2.0** de tipo **Aplicación web**.
5. En **Orígenes autorizados de JavaScript**, agrega `https://controltotalyph.com` y el origen local que uses, por ejemplo `http://localhost:5173`.
6. En `.env.local`, reemplaza el valor por el Client ID real:

	```text
	VITE_GOOGLE_CLIENT_ID=tu-client-id.apps.googleusercontent.com
	```

7. Ejecuta nuevamente `npm run build` y publica la carpeta `dist`.

El archivo `.env.local` no debe publicarse ni subirse al repositorio. El Client ID puede aparecer en el frontend; las credenciales secretas deben permanecer únicamente en Cloud Functions.

## Seguridad de datos y archivos

Firestore aplica reglas de acceso por usuario, rol y zona en `firestore.rules`. Los archivos de perfil usan `storage.rules`: solo se aceptan imágenes JPEG, PNG, WebP o GIF de hasta 5 MB dentro de la carpeta del usuario. Las URLs firmadas y la publicación de archivos se validan adicionalmente en Cloud Functions.

Después de cambiar reglas, publícalas junto con Firebase:

```sh
npx firebase-tools deploy --only firestore:rules,storage
```

Configura también restricciones de API para la clave `VITE_FIREBASE_API_KEY` en Google Cloud Console: limita los orígenes web de producción/desarrollo y habilita únicamente las APIs necesarias.

Para Functions, configura `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET` en el entorno seguro de Firebase antes de desplegar. Usa `functions/.env.example` como referencia y no crees un archivo versionado con valores reales. El secreto OAuth que existía en `functions/googleConfig.js` debe revocarse y reemplazarse desde Google Cloud Console.

## Política inicial para IA

Hasta aprobar un proveedor, su región de procesamiento, sus garantías de privacidad y la retención de datos, SISFUMI no debe enviar a servicios externos de IA datos personales identificables, información financiera, tokens de Google ni documentos o soportes. Un primer agente solo podrá trabajar con indicadores agregados, identificadores internos y datos operativos mínimos, con permisos por rol y zona. Cualquier acción que modifique datos requerirá confirmación del usuario y auditoría en backend.

## Requisitos

- Node.js 20.19+ o 22.12+
- npm

## Instalación

```sh
npm install
```

## Desarrollo

```sh
npm run dev
```

La aplicación se ejecuta normalmente en `http://localhost:5173`.

## Asistente local con Ollama (MVP)

El asistente aparece como un botón flotante dentro del dashboard. En esta primera versión solo consulta
información y no puede crear, editar, borrar ni asignar visitas. El backend valida la autenticación y el
rol antes de consultar una muestra limitada de clientes, visitas, servicios y técnicos.

1. Instala Ollama y descarga el modelo configurado:

	```sh
	ollama pull llama3.1
	ollama serve
	```

2. Inicia el emulador de Functions desde la carpeta `functions`:

	```sh
	npm install
	npm run serve
	```

3. En otra terminal inicia Vite:

	```sh
	npm run dev
	```

En `.env.local`, activa el emulador para que el frontend use la Function local:

```text
VITE_USE_FIREBASE_EMULATORS=true
```

El callable usa `http://127.0.0.1:11434` y el modelo `llama3.1` por defecto. Puedes cambiarlo con
`OLLAMA_BASE_URL` y `OLLAMA_MODEL` en la configuración del emulador de Functions. No expongas Ollama
directamente a internet. Las acciones de escritura requieren una fase posterior con herramientas
explícitas, validación de permisos y confirmación del usuario.

## Scripts disponibles

- `npm run dev`: inicia el servidor de desarrollo con Vite.
- `npm run build`: compila y valida el proyecto para producción.
- `npm run preview`: previsualiza la versión compilada.
- `npm run lint`: ejecuta ESLint y corrige archivos compatibles.
- `npm run format`: formatea el código fuente con Prettier.

## Configuración de Firebase

La configuración de Firebase está centralizada en [src/firebase/config.ts](src/firebase/config.ts). Si vas a usar otro proyecto de Firebase, actualiza ese archivo con tus credenciales.

## Estructura general

- `src/views`: vistas principales y páginas públicas.
- `src/components`: componentes reutilizables y modales.
- `src/stores`: estado global con Pinia.
- `src/router`: rutas de la aplicación.
- `src/firebase`: inicialización de Firebase.
# Integración de Siigo Nube Colombia

La integración inicial solo consulta Siigo. Las credenciales se guardan en Firebase Secret Manager y no en el frontend ni en Firestore.

Antes de desplegar las Cloud Functions, configura los secretos desde la raíz del proyecto:

```powershell
firebase functions:secrets:set SIIGO_USERNAME
firebase functions:secrets:set SIIGO_ACCESS_KEY
```

Firebase solicitará el valor de cada secreto de forma interactiva. No lo agregues al repositorio, a `.env.local` ni a mensajes. Después despliega las funciones:

```powershell
firebase deploy --only functions
```

Las credenciales API se generan en Siigo Nube, en **Alianzas e integraciones → Credenciales de integración a plataformas digitales**. SisFumi consulta terceros por NIT, permite vincular el cliente y sucursal, lista sus facturas y descarga sus PDF. No crea ni edita terceros o documentos en Siigo.

En Planeación se pueden asociar facturas existentes de Siigo con visitas realizadas. Esa relación se almacena en SisFumi; el reporte anual muestra visitas vinculadas, visitas sin asociación y refuerzos incluidos, filtrados por año y zona. El valor de cada factura se presenta completo y no se distribuye entre las visitas asociadas.

En Configuración → Siigo, **Previsualizar cambios** revisa el NIT y los posibles vínculos masivos antes de escribir. La aplicación separa el dígito de verificación del NIT y crea vínculos solo cuando existe una coincidencia única en Siigo. Los casos con varias sucursales, NIT duplicado en SisFumi o sin coincidencia se dejan para revisión manual. La ejecución modifica documentos de clientes en Firestore, no terceros en Siigo.

## Publicar el frontend en Hostinger

El script `npm run deploy:hostinger` genera el build de Vite y despliega el contenido de `dist` a un sitio existente de Hostinger usando el CLI oficial. La primera vez, instala el CLI de Hostinger en PowerShell y autentícate:

```powershell
irm https://github.com/hostinger/api-cli/releases/latest/download/install.ps1 | iex
hostinger auth login
```

Después ejecuta `npm run deploy:hostinger`. En el primer despliegue selecciona el plan y dominio correctos; Hostinger guarda esa asociación para los siguientes despliegues. El despliegue reemplaza los archivos publicados del sitio seleccionado.
