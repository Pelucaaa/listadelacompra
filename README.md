# Lista de la compra

Lista de la compra compartida para casa. Se instala en el móvil desde el navegador (Chrome → ⋮ → "Añadir a pantalla de inicio").

- Añadir artículos con cantidad y foto
- Se sincroniza al momento entre todos los móviles (Firebase Firestore)
- Tachar lo que ya está en el carro
- "Compra hecha" vacía la lista

Código fuente en `src/`. `app.js` de la raíz es el resultado de empaquetarlo con esbuild. Reglas de Firestore en `firestore.rules`.

Para empaquetar: `npx esbuild src/app.js --bundle --minify --format=esm --outfile=app.js` con **firebase 12.14.0** (desde la 12.15 Firestore añade ~150 KB que no usamos). Al cambiar `app.js`, sube la versión en `index.html` (`app.js?v=`) y en `sw.js` (`V` y `C`).
