# Zentra Studio

Aplicación web progresiva (PWA) **autónoma e independiente** para talleres creativos y negocios por proyectos.

## Estructura del Proyecto
- `index.html` — Panel principal del taller (proyectos, ficha 4×1, tareas en carrusel, caja efectivo, clientes, catálogo, configuración minimalista, PIN y backups).
- `catalogo.html` — Landing pública del catálogo para clientes (bienvenida, Instagram, multi-foto, carrito, personalización, fecha deseada y envío a WhatsApp + Firestore).
- `css/studio.css`, `css/catalogo.css` — Hojas de estilo independientes (paleta Nude & Blush).
- `js/studio.js`, `js/catalogo.js` — Lógica y sincronización en colecciones exclusivas (`studio_talleres` y `studio_catalogos`).
- `img/` y `img/pagos/` — Íconos PWA y logos de medios de pago (`Nequi.png`, `Daviplata.jpg`, `bre-b-logo.png`).
- `manifest.json`, `sw.js` — Configuración PWA instalable.
- `vercel.json` — Rutas limpias (`/`, `/studio`, `/catalogo`, `/c/:biz`) y cabeceras HTTP de seguridad (CSP, X-Frame-Options, etc.).
- `firestore.rules` — Reglas de seguridad exclusivas para `studio_talleres` y `studio_catalogos`.
- `serve.js` — Servidor local de pruebas en `http://localhost:3001`.
- `PITCH_ZENTRA_STUDIO.md` — Documento Pitch comercial y técnico del producto.

---

## Flujo de Trabajo Oficial (Local → Pruebas → Producción)

### 1. Desarrollo y Pruebas en Local
```bash
cd ZentraStudio
node serve.js
```
* **App del taller:** `http://localhost:3001`
* **Landing del catálogo:** `http://localhost:3001/catalogo?biz=biz_tm_disenos`

### 2. Reglas de Firebase (una sola vez en producción)
1. Abre **Firebase Console → Firestore Database → Reglas**.
2. Publica las reglas de `ZentraStudio/firestore.rules` (habilitan `studio_talleres` y `studio_catalogos`).

### 3. Despliegue Independiente en Vercel (conectado a GitHub)
1. En [Vercel](https://vercel.com), crea un nuevo proyecto importando el repositorio `isaacmar76/Zentra`.
2. Configura **Root Directory** = `ZentraStudio`.
3. **Framework Preset:** `Other` (sin Build Command, Output Directory vacío).
4. Haz clic en **Deploy**.

A partir de ese momento, cada vez que hagamos cambios en local, los probemos en `localhost:3001` y ejecutemos `git push` a GitHub, Vercel actualizará automáticamente la versión en producción para probar en celulares y PCs.
