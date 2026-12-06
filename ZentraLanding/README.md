# Ecosistema Zentra — Landing Page

Landing independiente del **Ecosistema Zentra**, pensada para presentar las aplicaciones activas con enlaces directos de prueba y los próximos lanzamientos.

## Contenido
- **Zentra Studio** (Activa — Piloto *TM Diseños Creativos*): acceso al panel, catálogo público y video pitch.
- **Zentra** (Activa — Piloto *Bettere Life*): acceso directo al panel de Bettere Life, su tienda pública y creación de tienda nueva.
- **ZentraBarber** & **ZentraDental** (Próximos Lanzamientos): vista previa de capacidades + modal de lista de espera.

## Desarrollo Local
```bash
node serve.js
```
Abre `http://localhost:3000`. En local aparece el selector **☁️ Nube / 💻 Local** en la barra superior para probar tanto los enlaces desplegados en Vercel como los servidores locales (`localhost:3001` y `localhost:3002`).

## Despliegue en Vercel
1. Crea un nuevo proyecto en Vercel apuntando a este repositorio.
2. Configura **Root Directory** = `ZentraLanding`.
3. Sin build command ni output directory (sitio estático puro).

