# Ecosistema Zentra

Plataforma modular de aplicaciones web progresivas (PWA) **100% independientes entre sí**, diseñadas para distintos modelos de micronegocios en Colombia y LATAM.

## Aplicaciones Activas

| Carpeta | Aplicación | Modelo de Negocio | Colecciones Firestore | Puerto Local |
| :--- | :--- | :--- | :--- | :--- |
| **`Zentra/`** | **Zentra** | Tiendas Retail, Minimercados, POS e Inventario | `retail_tiendas`, `retail_catalogos` | `3002` |
| **`ZentraStudio/`** | **Zentra Studio** | Talleres Creativos, Papelería y Proyectos por Encargo | `studio_talleres`, `studio_catalogos` | `3001` |
| *(Próximamente)* | **Zentra Barber** | Barberías y Salones por Citas | `barber_negocios` | `3003` |

## Despliegue en Vercel
Cada aplicación se despliega como un **proyecto independiente en Vercel** apuntando a este repositorio con su propio **Root Directory** (`Zentra`, `ZentraStudio`, etc.) y **Framework Preset: `Other`**.

## Desarrollo Local
```bash
# Zentra Studio (Talleres)
node ZentraStudio/serve.js   # http://localhost:3001

# Zentra (Retail & POS)
node Zentra/serve.js         # http://localhost:3002
```

*(Nota: el código histórico previo a la separación modular se conserva como respaldo en el tag de Git `v0-legacy-backup`).*

