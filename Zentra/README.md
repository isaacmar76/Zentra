# Zentra (Retail & POS)

Aplicación web progresiva (PWA) **autónoma e independiente** para tiendas comerciales, minimercados y negocios retail.

## Estructura
- `index.html`, `css/zentra.css`, `js/zentra.js` — Terminal POS, inventario con 3 fotos + INVIMA/Dieta, pedidos online en vivo, caja, clientes, onboarding de nueva tienda, Sticker Pro de pagos, PIN SHA-256 y backups `.json`.
- `tienda.html`, `css/tienda.css`, `js/tienda.js` — Tienda pública online con carrito, galería de 3 fotos, deep link `?p=` y envío por WhatsApp.
- `firestore.rules` — Colecciones exclusivas `retail_tiendas` y `retail_catalogos` (0 mezcla con `ZentraStudio` ni futuros proyectos).
- `vercel.json` — Rutas limpias y cabeceras HTTP de seguridad.
- `serve.js` — Servidor local de pruebas en `http://localhost:3002`.

## Pruebas locales
```bash
cd Zentra
node serve.js
```
Abre `http://localhost:3002` para crear tu tienda desde cero.

## Despliegue en Vercel
1. Crea un nuevo proyecto en Vercel importando `isaacmar76/Zentra`.
2. **Root Directory:** `Zentra` | **Framework Preset:** `Other`.
3. Agrega las reglas de `Zentra/firestore.rules` en Firebase Console y autoriza tu dominio de Vercel en `Authentication → Configuración → Dominios autorizados`.

