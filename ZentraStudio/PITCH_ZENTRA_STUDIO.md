# 🎨 ZENTRA STUDIO — Pitch Comercial y Producto (V1.0)

> **El centro de control todo-en-uno para talleres creativos y negocios por proyectos.**  
> *Simple como WhatsApp. Preciso como un sistema financiero. Diseñado para emprendedores reales.*

---

## 1. El Problema
Miles de talleres creativos en Latinoamérica (papelería creativa, toppers, cajas sorpresa, decoración de eventos, sublimación, tarjetería, repostería y diseño por encargo) operan hoy entre **cuadernos, notas sueltas, chats perdidos de WhatsApp y hojas de cálculo improvisadas**.

Eso genera 5 dolores diarios:
1. **Desorden en entregas:** pedidos que se vencen o detalles de personalización que se pierden entre conversaciones.
2. **Ceguera financiera:** se mezclan los abonos con las compras de insumos y nunca se sabe cuánto ganó realmente cada proyecto.
3. **Fricción al vender:** enviar fotos y precios uno por uno por WhatsApp consume horas cada semana.
4. **Cobros poco profesionales:** pasar números de cuenta escritos a mano genera desconfianza y errores.
5. **Herramientas complejas:** los sistemas contables tradicionales están llenos de burocracia fiscal que un taller creativo no necesita.

---

## 2. La Solución: Zentra Studio
**Zentra Studio** es una aplicación web progresiva (**PWA**, instalable en celular y PC sin descargas pesadas) creada exclusivamente para negocios que trabajan **por proyectos y encargos personalizados**.

Centraliza en un solo lugar el ciclo completo del taller:
**Catálogo Web → Pedido por WhatsApp → Proyecto en Producción → Insumos y Utilidad → Abonos y Caja → Despacho y Entrega.**

---

## 3. Funcionalidades Clave (V1.0 Lista para Producción)

### 📋 Gestión Integral de Proyectos
* **Ficha 4×1 optimizada para celular:** *Detalles*, *Insumos*, *Abonos* y *Envío* con cabecera fija, badges en vivo y acceso directo al WhatsApp del cliente en 1 toque.
* **Control de estados y alertas:** seguimiento desde *Cotizado* hasta *Entregado*, con alerta automática de **Pedidos pronto a vencer (≤ 3 días)**.
* **Rentabilidad real por proyecto:** calcula automáticamente la **utilidad neta y margen %** restando las compras de insumos de los abonos recibidos.
* **Despacho y mensajería:** registro de mensajero, guía, dirección y notificación directa al cliente por WhatsApp.

### 🛍️ Catálogo Web Interactivo + Pedidos en Vivo
* **Landing pública con estética boutique (*Nude & Blush*):** bienvenida personalizada del taller, enlace directo a **Instagram** y medios de pago visibles.
* **Multi-foto real (hasta 3 fotos por creación):** carga directa desde cámara o galería con compresión automática optimizada para la nube.
* **Compartir en 1 toque:** envía el catálogo completo o **un solo producto** (deep link directo) por WhatsApp.
* **Checkout diseñado para talleres:** el cliente elige sus productos, indica **fecha deseada de entrega** y **personalización/temática**, y envía el pedido por WhatsApp.
* **Conversión en 1 toque:** los pedidos web llegan en tiempo real al panel de **🛒 Pedidos** y se convierten automáticamente en **Proyecto + Cliente** sin transcribir datos.

### 💳 Sticker Pro de Medios de Pago
* Genera al instante una **tarjeta/sticker profesional en alta resolución (PNG)** con el monograma del taller y los logos reales de **Nequi, Daviplata y Bre-B**, lista para compartir directo por WhatsApp o descargar.

### 💰 Caja Diaria, Flujo Financiero y Productividad
* **Control de Caja Efectivo:** apertura, ingresos, gastos y arqueo diario integrado con los abonos y compras del taller.
* **Carrusel rotativo de Tareas Pendientes:** muestra de a 2 tareas en la pantalla principal con rotación automática y check en 1 toque para no perder de vista lo urgente.
* **Directorio de Clientes:** historial de encargos, chat rápido y creación de nuevos proyectos en 1 toque.

### 🔐 Seguridad y Respaldo de Nivel Profesional
* **PIN de propietario cifrado (SHA-256)** con bloqueo de pantalla y protección contra fuerza bruta.
* **Copias de Seguridad (.json) con verificación SHA-256:** descarga, comparte y restaura respaldos con vista previa previa y botón **Deshacer restauración**.
* **Protección XSS y cabeceras HTTP de seguridad (CSP, X-Frame-Options, nosniff)** + cierre de sesión con limpieza local para equipos compartidos.

---

## 4. Arquitectura Autónoma y Escalable
**Zentra Studio** opera de forma **100% independiente** de cualquier otra línea de producto:
* **Frontend PWA modular:** HTML5 / CSS3 / JavaScript Vanilla + Service Worker (carga instantánea, sin dependencias pesadas).
* **Base de datos aislada en Cloud Firestore:** colecciones exclusivas `studio_talleres` y `studio_catalogos` con reglas de seguridad dedicadas ([firestore.rules](./firestore.rules)).
* **Almacenamiento local aislado:** prefijo exclusivo `zentra_studio_*`.
* **Despliegue continuo:** GitHub + Vercel CDN con URLs limpias (`/`, `/catalogo`, `/c/:biz`).

---

## 5. Caso Piloto Validado
* **Taller Piloto:** *TM Diseños Creativos* (Tatiana Meriño — Papelería creativa, toppers y cajas personalizadas).
* **Validación real:** flujos afinados con feedback directo de operación diaria en celular y PC (cotizaciones rápidas, sticker de pagos, visibilidad de tareas pendientes, catálogo web con Instagram y conversión de pedidos).

---

## 6. Proyección Comercial (Modelo Sugerido)
* **Plan Emprendedor (Gratis / Piloto):** hasta 15 proyectos activos, catálogo web básico y respaldo local.
* **Plan Taller Pro (Suscripción mensual accesible):** proyectos ilimitados, sincronización en la nube multi-dispositivo, catálogo multi-foto con pedidos web en vivo, Sticker Pro de medios de pago y backups ilimitados.
* **Escalabilidad:** arquitectura multi-taller lista para incorporar decenas de talleres creativos en Colombia y LATAM bajo el mismo despliegue.

---

## 7. Flujo de Trabajo: Local → Pruebas → Producción
1. **Desarrollo en local (`http://localhost:3001`):** todos los cambios se implementan y validan localmente en `ZentraStudio/`.
2. **Pruebas técnicas y funcionales:** verificación de sintaxis, handlers, rutas, móvil/PC y catálogo web.
3. **Despliegue a producción:** `git commit` + `git push` a GitHub → **Vercel** publica automáticamente la nueva versión en segundos para pruebas en dispositivos reales.

