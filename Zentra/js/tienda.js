    // Configuración Firebase (Zentra)
    const firebaseConfig = {
      apiKey: "AIzaSyAscjzcp4-d5UNoTUxYkaSqUrjmXxabkKs",
      authDomain: "zentra-d2b9e.firebaseapp.com",
      projectId: "zentra-d2b9e",
      storageBucket: "zentra-d2b9e.firebasestorage.app",
      messagingSenderId: "839899175783",
      appId: "1:839899175783:web:4044684ba833a61ddd2dc2"
    };

    let fbApp = null;
    let fbDb = null;

    try {
      if (typeof firebase !== 'undefined') {
        fbApp = firebase.initializeApp(firebaseConfig, 'zentraPublicStoreApp');
        fbDb = fbApp.firestore();
        if (fbApp.auth) {
          fbApp.auth().signInAnonymously().catch(err => {
            console.warn('Autenticación anónima opcional:', err);
          });
        }
      }
    } catch (e) {
      console.warn('Firebase init error:', e);
    }

    // Estado de la Tienda
    let storeData = {
      bizId: '',
      name: 'Tienda Oficial',
      owner: '',
      phone: '',
      nequi: '',
      daviplata: '',
      bancolombia: '',
      brebe: '',
      logo: null,
      qrImage: null,
      theme: 'default',
      catalog: []
    };

    let cart = []; // [{ id, name, price, cant, photo }]
    let activeCategory = 'todos';
    let currentCreatedOrder = null;

    // Obtener parámetro de tienda desde la URL (soporta ?biz=..., ?t=..., ?tienda=... y /t/:id)
    function getStoreIdFromUrl() {
      const params = new URLSearchParams(window.location.search);
      let biz = params.get('biz') || params.get('t') || params.get('tienda');
      if (biz) return biz.trim();

      // Soporte para rutas amigables tipo /t/nombre_tienda
      const pathParts = window.location.pathname.split('/').filter(Boolean);
      const tIndex = pathParts.indexOf('t');
      if (tIndex !== -1 && pathParts[tIndex + 1]) {
        return pathParts[tIndex + 1].trim();
      }
      return null;
    }

    // Inicialización al cargar la página
    window.addEventListener('DOMContentLoaded', async () => {
      const bizId = getStoreIdFromUrl();
      await cargarDatosTienda(bizId);
    });

    async function cargarDatosTienda(bizId) {
      const loadingEl = document.getElementById('storeLoadingState');
      const notFoundEl = document.getElementById('storeNotFoundState');
      const mainEl = document.getElementById('storeMainContent');

      // 1. Si no hay ID en la URL, mostrar pantalla limpia de error (NUNCA mostrar otra tienda)
      if (!bizId) {
        if (loadingEl) loadingEl.style.display = 'none';
        if (mainEl) mainEl.style.display = 'none';
        if (notFoundEl) {
          document.getElementById('storeNotFoundTitle').innerText = 'Enlace de tienda incompleto';
          document.getElementById('storeNotFoundMsg').innerText = 'Este enlace no contiene el código de la tienda. Solicita a tu negocio el enlace directo actualizado para ver sus productos.';
          notFoundEl.style.display = 'block';
        }
        return false;
      }

      // 2. Intentar cargar desde Firestore (Colección de tiendas públicas en la nube)
      let firestoreError = null;
      if (fbDb) {
        try {
          const docRef = fbDb.collection('retail_catalogos').doc(bizId);
          let snap = await docRef.get();
          if (!snap.exists) {
            // Consulta directa a la base de datos central de negocios si aún no está en retail_catalogos
            const bizDocRef = fbDb.collection('retail_tiendas').doc(bizId);
            const bizSnap = await bizDocRef.get();
            if (bizSnap.exists) {
              const bData = bizSnap.data();
              const p = bData.bizProfile || {};
              const cat = Array.isArray(bData.catalogItems) ? bData.catalogItems : [];
              const isTm = (bizId === 'biz_tm_disenos') || (p.name && p.name.toLowerCase().includes('tm diseñ')) || (p.theme === 'clasico');
              storeData = {
                bizId: bizId,
                name: p.name || (isTm ? 'TM Diseños Creativos' : 'Tienda Oficial'),
                owner: p.owner || (isTm ? 'Tatiana Meriño' : ''),
                phone: p.phone || (isTm ? '3124567890' : ''),
                nequi: p.nequi || (isTm ? '3124567890' : ''),
                daviplata: p.daviplata || '',
                bancolombia: p.bancolombia || '',
                brebe: p.otherPayment || '',
                logo: p.logo || p.image || null,
                qrImage: p.qrImage || null,
                theme: isTm ? 'clasico' : (p.theme || 'default'),
                catalog: cat.map((it, idx) => ({
                  id: String(it.id || `p_${idx}`),
                  name: it.name || 'Producto',
                  price: Number(it.price) || 0,
                  category: it.cat || it.category || 'General',
                  desc: it.description || it.desc || '',
                  dietaryInfo: it.dietaryInfo || it.dietary || null,
                  invima: it.invima || null,
                  images: Array.isArray(it.images) && it.images.length > 0 ? it.images : [it.image || it.photo].filter(Boolean),
                  photo: (Array.isArray(it.images) && it.images[0]) || it.image || it.photo || null
                }))
              };
              activarVistaTienda();
              return true;
            }
          } else {
            const data = snap.data();
            const isTm = (bizId === 'biz_tm_disenos') || (data.name && data.name.toLowerCase().includes('tm diseñ')) || (data.theme === 'clasico');
            storeData = {
              bizId: bizId,
              name: data.name || (isTm ? 'TM Diseños Creativos' : 'Tienda Oficial'),
              owner: data.owner || (isTm ? 'Tatiana Meriño' : ''),
              phone: data.phone || (isTm ? '3124567890' : ''),
              nequi: data.nequi || (isTm ? '3124567890' : ''),
              daviplata: data.daviplata || '',
              bancolombia: data.bancolombia || '',
              brebe: data.brebe || data.otherPayment || '',
              logo: data.logo || null,
              qrImage: data.qrImage || null,
              theme: data.theme || (isTm ? 'clasico' : 'default'),
              catalog: Array.isArray(data.catalog) ? data.catalog.map((it, idx) => ({
                id: String(it.id || `p_${idx}`),
                name: it.name || 'Producto',
                price: Number(it.price) || 0,
                category: it.category || it.cat || 'General',
                desc: it.desc || it.description || '',
                dietaryInfo: it.dietaryInfo || it.dietary || null,
                invima: it.invima || null,
                images: Array.isArray(it.images) && it.images.length > 0 ? it.images : [it.photo || it.image].filter(Boolean),
                photo: (Array.isArray(it.images) && it.images[0]) || it.photo || it.image || null
              })) : []
            };
            activarVistaTienda();
            return true;
          }
        } catch (err) {
          console.warn('Error leyendo tienda en Firestore:', err);
          firestoreError = err;
        }
      }

      // 3. Si no está en Firestore o es offline en el mismo navegador, buscar en almacenamiento local
      // ÚNICAMENTE si coincide exactamente con el bizId solicitado
      try {
        const pStr = localStorage.getItem(`zentra_retail_profile_${bizId}`);
        if (pStr) {
          const p = JSON.parse(pStr);
          const cStr = localStorage.getItem(`zentra_retail_catalog_${bizId}`);
          const c = cStr ? JSON.parse(cStr) : [];
          const isTm = (bizId === 'biz_tm_disenos') || (p.name && p.name.toLowerCase().includes('tm diseñ')) || (p.theme === 'clasico');
          storeData = {
            bizId: bizId,
            name: p.name || (isTm ? 'TM Diseños Creativos' : 'Tienda Oficial'),
            owner: p.owner || (isTm ? 'Tatiana Meriño' : ''),
            phone: p.phone || (isTm ? '3124567890' : ''),
            nequi: p.nequi || (isTm ? '3124567890' : ''),
            daviplata: p.daviplata || '',
            bancolombia: p.bancolombia || '',
            brebe: p.otherPayment || '',
            logo: p.logo || p.image || null,
            qrImage: p.qrImage || null,
            theme: p.theme || (isTm ? 'clasico' : 'default'),
            catalog: c.map((it, idx) => ({
              id: String(it.id || `p_${idx}`),
              name: it.name || 'Producto',
              price: Number(it.price) || 0,
              category: it.cat || it.category || 'General',
              desc: it.description || it.desc || '',
              dietaryInfo: it.dietaryInfo || it.dietary || null,
              invima: it.invima || null,
              images: Array.isArray(it.images) && it.images.length > 0 ? it.images : [it.image || it.photo].filter(Boolean),
              photo: (Array.isArray(it.images) && it.images[0]) || it.image || it.photo || null
            }))
          };
          activarVistaTienda();
          return true;
        }
      } catch (_) {}

      // 4. Si la tienda no existe ni en Firestore ni localmente, MOSTRAR PANTALLA DE ERROR
      // ESTRICTO: NUNCA caer en productos ficticios o de otra tienda
      if (loadingEl) loadingEl.style.display = 'none';
      if (mainEl) mainEl.style.display = 'none';
      if (notFoundEl) {
        if (firestoreError && (firestoreError.code === 'permission-denied' || String(firestoreError).includes('permission') || String(firestoreError).includes('403'))) {
          document.getElementById('storeNotFoundTitle').innerText = 'Acceso Restringido en Firebase';
          document.getElementById('storeNotFoundMsg').innerHTML = `
            <div style="margin-bottom:12px; font-weight:700; color:#DC2626; font-size:13.5px;">
              ⚠️ Cloud Firestore rechazó la consulta de esta tienda pública (Error: permission-denied / 403).
            </div>
            <div style="font-size:12.5px; color:var(--text-muted); line-height:1.55; margin-bottom:16px;">
              Las Reglas de Seguridad en Firebase (proyecto <b>zentra-d2b9e</b>) están bloqueando la lectura a clientes externos que no han iniciado sesión con Google.
            </div>
            <div style="background:#FFF1F2; border:1px solid #FECDD3; border-radius:12px; padding:14px; text-align:left; font-size:12px; color:#9F1239; margin-bottom:18px;">
              <div style="font-weight:800; font-size:13px; margin-bottom:6px;">🛠️ Solución en 1 minuto en Firebase Console:</div>
              1. Entra a <a href="https://console.firebase.google.com/project/zentra-d2b9e/firestore/rules" target="_blank" style="color:#E11D48; font-weight:800; text-decoration:underline;">Firebase Console > Firestore Database > Reglas</a><br>
              2. Reemplaza o agrega la regla para tiendas públicas:<br>
              <pre style="background:#881337; color:#FFF; padding:8px 10px; border-radius:8px; margin:8px 0; font-size:11px; overflow-x:auto;">rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /retail_catalogos/{bizId} {
      allow read, write: if true;
      match /pedidos/{pedidoId} {
        allow read, write: if true;
      }
    }
    match /retail_tiendas/{bizId} {
      allow read, write: if true;
      match /pedidos/{pedidoId} {
        allow read, write: if true;
      }
    }
  }
}</pre>
              3. Haz clic en <b>Publicar (Publish)</b> y pulsa el botón Reintentar abajo.
            </div>
            <button type="button" onclick="location.reload()" style="background:var(--primary); color:#FFF; border:none; padding:10px 22px; border-radius:12px; font-weight:800; font-size:13px; cursor:pointer; box-shadow:var(--shadow-sm);">
              🔄 Reintentar Carga
            </button>
          `;
        } else {
          document.getElementById('storeNotFoundTitle').innerText = 'Tienda no encontrada';
          document.getElementById('storeNotFoundMsg').innerText = `No encontramos una tienda pública activa con el identificador "${bizId}". Asegúrate de que el comercio haya publicado su catálogo en línea desde Zentra o solicita el enlace actualizado.`;
        }
        notFoundEl.style.display = 'block';
      }
      return false;
    }

    function activarVistaTienda() {
      const loadingEl = document.getElementById('storeLoadingState');
      const notFoundEl = document.getElementById('storeNotFoundState');
      const mainEl = document.getElementById('storeMainContent');

      if (loadingEl) loadingEl.style.display = 'none';
      if (notFoundEl) notFoundEl.style.display = 'none';
      if (mainEl) mainEl.style.display = 'block';

      // Detectar y aplicar paleta de colores del tema clásico si corresponde a TM Diseños
      const isTmDisenos = (storeData.bizId === 'biz_tm_disenos') ||
                          (storeData.theme === 'clasico') ||
                          (storeData.theme === 'nude') ||
                          (storeData.theme === 'theme-clasico-v1') ||
                          (storeData.name && storeData.name.toLowerCase().includes('tm diseñ'));

      if (isTmDisenos) {
        document.body.classList.add('theme-clasico');
      } else {
        document.body.classList.remove('theme-clasico');
      }

      renderizarHeaderTienda();
      renderizarCategorias();
      renderizarProductos();

      // Verificar si la URL trae un producto específico (?p=... o ?prod=... o ?producto=...)
      verificarDeepLinkProducto();

      // Escuchar cambios del catálogo en vivo desde Firebase Firestore
      iniciarEscuchadorTiendaPublica(storeData.bizId);
    }

    // ==========================================
    // ESCUCHADOR EN VIVO NUBE (TIENDA PÚBLICA)
    // ==========================================
    let unsubscribeTiendaPublica = null;

    function iniciarEscuchadorTiendaPublica(bizId) {
      if (!fbDb || !bizId || unsubscribeTiendaPublica) return;
      try {
        unsubscribeTiendaPublica = fbDb.collection('retail_catalogos').doc(bizId)
          .onSnapshot(snap => {
            if (!snap || !snap.exists) return;
            const data = snap.data();
            if (Array.isArray(data.catalog)) {
              const newCat = data.catalog.map((it, idx) => ({
                id: String(it.id || `p_${idx}`),
                name: it.name || 'Producto',
                price: Number(it.price) || 0,
                category: it.category || it.cat || 'General',
                desc: it.desc || it.description || '',
                dietaryInfo: it.dietaryInfo || it.dietary || null,
                invima: it.invima || null,
                images: Array.isArray(it.images) && it.images.length > 0 ? it.images : [it.photo || it.image].filter(Boolean),
                photo: (Array.isArray(it.images) && it.images[0]) || it.photo || it.image || null
              }));

              const curSig = JSON.stringify(storeData.catalog.map(x => `${x.id}_${x.name}_${x.price}_${(x.images||[]).length}`));
              const newSig = JSON.stringify(newCat.map(x => `${x.id}_${x.name}_${x.price}_${(x.images||[]).length}`));

              if (curSig !== newSig) {
                storeData.catalog = newCat;
                if (data.name) storeData.name = data.name;
                if (data.phone) storeData.phone = data.phone;
                if (data.qrImage) storeData.qrImage = data.qrImage;
                renderizarHeaderTienda();
                renderizarCategorias();
                renderizarProductos();
              }
            }
          }, err => console.warn('Snapshot tienda_publica:', err));
      } catch (e) {
        console.warn('Listener tienda pública:', e);
      }
    }

    // ==========================================
    // DEEP LINK DE PRODUCTO Y CONTROL DE URL
    // ==========================================
    function obtenerParametroProductoUrl() {
      const params = new URLSearchParams(window.location.search);
      return params.get('p') || params.get('prod') || params.get('producto') || null;
    }

    function verificarDeepLinkProducto() {
      const targetProdId = obtenerParametroProductoUrl();
      if (!targetProdId) return;

      const p = storeData.catalog.find(x => String(x.id) === String(targetProdId.trim()));
      if (p) {
        setTimeout(() => {
          verDetalleProductoCliente(p.id, true);
        }, 120);
      } else {
        console.warn('Producto deep link no encontrado en catálogo:', targetProdId);
      }
    }

    function limpiarParametroProductoUrl() {
      try {
        const url = new URL(window.location.href);
        let changed = false;
        ['p', 'prod', 'producto'].forEach(k => {
          if (url.searchParams.has(k)) {
            url.searchParams.delete(k);
            changed = true;
          }
        });
        if (changed) {
          window.history.replaceState({}, document.title, url.toString());
        }
      } catch (_) {}
    }

    function renderizarHeaderTienda() {
      document.getElementById('storeName').innerText = storeData.name;
      document.title = `${storeData.name} • Catálogo y Pedidos en Línea`;
      if (storeData.phone) {
        const phoneEl = document.getElementById('storePhoneText');
        if (phoneEl) {
          phoneEl.innerHTML = `📞 WhatsApp: <span style="text-decoration:underline;">${storeData.phone}</span>`;
          phoneEl.style.cursor = 'pointer';
          phoneEl.onclick = () => despacharWhatsApp(storeData.phone, `¡Hola *${storeData.name}*! 👋 Tengo una consulta sobre su catálogo en línea.`);
        }
      }

      const avatarBox = document.getElementById('storeAvatar');
      if (storeData.logo && /^(https?:\/\/|data:image\/)/i.test(storeData.logo)) {
        avatarBox.innerHTML = `<img src="${storeData.logo}" alt="${storeData.name}" style="width:100%; height:100%; object-fit:cover; border-radius:inherit; display:block;">`;
        avatarBox.style.padding = '0';
        avatarBox.style.overflow = 'hidden';
      } else {
        const initials = storeData.name.split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase();
        avatarBox.innerText = initials || '🏪';
      }

      // Píldoras de Medios de Pago
      const pillsContainer = document.getElementById('storePaymentPills');
      pillsContainer.innerHTML = '';
      if (storeData.nequi) {
        pillsContainer.innerHTML += `<div class="payment-pill">🟣 Nequi: ${storeData.nequi}</div>`;
      }
      if (storeData.brebe) {
        pillsContainer.innerHTML += `<div class="payment-pill">🟢 Bre-Be: ${storeData.brebe}</div>`;
      }
      if (storeData.bancolombia) {
        pillsContainer.innerHTML += `<div class="payment-pill">🔵 Bancolombia</div>`;
      }
      if (storeData.qrImage) {
        pillsContainer.innerHTML += `<div class="payment-pill">📲 QR Disponible</div>`;
      }
    }

    function renderizarCategorias() {
      const container = document.getElementById('categoryPills');
      const cats = ['todos', ...new Set(storeData.catalog.map(p => p.category || 'General'))];
      container.innerHTML = cats.map(c => `
        <button class="cat-btn ${c === activeCategory ? 'active' : ''}" onclick="filtrarCategoria('${c}', this)">
          ${c === 'todos' ? 'Todos los productos' : c}
        </button>
      `).join('');
    }

    function filtrarCategoria(cat, btn) {
      activeCategory = cat;
      document.querySelectorAll('.cat-btn').forEach(b => b.classList.remove('active'));
      if (btn) btn.classList.add('active');
      renderizarProductos();
    }

    function filtrarProductos() {
      renderizarProductos();
    }

    function renderizarProductos() {
      const grid = document.getElementById('catalogGrid');
      const empty = document.getElementById('emptyCatalog');
      const query = document.getElementById('searchInput').value.toLowerCase().trim();

      let items = storeData.catalog.filter(p => {
        const matchesCat = activeCategory === 'todos' || (p.category || 'General') === activeCategory;
        const matchesQuery = !query || p.name.toLowerCase().includes(query) || (p.desc && p.desc.toLowerCase().includes(query));
        return matchesCat && matchesQuery;
      });

      if (items.length === 0) {
        grid.innerHTML = '';
        empty.style.display = 'block';
        return;
      }

      empty.style.display = 'none';
      grid.innerHTML = items.map(p => {
        const inCart = cart.find(c => String(c.id) === String(p.id));
        const qty = inCart ? inCart.cant : 0;
        const totalFotos = (Array.isArray(p.images) && p.images.length > 0) ? p.images.length : (p.photo ? 1 : 0);
        const imgHtml = p.photo 
          ? `<img src="${p.photo}" alt="${p.name}">` 
          : `<span>🛍️</span>`;

        const fotoBadgeHtml = totalFotos > 1 
          ? `<span style="position:absolute; bottom:5px; right:5px; background:rgba(15,23,42,0.78); color:#FFFFFF; font-size:9.5px; font-weight:800; padding:2px 6px; border-radius:8px; display:inline-flex; align-items:center; gap:2px; backdrop-filter:blur(2px);">📷 ${totalFotos}</span>`
          : '';

        const badgesHtml = `
          ${p.dietaryInfo ? `<span style="font-size:9.5px; font-weight:700; background:#ECFDF5; color:#065F46; border:1px solid #A7F3D0; padding:1.5px 6px; border-radius:8px; max-width:180px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; display:inline-block;" title="Información Dietaria: ${p.dietaryInfo}">🌿 ${p.dietaryInfo}</span>` : ''}
          ${p.invima ? `<span style="font-size:9.5px; font-weight:700; background:#EFF6FF; color:#1D4ED8; border:1px solid #BFDBFE; padding:1.5px 6px; border-radius:8px; max-width:180px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; display:inline-block;" title="Registro INVIMA: ${p.invima}">🛡️ INVIMA: ${p.invima}</span>` : ''}
        `;

        const btnHtml = qty > 0
          ? `<div class="qty-stepper" onclick="event.stopPropagation()">
              <button type="button" onclick="modificarCantidad('${p.id}', -1)">-</button>
              <span>${qty}</span>
              <button type="button" onclick="modificarCantidad('${p.id}', 1)">+</button>
             </div>`
          : `<button type="button" class="btn-add-cart" onclick="event.stopPropagation(); agregarAlCarrito('${p.id}')" title="Agregar al carrito de compras">
              <span class="material-symbols-outlined" style="font-size:16px;">add_shopping_cart</span>
              <span>+ Carrito</span>
             </button>`;

        return `
          <div class="product-card" onclick="verDetalleProductoCliente('${p.id}', false)" style="cursor:pointer;" title="Toca para ver características del producto">
            <div class="product-img-box" style="position:relative;">
              ${imgHtml}
              ${fotoBadgeHtml}
            </div>
            <div class="product-details">
              <div>
                <div class="product-title">${p.name}</div>
                ${(p.dietaryInfo || p.invima) ? `<div style="display:flex; flex-wrap:wrap; gap:4px; margin-top:3px; margin-bottom:2px;">${badgesHtml}</div>` : ''}
                <div class="product-desc">${p.desc || p.category || ''}</div>
              </div>
              <div class="product-bottom-row">
                <div class="product-price">$${(p.price || 0).toLocaleString('es-CO')} COP</div>
                <div>${btnHtml}</div>
              </div>
            </div>
          </div>
        `;
      }).join('');
    }

    let prodClienteActivoId = null;
    let cliFotoActivaIndex = 0;
    let cliFotosLista = [];
    let isDeepLinkActivo = false;

    function verDetalleProductoCliente(prodId, isDeepLink = false) {
      const p = storeData.catalog.find(x => String(x.id) === String(prodId));
      if (!p) return;
      prodClienteActivoId = p.id;
      isDeepLinkActivo = isDeepLink;

      document.getElementById('cliDetalleCat').innerText = p.category || 'General';
      document.getElementById('cliDetalleNombre').innerText = p.name || '';
      document.getElementById('cliDetallePrecio').innerText = `$${(Number(p.price)||0).toLocaleString('es-CO')} COP`;

      // Badge de Producto Compartido / Deep Link
      const deepBadge = document.getElementById('cliDetalleDeepBadge');
      if (deepBadge) {
        deepBadge.style.display = isDeepLink ? 'inline-block' : 'none';
      }

      // Registro INVIMA
      const invimaBadge = document.getElementById('cliDetalleInvimaBadge');
      const invimaText = document.getElementById('cliDetalleInvimaText');
      if (invimaBadge && invimaText) {
        if (p.invima && p.invima.trim()) {
          invimaText.innerText = p.invima.trim();
          invimaBadge.style.display = 'inline-block';
        } else {
          invimaBadge.style.display = 'none';
        }
      }

      // Información Dietaria / Nutricional
      const dietaryBox = document.getElementById('cliDetalleDietaryBox');
      const dietaryText = document.getElementById('cliDetalleDietaryText');
      if (dietaryBox && dietaryText) {
        if (p.dietaryInfo && p.dietaryInfo.trim()) {
          dietaryText.innerText = p.dietaryInfo.trim();
          dietaryBox.style.display = 'block';
        } else {
          dietaryBox.style.display = 'none';
        }
      }

      // Galería de imágenes (1 a 3 fotos)
      const imgs = (Array.isArray(p.images) && p.images.length > 0)
        ? p.images
        : [p.photo || p.image].filter(Boolean);

      renderizarGaleriaCliente(imgs, 0);

      // Descripción
      document.getElementById('cliDetalleDesc').innerText = p.desc || p.description || 'Producto disponible para pedido a domicilio o entrega inmediata en tienda.';

      // Enlace para explorar el resto de la tienda
      const linkExplorar = document.getElementById('cliDetalleExplorarTienda');
      if (linkExplorar) {
        linkExplorar.style.display = isDeepLink ? 'block' : 'none';
      }

      actualizarBotonModalDetalleCliente();
      document.getElementById('modalDetalleProductoCliente').style.display = 'flex';
    }

    function renderizarGaleriaCliente(imgs, activeIdx = 0) {
      cliFotosLista = Array.isArray(imgs) ? imgs.filter(Boolean) : [];
      cliFotoActivaIndex = Math.min(activeIdx, Math.max(0, cliFotosLista.length - 1));

      const imgBox = document.getElementById('cliDetalleImgBox');
      const thumbsRow = document.getElementById('cliDetalleThumbsRow');

      if (!imgBox) return;

      if (cliFotosLista.length === 0) {
        imgBox.innerHTML = '<span style="font-size:52px;">🛍️</span>';
        if (thumbsRow) thumbsRow.style.display = 'none';
        return;
      }

      const activeSrc = cliFotosLista[cliFotoActivaIndex];
      imgBox.innerHTML = `<img src="${activeSrc}" alt="Foto producto" style="width:100%; height:100%; object-fit:contain; border-radius:18px;">`;

      if (thumbsRow) {
        if (cliFotosLista.length > 1) {
          thumbsRow.style.display = 'flex';
          thumbsRow.innerHTML = cliFotosLista.map((src, idx) => `
            <div onclick="cambiarFotoDetalleCliente(${idx})" style="width:48px; height:48px; border-radius:12px; border:2px solid ${idx === cliFotoActivaIndex ? 'var(--primary)' : 'var(--border)'}; overflow:hidden; cursor:pointer; background:#FFFFFF; padding:2px; display:flex; align-items:center; justify-content:center; box-shadow:${idx === cliFotoActivaIndex ? '0 2px 8px rgba(0,108,70,0.3)' : 'none'}; transition:all 0.15s ease;">
              <img src="${src}" style="width:100%; height:100%; object-fit:cover; border-radius:8px;">
            </div>
          `).join('');
        } else {
          thumbsRow.style.display = 'none';
        }
      }
    }

    function cambiarFotoDetalleCliente(idx) {
      cliFotoActivaIndex = idx;
      renderizarGaleriaCliente(cliFotosLista, idx);
    }

    function actualizarBotonModalDetalleCliente() {
      if (!prodClienteActivoId) return;
      const cont = document.getElementById('cliDetalleAcciones');
      if (!cont) return;

      const inCart = cart.find(c => String(c.id) === String(prodClienteActivoId));
      const qty = inCart ? inCart.cant : 0;

      if (isDeepLinkActivo) {
        // En modo deep link (el cliente llegó con el enlace directo del producto)
        cont.innerHTML = `
          <div style="display:flex; flex-direction:column; gap:8px;">
            <button type="button" onclick="hacerPedidoInmediatoProducto('${prodClienteActivoId}')" style="width:100%; background:linear-gradient(135deg, #16A34A 0%, #22C55E 100%); color:#FFFFFF; border:none; padding:13px; border-radius:14px; font-weight:800; font-size:14px; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:8px; box-shadow:0 4px 14px rgba(22,163,74,0.3);">
              <span class="material-symbols-outlined" style="font-size:20px;">bolt</span>
              <span>⚡ Hacer Pedido Inmediato</span>
            </button>
            <div style="display:flex; align-items:center; gap:8px;">
              ${qty > 0 ? `
                <div style="flex:1; display:flex; align-items:center; justify-content:space-between; background:var(--bg); border:1px solid var(--border); border-radius:14px; padding:8px 12px;">
                  <span style="font-size:11.5px; font-weight:700; color:var(--text-muted);">${qty} en carrito</span>
                  <div class="qty-stepper">
                    <button type="button" onclick="modificarCantidad('${prodClienteActivoId}', -1); actualizarBotonModalDetalleCliente();">-</button>
                    <span>${qty}</span>
                    <button type="button" onclick="modificarCantidad('${prodClienteActivoId}', 1); actualizarBotonModalDetalleCliente();">+</button>
                  </div>
                </div>
              ` : `
                <button type="button" onclick="agregarAlCarrito('${prodClienteActivoId}'); actualizarBotonModalDetalleCliente();" style="flex:1; background:var(--primary-soft); color:var(--primary); border:1.5px solid var(--primary); padding:10px 14px; border-radius:14px; font-weight:800; font-size:12px; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:6px;">
                  <span class="material-symbols-outlined" style="font-size:18px;">add_shopping_cart</span>
                  <span>+ Agregar al Carrito</span>
                </button>
              `}
            </div>
          </div>
        `;
      } else {
        // Modo normal desde la cuadrícula de catálogo
        if (qty > 0) {
          cont.innerHTML = `
            <div style="display:flex; align-items:center; justify-content:space-between; background:var(--bg); border:1px solid var(--border); border-radius:14px; padding:8px 14px;">
              <span style="font-size:12px; font-weight:700; color:var(--text-muted);">${qty} en tu carrito</span>
              <div class="qty-stepper">
                <button type="button" onclick="modificarCantidad('${prodClienteActivoId}', -1); actualizarBotonModalDetalleCliente();">-</button>
                <span>${qty}</span>
                <button type="button" onclick="modificarCantidad('${prodClienteActivoId}', 1); actualizarBotonModalDetalleCliente();">+</button>
              </div>
            </div>
          `;
        } else {
          cont.innerHTML = `
            <button type="button" onclick="agregarAlCarrito('${prodClienteActivoId}'); actualizarBotonModalDetalleCliente();" style="width:100%; background:var(--primary); color:#FFFFFF; border:none; padding:13px; border-radius:14px; font-weight:800; font-size:13.5px; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:8px; box-shadow:var(--shadow-sm);">
              <span class="material-symbols-outlined" style="font-size:18px;">add_shopping_cart</span>
              <span>Agregar al Carrito de Compra</span>
            </button>
          `;
        }
      }
    }

    function hacerPedidoInmediatoProducto(prodId) {
      const prod = storeData.catalog.find(p => String(p.id) === String(prodId));
      if (!prod) return;

      const existing = cart.find(c => String(c.id) === String(prodId));
      if (!existing) {
        cart.push({
          id: String(prod.id),
          name: prod.name,
          price: prod.price || 0,
          cant: 1,
          photo: prod.photo || null
        });
      }
      actualizarBarraCarrito();
      renderizarProductos();
      cerrarDetalleProductoCliente();
      abrirDrawerCarrito();
      showStoreToast(`✓ Preparando pedido de ${prod.name}`);
    }

    function cerrarDetalleProductoCliente() {
      const modal = document.getElementById('modalDetalleProductoCliente');
      if (modal) modal.style.display = 'none';
      prodClienteActivoId = null;
      isDeepLinkActivo = false;
    }

    function cerrarDetalleYVerTienda() {
      cerrarDetalleProductoCliente();
      limpiarParametroProductoUrl();
      const catalogEl = document.getElementById('catalogGrid');
      if (catalogEl) {
        catalogEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      showStoreToast('🛍️ Explorando todos los productos del catálogo');
    }

    function agregarAlCarrito(prodId) {
      const prod = storeData.catalog.find(p => String(p.id) === String(prodId));
      if (!prod) return;
      const existing = cart.find(c => String(c.id) === String(prodId));
      if (existing) {
        existing.cant += 1;
      } else {
        cart.push({
          id: String(prod.id),
          name: prod.name,
          price: prod.price || 0,
          cant: 1,
          photo: prod.photo || null
        });
      }
      actualizarBarraCarrito();
      renderizarProductos();
      showStoreToast(`✓ ${prod.name} agregado al carrito`);
    }

    function modificarCantidad(prodId, delta) {
      const item = cart.find(c => String(c.id) === String(prodId));
      if (!item) return;
      item.cant += delta;
      if (item.cant <= 0) {
        cart = cart.filter(c => String(c.id) !== String(prodId));
      }
      actualizarBarraCarrito();
      renderizarProductos();
      renderizarItemsDrawer();
    }

    function actualizarBarraCarrito() {
      const bar = document.getElementById('floatingCartBar');
      const totalCount = cart.reduce((acc, it) => acc + it.cant, 0);
      const totalPrice = cart.reduce((acc, it) => acc + (it.cant * it.price), 0);

      if (totalCount > 0) {
        bar.style.display = 'flex';
        document.getElementById('cartBadgeCount').innerText = `${totalCount} ${totalCount === 1 ? 'producto' : 'productos'}`;
        document.getElementById('cartBadgeTotal').innerText = `$${totalPrice.toLocaleString('es-CO')} COP`;
      } else {
        bar.style.display = 'none';
        cerrarDrawerCarrito();
      }
    }

    function abrirDrawerCarrito() {
      if (cart.length === 0) return;
      renderizarItemsDrawer();
      document.getElementById('cartDrawer').style.display = 'flex';
    }

    function cerrarDrawerCarrito() {
      document.getElementById('cartDrawer').style.display = 'none';
    }

    function renderizarItemsDrawer() {
      const list = document.getElementById('cartItemsList');
      const totalCount = cart.reduce((acc, it) => acc + it.cant, 0);
      const totalPrice = cart.reduce((acc, it) => acc + (it.cant * it.price), 0);

      document.getElementById('drawerItemCount').innerText = `(${totalCount} ${totalCount === 1 ? 'producto' : 'productos'})`;
      document.getElementById('drawerTotalVal').innerText = `$${totalPrice.toLocaleString('es-CO')} COP`;

      if (cart.length === 0) {
        list.innerHTML = '<p style="text-align:center; color:var(--text-muted); font-size:12px; padding:20px;">Tu carrito está vacío.</p>';
        return;
      }

      list.innerHTML = cart.map(it => `
        <div class="cart-item-row">
          <div class="cart-item-name">${it.name}</div>
          <div class="qty-stepper" style="transform:scale(0.88);">
            <button type="button" onclick="modificarCantidad('${it.id}', -1)">-</button>
            <span>${it.cant}</span>
            <button type="button" onclick="modificarCantidad('${it.id}', 1)">+</button>
          </div>
          <div class="cart-item-price">$${(it.cant * it.price).toLocaleString('es-CO')}</div>
        </div>
      `).join('');
    }

    // PEDIDO DIRECTO DE UN SOLO PRODUCTO VÍA WHATSAPP (1-TAP ORDER)
    function pedirProductoDirecto(prodId) {
      const prod = storeData.catalog.find(p => String(p.id) === String(prodId));
      if (!prod) return;

      const consecutivoNum = Math.floor(1000 + Math.random() * 9000);
      const orderId = `PED-${consecutivoNum}`;
      const priceText = (prod.price || 0).toLocaleString('es-CO');

      const targetPhone = storeData.phone || '3124567890';
      const msg = `¡Hola *${storeData.name}*! 👋\n\n` +
                  `Me gustaría hacer el pedido de este producto de su catálogo en línea:\n\n` +
                  `🛍️ *${prod.name}*\n` +
                  `💰 *Precio:* $${priceText} COP\n` +
                  `🆔 *Ref:* #${orderId}\n\n` +
                  `¿Tienen disponibilidad? Me gustaría coordinar los detalles del pedido y el pago. ¡Muchas gracias!`;

      // Payload para registrar en Firestore para que aparezca en el panel del comerciante
      const quickOrder = {
        orderId: orderId,
        bizId: storeData.bizId,
        storeName: storeData.name,
        client: {
          name: 'Cliente WhatsApp Directo',
          phone: '',
          address: 'Por acordar vía WhatsApp',
          notes: `Interés directo en: ${prod.name}`
        },
        items: [{
          id: String(prod.id),
          name: prod.name,
          cant: 1,
          price: prod.price || 0,
          subtotal: prod.price || 0
        }],
        total: prod.price || 0,
        paymentMethod: 'Por acordar',
        status: 'pendiente_pago',
        incomeRegistered: false,
        createdAt: new Date().toISOString()
      };

      currentCreatedOrder = quickOrder;

      // Registrar en Firestore sin bloquear la navegación
      if (fbDb && storeData.bizId) {
        fbDb.collection('retail_catalogos')
            .doc(storeData.bizId)
            .collection('pedidos')
            .doc(orderId)
            .set(quickOrder)
            .catch(err => console.warn('Sync pedido directo en Firestore:', err));
      }

      // Guardar localmente
      try {
        const localKey = `zentra_retail_orders_${storeData.bizId}`;
        const existing = JSON.parse(localStorage.getItem(localKey) || '[]');
        existing.unshift(quickOrder);
        localStorage.setItem(localKey, JSON.stringify(existing));
      } catch (_) {}

      // Abrir WhatsApp inmediatamente
      despacharWhatsApp(targetPhone, msg);
      showStoreToast(`💬 Abriendo WhatsApp con ${storeData.name}...`);
    }

    let voucherBase64 = null;

    function procesarVoucherCliente(input) {
      if (!input.files || !input.files[0]) return;
      const file = input.files[0];
      const reader = new FileReader();
      reader.onload = function(e) {
        const img = new Image();
        img.onload = function() {
          const canvas = document.createElement('canvas');
          const maxDim = 700;
          let w = img.width;
          let h = img.height;
          if (w > maxDim || h > maxDim) {
            if (w > h) {
              h = Math.round((h * maxDim) / w);
              w = maxDim;
            } else {
              w = Math.round((w * maxDim) / h);
              h = maxDim;
            }
          }
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          voucherBase64 = canvas.toDataURL('image/jpeg', 0.75);

          const previewCont = document.getElementById('voucherPreviewContainer');
          const previewImg = document.getElementById('voucherPreviewImg');
          const btnQuitar = document.getElementById('btnQuitarVoucher');
          if (previewCont && previewImg) {
            previewImg.src = voucherBase64;
            previewCont.style.display = 'block';
          }
          if (btnQuitar) btnQuitar.style.display = 'inline-block';
          showStoreToast('✓ Comprobante adjuntado con éxito');
        };
        img.src = e.target.result;
      };
      reader.readAsDataURL(file);
    }

    function quitarVoucherCliente() {
      voucherBase64 = null;
      const fileInp = document.getElementById('custVoucherFile');
      if (fileInp) fileInp.value = '';
      const previewCont = document.getElementById('voucherPreviewContainer');
      const btnQuitar = document.getElementById('btnQuitarVoucher');
      if (previewCont) previewCont.style.display = 'none';
      if (btnQuitar) btnQuitar.style.display = 'none';
      showStoreToast('Comprobante retirado');
    }

    function actualizarInfoMedioPagoCheckout(medio) {
      // Opcional feedback según medio
    }

    // CONFIRMAR PEDIDO DEL CARRITO Y DESPACHAR A WHATSAPP
    async function confirmarPedido() {
      if (cart.length === 0) {
        showStoreToast('Tu carrito está vacío. Agrega al menos un producto para hacer el pedido.');
        return;
      }

      let name = (document.getElementById('custName')?.value || '').trim();
      let phone = (document.getElementById('custPhone')?.value || '').trim();
      let address = (document.getElementById('custAddress')?.value || '').trim();
      let neighborhood = (document.getElementById('custNeighborhood')?.value || '').trim();
      const paymentMethod = document.getElementById('custPaymentMethod')?.value || 'Nequi';
      const notes = (document.getElementById('custNotes')?.value || '').trim();

      if (!name) {
        name = 'Cliente Web';
      }

      if (!address) {
        address = 'Por coordinar por WhatsApp / Recoger en tienda';
      }

      const total = cart.reduce((acc, it) => acc + (it.cant * it.price), 0);
      const consecutivoNum = Math.floor(1000 + Math.random() * 9000);
      const orderId = `PED-${consecutivoNum}`;

      const itemsText = cart.map(it => `• ${it.cant}x ${it.name} ($${(it.cant * it.price).toLocaleString('es-CO')})`).join('\n');

      const orderPayload = {
        orderId: orderId,
        bizId: storeData.bizId,
        storeName: storeData.name,
        client: {
          name: name,
          phone: phone,
          address: address,
          neighborhood: neighborhood,
          notes: notes
        },
        items: cart.map(it => ({
          id: String(it.id),
          name: it.name,
          cant: it.cant,
          price: it.price,
          subtotal: it.cant * it.price
        })),
        total: total,
        paymentMethod: paymentMethod,
        status: 'recibido',
        hasVoucher: !!voucherBase64,
        voucherImage: voucherBase64 || null,
        courier: null,
        createdAt: new Date().toISOString()
      };

      currentCreatedOrder = orderPayload;

      // 1. Construir mensaje de WhatsApp con formato prolijo
      let msg = `¡Hola *${storeData.name}*! 👋\n\n` +
                `Acabo de realizar mi pedido desde tu catálogo en línea:\n` +
                `📦 *Pedido:* #${orderId}\n` +
                `👤 *Cliente:* ${name}\n`;
      if (phone) msg += `📞 *Teléfono:* ${phone}\n`;
      msg += `📍 *Entrega:* ${address}${neighborhood ? ' - Barrio: ' + neighborhood : ''}\n`;
      if (notes) msg += `📝 *Notas:* ${notes}\n`;
      msg += `\n🛒 *Productos:*\n${itemsText}\n\n` +
             `💰 *TOTAL A PAGAR:* $${total.toLocaleString('es-CO')} COP\n` +
             `💳 *Medio de Pago:* ${paymentMethod}\n`;
      msg += `📸 *Soporte de Pago:* Te comparto la captura de mi comprobante a continuación por este mismo chat.\n\n`;
      msg += `Quedo atento(a) para confirmar la disponibilidad y despacho. ¡Muchas gracias! 🙌`;

      // 2. Guardar en Firestore en segundo plano (dual write para retail_catalogos y retail_tiendas)
      if (fbDb && storeData.bizId) {
        fbDb.collection('retail_catalogos')
            .doc(storeData.bizId)
            .collection('pedidos')
            .doc(orderId)
            .set(orderPayload)
            .catch(err => console.warn('Error retail_catalogos Firestore:', err));

        fbDb.collection('retail_tiendas')
            .doc(storeData.bizId)
            .collection('pedidos')
            .doc(orderId)
            .set(orderPayload)
            .catch(err => console.warn('Error retail_tiendas Firestore:', err));
      }

      // 3. Guardar en localStorage para consulta local en el navegador
      try {
        const localOrdersKey = `zentra_retail_orders_${storeData.bizId}`;
        const existing = JSON.parse(localStorage.getItem(localOrdersKey) || '[]');
        existing.unshift(orderPayload);
        localStorage.setItem(localOrdersKey, JSON.stringify(existing));
      } catch (_) {}

      // 4. Despachar inmediatamente a WhatsApp en el contexto del click del usuario
      const targetPhone = storeData.phone || '3124567890';
      despacharWhatsApp(targetPhone, msg);

      // 5. Cerrar Drawer y Mostrar Pantalla de Cuentas para Transferir
      cerrarDrawerCarrito();
      mostrarModalExito(orderPayload);

      // 6. Limpiar carrito
      cart = [];
      voucherBase64 = null;

      actualizarBarraCarrito();
      renderizarProductos();

      showStoreToast(`✓ Pedido #${orderId} despachado a WhatsApp`);
    }

    function mostrarModalExito(order) {
      document.getElementById('successOrderNum').innerText = `#${order.orderId}`;
      document.getElementById('successTotalText').innerText = `$${order.total.toLocaleString('es-CO')} COP`;

      // Armar resumen de cuentas bancarias de la tienda
      const pBox = document.getElementById('successPaymentDetails');
      let lines = [`<b style="color:#0F172A;">Medios Autorizados para Pagar:</b>`];
      if (storeData.nequi) lines.push(`• 🟣 <b>Nequi:</b> ${storeData.nequi}`);
      if (storeData.brebe) lines.push(`• 🟢 <b>Bre-Be:</b> ${storeData.brebe}`);
      if (storeData.daviplata) lines.push(`• 🟡 <b>Daviplata:</b> ${storeData.daviplata}`);
      if (storeData.bancolombia) lines.push(`• 🔵 <b>Bancolombia:</b> ${storeData.bancolombia}`);
      pBox.innerHTML = lines.join('<br>');

      // Mostrar QR si la tienda lo tiene configurado
      const qrBox = document.getElementById('successQrBox');
      const qrImg = document.getElementById('successQrImg');
      if (storeData.qrImage && qrImg) {
        qrImg.src = storeData.qrImage;
        qrBox.style.display = 'block';
      } else {
        qrBox.style.display = 'none';
      }

      document.getElementById('successModal').style.display = 'flex';
    }

    function cerrarModalExito() {
      document.getElementById('successModal').style.display = 'none';
      cerrarDetalleProductoCliente();
      limpiarParametroProductoUrl();
      const catalogEl = document.getElementById('catalogGrid');
      if (catalogEl) {
        catalogEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      showStoreToast('🛍️ Explora más productos de nuestra tienda');
    }

    function notificarPorWhatsApp() {
      if (!currentCreatedOrder) return;
      const o = currentCreatedOrder;
      const targetPhone = storeData.phone || '3124567890';

      const itemsText = o.items.map(it => `• ${it.cant}x ${it.name} ($${it.subtotal.toLocaleString('es-CO')})`).join('\n');
      const msg = `¡Hola *${storeData.name}*! 👋\n\n` +
                  `Te contacto respecto a mi pedido web:\n` +
                  `*Pedido:* #${o.orderId}\n` +
                  `*Cliente:* ${o.client.name}\n` +
                  `*Dirección:* ${o.client.address}\n\n` +
                  `*Productos:*\n${itemsText}\n\n` +
                  `💰 *Total a Pagar:* $${o.total.toLocaleString('es-CO')} COP\n` +
                  `💳 *Medio de Pago:* ${o.paymentMethod}\n\n` +
                  `Adjunto te envío el comprobante de la transferencia para confirmar el pago y comenzar la preparación. ¡Muchas gracias!`;

      despacharWhatsApp(targetPhone, msg);
    }

    function despacharWhatsApp(telefono, texto) {
      if (!texto) return;

      // Respaldo inmediato en portapapeles
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(texto).catch(() => {});
        }
      } catch (_) {}

      const cleanPhone = (telefono || '').replace(/\D/g, '');
      let fullPhone = cleanPhone;
      if (cleanPhone.length === 10) {
        fullPhone = '57' + cleanPhone;
      }

      const encoded = encodeURIComponent(texto);
      
      // Enlace universal compatible con app nativa en Android/iOS y web en PC
      const waUrl = fullPhone 
        ? `https://api.whatsapp.com/send?phone=${fullPhone}&text=${encoded}`
        : `https://api.whatsapp.com/send?text=${encoded}`;

      // Inyección y clic en enlace DOM para sortear bloqueador de popups en navegadores móviles
      const a = document.createElement('a');
      a.href = waUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => a.remove(), 300);
    }

    let toastTimeout = null;
    function showStoreToast(msg) {
      let t = document.getElementById('storeToast');
      if (!t) {
        t = document.createElement('div');
        t.id = 'storeToast';
        t.className = 'store-toast';
        document.body.appendChild(t);
      }
      t.innerText = msg;
      t.classList.add('show');
      if (toastTimeout) clearTimeout(toastTimeout);
      toastTimeout = setTimeout(() => {
        t.classList.remove('show');
      }, 3000);
    }
