# Guía de uso y mantenimiento

Mapa 3D del emporio de Gamarra: cada edificio se separa por pisos y muestra los puntos (tiendas) de cada uno.

    npm install
    npm run dev

- **La app** (`src/Finder.jsx`): qué buscas → tiendas → cómo llegar. El 3D solo se abre desde una tienda.
- **Editor en 3D** (`src/Editor.jsx`, solo en tu PC): entra con «Editar tiendas en el mapa», o en `#mapa`.

- **Modo recorrido:** `npm run phone` muestra un código QR para abrirlo en el celular por wifi. Guarda primero en el
  celular y sube cuando alcanza a la computadora. Las fotos quedan en `data/photos/`
  (las fachadas, como `cover-ID.jpg`).
- **Publicada en:** https://oscarltc.github.io/gamarra/ (se actualiza con `npm run deploy -- --push`).
- **Versión para internet:** `npm run deploy` deja en `site/` una copia de solo lectura, sin edición ni recorrido, que sirve en cualquier hosting.
  Hay que repetirlo y volver a subirla cuando cambien los datos.
- **Tus datos:** `data/gamarra.json` (tiendas y correcciones de edificios). Haz copia de ese archivo.
- **Datos de compra:** por mayor o por menor, mínimo, precios y horario (`src/purchase.js`). Se anota la fecha cuando cambian.
- **Mi ruta:** ordena las galerías elegidas por el camino más corto a pie (`src/route.js`). La lista se guarda solo en ese navegador.
- **Rubros:** `src/categories.js`.
- **Vida:** gente, carros y tren en `src/streetLife.js` (ambiente, no datos reales).
- **Fotos:** las que vienen de Wikimedia Commons guardan autor y licencia en `credits` (en `data/gamarra.json`) y la página los muestra.
  Si subes la tuya encima, el crédito se quita solo.
- **Logos:** `data/photos/logo-*.jpg`, tomados de la web oficial de cada marca (campos `logo` y `website` de la tienda). Son de cada marca: si una lo pide, se quita.
- **Estilo:** colores de la ciudad y ventanas en `src/nightStyle.js`; paneles y etiquetas en `src/styles.css`.
- **Tiendas por piso:** `scripts/read_todogamarra.py` y `scripts/import_stores.py` cargan nombre, galería, piso, tienda y rubro
  desde [Todo Gamarra](https://todogamarra.com/stores), con enlace a cada ficha. Pide permiso a info@todogamarra.com antes de publicar.
- **Ciudad:** `public/city.json`, generado desde OpenStreetMap con `scripts/prepare_data.py`.
  Los pisos que OpenStreetMap no registra son estimados y se corrigen desde la página.
- **Ver desde donde estoy:** vista a pie con el GPS. El navegador solo da la ubicación en `localhost` o con HTTPS,
  así que en el celular funcionará cuando la página esté publicada. La posición no se guarda ni se envía.
- **Guardado:** `scripts/api.js` escribe en tu disco. Por wifi pide la clave del enlace, pero no hay usuarios;
  para publicar la página en internet hay que cambiarlo por una base de datos con usuarios.

El código, los archivos y los campos de datos están en inglés; los textos de la página, los identificadores de rubro y las direcciones (`#lista`, `#tienda-`) quedan en español.

Datos del mapa © colaboradores de OpenStreetMap (ODbL).
