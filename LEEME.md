# Mis Rutas: tu app de rutas (PWA)

Mapa de Errenteria, Donostia, Oiartzun y alrededores para **grabar**, **dibujar** e **importar** rutas de bici, correr y monte. Funciona en el PC y en el iPhone como si fuera una app.

## Qué incluye
- **Mapa vectorial en 3D** con estilo propio (Noche y Día): edificios con su altura real, relieve 3D del terreno, sombreado de montes, carriles bici resaltados y cimas con su altitud. Con dos dedos se gira e inclina, y el botón **3D** activa o quita la vista inclinada.
- Otros mapas: callejero clásico de OSM, CyclOSM (bici), topográfico y ortofoto del IGN, más capas de rutas ciclistas señaladas y senderos GR/PR.
- El tiempo actual en Errenteria, arriba a la izquierda.

## Personalizar el mapa
Abre **estilo.js**: cada color está comentado (tierra, agua, calles, edificios…). Cámbialos, sube el archivo a GitHub y verás el cambio. También puedes crear un estilo nuevo copiando el bloque `noche` con otro nombre: aparecerá solo en el menú de capas.
- **Grabar** con el GPS: tiempo, distancia, velocidad o ritmo, y pausa. La pantalla se mantiene encendida y, si la app se cierra, puedes retomar la grabación.
- **Dibujar** rutas tocando el mapa; se ajustan solas a los caminos con BRouter.
- **Importar GPX** de Strava, Garmin, Wikiloc, Komoot y otras apps, y **exportar GPX**.
- Estadísticas, **perfil de desnivel** interactivo y "Recalcular altitud" con el modelo del terreno.
- Lista con filtros por tipo y el total de km del año.
- Copia de seguridad y restauración en un archivo .json.
- Funciona sin conexión: la app y las zonas del mapa OpenStreetMap que ya has visto quedan guardadas.

## Publicarla gratis (hace falta HTTPS para el GPS)

### Opción A: GitHub Pages (recomendada)
1. Crea una cuenta en github.com y un repositorio nuevo (por ejemplo `mis-rutas`), de tipo **público**.
2. Pulsa "Add file → Upload files" y sube **todo el contenido** de esta carpeta (index.html, app.js, app.css, estilo.js, sw.js, manifest.webmanifest y las carpetas icons y vendor).
3. Ve a Settings → Pages → Source: "Deploy from a branch", rama `main`, carpeta `/ (root)` → Save.
4. En un minuto tendrás la app en `https://TU-USUARIO.github.io/mis-rutas/`.

### Opción B: Netlify
Entra en app.netlify.com/drop y arrastra la carpeta. Te da una dirección https al momento.

## Instalarla en el iPhone
1. Abre la dirección en **Safari** (tiene que ser Safari).
2. Pulsa el botón Compartir (el cuadrado con la flecha) → **"Añadir a pantalla de inicio"**.
3. Ábrela desde el icono: se abre a pantalla completa, sin barra del navegador.
4. La primera vez que pulses Grabar o el botón de ubicación, acepta el permiso de localización.

## Cosas a tener en cuenta
- **GPS con la pantalla bloqueada:** iOS pausa las apps web en segundo plano. Mientras grabas, deja la app abierta (la pantalla no se apaga sola). Para salidas largas puede ser más cómodo grabar con el reloj o con Strava e importar el GPX.
- **Tus datos** se guardan solo en ese dispositivo, y la app instalada en el iPhone tiene su almacenamiento separado del de Safari. Usa "Copia de seguridad" de vez en cuando; para pasar las rutas al PC, usa ese archivo y "Restaurar copia".
- **Actualizar la app:** sube los archivos nuevos al repositorio. La app se actualiza sola la próxima vez que la abras con conexión.
- Servicios gratuitos que usa: OpenFreeMap (mapa vectorial con datos de OpenStreetMap), Terrain Tiles de AWS (relieve), OpenStreetMap, CyclOSM, OpenTopoMap, IGN y Waymarked Trails; BRouter para ajustar a caminos y Open-Meteo para la altitud y el tiempo. Son de uso personal razonable; no los uses para descargas masivas.

## Probarla en el PC sin publicar
En esta carpeta ejecuta `python3 -m http.server 8000` y abre http://localhost:8000
