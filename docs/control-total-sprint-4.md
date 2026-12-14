# Control Total & P.H. · Sprint 4

## Previsualización privada
- Ejecutar npm run build y después npm run preview -- --host 127.0.0.1. Usar la URL que muestra la terminal. No usar deploy:hostinger durante la revisión.
- La compilación genera HTML con títulos, descripciones, URL canónica y Open Graph para 10 rutas públicas, además de sitemap.xml, robots.txt y las reglas del hosting Apache. El sitemap no incluye acceso ni panel.
- Revisar Inicio, puntos de inspección, las cuatro fichas, cotización en WhatsApp sin pulsar Enviar, Contacto y enlaces legales. En una sesión de pruebas autorizada, verificar inicio de sesión y una pantalla del panel. No usar datos reales en la prueba.
- Probar URL directa, recarga y Atrás, una ruta que no existe (404), y confirmar noindex en /login y /dashboard. Verificar los mismos estados y encabezados en el alojamiento privado antes de considerar el lanzamiento. No confundir robots.txt con control de acceso.
- Confirmar NIT, horarios y textos legales con Control Total. Los casos siguen ocultos hasta contar con material aprobado. No subir informes originales a public/.
- El evento local control-total:whatsapp-click emite solo una procedencia: inspection, quote, floating o footer. No almacena ni envía datos; no existe un tablero de conversiones todavía. Una integración futura no debe recibir el texto, ciudad, URL de WhatsApp ni datos personales.

## Publicación y reversión (solo tras aprobación)
1. Identificar y conservar el artefacto exacto de la versión que está en producción, incluido .htaccess. Guardar el identificador del respaldo y el commit del candidato. Preparar los cambios públicos por separado de otros cambios locales.
2. Publicar todos los archivos del candidato de forma conjunta mediante el mecanismo vigente de Hostinger. No cambiar DNS, configuración de Firebase ni reglas de acceso. Si un enlace directo tira 404 incorrectamente o la zona administrativa/cotización falla, detener la salida.
3. Restaurar el artefacto completo anterior, incluido .htaccess. Limpiar la caché de HTML que corresponda y repetir pruebas de Inicio, una ficha por URL directa, cotización y Login. No restaurar bases de datos ni cambiar permisos para deshacer este front-end.
4. Solo después de aprobar el sitio público, verificar indexación y enviar el sitemap en Search Console. La medición local no prueba los Core Web Vitals reales.

Referencias: [SEO para JavaScript de Google](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics?hl=es-419) y [LCP en web.dev](https://web.dev/articles/lcp).

## Resultados de QA local
- Compilación, tipos de aplicación y Vite, y git diff --check: correctos.
- Chrome verificó HTML y metadatos de 10 rutas, sitemap, noindex de acceso/panel, respuesta 404, salto al contenido, vista previa de cotización y redirección del panel sin sesión.
- Tres cargas por versión, Chrome local, ancho 390 px, CPU 2×, caché deshabilitada y JS comprimido por el servidor de prueba. LCP Sprint 3: 448/444/404 ms (mediana 444 ms); Sprint 4: 424/316/336 ms (mediana 336 ms). JavaScript inicial comprimido: 296 900 frente a 207 924 bytes (−30 %). No equivale a medición de producción.
- Pendiente antes de publicar: prueba con sesión autorizada y verificación de reglas y respuestas en Hostinger. No se comprobó indexación real ni se enviaron mensajes a WhatsApp.
