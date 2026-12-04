    // ==========================================
    // CONFIGURACIÓN CLOUD FIRESTORE
    // ==========================================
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
    let fbAuth = null;
    let fbAuthReadyPromise = null;

    try {
      if (typeof firebase !== 'undefined') {
        fbApp = firebase.initializeApp(firebaseConfig, 'zentraAppInstance');
        fbDb = fbApp.firestore();
        if (fbApp.auth) {
          fbAuth = fbApp.auth();
          fbAuthReadyPromise = fbAuth.signInAnonymously().catch(err => {
            console.warn('Autenticación anónima opcional:', err);
            return null;
          });
        }
      }
    } catch (e) {
      console.warn('Firebase Retail Init:', e);
    }

    async function asegurarSesionFirebase() {
      if (!fbAuth) return null;
      if (fbAuth.currentUser) return fbAuth.currentUser;
      try {
        if (fbAuthReadyPromise) await fbAuthReadyPromise;
        if (fbAuth.currentUser) return fbAuth.currentUser;
        const cred = await fbAuth.signInAnonymously();
        return cred.user || null;
      } catch (err) {
        console.warn('Error esperando sesión Firebase:', err);
        return null;
      }
    }

    // ==========================================
    // UTILIDADES DE SEGURIDAD (ZENTRA)
    // ==========================================
    function escapeHtml(val) {
      return String(val === null || val === undefined ? '' : val)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function sanitizeBizId(raw) {
      const clean = String(raw || '').trim();
      return /^[a-zA-Z0-9_-]{3,64}$/.test(clean) ? clean : '';
    }

    async function sha256Hex(text) {
      const data = new TextEncoder().encode(String(text));
      if (window.crypto && window.crypto.subtle) {
        const hashBuf = await window.crypto.subtle.digest('SHA-256', data);
        return Array.from(new Uint8Array(hashBuf)).map(b => b.toString(16).padStart(2, '0')).join('');
      }
      let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
      for (let i = 0; i < data.length; i++) {
        h1 = Math.imul(h1 ^ data[i], 2654435761);
        h2 = Math.imul(h2 ^ data[i], 1597334677);
      }
      h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
      h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
      return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(16, '0');
    }

    // ==========================================
    // ESTADO GENERAL DE ZENTRA (BASE LIMPIA SIN DEMO)
    // ==========================================
    let currentBizId = '';
    let bizProfile = {
      id: '',
      name: 'Mi Tienda',
      owner: '',
      phone: '',
      address: '',
      nequi: '',
      daviplata: '',
      bancolombia: '',
      otherPayment: '',
      brebe: '',
      type: 'retail',
      theme: 'clarity'
    };

    let inventory = [];
    let onlineOrders = [];
    let filtroPedidosActual = 'todos';
    let prodFotoActualBase64 = null;

    let cart = [];
    let quotes = [];
    let finances = [];
    let cashClosures = [];
    let clients = [];
    let selectedCategory = 'todos';
    let currentTheme = 'clarity';

    // ==========================================
    // INICIALIZACIÓN
    // ==========================================
    window.addEventListener('DOMContentLoaded', async () => {
      const urlParams = new URLSearchParams(window.location.search);
      const urlBiz = sanitizeBizId(urlParams.get('biz'));
      if (urlBiz) {
        currentBizId = urlBiz;
        try { localStorage.setItem('zentra_retail_active_biz_id', currentBizId); } catch (_) {}
      } else {
        const storedBiz = sanitizeBizId(localStorage.getItem('zentra_retail_active_biz_id'));
        if (storedBiz) currentBizId = storedBiz;
      }

      // Cargar tema guardado
      const savedTheme = localStorage.getItem('zentra_retail_theme');
      if (savedTheme) {
        aplicarTemaRetail(savedTheme, false);
      }

      if (!currentBizId) {
        document.getElementById('hdrBizName').innerText = 'Zentra';
        actualizarLogoHeader();
        abrirModalOnboardingZentra();
        return;
      }

      await cargarDatosRetail();
      verificarBloqueoPinAlIniciar();
    });

    // ==========================================
    // OPTIMIZACIÓN DE IMÁGENES Y CONTROL DE CUOTA FIRESTORE (MÁX 1MB)
    // ==========================================
    function comprimirBase64Async(b64, maxDim = 460, quality = 0.65) {
      return new Promise((resolve) => {
        if (!b64 || typeof b64 !== 'string' || !b64.startsWith('data:image')) {
          return resolve(b64);
        }
        if (b64.length < 55000) {
          return resolve(b64);
        }
        const img = new Image();
        img.onload = function() {
          try {
            const canvas = document.createElement('canvas');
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
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(img, 0, 0, w, h);
            resolve(canvas.toDataURL('image/jpeg', quality));
          } catch (_) {
            resolve(b64);
          }
        };
        img.onerror = function() {
          resolve(b64);
        };
        img.src = b64;
      });
    }

    async function optimizarTodasLasImagenesInventario() {
      let modificado = false;

      // 1. Optimizar imagen QR si supera ~45 KB
      if (bizProfile && bizProfile.qrImage && bizProfile.qrImage.length > 55000) {
        bizProfile.qrImage = await comprimirBase64Async(bizProfile.qrImage, 350, 0.65);
        modificado = true;
      }

      // 2. Optimizar fotos de productos existentes en memoria
      for (const p of inventory) {
        if (p.photo && p.photo.length > 55000) {
          p.photo = await comprimirBase64Async(p.photo, 460, 0.65);
          p.image = p.photo;
          modificado = true;
        }
        if (Array.isArray(p.images)) {
          for (let i = 0; i < p.images.length; i++) {
            if (p.images[i] && p.images[i].length > 55000) {
              p.images[i] = await comprimirBase64Async(p.images[i], 460, 0.65);
              modificado = true;
            }
          }
        }
      }

      if (modificado) {
        try {
          localStorage.setItem(`zentra_retail_catalog_${currentBizId}`, JSON.stringify(inventory));
          localStorage.setItem(`zentra_retail_profile_${currentBizId}`, JSON.stringify(bizProfile));
        } catch (_) {}
      }
    }

    // ==========================================
    // LOGO DEL ENCABEZADO (NEGOCIO / ZENTRA)
    // ==========================================
    function actualizarLogoHeader() {
      const img = document.getElementById('hdrLogoImg');
      if (!img) return;
      if (bizProfile && (bizProfile.logo || bizProfile.image)) {
        img.src = bizProfile.logo || bizProfile.image;
      } else {
        img.src = 'img/icon.png';
      }
    }

    // ==========================================
    // ESCUCHADOR EN TIEMPO REAL NUBE (PC <-> CELULAR)
    // ==========================================
    let unsubscribeInventario = null;

    function iniciarEscuchadorNube() {
      if (!fbDb || !currentBizId) return;
      if (unsubscribeInventario) {
        try { unsubscribeInventario(); } catch (_) {}
      }

      try {
        unsubscribeInventario = fbDb.collection('retail_tiendas').doc(currentBizId)
          .onSnapshot(docSnap => {
            if (!docSnap || !docSnap.exists) return;
            const data = docSnap.data();

            // Evitar interrumpir si el comerciante tiene abierto el formulario de editar/crear producto
            const modalProd = document.getElementById('modalProductoRetail');
            const isEditingProd = modalProd && modalProd.style.display === 'flex';
            if (isEditingProd) return;

            if (Array.isArray(data.catalogItems)) {
              const currentInvSignature = JSON.stringify(inventory.map(x => `${x.id}_${x.name}_${x.price}_${x.stock}`));
              const cloudInvSignature = JSON.stringify(data.catalogItems.map(x => `${x.id}_${x.name}_${x.price}_${x.stock}`));
              if (currentInvSignature !== cloudInvSignature) {
                inventory = data.catalogItems;
                try {
                  localStorage.setItem(`zentra_retail_catalog_${currentBizId}`, JSON.stringify(inventory));
                  if (data.lastUpdatedTimestamp) {
                    localStorage.setItem(`zentra_retail_catalog_updated_${currentBizId}`, String(data.lastUpdatedTimestamp));
                  }
                } catch (_) {}
                renderizarChipsCategorias();
                renderizarPosGrid();
                renderizarInventarioTabla();
                renderizarDashboardMetricas();
                mostrarRetailToast('🔄 Inventario sincronizado en tiempo real');
              }
            }

            if (data.bizProfile) {
              const curProfSig = JSON.stringify(bizProfile);
              const cloudProfSig = JSON.stringify(data.bizProfile);
              if (curProfSig !== cloudProfSig) {
                bizProfile = { ...bizProfile, ...data.bizProfile };
                try {
                  localStorage.setItem(`zentra_retail_profile_${currentBizId}`, JSON.stringify(bizProfile));
                } catch (_) {}
                const elName = document.getElementById('hdrBizName');
                if (elName) elName.innerText = bizProfile.name || 'Mi Comercio';
                document.title = `${bizProfile.name || 'Mi Comercio'} • Zentra`;
                actualizarLogoHeader();
              }
            }

            actualizarIndicadorSync('Sincronizado 🟢');
          }, err => console.warn('Snapshot inventario:', err));
      } catch (err) {
        console.warn('Error iniciando listener de inventario:', err);
      }
    }

    async function cargarDatosRetail() {
      actualizarIndicadorSync('Sincronizando...');
      await asegurarSesionFirebase();

      // 1. Cargar desde Firestore (con protección de cambios locales recientes)
      let loadedFromCloud = false;
      let cloudError = null;
      if (fbDb && currentBizId) {
        try {
          const doc = await fbDb.collection('retail_tiendas').doc(currentBizId).get();
          if (doc.exists) {
            const data = doc.data();
            const cloudTimestamp = Number(data.lastUpdatedTimestamp) || (data.updatedAt ? new Date(data.updatedAt).getTime() : 0);
            const localTimestamp = Number(localStorage.getItem(`zentra_retail_catalog_updated_${currentBizId}`)) || 0;
            const localSavedInv = JSON.parse(localStorage.getItem(`zentra_retail_catalog_${currentBizId}`) || '[]');

            if (data.bizProfile) bizProfile = { ...bizProfile, ...data.bizProfile };

            // Comparar marcas de tiempo: si la nube tiene fecha mayor o igual, la nube es la fuente de verdad (ej: celular)
            if (localTimestamp > cloudTimestamp && localSavedInv.length > 0) {
              inventory = localSavedInv;
              console.log('Conservando inventario local más reciente que la nube');
            } else if (Array.isArray(data.catalogItems) && data.catalogItems.length > 0) {
              inventory = data.catalogItems;
              try {
                localStorage.setItem(`zentra_retail_catalog_${currentBizId}`, JSON.stringify(inventory));
                localStorage.setItem(`zentra_retail_catalog_updated_${currentBizId}`, String(cloudTimestamp));
              } catch (_) {}
            } else if (localSavedInv.length > 0) {
              inventory = localSavedInv;
            }

            if (Array.isArray(data.finances)) finances = data.finances;
            if (Array.isArray(data.quotes)) quotes = data.quotes;
            if (Array.isArray(data.cashClosures)) cashClosures = data.cashClosures;
            if (Array.isArray(data.clients)) clients = data.clients;
            loadedFromCloud = true;
          } else {
            // Consulta fallback en retail_catalogos
            const snapPub = await fbDb.collection('retail_catalogos').doc(currentBizId).get();
            if (snapPub.exists) {
              const pData = snapPub.data();
              if (pData.name) bizProfile.name = pData.name;
              if (pData.phone) bizProfile.phone = pData.phone;
              if (Array.isArray(pData.catalog) && pData.catalog.length > 0) {
                inventory = pData.catalog.map(it => ({
                  id: it.id,
                  name: it.name,
                  price: it.price || 0,
                  cost: it.cost || 0,
                  stock: it.stock || 0,
                  cat: it.category || 'General',
                  desc: it.desc || '',
                  dietaryInfo: it.dietaryInfo || null,
                  invima: it.invima || null,
                  images: Array.isArray(it.images) ? it.images : [it.photo || it.image].filter(Boolean),
                  image: it.photo || it.image || null,
                  photo: it.photo || it.image || null
                }));
              }
              loadedFromCloud = true;
            }
          }

          // Cargar pedidos online desde la subcolección
          const snapPedidos = await fbDb.collection('retail_tiendas').doc(currentBizId).collection('pedidos').orderBy('createdAt', 'desc').limit(50).get();
          if (!snapPedidos.empty) {
            onlineOrders = snapPedidos.docs.map(d => d.data());
          } else {
            const snapPubPeds = await fbDb.collection('retail_catalogos').doc(currentBizId).collection('pedidos').orderBy('createdAt', 'desc').limit(50).get();
            if (!snapPubPeds.empty) {
              onlineOrders = snapPubPeds.docs.map(d => d.data());
            }
          }

          // Escuchar en vivo nuevos pedidos
          fbDb.collection('retail_tiendas').doc(currentBizId).collection('pedidos')
            .onSnapshot(snapshot => {
              if (snapshot && !snapshot.empty) {
                const updated = snapshot.docs.map(d => d.data());
                updated.sort((a,b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
                onlineOrders = updated;
                renderizarPedidosOnline();
                actualizarBadgePedidos();
              }
            }, err => console.warn('Snapshot pedidos:', err));

        } catch (e) {
          console.warn('Firestore Retail Load:', e);
          cloudError = e;
        }
      }

      // 2. Respaldo local si no se pudo cargar desde la nube
      if (!loadedFromCloud) {
        try {
          const savedInv = localStorage.getItem(`zentra_retail_catalog_${currentBizId}`);
          if (savedInv) inventory = JSON.parse(savedInv);
          const savedBiz = localStorage.getItem(`zentra_retail_profile_${currentBizId}`);
          if (savedBiz) bizProfile = { ...bizProfile, ...JSON.parse(savedBiz) };
          const savedFin = localStorage.getItem(`zentra_retail_finances_${currentBizId}`);
          if (savedFin) finances = JSON.parse(savedFin);
          const savedQuotes = localStorage.getItem(`zentra_retail_quotes_${currentBizId}`);
          if (savedQuotes) quotes = JSON.parse(savedQuotes);
          const savedClosures = localStorage.getItem(`zentra_retail_closures_${currentBizId}`);
          if (savedClosures) cashClosures = JSON.parse(savedClosures);
        } catch (_) {}
      }

      if (onlineOrders.length === 0) {
        try {
          const localSavedOrders = localStorage.getItem(`zentra_retail_orders_${currentBizId}`);
          if (localSavedOrders) onlineOrders = JSON.parse(localSavedOrders);
        } catch (_) {}
      }

      // Sincronizar Header (sin datos demo)
      document.getElementById('hdrBizName').innerText = bizProfile.name || 'Mi Tienda';
      document.title = `${bizProfile.name || 'Mi Tienda'} • Zentra`;
      actualizarLogoHeader();

      // Renderizar UI
      renderizarChipsCategorias();
      renderizarPosGrid();
      renderizarDashboardMetricas();
      renderizarInventarioTabla();
      renderizarPedidosOnline();
      actualizarBadgePedidos();
      renderizarCierres();

      // Iniciar escuchador en tiempo real
      if (fbDb && currentBizId) {
        iniciarEscuchadorNube();
        actualizarIndicadorSync('Sincronizado 🟢');
      } else {
        actualizarIndicadorSync('🟠 Modo Local');
      }
    }

    async function persistirDatosRetail() {
      actualizarIndicadorSync('Guardando... ⏳');
      await asegurarSesionFirebase();
      let cloudOk = false;
      let firestoreError = null;

      // Optimizar imágenes pesadas antes de construir el documento para no exceder cuota de 1 MB
      await optimizarTodasLasImagenesInventario();

      const nowIso = new Date().toISOString();
      const nowTs = Date.now();

      // 1. Respaldo Local en el navegador
      try {
        localStorage.setItem(`zentra_retail_catalog_${currentBizId}`, JSON.stringify(inventory));
        localStorage.setItem(`zentra_retail_profile_${currentBizId}`, JSON.stringify(bizProfile));
        localStorage.setItem(`zentra_retail_finances_${currentBizId}`, JSON.stringify(finances));
        localStorage.setItem(`zentra_retail_quotes_${currentBizId}`, JSON.stringify(quotes));
        localStorage.setItem(`zentra_retail_closures_${currentBizId}`, JSON.stringify(cashClosures));
        localStorage.setItem(`zentra_retail_orders_${currentBizId}`, JSON.stringify(onlineOrders));
        localStorage.setItem(`zentra_retail_catalog_updated_${currentBizId}`, String(nowTs));
      } catch (_) {}

      // 2. Cloud Firestore (Dual write con saneamiento estricto anti-cuellos de botella)
      if (fbDb && currentBizId) {
        try {
          // Descartar imágenes base64 duplicadas en el historial de cotizaciones para alivianar el documento
          const sanitizedQuotes = (quotes || []).map(q => ({
            id: q.id || '',
            consecutivo: q.consecutivo || '',
            createdAt: q.createdAt || nowIso,
            expiresAt: q.expiresAt || '',
            clientName: q.clientName || 'Cliente',
            clientPhone: q.clientPhone || '',
            total: Number(q.total) || 0,
            status: q.status || 'activa',
            items: Array.isArray(q.items) ? q.items.map(it => ({
              id: it.id || '',
              name: it.name || '',
              price: Number(it.price) || 0,
              cant: Number(it.cant) || 1,
              subtotal: Number(it.subtotal || it.price * it.cant) || 0
            })) : []
          }));

          const sanitizedCatalogItems = inventory.map(it => {
            const imgs = Array.isArray(it.images) && it.images.length > 0 
              ? it.images 
              : [it.photo || it.image].filter(Boolean);
            const primary = imgs[0] || null;
            return {
              id: it.id,
              name: it.name || 'Producto',
              cat: it.cat || it.category || 'General',
              category: it.cat || it.category || 'General',
              barcode: it.barcode || '',
              cost: Number(it.cost) || 0,
              price: Number(it.price) || 0,
              stock: Number(it.stock) || 0,
              desc: it.desc || it.description || '',
              description: it.desc || it.description || '',
              dietaryInfo: it.dietaryInfo || null,
              invima: it.invima || null,
              images: imgs,
              photo: primary,
              image: primary,
              updatedAt: it.updatedAt || nowIso
            };
          });

          const payloadNegocio = JSON.parse(JSON.stringify({
            id: currentBizId,
            bizId: currentBizId,
            bizProfile,
            catalogItems: sanitizedCatalogItems,
            finances: finances || [],
            quotes: sanitizedQuotes,
            savedQuotes: sanitizedQuotes,
            cashClosures: cashClosures || [],
            clients: clients || [],
            updatedAt: nowIso,
            lastUpdatedTimestamp: nowTs
          }));

          const payloadTiendaPublica = JSON.parse(JSON.stringify({
            bizId: currentBizId,
            name: bizProfile.name || 'Mi Comercio',
            owner: bizProfile.owner || '',
            phone: bizProfile.phone || '',
            nequi: bizProfile.nequi || bizProfile.phone || '',
            daviplata: bizProfile.daviplata || '',
            bancolombia: bizProfile.bancolombia || '',
            brebe: bizProfile.otherPayment || '',
            theme: bizProfile.theme || 'default',
            logo: bizProfile.logo || null,
            qrImage: bizProfile.qrImage || null,
            catalog: inventory.map(it => {
              const imgs = Array.isArray(it.images) && it.images.length > 0 
                ? it.images 
                : [it.photo || it.image].filter(Boolean);
              const primary = imgs[0] || null;
              return {
                id: String(it.id),
                name: it.name || 'Producto',
                price: Number(it.price) || 0,
                cost: Number(it.cost) || 0,
                stock: Number(it.stock) || 0,
                category: it.cat || it.category || 'General',
                desc: it.desc || it.description || '',
                dietaryInfo: it.dietaryInfo || null,
                invima: it.invima || null,
                images: imgs,
                photo: primary,
                image: primary
              };
            }),
            updatedAt: nowIso,
            lastUpdatedTimestamp: nowTs
          }));

          await fbDb.collection('retail_tiendas').doc(currentBizId).set(payloadNegocio, { merge: true });
          await fbDb.collection('retail_catalogos').doc(currentBizId).set(payloadTiendaPublica, { merge: true });

          cloudOk = true;
        } catch (e) {
          console.warn('Firestore Retail Save Error:', e);
          firestoreError = e;
        }
      }

      if (cloudOk) {
        actualizarIndicadorSync('Sincronizado 🟢');
      } else if (firestoreError) {
        if (firestoreError.code === 'permission-denied' || String(firestoreError).includes('permission')) {
          actualizarIndicadorSync('⚠️ Permisos 403');
        } else if (String(firestoreError).includes('size') || firestoreError.code === 'invalid-argument') {
          actualizarIndicadorSync('⚠️ Límite 1MB');
        } else {
          actualizarIndicadorSync('🟠 Sin Nube');
        }
      } else {
        actualizarIndicadorSync('Guardado Local');
      }

      return { success: cloudOk, error: firestoreError };
    }

    async function sincronizarConNube() {
      actualizarIndicadorSync('Sincronizando... ⏳');
      mostrarRetailToast('⏳ Sincronizando con Cloud Firestore...');

      // 1. Si la nube tiene cambios más nuevos de otro dispositivo (ej: hechos en el PC), descargar en caliente
      if (fbDb && currentBizId) {
        try {
          const doc = await fbDb.collection('retail_tiendas').doc(currentBizId).get();
          if (doc.exists) {
            const data = doc.data();
            const cloudTimestamp = Number(data.lastUpdatedTimestamp) || (data.updatedAt ? new Date(data.updatedAt).getTime() : 0);
            const localTimestamp = Number(localStorage.getItem(`zentra_retail_catalog_updated_${currentBizId}`)) || 0;

            if (cloudTimestamp > localTimestamp && Array.isArray(data.catalogItems) && data.catalogItems.length > 0) {
              inventory = data.catalogItems;
              if (data.bizProfile) bizProfile = { ...bizProfile, ...data.bizProfile };
              try {
                localStorage.setItem(`zentra_retail_catalog_${currentBizId}`, JSON.stringify(inventory));
                localStorage.setItem(`zentra_retail_catalog_updated_${currentBizId}`, String(cloudTimestamp));
                localStorage.setItem(`zentra_retail_profile_${currentBizId}`, JSON.stringify(bizProfile));
              } catch (_) {}
              renderizarChipsCategorias();
              renderizarPosGrid();
              renderizarInventarioTabla();
              renderizarDashboardMetricas();
              actualizarLogoHeader();
              actualizarIndicadorSync('Sincronizado 🟢');
              mostrarRetailToast('✓ Catálogo actualizado desde la nube');
              return;
            }
          }
        } catch (e) {
          console.warn('Error comprobando nube:', e);
        }
      }

      // 2. Si no hay cambios nuevos en la nube o este dispositivo tiene cambios pendientes: subir a la nube
      const res = await persistirDatosRetail();
      if (res.success) {
        mostrarRetailToast('☁️ Catálogo 100% sincronizado en la nube');
      } else if (res.error && (res.error.code === 'permission-denied' || String(res.error).includes('permission'))) {
        mostrarRetailToast('⚠️ Error: Firestore bloqueó el guardado (Reglas 403)');
        alert('⚠️ ATENCIÓN FIREBASE:\n\nCloud Firestore rechazó el guardado con error "permission-denied" (403).\n\nPara que la tienda se guarde en la base de datos de Firebase y cualquier cliente pueda abrirla desde su celular sin iniciar sesión, debes habilitar los permisos en Firebase Console:\nhttps://console.firebase.google.com/project/zentra-d2b9e/firestore/rules');
      } else if (res.error && (String(res.error).includes('size') || res.error.code === 'invalid-argument')) {
        mostrarRetailToast('⚠️ Documento muy grande. Comprimiendo imágenes...');
        await optimizarTodasLasImagenesInventario();
        const retryRes = await persistirDatosRetail();
        if (retryRes.success) {
          mostrarRetailToast('☁️ Catálogo optimizado y sincronizado en la nube');
        } else {
          mostrarRetailToast('⚠️ Límite de tamaño excedido en Firebase');
        }
      } else {
        mostrarRetailToast('⚠️ Guardado localmente (sin conexión a Firebase)');
      }
    }

    function actualizarIndicadorSync(txt) {
      const el = document.getElementById('syncText');
      if (el) el.innerText = txt;
      const badge = document.getElementById('syncBadgeStatus');
      if (badge) {
        badge.innerText = txt;
        if (txt.includes('🟢')) {
          badge.style.background = '#ECFDF5';
          badge.style.color = '#065F46';
          badge.style.borderColor = '#A7F3D0';
        } else if (txt.includes('⏳')) {
          badge.style.background = '#FFFBEB';
          badge.style.color = '#92400E';
          badge.style.borderColor = '#FCD34D';
        } else {
          badge.style.background = '#FEF2F2';
          badge.style.color = '#991B1B';
          badge.style.borderColor = '#FECDD3';
        }
      }
    }

    // ==========================================
    // CAMBIO DE VISTAS (POS VS DASHBOARD VS STOCK VS PEDIDOS)
    // ==========================================
    function cambiarVistaRetail(vista) {
      ['pos', 'dashboard', 'inventario', 'pedidos', 'cierres'].forEach(v => {
        const sec = document.getElementById(`sec${v.charAt(0).toUpperCase() + v.slice(1)}`);
        const btn = document.getElementById(`btnSwitch${v.charAt(0).toUpperCase() + v.slice(1)}`);
        if (sec) sec.style.display = (v === vista) ? 'block' : 'none';
        if (btn) btn.classList.toggle('active', v === vista);
      });

      // Ocultar barra flotante de carrito si no está en POS
      const floatBar = document.getElementById('posFloatingCartBar');
      if (floatBar) {
        floatBar.style.display = (vista === 'pos') ? 'block' : 'none';
      }

      if (vista === 'dashboard') renderizarDashboardMetricas();
      if (vista === 'inventario') renderizarInventarioTabla();
      if (vista === 'pedidos') renderizarPedidosOnline();
      if (vista === 'cierres') renderizarCierres();
    }

    // ==========================================
    // VISTA 1: POS MOSTRADOR RÁPIDO
    // ==========================================
    function renderizarChipsCategorias() {
      const cont = document.getElementById('posCategoryChips');
      if (!cont) return;

      const cats = ['todos', ...new Set(inventory.map(p => p.cat || p.category || 'General'))];
      cont.innerHTML = cats.map(c => `
        <button type="button" class="category-chip ${c === selectedCategory ? 'active' : ''}" onclick="filtrarPorCategoria('${c}')">
          ${c === 'todos' ? '🌟 Todos' : c}
        </button>
      `).join('');
    }

    function filtrarPorCategoria(cat) {
      selectedCategory = cat;
      renderizarChipsCategorias();
      renderizarPosGrid();
    }

    function filtrarPosGrid() {
      renderizarPosGrid();
    }

    function renderizarPosGrid() {
      const grid = document.getElementById('posGridContainer');
      if (!grid) return;

      const q = (document.getElementById('posBuscadorInp')?.value || '').toLowerCase().trim();
      let filtrados = inventory;

      if (selectedCategory !== 'todos') {
        filtrados = filtrados.filter(p => (p.cat || p.category || 'General') === selectedCategory);
      }

      if (q) {
        filtrados = filtrados.filter(p => 
          p.name.toLowerCase().includes(q) || 
          (p.barcode && p.barcode.toLowerCase().includes(q))
        );
      }

      if (filtrados.length === 0) {
        grid.innerHTML = '<div style="grid-column:1/-1; text-align:center; padding:30px; color:var(--text-muted); font-size:12px;">No se encontraron productos coincidentes.</div>';
        return;
      }

      grid.innerHTML = filtrados.map(p => {
        const stock = Number(p.stock) || 0;
        const isLow = stock > 0 && stock <= 5;
        const isEmpty = stock <= 0;
        const imgUrl = p.image || p.photo;
        const imgHtml = imgUrl 
          ? `<img src="${imgUrl}" alt="${p.name}" onerror="this.onerror=null;this.parentNode.innerHTML='🛍️';">` 
          : '🛍️';

        return `
          <div class="pos-product-card" onclick="agregarAlCarrito('${p.id}')" style="position:relative;">
            <button type="button" onclick="event.stopPropagation(); verDetallesProducto('${p.id}')" title="Ver características y margen de ganancia" style="position:absolute; top:6px; right:6px; width:26px; height:26px; border-radius:50%; background:var(--card-bg); border:1px solid var(--surface-border); display:flex; align-items:center; justify-content:center; font-size:12px; cursor:pointer; color:var(--text-muted); box-shadow:0 1px 4px rgba(0,0,0,0.1); z-index:2;">
              🔍
            </button>
            <div>
              <div class="pos-product-thumb">${imgHtml}</div>
              <div class="pos-product-name">${p.name}</div>
            </div>
            <div>
              <div class="pos-product-bottom">
                <div class="pos-product-price">$${(Number(p.price)||0).toLocaleString('es-CO')}</div>
                <div class="pos-product-stock ${isEmpty || isLow ? 'stock-warning' : ''}">
                  ${isEmpty ? 'Agotado' : (isLow ? `⚠️ ${stock}` : `${stock} un.`)}
                </div>
              </div>
            </div>
          </div>
        `;
      }).join('');

      actualizarBarraFlotanteCarrito();
    }

    function agregarAlCarrito(id) {
      const p = inventory.find(x => x.id === id);
      if (!p) return;

      const exist = cart.find(x => x.id === id);
      const stock = Number(p.stock) || 0;

      if (exist) {
        if (exist.qty >= stock) {
          mostrarRetailToast(`⚠️ No hay más existencias físicas de "${p.name}"`);
          return;
        }
        exist.qty++;
      } else {
        if (stock <= 0) {
          mostrarRetailToast(`⚠️ "${p.name}" está agotado en inventario`);
          return;
        }
        cart.push({ id: p.id, name: p.name, price: p.price, cost: p.cost || 0, qty: 1 });
      }

      actualizarBarraFlotanteCarrito();
    }

    function actualizarBarraFlotanteCarrito() {
      const units = cart.reduce((sum, it) => sum + it.qty, 0);
      const total = cart.reduce((sum, it) => sum + (it.qty * it.price), 0);

      const elUnits = document.getElementById('posCartUnits');
      const elAmt = document.getElementById('posCartAmount');
      if (elUnits) elUnits.innerText = units;
      if (elAmt) elAmt.innerText = `$${total.toLocaleString('es-CO')} COP`;

      // Ventas de hoy en el header de POS
      const hoy = new Date().toLocaleDateString('es-CO');
      const ventasHoy = finances.filter(f => {
        const d = new Date(f.date || 0).toLocaleDateString('es-CO');
        return d === hoy && f.type === 'ingreso';
      }).reduce((s, it) => s + (Number(it.amount)||0), 0);

      const elVentasHoy = document.getElementById('posVentasHoyVal');
      if (elVentasHoy) elVentasHoy.innerText = `$${ventasHoy.toLocaleString('es-CO')} COP`;

      // Cotizaciones pendientes
      const elCotiz = document.getElementById('posCotizacionesVal');
      if (elCotiz) elCotiz.innerText = `${quotes.length} Activas ➔`;
    }

    // ==========================================
    // MODAL DE CARRITO, COBRO Y VUELTAS
    // ==========================================
    function abrirModalCarrito() {
      if (cart.length === 0) {
        mostrarRetailToast('El carrito está vacío. Toca productos para agregar.');
        return;
      }

      renderizarItemsCarritoModal();
      document.getElementById('modalCarritoPOS').style.display = 'flex';
    }

    function cerrarModalCarrito() {
      document.getElementById('modalCarritoPOS').style.display = 'none';
    }

    function renderizarItemsCarritoModal() {
      const cont = document.getElementById('listaCarritoItemsModal');
      if (!cont) return;

      const total = cart.reduce((s, it) => s + (it.qty * it.price), 0);
      document.getElementById('lblTotalCarritoModal').innerText = `$${total.toLocaleString('es-CO')} COP`;
      document.getElementById('inpEfectivoRecibido').value = total;
      calcularVueltasModal();

      cont.innerHTML = cart.map(it => `
        <div class="cart-item-row">
          <div>
            <div style="font-weight:700;">${it.name}</div>
            <div style="font-size:11px; color:var(--text-muted);">$${it.price.toLocaleString('es-CO')} c/u</div>
          </div>
          <div class="cart-qty-controls">
            <button type="button" class="btn-qty" onclick="modificarCantidadCarrito('${it.id}', -1)">-</button>
            <span style="font-weight:800; min-width:18px; text-align:center;">${it.qty}</span>
            <button type="button" class="btn-qty" onclick="modificarCantidadCarrito('${it.id}', 1)">+</button>
            <span style="font-weight:800; color:var(--primary); margin-left:6px;">$${(it.qty * it.price).toLocaleString('es-CO')}</span>
          </div>
        </div>
      `).join('');
    }

    function modificarCantidadCarrito(id, delta) {
      const it = cart.find(x => x.id === id);
      if (!it) return;

      const prod = inventory.find(x => x.id === id);
      const stock = prod ? Number(prod.stock) || 0 : 999;

      if (delta > 0 && it.qty >= stock) {
        mostrarRetailToast('Stock físico máximo alcanzado');
        return;
      }

      it.qty += delta;
      if (it.qty <= 0) {
        cart = cart.filter(x => x.id !== id);
      }

      if (cart.length === 0) {
        cerrarModalCarrito();
      } else {
        renderizarItemsCarritoModal();
      }
      actualizarBarraFlotanteCarrito();
    }

    function calcularVueltasModal() {
      const total = cart.reduce((s, it) => s + (it.qty * it.price), 0);
      const medio = document.getElementById('posMedioPagoSel').value;
      const grp = document.getElementById('grpEfectivoRecibido');

      if (medio !== 'Efectivo') {
        grp.style.display = 'none';
        document.getElementById('lblVueltasModal').innerText = '$0 COP';
        return;
      }

      grp.style.display = 'block';
      const recibido = Number(document.getElementById('inpEfectivoRecibido').value) || 0;
      const vueltas = Math.max(0, recibido - total);
      document.getElementById('lblVueltasModal').innerText = `$${vueltas.toLocaleString('es-CO')} COP`;
    }

    async function finalizarCobroPOS() {
      if (cart.length === 0) return;

      const total = cart.reduce((s, it) => s + (it.qty * it.price), 0);
      const medio = document.getElementById('posMedioPagoSel').value;
      const cliente = document.getElementById('posClienteInp').value.trim() || 'Cliente mostrador';

      // 1. Descontar existencias físicas reales
      cart.forEach(cIt => {
        const p = inventory.find(x => x.id === cIt.id);
        if (p && p.stock !== undefined) {
          p.stock = Math.max(0, p.stock - cIt.qty);
        }
      });

      // 2. Registrar ingreso financiero en caja
      finances.unshift({
        id: `sale_${Date.now()}`,
        type: 'ingreso',
        concept: `Venta POS (${cart.length} productos) • ${cliente}`,
        amount: total,
        method: medio,
        date: new Date().toISOString()
      });

      cerrarModalCarrito();
      cart = [];
      actualizarBarraFlotanteCarrito();
      renderizarPosGrid();
      renderizarDashboardMetricas();
      renderizarInventarioTabla();
      await persistirDatosRetail();

      mostrarRetailToast(`✓ Venta de $${total.toLocaleString('es-CO')} cobrada con éxito`);
    }

    async function guardarComoCotizacion() {
      if (cart.length === 0) return;

      const total = cart.reduce((s, it) => s + (it.qty * it.price), 0);
      const cliente = document.getElementById('posClienteInp').value.trim() || 'Cliente';

      quotes.unshift({
        id: `quote_${Date.now()}`,
        cliente,
        items: [...cart],
        total,
        date: new Date().toISOString()
      });

      cerrarModalCarrito();
      cart = [];
      actualizarBarraFlotanteCarrito();
      await persistirDatosRetail();

      mostrarRetailToast('📋 Cotización guardada con éxito');
    }

    // ==========================================
    // VISTA 2: DASHBOARD (MÉTRICAS & TOMAR PEDIDO)
    // ==========================================
    function renderizarDashboardMetricas() {
      // 1. Saldo disponible real en caja (Ingresos - Gastos)
      const totalIngresos = finances.filter(f => f.type === 'ingreso').reduce((s, f) => s + (Number(f.amount)||0), 0);
      const totalGastos = finances.filter(f => f.type === 'gasto').reduce((s, f) => s + (Number(f.amount)||0), 0);
      const saldo = totalIngresos - totalGastos;

      const elSaldo = document.getElementById('dashSaldoDisplay');
      if (elSaldo) elSaldo.innerText = `$${saldo.toLocaleString('es-CO')} COP`;

      // Subtítulo de cotizaciones
      const elQuotesSub = document.getElementById('dashQuotesSub');
      if (elQuotesSub) elQuotesSub.innerText = `${quotes.length} pendientes`;

      // 2. Alertas prioritarias (Productos agotados o stock crítico)
      const alertsCont = document.getElementById('dashAlertsContainer');
      if (alertsCont) {
        const criticos = inventory.filter(p => Number(p.stock) <= 5);
        if (criticos.length === 0) {
          alertsCont.innerHTML = '<div style="font-size:12px; color:var(--text-muted); text-align:center; padding:8px;">✓ Todo el inventario tiene existencias óptimas.</div>';
        } else {
          alertsCont.innerHTML = criticos.map(p => {
            const isEmpty = Number(p.stock) <= 0;
            return `
              <div class="alert-item ${isEmpty ? 'danger' : 'warning'}">
                <span>${isEmpty ? '🚫 Agotado:' : '⚠️ Stock bajo:'} <b>${p.name}</b></span>
                <span><b>${p.stock} unid.</b></span>
              </div>
            `;
          }).join('');
        }
      }

      // 3. Actividad reciente
      const recentCont = document.getElementById('dashRecentActivityContainer');
      if (recentCont) {
        const ultimas = finances.slice(0, 5);
        if (ultimas.length === 0) {
          recentCont.innerHTML = '<div style="font-size:12px; color:var(--text-muted); text-align:center; padding:10px;">No hay movimientos registrados hoy.</div>';
        } else {
          recentCont.innerHTML = ultimas.map(m => {
            const isIngreso = m.type === 'ingreso';
            return `
              <div class="activity-row">
                <div>
                  <div style="font-weight:700;">${m.concept}</div>
                  <div style="font-size:10.5px; color:var(--text-muted);">${new Date(m.date).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'})} • ${m.method}</div>
                </div>
                <div style="font-weight:800; color:${isIngreso ? 'var(--success)' : 'var(--alert)'};">
                  ${isIngreso ? '+' : '-'}$${(Number(m.amount)||0).toLocaleString('es-CO')}
                </div>
              </div>
            `;
          }).join('');
        }
      }
    }

    function ejecutarTomarPedido() {
      // Lleva directamente al terminal POS para tomar la orden
      cambiarVistaRetail('pos');
      mostrarRetailToast('🛒 Terminal POS listo para tomar pedido');
      setTimeout(() => document.getElementById('posBuscadorInp')?.focus(), 200);
    }

    // ==========================================
    // MOVIMIENTOS RÁPIDOS DE CAJA (INGRESO / GASTO)
    // ==========================================
    function abrirModalIngresoRapido() {
      document.getElementById('lblMovimientoTitle').innerText = '➕ Registrar Ingreso a Caja';
      document.getElementById('movTipoHidden').value = 'ingreso';
      document.getElementById('movConceptoInp').value = '';
      document.getElementById('movMontoInp').value = '';
      document.getElementById('modalMovimientoCaja').style.display = 'flex';
      setTimeout(() => document.getElementById('movConceptoInp')?.focus(), 100);
    }

    function abrirModalGastoRapido() {
      document.getElementById('lblMovimientoTitle').innerText = '➖ Registrar Salida / Gasto de Caja';
      document.getElementById('movTipoHidden').value = 'gasto';
      document.getElementById('movConceptoInp').value = '';
      document.getElementById('movMontoInp').value = '';
      document.getElementById('modalMovimientoCaja').style.display = 'flex';
      setTimeout(() => document.getElementById('movConceptoInp')?.focus(), 100);
    }

    function cerrarModalMovimientoCaja() {
      document.getElementById('modalMovimientoCaja').style.display = 'none';
    }

    async function guardarMovimientoCaja() {
      const tipo = document.getElementById('movTipoHidden').value;
      const concepto = document.getElementById('movConceptoInp').value.trim();
      const monto = Number(document.getElementById('movMontoInp').value) || 0;
      const medio = document.getElementById('movMedioSel').value;

      finances.unshift({
        id: `mov_${Date.now()}`,
        type: tipo,
        concept: concepto,
        amount: monto,
        method: medio,
        date: new Date().toISOString()
      });

      cerrarModalMovimientoCaja();
      renderizarDashboardMetricas();
      await persistirDatosRetail();
      mostrarRetailToast(`✓ ${tipo === 'ingreso' ? 'Ingreso' : 'Gasto'} registrado en caja`);
    }

    // ==========================================
    // MODAL DE COTIZACIONES
    // ==========================================
    function abrirModalCotizaciones() {
      renderizarListaCotizaciones();
      document.getElementById('modalCotizaciones').style.display = 'flex';
    }

    function cerrarModalCotizaciones() {
      document.getElementById('modalCotizaciones').style.display = 'none';
    }

    function renderizarListaCotizaciones() {
      const cont = document.getElementById('listaCotizacionesCont');
      if (!cont) return;

      if (quotes.length === 0) {
        cont.innerHTML = '<div style="text-align:center; padding:30px; color:var(--text-muted); font-size:12px;">No tienes cotizaciones activas guardadas.</div>';
        return;
      }

      cont.innerHTML = quotes.map(q => `
        <div style="background:var(--surface-subtle); border:1px solid var(--surface-border); border-radius:12px; padding:12px; margin-bottom:8px;">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <div>
              <div style="font-weight:800; font-size:13.5px;">${q.cliente}</div>
              <div style="font-size:10.5px; color:var(--text-muted);">${new Date(q.date).toLocaleDateString()} • ${q.items.length} producto(s)</div>
            </div>
            <div style="font-weight:800; font-size:14px; color:var(--primary);">$${(Number(q.total)||0).toLocaleString('es-CO')}</div>
          </div>
          <div style="display:flex; gap:6px; margin-top:8px;">
            <button type="button" onclick="cargarCotizacionAlPOS('${q.id}')" style="flex:1; background:var(--primary); color:#FFF; border:none; padding:6px; border-radius:8px; font-size:11.5px; font-weight:700; cursor:pointer;">
              ⚡ Cobrar en POS
            </button>
            <button type="button" onclick="eliminarCotizacion('${q.id}')" style="background:none; border:1px solid var(--alert); color:var(--alert); padding:6px 10px; border-radius:8px; font-size:11px; font-weight:700; cursor:pointer;">
              ✕
            </button>
          </div>
        </div>
      `).join('');
    }

    function cargarCotizacionAlPOS(id) {
      const q = quotes.find(x => x.id === id);
      if (!q) return;

      cart = [...q.items];
      quotes = quotes.filter(x => x.id !== id);
      cerrarModalCotizaciones();
      cambiarVistaRetail('pos');
      abrirModalCarrito();
      persistirDatosRetail();
    }

    async function eliminarCotizacion(id) {
      quotes = quotes.filter(x => x.id !== id);
      renderizarListaCotizaciones();
      await persistirDatosRetail();
    }

    // ==========================================
    // VISTA 3: INVENTARIO Y CATÁLOGO FÍSICO
    // ==========================================
    function renderizarInventarioTabla() {
      const tbody = document.getElementById('tablaInventarioBody');
      if (!tbody) return;

      if (inventory.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; padding:30px; color:var(--text-muted);">No hay productos en inventario.</td></tr>';
        return;
      }

      tbody.innerHTML = inventory.map(p => {
        const stock = Number(p.stock) || 0;
        let badgeColor = 'var(--success)';
        if (stock <= 0) badgeColor = 'var(--alert)';
        else if (stock <= 5) badgeColor = 'var(--warning)';

        const imgUrl = p.image || p.photo;
        const imgHtml = imgUrl 
          ? `<img src="${imgUrl}" alt="${p.name}" onerror="this.onerror=null;this.parentNode.innerHTML='🛍️';">` 
          : '🛍️';

        return `
          <tr style="border-bottom:1px solid var(--surface-subtle); cursor:pointer;" onclick="verDetallesProducto('${p.id}')">
            <td style="padding:10px;">
              <div class="prod-table-clickable" title="Toca para ver características y editar propiedades">
                <div class="prod-table-img">${imgHtml}</div>
                <div>
                  <div class="prod-clickable-name" style="font-weight:700; font-size:13px; color:var(--text);">${p.name}</div>
                  ${p.barcode ? `<div style="font-size:10px; color:var(--text-muted);">Cód: ${p.barcode}</div>` : ''}
                  <div style="font-size:10.5px; color:var(--primary); font-weight:600; margin-top:2px;">🔍 Ver características</div>
                </div>
              </div>
            </td>
            <td style="padding:10px; color:var(--text-muted);">${p.cat || p.category || 'General'}</td>
            <td style="padding:10px;">$${(Number(p.cost)||0).toLocaleString('es-CO')}</td>
            <td style="padding:10px; font-weight:800; color:var(--primary);">$${(Number(p.price)||0).toLocaleString('es-CO')}</td>
            <td style="padding:10px;">
              <span style="font-weight:800; color:${badgeColor};">${stock} un.</span>
            </td>
            <td style="padding:10px;" onclick="event.stopPropagation()">
              <div style="display:flex; gap:6px;">
                <button type="button" onclick="compartirProductoDirecto('${p.id}')" style="background:#25D366; color:#fff; border:none; padding:5px 9px; border-radius:6px; cursor:pointer; font-size:12px;" title="Compartir este producto con cliente">📲</button>
                <button type="button" onclick="verDetallesProducto('${p.id}')" style="background:var(--surface-subtle); border:none; padding:5px 9px; border-radius:6px; cursor:pointer; font-size:12px;" title="Ver características y ficha">🔍</button>
                <button type="button" onclick="editarProducto('${p.id}')" style="background:var(--surface-subtle); border:none; padding:5px 9px; border-radius:6px; cursor:pointer; font-size:12px;" title="Editar directamente">✏️</button>
                <button type="button" onclick="eliminarProducto('${p.id}')" style="background:none; border:1px solid var(--alert); color:var(--alert); padding:5px 9px; border-radius:6px; cursor:pointer; font-size:12px;" title="Eliminar">🗑️</button>
              </div>
            </td>
          </tr>
        `;
      }).join('');
    }

    // ==========================================
    // GESTIÓN DE HASTA 3 FOTOS POR PRODUCTO
    // ==========================================
    let prodFotosSlots = [null, null, null]; // [foto1, foto2, foto3]

    function optimizarYRecortarImagenProducto(img, zoomFactor = 1.0) {
      const workMax = 640;
      let sw = img.naturalWidth || img.width;
      let sh = img.naturalHeight || img.height;
      if (sw > workMax || sh > workMax) {
        const r = Math.min(workMax / sw, workMax / sh);
        sw = Math.max(1, Math.round(sw * r));
        sh = Math.max(1, Math.round(sh * r));
      }

      const tmp = document.createElement('canvas');
      tmp.width = sw;
      tmp.height = sh;
      const tctx = tmp.getContext('2d');
      tctx.drawImage(img, 0, 0, sw, sh);

      let cropX = 0, cropY = 0, cropW = sw, cropH = sh;
      try {
        const px = tctx.getImageData(0, 0, sw, sh).data;
        const getPx = (x, y) => {
          const i = (y * sw + x) * 4;
          return [px[i], px[i + 1], px[i + 2], px[i + 3]];
        };
        const corners = [
          getPx(0, 0),
          getPx(sw - 1, 0),
          getPx(0, sh - 1),
          getPx(sw - 1, sh - 1)
        ];
        const transparentBg = corners.filter(c => c[3] < 24).length >= 3;
        const dist = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
        const refCorner = corners[0];
        const solidCornerBg = !transparentBg && corners.filter(c => dist(c, refCorner) < 42).length >= 3;

        if (transparentBg || solidCornerBg) {
          let minX = sw, minY = sh, maxX = -1, maxY = -1;
          for (let y = 0; y < sh; y += 2) {
            for (let x = 0; x < sw; x += 2) {
              const i = (y * sw + x) * 4;
              const isBg = transparentBg
                ? px[i + 3] < 24
                : (px[i + 3] < 24 || (Math.abs(px[i] - refCorner[0]) + Math.abs(px[i + 1] - refCorner[1]) + Math.abs(px[i + 2] - refCorner[2])) < 48);
              if (!isBg) {
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
              }
            }
          }
          if (maxX > minX + 16 && maxY > minY + 16) {
            const bw = maxX - minX;
            const bh = maxY - minY;
            const padX = Math.round(bw * 0.06);
            const padY = Math.round(bh * 0.06);
            cropX = Math.max(0, minX - padX);
            cropY = Math.max(0, minY - padY);
            cropW = Math.min(sw - cropX, bw + padX * 2);
            cropH = Math.min(sh - cropY, bh + padY * 2);
          }
        }
      } catch (_) {}

      // Aplicar zoom adicional si el usuario pulsó 🔍
      if (zoomFactor > 1.01) {
        const nw = Math.max(40, Math.round(cropW / zoomFactor));
        const nh = Math.max(40, Math.round(cropH / zoomFactor));
        cropX += Math.round((cropW - nw) / 2);
        cropY += Math.round((cropH - nh) / 2);
        cropW = nw;
        cropH = nh;
      }

      // Lienzo cuadrado limpio con fondo blanco puro (máx 500px)
      const outSize = Math.min(500, Math.max(360, Math.max(cropW, cropH)));
      const out = document.createElement('canvas');
      out.width = outSize;
      out.height = outSize;
      const octx = out.getContext('2d');
      octx.fillStyle = '#FFFFFF';
      octx.fillRect(0, 0, outSize, outSize);

      const innerPad = Math.round(outSize * 0.04);
      const box = outSize - innerPad * 2;
      const scale = Math.min(box / cropW, box / cropH);
      const dw = Math.round(cropW * scale);
      const dh = Math.round(cropH * scale);
      const dx = Math.round((outSize - dw) / 2);
      const dy = Math.round((outSize - dh) / 2);
      octx.drawImage(tmp, cropX, cropY, cropW, cropH, dx, dy, dw, dh);

      return out.toDataURL('image/jpeg', 0.76);
    }

    function procesarFotoSlot(slotIdx, input) {
      if (!input.files || !input.files[0]) return;
      const file = input.files[0];
      const reader = new FileReader();
      reader.onload = function(e) {
        const img = new Image();
        img.onload = function() {
          const b64 = optimizarYRecortarImagenProducto(img, 1.0);
          prodFotosSlots[slotIdx] = b64;
          renderizarPreviewSlot(slotIdx, b64);
          mostrarRetailToast(`✓ Foto #${slotIdx + 1} auto-encuadrada (${Math.round(b64.length / 1024)} KB)`);
        };
        img.src = e.target.result;
      };
      reader.readAsDataURL(file);
    }

    function autoEncuadrarFotoSlot(slotIdx) {
      const src = prodFotosSlots[slotIdx];
      if (!src) return;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = function() {
        try {
          const b64 = optimizarYRecortarImagenProducto(img, 1.18);
          prodFotosSlots[slotIdx] = b64;
          renderizarPreviewSlot(slotIdx, b64);
          mostrarRetailToast(`🔍 Foto #${slotIdx + 1} acercada y encuadrada`);
        } catch (_) {
          mostrarRetailToast('⚠️ Esta imagen externa no permite recorte automático; súbela desde tu dispositivo');
        }
      };
      img.onerror = () => mostrarRetailToast('⚠️ No se pudo procesar la foto');
      img.src = src;
    }

    function hacerPrincipalFotoSlot(slotIdx) {
      if (slotIdx === 0 || !prodFotosSlots[slotIdx]) return;
      const prevMain = prodFotosSlots[0];
      prodFotosSlots[0] = prodFotosSlots[slotIdx];
      prodFotosSlots[slotIdx] = prevMain;
      for (let i = 0; i < 3; i++) renderizarPreviewSlot(i, prodFotosSlots[i]);
      mostrarRetailToast('⭐ Foto establecida como Imagen Principal');
    }

    function quitarFotoSlot(slotIdx) {
      prodFotosSlots[slotIdx] = null;
      renderizarPreviewSlot(slotIdx, null);
      if (slotIdx === 0) {
        const uInp = document.getElementById('prodImgUrlInp');
        if (uInp) uInp.value = '';
      }
    }

    function renderizarPreviewSlot(slotIdx, src) {
      const box = document.getElementById(`slotPreview${slotIdx}`);
      const actions = document.getElementById(`slotActions${slotIdx}`);
      if (!box) return;
      if (src) {
        box.innerHTML = `<img src="${src}" style="width:100%; height:100%; object-fit:contain; background:#FFFFFF;" onerror="this.onerror=null;this.parentNode.innerHTML='🛍️';">`;
        box.style.borderColor = slotIdx === 0 ? '#F59E0B' : 'var(--surface-border)';
        if (actions) actions.style.display = 'flex';
      } else {
        box.innerHTML = (slotIdx === 0) ? '🛍️' : '➕';
        box.style.borderColor = 'var(--surface-border)';
        if (actions) actions.style.display = 'none';
      }
    }

    function actualizarPreviewFotoPrincipalUrl(url) {
      if (url && url.trim().startsWith('http')) {
        prodFotosSlots[0] = url.trim();
        renderizarPreviewSlot(0, url.trim());
      } else if (!url) {
        renderizarPreviewSlot(0, prodFotosSlots[0]);
      }
    }

    // ==========================================
    // VISTA PREVIA EN PANTALLA DEL CLIENTE (ANTES DE GUARDAR)
    // ==========================================
    let previewClienteFotos = [];
    let previewClienteFotoIdx = 0;

    function abrirVistaPreviaProductoCliente() {
      const name = (document.getElementById('prodNombreInp')?.value || '').trim() || 'Nombre del Producto';
      const cat = (document.getElementById('prodCatInp')?.value || '').trim() || 'General';
      const price = Number(document.getElementById('prodPrecioInp')?.value) || 0;
      const dietary = (document.getElementById('prodDietaryInp')?.value || '').trim();
      const invima = (document.getElementById('prodInvimaInp')?.value || '').trim();
      const desc = (document.getElementById('prodDescInp')?.value || '').trim();
      const urlInp = (document.getElementById('prodImgUrlInp')?.value || '').trim();

      const imgs = prodFotosSlots.filter(Boolean);
      if (imgs.length === 0 && urlInp.startsWith('http')) imgs.push(urlInp);
      previewClienteFotos = imgs;
      previewClienteFotoIdx = 0;

      renderizarVistaPreviaCliente({ name, cat, price, dietary, invima, desc });
      document.getElementById('modalVistaPreviaCliente').style.display = 'flex';
    }

    function cambiarFotoVistaPreviaCliente(idx) {
      previewClienteFotoIdx = idx;
      const mainImg = document.getElementById('prevCliMainImg');
      if (mainImg && previewClienteFotos[idx]) mainImg.src = previewClienteFotos[idx];
      document.querySelectorAll('.prev-cli-thumb').forEach((el, i) => {
        el.style.borderColor = i === idx ? 'var(--primary)' : '#E2E8F0';
      });
    }

    function renderizarVistaPreviaCliente(p) {
      const box = document.getElementById('vistaPreviaClienteBody');
      if (!box) return;
      const mainPhoto = previewClienteFotos[previewClienteFotoIdx] || '';
      const thumbsHtml = previewClienteFotos.length > 1
        ? `<div style="display:flex; gap:8px; justify-content:center; margin-top:8px;">${previewClienteFotos.map((s, i) => `
            <img class="prev-cli-thumb" src="${s}" onclick="cambiarFotoVistaPreviaCliente(${i})" style="width:50px; height:50px; object-fit:contain; background:#FFF; border-radius:10px; border:2px solid ${i === 0 ? 'var(--primary)' : '#E2E8F0'}; cursor:pointer;">
          `).join('')}</div>`
        : '';

      box.innerHTML = `
        <div style="font-size:10.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase; margin-bottom:6px;">1. En el catálogo (tarjeta)</div>
        <div style="background:#FFFFFF; border:1px solid #E2E8F0; border-radius:14px; padding:10px; display:flex; gap:10px; align-items:center; margin-bottom:14px; box-shadow:0 2px 8px rgba(15,23,42,0.06);">
          <div style="width:74px; height:74px; border-radius:12px; background:#F8FAFC; border:1px solid #E2E8F0; display:flex; align-items:center; justify-content:center; overflow:hidden; flex-shrink:0;">
            ${mainPhoto ? `<img src="${mainPhoto}" style="width:100%; height:100%; object-fit:contain; background:#FFF;">` : '<span style="font-size:28px;">🛍️</span>'}
          </div>
          <div style="flex:1; min-width:0;">
            <div style="font-weight:800; font-size:13px; color:#0F172A; line-height:1.2;">${escapeHtml(p.name)}</div>
            <div style="display:flex; flex-wrap:wrap; gap:4px; margin-top:3px;">
              ${p.dietary ? `<span style="font-size:9.5px; font-weight:700; background:#ECFDF5; color:#065F46; padding:1px 6px; border-radius:6px;">🌿 ${escapeHtml(p.dietary)}</span>` : ''}
              ${p.invima ? `<span style="font-size:9.5px; font-weight:700; background:#EFF6FF; color:#1D4ED8; padding:1px 6px; border-radius:6px;">🛡️ ${escapeHtml(p.invima)}</span>` : ''}
            </div>
            <div style="display:flex; justify-content:space-between; align-items:center; margin-top:6px;">
              <span style="font-weight:800; font-size:13.5px; color:var(--primary);">$${p.price.toLocaleString('es-CO')} COP</span>
              <span style="background:var(--primary); color:#FFF; font-size:10.5px; font-weight:800; padding:4px 9px; border-radius:8px;">+ Carrito</span>
            </div>
          </div>
        </div>

        <div style="font-size:10.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase; margin-bottom:6px;">2. Ficha ampliada (al tocar el producto)</div>
        <div style="background:#F8FAFC; border:1px solid #E2E8F0; border-radius:16px; padding:12px; text-align:center;">
          <div style="width:100%; max-width:250px; height:220px; margin:0 auto; background:#FFFFFF; border:1px solid #E2E8F0; border-radius:14px; display:flex; align-items:center; justify-content:center; overflow:hidden;">
            ${mainPhoto ? `<img id="prevCliMainImg" src="${mainPhoto}" style="width:100%; height:100%; object-fit:contain;">` : '<span style="font-size:48px;">🛍️</span>'}
          </div>
          ${thumbsHtml}
          <div style="text-align:left; margin-top:10px;">
            <span style="font-size:10px; font-weight:800; color:var(--primary); background:var(--primary-soft, #ECFDF5); padding:2px 8px; border-radius:8px;">${escapeHtml(p.cat)}</span>
            <div style="font-weight:800; font-size:15px; color:#0F172A; margin-top:4px;">${escapeHtml(p.name)}</div>
            <div style="font-weight:800; font-size:16px; color:var(--primary); margin-top:2px;">$${p.price.toLocaleString('es-CO')} COP</div>
            ${p.desc ? `<div style="font-size:11.5px; color:#475569; margin-top:4px; line-height:1.4;">${escapeHtml(p.desc)}</div>` : ''}
          </div>
        </div>
      `;
    }

    function cerrarVistaPreviaProductoCliente() {
      document.getElementById('modalVistaPreviaCliente').style.display = 'none';
    }

    // ==========================================
    // DETALLES Y CARACTERÍSTICAS DEL PRODUCTO
    // ==========================================
    let productoSeleccionadoDetalle = null;
    let fotoDetalleActivaIndex = 0;

    function verDetallesProducto(id) {
      const p = inventory.find(x => String(x.id) === String(id));
      if (!p) return;
      productoSeleccionadoDetalle = p;
      fotoDetalleActivaIndex = 0;

      const imgs = Array.isArray(p.images) && p.images.length > 0 
        ? p.images 
        : [p.photo || p.image].filter(Boolean);

      renderizarGaleriaDetalle(imgs, 0);

      document.getElementById('detProdNombre').innerText = p.name || 'Sin nombre';
      document.getElementById('detProdCat').innerText = p.cat || p.category || 'General';
      document.getElementById('detProdCodigo').innerText = p.barcode ? `Cód: ${p.barcode}` : 'Sin código';

      const precio = Number(p.price) || 0;
      const costo = Number(p.cost) || 0;
      const ganancia = precio - costo;
      const margen = precio > 0 ? Math.round((ganancia / precio) * 100) : 0;

      document.getElementById('detProdPrecio').innerText = `$${precio.toLocaleString('es-CO')} COP`;
      document.getElementById('detProdCosto').innerText = `$${costo.toLocaleString('es-CO')} COP`;
      document.getElementById('detProdGanancia').innerText = `Ganancia: +$${ganancia.toLocaleString('es-CO')} COP (${margen}%)`;

      const stock = Number(p.stock) || 0;
      const stockBadge = document.getElementById('detProdStockBadge');
      if (stockBadge) {
        if (stock <= 0) {
          stockBadge.innerHTML = `<span style="background:rgba(239, 68, 68, 0.15); color:var(--alert); padding:3px 8px; border-radius:10px; font-weight:800; font-size:11px;">🛑 Agotado (0 un.)</span>`;
        } else if (stock <= 5) {
          stockBadge.innerHTML = `<span style="background:rgba(245, 158, 11, 0.15); color:var(--warning); padding:3px 8px; border-radius:10px; font-weight:800; font-size:11px;">⚠️ Bajo Stock (${stock} un.)</span>`;
        } else {
          stockBadge.innerHTML = `<span style="background:rgba(16, 185, 129, 0.15); color:var(--success); padding:3px 8px; border-radius:10px; font-weight:800; font-size:11px;">✓ Disponible (${stock} un.)</span>`;
        }
      }

      // Registro INVIMA
      const invimaBox = document.getElementById('detProdInvimaBox');
      if (invimaBox) {
        if (p.invima) {
          invimaBox.innerHTML = `
            <div style="display:inline-flex; align-items:center; gap:6px; background:#EFF6FF; border:1px solid #BFDBFE; color:#1D4ED8; padding:5px 12px; border-radius:10px; font-size:11.5px; font-weight:800;">
              <span>🛡️ INVIMA:</span> <span>${p.invima}</span>
            </div>
          `;
          invimaBox.style.display = 'block';
        } else {
          invimaBox.style.display = 'none';
        }
      }

      // Información Dietaria
      const dietaryBox = document.getElementById('detProdDietaryBox');
      if (dietaryBox) {
        if (p.dietaryInfo) {
          dietaryBox.innerHTML = `
            <div style="background:#ECFDF5; border:1px solid #A7F3D0; color:#065F46; padding:9px 12px; border-radius:12px; font-size:12px; line-height:1.45;">
              <b style="font-size:12px; display:flex; align-items:center; gap:5px;">🌿 Información Dietaria / Nutricional:</b>
              <div style="margin-top:3px;">${p.dietaryInfo}</div>
            </div>
          `;
          dietaryBox.style.display = 'block';
        } else {
          dietaryBox.style.display = 'none';
        }
      }

      const desc = p.desc || p.description || '';
      document.getElementById('detProdDesc').innerText = desc || 'Este producto no cuenta con descripción o características adicionales registradas.';

      document.getElementById('modalDetalleProducto').style.display = 'flex';
    }

    function renderizarGaleriaDetalle(imgs, activeIdx) {
      const imgCont = document.getElementById('detProdImgContainer');
      const thumbsCont = document.getElementById('detProdThumbsRow');
      if (!imgCont) return;

      const currentImg = imgs[activeIdx] || imgs[0] || null;
      if (currentImg) {
        imgCont.innerHTML = `<img src="${currentImg}" alt="Foto producto" style="width:100%; height:100%; object-fit:contain; border-radius:14px;">`;
      } else {
        imgCont.innerHTML = `<div style="font-size:48px;">🛍️</div>`;
      }

      if (thumbsCont) {
        if (imgs.length > 1) {
          thumbsCont.innerHTML = imgs.map((im, idx) => `
            <div onclick="cambiarFotoDetalle(${idx})" style="width:44px; height:44px; border-radius:8px; border:2.5px solid ${idx === activeIdx ? 'var(--primary)' : 'var(--surface-border)'}; overflow:hidden; cursor:pointer; opacity:${idx === activeIdx ? '1' : '0.6'}; transition:all 0.2s; background:#fff;">
              <img src="${im}" style="width:100%; height:100%; object-fit:cover;">
            </div>
          `).join('');
          thumbsCont.style.display = 'flex';
        } else {
          thumbsCont.style.display = 'none';
        }
      }
    }

    function cambiarFotoDetalle(idx) {
      if (!productoSeleccionadoDetalle) return;
      const imgs = Array.isArray(productoSeleccionadoDetalle.images) && productoSeleccionadoDetalle.images.length > 0 
        ? productoSeleccionadoDetalle.images 
        : [productoSeleccionadoDetalle.photo || productoSeleccionadoDetalle.image].filter(Boolean);
      fotoDetalleActivaIndex = idx;
      renderizarGaleriaDetalle(imgs, idx);
    }

    function cerrarModalDetalleProducto() {
      const modal = document.getElementById('modalDetalleProducto');
      if (modal) modal.style.display = 'none';
      productoSeleccionadoDetalle = null;
    }

    function abrirEdicionDesdeDetalle() {
      if (!productoSeleccionadoDetalle) return;
      const id = productoSeleccionadoDetalle.id;
      cerrarModalDetalleProducto();
      editarProducto(id);
    }

    function agregarAlCarritoDesdeDetalle() {
      if (!productoSeleccionadoDetalle) return;
      agregarAlCarrito(productoSeleccionadoDetalle.id);
      cerrarModalDetalleProducto();
      mostrarRetailToast(`✓ ${productoSeleccionadoDetalle.name} agregado`);
    }

    function compartirProductoDesdeDetalle() {
      if (!productoSeleccionadoDetalle) return;
      compartirProductoDirecto(productoSeleccionadoDetalle.id);
    }

    // ==========================================
    // COMPARTIR 1 SOLO PRODUCTO CON CLIENTE (DEEP LINK)
    // ==========================================
    let prodParaCompartir = null;

    function compartirProductoDirecto(prodId) {
      const p = inventory.find(x => String(x.id) === String(prodId));
      if (!p) return;
      prodParaCompartir = p;

      const isLocalhost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
      
      const localUrl = new URL('tienda.html', window.location.href);
      localUrl.searchParams.set('biz', currentBizId);
      const defaultDomain = window.location.hostname.includes('github.io') 
        ? 'https://isaacmar76.github.io/Zentra' 
        : 'https://zentra-lilac.vercel.app';
      const publicUrl = `${defaultDomain}/tienda.html?biz=${currentBizId}&p=${p.id}`;
      const finalUrl = isLocalhost ? publicUrl : localUrl.href;

      const inp = document.getElementById('inpEnlaceProductoDirecto');
      if (inp) inp.value = finalUrl;
      acortarUrlAutomatico(finalUrl).then((shortUrl) => {
        if (inp && shortUrl && shortUrl !== finalUrl) inp.value = shortUrl;
      });

      const prevBox = document.getElementById('compProdCardPreview');
      if (prevBox) {
        const photo = p.photo || p.image || (Array.isArray(p.images) && p.images[0]) || '';
        prevBox.innerHTML = `
          <div style="width:54px; height:54px; border-radius:10px; background:var(--card-bg); border:1px solid var(--surface-border); display:flex; align-items:center; justify-content:center; overflow:hidden; flex-shrink:0;">
            ${photo ? `<img src="${photo}" style="width:100%; height:100%; object-fit:contain;">` : '🛍️'}
          </div>
          <div style="flex:1; min-width:0;">
            <div style="font-weight:800; font-size:13.5px; color:var(--text); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${p.name}</div>
            <div style="font-weight:800; font-size:13.5px; color:var(--primary); margin-top:2px;">$${(Number(p.price)||0).toLocaleString('es-CO')} COP</div>
            ${p.invima ? `<div style="font-size:10.5px; color:#1D4ED8; font-weight:700;">🛡️ INVIMA: ${p.invima}</div>` : ''}
            ${p.dietaryInfo ? `<div style="font-size:10.5px; color:#059669; font-weight:700;">🌿 ${p.dietaryInfo}</div>` : ''}
          </div>
        `;
      }

      document.getElementById('modalCompartirProducto').style.display = 'flex';
    }

    function cerrarModalCompartirProducto() {
      document.getElementById('modalCompartirProducto').style.display = 'none';
      prodParaCompartir = null;
    }

    function copiarEnlaceProductoDirecto() {
      const inp = document.getElementById('inpEnlaceProductoDirecto');
      if (!inp) return;
      const link = inp.value;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(link).then(() => {
          mostrarRetailToast('✓ Enlace del producto copiado');
        }).catch(() => {
          copiarFallback(link);
        });
      } else {
        copiarFallback(link);
      }
    }

    function enviarProductoPorWhatsApp() {
      if (!prodParaCompartir) return;
      const p = prodParaCompartir;
      const inp = document.getElementById('inpEnlaceProductoDirecto');
      const link = inp ? inp.value : '';

      let msg = `¡Hola! 👋 Te comparto la información y fotos de este producto:\n\n` +
                `🛍️ *${p.name}*\n` +
                `💰 *Precio:* $${(Number(p.price)||0).toLocaleString('es-CO')} COP\n`;
      if (p.invima) msg += `🛡️ *Registro INVIMA:* ${p.invima}\n`;
      if (p.dietaryInfo) msg += `🌿 *Información Dietaria:* ${p.dietaryInfo}\n`;
      if (p.desc || p.description) msg += `📝 ${p.desc || p.description}\n`;
      msg += `\n🔗 *Puedes ver sus fotos y pedirlo directamente aquí:*\n${link}\n\n` +
             `¡Quedo atento(a) para despachártelo de inmediato! 🛵💨`;

      if (navigator.share) {
        navigator.share({
          title: p.name,
          text: msg,
          url: link
        }).catch(() => {
          window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(msg)}`, '_blank');
        });
      } else {
        window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(msg)}`, '_blank');
      }
    }

    function abrirProductoPestana() {
      const inp = document.getElementById('inpEnlaceProductoDirecto');
      if (inp && inp.value) {
        window.open(inp.value, '_blank');
      }
    }

    // ==========================================
    // CONFIGURACIÓN DE LA TIENDA RETAIL
    // ==========================================
    function abrirModalConfiguracionTienda() {
      document.getElementById('cfgBizNameInp').value = bizProfile.name || '';
      document.getElementById('cfgBizOwnerInp').value = bizProfile.owner || '';
      document.getElementById('cfgBizPhoneInp').value = bizProfile.phone || '';
      document.getElementById('cfgBizAddressInp').value = bizProfile.address || '';
      document.getElementById('cfgBizNequiInp').value = bizProfile.nequi || '';
      document.getElementById('cfgBizDaviplataInp').value = bizProfile.daviplata || '';
      document.getElementById('cfgBizBancolombiaInp').value = bizProfile.bancolombia || '';
      document.getElementById('cfgBizBreBInp').value = bizProfile.otherPayment || bizProfile.brebe || '';

      cambiarCfgTab('biz');
      actualizarSeleccionTemaEnConfiguracion(currentTheme);
      logoConfigTemporal = bizProfile.logo || null;
      actualizarPreviewLogo('config', logoConfigTemporal);
      const lblCod = document.getElementById('lblCodigoTiendaActual');
      if (lblCod) lblCod.innerText = currentBizId || '—';
      actualizarEstadoBackupUI();
      actualizarEstadoSeguridadUI();
      document.getElementById('modalConfiguracionTienda').style.display = 'flex';
    }

    function cerrarModalConfiguracionTienda() {
      const modal = document.getElementById('modalConfiguracionTienda');
      if (modal) modal.style.display = 'none';
    }

    function cambiarCfgTab(tabKey) {
      const tabs = ['biz', 'pagos', 'temas', 'seguridad'];
      tabs.forEach(t => {
        const btn = document.getElementById(`tabCfg${t.charAt(0).toUpperCase() + t.slice(1)}`);
        const sec = document.getElementById(`cfgSec${t.charAt(0).toUpperCase() + t.slice(1)}`);
        if (btn) btn.classList.toggle('active', t === tabKey);
        if (sec) sec.style.display = (t === tabKey) ? 'block' : 'none';
      });
    }

    function seleccionarTemaEnConfiguracion(tema) {
      aplicarTemaRetail(tema, true);
      actualizarSeleccionTemaEnConfiguracion(tema);
    }

    function actualizarSeleccionTemaEnConfiguracion(tema) {
      ['clarity', 'esmeralda', 'oceano', 'midnight'].forEach(t => {
        const el = document.getElementById(`cfg-opt-${t}`);
        if (el) el.classList.toggle('active', t === tema);
      });
    }

    async function guardarConfiguracionTienda() {
      const name = document.getElementById('cfgBizNameInp').value.trim();
      if (!name) {
        mostrarRetailToast('El nombre del negocio es obligatorio');
        cambiarCfgTab('biz');
        return;
      }

      bizProfile.name = name;
      bizProfile.owner = document.getElementById('cfgBizOwnerInp').value.trim();
      bizProfile.phone = document.getElementById('cfgBizPhoneInp').value.trim();
      bizProfile.address = document.getElementById('cfgBizAddressInp').value.trim();
      bizProfile.nequi = document.getElementById('cfgBizNequiInp').value.trim();
      bizProfile.daviplata = document.getElementById('cfgBizDaviplataInp').value.trim();
      bizProfile.bancolombia = document.getElementById('cfgBizBancolombiaInp').value.trim();
      bizProfile.otherPayment = document.getElementById('cfgBizBreBInp').value.trim();
      bizProfile.brebe = bizProfile.otherPayment;
      bizProfile.logo = logoConfigTemporal || null;
      bizProfile.theme = currentTheme;

      const hdrBiz = document.getElementById('hdrBizName');
      if (hdrBiz) hdrBiz.innerText = bizProfile.name;
      actualizarLogoHeader();

      cerrarModalConfiguracionTienda();
      mostrarRetailToast('✓ Configuración del negocio guardada');

      await persistirDatosRetail();
    }

    function abrirModalNuevoProducto() {
      document.getElementById('lblModalProdTitle').innerText = '+ Nuevo Producto';
      document.getElementById('prodIdHidden').value = '';
      document.getElementById('formProductoRetail').reset();
      prodFotosSlots = [null, null, null];
      for (let i = 0; i < 3; i++) {
        renderizarPreviewSlot(i, null);
      }
      document.getElementById('modalProductoRetail').style.display = 'flex';
      setTimeout(() => document.getElementById('prodNombreInp')?.focus(), 100);
    }

    function cerrarModalNuevoProducto() {
      document.getElementById('modalProductoRetail').style.display = 'none';
    }

    function editarProducto(id) {
      const p = inventory.find(x => x.id === id);
      if (!p) return;

      document.getElementById('lblModalProdTitle').innerText = '✏️ Editar Producto';
      document.getElementById('prodIdHidden').value = p.id;
      document.getElementById('prodNombreInp').value = p.name || '';
      document.getElementById('prodCatInp').value = p.cat || p.category || '';
      document.getElementById('prodCodigoInp').value = p.barcode || '';
      document.getElementById('prodCostoInp').value = p.cost || 0;
      document.getElementById('prodPrecioInp').value = p.price || 0;
      document.getElementById('prodStockInp').value = p.stock || 0;
      document.getElementById('prodDescInp').value = p.desc || p.description || '';
      document.getElementById('prodDietaryInp').value = p.dietaryInfo || '';
      document.getElementById('prodInvimaInp').value = p.invima || '';

      const imgs = Array.isArray(p.images) && p.images.length > 0 
        ? p.images 
        : [p.photo || p.image].filter(Boolean);

      prodFotosSlots = [imgs[0] || null, imgs[1] || null, imgs[2] || null];
      for (let i = 0; i < 3; i++) {
        renderizarPreviewSlot(i, prodFotosSlots[i]);
      }

      const uInp = document.getElementById('prodImgUrlInp');
      if (uInp) uInp.value = (prodFotosSlots[0] && prodFotosSlots[0].startsWith('http')) ? prodFotosSlots[0] : '';

      document.getElementById('modalProductoRetail').style.display = 'flex';
    }

    async function guardarProducto() {
      const idExistente = document.getElementById('prodIdHidden').value;
      const name = document.getElementById('prodNombreInp').value.trim();
      const cat = document.getElementById('prodCatInp').value.trim() || 'General';
      const barcode = document.getElementById('prodCodigoInp').value.trim();
      const cost = Number(document.getElementById('prodCostoInp').value) || 0;
      const price = Number(document.getElementById('prodPrecioInp').value) || 0;
      const stock = Number(document.getElementById('prodStockInp').value) || 0;
      const desc = document.getElementById('prodDescInp').value.trim();
      const dietaryInfo = document.getElementById('prodDietaryInp').value.trim();
      const invima = document.getElementById('prodInvimaInp').value.trim();

      const activePhotos = prodFotosSlots.filter(Boolean);
      const primaryPhoto = activePhotos[0] || null;

      const pData = {
        id: idExistente || `r_${Date.now()}`,
        name,
        category: cat,
        cat,
        barcode,
        cost,
        price,
        stock,
        desc,
        description: desc,
        dietaryInfo: dietaryInfo || null,
        invima: invima || null,
        images: activePhotos,
        image: primaryPhoto,
        photo: primaryPhoto,
        updatedAt: new Date().toISOString()
      };

      if (idExistente) {
        const idx = inventory.findIndex(x => x.id === idExistente);
        if (idx !== -1) inventory[idx] = pData;
        mostrarRetailToast('✓ Producto actualizado');
      } else {
        inventory.unshift(pData);
        mostrarRetailToast('✓ Producto añadido');
      }

      cerrarModalNuevoProducto();
      renderizarChipsCategorias();
      renderizarPosGrid();
      renderizarInventarioTabla();
      try {
        localStorage.setItem(`zentra_retail_catalog_updated_${currentBizId}`, String(Date.now()));
      } catch (_) {}
      await persistirDatosRetail();
    }

    async function eliminarProducto(id) {
      const p = inventory.find(x => x.id === id);
      if (!p) return;
      if (!confirm(`¿Eliminar "${p.name}" del inventario?`)) return;

      inventory = inventory.filter(x => x.id !== id);
      renderizarChipsCategorias();
      renderizarPosGrid();
      renderizarInventarioTabla();
      try {
        localStorage.setItem(`zentra_retail_catalog_updated_${currentBizId}`, String(Date.now()));
      } catch (_) {}
      await persistirDatosRetail();
      mostrarRetailToast('✓ Producto eliminado');
    }

    // ==========================================
    // ACORTADOR AUTOMÁTICO DE ENLACES (is.gd / TinyURL + Caché)
    // ==========================================
    async function acortarUrlAutomatico(longUrl) {
      if (!longUrl || /^https?:\/\/(localhost|127\.0\.0\.1)/i.test(longUrl)) return longUrl;
      const cacheKey = `zentra_retail_short_${longUrl}`;
      try {
        const cached = localStorage.getItem(cacheKey);
        if (cached && /^https?:\/\//i.test(cached)) return cached;
      } catch (_) {}

      const fetchWithTimeout = async (url, ms = 3500) => {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), ms);
        try {
          return await fetch(url, { signal: ctrl.signal });
        } finally {
          clearTimeout(t);
        }
      };

      try {
        const r1 = await fetchWithTimeout(`https://is.gd/create.php?format=json&url=${encodeURIComponent(longUrl)}`);
        if (r1.ok) {
          const j = await r1.json();
          if (j && j.shorturl) {
            try { localStorage.setItem(cacheKey, j.shorturl); } catch (_) {}
            return j.shorturl;
          }
        }
      } catch (_) {}

      try {
        const r2 = await fetchWithTimeout(`https://tinyurl.com/api-create.php?url=${encodeURIComponent(longUrl)}`);
        if (r2.ok) {
          const txt = (await r2.text()).trim();
          if (/^https?:\/\//i.test(txt)) {
            try { localStorage.setItem(cacheKey, txt); } catch (_) {}
            return txt;
          }
        }
      } catch (_) {}

      return longUrl;
    }

    // ==========================================
    // COMPARTIR CATÁLOGO ONLINE
    // ==========================================
    async function abrirModalCompartirTienda() {
      // 1. Sincronizar catálogo con Cloud Firestore antes de abrir el modal
      actualizarIndicadorSync('Sincronizando...');
      const syncRes = await persistirDatosRetail();

      const isLocalhost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';

      // Resolver URL limpia del catálogo en el dominio actual
      const cleanUrl = isLocalhost
        ? `${window.location.origin}/tienda.html?biz=${currentBizId}`
        : `${window.location.origin}/t/${currentBizId}`;

      const inp = document.getElementById('inpEnlaceTiendaPublica');
      if (inp) inp.value = cleanUrl;

      // Acortar automáticamente en segundo plano para WhatsApp
      acortarUrlAutomatico(cleanUrl).then((shortUrl) => {
        if (inp && shortUrl && shortUrl !== cleanUrl) {
          inp.value = shortUrl;
        }
      });

      // Actualizar tarjeta de diagnóstico de la nube
      const box = document.getElementById('boxEstadoCompartirNube');
      if (box) {
        if (syncRes.success) {
          box.innerHTML = `
            <div style="font-size:11.5px; color:var(--success); font-weight:700; display:flex; align-items:center; gap:6px;">
              <span>🟢</span> Catálogo sincronizado en Firebase Firestore
            </div>
            ${isLocalhost ? `<div style="font-size:11px; color:#D97706; margin-top:4px;">💡 <b>Prueba en Celular:</b> Enlace público web configurado para compartir por WhatsApp.</div>` : ''}
          `;
        } else if (syncRes.error && (syncRes.error.code === 'permission-denied' || String(syncRes.error).includes('permission'))) {
          box.innerHTML = `
            <div style="font-size:11.5px; color:#DC2626; font-weight:700;">
              ⚠️ Firebase bloqueó el guardado en la nube (Reglas 403).
            </div>
            <div style="font-size:11px; color:var(--text-muted); margin-top:2px;">
              Configura las Reglas de Seguridad en Firebase Console para permitir que otros dispositivos lean tu tienda.
            </div>
          `;
        } else {
          box.innerHTML = `
            <div style="font-size:11.5px; color:var(--text-muted); display:flex; align-items:center; gap:6px;">
              <span>☁️</span> Catálogo listo para compartir.
            </div>
          `;
        }
      }

      document.getElementById('modalCompartirTienda').style.display = 'flex';
    }

    function cerrarModalCompartirTienda() {
      document.getElementById('modalCompartirTienda').style.display = 'none';
    }

    function copiarEnlaceTiendaPublica() {
      const inp = document.getElementById('inpEnlaceTiendaPublica');
      const link = inp ? inp.value : `https://isaacmar76.github.io/Zentra/tienda.html?biz=${currentBizId}`;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(link).then(() => {
          mostrarRetailToast('✓ Enlace copiado al portapapeles');
        }).catch(() => {
          copiarFallback(link);
        });
      } else {
        copiarFallback(link);
      }
    }

    function copiarFallback(text) {
      const inp = document.createElement('textarea');
      inp.value = text;
      document.body.appendChild(inp);
      inp.select();
      try {
        document.execCommand('copy');
        mostrarRetailToast('✓ Enlace copiado al portapapeles');
      } catch (_) {
        prompt('Copia este enlace de tu tienda:', text);
      }
      document.body.removeChild(inp);
    }

    async function compartirTiendaWhatsApp() {
      const inp = document.getElementById('inpEnlaceTiendaPublica');
      const rawLink = inp ? inp.value : `${window.location.origin}/t/${currentBizId}`;
      const link = await acortarUrlAutomatico(rawLink);
      if (inp) inp.value = link;
      const msg = `¡Hola! 👋 Te invito a conocer nuestro catálogo en línea y hacer tus pedidos directamente aquí:\n\n` +
                  `🛍️ *${bizProfile.name || 'Mi Comercio'}*\n` +
                  `🔗 ${link}\n\n` +
                  `¡Elige tus productos, ingresa tu dirección y te lo llevamos a domicilio! 🛵💨`;

      if (navigator.share) {
        navigator.share({
          title: bizProfile.name || 'Catálogo Online',
          text: msg
        }).catch(() => {
          window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(msg)}`, '_blank');
        });
      } else {
        window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(msg)}`, '_blank');
      }
    }

    function abrirTiendaPublicaPestana() {
      const inp = document.getElementById('inpEnlaceTiendaPublica');
      const link = inp ? inp.value : `tienda.html?biz=${currentBizId}`;
      window.open(link, '_blank');
    }

    // ==========================================
    // VISTA 4: PEDIDOS ONLINE & DOMICILIOS
    // ==========================================
    function actualizarBadgePedidos() {
      const pends = onlineOrders.filter(o => o.status === 'recibido' || o.status === 'pendiente_pago').length;
      const badge = document.getElementById('badgePedidosNuevos');
      if (badge) {
        if (pends > 0) {
          badge.innerText = pends;
          badge.style.display = 'inline-block';
        } else {
          badge.style.display = 'none';
        }
      }

      const subDash = document.getElementById('dashOrdersSub');
      if (subDash) {
        subDash.innerText = pends > 0 ? `${pends} pendiente(s)` : 'Al día 🟢';
      }
    }

    function filtrarPedidosOnline(filtro, btn) {
      filtroPedidosActual = filtro;
      document.querySelectorAll('#ordersFilterChips .order-filter-chip').forEach(b => b.classList.remove('active'));
      if (btn) btn.classList.add('active');
      renderizarPedidosOnline();
    }

    function renderizarPedidosOnline() {
      const cont = document.getElementById('listaPedidosOnlineContainer');
      if (!cont) return;

      // Actualizar contadores
      const total = onlineOrders.length;
      const pends = onlineOrders.filter(o => o.status === 'recibido' || o.status === 'pendiente_pago').length;
      const pagados = onlineOrders.filter(o => o.status === 'pagado').length;
      const camino = onlineOrders.filter(o => o.status === 'en_camino').length;
      const entregados = onlineOrders.filter(o => o.status === 'entregado').length;

      document.getElementById('statOrdersTotal').innerText = total;
      document.getElementById('statOrdersPendientes').innerText = pends;
      document.getElementById('statOrdersPagados').innerText = pagados;
      document.getElementById('statOrdersEnCamino').innerText = camino;

      const cTodos = document.getElementById('countFilTodos'); if (cTodos) cTodos.innerText = total;
      const cPend = document.getElementById('countFilPend'); if (cPend) cPend.innerText = pends;
      const cPag = document.getElementById('countFilPag'); if (cPag) cPag.innerText = pagados;
      const cCamino = document.getElementById('countFilCamino'); if (cCamino) cCamino.innerText = camino;
      const cEnt = document.getElementById('countFilEntregados'); if (cEnt) cEnt.innerText = entregados;

      // Filtrar lista
      let lista = onlineOrders;
      if (filtroPedidosActual === 'pendientes') {
        lista = lista.filter(o => o.status === 'recibido' || o.status === 'pendiente_pago');
      } else if (filtroPedidosActual === 'pagados') {
        lista = lista.filter(o => o.status === 'pagado');
      } else if (filtroPedidosActual === 'en_camino') {
        lista = lista.filter(o => o.status === 'en_camino');
      } else if (filtroPedidosActual === 'entregados') {
        lista = lista.filter(o => o.status === 'entregado');
      }

      if (lista.length === 0) {
        cont.innerHTML = `
          <div style="background:var(--card-bg); border:1px solid var(--surface-border); border-radius:var(--radius); padding:40px 20px; text-align:center;">
            <div style="font-size:36px; margin-bottom:10px;">📦</div>
            <div style="font-weight:800; font-size:15px; color:var(--text);">No hay pedidos en esta categoría</div>
            <div style="font-size:12px; color:var(--text-muted); margin-top:4px;">Comparte tu catálogo online para recibir órdenes de tus clientes.</div>
            <button type="button" onclick="abrirModalCompartirTienda()" class="btn-main-order" style="display:inline-flex; width:auto; margin-top:14px; padding:8px 18px; font-size:12.5px;">
              🔗 Compartir Catálogo Online
            </button>
          </div>
        `;
        return;
      }

      cont.innerHTML = lista.map(o => {
        let badgeHtml = '';
        if (o.status === 'recibido' || o.status === 'pendiente_pago') {
          badgeHtml = '<span class="order-status-badge status-recibido">🟡 Pendiente de Pago</span>';
        } else if (o.status === 'pagado') {
          badgeHtml = '<span class="order-status-badge status-pagado">🟢 Pago Confirmado</span>';
        } else if (o.status === 'en_camino') {
          badgeHtml = '<span class="order-status-badge status-en_camino">🛵 En Camino</span>';
        } else if (o.status === 'entregado') {
          badgeHtml = '<span class="order-status-badge status-entregado">✅ Entregado</span>';
        }

        const itemsList = Array.isArray(o.items) 
          ? o.items.map(it => `• ${it.cant}x ${it.name} ($${(it.subtotal || (it.cant * it.price)).toLocaleString('es-CO')})`).join('<br>')
          : 'Sin detalle';

        const clientName = o.client?.name || 'Cliente Web';
        const clientPhone = o.client?.phone || '';
        const clientAddress = o.client?.address || 'Por coordinar';
        const clientNeigh = o.client?.neighborhood ? ` (${o.client.neighborhood})` : '';
        const clientNotes = o.client?.notes ? `<div style="font-size:11.5px; color:var(--text-muted); margin-top:3px;">📝 <i>${o.client.notes}</i></div>` : '';

        // Botones de acción según estado
        let actionButtonsHtml = '';
        if (o.status === 'recibido' || o.status === 'pendiente_pago') {
          actionButtonsHtml = `
            <button type="button" class="btn-order-action" style="background:var(--primary); color:#fff;" onclick="registrarPagoPedido('${o.orderId}')">
              <span>💵 Confirmar Pago</span>
            </button>
            <button type="button" class="btn-order-action" style="background:#25D366; color:#fff;" onclick="enviarReciboWhatsApp('${o.orderId}')">
              <span>🧾 Enviar Recibo WhatsApp</span>
            </button>
            <button type="button" class="btn-order-action" style="background:var(--surface-subtle); color:var(--text);" onclick="abrirModalDespacho('${o.orderId}')">
              <span>🛵 Asignar Mensajero</span>
            </button>
          `;
        } else if (o.status === 'pagado') {
          actionButtonsHtml = `
            <button type="button" class="btn-order-action" style="background:#25D366; color:#fff;" onclick="enviarReciboWhatsApp('${o.orderId}')">
              <span>🧾 Enviar Recibo WhatsApp</span>
            </button>
            <button type="button" class="btn-order-action" style="background:#2563EB; color:#fff;" onclick="abrirModalDespacho('${o.orderId}')">
              <span>🛵 Despachar con Mensajero</span>
            </button>
            <button type="button" class="btn-order-action" style="background:var(--surface-subtle); color:var(--text);" onclick="marcarEntregado('${o.orderId}')">
              <span>✅ Marcar Entregado</span>
            </button>
          `;
        } else if (o.status === 'en_camino') {
          actionButtonsHtml = `
            <button type="button" class="btn-order-action" style="background:#2563EB; color:#fff;" onclick="reenviarDespachoWhatsApp('${o.orderId}')">
              <span>🛵 Reenviar Notif. Mensajero</span>
            </button>
            <button type="button" class="btn-order-action" style="background:var(--success); color:#fff;" onclick="marcarEntregado('${o.orderId}')">
              <span>✅ Marcar como Entregado</span>
            </button>
            <button type="button" class="btn-order-action" style="background:#25D366; color:#fff;" onclick="enviarReciboWhatsApp('${o.orderId}')">
              <span>🧾 Recibo</span>
            </button>
          `;
        } else {
          actionButtonsHtml = `
            <button type="button" class="btn-order-action" style="background:#25D366; color:#fff;" onclick="enviarReciboWhatsApp('${o.orderId}')">
              <span>🧾 Reenviar Recibo</span>
            </button>
          `;
        }

        return `
          <div class="order-card">
            <div class="order-card-header">
              <div>
                <span class="order-id-badge">#${o.orderId}</span>
                <span style="font-size:11.5px; color:var(--text-muted); margin-left:8px;">${new Date(o.createdAt || Date.now()).toLocaleString('es-CO')}</span>
              </div>
              <div>${badgeHtml}</div>
            </div>

            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:12px; font-size:12.5px;">
              <div>
                <div style="font-weight:700; color:var(--text); display:flex; align-items:center; gap:6px;">
                  <span>👤 ${clientName}</span>
                  ${clientPhone ? `<button type="button" onclick="abrirWhatsAppDirecto('${clientPhone}', '¡Hola ${clientName}! Te escribo de ${bizProfile.name} respecto a tu pedido #${o.orderId}')" style="background:none; border:none; color:#25D366; font-size:14px; cursor:pointer;" title="Chatear en WhatsApp">💬</button>` : ''}
                </div>
                ${clientPhone ? `<div style="font-size:11.5px; color:var(--text-muted); margin-top:2px;">📞 ${clientPhone}</div>` : ''}
                <div style="font-size:12px; color:var(--text); margin-top:4px;">📍 ${clientAddress}${clientNeigh}</div>
                ${clientNotes}
              </div>

              <div>
                <div style="font-size:11.5px; color:var(--text-muted); line-height:1.4;">
                  ${itemsList}
                </div>
                <div style="font-weight:800; font-size:14.5px; color:var(--primary); margin-top:6px;">
                  Total: $${(Number(o.total)||0).toLocaleString('es-CO')} COP • <span style="font-weight:600; font-size:11.5px; color:var(--text-muted);">${o.paymentMethod || 'Transferencia'}</span>
                </div>
                ${o.courier ? `<div style="font-size:11.5px; font-weight:700; color:#2563EB; margin-top:4px;">🛵 Mensajero: ${o.courier}</div>` : ''}
              </div>
            </div>

            <div class="order-actions-row">
              ${actionButtonsHtml}
              <button type="button" class="btn-order-action" style="background:none; border:1px solid var(--alert); color:var(--alert); margin-left:auto;" onclick="eliminarPedidoOnline('${o.orderId}')" title="Cancelar Pedido">
                🗑️
              </button>
            </div>
          </div>
        `;
      }).join('');
    }

    // REGISTRAR PAGO DE PEDIDO
    async function registrarPagoPedido(orderId) {
      const o = onlineOrders.find(x => x.orderId === orderId);
      if (!o) return;

      if (!confirm(`¿Confirmar pago de $${(Number(o.total)||0).toLocaleString('es-CO')} para el pedido #${o.orderId}? Esto registrará el dinero en el flujo de caja.`)) return;

      o.status = 'pagado';
      o.paidAt = new Date().toISOString();

      // Registrar ingreso en finanzas de Retail
      const fItem = {
        id: `f_${Date.now()}`,
        type: 'ingreso',
        concept: `Pago Pedido Web #${o.orderId} • ${o.client?.name || 'Cliente'}`,
        amount: Number(o.total) || 0,
        paymentMethod: o.paymentMethod || 'Transferencia',
        date: new Date().toISOString()
      };
      finances.unshift(fItem);

      // Guardar en Firestore
      if (fbDb && currentBizId) {
        try {
          await fbDb.collection('retail_tiendas').doc(currentBizId).collection('pedidos').doc(o.orderId).set(o, { merge: true });
          await fbDb.collection('retail_catalogos').doc(currentBizId).collection('pedidos').doc(o.orderId).set(o, { merge: true });
        } catch (e) {
          console.warn('Sync pago pedido Firestore:', e);
        }
      }

      await persistirDatosRetail();
      renderizarPedidosOnline();
      actualizarBadgePedidos();
      mostrarRetailToast('✓ Pago confirmado e ingreso asentado en caja');

      // Preguntar para enviar recibo
      setTimeout(() => {
        if (confirm(`¿Deseas enviar el recibo de compra al cliente (${o.client?.name}) por WhatsApp?`)) {
          enviarReciboWhatsApp(o.orderId);
        }
      }, 300);
    }

    // ENVIAR RECIBO POR WHATSAPP
    function enviarReciboWhatsApp(orderId) {
      const o = onlineOrders.find(x => x.orderId === orderId);
      if (!o) return;

      const itemsText = Array.isArray(o.items)
        ? o.items.map(it => `• ${it.cant}x ${it.name} ($${(it.subtotal || (it.cant * it.price)).toLocaleString('es-CO')})`).join('\n')
        : 'Productos adquiridos';

      const fechaTxt = new Date(o.paidAt || o.createdAt || Date.now()).toLocaleString('es-CO');

      const msg = `🧾 *RECIBO OFICIAL DE COMPRA* 🧾\n` +
                  `🏢 *${bizProfile.name || 'Mi Comercio'}*\n` +
                  `━━━━━━━━━━━━━━━━━━━━━━\n` +
                  `📦 *Pedido:* #${o.orderId}\n` +
                  `👤 *Cliente:* ${o.client?.name || 'Cliente'}\n` +
                  `📅 *Fecha:* ${fechaTxt}\n` +
                  `💳 *Medio de Pago:* ${o.paymentMethod || 'Transferencia'}\n` +
                  `📍 *Entrega:* ${o.client?.address || ''}${o.client?.neighborhood ? ' (' + o.client.neighborhood + ')' : ''}\n\n` +
                  `🛒 *DETALLE DE PRODUCTOS:*\n${itemsText}\n\n` +
                  `💰 *TOTAL PAGADO:* $${(Number(o.total)||0).toLocaleString('es-CO')} COP\n` +
                  `━━━━━━━━━━━━━━━━━━━━━━\n` +
                  `✅ *Estado:* Pago recibido y verificado con éxito.\n` +
                  `¡Tu pedido se encuentra en preparación! Te avisaremos tan pronto el mensajero salga hacia tu dirección. ¡Muchas gracias por tu compra! 🙌`;

      const phone = o.client?.phone || '';
      abrirWhatsAppDirecto(phone, msg);
    }

    // DESPACHO CON MENSAJERO
    function abrirModalDespacho(orderId) {
      const o = onlineOrders.find(x => x.orderId === orderId);
      if (!o) return;

      document.getElementById('despachoOrderIdHidden').value = o.orderId;
      document.getElementById('lblDespachoCliente').innerText = `Pedido #${o.orderId} • ${o.client?.name || 'Cliente'}`;
      document.getElementById('lblDespachoDireccion').innerText = `📍 ${o.client?.address || ''}${o.client?.neighborhood ? ' - ' + o.client.neighborhood : ''}`;
      document.getElementById('inpNombreMensajero').value = o.courier || '';
      document.getElementById('inpTelMensajero').value = '';
      document.getElementById('modalDespachoPedido').style.display = 'flex';
      setTimeout(() => document.getElementById('inpNombreMensajero')?.focus(), 100);
    }

    function cerrarModalDespacho() {
      document.getElementById('modalDespachoPedido').style.display = 'none';
    }

    async function confirmarDespachoPedido() {
      const orderId = document.getElementById('despachoOrderIdHidden').value;
      const courierName = document.getElementById('inpNombreMensajero').value.trim();
      const courierPhone = document.getElementById('inpTelMensajero').value.trim();

      const o = onlineOrders.find(x => x.orderId === orderId);
      if (!o) return;

      o.status = 'en_camino';
      o.courier = courierName;
      o.courierPhone = courierPhone || null;
      o.dispatchedAt = new Date().toISOString();

      // Guardar en Firestore
      if (fbDb && currentBizId) {
        try {
          await fbDb.collection('retail_tiendas').doc(currentBizId).collection('pedidos').doc(o.orderId).set(o, { merge: true });
          await fbDb.collection('retail_catalogos').doc(currentBizId).collection('pedidos').doc(o.orderId).set(o, { merge: true });
        } catch (e) {
          console.warn('Sync despacho pedido Firestore:', e);
        }
      }

      await persistirDatosRetail();
      cerrarModalDespacho();
      renderizarPedidosOnline();
      actualizarBadgePedidos();
      mostrarRetailToast(`✓ Pedido #${o.orderId} en camino con ${courierName}`);

      // Notificar por WhatsApp
      reenviarDespachoWhatsApp(o.orderId);
    }

    function reenviarDespachoWhatsApp(orderId) {
      const o = onlineOrders.find(x => x.orderId === orderId);
      if (!o) return;

      const courierName = o.courier || 'Nuestro Mensajero';
      const itemsText = Array.isArray(o.items)
        ? o.items.map(it => `• ${it.cant}x ${it.name}`).join('\n')
        : '';

      const msg = `🛵💨 *¡TU PEDIDO YA VA EN CAMINO!* 🛵💨\n` +
                  `━━━━━━━━━━━━━━━━━━━━━━\n` +
                  `¡Hola *${o.client?.name || 'Cliente'}*! 👋 Buenas noticias:\n\n` +
                  `Tu pedido *#${o.orderId}* de *${bizProfile.name || 'Mi Comercio'}* ya salió de la tienda y va rumbo a tu dirección.\n\n` +
                  `🛵 *Mensajero a cargo:* *${courierName}*\n` +
                  (o.courierPhone ? `📞 *Contacto mensajero:* ${o.courierPhone}\n` : '') +
                  `📍 *Dirección de Entrega:* ${o.client?.address || ''}${o.client?.neighborhood ? ' - Barrio: ' + o.client.neighborhood : ''}\n` +
                  (o.client?.notes ? `📝 *Indicaciones:* ${o.client.notes}\n` : '') +
                  `\n📦 *Artículos:* \n${itemsText}\n\n` +
                  `Por favor mantente pendiente para recibir tu entrega. ¡Que lo disfrutes mucho! 😊`;

      const phone = o.client?.phone || '';
      abrirWhatsAppDirecto(phone, msg);
    }

    async function marcarEntregado(orderId) {
      const o = onlineOrders.find(x => x.orderId === orderId);
      if (!o) return;

      if (!confirm(`¿Marcar el pedido #${o.orderId} como Entregado?`)) return;

      o.status = 'entregado';
      o.deliveredAt = new Date().toISOString();

      if (fbDb && currentBizId) {
        try {
          await fbDb.collection('retail_tiendas').doc(currentBizId).collection('pedidos').doc(o.orderId).set(o, { merge: true });
          await fbDb.collection('retail_catalogos').doc(currentBizId).collection('pedidos').doc(o.orderId).set(o, { merge: true });
        } catch (e) {
          console.warn('Sync entrega pedido Firestore:', e);
        }
      }

      await persistirDatosRetail();
      renderizarPedidosOnline();
      actualizarBadgePedidos();
      mostrarRetailToast('✓ Pedido marcado como Entregado');

      setTimeout(() => {
        if (confirm('¿Deseas enviar un mensaje de agradecimiento al cliente por WhatsApp?')) {
          const msg = `🎉 *¡PEDIDO ENTREGADO CON ÉXITO!* 🎉\n` +
                      `━━━━━━━━━━━━━━━━━━━━━━\n` +
                      `¡Hola *${o.client?.name || 'Cliente'}*! Te confirmamos que tu pedido *#${o.orderId}* de *${bizProfile.name || 'Mi Comercio'}* ha sido entregado.\n\n` +
                      `Esperamos que todo sea de tu total agrado. ¡Fue un gusto atenderte y te esperamos pronto de nuevo! ⭐⭐⭐⭐⭐`;
          abrirWhatsAppDirecto(o.client?.phone || '', msg);
        }
      }, 300);
    }

    async function eliminarPedidoOnline(orderId) {
      const o = onlineOrders.find(x => x.orderId === orderId);
      if (!o) return;

      if (!confirm(`¿Eliminar o cancelar el pedido #${o.orderId} de ${o.client?.name}?`)) return;

      onlineOrders = onlineOrders.filter(x => x.orderId !== orderId);

      if (fbDb && currentBizId) {
        try {
          await fbDb.collection('retail_tiendas').doc(currentBizId).collection('pedidos').doc(orderId).delete();
          await fbDb.collection('retail_catalogos').doc(currentBizId).collection('pedidos').doc(orderId).delete();
        } catch (e) {
          console.warn('Delete pedido Firestore:', e);
        }
      }

      await persistirDatosRetail();
      renderizarPedidosOnline();
      actualizarBadgePedidos();
      mostrarRetailToast('✓ Pedido cancelado');
    }

    function abrirWhatsAppDirecto(tel, msg) {
      const clean = (tel || '').replace(/\D/g, '');
      const full = clean.length === 10 ? '57' + clean : clean;
      const url = full ? `https://api.whatsapp.com/send?phone=${full}&text=${encodeURIComponent(msg)}` : `https://api.whatsapp.com/send?text=${encodeURIComponent(msg)}`;
      window.open(url, '_blank');
    }

    // ==========================================
    // VISTA 4: CIERRES DE CAJA
    // ==========================================
    async function hacerCierreDeCaja() {
      const hoy = new Date().toLocaleDateString('es-CO');
      const ventasHoy = finances.filter(s => {
        const d = new Date(s.date || 0).toLocaleDateString('es-CO');
        return d === hoy && s.type === 'ingreso';
      });

      const totalDia = ventasHoy.reduce((s, it) => s + (Number(it.amount)||0), 0);
      const tickets = ventasHoy.length;

      if (!confirm(`Arqueo y Cierre de Caja (${hoy}):\n\nTotal de Ventas: $${totalDia.toLocaleString('es-CO')} COP\nNúmero de Transacciones: ${tickets}\n\n¿Deseas guardar este cierre?`)) {
        return;
      }

      cashClosures.unshift({
        id: `close_${Date.now()}`,
        date: new Date().toISOString(),
        totalSales: totalDia,
        ticketsCount: tickets
      });

      renderizarCierres();
      await persistirDatosRetail();
      mostrarRetailToast('✓ Cierre de caja guardado con éxito');
    }

    function renderizarCierres() {
      const box = document.getElementById('listaCierresCaja');
      if (!box) return;

      if (cashClosures.length === 0) {
        box.innerHTML = '<p style="color:var(--text-muted); font-size:12px; padding:16px 0;">No hay cierres de caja registrados aún.</p>';
        return;
      }

      box.innerHTML = cashClosures.map(c => `
        <div style="background:var(--surface-subtle); border:1px solid var(--surface-border); border-radius:12px; padding:12px; margin-bottom:8px; display:flex; justify-content:space-between; align-items:center;">
          <div>
            <div style="font-weight:800; font-size:13.5px;">Cierre: ${new Date(c.date).toLocaleDateString()} ${new Date(c.date).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'})}</div>
            <div style="font-size:11px; color:var(--text-muted);">${c.ticketsCount || 0} tickets emitidos</div>
          </div>
          <div style="font-weight:800; font-size:15px; color:var(--primary);">$${(Number(c.totalSales)||0).toLocaleString('es-CO')} COP</div>
        </div>
      `).join('');
    }

    // ==========================================
    // CLIENTES
    // ==========================================
    function abrirModalClientes() {
      renderizarClientesLista();
      document.getElementById('modalClientes').style.display = 'flex';
    }

    function cerrarModalClientes() {
      document.getElementById('modalClientes').style.display = 'none';
    }

    function renderizarClientesLista() {
      const cont = document.getElementById('listaClientesCont');
      if (!cont) return;

      if (clients.length === 0) {
        cont.innerHTML = '<div style="text-align:center; padding:20px; color:var(--text-muted); font-size:12px;">No hay clientes registrados en la libreta.</div>';
        return;
      }

      cont.innerHTML = clients.map(c => `
        <div style="background:var(--surface-subtle); border-radius:10px; padding:10px; margin-bottom:6px; display:flex; justify-content:space-between; align-items:center;">
          <div>
            <div style="font-weight:700; font-size:13px;">${c.name}</div>
            <div style="font-size:11px; color:var(--text-muted);">📞 ${c.phone || 'Sin número'}</div>
          </div>
          ${c.phone ? `
            <a href="https://api.whatsapp.com/send?phone=57${c.phone.replace(/\D/g,'')}&text=Hola%20${encodeURIComponent(c.name)},%20te%20escribimos%20de%20${encodeURIComponent(bizProfile.name)}" target="_blank" style="background:#25D366; color:#FFF; padding:5px 10px; border-radius:8px; font-size:11.5px; font-weight:700; text-decoration:none;">
              WhatsApp
            </a>
          ` : ''}
        </div>
      `).join('');
    }

    async function agregarClienteDirecto() {
      const nom = document.getElementById('inpNuevoClienteNombre').value.trim();
      const tel = document.getElementById('inpNuevoClienteTel').value.trim();
      if (!nom) return;

      clients.unshift({ id: `cli_${Date.now()}`, name: nom, phone: tel });
      document.getElementById('inpNuevoClienteNombre').value = '';
      document.getElementById('inpNuevoClienteTel').value = '';
      renderizarClientesLista();
      await persistirDatosRetail();
      mostrarRetailToast('✓ Cliente registrado');
    }

    // ==========================================
    // SISTEMA DE TEMAS RETAIL
    // ==========================================
    function abrirModalTemas() {
      document.querySelectorAll('#listaTemasOpciones .theme-card-option').forEach(el => {
        el.classList.remove('active');
      });
      const act = document.getElementById(`opt-${currentTheme}`);
      if (act) act.classList.add('active');
      document.getElementById('modalTemas').style.display = 'flex';
    }

    function cerrarModalTemas() {
      document.getElementById('modalTemas').style.display = 'none';
    }

    function aplicarTemaRetail(tema, notificar = true) {
      currentTheme = tema;
      document.documentElement.setAttribute('data-theme', tema);
      localStorage.setItem('zentra_retail_theme', tema);

      const nombres = {
        clarity: 'Clarity',
        esmeralda: 'Esmeralda',
        oceano: 'Océano',
        midnight: 'Oscuro'
      };

      const lbl = document.getElementById('lblTemaActual');
      if (lbl) lbl.innerText = nombres[tema] || 'Tema';

      cerrarModalTemas();
      if (notificar) mostrarRetailToast(`✓ Tema ${nombres[tema]} activado`);
    }

    function mostrarRetailToast(msg) {
      const t = document.getElementById('retailToast');
      if (!t) return;
      t.innerText = msg;
      t.classList.add('show');
      setTimeout(() => t.classList.remove('show'), 2600);
    }

    // ==========================================
    // CARGA Y COMPRESIÓN DE LOGO PERSONALIZADO
    // ==========================================
    let logoOnboardingTemporal = null;
    let logoConfigTemporal = null;

    function actualizarPreviewLogo(modo, dataUrl) {
      const imgId = modo === 'onboarding' ? 'onbLogoPreviewImg' : 'cfgLogoPreviewImg';
      const btnId = modo === 'onboarding' ? 'btnOnbQuitarLogo' : 'btnCfgQuitarLogo';
      const img = document.getElementById(imgId);
      const btn = document.getElementById(btnId);
      if (img) img.src = dataUrl || 'img/icon.png';
      if (btn) btn.style.display = dataUrl ? 'inline-block' : 'none';
    }

    function procesarLogoTienda(event, modo) {
      const file = event.target && event.target.files && event.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          const maxDim = 280;
          let w = img.naturalWidth || img.width;
          let h = img.naturalHeight || img.height;
          if (w > maxDim || h > maxDim) {
            const ratio = Math.min(maxDim / w, maxDim / h);
            w = Math.round(w * ratio);
            h = Math.round(h * ratio);
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          const b64 = canvas.toDataURL('image/jpeg', 0.80);
          if (modo === 'onboarding') logoOnboardingTemporal = b64;
          else logoConfigTemporal = b64;
          actualizarPreviewLogo(modo, b64);
          mostrarRetailToast('✓ Logo cargado y optimizado');
        };
        img.src = e.target.result;
      };
      reader.readAsDataURL(file);
    }

    function quitarLogoTienda(modo) {
      if (modo === 'onboarding') {
        logoOnboardingTemporal = null;
        const inp = document.getElementById('onbLogoFileInp');
        if (inp) inp.value = '';
      } else {
        logoConfigTemporal = null;
        const inp = document.getElementById('cfgLogoFileInp');
        if (inp) inp.value = '';
      }
      actualizarPreviewLogo(modo, null);
    }

    // ==========================================
    // ONBOARDING: CREAR TIENDA LIMPIA O CONECTAR POR CÓDIGO
    // ==========================================
    function abrirModalOnboardingZentra() {
      logoOnboardingTemporal = null;
      actualizarPreviewLogo('onboarding', null);
      cambiarTabOnboarding('crear');
      const m = document.getElementById('modalOnboardingZentra');
      if (m) m.style.display = 'flex';
    }

    function cambiarTabOnboarding(tab) {
      const bC = document.getElementById('tabOnbCrear');
      const bE = document.getElementById('tabOnbEntrar');
      const fC = document.getElementById('formOnboardingCrear');
      const fE = document.getElementById('formOnboardingEntrar');
      if (bC) bC.classList.toggle('active', tab === 'crear');
      if (bE) bE.classList.toggle('active', tab === 'entrar');
      if (fC) fC.style.display = tab === 'crear' ? 'block' : 'none';
      if (fE) fE.style.display = tab === 'entrar' ? 'block' : 'none';
    }

    async function crearNuevaTiendaZentra() {
      const name = (document.getElementById('onbBizName')?.value || '').trim();
      const owner = (document.getElementById('onbBizOwner')?.value || '').trim();
      const phone = (document.getElementById('onbBizPhone')?.value || '').trim();
      const nequi = (document.getElementById('onbBizNequi')?.value || '').trim();
      const pinRaw = (document.getElementById('onbBizPin')?.value || '').trim();
      if (!name || !owner || !phone) {
        mostrarRetailToast('Completa nombre de tienda, propietario y WhatsApp');
        return;
      }

      const rand = Math.random().toString(36).slice(2, 7);
      currentBizId = `retail_${Date.now()}_${rand}`;
      bizProfile = {
        id: currentBizId,
        name,
        owner,
        phone,
        address: '',
        nequi,
        daviplata: '',
        bancolombia: '',
        otherPayment: '',
        brebe: '',
        logo: logoOnboardingTemporal || null,
        type: 'retail',
        theme: currentTheme || 'clarity',
        createdAt: new Date().toISOString()
      };

      if (/^\d{4,6}$/.test(pinRaw)) {
        bizProfile.securityPinHash = await hashPin(pinRaw);
        sessionStorage.setItem(`zentra_retail_pin_unlocked_${currentBizId}`, '1');
      }

      inventory = [];
      onlineOrders = [];
      cart = [];
      quotes = [];
      finances = [];
      cashClosures = [];
      clients = [];

      try { localStorage.setItem('zentra_retail_active_biz_id', currentBizId); } catch (_) {}
      document.getElementById('modalOnboardingZentra').style.display = 'none';
      document.getElementById('hdrBizName').innerText = bizProfile.name;
      document.title = `${bizProfile.name} • Zentra`;
      actualizarLogoHeader();

      await persistirDatosRetail();
      renderizarChipsCategorias();
      renderizarPosGrid();
      renderizarDashboardMetricas();
      renderizarInventarioTabla();
      renderizarPedidosOnline();
      actualizarBadgePedidos();
      renderizarCierres();
      iniciarEscuchadorNube();
      mostrarRetailToast(`🎉 ¡Tienda "${bizProfile.name}" creada! Ya puedes agregar tus productos.`);
    }

    async function conectarTiendaPorCodigo() {
      const raw = (document.getElementById('onbExistingBizId')?.value || '').trim();
      const cleanId = sanitizeBizId(raw);
      if (!cleanId) {
        mostrarRetailToast('⚠️ Código de tienda inválido');
        return;
      }
      currentBizId = cleanId;
      try { localStorage.setItem('zentra_retail_active_biz_id', currentBizId); } catch (_) {}
      document.getElementById('modalOnboardingZentra').style.display = 'none';
      await cargarDatosRetail();
      verificarBloqueoPinAlIniciar();
      if (bizProfile && bizProfile.name && bizProfile.name !== 'Mi Tienda') {
        mostrarRetailToast(`☁️ Tienda "${bizProfile.name}" conectada (${inventory.length} producto(s))`);
      } else {
        mostrarRetailToast('⚠️ Código conectado, pero sin datos aún en la nube. Toca Sincronizar en el PC donde la creaste.');
      }
    }

    async function copiarEnlaceAccesoTienda() {
      const u = new URL(window.location.href);
      u.searchParams.set('biz', currentBizId);
      try {
        await navigator.clipboard.writeText(u.toString());
        mostrarRetailToast('📋 Enlace de acceso copiado (ábrelo en tu otro dispositivo)');
      } catch (_) {
        mostrarRetailToast(`Código: ${currentBizId}`);
      }
    }

    // ==========================================
    // STICKER PROFESIONAL DE MEDIOS DE PAGO
    // ==========================================
    function obtenerDatosPagoZentra() {
      const val = (id, fb) => { const el = document.getElementById(id); return el ? el.value.trim() : (fb || '').trim(); };
      return {
        name: val('cfgBizNameInp', bizProfile.name) || 'Mi Tienda',
        owner: val('cfgBizOwnerInp', bizProfile.owner),
        phone: val('cfgBizPhoneInp', bizProfile.phone),
        nequi: val('cfgBizNequiInp', bizProfile.nequi),
        daviplata: val('cfgBizDaviplataInp', bizProfile.daviplata),
        bancolombia: val('cfgBizBancolombiaInp', bizProfile.bancolombia),
        brebe: val('cfgBizBreBInp', bizProfile.otherPayment || bizProfile.brebe)
      };
    }

    function obtenerMediosStickerZentra(datos) {
      const list = [];
      if (datos.nequi) list.push({ label: 'NEQUI', value: datos.nequi, accent: '#6D28D9', soft: '#F3E8FF', badge: 'NQ', icons: ['img/pagos/Nequi.png'] });
      if (datos.daviplata) list.push({ label: 'DAVIPLATA', value: datos.daviplata, accent: '#B45309', soft: '#FEF3C7', badge: 'DP', icons: ['img/pagos/Daviplata.jpg'] });
      if (datos.bancolombia) list.push({ label: 'BANCOLOMBIA', value: datos.bancolombia, accent: '#1D4ED8', soft: '#DBEAFE', badge: 'BC', icons: ['img/pagos/Bancolombia.png'] });
      if (datos.brebe) list.push({ label: 'LLAVE BRE-B', value: datos.brebe, accent: '#15803D', soft: '#DCFCE7', badge: 'BB', icons: ['img/pagos/bre-b-logo.png'] });
      return list;
    }

    function cargarImgLocal(srcs) {
      return new Promise((resolve) => {
        let i = 0;
        const next = () => {
          if (i >= srcs.length) return resolve(null);
          const s = srcs[i++];
          const img = new Image();
          img.onload = () => resolve({ img, src: s });
          img.onerror = next;
          img.src = s;
        };
        next();
      });
    }

    function rrPath(ctx, x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
      ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
      ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
    }

    async function abrirModalStickerPagos() {
      const datos = obtenerDatosPagoZentra();
      const medios = obtenerMediosStickerZentra(datos);
      if (medios.length === 0) {
        mostrarRetailToast('⚠️ Ingresa al menos una cuenta de pago primero');
        return;
      }
      document.getElementById('modalStickerPagos').style.display = 'flex';
      const canvas = document.getElementById('canvasStickerPagos');
      const ctx = canvas.getContext('2d');
      const W = canvas.width, H = canvas.height;
      const loaded = await Promise.all(medios.map(m => cargarImgLocal(m.icons)));

      const bg = ctx.createLinearGradient(0, 0, W, H);
      bg.addColorStop(0, '#F0FDF4'); bg.addColorStop(1, '#E2E8F0');
      ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);

      const pad = 64;
      rrPath(ctx, pad, 72, W - pad * 2, H - 144, 44);
      ctx.fillStyle = '#FFFFFF'; ctx.fill();
      ctx.lineWidth = 4; ctx.strokeStyle = '#CBD5E1'; ctx.stroke();

      const cx = W / 2;
      const logoImgLoaded = bizProfile.logo ? await cargarImgLocal([bizProfile.logo]) : null;
      if (logoImgLoaded && logoImgLoaded.img) {
        ctx.save();
        ctx.beginPath(); ctx.arc(cx, 185, 58, 0, Math.PI * 2); ctx.fillStyle = '#FFFFFF'; ctx.fill(); ctx.clip();
        const im = logoImgLoaded.img;
        const r = Math.max(116 / im.naturalWidth, 116 / im.naturalHeight);
        const dw = im.naturalWidth * r, dh = im.naturalHeight * r;
        ctx.drawImage(im, cx - dw / 2, 185 - dh / 2, dw, dh);
        ctx.restore();
        ctx.beginPath(); ctx.arc(cx, 185, 58, 0, Math.PI * 2); ctx.lineWidth = 4; ctx.strokeStyle = '#006C46'; ctx.stroke();
      } else {
        const initials = (datos.name || 'ZT').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || 'ZT';
        ctx.beginPath(); ctx.arc(cx, 185, 56, 0, Math.PI * 2); ctx.fillStyle = '#006C46'; ctx.fill();
        ctx.fillStyle = '#FFFFFF'; ctx.font = '800 40px "Plus Jakarta Sans", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(initials, cx, 187);
      }

      ctx.fillStyle = '#0F172A'; ctx.font = '800 44px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(datos.name.slice(0, 26), cx, 290);
      ctx.fillStyle = '#006C46'; ctx.font = '800 22px Inter, sans-serif';
      ctx.fillText('MEDIOS DE PAGO OFICIALES', cx, 342);

      const itemX = pad + 54, itemW = W - (pad + 54) * 2;
      const itemH = 136, gap = 24;
      let y = 410;
      medios.forEach((m, idx) => {
        rrPath(ctx, itemX, y, itemW, itemH, 24);
        ctx.fillStyle = '#F8FAFC'; ctx.fill();
        ctx.lineWidth = 2; ctx.strokeStyle = '#E2E8F0'; ctx.stroke();

        const bSize = 80, bX = itemX + 24, bY = y + (itemH - bSize) / 2;
        if (loaded[idx] && loaded[idx].img) {
          ctx.save();
          rrPath(ctx, bX, bY, bSize, bSize, 18); ctx.fillStyle = '#FFFFFF'; ctx.fill(); ctx.clip();
          const im = loaded[idx].img;
          const r = Math.min((bSize - 8) / im.naturalWidth, (bSize - 8) / im.naturalHeight);
          const dw = im.naturalWidth * r, dh = im.naturalHeight * r;
          ctx.drawImage(im, bX + (bSize - dw) / 2, bY + (bSize - dh) / 2, dw, dh);
          ctx.restore();
        } else {
          rrPath(ctx, bX, bY, bSize, bSize, 18); ctx.fillStyle = m.soft; ctx.fill();
          ctx.fillStyle = m.accent; ctx.font = '800 26px sans-serif'; ctx.textAlign = 'center';
          ctx.fillText(m.badge, bX + bSize / 2, bY + bSize / 2 + 1);
        }
        ctx.textAlign = 'left';
        ctx.fillStyle = m.accent; ctx.font = '800 20px Inter, sans-serif';
        ctx.fillText(m.label, bX + bSize + 24, y + 46);
        ctx.fillStyle = '#0F172A'; ctx.font = '800 32px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(m.value, bX + bSize + 24, y + 92);
        y += itemH + gap;
      });

      rrPath(ctx, itemX, H - 200, itemW, 90, 22);
      ctx.fillStyle = '#ECFDF5'; ctx.fill();
      ctx.textAlign = 'center'; ctx.fillStyle = '#065F46'; ctx.font = '700 23px Inter, sans-serif';
      ctx.fillText('Envíanos tu comprobante por WhatsApp', cx, H - 168);
      ctx.fillStyle = '#006C46'; ctx.font = '800 25px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(datos.phone ? `WhatsApp: ${datos.phone}` : '¡Gracias por tu compra!', cx, H - 134);
    }

    function cerrarModalStickerPagos() {
      document.getElementById('modalStickerPagos').style.display = 'none';
    }

    function generarTextoPagosZentra(d) {
      const l = [`✨ *${d.name}*`, '💳 *Medios de Pago Oficiales*', ''];
      if (d.nequi) l.push(`🟣 *Nequi:* ${d.nequi}`);
      if (d.daviplata) l.push(`🟡 *Daviplata:* ${d.daviplata}`);
      if (d.bancolombia) l.push(`🔵 *Bancolombia:* ${d.bancolombia}`);
      if (d.brebe) l.push(`🟢 *Llave Bre-B:* ${d.brebe}`);
      l.push('', '📲 Envíanos tu comprobante por WhatsApp. ¡Gracias!');
      return l.join('\n');
    }

    function descargarStickerPagos() {
      const c = document.getElementById('canvasStickerPagos');
      const d = obtenerDatosPagoZentra();
      const a = document.createElement('a');
      a.download = `Medios_de_Pago_${(d.name || 'Zentra').replace(/[^a-zA-Z0-9]+/g, '_')}.png`;
      a.href = c.toDataURL('image/png');
      a.click();
      mostrarRetailToast('⬇️ Sticker descargado');
    }

    async function copiarTextoMediosPago() {
      try {
        await navigator.clipboard.writeText(generarTextoPagosZentra(obtenerDatosPagoZentra()));
        mostrarRetailToast('📋 Datos copiados');
      } catch (_) {}
    }

    async function compartirStickerPagosWhatsApp() {
      const c = document.getElementById('canvasStickerPagos');
      const d = obtenerDatosPagoZentra();
      const text = generarTextoPagosZentra(d);
      try {
        const blob = await new Promise(r => c.toBlob(r, 'image/png'));
        if (blob && navigator.canShare) {
          const file = new File([blob], 'Medios_de_Pago_Zentra.png', { type: 'image/png' });
          if (navigator.canShare({ files: [file] })) {
            await navigator.share({ title: d.name, text, files: [file] });
            return;
          }
        }
      } catch (e) { if (e && e.name === 'AbortError') return; }
      descargarStickerPagos();
      window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
    }

    // ==========================================
    // BACKUP Y RESTAURACIÓN (.JSON SHA-256)
    // ==========================================
    let backupRetailPendiente = null;

    function actualizarEstadoBackupUI() {
      const badge = document.getElementById('lblUltimoBackupBadge');
      const btnUndo = document.getElementById('btnDeshacerRestauracion');
      const last = localStorage.getItem(`zentra_retail_last_backup_${currentBizId}`);
      if (badge) {
        badge.innerText = last ? `✓ ${new Date(last).toLocaleDateString('es-CO')}` : 'Sin respaldo';
      }
      if (btnUndo) {
        btnUndo.style.display = localStorage.getItem(`zentra_retail_pre_restore_${currentBizId}`) ? 'block' : 'none';
      }
    }

    async function construirBackupRetail() {
      const data = JSON.parse(JSON.stringify({ bizProfile, inventory, finances, quotes, cashClosures, clients, onlineOrders }));
      const checksum = await sha256Hex(JSON.stringify(data));
      return { app: 'Zentra', schemaVersion: 1, bizId: currentBizId, exportedAt: new Date().toISOString(), checksum, data };
    }

    async function descargarBackupRetail() {
      const pkg = await construirBackupRetail();
      const blob = new Blob([JSON.stringify(pkg, null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Zentra_Backup_${(bizProfile.name || 'Tienda').replace(/[^a-zA-Z0-9]+/g, '_')}_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      localStorage.setItem(`zentra_retail_last_backup_${currentBizId}`, pkg.exportedAt);
      actualizarEstadoBackupUI();
      mostrarRetailToast('💾 Backup descargado con verificación SHA-256');
    }

    async function seleccionarArchivoBackup(event) {
      const inp = event.target;
      const file = inp && inp.files && inp.files[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        if (!parsed || parsed.app !== 'Zentra' || !parsed.data || !Array.isArray(parsed.data.inventory)) {
          mostrarRetailToast('❌ Archivo inválido para Zentra');
          return;
        }
        if (parsed.checksum && (await sha256Hex(JSON.stringify(parsed.data))) !== parsed.checksum) {
          mostrarRetailToast('❌ Backup corrupto o alterado (SHA-256 inválido)');
          return;
        }
        backupRetailPendiente = parsed;
        const d = parsed.data;
        document.getElementById('backupPreviewBox').innerHTML = `
          <b>${escapeHtml((d.bizProfile && d.bizProfile.name) || 'Tienda Zentra')}</b><br>
          Fecha: ${escapeHtml(new Date(parsed.exportedAt).toLocaleString('es-CO'))}<br>
          Productos: <b>${d.inventory.length}</b> • Ventas/Mov: <b>${(d.finances || []).length}</b> • Pedidos: <b>${(d.onlineOrders || []).length}</b>
        `;
        document.getElementById('modalRestaurarBackup').style.display = 'flex';
      } catch (_) {
        mostrarRetailToast('❌ Error leyendo el archivo JSON');
      } finally {
        inp.value = '';
      }
    }

    function cerrarModalRestaurarBackup() {
      backupRetailPendiente = null;
      document.getElementById('modalRestaurarBackup').style.display = 'none';
    }

    async function confirmarRestauracionBackup() {
      if (!backupRetailPendiente) return;
      try { localStorage.setItem(`zentra_retail_pre_restore_${currentBizId}`, JSON.stringify(await construirBackupRetail())); } catch (_) {}
      const d = backupRetailPendiente.data;
      if (d.bizProfile) bizProfile = { ...bizProfile, ...d.bizProfile };
      inventory = Array.isArray(d.inventory) ? d.inventory : [];
      finances = Array.isArray(d.finances) ? d.finances : [];
      quotes = Array.isArray(d.quotes) ? d.quotes : [];
      cashClosures = Array.isArray(d.cashClosures) ? d.cashClosures : [];
      clients = Array.isArray(d.clients) ? d.clients : [];
      onlineOrders = Array.isArray(d.onlineOrders) ? d.onlineOrders : [];
      cerrarModalRestaurarBackup();
      cerrarModalConfiguracionTienda();
      await persistirDatosRetail();
      location.reload();
    }

    async function deshacerUltimaRestauracion() {
      const raw = localStorage.getItem(`zentra_retail_pre_restore_${currentBizId}`);
      if (!raw) return;
      const prev = JSON.parse(raw);
      if (!prev || !prev.data) return;
      const d = prev.data;
      if (d.bizProfile) bizProfile = { ...bizProfile, ...d.bizProfile };
      inventory = d.inventory || [];
      finances = d.finances || [];
      quotes = d.quotes || [];
      cashClosures = d.cashClosures || [];
      clients = d.clients || [];
      onlineOrders = d.onlineOrders || [];
      localStorage.removeItem(`zentra_retail_pre_restore_${currentBizId}`);
      await persistirDatosRetail();
      location.reload();
    }

    // ==========================================
    // SEGURIDAD: PIN SHA-256 Y CAMBIO DE TIENDA
    // ==========================================
    let pinFallos = 0, pinBloqueo = 0;

    async function hashPin(pin) {
      return sha256Hex(`zentra_retail_pin_v1_${currentBizId}_${String(pin).trim()}`);
    }

    function actualizarEstadoSeguridadUI() {
      const on = Boolean(bizProfile && bizProfile.securityPinHash);
      const b = document.getElementById('lblPinStatusBadge');
      const btn = document.getElementById('lblBtnConfigPin');
      const lk = document.getElementById('btnBloquearAhora');
      if (b) { b.innerText = on ? '✓ PIN Activo' : 'Sin PIN activo'; b.style.background = on ? '#DCFCE7' : '#FEF3C7'; b.style.color = on ? '#15803D' : '#B45309'; }
      if (btn) btn.innerText = on ? '🔑 Cambiar PIN' : '🔑 Activar PIN';
      if (lk) lk.style.display = on ? 'block' : 'none';
    }

    function abrirModalConfigPin() {
      const on = Boolean(bizProfile && bizProfile.securityPinHash);
      document.getElementById('grpPinActual').style.display = on ? 'block' : 'none';
      document.getElementById('btnQuitarPin').style.display = on ? 'block' : 'none';
      ['inpPinActual', 'inpPinNuevo', 'inpPinConfirmar'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
      document.getElementById('modalConfigPin').style.display = 'flex';
    }

    function cerrarModalConfigPin() { document.getElementById('modalConfigPin').style.display = 'none'; }

    async function guardarPinSeguridad() {
      const on = Boolean(bizProfile && bizProfile.securityPinHash);
      const act = (document.getElementById('inpPinActual')?.value || '').trim();
      const nue = (document.getElementById('inpPinNuevo')?.value || '').trim();
      const conf = (document.getElementById('inpPinConfirmar')?.value || '').trim();
      if (on && (await hashPin(act)) !== bizProfile.securityPinHash) { mostrarRetailToast('❌ PIN actual incorrecto'); return; }
      if (!/^\d{4,6}$/.test(nue) || nue !== conf) { mostrarRetailToast('⚠️ PIN debe ser de 4 a 6 dígitos y coincidir'); return; }
      bizProfile.securityPinHash = await hashPin(nue);
      sessionStorage.setItem(`zentra_retail_pin_unlocked_${currentBizId}`, '1');
      cerrarModalConfigPin();
      actualizarEstadoSeguridadUI();
      await persistirDatosRetail();
      mostrarRetailToast('🔐 PIN guardado');
    }

    async function quitarPinSeguridad() {
      const act = (document.getElementById('inpPinActual')?.value || '').trim();
      if (bizProfile.securityPinHash && (await hashPin(act)) !== bizProfile.securityPinHash) { mostrarRetailToast('❌ Ingresa tu PIN actual'); return; }
      delete bizProfile.securityPinHash;
      sessionStorage.removeItem(`zentra_retail_pin_unlocked_${currentBizId}`);
      cerrarModalConfigPin();
      actualizarEstadoSeguridadUI();
      await persistirDatosRetail();
      mostrarRetailToast('🔓 PIN desactivado');
    }

    function verificarBloqueoPinAlIniciar() {
      if (bizProfile && bizProfile.securityPinHash && sessionStorage.getItem(`zentra_retail_pin_unlocked_${currentBizId}`) !== '1') {
        bloquearPantallaZentra();
      }
    }

    function bloquearPantallaZentra() {
      sessionStorage.removeItem(`zentra_retail_pin_unlocked_${currentBizId}`);
      cerrarModalConfiguracionTienda();
      document.getElementById('lblLockBizName').innerText = bizProfile.name || 'Zentra';
      document.getElementById('inpPinDesbloqueo').value = '';
      document.getElementById('lblPinErrorMsg').innerText = '';
      document.getElementById('pinLockOverlay').style.display = 'flex';
    }

    async function validarDesbloqueoPin() {
      const err = document.getElementById('lblPinErrorMsg');
      if (pinBloqueo > Date.now()) { err.innerText = `Espera ${Math.ceil((pinBloqueo - Date.now()) / 1000)}s.`; return; }
      const val = (document.getElementById('inpPinDesbloqueo')?.value || '').trim();
      if ((await hashPin(val)) === bizProfile.securityPinHash) {
        pinFallos = 0; pinBloqueo = 0;
        sessionStorage.setItem(`zentra_retail_pin_unlocked_${currentBizId}`, '1');
        document.getElementById('pinLockOverlay').style.display = 'none';
      } else {
        pinFallos++;
        if (pinFallos >= 5) { pinBloqueo = Date.now() + 30000; pinFallos = 0; err.innerText = 'Bloqueado 30 segundos.'; }
        else err.innerText = `PIN incorrecto (${5 - pinFallos} intentos restantes)`;
      }
    }

    function cerrarSesionYCambiarTienda() {
      if (!confirm('¿Cerrar sesión en este navegador y volver a la pantalla de inicio?\nTus datos en la nube no se borrarán.')) return;
      [
        'zentra_retail_active_biz_id',
        `zentra_retail_catalog_${currentBizId}`,
        `zentra_retail_profile_${currentBizId}`,
        `zentra_retail_finances_${currentBizId}`,
        `zentra_retail_quotes_${currentBizId}`,
        `zentra_retail_closures_${currentBizId}`,
        `zentra_retail_orders_${currentBizId}`,
        `zentra_retail_catalog_updated_${currentBizId}`
      ].forEach(k => localStorage.removeItem(k));
      sessionStorage.removeItem(`zentra_retail_pin_unlocked_${currentBizId}`);
      location.href = window.location.pathname;
    }

// Registro PWA Service Worker (Zentra)
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
