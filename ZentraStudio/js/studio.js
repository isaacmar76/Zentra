    // ==========================================
    // CONFIGURACIÓN FIREBASE CLOUD (ZENTRA)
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

    try {
      if (typeof firebase !== 'undefined') {
        fbApp = firebase.initializeApp(firebaseConfig, 'zentraStudioApp');
        fbDb = fbApp.firestore();
        fbAuth = fbApp.auth();
      }
    } catch (e) {
      console.warn('Firebase Studio Init:', e);
    }

    // ==========================================
    // UTILIDADES DE SEGURIDAD (XSS, BIZ ID, SHA-256)
    // ==========================================
    function escapeHtml(val) {
      return String(val === null || val === undefined ? '' : val)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function escapeJsArg(val) {
      return String(val === null || val === undefined ? '' : val)
        .replace(/\\/g, '\\\\')
        .replace(/'/g, "\\'")
        .replace(/"/g, '&quot;')
        .replace(/</g, '\\u003c')
        .replace(/>/g, '\\u003e');
    }

    function sanitizeMediaUrl(url) {
      const s = String(url || '').trim();
      if (!s) return '';
      if (/^(https?:\/\/|data:image\/(png|jpeg|jpg|webp|gif);base64,|blob:|img\/|\.\/img\/)/i.test(s)) {
        return escapeHtml(s);
      }
      return '';
    }

    function sanitizeBizId(raw) {
      const clean = String(raw || '').trim();
      if (/^[a-zA-Z0-9_-]{3,64}$/.test(clean)) return clean;
      return 'biz_tm_disenos';
    }

    async function sha256Hex(text) {
      const data = new TextEncoder().encode(String(text));
      if (window.crypto && window.crypto.subtle) {
        const hashBuf = await window.crypto.subtle.digest('SHA-256', data);
        return Array.from(new Uint8Array(hashBuf)).map(b => b.toString(16).padStart(2, '0')).join('');
      }
      // Fallback determinístico simple si no hay subtle crypto (ej. HTTP sin localhost)
      let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
      for (let i = 0; i < data.length; i++) {
        h1 = Math.imul(h1 ^ data[i], 2654435761);
        h2 = Math.imul(h2 ^ data[i], 1597334677);
      }
      h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
      h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
      return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(16, '0');
    }

    async function asegurarSesionFirebase() {
      if (!fbAuth) return null;
      try {
        if (fbAuth.currentUser) return fbAuth.currentUser;
        const cred = await fbAuth.signInAnonymously();
        return cred.user || null;
      } catch (err) {
        console.warn('Firebase Auth sesión opcional:', err);
        return null;
      }
    }

    // Colecciones exclusivas e independientes de ZentraStudio (sin mezcla con otros proyectos)
    const STUDIO_COLL_TALLERES = 'studio_talleres';
    const STUDIO_COLL_CATALOGOS = 'studio_catalogos';
    const STUDIO_LS_PREFIX = 'zentra_studio_';

    // ==========================================
    // ESTADO DE ZENTRA STUDIO
    // ==========================================
    let currentBizId = 'biz_tm_disenos'; // Negocio principal predeterminado de taller
    let webOrders = [];
    let unsubscribeWebOrders = null;
    let tabPedidosCarritoActivo = 'taller';
    let bizProfile = {
      id: 'biz_tm_disenos',
      name: 'TM Diseños Creativos',
      owner: 'Tatiana Meriño',
      phone: '3124567890',
      nequi: '3124567890',
      daviplata: '',
      bancolombia: '',
      brebe: '',
      instagram: 'https://www.instagram.com/tm_disenos__toppers_y_cajas',
      welcomeTitle: '¡Bienvenido al Mundo de la Papelería Creativa!',
      welcomeMessage: 'Queremos que cada detalle refleje tu estilo y personalidad, sin importar el presupuesto que tengas. Con consejos prácticos y divertidos, descubrirás cómo encontrar la papelería adecuada que se adapte a tus necesidades.\n\nNuestro objetivo es hacer que esta experiencia sea emocionante y libre de estrés. Estamos aquí para guiarte en cada paso del camino hacia una papelería creativa y personalizada.',
      type: 'studio',
      theme: 'clasico'
    };

    let projects = [];
    let tasks = [];
    let catalog = [];
    let clients = [];
    let finances = [];

    // ESTADO DE CAJAS DEL DÍA (EFECTIVO Y VIRTUAL NEQUI)
    let tabCajaActivo = 'efectivo'; // 'efectivo' | 'nequi' | 'consolidado'

    let cajaDiaria = {
      fecha: new Date().toISOString().split('T')[0],
      efectivo: {
        estado: 'cerrada', // 'abierta' | 'cerrada'
        horaApertura: null,
        horaCierre: null,
        montoApertura: 0,
        movimientos: [],
        totalIngresos: 0,
        totalGastos: 0,
        saldo: 0
      },
      nequi: {
        estado: 'cerrada', // 'abierta' | 'cerrada'
        horaApertura: null,
        horaCierre: null,
        montoApertura: 0,
        movimientos: [],
        totalIngresos: 0,
        totalGastos: 0,
        saldo: 0
      },
      totalIngresos: 0,
      totalGastos: 0,
      saldoEfectivo: 0,
      saldoDigital: 0
    };

    function normalizarCajaDiaria(caja) {
      if (!caja || typeof caja !== 'object') caja = {};
      const hoyStr = new Date().toISOString().split('T')[0];

      // Migrar formato antiguo sin estructura efectivo/nequi
      if (!caja.efectivo) {
        const estadoAntiguo = caja.estado || 'cerrada';
        const montoAntiguo = Number(caja.montoApertura) || 0;
        const horaAp = caja.horaApertura || null;
        const horaCi = caja.horaCierre || null;
        const movs = Array.isArray(caja.movimientos) ? caja.movimientos : [];

        const movsEf = movs.filter(m => (m.caja === 'efectivo') || (!m.caja && (m.metodo || 'Efectivo').toLowerCase() === 'efectivo')).map(m => ({ ...m, caja:'efectivo' }));
        const movsNq = movs.filter(m => (m.caja === 'nequi') || (!m.caja && (m.metodo || 'Efectivo').toLowerCase() !== 'efectivo')).map(m => ({ ...m, caja:'nequi' }));

        caja.efectivo = {
          estado: estadoAntiguo,
          horaApertura: horaAp,
          horaCierre: horaCi,
          montoApertura: montoAntiguo,
          movimientos: movsEf,
          totalIngresos: 0,
          totalGastos: 0,
          saldo: 0
        };
        caja.nequi = {
          estado: 'cerrada',
          horaApertura: null,
          horaCierre: null,
          montoApertura: 0,
          movimientos: movsNq,
          totalIngresos: 0,
          totalGastos: 0,
          saldo: 0
        };
      }

      if (!caja.nequi) {
        caja.nequi = {
          estado: 'cerrada',
          horaApertura: null,
          horaCierre: null,
          montoApertura: 0,
          movimientos: [],
          totalIngresos: 0,
          totalGastos: 0,
          saldo: 0
        };
      }

      if (!Array.isArray(caja.efectivo.movimientos)) caja.efectivo.movimientos = [];
      if (!Array.isArray(caja.nequi.movimientos)) caja.nequi.movimientos = [];

      caja.fecha = caja.fecha || hoyStr;
      // Si la fecha es de un día anterior, resetear las cajas para la nueva jornada
      if (caja.fecha !== hoyStr) {
        caja.fecha = hoyStr;
        if (caja.efectivo.estado === 'abierta') {
          caja.efectivo.estado = 'cerrada';
          caja.efectivo.montoApertura = 0;
          caja.efectivo.movimientos = [];
        }
        if (caja.nequi.estado === 'abierta') {
          caja.nequi.estado = 'cerrada';
          caja.nequi.montoApertura = 0;
          caja.nequi.movimientos = [];
        }
      }

      return caja;
    }

    let periodoFinanzasActual = 'hoy';
    let fichaProyectoActivo = null; // ID del proyecto abierto en la ficha

    // ==========================================
    // AMBIENTE DE DESARROLLO Y VISTA MÓVIL / PC
    // ==========================================
    function isDevMode() {
      const p = new URLSearchParams(window.location.search);
      if (p.get('dev') === 'true' || p.get('dev') === '1') return true;
      if (p.get('dev') === 'false' || p.get('dev') === '0') return false;
      const storage = localStorage.getItem('zentra_studio_dev_mode');
      if (storage === 'true') return true;
      if (storage === 'false') return false;
      // Por defecto activo en localhost o 127.0.0.1 para pruebas locales
      return window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    }

    let currentDeviceView = localStorage.getItem('zentra_studio_device_view') || 'mobile';

    function cambiarModoDispositivo(modo) {
      currentDeviceView = modo;
      localStorage.setItem('zentra_studio_device_view', modo);
      aplicarModoDispositivo();
      mostrarStudioToast(modo === 'mobile' ? '📱 Vista Móvil activada (420px)' : '💻 Vista PC activada (Pantalla completa)');
    }

    function aplicarModoDispositivo() {
      const body = document.body;
      const btnMob = document.getElementById('btnToggleMobile');
      const btnPc = document.getElementById('btnTogglePC');
      
      if (currentDeviceView === 'mobile') {
        body.classList.remove('view-pc');
        body.classList.add('view-mobile');
        if (btnMob) btnMob.classList.add('active');
        if (btnPc) btnPc.classList.remove('active');
      } else {
        body.classList.remove('view-mobile');
        body.classList.add('view-pc');
        if (btnPc) btnPc.classList.add('active');
        if (btnMob) btnMob.classList.remove('active');
      }
    }

    function inicializarAmbienteDesarrollo() {
      const devSwitcher = document.getElementById('devModeHeroSwitcher');
      const devBadgeHeader = document.getElementById('badgeDevHeader');
      if (isDevMode()) {
        if (devSwitcher) devSwitcher.style.display = 'flex';
        if (devBadgeHeader) devBadgeHeader.style.display = 'inline-flex';
        document.body.classList.add('dev-mode-active');
        aplicarModoDispositivo();
      } else {
        if (devSwitcher) devSwitcher.style.display = 'none';
        if (devBadgeHeader) devBadgeHeader.style.display = 'none';
        document.body.classList.remove('dev-mode-active', 'view-mobile');
        document.body.classList.add('view-pc');
      }
    }

    // ==========================================
    // INICIALIZACIÓN
    // ==========================================
    window.addEventListener('DOMContentLoaded', async () => {
      // 1. Obtener y validar ID de la URL si se pasa ?biz=...
      const urlParams = new URLSearchParams(window.location.search);
      const urlBiz = urlParams.get('biz');
      if (urlBiz) {
        currentBizId = sanitizeBizId(urlBiz);
      }

      inicializarAmbienteDesarrollo();
      await asegurarSesionFirebase();
      await cargarDatosStudio();
      verificarBloqueoPinAlIniciar();
    });

    async function cargarDatosStudio() {
      actualizarIndicadorSync('Sincronizando...');

      // 1. Cargar exclusivamente desde la colección dedicada de ZentraStudio
      let loadedFromCloud = false;
      if (fbDb) {
        try {
          const docRef = fbDb.collection(STUDIO_COLL_TALLERES).doc(currentBizId);
          const snap = await docRef.get();
          if (snap.exists) {
            const data = snap.data();
            if (data.bizProfile) bizProfile = { ...bizProfile, ...data.bizProfile };
            if (Array.isArray(data.projectsData)) projects = data.projectsData;
            if (Array.isArray(data.tasks)) tasks = data.tasks;
            if (Array.isArray(data.catalogItems)) catalog = data.catalogItems;
            if (Array.isArray(data.clients)) clients = data.clients;
            if (Array.isArray(data.finances)) finances = data.finances;
            if (data.cajaDiaria) cajaDiaria = { ...cajaDiaria, ...data.cajaDiaria };
            loadedFromCloud = true;
            console.log(`Zentra Studio: Cargados datos desde ${STUDIO_COLL_TALLERES}/${currentBizId}`);
          }
        } catch (err) {
          console.warn('Lectura Firestore en Studio:', err);
        }
      }

      // 2. Respaldo local aislado de ZentraStudio (con migración de 1 sola lectura si existía clave previa)
      if (!loadedFromCloud) {
        try {
          const readKey = (name, legacy) =>
            localStorage.getItem(`${STUDIO_LS_PREFIX}${name}_${currentBizId}`) ||
            (legacy ? localStorage.getItem(`${legacy}_${currentBizId}`) : null);

          const pStr = readKey('projects', 'zentra_projects');
          if (pStr) projects = JSON.parse(pStr);
          const tStr = readKey('tasks', 'zentra_tasks');
          if (tStr) tasks = JSON.parse(tStr);
          const cStr = readKey('catalog', 'zentra_catalog');
          if (cStr) catalog = JSON.parse(cStr);
          const clStr = readKey('clients', 'zentra_clients');
          if (clStr) clients = JSON.parse(clStr);
          const fStr = readKey('finances', 'zentra_finances');
          if (fStr) finances = JSON.parse(fStr);
          const bStr = readKey('profile', 'zentra_biz_profile');
          if (bStr) bizProfile = { ...bizProfile, ...JSON.parse(bStr) };
          const cjStr = readKey('caja', 'zentra_caja');
          if (cjStr) cajaDiaria = { ...cajaDiaria, ...JSON.parse(cjStr) };
        } catch (_) {}
      }

      // Cargar pedidos web locales mientras conecta Firestore en vivo
      try {
        const wStr = localStorage.getItem(`${STUDIO_LS_PREFIX}web_orders_${currentBizId}`);
        if (wStr) webOrders = JSON.parse(wStr);
      } catch (_) {}

      // Iniciar escucha en tiempo real de pedidos hechos desde la landing catalogo.html
      iniciarEscuchadorPedidosWeb();

      // Normalizar y validar cajas del día (Efectivo y Nequi)
      cajaDiaria = normalizarCajaDiaria(cajaDiaria);
      recalcularTotalesCaja();

      // Si el catálogo está vacío, precargar servicios de TM Diseños (08-ajustes-tatiana.md)
      if (catalog.length === 0) {
        catalog = [
          {
            id: 'prod_invitaciones',
            name: 'Invitaciones de Gala / Quinceañera',
            category: 'Papelería Creativa',
            cat: 'Papelería Creativa',
            price: 150000,
            cost: 50000,
            description: 'Paquete de 50 invitaciones con sobre calado y cinta satinada.',
            desc: 'Paquete de 50 invitaciones con sobre calado y cinta satinada.'
          },
          {
            id: 'prod_centros_mesa',
            name: 'Centros de Mesa Temáticos',
            category: 'Decoración de Fiestas',
            cat: 'Decoración de Fiestas',
            price: 25000,
            cost: 8000,
            description: 'Estructura en capas 3D con personaje y base de madera.',
            desc: 'Estructura en capas 3D con personaje y base de madera.'
          },
          {
            id: 'prod_banderines',
            name: 'Banderines Personalizados',
            category: 'Papelería Creativa',
            cat: 'Papelería Creativa',
            price: 80000,
            cost: 25000,
            description: 'Guirnalda con nombre en cartulinas perladas y textura glitter.',
            desc: 'Guirnalda con nombre en cartulinas perladas y textura glitter.'
          },
          {
            id: 'prod_cake_topper',
            name: 'Cake Topper Shaker con Luz LED',
            category: 'Papelería Creativa',
            cat: 'Papelería Creativa',
            price: 35000,
            cost: 10000,
            description: 'Topper con acetato, lentejuelas móviles, luz led y capas multicapa.',
            desc: 'Topper con acetato, lentejuelas móviles, luz led y capas multicapa.'
          }
        ];
      }

      // Si las tareas están vacías, agregar tareas operativas sugeridas
      if (tasks.length === 0) {
        tasks = [
          { id: 't1', text: 'Confirmar lista de insumos para encargos de esta semana', priority: 'alta', completed: false },
          { id: 't2', text: 'Enviar propuestas de diseño a clientes por WhatsApp', priority: 'normal', completed: false }
        ];
      }

      actualizarUIStudio();
      actualizarIndicadorSync('Sincronizado');
    }

    function actualizarUIStudio() {
      // Header y Hero
      const bizName = bizProfile.name || 'TM Diseños Creativos';
      document.getElementById('hdrBizName').innerText = bizName;
      const heroTitle = document.getElementById('heroBizTitle');
      if (heroTitle) heroTitle.innerText = bizName;
      document.title = `${bizName} • Zentra Studio`;

      // Métricas de Cockpit (Matriz 2x2 TM Diseños - INGRESOS Y GASTOS DEL DÍA DESGLOSADOS POR CAJA)
      recalcularTotalesCaja();
      const ingEf = Number(cajaDiaria.efectivo.totalIngresos) || 0;
      const ingNq = Number(cajaDiaria.nequi.totalIngresos) || 0;
      const totalIngDia = ingEf + ingNq;

      const gasEf = Number(cajaDiaria.efectivo.totalGastos) || 0;
      const gasNq = Number(cajaDiaria.nequi.totalGastos) || 0;
      const totalGasDia = gasEf + gasNq;

      const elIngDia = document.getElementById('valIngresosDia');
      if (elIngDia) elIngDia.innerText = `$${totalIngDia.toLocaleString('es-CO')}`;
      const elSubIng = document.getElementById('subIngresosDia');
      if (elSubIng) elSubIng.innerText = `💵 $${ingEf.toLocaleString('es-CO')} Ef. • 🟣 $${ingNq.toLocaleString('es-CO')} Nequi`;

      const elGasDia = document.getElementById('valGastosDia');
      if (elGasDia) elGasDia.innerText = `$${totalGasDia.toLocaleString('es-CO')}`;
      const elSubGas = document.getElementById('subGastosDia');
      if (elSubGas) elSubGas.innerText = `💵 $${gasEf.toLocaleString('es-CO')} Ef. • 🟣 $${gasNq.toLocaleString('es-CO')} Nequi`;

      // Proyectos en Taller
      const activos = projects.filter(p => p.status !== 'entregado');
      const elActivos = document.getElementById('valProyectosActivos');
      if (elActivos) elActivos.innerText = activos.length;

      // Badges del carrito en header (proyectos activos + pedidos web nuevos)
      const webNuevos = (Array.isArray(webOrders) ? webOrders : []).filter(o => o && o.status !== 'convertido').length;
      const totalCartBadge = activos.length + webNuevos;
      const badgeHeroP = document.getElementById('badgeHeroPedidos');
      if (badgeHeroP) {
        badgeHeroP.innerText = totalCartBadge;
        badgeHeroP.style.display = totalCartBadge > 0 ? 'inline-flex' : 'none';
      }
      const badgeTabWeb = document.getElementById('badgeTabPedidosWeb');
      if (badgeTabWeb) badgeTabWeb.innerText = webNuevos;
      const badgeBtnP = document.getElementById('badgeBtnPedidos');
      if (badgeBtnP) badgeBtnP.innerText = activos.length;
      const badgeCartModal = document.getElementById('badgeModalCarritoTotal');
      if (badgeCartModal) badgeCartModal.innerText = `${activos.length} activos / ${projects.length} total`;

      // Entregas y Alertas de Vencimiento (≤ 3 días)
      const hoy = new Date();
      hoy.setHours(0,0,0,0);
      const tresDias = new Date(hoy);
      tresDias.setDate(tresDias.getDate() + 3);
      tresDias.setHours(23,59,59,999);

      const pedidosPronto = projects.filter(p => {
        if (p.status === 'entregado' || !p.fechaEntrega) return false;
        const f = new Date(p.fechaEntrega);
        return f <= tresDias;
      }).length;

      const badgePronto = document.getElementById('badgeProntoVencer');
      if (badgePronto) badgePronto.innerText = pedidosPronto;
      const valProntoCockpit = document.getElementById('valProntoVencerCockpit');
      if (valProntoCockpit) valProntoCockpit.innerText = pedidosPronto;

      // Badges de estado de Cajas en barra de acciones (Efectivo y Nequi)
      const lblCajaEf = document.getElementById('lblCajaQuickBadge');
      if (lblCajaEf) {
        if (cajaDiaria.efectivo.estado === 'abierta') {
          lblCajaEf.innerText = `Abierta ($${(Number(cajaDiaria.efectivo.saldo)||0).toLocaleString('es-CO')})`;
          lblCajaEf.style.color = 'var(--success)';
        } else {
          lblCajaEf.innerText = 'Cerrada';
          lblCajaEf.style.color = 'var(--danger)';
        }
      }

      const lblCajaNq = document.getElementById('lblNequiQuickBadge');
      if (lblCajaNq) {
        if (cajaDiaria.nequi.estado === 'abierta') {
          lblCajaNq.innerText = `Abierta ($${(Number(cajaDiaria.nequi.saldo)||0).toLocaleString('es-CO')})`;
          lblCajaNq.style.color = '#7000FF';
        } else {
          lblCajaNq.innerText = 'Cerrada';
          lblCajaNq.style.color = 'var(--danger)';
        }
      }

      // Badge contador de tareas pendientes
      const pend = tasks.filter(t => !t.completed).length;
      const elBadgeTareas = document.getElementById('badgeTareasContador');
      if (elBadgeTareas) elBadgeTareas.innerText = pend;

      // Renderizar vistas secundarias
      actualizarUICaja();
      renderizarProyectos();
      renderizarListaCarrito();
      renderizarTareas();
      renderizarCatalogo();
      renderizarClientes();
      renderizarFinanzas();
    }

    // ==========================================
    // MÓDULO DE CONTROL DE CAJAS DIARIAS (EFECTIVO Y NEQUI)
    // ==========================================
    function recalcularTotalesCaja() {
      if (!cajaDiaria) return;
      cajaDiaria = normalizarCajaDiaria(cajaDiaria);

      // 1. Recalcular Caja Principal (Efectivo)
      const baseEf = Number(cajaDiaria.efectivo.montoApertura) || 0;
      let ingEf = 0;
      let gasEf = 0;
      cajaDiaria.efectivo.movimientos.forEach(m => {
        const monto = Number(m.monto) || 0;
        if (m.tipo === 'ingreso') ingEf += monto;
        else if (m.tipo === 'gasto') gasEf += monto;
      });
      cajaDiaria.efectivo.totalIngresos = ingEf;
      cajaDiaria.efectivo.totalGastos = gasEf;
      cajaDiaria.efectivo.saldo = baseEf + ingEf - gasEf;

      // 2. Recalcular Caja Virtual (Nequi)
      const baseNq = Number(cajaDiaria.nequi.montoApertura) || 0;
      let ingNq = 0;
      let gasNq = 0;
      cajaDiaria.nequi.movimientos.forEach(m => {
        const monto = Number(m.monto) || 0;
        if (m.tipo === 'ingreso') ingNq += monto;
        else if (m.tipo === 'gasto') gasNq += monto;
      });
      cajaDiaria.nequi.totalIngresos = ingNq;
      cajaDiaria.nequi.totalGastos = gasNq;
      cajaDiaria.nequi.saldo = baseNq + ingNq - gasNq;

      // 3. Totales consolidados
      cajaDiaria.totalIngresos = ingEf + ingNq;
      cajaDiaria.totalGastos = gasEf + gasNq;
      cajaDiaria.saldoEfectivo = cajaDiaria.efectivo.saldo;
      cajaDiaria.saldoDigital = cajaDiaria.nequi.saldo;
    }

    function cambiarTabCaja(tab) {
      // Caja Nequi deshabilitada: operar siempre sobre Caja Efectivo
      tabCajaActivo = 'efectivo';
      const btnEf = document.getElementById('tabBtnCajaEf');
      if (btnEf) {
        btnEf.className = 'caja-tab-btn active active-efectivo';
      }
      actualizarUICaja();
    }

    function actualizarUICaja() {
      recalcularTotalesCaja();

      const elTitle = document.getElementById('lblCajaActivaTitle');
      const badgeStatus = document.getElementById('badgeCajaModalStatus');
      const infoApertura = document.getElementById('lblCajaAperturaInfo');

      const valBase = document.getElementById('cajaValBase');
      const lblBase = document.getElementById('cajaLblBase');
      const valIng = document.getElementById('cajaValIngresos');
      const lblIng = document.getElementById('cajaLblIngresos');
      const valGas = document.getElementById('cajaValGastos');
      const lblGas = document.getElementById('cajaLblGastos');

      const valTot = document.getElementById('cajaValSaldoTotal');
      const lblTot = document.getElementById('cajaLblTotalBottom');
      const valEf = document.getElementById('cajaValEfectivo');
      const valDig = document.getElementById('cajaValDigital');

      const cajaAccionesBox = document.getElementById('cajaAccionesBox');

      if (valEf) valEf.innerText = `$${(Number(cajaDiaria.efectivo.saldo)||0).toLocaleString('es-CO')}`;
      if (valDig) valDig.innerText = `$${(Number(cajaDiaria.nequi.saldo)||0).toLocaleString('es-CO')}`;

      if (tabCajaActivo === 'efectivo') {
        const cEf = cajaDiaria.efectivo;
        if (elTitle) elTitle.innerText = '💵 Caja Principal (Efectivo)';
        if (lblBase) lblBase.innerText = 'Base Inicial Efectivo';
        if (lblIng) lblIng.innerText = 'Entradas en Efectivo';
        if (lblGas) lblGas.innerText = 'Salidas en Efectivo';
        if (lblTot) lblTot.innerText = 'SALDO ACTUAL EN EFECTIVO';

        if (valBase) valBase.innerText = `$${(Number(cEf.montoApertura)||0).toLocaleString('es-CO')}`;
        if (valIng) valIng.innerText = `+$${(Number(cEf.totalIngresos)||0).toLocaleString('es-CO')}`;
        if (valGas) valGas.innerText = `-$${(Number(cEf.totalGastos)||0).toLocaleString('es-CO')}`;
        if (valTot) valTot.innerText = `$${(Number(cEf.saldo)||0).toLocaleString('es-CO')} COP`;

        if (cEf.estado === 'abierta') {
          if (badgeStatus) {
            badgeStatus.className = 'caja-badge-abierta';
            badgeStatus.innerText = '🟢 Abierta';
          }
          if (infoApertura) infoApertura.innerText = `Iniciada hoy a las ${cEf.horaApertura || '08:00 AM'} con base de $${(Number(cEf.montoApertura)||0).toLocaleString('es-CO')}`;
          if (cajaAccionesBox) {
            cajaAccionesBox.innerHTML = `
              <button type="button" class="btn-tm-sub" onclick="abrirModalMovimientoCaja('ingreso', 'efectivo')" style="flex:1;">
                <span>+ Ingreso Efectivo</span>
              </button>
              <button type="button" class="btn-tm-sub" onclick="abrirModalMovimientoCaja('gasto', 'efectivo')" style="flex:1;">
                <span>- Gasto Efectivo</span>
              </button>
              <button type="button" class="btn-tm-urgent" onclick="cerrarCajaPrompt('efectivo')" style="width:100%; margin-top:2px;">
                <span class="material-symbols-outlined" style="font-size:18px;">lock</span>
                <span>🔒 Cerrar Caja Efectivo y Arqueo</span>
              </button>
            `;
          }
        } else {
          if (badgeStatus) {
            badgeStatus.className = 'caja-badge-cerrada';
            badgeStatus.innerText = '🔴 Cerrada';
          }
          if (infoApertura) infoApertura.innerText = cEf.horaCierre ? `Cerrada hoy a las ${cEf.horaCierre}` : 'Caja de efectivo aún no iniciada hoy.';
          if (cajaAccionesBox) {
            cajaAccionesBox.innerHTML = `
              <button type="button" class="btn-tm-primary" onclick="abrirCajaManualPrompt('efectivo')" style="flex:1;">
                <span class="material-symbols-outlined" style="font-size:18px;">lock_open</span>
                <span>Abrir Caja Efectivo de Hoy</span>
              </button>
              <button type="button" class="btn-tm-sub" onclick="abrirModalMovimientoCaja('ingreso', 'efectivo')">
                <span>+ Ingreso Rápido</span>
              </button>
            `;
          }
        }

        renderizarMovimientosLista(cEf.movimientos, 'Efectivo');

      } else if (tabCajaActivo === 'nequi') {
        const cNq = cajaDiaria.nequi;
        if (elTitle) elTitle.innerText = '🟣 Caja Virtual (Nequi / Transferencias)';
        if (lblBase) lblBase.innerText = 'Saldo Inicial Nequi';
        if (lblIng) lblIng.innerText = 'Entradas por Nequi';
        if (lblGas) lblGas.innerText = 'Salidas por Nequi';
        if (lblTot) lblTot.innerText = 'SALDO DISPONIBLE EN NEQUI';

        if (valBase) valBase.innerText = `$${(Number(cNq.montoApertura)||0).toLocaleString('es-CO')}`;
        if (valIng) valIng.innerText = `+$${(Number(cNq.totalIngresos)||0).toLocaleString('es-CO')}`;
        if (valGas) valGas.innerText = `-$${(Number(cNq.totalGastos)||0).toLocaleString('es-CO')}`;
        if (valTot) valTot.innerText = `$${(Number(cNq.saldo)||0).toLocaleString('es-CO')} COP`;

        if (cNq.estado === 'abierta') {
          if (badgeStatus) {
            badgeStatus.className = 'caja-badge-nequi';
            badgeStatus.innerText = '🟣 Abierta';
          }
          if (infoApertura) infoApertura.innerText = `Iniciada hoy a las ${cNq.horaApertura || '08:00 AM'} con saldo inicial de $${(Number(cNq.montoApertura)||0).toLocaleString('es-CO')}`;
          if (cajaAccionesBox) {
            cajaAccionesBox.innerHTML = `
              <button type="button" class="btn-tm-sub" onclick="abrirModalMovimientoCaja('ingreso', 'nequi')" style="flex:1;">
                <span>+ Ingreso Nequi</span>
              </button>
              <button type="button" class="btn-tm-sub" onclick="abrirModalMovimientoCaja('gasto', 'nequi')" style="flex:1;">
                <span>- Gasto Nequi</span>
              </button>
              <button type="button" class="btn-tm-sub" onclick="trasladarEntreCajasPrompt('nequi')" title="Retirar Nequi a efectivo" style="flex:1;">
                <span>🔄 Pasar a Efectivo</span>
              </button>
              <button type="button" class="btn-tm-urgent" onclick="cerrarCajaPrompt('nequi')" style="width:100%; margin-top:2px;">
                <span class="material-symbols-outlined" style="font-size:18px;">lock</span>
                <span>🔒 Cerrar Caja Nequi y Arqueo</span>
              </button>
            `;
          }
        } else {
          if (badgeStatus) {
            badgeStatus.className = 'caja-badge-cerrada';
            badgeStatus.innerText = '🔴 Cerrada';
          }
          if (infoApertura) infoApertura.innerText = cNq.horaCierre ? `Cerrada hoy a las ${cNq.horaCierre}` : 'Caja virtual Nequi aún no iniciada hoy.';
          if (cajaAccionesBox) {
            cajaAccionesBox.innerHTML = `
              <button type="button" class="btn-tm-primary" onclick="abrirCajaManualPrompt('nequi')" style="flex:1; background:#7000FF; border-color:#5B00D1;">
                <span class="material-symbols-outlined" style="font-size:18px;">account_balance_wallet</span>
                <span>Abrir Caja Nequi de Hoy</span>
              </button>
              <button type="button" class="btn-tm-sub" onclick="abrirModalMovimientoCaja('ingreso', 'nequi')">
                <span>+ Ingreso Digital</span>
              </button>
            `;
          }
        }

        renderizarMovimientosLista(cNq.movimientos, 'Nequi');

      } else {
        // CONSOLIDADO GENERAL
        if (elTitle) elTitle.innerText = '📊 Consolidado General del Día';
        const ambasAbiertas = cajaDiaria.efectivo.estado === 'abierta' && cajaDiaria.nequi.estado === 'abierta';
        const algunaAbierta = cajaDiaria.efectivo.estado === 'abierta' || cajaDiaria.nequi.estado === 'abierta';

        if (badgeStatus) {
          if (ambasAbiertas) {
            badgeStatus.className = 'caja-badge-abierta';
            badgeStatus.innerText = '🟢 Ambas Cajas Abiertas';
          } else if (algunaAbierta) {
            badgeStatus.className = 'caja-badge-abierta';
            badgeStatus.innerText = '🟡 1 Caja Abierta / 1 Cerrada';
          } else {
            badgeStatus.className = 'caja-badge-cerrada';
            badgeStatus.innerText = '🔴 Cajas Cerradas';
          }
        }

        const baseTotal = (Number(cajaDiaria.efectivo.montoApertura)||0) + (Number(cajaDiaria.nequi.montoApertura)||0);
        const totalIng = cajaDiaria.totalIngresos || 0;
        const totalGas = cajaDiaria.totalGastos || 0;
        const totalDisponible = (Number(cajaDiaria.efectivo.saldo)||0) + (Number(cajaDiaria.nequi.saldo)||0);

        if (infoApertura) infoApertura.innerText = `Balance consolidado de TM Diseños para ${cajaDiaria.fecha}`;
        if (lblBase) lblBase.innerText = 'Bases Iniciales';
        if (lblIng) lblIng.innerText = 'Ingresos Totales';
        if (lblGas) lblGas.innerText = 'Gastos Totales';
        if (lblTot) lblTot.innerText = 'TOTAL DISPONIBLE EN EL TALLER';

        if (valBase) valBase.innerText = `$${baseTotal.toLocaleString('es-CO')}`;
        if (valIng) valIng.innerText = `+$${totalIng.toLocaleString('es-CO')}`;
        if (valGas) valGas.innerText = `-$${totalGas.toLocaleString('es-CO')}`;
        if (valTot) valTot.innerText = `$${totalDisponible.toLocaleString('es-CO')} COP`;

        if (cajaAccionesBox) {
          cajaAccionesBox.innerHTML = `
            <button type="button" class="btn-tm-urgent" onclick="cerrarAmbasCajasPrompt()" style="flex:1;">
              <span class="material-symbols-outlined" style="font-size:18px;">lock</span>
              <span>🔒 Cierre General de Ambas Cajas (WhatsApp)</span>
            </button>
            <button type="button" class="btn-tm-sub" onclick="enviarArqueoWhatsApp('todo')">
              <span class="material-symbols-outlined" style="font-size:18px;">share</span>
              <span>📲 Reporte Cuadre</span>
            </button>
          `;
        }

        // Combinar todos los movimientos de hoy ordenados por fecha
        const todosMovs = [
          ...cajaDiaria.efectivo.movimientos.map(m => ({ ...m, cajaNombre: 'Efectivo', cajaBadge: '💵' })),
          ...cajaDiaria.nequi.movimientos.map(m => ({ ...m, cajaNombre: 'Nequi', cajaBadge: '🟣' }))
        ].sort((a, b) => new Date(b.fecha) - new Date(a.fecha));

        renderizarMovimientosLista(todosMovs, 'Consolidado');
      }
    }

    function renderizarMovimientosLista(movs, contexto) {
      const listaMov = document.getElementById('listaMovimientosCaja');
      const lblContador = document.getElementById('lblContadorMovimientosCaja');
      const lblTitulo = document.getElementById('lblTituloMovimientosCaja');

      if (lblTitulo) lblTitulo.innerText = `Movimientos de Hoy (${contexto}):`;
      if (lblContador) lblContador.innerText = `${movs.length} registrados`;

      if (!listaMov) return;
      if (!movs || movs.length === 0) {
        listaMov.innerHTML = `<div style="text-align:center; padding:18px; color:var(--text-muted); font-size:12px;">No hay movimientos registrados en ${contexto.toLowerCase()} hoy.</div>`;
        return;
      }

      listaMov.innerHTML = movs.map(m => {
        const isIng = m.tipo === 'ingreso';
        const hora = m.fecha ? new Date(m.fecha).toLocaleTimeString([], { hour:'2-digit', minute:'2-digit' }) : '';
        const badge = m.cajaBadge || (m.caja === 'nequi' || (m.metodo && m.metodo.toLowerCase() !== 'efectivo') ? '🟣' : '💵');
        const cajaNombre = m.cajaNombre || (m.caja === 'nequi' || (m.metodo && m.metodo.toLowerCase() !== 'efectivo') ? 'Nequi' : 'Efectivo');

        return `
          <div style="background:#FFFFFF; border:1px solid var(--border); border-radius:10px; padding:8px 12px; margin-bottom:6px; display:flex; justify-content:space-between; align-items:center;">
            <div>
              <div style="font-weight:700; font-size:12px;">${badge} ${escapeHtml(m.concepto)}</div>
              <div style="font-size:10.5px; color:var(--text-muted);">${escapeHtml(hora)} • <b style="color:var(--text);">${escapeHtml(cajaNombre)}</b> (${escapeHtml(m.metodo || 'Directo')})</div>
            </div>
            <div style="font-weight:800; font-size:13px; color:${isIng ? 'var(--success)' : 'var(--danger)'};">
              ${isIng ? '+' : '-'}$${(Number(m.monto)||0).toLocaleString('es-CO')}
            </div>
          </div>
        `;
      }).join('');
    }

    function abrirModalControlCaja(tab = 'efectivo') {
      cambiarTabCaja(tab);
      document.getElementById('modalControlCaja').style.display = 'flex';
    }

    function cerrarModalControlCaja() {
      document.getElementById('modalControlCaja').style.display = 'none';
    }

    async function abrirCajaManualPrompt(cajaKey) {
      if (!cajaKey) cajaKey = tabCajaActivo === 'nequi' ? 'nequi' : 'efectivo';
      const esEf = cajaKey === 'efectivo';
      const promptTxt = esEf
        ? 'Ingresa el monto de BASE en EFECTIVO con el que abres la caja hoy (COP):'
        : 'Ingresa el SALDO INICIAL o BASE en NEQUI al comenzar el día (COP):';
      const defVal = esEf ? '50000' : '0';

      const resp = prompt(promptTxt, defVal);
      if (resp === null) return;
      const base = Number(resp.replace(/\D/g, '')) || 0;

      const hoyStr = new Date().toISOString().split('T')[0];
      const ahoraHora = new Date().toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });

      cajaDiaria.fecha = hoyStr;
      cajaDiaria[cajaKey].estado = 'abierta';
      cajaDiaria[cajaKey].horaApertura = ahoraHora;
      cajaDiaria[cajaKey].horaCierre = null;
      cajaDiaria[cajaKey].montoApertura = base;
      cajaDiaria[cajaKey].movimientos = [];

      recalcularTotalesCaja();
      actualizarUIStudio();
      await persistirDatosStudio();
      mostrarStudioToast(`🟢 ${esEf ? 'Caja Efectivo' : 'Caja Virtual Nequi'} abierta con base de $${base.toLocaleString('es-CO')}`);
    }

    async function cerrarCajaPrompt(cajaKey) {
      if (!cajaKey) cajaKey = tabCajaActivo === 'nequi' ? 'nequi' : 'efectivo';
      const c = cajaDiaria[cajaKey];
      if (c.estado !== 'abierta') {
        alert('Esta caja ya se encuentra cerrada.');
        return;
      }

      recalcularTotalesCaja();
      const esEf = cajaKey === 'efectivo';
      const nombreCaja = esEf ? 'Caja Principal (Efectivo)' : 'Caja Virtual (Nequi)';
      const ahoraHora = new Date().toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });

      const confirmar = confirm(`¿Estás seguro de cerrar la ${nombreCaja}?\n\nBase: $${(Number(c.montoApertura)||0).toLocaleString('es-CO')}\nEntradas: $${(Number(c.totalIngresos)||0).toLocaleString('es-CO')}\nSalidas: $${(Number(c.totalGastos)||0).toLocaleString('es-CO')}\nSaldo Final: $${(Number(c.saldo)||0).toLocaleString('es-CO')} COP\n\n¿Deseas confirmar el cierre y generar el arqueo para WhatsApp?`);
      if (!confirmar) return;

      c.estado = 'cerrada';
      c.horaCierre = ahoraHora;

      enviarArqueoWhatsApp(cajaKey);

      actualizarUIStudio();
      await persistirDatosStudio();
      mostrarStudioToast(`🔒 ${nombreCaja} cerrada satisfactoriamente`);
    }

    async function cerrarAmbasCajasPrompt() {
      recalcularTotalesCaja();
      const ahoraHora = new Date().toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });

      const totalGeneral = (Number(cajaDiaria.efectivo.saldo)||0) + (Number(cajaDiaria.nequi.saldo)||0);
      const confirmar = confirm(`¿Estás seguro de realizar el CIERRE GENERAL DE LA JORNADA?\n\n💵 Saldo Efectivo: $${(Number(cajaDiaria.efectivo.saldo)||0).toLocaleString('es-CO')}\n🟣 Saldo Nequi: $${(Number(cajaDiaria.nequi.saldo)||0).toLocaleString('es-CO')}\n⭐ TOTAL ESPERADO: $${totalGeneral.toLocaleString('es-CO')} COP\n\nSe cerrarán ambas cajas y se abrirá WhatsApp con el arqueo completo.`);
      if (!confirmar) return;

      cajaDiaria.efectivo.estado = 'cerrada';
      cajaDiaria.efectivo.horaCierre = ahoraHora;
      cajaDiaria.nequi.estado = 'cerrada';
      cajaDiaria.nequi.horaCierre = ahoraHora;

      enviarArqueoWhatsApp('todo');

      actualizarUIStudio();
      await persistirDatosStudio();
      mostrarStudioToast('🔒 Ambas cajas cerradas y arqueo generado');
    }

    async function trasladarEntreCajasPrompt(origen) {
      recalcularTotalesCaja();
      const esEfOrigen = origen === 'efectivo';
      const saldoMax = esEfOrigen ? cajaDiaria.efectivo.saldo : cajaDiaria.nequi.saldo;

      const txt = esEfOrigen
        ? `¿Cuánto dinero en efectivo vas a consignar o pasar a Nequi? (Saldo disponible en Efectivo: $${saldoMax.toLocaleString('es-CO')}):`
        : `¿Cuánto dinero vas a retirar de Nequi para pasar a Caja Efectivo? (Saldo disponible en Nequi: $${saldoMax.toLocaleString('es-CO')}):`;

      const resp = prompt(txt, '20000');
      if (resp === null) return;
      const monto = Number(resp.replace(/\D/g, '')) || 0;

      if (monto <= 0) {
        alert('Por favor ingresa un monto válido.');
        return;
      }

      if (monto > saldoMax) {
        const procede = confirm(`⚠️ El monto ($${monto.toLocaleString('es-CO')}) supera el saldo registrado ($${saldoMax.toLocaleString('es-CO')}). ¿Deseas registrarlo de todas formas?`);
        if (!procede) return;
      }

      const ahoraIso = new Date().toISOString();
      const ahoraHora = new Date().toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });

      // Si la caja de destino está cerrada, auto-abrirla
      const destKey = esEfOrigen ? 'nequi' : 'efectivo';
      if (cajaDiaria[destKey].estado !== 'abierta') {
        cajaDiaria[destKey].estado = 'abierta';
        cajaDiaria[destKey].horaApertura = ahoraHora;
        cajaDiaria[destKey].horaCierre = null;
        cajaDiaria[destKey].montoApertura = 0;
        if (!Array.isArray(cajaDiaria[destKey].movimientos)) cajaDiaria[destKey].movimientos = [];
      }

      if (esEfOrigen) {
        // Salida de efectivo
        cajaDiaria.efectivo.movimientos.unshift({
          id: `caj_${Date.now()}_1`,
          caja: 'efectivo',
          tipo: 'gasto',
          concepto: '🔄 Consignación / Traslado hacia Nequi',
          monto: monto,
          metodo: 'Efectivo',
          fecha: ahoraIso
        });
        // Entrada en Nequi
        cajaDiaria.nequi.movimientos.unshift({
          id: `caj_${Date.now()}_2`,
          caja: 'nequi',
          tipo: 'ingreso',
          concepto: '🔄 Consignación recibida desde Efectivo',
          monto: monto,
          metodo: 'Nequi',
          fecha: ahoraIso
        });
      } else {
        // Salida de Nequi
        cajaDiaria.nequi.movimientos.unshift({
          id: `caj_${Date.now()}_1`,
          caja: 'nequi',
          tipo: 'gasto',
          concepto: '🔄 Retiro de Nequi hacia Efectivo',
          monto: monto,
          metodo: 'Nequi',
          fecha: ahoraIso
        });
        // Entrada en Efectivo
        cajaDiaria.efectivo.movimientos.unshift({
          id: `caj_${Date.now()}_2`,
          caja: 'efectivo',
          tipo: 'ingreso',
          concepto: '🔄 Retiro ingresado a Caja Efectivo',
          monto: monto,
          metodo: 'Efectivo',
          fecha: ahoraIso
        });
      }

      actualizarUIStudio();
      await persistirDatosStudio();
      mostrarStudioToast(`✓ Traslado de $${monto.toLocaleString('es-CO')} registrado exitosamente`);
    }

    function enviarArqueoWhatsApp(filtro) {
      recalcularTotalesCaja();
      const tel = (bizProfile.phone || '').replace(/\D/g, '');
      const full = tel.length === 10 ? '57' + tel : tel;

      const cEf = cajaDiaria.efectivo;
      const cNq = cajaDiaria.nequi;
      const totalGeneral = (Number(cEf.saldo)||0) + (Number(cNq.saldo)||0);
      const totalIng = (Number(cEf.totalIngresos)||0) + (Number(cNq.totalIngresos)||0);
      const totalGas = (Number(cEf.totalGastos)||0) + (Number(cNq.totalGastos)||0);

      const msg = `📊 *ARQUEO Y CUADRE DE CAJAS* 🎨\n` +
                  `*Taller:* ${bizProfile.name}\n` +
                  `📅 *Fecha:* ${cajaDiaria.fecha}\n` +
                  `⏰ *Generado:* ${new Date().toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })}\n\n` +
                  `💵 *1. CAJA PRINCIPAL (EFECTIVO):*\n` +
                  `• Estado: ${cEf.estado === 'abierta' ? '🟢 ABIERTA' : '🔴 CERRADA'}\n` +
                  `• Base Inicial: $${(Number(cEf.montoApertura)||0).toLocaleString('es-CO')} COP\n` +
                  `• Entradas Efectivo: +$${(Number(cEf.totalIngresos)||0).toLocaleString('es-CO')} COP\n` +
                  `• Salidas Efectivo: -$${(Number(cEf.totalGastos)||0).toLocaleString('es-CO')} COP\n` +
                  `👉 *Saldo Final Efectivo:* $${(Number(cEf.saldo)||0).toLocaleString('es-CO')} COP\n\n` +
                  `🟣 *2. CAJA VIRTUAL (NEQUI / DIGITAL):*\n` +
                  `• Estado: ${cNq.estado === 'abierta' ? '🟣 ABIERTA' : '🔴 CERRADA'}\n` +
                  `• Saldo Inicial / Base: $${(Number(cNq.montoApertura)||0).toLocaleString('es-CO')} COP\n` +
                  `• Entradas por Nequi: +$${(Number(cNq.totalIngresos)||0).toLocaleString('es-CO')} COP\n` +
                  `• Salidas por Nequi: -$${(Number(cNq.totalGastos)||0).toLocaleString('es-CO')} COP\n` +
                  `👉 *Saldo Final Nequi:* $${(Number(cNq.saldo)||0).toLocaleString('es-CO')} COP\n\n` +
                  `➖➖➖➖➖➖➖➖➖➖\n` +
                  `⭐ *RESUMEN TOTAL CONSOLIDADO:*\n` +
                  `💰 Total Entradas del Día: $${totalIng.toLocaleString('es-CO')} COP\n` +
                  `💸 Total Salidas del Día: $${totalGas.toLocaleString('es-CO')} COP\n` +
                  `💎 *TOTAL GENERAL DISPONIBLE:* $${totalGeneral.toLocaleString('es-CO')} COP\n\n` +
                  `✅ *Cuadre verificado desde Zentra Studio.*`;

      const url = `https://api.whatsapp.com/send?phone=${full}&text=${encodeURIComponent(msg)}`;
      window.open(url, '_blank');
    }

    function abrirModalMovimientoCaja(tipo, preselectCaja) {
      document.getElementById('movTipoHidden').value = tipo || 'ingreso';
      const lbl = document.getElementById('lblModalMovTitle');
      if (lbl) lbl.innerText = tipo === 'ingreso' ? '💰 Registrar Ingreso de Caja' : '💸 Registrar Salida / Gasto de Caja';

      const selCaja = document.getElementById('movCajaDestinoSel');
      if (selCaja) {
        selCaja.value = preselectCaja || (tabCajaActivo === 'nequi' ? 'nequi' : 'efectivo');
      }

      alCambiarCajaMovimiento();
      document.getElementById('movConceptoInp').value = '';
      document.getElementById('movMontoInp').value = '';
      document.getElementById('modalMovimientoCaja').style.display = 'flex';
    }

    function alCambiarCajaMovimiento() {
      const caja = document.getElementById('movCajaDestinoSel')?.value || 'efectivo';
      const selMedio = document.getElementById('movMedioSel');
      if (selMedio) {
        selMedio.value = caja === 'efectivo' ? 'Efectivo' : 'Nequi';
      }
    }

    function cerrarModalMovimientoCaja() {
      document.getElementById('modalMovimientoCaja').style.display = 'none';
    }

    async function guardarMovimientoCajaManual() {
      const tipo = document.getElementById('movTipoHidden').value;
      const cajaKey = document.getElementById('movCajaDestinoSel').value || 'efectivo';
      const concepto = document.getElementById('movConceptoInp').value.trim();
      const monto = Number(document.getElementById('movMontoInp').value) || 0;
      const metodo = document.getElementById('movMedioSel').value;

      if (!concepto || monto <= 0) {
        alert('Por favor ingresa un concepto y un valor válido.');
        return;
      }

      const hoyStr = new Date().toISOString().split('T')[0];
      const ahoraHora = new Date().toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });

      // Si la caja seleccionada está cerrada y es un ingreso, auto-abrirla
      if (cajaDiaria[cajaKey].estado !== 'abierta' || cajaDiaria.fecha !== hoyStr) {
        cajaDiaria.fecha = hoyStr;
        cajaDiaria[cajaKey].estado = 'abierta';
        cajaDiaria[cajaKey].horaApertura = ahoraHora;
        cajaDiaria[cajaKey].horaCierre = null;
        cajaDiaria[cajaKey].montoApertura = tipo === 'ingreso' ? monto : 0;
        if (!Array.isArray(cajaDiaria[cajaKey].movimientos)) cajaDiaria[cajaKey].movimientos = [];
        mostrarStudioToast(`🟢 ${cajaKey === 'efectivo' ? 'Caja Efectivo' : 'Caja Nequi'} abierta con ingreso de $${monto.toLocaleString('es-CO')}`);
      }

      const mov = {
        id: `caj_${Date.now()}`,
        caja: cajaKey,
        tipo: tipo,
        concepto: concepto,
        monto: monto,
        metodo: metodo,
        fecha: new Date().toISOString()
      };

      if (!Array.isArray(cajaDiaria[cajaKey].movimientos)) cajaDiaria[cajaKey].movimientos = [];
      cajaDiaria[cajaKey].movimientos.unshift(mov);

      // Registrar también en histórico finanzas
      finances.unshift({
        id: `fin_${Date.now()}`,
        type: tipo,
        concept: concepto,
        amount: monto,
        method: metodo,
        caja: cajaKey,
        date: new Date().toISOString()
      });

      cerrarModalMovimientoCaja();
      actualizarUIStudio();
      await persistirDatosStudio();
      mostrarStudioToast(tipo === 'ingreso' ? `✓ Ingreso guardado en ${cajaKey === 'efectivo' ? 'Caja Efectivo' : 'Caja Nequi'}` : `✓ Gasto registrado en ${cajaKey === 'efectivo' ? 'Caja Efectivo' : 'Caja Nequi'}`);
    }

    // ==========================================
    // REGLA: AUTO-APERTURA DE CAJA CON ABONOS (EFECTIVO O NEQUI)
    // ==========================================
    function registrarIngresoAbonoCaja(abono, proyecto, medioPago) {
      if (abono <= 0) return;
      const hoyStr = new Date().toISOString().split('T')[0];
      const ahoraHora = new Date().toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });

      const esEf = (medioPago || '').toLowerCase() === 'efectivo';
      const cajaKey = esEf ? 'efectivo' : 'nequi';

      let seAbrioAuto = false;
      if (cajaDiaria[cajaKey].estado !== 'abierta' || cajaDiaria.fecha !== hoyStr) {
        // AUTO-ABRIR CAJA CORRESPONDIENTE
        cajaDiaria.fecha = hoyStr;
        cajaDiaria[cajaKey].estado = 'abierta';
        cajaDiaria[cajaKey].horaApertura = ahoraHora;
        cajaDiaria[cajaKey].horaCierre = null;
        cajaDiaria[cajaKey].montoApertura = abono;
        cajaDiaria[cajaKey].movimientos = [];
        seAbrioAuto = true;
      }

      const mov = {
        id: `caj_${Date.now()}`,
        caja: cajaKey,
        tipo: 'ingreso',
        concepto: `Abono: ${proyecto.titulo || 'Encargo'} (${proyecto.cliente || 'Cliente'})`,
        monto: abono,
        metodo: medioPago || (esEf ? 'Efectivo' : 'Nequi'),
        fecha: new Date().toISOString(),
        idProyecto: proyecto.id || null
      };

      if (!Array.isArray(cajaDiaria[cajaKey].movimientos)) cajaDiaria[cajaKey].movimientos = [];
      cajaDiaria[cajaKey].movimientos.unshift(mov);

      // Registrar en finances
      finances.unshift({
        id: `fin_${Date.now()}`,
        type: 'ingreso',
        concept: mov.concepto,
        amount: abono,
        method: mov.metodo,
        caja: cajaKey,
        date: new Date().toISOString(),
        idProyecto: proyecto.id || null
      });

      recalcularTotalesCaja();

      if (seAbrioAuto) {
        mostrarStudioToast(`🟢 ${esEf ? 'Caja Efectivo' : 'Caja Virtual Nequi'} abierta automáticamente con abono de $${abono.toLocaleString('es-CO')}`);
      }
    }

    function registrarGastoCompraCaja(gasto, proyecto, medioPago) {
      if (!gasto || gasto.monto <= 0) return;
      const esEf = (medioPago || '').toLowerCase() === 'efectivo';
      const cajaKey = esEf ? 'efectivo' : 'nequi';

      const mov = {
        id: `caj_${Date.now()}`,
        caja: cajaKey,
        tipo: 'gasto',
        concepto: `Compra insumo [${proyecto.titulo}]: ${gasto.concepto}`,
        monto: gasto.monto,
        metodo: medioPago || (esEf ? 'Efectivo' : 'Nequi'),
        fecha: new Date().toISOString(),
        idProyecto: proyecto.id
      };

      if (!Array.isArray(cajaDiaria[cajaKey].movimientos)) cajaDiaria[cajaKey].movimientos = [];
      cajaDiaria[cajaKey].movimientos.unshift(mov);

      finances.unshift({
        id: `fin_${Date.now()}`,
        type: 'gasto',
        concept: mov.concepto,
        amount: gasto.monto,
        method: mov.metodo,
        caja: cajaKey,
        date: new Date().toISOString(),
        idProyecto: proyecto.id
      });

      recalcularTotalesCaja();
    }

    // ==========================================
    // REGLA 1: EL CARRITO DE PEDIDOS (TALLER + PEDIDOS WEB EN VIVO)
    // ==========================================
    function iniciarEscuchadorPedidosWeb() {
      if (!fbDb || !currentBizId) return;
      if (typeof unsubscribeWebOrders === 'function') {
        try { unsubscribeWebOrders(); } catch (_) {}
      }
      try {
        unsubscribeWebOrders = fbDb
          .collection(STUDIO_COLL_CATALOGOS)
          .doc(currentBizId)
          .collection('pedidos')
          .onSnapshot((snap) => {
            const lista = [];
            snap.forEach(doc => {
              const d = doc.data() || {};
              lista.push({ ...d, orderId: d.orderId || doc.id });
            });
            lista.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
            webOrders = lista;
            try {
              localStorage.setItem(`${STUDIO_LS_PREFIX}web_orders_${currentBizId}`, JSON.stringify(webOrders));
            } catch (_) {}
            actualizarUIStudio();
            renderizarPedidosWebStudio();
          }, (err) => {
            console.warn('Escuchador pedidos web Studio:', err);
          });
      } catch (err) {
        console.warn('Init escuchador pedidos web:', err);
      }
    }

    function cambiarTabPedidosCarrito(tab) {
      tabPedidosCarritoActivo = tab;
      const btnT = document.getElementById('btnTabCarritoTaller');
      const btnW = document.getElementById('btnTabCarritoWeb');
      const secT = document.getElementById('secCarritoTaller');
      const secW = document.getElementById('secCarritoWeb');
      if (btnT) btnT.classList.toggle('active', tab === 'taller');
      if (btnW) btnW.classList.toggle('active', tab === 'web');
      if (secT) secT.style.display = tab === 'taller' ? 'block' : 'none';
      if (secW) secW.style.display = tab === 'web' ? 'block' : 'none';
      if (tab === 'web') renderizarPedidosWebStudio();
      else renderizarListaCarrito();
    }

    function abrirModalPedidosCarrito() {
      const webNuevos = webOrders.filter(o => o && o.status !== 'convertido').length;
      cambiarTabPedidosCarrito(webNuevos > 0 ? 'web' : 'taller');
      document.getElementById('modalPedidosCarrito').style.display = 'flex';
    }

    function cerrarModalPedidosCarrito() {
      document.getElementById('modalPedidosCarrito').style.display = 'none';
    }

    function renderizarPedidosWebStudio() {
      const box = document.getElementById('listaPedidosWebStudio');
      if (!box) return;

      if (!webOrders || webOrders.length === 0) {
        box.innerHTML = `
          <div style="text-align:center; padding:28px 14px; background:#FAF5EF; border-radius:14px; border:1px dashed var(--border);">
            <div style="font-size:28px; margin-bottom:4px;">🌐</div>
            <div style="font-size:13px; font-weight:700;">Aún no tienes pedidos desde el catálogo web</div>
            <div style="font-size:11px; color:var(--text-muted); margin-top:4px;">Comparte tu catálogo por WhatsApp y los pedidos de tus clientes aparecerán aquí en vivo.</div>
          </div>
        `;
        return;
      }

      box.innerHTML = webOrders.map(o => {
        const isConv = o.status === 'convertido';
        const cli = o.client || {};
        const itemsTxt = (Array.isArray(o.items) ? o.items : [])
          .map(it => `${Number(it.cant) || 1}x ${escapeHtml(it.name)}`)
          .join(', ');
        const fechaPed = o.createdAt ? new Date(o.createdAt).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' }) : '';
        const safeOid = escapeJsArg(o.orderId);

        return `
          <div class="web-order-card ${isConv ? '' : 'nuevo'}">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
              <div>
                <div style="font-weight:800; font-size:13px; color:var(--text);">
                  #${escapeHtml(o.orderId)} • ${escapeHtml(cli.name || 'Cliente Web')}
                </div>
                <div style="font-size:11px; color:var(--text-muted);">
                  📞 ${escapeHtml(cli.phone || 'Sin teléfono')} • ${escapeHtml(fechaPed)}
                </div>
              </div>
              <span class="status-pill ${isConv ? 'status-entregado' : 'status-anticipo'}">
                ${isConv ? '✅ En Taller' : '🆕 Nuevo'}
              </span>
            </div>

            <div style="font-size:11.5px; color:var(--text); background:#FAF5EF; border-radius:10px; padding:7px 10px;">
              <div><b>Productos:</b> ${itemsTxt || 'Sin detalle'}</div>
              ${cli.desiredDate ? `<div style="margin-top:2px;">📅 <b>Fecha deseada:</b> ${escapeHtml(cli.desiredDate)}</div>` : ''}
              ${cli.personalization ? `<div style="margin-top:2px;">🎨 <b>Personalización:</b> ${escapeHtml(cli.personalization)}</div>` : ''}
              ${cli.notes ? `<div style="margin-top:2px;">📝 <b>Notas:</b> ${escapeHtml(cli.notes)}</div>` : ''}
              <div style="margin-top:4px; display:flex; justify-content:space-between; font-weight:800; color:var(--primary);">
                <span>💳 ${escapeHtml(o.paymentMethod || 'Por definir')}</span>
                <span>Total: $${(Number(o.total) || 0).toLocaleString('es-CO')} COP</span>
              </div>
            </div>

            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              ${!isConv ? `
                <button type="button" class="btn-tm-primary" style="flex:1.4; padding:8px 10px; font-size:11.5px;" onclick="convertirPedidoWebAProyecto('${safeOid}')">
                  <span>✨ Convertir en Proyecto</span>
                </button>
              ` : ''}
              ${cli.phone ? `
                <button type="button" class="btn-tm-sub" style="flex:1; padding:8px 10px; font-size:11.5px; justify-content:center;" onclick="abrirWhatsAppCliente('${escapeJsArg(cli.phone)}', '${escapeJsArg(cli.name || 'Cliente')}', 'tu pedido #${safeOid}')">
                  <span>💬 WhatsApp</span>
                </button>
              ` : ''}
            </div>
          </div>
        `;
      }).join('');
    }

    async function convertirPedidoWebAProyecto(orderId) {
      const o = webOrders.find(x => String(x.orderId) === String(orderId));
      if (!o) return;
      const cli = o.client || {};
      const itemsArr = Array.isArray(o.items) ? o.items : [];
      const titulo = itemsArr.length === 1
        ? itemsArr[0].name
        : (itemsArr.length > 1 ? `${itemsArr[0].name} (+${itemsArr.length - 1})` : `Pedido Web #${o.orderId}`);

      const detallesParts = [];
      if (cli.personalization) detallesParts.push(`Personalización: ${cli.personalization}`);
      if (cli.address) detallesParts.push(`Entrega: ${cli.address}${cli.neighborhood ? ' - ' + cli.neighborhood : ''}`);
      if (cli.notes) detallesParts.push(`Notas: ${cli.notes}`);

      const totalVal = Number(o.total) || 0;
      const newProj = {
        id: `proj_web_${Date.now()}`,
        cliente: cli.name || 'Cliente Web',
        telefono: cli.phone || '',
        titulo: titulo,
        detalles: detallesParts.join(' | '),
        valorTotal: totalVal,
        anticipo: 0,
        saldo: totalVal,
        medioPago: o.paymentMethod || 'Nequi',
        fechaEntrega: cli.desiredDate || '',
        status: 'cotizado',
        items: itemsArr.map(it => ({
          id: it.id || `it_${Date.now()}`,
          name: it.name || 'Creación',
          cant: Number(it.cant) || 1,
          price: Number(it.price) || 0
        })),
        compras: [],
        abonos: [],
        sourceWebOrderId: o.orderId,
        createdAt: new Date().toISOString()
      };

      projects.unshift(newProj);

      // Registrar cliente si no existe aún en el directorio
      if (cli.name && !clients.some(c => (c.phone && cli.phone && c.phone === cli.phone) || c.name.toLowerCase() === cli.name.toLowerCase())) {
        clients.unshift({
          id: `cli_${Date.now()}`,
          name: cli.name,
          phone: cli.phone || '',
          address: [cli.address, cli.neighborhood].filter(Boolean).join(', '),
          notes: cli.personalization || '',
          createdAt: new Date().toISOString()
        });
      }

      // Marcar el pedido web como convertido en local y en Firestore
      o.status = 'convertido';
      o.convertedProjectId = newProj.id;
      if (fbDb && currentBizId) {
        fbDb.collection(STUDIO_COLL_CATALOGOS)
          .doc(currentBizId)
          .collection('pedidos')
          .doc(String(o.orderId))
          .set({ status: 'convertido', convertedProjectId: newProj.id }, { merge: true })
          .catch(err => console.warn('Error actualizando pedido web:', err));
      }

      actualizarUIStudio();
      renderizarPedidosWebStudio();
      await persistirDatosStudio();
      mostrarStudioToast(`✨ Pedido #${o.orderId} convertido en Proyecto`);
      cerrarModalPedidosCarrito();
      abrirFichaProyecto(newProj.id);
    }

    function renderizarListaCarrito() {
      const contenedor = document.getElementById('listaPedidosCarrito');
      if (!contenedor) return;

      const q = (document.getElementById('inpFiltroCarrito')?.value || '').toLowerCase().trim();
      const filtro = document.getElementById('selFiltroEstadoCarrito')?.value || 'activos';

      const hoy = new Date();
      hoy.setHours(0,0,0,0);
      const tresDias = new Date(hoy);
      tresDias.setDate(tresDias.getDate() + 3);
      tresDias.setHours(23,59,59,999);

      let lista = projects.filter(p => {
        const matchQ = !q || 
                       (p.cliente && p.cliente.toLowerCase().includes(q)) || 
                       (p.titulo && p.titulo.toLowerCase().includes(q)) ||
                       (p.detalles && p.detalles.toLowerCase().includes(q));

        let matchEstado = true;
        if (filtro === 'activos') {
          matchEstado = p.status !== 'entregado';
        } else if (filtro === 'pronto_vencer') {
          matchEstado = p.status !== 'entregado' && p.fechaEntrega && (new Date(p.fechaEntrega) <= tresDias);
        } else if (filtro !== 'todos') {
          matchEstado = p.status === filtro;
        }

        return matchQ && matchEstado;
      });

      if (lista.length === 0) {
        contenedor.innerHTML = `
          <div style="text-align:center; padding:30px 15px; background:#FAF5EF; border:1px dashed var(--border); border-radius:14px;">
            <div style="font-size:30px; margin-bottom:6px;">🛒</div>
            <div style="font-size:13px; font-weight:700;">No hay pedidos en esta selección</div>
            <div style="font-size:11px; color:var(--text-muted); margin-top:2px;">Toca "+ Nuevo Encargo" para registrar pedidos de tus clientes.</div>
          </div>
        `;
        return;
      }

      contenedor.innerHTML = lista.map(p => {
        const total = Number(p.valorTotal) || 0;
        const abono = Number(p.anticipo) || 0;
        const saldo = Number(p.saldo) || 0;

        let badgeClass = 'status-anticipo';
        let statusLabel = '🟡 Con Anticipo';
        if (p.status === 'cotizado') { badgeClass = 'status-cotizado'; statusLabel = '📝 Cotizado'; }
        if (p.status === 'en_diseno') { badgeClass = 'status-diseno'; statusLabel = '🎨 En Diseño'; }
        if (p.status === 'en_produccion') { badgeClass = 'status-produccion'; statusLabel = '✂️ En Fabricación'; }
        if (p.status === 'listo_entrega') { badgeClass = 'status-listo'; statusLabel = '📦 Listo Entrega'; }
        if (p.status === 'despachado') { badgeClass = 'status-diseno'; statusLabel = '🛵 Despachado'; }
        if (p.status === 'entregado') { badgeClass = 'status-entregado'; statusLabel = '✅ Entregado'; }

        // Deadline
        let fechaTxt = 'Sin fecha';
        if (p.fechaEntrega) {
          const parts = p.fechaEntrega.split('-');
          if (parts.length === 3) fechaTxt = `${parts[2]}/${parts[1]}/${parts[0]}`;
        }

        return `
          <div class="cart-order-card" onclick="cerrarModalPedidosCarrito(); abrirFichaProyecto('${escapeJsArg(p.id)}');" title="Toca para gestionar este pedido completo">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
              <div>
                <div style="font-weight:800; font-size:13.5px; color:var(--text);">${escapeHtml(p.titulo || 'Encargo')}</div>
                <div style="font-size:11.5px; color:var(--text-muted); margin-top:1px;">👤 <b>${escapeHtml(p.cliente || 'Cliente')}</b> • 📞 ${escapeHtml(p.telefono || 'Sin celular')}</div>
              </div>
              <span class="status-pill ${badgeClass}">${statusLabel}</span>
            </div>

            <div style="display:flex; justify-content:space-between; align-items:center; background:#FAF5EF; border-radius:10px; padding:6px 10px; font-size:11.5px; margin-top:4px;">
              <div>Total: <b>$${total.toLocaleString('es-CO')}</b></div>
              <div>Abono: <b style="color:var(--success);">$${abono.toLocaleString('es-CO')}</b></div>
              <div>Saldo: <b style="color:${saldo > 0 ? 'var(--warning)' : 'var(--text-muted)'};">$${saldo.toLocaleString('es-CO')}</b></div>
            </div>

            <div style="display:flex; justify-content:space-between; align-items:center; font-size:11px; color:var(--text-muted); margin-top:2px;">
              <span>📅 Entrega: <b>${fechaTxt}</b></span>
              <span style="color:var(--primary); font-weight:700;">⚙️ Toca para gestionar ➔</span>
            </div>
          </div>
        `;
      }).join('');
    }

    // ==========================================
    // FICHA INTEGRAL DE PROYECTO / PEDIDO
    // ==========================================
    function abrirFichaProyecto(id) {
      const p = projects.find(x => x.id === id);
      if (!p) return;

      fichaProyectoActivo = id;

      // Header ficha + acceso directo a WhatsApp del cliente
      document.getElementById('lblFichaTitulo').innerText = p.titulo || 'Encargo';
      document.getElementById('lblFichaClienteSub').innerText = `👤 ${p.cliente || 'Cliente'}`;
      const btnWa = document.getElementById('btnFichaWhatsappHeader');
      const lblWaTel = document.getElementById('lblFichaWhatsappTel');
      if (btnWa && lblWaTel) {
        if (p.telefono && p.telefono.trim()) {
          lblWaTel.innerText = p.telefono.trim();
          btnWa.style.display = 'inline-flex';
        } else {
          btnWa.style.display = 'none';
        }
      }

      // Tab 1: Detalles
      document.getElementById('fichaProjIdHidden').value = p.id;
      document.getElementById('fichaClienteInp').value = p.cliente || '';
      document.getElementById('fichaTelefonoInp').value = p.telefono || '';
      document.getElementById('fichaTituloInp').value = p.titulo || '';
      document.getElementById('fichaDetallesInp').value = p.detalles || '';
      document.getElementById('fichaValorTotalInp').value = p.valorTotal || 0;
      document.getElementById('fichaFechaEntregaInp').value = p.fechaEntrega || '';
      document.getElementById('fichaEstadoSel').value = p.status || 'anticipo_recibido';

      // Items incluidos
      if (!Array.isArray(p.items)) p.items = [];
      renderizarItemsFicha();

      // Tab 2: Compras e Insumos
      if (!Array.isArray(p.compras)) p.compras = [];
      renderizarComprasFicha();

      // Tab 3: Abonos
      if (!Array.isArray(p.abonos)) {
        p.abonos = [];
        if (p.anticipo > 0) {
          p.abonos.push({
            id: `ab_init_${p.id}`,
            monto: p.anticipo,
            metodo: p.medioPago || 'Nequi',
            fecha: p.createdAt || new Date().toISOString()
          });
        }
      }
      renderizarAbonosFicha();

      // Tab 4: Despacho
      const desp = p.despacho || {};
      document.getElementById('despMensajeroInp').value = desp.mensajero || '';
      document.getElementById('despTelefonoInp').value = desp.telefono || '';
      document.getElementById('despGuiaInp').value = desp.guia || '';
      document.getElementById('despDireccionInp').value = desp.direccion || '';
      document.getElementById('despNotasInp').value = desp.notas || '';

      const badgeDesp = document.getElementById('badgeEstadoDespacho');
      if (badgeDesp) {
        badgeDesp.innerText = p.status === 'despachado' ? '🛵 Despachado' : 'Pendiente Despacho';
      }

      actualizarBadgesFicha(p);
      cambiarTabFicha('detalles');
      document.getElementById('modalFichaProyecto').style.display = 'flex';
    }

    function actualizarBadgesFicha(p) {
      if (!p) p = projects.find(x => x.id === fichaProyectoActivo);
      if (!p) return;
      const bIns = document.getElementById('badgeTabInsumos');
      const bAbo = document.getElementById('badgeTabAbonos');
      const bEnv = document.getElementById('badgeTabEnvio');

      const nIns = Array.isArray(p.compras) ? p.compras.length : 0;
      const nAbo = Array.isArray(p.abonos) ? p.abonos.length : 0;
      const despachado = p.status === 'despachado' || p.status === 'entregado';

      if (bIns) {
        bIns.innerText = nIns;
        bIns.style.display = nIns > 0 ? 'inline-flex' : 'none';
      }
      if (bAbo) {
        bAbo.innerText = nAbo;
        bAbo.style.display = nAbo > 0 ? 'inline-flex' : 'none';
      }
      if (bEnv) {
        bEnv.innerText = despachado ? '✓' : '';
        bEnv.style.display = despachado ? 'inline-flex' : 'none';
      }
    }

    function abrirWhatsAppDesdeFicha() {
      const p = projects.find(x => x.id === fichaProyectoActivo);
      if (!p || !p.telefono) {
        mostrarStudioToast('⚠️ Este cliente no tiene teléfono registrado');
        return;
      }
      abrirWhatsAppCliente(p.telefono, p.cliente || 'Cliente', p.titulo || 'tu proyecto');
    }

    function cerrarFichaProyecto() {
      document.getElementById('modalFichaProyecto').style.display = 'none';
      fichaProyectoActivo = null;
    }

    function cambiarTabFicha(tab) {
      ['detalles', 'compras', 'abonos', 'despacho'].forEach(t => {
        const btn = document.getElementById(`btnTabFicha${t.charAt(0).toUpperCase() + t.slice(1)}`);
        const sec = document.getElementById(`tabContentFicha${t.charAt(0).toUpperCase() + t.slice(1)}`);
        if (btn) btn.classList.toggle('active', t === tab);
        if (sec) sec.style.display = (t === tab) ? 'block' : 'none';
      });
      const body = document.getElementById('fichaScrollBody');
      if (body) body.scrollTop = 0;
    }

    function renderizarItemsFicha() {
      const p = projects.find(x => x.id === fichaProyectoActivo);
      const list = document.getElementById('listaItemsProyectoFicha');
      if (!p || !list) return;

      if (!p.items || p.items.length === 0) {
        list.innerHTML = '<div style="text-align:center; padding:10px; color:var(--text-muted); font-size:11.5px;">No hay ítems específicos agregados. Toca "+ Agregar del Catálogo".</div>';
        return;
      }

      list.innerHTML = p.items.map((it, idx) => `
        <div class="ficha-item-row">
          <div>
            <div style="font-weight:700;">${escapeHtml(it.name)}</div>
            <div style="font-size:10px; color:var(--text-muted);">Cant: ${Number(it.cant) || 1} • $${(Number(it.price)||0).toLocaleString('es-CO')} c/u</div>
          </div>
          <div style="display:flex; align-items:center; gap:8px;">
            <span style="font-weight:800; color:var(--primary);">$${((Number(it.price)||0) * (Number(it.cant)||1)).toLocaleString('es-CO')}</span>
            <button type="button" onclick="eliminarItemFicha(${idx})" style="background:none; border:none; color:var(--danger); cursor:pointer;">✕</button>
          </div>
        </div>
      `).join('');
    }

    function agregarItemDesdeCatalogoAFicha() {
      if (catalog.length === 0) {
        alert('Tu catálogo está vacío. Agrega ítems en la pestaña "Catálogo de Creaciones".');
        return;
      }

      const p = projects.find(x => x.id === fichaProyectoActivo);
      if (!p) return;

      const opciones = catalog.map((c, i) => `${i + 1}. ${c.name} - $${(Number(c.price)||0).toLocaleString('es-CO')}`).join('\n');
      const eleccion = prompt(`Selecciona el número del producto a incluir en el encargo:\n\n${opciones}`);
      if (!eleccion) return;

      const num = parseInt(eleccion) - 1;
      if (isNaN(num) || num < 0 || num >= catalog.length) {
        alert('Opción no válida.');
        return;
      }

      const prod = catalog[num];
      const cantStr = prompt(`Cantidad de "${prod.name}":`, '1');
      const cant = parseInt(cantStr) || 1;

      if (!Array.isArray(p.items)) p.items = [];
      p.items.push({
        id: prod.id,
        name: prod.name,
        price: prod.price,
        cant: cant
      });

      // Recalcular valor total si el usuario lo desea
      const sumaItems = p.items.reduce((s, it) => s + ((Number(it.price)||0) * (it.cant||1)), 0);
      document.getElementById('fichaValorTotalInp').value = sumaItems;
      p.valorTotal = sumaItems;
      p.saldo = Math.max(0, p.valorTotal - (p.anticipo || 0));

      renderizarItemsFicha();
      actualizarCalculosFicha();
    }

    function eliminarItemFicha(idx) {
      const p = projects.find(x => x.id === fichaProyectoActivo);
      if (!p || !p.items) return;
      p.items.splice(idx, 1);
      renderizarItemsFicha();
    }

    function actualizarCalculosFicha() {
      const p = projects.find(x => x.id === fichaProyectoActivo);
      if (!p) return;

      const nuevoTotal = Number(document.getElementById('fichaValorTotalInp').value) || 0;
      p.valorTotal = nuevoTotal;
      p.saldo = Math.max(0, p.valorTotal - (p.anticipo || 0));

      renderizarComprasFicha();
      renderizarAbonosFicha();
    }

    function alCambiarEstadoFicha(nuevoEstado) {
      const p = projects.find(x => x.id === fichaProyectoActivo);
      if (!p) return;
      p.status = nuevoEstado;
      const badgeDesp = document.getElementById('badgeEstadoDespacho');
      if (badgeDesp) {
        badgeDesp.innerText = nuevoEstado === 'despachado' ? '🛵 Despachado' : 'Pendiente Despacho';
      }
    }

    async function guardarEdicionFicha() {
      const p = projects.find(x => x.id === fichaProyectoActivo);
      if (!p) return;

      p.cliente = document.getElementById('fichaClienteInp').value.trim();
      p.telefono = document.getElementById('fichaTelefonoInp').value.trim();
      p.titulo = document.getElementById('fichaTituloInp').value.trim();
      p.detalles = document.getElementById('fichaDetallesInp').value.trim();
      p.valorTotal = Number(document.getElementById('fichaValorTotalInp').value) || 0;
      p.fechaEntrega = document.getElementById('fichaFechaEntregaInp').value;
      p.status = document.getElementById('fichaEstadoSel').value;
      p.saldo = Math.max(0, p.valorTotal - (p.anticipo || 0));
      p.updatedAt = new Date().toISOString();

      document.getElementById('lblFichaTitulo').innerText = p.titulo;
      document.getElementById('lblFichaClienteSub').innerText = `👤 ${p.cliente} • 📞 ${p.telefono}`;

      actualizarUIStudio();
      await persistirDatosStudio();
      mostrarStudioToast('✓ Encargo actualizado exitosamente');
    }

    // TAB 2: COMPRAS & UTILIDAD DEL PROYECTO
    function renderizarComprasFicha() {
      const p = projects.find(x => x.id === fichaProyectoActivo);
      if (!p) return;

      const totalCobrado = Number(p.anticipo) || 0;
      const totalCompras = (p.compras || []).reduce((s, c) => s + (Number(c.monto) || 0), 0);
      const utilidad = totalCobrado - totalCompras;
      const margen = totalCobrado > 0 ? Math.round((utilidad / totalCobrado) * 100) : 0;

      const elUtil = document.getElementById('lblFichaUtilidad');
      if (elUtil) {
        elUtil.innerText = `$${utilidad.toLocaleString('es-CO')} COP`;
        elUtil.style.color = utilidad >= 0 ? '#047857' : '#B91C1C';
      }
      const elFormula = document.getElementById('lblFichaFormulaUtilidad');
      if (elFormula) {
        elFormula.innerText = `Cobrado (Abonos): $${totalCobrado.toLocaleString('es-CO')} • Compras: $${totalCompras.toLocaleString('es-CO')}`;
      }
      const elMargen = document.getElementById('lblFichaMargen');
      if (elMargen) {
        elMargen.innerText = `${margen}%`;
        elMargen.style.color = utilidad >= 0 ? '#047857' : '#B91C1C';
      }

      const list = document.getElementById('listaComprasProyectoFicha');
      if (!list) return;

      if (!p.compras || p.compras.length === 0) {
        list.innerHTML = '<div style="text-align:center; padding:12px; color:var(--text-muted); font-size:11.5px;">No has registrado compras para este proyecto.</div>';
        return;
      }

      list.innerHTML = p.compras.map((c, idx) => `
        <div class="ficha-item-row">
          <div>
            <div style="font-weight:700;">${escapeHtml(c.concepto)}</div>
            <div style="font-size:10px; color:var(--text-muted);">${c.fecha ? escapeHtml(new Date(c.fecha).toLocaleDateString()) : ''} • ${escapeHtml(c.medio || 'Efectivo')}</div>
          </div>
          <div style="display:flex; align-items:center; gap:8px;">
            <span style="font-weight:800; color:var(--danger);">-$${(Number(c.monto)||0).toLocaleString('es-CO')}</span>
            <button type="button" onclick="eliminarCompraFicha(${idx})" style="background:none; border:none; color:var(--danger); cursor:pointer;">✕</button>
          </div>
        </div>
      `).join('');
    }

    async function agregarCompraFichaProyecto() {
      const p = projects.find(x => x.id === fichaProyectoActivo);
      if (!p) return;

      const concepto = document.getElementById('inpFichaCompraConcepto').value.trim();
      const monto = Number(document.getElementById('inpFichaCompraMonto').value) || 0;
      const medio = document.getElementById('selFichaCompraMedio').value;

      if (!concepto || monto <= 0) {
        mostrarStudioToast('⚠️ Ingresa el concepto y valor del insumo');
        return;
      }

      const gastoItem = {
        id: `comp_${Date.now()}`,
        concepto,
        monto,
        medio,
        fecha: new Date().toISOString()
      };

      if (!Array.isArray(p.compras)) p.compras = [];
      p.compras.unshift(gastoItem);

      // Auto-registrar salida de dinero en Caja Diaria y Finanzas
      registrarGastoCompraCaja(gastoItem, p, medio);

      document.getElementById('inpFichaCompraConcepto').value = '';
      document.getElementById('inpFichaCompraMonto').value = '';

      renderizarComprasFicha();
      actualizarBadgesFicha(p);
      actualizarUIStudio();
      await persistirDatosStudio();
      mostrarStudioToast('✓ Insumo cargado al encargo y registrado en Caja');
    }

    async function eliminarCompraFicha(idx) {
      const p = projects.find(x => x.id === fichaProyectoActivo);
      if (!p || !p.compras) return;
      p.compras.splice(idx, 1);
      renderizarComprasFicha();
      actualizarBadgesFicha(p);
      actualizarUIStudio();
      await persistirDatosStudio();
    }

    // TAB 3: ABONOS & HISTORIAL
    function renderizarAbonosFicha() {
      const p = projects.find(x => x.id === fichaProyectoActivo);
      if (!p) return;

      const total = Number(p.valorTotal) || 0;
      const abonosTotal = (p.abonos || []).reduce((s, a) => s + (Number(a.monto) || 0), 0);
      p.anticipo = abonosTotal;
      p.saldo = Math.max(0, total - abonosTotal);

      const elTot = document.getElementById('lblFichaTotalAbonos');
      if (elTot) elTot.innerText = `$${total.toLocaleString('es-CO')}`;
      const elAbon = document.getElementById('lblFichaAbonado');
      if (elAbon) elAbon.innerText = `$${abonosTotal.toLocaleString('es-CO')}`;
      const elSal = document.getElementById('lblFichaSaldo');
      if (elSal) elSal.innerText = `$${p.saldo.toLocaleString('es-CO')}`;
      actualizarBadgesFicha(p);

      const list = document.getElementById('listaAbonosProyectoFicha');
      if (!list) return;

      if (!p.abonos || p.abonos.length === 0) {
        list.innerHTML = '<div style="text-align:center; padding:12px; color:var(--text-muted); font-size:11.5px;">No hay abonos registrados para este proyecto.</div>';
        return;
      }

      list.innerHTML = p.abonos.map(a => `
        <div class="ficha-item-row">
          <div>
            <div style="font-weight:700;">${escapeHtml(a.metodo || 'Abono')}</div>
            <div style="font-size:10px; color:var(--text-muted);">${a.fecha ? escapeHtml(new Date(a.fecha).toLocaleString([], { dateStyle:'short', timeStyle:'short' })) : ''}</div>
          </div>
          <span style="font-weight:800; color:var(--success);">+$${(Number(a.monto)||0).toLocaleString('es-CO')}</span>
        </div>
      `).join('');
    }

    async function registrarNuevoAbonoFicha() {
      const p = projects.find(x => x.id === fichaProyectoActivo);
      if (!p) return;

      const monto = Number(document.getElementById('inpFichaAbonoMonto').value) || 0;
      const medio = document.getElementById('selFichaAbonoMedio').value;

      if (monto <= 0) {
        mostrarStudioToast('⚠️ Ingresa un monto de abono válido');
        return;
      }

      const abonoItem = {
        id: `ab_${Date.now()}`,
        monto,
        metodo: medio,
        fecha: new Date().toISOString()
      };

      if (!Array.isArray(p.abonos)) p.abonos = [];
      p.abonos.unshift(abonoItem);

      // Auto-abrir caja si está cerrada y registrar movimiento
      registrarIngresoAbonoCaja(monto, p, medio);

      document.getElementById('inpFichaAbonoMonto').value = '';

      renderizarAbonosFicha();
      renderizarComprasFicha();
      actualizarUIStudio();
      await persistirDatosStudio();
      mostrarStudioToast(`✓ Abono de $${monto.toLocaleString('es-CO')} registrado exitosamente`);
    }

    function enviarReciboWhatsAppFicha() {
      if (!fichaProyectoActivo) return;
      enviarReciboWhatsApp(fichaProyectoActivo);
    }

    function enviarCotizacionWhatsAppFicha() {
      const p = projects.find(x => x.id === fichaProyectoActivo);
      if (!p || !p.telefono) {
        alert('Este encargo no tiene un número celular registrado.');
        return;
      }

      const total = Number(p.valorTotal) || 0;
      const abono = Number(p.anticipo) || 0;
      const saldo = Number(p.saldo) || 0;

      // Cuentas de banco
      let cuentasTxt = '';
      if (bizProfile.nequi) cuentasTxt += `🟣 *Nequi:* ${bizProfile.nequi}\n`;
      if (bizProfile.daviplata) cuentasTxt += `🟡 *Daviplata:* ${bizProfile.daviplata}\n`;
      if (bizProfile.bancolombia) cuentasTxt += `🔵 *Bancolombia:* ${bizProfile.bancolombia}\n`;
      if (bizProfile.brebe) cuentasTxt += `🟢 *Bre-B:* ${bizProfile.brebe}\n`;

      const msg = `¡Hola *${p.cliente}*! 👋✨\n\n` +
                  `Te presentamos la propuesta de diseño y cotización de *${bizProfile.name}*:\n\n` +
                  `🎨 *Proyecto:* ${p.titulo}\n` +
                  (p.detalles ? `📝 *Detalles de Elaboración:* ${p.detalles}\n` : '') +
                  `📅 *Fecha Prometida de Entrega:* ${p.fechaEntrega || 'A coordinar'}\n\n` +
                  `💰 *Valor Total de la Creación:* $${total.toLocaleString('es-CO')} COP\n` +
                  `🟢 *Anticipo Mínimo Requerido (50%):* $${Math.round(total * 0.5).toLocaleString('es-CO')} COP\n` +
                  (abono > 0 ? `✓ *Anticipo Abonado:* $${abono.toLocaleString('es-CO')} COP\n` : '') +
                  (saldo > 0 ? `⏳ *Saldo al Despacho/Entrega:* $${saldo.toLocaleString('es-CO')} COP\n\n` : '\n') +
                  (cuentasTxt ? `💳 *Cuentas disponibles para anticipos:*\n${cuentasTxt}\n` : '') +
                  `¡Quedamos atentos a tu confirmación para reservar el cupo en el taller! ✂️🎨`;

      const clean = p.telefono.replace(/\D/g, '');
      const full = clean.length === 10 ? '57' + clean : clean;
      const url = `https://api.whatsapp.com/send?phone=${full}&text=${encodeURIComponent(msg)}`;
      window.open(url, '_blank');
    }

    // TAB 4: DESPACHO Y MENSAJERÍA (REGLA 1)
    async function guardarDatosDespachoSolo() {
      const p = projects.find(x => x.id === fichaProyectoActivo);
      if (!p) return;

      const mensajero = document.getElementById('despMensajeroInp').value.trim();
      const telefono = document.getElementById('despTelefonoInp').value.trim();
      const guia = document.getElementById('despGuiaInp').value.trim();
      const direccion = document.getElementById('despDireccionInp').value.trim();
      const notas = document.getElementById('despNotasInp').value.trim();

      p.despacho = { mensajero, telefono, guia, direccion, notas, updatedAt: new Date().toISOString() };
      actualizarUIStudio();
      await persistirDatosStudio();
      mostrarStudioToast('✓ Datos del mensajero guardados');
    }

    async function guardarYEnviarDespachoWhatsApp() {
      const p = projects.find(x => x.id === fichaProyectoActivo);
      if (!p) return;

      const mensajero = document.getElementById('despMensajeroInp').value.trim();
      const telefonoMensajero = document.getElementById('despTelefonoInp').value.trim();
      const guia = document.getElementById('despGuiaInp').value.trim();
      const direccion = document.getElementById('despDireccionInp').value.trim();
      const notas = document.getElementById('despNotasInp').value.trim();

      if (!mensajero) {
        alert('Por favor ingresa el nombre del mensajero o la empresa de envíos.');
        return;
      }

      p.despacho = { mensajero, telefono: telefonoMensajero, guia, direccion, notas, fechaDespacho: new Date().toISOString() };
      p.status = 'despachado';
      p.updatedAt = new Date().toISOString();

      const saldo = Number(p.saldo) || 0;

      // Mensaje de despacho formateado para el cliente
      const msg = `¡Hola *${p.cliente}*! 📦✨\n\n` +
                  `¡Tu pedido ya salió de nuestro taller y *VA EN CAMINO*! 🛵💨\n\n` +
                  `🎨 *Encargo:* ${p.titulo}\n` +
                  `🛵 *Mensajero / Transportadora:* ${mensajero}\n` +
                  (telefonoMensajero ? `📞 *Contacto Mensajero:* ${telefonoMensajero}\n` : '') +
                  (guia ? `🔖 *Número de Guía / Envío:* ${guia}\n` : '') +
                  (direccion ? `📍 *Destino de Entrega:* ${direccion}\n` : '') +
                  (saldo > 0 ? `💰 *Saldo Pendiente a Contraentrega:* $${saldo.toLocaleString('es-CO')} COP\n` : `✅ *Estado de Pago:* Pedido 100% Pagado\n`) +
                  (notas ? `📝 *Nota:* ${notas}\n\n` : '\n') +
                  `¡Muchas gracias por confiar en el taller de *${bizProfile.name}*! Esperamos que disfrutes mucho de tu creación. 💖`;

      if (p.telefono) {
        const clean = p.telefono.replace(/\D/g, '');
        const full = clean.length === 10 ? '57' + clean : clean;
        const url = `https://api.whatsapp.com/send?phone=${full}&text=${encodeURIComponent(msg)}`;
        window.open(url, '_blank');
      } else {
        alert('Datos de despacho guardados. El cliente no tiene teléfono para enviar WhatsApp.');
      }

      actualizarUIStudio();
      await persistirDatosStudio();
      mostrarStudioToast('🛵 Pedido marcado como despachado y notificado');
    }

    // ==========================================
    // REGLA 3: CLIENTES (CONTACTOS EN MÓVIL, CREAR EN PC)
    // ==========================================
    function renderizarClientes() {
      const grid = document.getElementById('gridClientesStudio');
      if (!grid) return;

      const q = (document.getElementById('inpBuscarClientes')?.value || '').toLowerCase().trim();

      // Recopilar clientes únicos combinando proyectos y directorio
      const clientMap = new Map();

      // 1. Clientes registrados explícitamente
      if (Array.isArray(clients)) {
        clients.forEach(c => {
          if (c && c.name) {
            const key = c.name.toLowerCase().trim();
            clientMap.set(key, {
              id: c.id,
              name: c.name,
              phone: c.phone || '',
              address: c.address || '',
              notes: c.notes || '',
              count: 0
            });
          }
        });
      }

      // 2. Extraer de los proyectos
      projects.forEach(p => {
        if (p.cliente) {
          const key = p.cliente.toLowerCase().trim();
          if (!clientMap.has(key)) {
            clientMap.set(key, {
              name: p.cliente,
              phone: p.telefono || '',
              address: (p.despacho && p.despacho.direccion) || '',
              notes: '',
              count: 1
            });
          } else {
            clientMap.get(key).count++;
            if (!clientMap.get(key).phone && p.telefono) clientMap.get(key).phone = p.telefono;
          }
        }
      });

      let list = Array.from(clientMap.values());
      if (q) {
        list = list.filter(c => (c.name && c.name.toLowerCase().includes(q)) || (c.phone && c.phone.includes(q)));
      }

      if (list.length === 0) {
        grid.innerHTML = '<div style="grid-column:1/-1; text-align:center; padding:30px; color:var(--text-muted); font-size:12px;">No se encontraron clientes en el directorio.</div>';
        return;
      }

      grid.innerHTML = list.map(c => `
        <div class="project-card">
          <div style="display:flex; justify-content:space-between; align-items:flex-start;">
            <div>
              <div style="font-weight:800; font-size:14px; color:var(--text);">${escapeHtml(c.name)}</div>
              <div style="font-size:11.5px; color:var(--text-muted); margin-top:2px;">📞 ${escapeHtml(c.phone || 'Sin WhatsApp')}</div>
              ${c.address ? `<div style="font-size:11px; color:var(--text-muted); margin-top:2px;">📍 ${escapeHtml(c.address)}</div>` : ''}
              ${c.notes ? `<div style="font-size:11px; color:#8D7768; background:#FAF5EF; padding:3px 6px; border-radius:6px; margin-top:4px;">${escapeHtml(c.notes)}</div>` : ''}
              <div style="font-size:11px; color:var(--primary); font-weight:700; margin-top:5px;">${Number(c.count) || 0} encargo(s) realizados</div>
            </div>
            <div style="display:flex; flex-direction:column; gap:6px;">
              ${c.phone ? `<button type="button" class="btn-card-action" onclick="abrirWhatsAppCliente('${escapeJsArg(c.phone)}', '${escapeJsArg(c.name)}', 'tus encargos')"><span>💬 Chat</span></button>` : ''}
              <button type="button" class="btn-card-action" onclick="iniciarProyectoConCliente('${escapeJsArg(c.name)}', '${escapeJsArg(c.phone || '')}')" style="background:var(--primary-soft); color:var(--primary); border-color:var(--primary-border);">
                <span>+ Encargo</span>
              </button>
            </div>
          </div>
        </div>
      `).join('');
    }

    async function importarContactoCelular() {
      // REGLA 3: Si está en PC, restringir a Crear Cliente
      if (currentDeviceView === 'pc') {
        alert('💻 En la versión para PC los clientes se crean manualmente.\n\nA continuación se abrirá el formulario para crear el nuevo cliente.');
        abrirModalNuevoCliente();
        return;
      }

      // En versión móvil: intentar Contacts Picker API nativa
      if ('contacts' in navigator && 'ContactsManager' in window) {
        try {
          const props = ['name', 'tel'];
          const contactsChosen = await navigator.contacts.select(props, { multiple: false });
          if (contactsChosen && contactsChosen.length > 0) {
            const elegido = contactsChosen[0];
            const nombre = (elegido.name && elegido.name[0]) || '';
            const tel = (elegido.tel && elegido.tel[0]) || '';
            
            document.getElementById('cliNombreInp').value = nombre;
            document.getElementById('cliTelefonoInp').value = tel;
            document.getElementById('modalNuevoCliente').style.display = 'flex';
            mostrarStudioToast('📱 Contacto importado. Confirma los datos para guardarlo.');
            return;
          }
        } catch (err) {
          console.warn('Error con Contacts API:', err);
        }
      }

      // Si el navegador móvil no soporta Contacts Picker API
      alert('📱 Seleccionar desde la agenda de contactos requiere permisos en dispositivos móviles compatibles.\nPuedes registrar los datos del cliente a continuación:');
      abrirModalNuevoCliente();
    }

    function abrirModalNuevoCliente() {
      document.getElementById('cliNombreInp').value = '';
      document.getElementById('cliTelefonoInp').value = '';
      document.getElementById('cliDireccionInp').value = '';
      document.getElementById('cliNotasInp').value = '';
      document.getElementById('modalNuevoCliente').style.display = 'flex';
    }

    function cerrarModalNuevoCliente() {
      document.getElementById('modalNuevoCliente').style.display = 'none';
    }

    async function guardarNuevoCliente() {
      const name = document.getElementById('cliNombreInp').value.trim();
      const phone = document.getElementById('cliTelefonoInp').value.trim();
      const address = document.getElementById('cliDireccionInp').value.trim();
      const notes = document.getElementById('cliNotasInp').value.trim();

      if (!name || !phone) {
        alert('Por favor ingresa nombre y teléfono del cliente.');
        return;
      }

      if (!Array.isArray(clients)) clients = [];
      clients.unshift({
        id: `cli_${Date.now()}`,
        name,
        phone,
        address,
        notes,
        createdAt: new Date().toISOString()
      });

      cerrarModalNuevoCliente();
      renderizarClientes();
      await persistirDatosStudio();
      mostrarStudioToast('✓ Cliente registrado en el directorio');
    }

    async function guardarClienteYCrearProyecto() {
      const name = document.getElementById('cliNombreInp').value.trim();
      const phone = document.getElementById('cliTelefonoInp').value.trim();
      const address = document.getElementById('cliDireccionInp').value.trim();
      const notes = document.getElementById('cliNotasInp').value.trim();

      if (!name || !phone) {
        alert('Por favor ingresa nombre y teléfono del cliente.');
        return;
      }

      if (!Array.isArray(clients)) clients = [];
      clients.unshift({
        id: `cli_${Date.now()}`,
        name,
        phone,
        address,
        notes,
        createdAt: new Date().toISOString()
      });

      cerrarModalNuevoCliente();
      renderizarClientes();
      await persistirDatosStudio();

      iniciarProyectoConCliente(name, phone);
    }

    function iniciarProyectoConCliente(nombre, tel) {
      abrirModalNuevoProyecto();
      document.getElementById('projClienteInp').value = nombre || '';
      document.getElementById('projTelefonoInp').value = tel || '';
      document.getElementById('projTituloInp').focus();
    }

    // ==========================================
    // MENÚ FINANZAS (DONDE SÍ SE MUESTRAN GANANCIAS)
    // ==========================================
    function cambiarPeriodoFinanzas(periodo) {
      periodoFinanzasActual = periodo;
      ['hoy', 'semana', 'mes', 'todo'].forEach(p => {
        const btn = document.getElementById(`btnFinPeriodo${p.charAt(0).toUpperCase() + p.slice(1)}`);
        if (btn) btn.classList.toggle('active', p === periodo);
      });
      renderizarFinanzas();
    }

    function renderizarFinanzas() {
      const box = document.getElementById('listaFinanzasStudio');
      if (!box) return;

      const hoy = new Date();
      hoy.setHours(0,0,0,0);

      const sieteDias = new Date(hoy);
      sieteDias.setDate(sieteDias.getDate() - 7);

      const primerDiaMes = new Date(hoy.getFullYear(), hoy.getMonth(), 1);

      let filtrados = finances.filter(f => {
        if (!f.date) return periodoFinanzasActual === 'todo';
        const d = new Date(f.date);
        d.setHours(0,0,0,0);

        if (periodoFinanzasActual === 'hoy') {
          return d.getTime() === hoy.getTime();
        } else if (periodoFinanzasActual === 'semana') {
          return d >= sieteDias;
        } else if (periodoFinanzasActual === 'mes') {
          return d >= primerDiaMes;
        }
        return true;
      });

      let totalIngresos = 0;
      let totalGastos = 0;
      let totalEfectivo = 0;
      let totalDigital = 0;

      filtrados.forEach(f => {
        const amt = Number(f.amount) || 0;
        const isEf = (f.method || 'Efectivo').toLowerCase() === 'efectivo';
        if (f.type === 'ingreso') {
          totalIngresos += amt;
          if (isEf) totalEfectivo += amt; else totalDigital += amt;
        } else if (f.type === 'gasto') {
          totalGastos += amt;
          if (isEf) totalEfectivo -= amt; else totalDigital -= amt;
        }
      });

      const gananciaReal = totalIngresos - totalGastos;
      const margen = totalIngresos > 0 ? Math.round((gananciaReal / totalIngresos) * 100) : 0;

      const elIng = document.getElementById('finValIngresos');
      if (elIng) elIng.innerText = `$${totalIngresos.toLocaleString('es-CO')}`;

      const elGas = document.getElementById('finValGastos');
      if (elGas) elGas.innerText = `$${totalGastos.toLocaleString('es-CO')}`;

      const elGan = document.getElementById('finValGananciaReal');
      if (elGan) {
        elGan.innerText = `$${gananciaReal.toLocaleString('es-CO')}`;
        elGan.style.color = gananciaReal >= 0 ? 'var(--success)' : 'var(--danger)';
      }

      const elMargen = document.getElementById('finLblMargen');
      if (elMargen) {
        elMargen.innerText = gananciaReal >= 0 ? `✓ Margen del ${margen}% en taller` : '⚠️ Salidas superan ingresos';
      }

      const elEfDig = document.getElementById('finValEfectivoDigital');
      if (elEfDig) {
        elEfDig.innerText = `$${totalEfectivo.toLocaleString('es-CO')} / $${totalDigital.toLocaleString('es-CO')}`;
      }
      const elSubEfDig = document.getElementById('finSubEfectivoDigital');
      if (elSubEfDig) {
        elSubEfDig.innerText = 'Efectivo en mano vs Digital';
      }

      if (filtrados.length === 0) {
        box.innerHTML = '<div style="text-align:center; padding:30px; color:var(--text-muted); font-size:12px;">No hay movimientos de dinero en este período.</div>';
        return;
      }

      box.innerHTML = filtrados.map(f => {
        const isIng = f.type === 'ingreso';
        return `
          <div style="background:#FFFFFF; border:1px solid var(--border); border-radius:12px; padding:12px; margin-bottom:8px; display:flex; justify-content:space-between; align-items:center;">
            <div>
              <div style="font-weight:700; font-size:13px;">${escapeHtml(f.concept)}</div>
              <div style="font-size:10.5px; color:var(--text-muted);">${f.date ? escapeHtml(new Date(f.date).toLocaleDateString()) : ''} • ${escapeHtml(f.method || 'Nequi')}</div>
            </div>
            <div style="font-weight:800; font-size:14px; color:${isIng ? 'var(--success)' : 'var(--danger)'};">
              ${isIng ? '+' : '-'}$${(Number(f.amount)||0).toLocaleString('es-CO')}
            </div>
          </div>
        `;
      }).join('');
    }

    function abrirModalReporteFinanciero() {
      generarVistaReporteFinanciero();
      document.getElementById('modalReporteFinanciero').style.display = 'flex';
    }

    function cerrarModalReporteFinanciero() {
      document.getElementById('modalReporteFinanciero').style.display = 'none';
    }

    function generarVistaReporteFinanciero() {
      const periodo = document.getElementById('selPeriodoReporte')?.value || 'semana';
      const hoy = new Date();
      hoy.setHours(0,0,0,0);
      const sieteDias = new Date(hoy);
      sieteDias.setDate(sieteDias.getDate() - 7);
      const primerDiaMes = new Date(hoy.getFullYear(), hoy.getMonth(), 1);

      let filtrados = finances.filter(f => {
        if (!f.date) return periodo === 'todo';
        const d = new Date(f.date);
        d.setHours(0,0,0,0);
        if (periodo === 'hoy') return d.getTime() === hoy.getTime();
        if (periodo === 'semana') return d >= sieteDias;
        if (periodo === 'mes') return d >= primerDiaMes;
        return true;
      });

      let totalIng = 0;
      let totalGas = 0;
      filtrados.forEach(f => {
        const amt = Number(f.amount) || 0;
        if (f.type === 'ingreso') totalIng += amt; else totalGas += amt;
      });

      const neta = totalIng - totalGas;
      const margen = totalIng > 0 ? Math.round((neta / totalIng) * 100) : 0;

      const cuerpo = document.getElementById('cuerpoReporteFinanciero');
      if (cuerpo) {
        cuerpo.innerHTML = `
          <div style="font-size:15px; font-weight:800; color:var(--text); margin-bottom:8px;">📊 Balance Financiero: ${bizProfile.name}</div>
          <div style="display:flex; justify-content:space-between; padding:6px 0; border-bottom:1px solid rgba(0,0,0,0.06); font-size:12.5px;">
            <span>💰 Total Recaudado / Abonos:</span>
            <b>$${totalIng.toLocaleString('es-CO')} COP</b>
          </div>
          <div style="display:flex; justify-content:space-between; padding:6px 0; border-bottom:1px solid rgba(0,0,0,0.06); font-size:12.5px;">
            <span>💸 Insumos y Gastos de Taller:</span>
            <b style="color:var(--danger);">-$${totalGas.toLocaleString('es-CO')} COP</b>
          </div>
          <div style="display:flex; justify-content:space-between; padding:8px 0 4px; font-size:14px; font-weight:800; color:${neta >= 0 ? 'var(--success)' : 'var(--danger)'};">
            <span>⭐ GANANCIA REAL NETA:</span>
            <span>$${neta.toLocaleString('es-CO')} COP (${margen}%)</span>
          </div>
          <div style="font-size:11px; color:var(--text-muted); margin-top:6px;">Total de movimientos auditados: ${filtrados.length}</div>
        `;
      }
    }

    function compartirReporteFinancieroWhatsApp() {
      const periodo = document.getElementById('selPeriodoReporte')?.value || 'semana';
      const cuerpo = document.getElementById('cuerpoReporteFinanciero')?.innerText || '';

      const msg = `📊 *REPORTE FINANCIERO DEL TALLER* 🎨\n` +
                  `*Taller:* ${bizProfile.name}\n` +
                  `📅 *Período:* ${periodo.toUpperCase()}\n\n` +
                  cuerpo + '\n\n' +
                  `_Generado automáticamente desde Zentra Studio._`;

      const tel = (bizProfile.phone || '').replace(/\D/g, '');
      const full = tel.length === 10 ? '57' + tel : tel;
      const url = `https://api.whatsapp.com/send?phone=${full}&text=${encodeURIComponent(msg)}`;
      window.open(url, '_blank');
    }

    // ==========================================
    // GESTIÓN DE PROYECTOS / ENCARGOS
    // ==========================================
    function filtrarProntoVencer() {
      const sel = document.getElementById('selFiltroEstado');
      if (sel) sel.value = 'pronto_vencer';
      cambiarVistaStudio('proyectos');
      filtrarProyectos();
      mostrarStudioToast('⚠️ Mostrando pedidos pronto a vencer (≤ 3 días) o vencidos');
    }

    function renderizarProyectos() {
      const grid = document.getElementById('gridProyectos');
      if (!grid) return;
      const q = (document.getElementById('inpBuscarProyectos')?.value || '').toLowerCase().trim();
      const filtro = document.getElementById('selFiltroEstado')?.value || 'activos';

      let filtrados = projects.filter(p => {
        const matchQ = !q || 
                       (p.cliente && p.cliente.toLowerCase().includes(q)) || 
                       (p.titulo && p.titulo.toLowerCase().includes(q)) ||
                       (p.detalles && p.detalles.toLowerCase().includes(q));

        let matchEstado = true;
        if (filtro === 'activos') {
          matchEstado = p.status !== 'entregado';
        } else if (filtro === 'pronto_vencer') {
          const hoy = new Date();
          hoy.setHours(0,0,0,0);
          const tresDias = new Date(hoy);
          tresDias.setDate(tresDias.getDate() + 3);
          tresDias.setHours(23,59,59,999);
          matchEstado = p.status !== 'entregado' && p.fechaEntrega && (new Date(p.fechaEntrega) <= tresDias);
        } else if (filtro !== 'todos') {
          matchEstado = p.status === filtro;
        }

        return matchQ && matchEstado;
      });

      if (filtrados.length === 0) {
        grid.innerHTML = `
          <div style="grid-column:1/-1; text-align:center; padding:40px 20px; background:#FFFFFF; border:1.5px dashed var(--border); border-radius:18px;">
            <div style="font-size:36px; margin-bottom:8px;">🎨</div>
            <div style="font-weight:700; font-size:14px; color:var(--text);">No hay proyectos en esta vista</div>
            <div style="font-size:12px; color:var(--text-muted); margin-top:4px;">Toca "+ Nuevo Encargo" para registrar tu primer trabajo del taller.</div>
          </div>
        `;
        return;
      }

      grid.innerHTML = filtrados.map(p => {
        const total = Number(p.valorTotal) || 0;
        const abono = Number(p.anticipo) || 0;
        const saldo = Number(p.saldo) || 0;

        let badgeClass = 'status-anticipo';
        let statusLabel = '🟡 Con Anticipo';
        if (p.status === 'cotizado') { badgeClass = 'status-cotizado'; statusLabel = '📝 Cotización'; }
        if (p.status === 'en_diseno') { badgeClass = 'status-diseno'; statusLabel = '🎨 En Diseño'; }
        if (p.status === 'en_produccion') { badgeClass = 'status-produccion'; statusLabel = '✂️ En Fabricación'; }
        if (p.status === 'listo_entrega') { badgeClass = 'status-listo'; statusLabel = '📦 Listo Entrega'; }
        if (p.status === 'despachado') { badgeClass = 'status-diseno'; statusLabel = '🛵 Despachado'; }
        if (p.status === 'entregado') { badgeClass = 'status-entregado'; statusLabel = '✅ Entregado'; }

        // Formato y Alerta de Vencimiento de Fecha
        let fechaTxt = 'Sin fecha';
        let deadlineBadgeHtml = '';
        if (p.fechaEntrega) {
          const parts = p.fechaEntrega.split('-');
          if (parts.length === 3) fechaTxt = `${parts[2]}/${parts[1]}/${parts[0]}`;

          const fEntrega = new Date(p.fechaEntrega);
          fEntrega.setHours(0,0,0,0);
          const fHoy = new Date();
          fHoy.setHours(0,0,0,0);
          const diffDays = Math.round((fEntrega.getTime() - fHoy.getTime()) / (1000 * 3600 * 24));
          
          if (p.status === 'entregado') {
            deadlineBadgeHtml = `<span style="font-size:11px; font-weight:700; color:var(--success); background:var(--success-soft); padding:2px 8px; border-radius:8px;">✅ Entregado</span>`;
          } else if (p.status === 'despachado') {
            deadlineBadgeHtml = `<span style="font-size:11px; font-weight:800; color:#1E40AF; background:#DBEAFE; padding:2px 8px; border-radius:8px;">🛵 En reparto</span>`;
          } else if (diffDays < 0) {
            deadlineBadgeHtml = `<span style="font-size:11px; font-weight:800; color:#B91C1C; background:#FEE2E2; padding:2px 8px; border-radius:8px; border:1px solid #FCA5A5;">🔴 Vencido hace ${Math.abs(diffDays)}d</span>`;
          } else if (diffDays === 0) {
            deadlineBadgeHtml = `<span style="font-size:11px; font-weight:800; color:#B45309; background:#FEF3C7; padding:2px 8px; border-radius:8px; border:1px solid #FCD34D;">🟠 ¡Vence HOY!</span>`;
          } else if (diffDays <= 3) {
            deadlineBadgeHtml = `<span style="font-size:11px; font-weight:800; color:#B45309; background:#FFFBEB; padding:2px 8px; border-radius:8px; border:1px solid #FDE68A;">🟡 Vence en ${diffDays}d</span>`;
          } else {
            deadlineBadgeHtml = `<span style="font-size:11.5px; font-weight:600; color:var(--text-muted);">📅 Entrega: <b>${fechaTxt}</b></span>`;
          }
        } else {
          deadlineBadgeHtml = `<span style="font-size:11.5px; color:var(--text-muted);">📅 Sin fecha</span>`;
        }

        return `
          <div class="project-card">
            <div>
              <div class="project-card-header">
                <div style="cursor:pointer;" onclick="abrirFichaProyecto('${escapeJsArg(p.id)}')">
                  <div class="project-title">${escapeHtml(p.titulo || 'Encargo Sin Título')}</div>
                  <div class="project-client-name">
                    <span>👤 ${escapeHtml(p.cliente || 'Cliente')}</span>
                    ${p.telefono ? `<span style="color:var(--primary); cursor:pointer;" onclick="event.stopPropagation(); abrirWhatsAppCliente('${escapeJsArg(p.telefono)}', '${escapeJsArg(p.cliente || '')}', '${escapeJsArg(p.titulo || '')}')">📞 ${escapeHtml(p.telefono)}</span>` : ''}
                  </div>
                </div>
                <span class="status-pill ${badgeClass}">${statusLabel}</span>
              </div>

              ${p.detalles ? `<div style="font-size:11.5px; color:var(--text-muted); margin-top:8px; line-height:1.35; background:#FAF5EF; padding:6px 10px; border-radius:10px;">${escapeHtml(p.detalles)}</div>` : ''}
            </div>

            <div>
              <div class="project-finances-row">
                <div>Total: <b>$${total.toLocaleString('es-CO')}</b></div>
                <div>Abonado: <b style="color:var(--success);">$${abono.toLocaleString('es-CO')}</b></div>
                <div>Saldo: <b style="color:${saldo > 0 ? 'var(--warning)' : 'var(--text-muted)'};">$${saldo.toLocaleString('es-CO')}</b></div>
              </div>

              <div class="project-deadline-row" style="margin-top:8px;">
                <div>${deadlineBadgeHtml}</div>
                <select onchange="cambiarEstadoProyecto('${escapeJsArg(p.id)}', this.value)" style="background:#FFFFFF; border:1px solid var(--border); border-radius:8px; font-size:11px; padding:3px 6px; font-weight:700; color:var(--text); outline:none;">
                  <option value="cotizado" ${p.status==='cotizado'?'selected':''}>📝 Cotizado</option>
                  <option value="anticipo_recibido" ${p.status==='anticipo_recibido'?'selected':''}>🟡 Con Anticipo</option>
                  <option value="en_diseno" ${p.status==='en_diseno'?'selected':''}>🎨 En Diseño</option>
                  <option value="en_produccion" ${p.status==='en_produccion'?'selected':''}>✂️ En Fabricación</option>
                  <option value="listo_entrega" ${p.status==='listo_entrega'?'selected':''}>📦 Listo Entrega</option>
                  <option value="despachado" ${p.status==='despachado'?'selected':''}>🛵 Despachado</option>
                  <option value="entregado" ${p.status==='entregado'?'selected':''}>✅ Entregado</option>
                </select>
              </div>

              <div class="project-card-footer">
                <button type="button" class="btn-card-action" onclick="enviarReciboWhatsApp('${escapeJsArg(p.id)}')" title="Enviar comprobante del encargo por WhatsApp">
                  <span>💬 Recibo</span>
                </button>
                <button type="button" class="btn-card-action" onclick="abrirFichaProyecto('${escapeJsArg(p.id)}')" style="background:var(--primary-soft); color:var(--primary); font-weight:800; border-color:var(--primary-border);">
                  <span>⚙️ Ficha Integral</span>
                </button>
              </div>
            </div>
          </div>
        `;
      }).join('');
    }

    function filtrarProyectos() {
      renderizarProyectos();
    }

    function calcularSaldoProyecto() {
      const total = Number(document.getElementById('projValorTotalInp').value) || 0;
      const abono = Number(document.getElementById('projAnticipoInp').value) || 0;
      const saldo = Math.max(0, total - abono);
      document.getElementById('lblSaldoCalculado').innerText = `$${saldo.toLocaleString('es-CO')} COP`;
    }

    function abrirModalNuevoProyecto() {
      document.getElementById('lblModalProyectoTitle').innerText = 'Nuevo Encargo de Taller';
      document.getElementById('projIdHidden').value = '';
      document.getElementById('formProyecto').reset();
      
      const hoy = new Date();
      hoy.setDate(hoy.getDate() + 4);
      document.getElementById('projFechaEntregaInp').value = hoy.toISOString().split('T')[0];

      calcularSaldoProyecto();
      document.getElementById('modalProyecto').style.display = 'flex';
    }

    function editarProyecto(id) {
      abrirFichaProyecto(id);
    }

    function cerrarModalProyecto() {
      document.getElementById('modalProyecto').style.display = 'none';
    }

    async function guardarProyecto() {
      const idExistente = document.getElementById('projIdHidden').value;
      const cliente = document.getElementById('projClienteInp').value.trim();
      const telefono = document.getElementById('projTelefonoInp').value.trim();
      const titulo = document.getElementById('projTituloInp').value.trim();
      const detalles = document.getElementById('projDetallesInp').value.trim();
      const valorTotal = Number(document.getElementById('projValorTotalInp').value) || 0;
      const anticipo = Number(document.getElementById('projAnticipoInp').value) || 0;
      const saldo = Math.max(0, valorTotal - anticipo);
      const medioPago = document.getElementById('projMedioPagoSel').value;
      const fechaEntrega = document.getElementById('projFechaEntregaInp').value;
      const status = document.getElementById('projEstadoSel').value;

      const pData = {
        id: idExistente || `proj_${Date.now()}`,
        cliente,
        telefono,
        titulo,
        detalles,
        valorTotal,
        anticipo,
        saldo,
        medioPago,
        fechaEntrega,
        status,
        abonos: anticipo > 0 ? [{ id:`ab_${Date.now()}`, monto:anticipo, metodo:medioPago, fecha:new Date().toISOString() }] : [],
        compras: [],
        items: [],
        despacho: null,
        updatedAt: new Date().toISOString()
      };

      if (idExistente) {
        const idx = projects.findIndex(x => x.id === idExistente);
        if (idx !== -1) projects[idx] = { ...projects[idx], ...pData };
        mostrarStudioToast('✓ Encargo actualizado exitosamente');
      } else {
        projects.unshift(pData);
        // REGLA 2: Registrar abono en Caja Diaria (auto-abrir caja si está cerrada)
        if (anticipo > 0) {
          registrarIngresoAbonoCaja(anticipo, pData, medioPago);
        }
        mostrarStudioToast('✓ Encargo registrado en taller');
      }

      cerrarModalProyecto();
      actualizarUIStudio();
      await persistirDatosStudio();
    }

    async function cambiarEstadoProyecto(id, nuevoEstado) {
      const p = projects.find(x => x.id === id);
      if (!p) return;
      p.status = nuevoEstado;
      p.updatedAt = new Date().toISOString();

      // Si se cambia a despachado, abrir directamente ficha en tab despacho para llenar mensajero
      if (nuevoEstado === 'despachado') {
        abrirFichaProyecto(id);
        cambiarTabFicha('despacho');
        mostrarStudioToast('🛵 Completa los datos del mensajero para enviar al cliente');
        return;
      }

      // Si se marca como entregado y tenía saldo pendiente
      if (nuevoEstado === 'entregado' && p.saldo > 0) {
        if (confirm(`El proyecto tiene un saldo pendiente de $${p.saldo.toLocaleString('es-CO')} COP.\n\n¿Deseas registrar el saldo como PAGADO e ingresarlo a Caja Diaria?`)) {
          registrarIngresoAbonoCaja(p.saldo, p, 'Nequi');
          p.anticipo = p.valorTotal;
          p.saldo = 0;
        }
      }

      actualizarUIStudio();
      await persistirDatosStudio();
      mostrarStudioToast('✓ Estado actualizado');
    }

    function enviarReciboWhatsApp(id) {
      const p = projects.find(x => x.id === id);
      if (!p || !p.telefono) {
        alert('Este encargo no tiene un teléfono celular registrado.');
        return;
      }

      const total = Number(p.valorTotal) || 0;
      const abono = Number(p.anticipo) || 0;
      const saldo = Number(p.saldo) || 0;

      const msg = `¡Hola *${p.cliente}*! 👋\n\n` +
                  `Te compartimos el comprobante de tu encargo en *${bizProfile.name}*:\n\n` +
                  `🎨 *Trabajo:* ${p.titulo}\n` +
                  (p.detalles ? `📝 *Detalles:* ${p.detalles}\n` : '') +
                  `📅 *Fecha de Entrega:* ${p.fechaEntrega || 'Por definir'}\n\n` +
                  `💰 *Valor Total:* $${total.toLocaleString('es-CO')} COP\n` +
                  `🟢 *Anticipo Recibido:* $${abono.toLocaleString('es-CO')} COP\n` +
                  `⏳ *Saldo Pendiente:* $${saldo.toLocaleString('es-CO')} COP\n\n` +
                  `¡Tu proyecto está en proceso en nuestro taller con todo el amor y detalle! ✨`;

      const clean = p.telefono.replace(/\D/g, '');
      const full = clean.length === 10 ? '57' + clean : clean;
      const url = `https://api.whatsapp.com/send?phone=${full}&text=${encodeURIComponent(msg)}`;
      window.open(url, '_blank');
    }

    function abrirWhatsAppCliente(tel, nombre, titulo) {
      const clean = tel.replace(/\D/g, '');
      const full = clean.length === 10 ? '57' + clean : clean;
      const msg = `¡Hola *${nombre}*! Te escribo de *${bizProfile.name}* respecto a tu encargo: *${titulo}*.`;
      window.open(`https://api.whatsapp.com/send?phone=${full}&text=${encodeURIComponent(msg)}`, '_blank');
    }

    // ==========================================
    // TAREAS DE TALLER
    // ==========================================
    function abrirModalTareas() {
      renderizarTareas();
      document.getElementById('modalTareas').style.display = 'flex';
      setTimeout(() => document.getElementById('inpNuevaTarea')?.focus(), 100);
    }

    function cerrarModalTareas() {
      document.getElementById('modalTareas').style.display = 'none';
    }

    // ==========================================
    // CARRUSEL DE TAREAS PENDIENTES (2 POR VISTA)
    // ==========================================
    let tareasCarouselPagina = 0;
    let tareasCarouselTimer = null;
    let tareasCarouselPausado = false;

    function obtenerTareasPendientes() {
      return (Array.isArray(tasks) ? tasks : []).filter(t => !t.completed);
    }

    function iniciarAutoRotacionTareas(totalPaginas) {
      if (tareasCarouselTimer) {
        clearInterval(tareasCarouselTimer);
        tareasCarouselTimer = null;
      }
      if (totalPaginas <= 1) return;
      tareasCarouselTimer = setInterval(() => {
        if (tareasCarouselPausado) return;
        const pendientes = obtenerTareasPendientes();
        const pags = Math.ceil(pendientes.length / 2);
        if (pags <= 1) return;
        tareasCarouselPagina = (tareasCarouselPagina + 1) % pags;
        renderizarCarruselTareas(false);
      }, 5000);
    }

    function pausarCarruselTareas(estado) {
      tareasCarouselPausado = Boolean(estado);
    }

    function moverCarruselTareas(delta) {
      const pendientes = obtenerTareasPendientes();
      const totalPaginas = Math.ceil(pendientes.length / 2);
      if (totalPaginas <= 1) return;
      tareasCarouselPagina = (tareasCarouselPagina + delta + totalPaginas) % totalPaginas;
      renderizarCarruselTareas(true);
    }

    function irPaginaCarruselTareas(idx) {
      tareasCarouselPagina = idx;
      renderizarCarruselTareas(true);
    }

    function renderizarCarruselTareas(resetTimer = true) {
      const viewport = document.getElementById('tasksCarouselViewport');
      const countEl = document.getElementById('lblCarouselTareasCount');
      const dotsEl = document.getElementById('tasksCarouselDots');
      const btnPrev = document.getElementById('btnCarouselPrev');
      const btnNext = document.getElementById('btnCarouselNext');
      if (!viewport) return;

      const pendientes = obtenerTareasPendientes();
      if (countEl) countEl.innerText = pendientes.length;

      if (pendientes.length === 0) {
        if (btnPrev) btnPrev.style.display = 'none';
        if (btnNext) btnNext.style.display = 'none';
        if (dotsEl) dotsEl.style.display = 'none';
        if (tareasCarouselTimer) { clearInterval(tareasCarouselTimer); tareasCarouselTimer = null; }
        viewport.innerHTML = `<div style="font-size:12px; color:var(--text-muted); padding:4px 2px;">✨ Todo al día — no tienes tareas pendientes</div>`;
        return;
      }

      const totalPaginas = Math.ceil(pendientes.length / 2);
      if (tareasCarouselPagina >= totalPaginas) tareasCarouselPagina = 0;

      const inicio = tareasCarouselPagina * 2;
      const visibles = pendientes.slice(inicio, inicio + 2);

      viewport.innerHTML = `<div class="tasks-carousel-list">${visibles.map(t => `
        <div class="tasks-carousel-item" onclick="toggleTarea('${escapeJsArg(t.id)}')" title="Toca para marcar como completada">
          <input type="checkbox" onclick="event.stopPropagation(); toggleTarea('${escapeJsArg(t.id)}')">
          <span class="tasks-carousel-item-text">${escapeHtml(t.text)}</span>
        </div>
      `).join('')}</div>`;

      const showNav = totalPaginas > 1;
      if (btnPrev) btnPrev.style.display = showNav ? 'inline-flex' : 'none';
      if (btnNext) btnNext.style.display = showNav ? 'inline-flex' : 'none';

      if (dotsEl) {
        if (showNav) {
          dotsEl.style.display = 'flex';
          dotsEl.innerHTML = Array.from({ length: totalPaginas }, (_, i) =>
            `<button type="button" class="tasks-carousel-dot ${i === tareasCarouselPagina ? 'active' : ''}" onclick="irPaginaCarruselTareas(${i})" aria-label="Página ${i + 1}"></button>`
          ).join('');
        } else {
          dotsEl.style.display = 'none';
        }
      }

      if (resetTimer) {
        iniciarAutoRotacionTareas(totalPaginas);
      }
    }

    function renderizarTareas() {
      renderizarCarruselTareas(true);
      const list = document.getElementById('listaTareasTaller');
      if (!list) return;

      if (tasks.length === 0) {
        list.innerHTML = '<div style="text-align:center; padding:20px; color:var(--text-muted); font-size:12px;">No hay tareas pendientes en el taller.</div>';
        return;
      }

      list.innerHTML = tasks.map(t => `
        <div class="task-item-row ${t.completed ? 'completed' : ''}">
          <div style="display:flex; align-items:center; gap:8px; flex:1; cursor:pointer;" onclick="toggleTarea('${escapeJsArg(t.id)}')">
            <input type="checkbox" ${t.completed ? 'checked' : ''} style="accent-color:var(--primary); cursor:pointer;">
            <span style="font-size:12.5px; font-weight:600;">${escapeHtml(t.text)}</span>
          </div>
          <button type="button" onclick="eliminarTarea('${escapeJsArg(t.id)}')" style="background:none; border:none; color:var(--danger); font-size:14px; cursor:pointer;" title="Eliminar">✕</button>
        </div>
      `).join('');
    }

    async function agregarTareaTaller() {
      const inp = document.getElementById('inpNuevaTarea');
      const val = inp.value.trim();
      if (!val) return;

      tasks.unshift({
        id: `t_${Date.now()}`,
        text: val,
        priority: 'normal',
        completed: false
      });

      inp.value = '';
      actualizarUIStudio();
      await persistirDatosStudio();
    }

    async function toggleTarea(id) {
      const t = tasks.find(x => x.id === id);
      if (!t) return;
      t.completed = !t.completed;
      actualizarUIStudio();
      await persistirDatosStudio();
    }

    async function eliminarTarea(id) {
      tasks = tasks.filter(x => x.id !== id);
      actualizarUIStudio();
      await persistirDatosStudio();
    }

    // ==========================================
    // GASTOS DE MATERIALES
    // ==========================================
    function abrirModalGasto() {
      document.getElementById('modalGasto').style.display = 'flex';
    }

    function cerrarModalGasto() {
      document.getElementById('modalGasto').style.display = 'none';
    }

    async function guardarGastoTaller() {
      const concepto = document.getElementById('gastoConceptoInp').value.trim();
      const valor = Number(document.getElementById('gastoValorInp').value) || 0;
      const medio = document.getElementById('gastoMedioPagoSel').value;

      const esEf = (medio || '').toLowerCase() === 'efectivo';
      const cajaKey = esEf ? 'efectivo' : 'nequi';

      finances.unshift({
        id: `fin_${Date.now()}`,
        type: 'gasto',
        concept: concepto,
        amount: valor,
        method: medio,
        caja: cajaKey,
        date: new Date().toISOString()
      });

      // Si la caja correspondiente está abierta, registrarlo en sus movimientos
      if (cajaDiaria[cajaKey] && cajaDiaria[cajaKey].estado === 'abierta') {
        if (!Array.isArray(cajaDiaria[cajaKey].movimientos)) cajaDiaria[cajaKey].movimientos = [];
        cajaDiaria[cajaKey].movimientos.unshift({
          id: `caj_${Date.now()}`,
          caja: cajaKey,
          tipo: 'gasto',
          concepto: `Gasto taller: ${concepto}`,
          monto: valor,
          metodo: medio,
          fecha: new Date().toISOString()
        });
        recalcularTotalesCaja();
      }

      cerrarModalGasto();
      actualizarUIStudio();
      await persistirDatosStudio();
      mostrarStudioToast('✓ Gasto registrado en el taller');
    }

    // ==========================================
    // CATÁLOGO DE CREACIONES (MULTI-FOTO, FILTROS Y COMPARTIR)
    // ==========================================
    let catFotosSlots = [null, null, null];

    function cambiarVistaStudio(vista) {
      ['proyectos', 'catalogo', 'clientes', 'finanzas'].forEach(v => {
        const sec = document.getElementById(`sec${v.charAt(0).toUpperCase() + v.slice(1)}`);
        const btn = document.getElementById(`tab${v.charAt(0).toUpperCase() + v.slice(1)}`);
        if (sec) sec.style.display = (v === vista) ? 'block' : 'none';
        if (btn) btn.classList.toggle('active', v === vista);
      });
    }

    function optimizarYRecortarFotoStudio(img, zoomFactor = 1.0) {
      const workMax = 640;
      let sw = img.naturalWidth || img.width;
      let sh = img.naturalHeight || img.height;
      if (sw > workMax || sh > workMax) {
        const r = Math.min(workMax / sw, workMax / sh);
        sw = Math.max(1, Math.round(sw * r));
        sh = Math.max(1, Math.round(sh * r));
      }
      const tmp = document.createElement('canvas');
      tmp.width = sw; tmp.height = sh;
      const tctx = tmp.getContext('2d');
      tctx.drawImage(img, 0, 0, sw, sh);

      let cropX = 0, cropY = 0, cropW = sw, cropH = sh;
      try {
        const px = tctx.getImageData(0, 0, sw, sh).data;
        const getPx = (x, y) => { const i = (y * sw + x) * 4; return [px[i], px[i+1], px[i+2], px[i+3]]; };
        const corners = [getPx(0,0), getPx(sw-1,0), getPx(0,sh-1), getPx(sw-1,sh-1)];
        const transparentBg = corners.filter(c => c[3] < 24).length >= 3;
        const dist = (a, b) => Math.abs(a[0]-b[0]) + Math.abs(a[1]-b[1]) + Math.abs(a[2]-b[2]);
        const refCorner = corners[0];
        const solidCornerBg = !transparentBg && corners.filter(c => dist(c, refCorner) < 42).length >= 3;
        if (transparentBg || solidCornerBg) {
          let minX = sw, minY = sh, maxX = -1, maxY = -1;
          for (let y = 0; y < sh; y += 2) {
            for (let x = 0; x < sw; x += 2) {
              const i = (y * sw + x) * 4;
              const isBg = transparentBg
                ? px[i+3] < 24
                : (px[i+3] < 24 || (Math.abs(px[i]-refCorner[0]) + Math.abs(px[i+1]-refCorner[1]) + Math.abs(px[i+2]-refCorner[2])) < 48);
              if (!isBg) {
                if (x < minX) minX = x; if (x > maxX) maxX = x;
                if (y < minY) minY = y; if (y > maxY) maxY = y;
              }
            }
          }
          if (maxX > minX + 16 && maxY > minY + 16) {
            const bw = maxX - minX, bh = maxY - minY;
            const padX = Math.round(bw * 0.06), padY = Math.round(bh * 0.06);
            cropX = Math.max(0, minX - padX); cropY = Math.max(0, minY - padY);
            cropW = Math.min(sw - cropX, bw + padX * 2); cropH = Math.min(sh - cropY, bh + padY * 2);
          }
        }
      } catch (_) {}

      if (zoomFactor > 1.01) {
        const nw = Math.max(40, Math.round(cropW / zoomFactor));
        const nh = Math.max(40, Math.round(cropH / zoomFactor));
        cropX += Math.round((cropW - nw) / 2); cropY += Math.round((cropH - nh) / 2);
        cropW = nw; cropH = nh;
      }

      const outSize = Math.min(500, Math.max(360, Math.max(cropW, cropH)));
      const out = document.createElement('canvas');
      out.width = outSize; out.height = outSize;
      const octx = out.getContext('2d');
      octx.fillStyle = '#FFFFFF'; octx.fillRect(0, 0, outSize, outSize);
      const pad = Math.round(outSize * 0.04);
      const box = outSize - pad * 2;
      const scale = Math.min(box / cropW, box / cropH);
      const dw = Math.round(cropW * scale), dh = Math.round(cropH * scale);
      octx.drawImage(tmp, cropX, cropY, cropW, cropH, Math.round((outSize - dw)/2), Math.round((outSize - dh)/2), dw, dh);
      return out.toDataURL('image/jpeg', 0.76);
    }

    function hacerPrincipalFotoCatalogo(slotIdx) {
      if (slotIdx === 0 || !catFotosSlots[slotIdx]) return;
      const prev = catFotosSlots[0];
      catFotosSlots[0] = catFotosSlots[slotIdx];
      catFotosSlots[slotIdx] = prev;
      renderizarSlotsFotoCatalogo();
      mostrarStudioToast('⭐ Foto establecida como Imagen Principal');
    }

    function autoEncuadrarFotoCatalogo(slotIdx) {
      const src = catFotosSlots[slotIdx];
      if (!src) return;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          catFotosSlots[slotIdx] = optimizarYRecortarFotoStudio(img, 1.18);
          renderizarSlotsFotoCatalogo();
          mostrarStudioToast(`🔍 Foto ${slotIdx + 1} acercada y encuadrada`);
        } catch (_) {
          mostrarStudioToast('⚠️ Sube la foto desde tu dispositivo para auto-encuadrar');
        }
      };
      img.src = src;
    }

    function renderizarSlotsFotoCatalogo() {
      for (let i = 0; i < 3; i++) {
        const box = document.getElementById(`catSlotBox${i}`);
        const acts = document.getElementById(`catSlotActions${i}`);
        if (!box) continue;
        const src = catFotosSlots[i];
        if (src) {
          box.innerHTML = `<img src="${sanitizeMediaUrl(src)}" alt="Foto ${i + 1}" style="object-fit:contain; background:#FFFFFF;">`;
          box.style.borderColor = i === 0 ? '#F59E0B' : 'var(--border)';
          if (acts) acts.style.display = 'flex';
        } else {
          box.innerHTML = `
            <span class="material-symbols-outlined" style="font-size:${i === 0 ? 22 : 20}px; color:${i === 0 ? 'var(--primary)' : 'var(--text-muted)'};">${i === 0 ? 'add_a_photo' : 'add_photo_alternate'}</span>
            <span>Subir</span>
          `;
          box.style.borderColor = 'var(--border)';
          if (acts) acts.style.display = 'none';
        }
      }
    }

    function quitarFotoCatalogoSlot(slotIdx) {
      catFotosSlots[slotIdx] = null;
      const inp = document.getElementById(`catPhotoFile${slotIdx}`);
      if (inp) inp.value = '';
      renderizarSlotsFotoCatalogo();
    }

    function procesarFotoCatalogoSlot(slotIdx, event) {
      const file = event.target && event.target.files && event.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          catFotosSlots[slotIdx] = optimizarYRecortarFotoStudio(img, 1.0);
          renderizarSlotsFotoCatalogo();
          mostrarStudioToast(`📷 Foto ${slotIdx + 1} auto-encuadrada y optimizada`);
        };
        img.src = e.target.result;
      };
      reader.readAsDataURL(file);
    }

    function abrirModalNuevoItemCatalogo() {
      document.getElementById('lblModalCatTitle').innerText = '✨ Nueva Creación / Producto';
      document.getElementById('catItemIdHidden').value = '';
      document.getElementById('formItemCatalogo').reset();
      const vis = document.getElementById('catItemVisibleChk');
      if (vis) vis.checked = true;
      catFotosSlots = [null, null, null];
      renderizarSlotsFotoCatalogo();
      document.getElementById('modalItemCatalogo').style.display = 'flex';
      setTimeout(() => document.getElementById('catItemNameInp')?.focus(), 100);
    }

    function cerrarModalNuevoItemCatalogo() {
      document.getElementById('modalItemCatalogo').style.display = 'none';
    }

    let previewStudioFotos = [];
    let previewStudioFotoIdx = 0;

    function abrirVistaPreviaProductoCliente() {
      const name = (document.getElementById('catItemNameInp')?.value || '').trim() || 'Nombre de la Creación';
      const cat = (document.getElementById('catItemCatInp')?.value || '').trim() || 'Taller';
      const price = Number(document.getElementById('catItemPriceInp')?.value) || 0;
      const prepTime = (document.getElementById('catItemPrepInp')?.value || '').trim();
      const desc = (document.getElementById('catItemDescInp')?.value || '').trim();
      const photoUrl = (document.getElementById('catItemPhotoInp')?.value || '').trim();

      const imgs = catFotosSlots.filter(Boolean);
      if (imgs.length === 0 && /^https?:\/\//i.test(photoUrl)) imgs.push(photoUrl);
      previewStudioFotos = imgs;
      previewStudioFotoIdx = 0;

      const box = document.getElementById('vistaPreviaClienteBody');
      if (box) {
        const mainPhoto = previewStudioFotos[0] ? sanitizeMediaUrl(previewStudioFotos[0]) : '';
        const thumbsHtml = previewStudioFotos.length > 1
          ? `<div style="display:flex; gap:8px; justify-content:center; margin-top:8px;">${previewStudioFotos.map((s, i) => `
              <img class="prev-stu-thumb" src="${sanitizeMediaUrl(s)}" onclick="cambiarFotoVistaPreviaCliente(${i})" style="width:50px; height:50px; object-fit:contain; background:#FFF; border-radius:10px; border:2px solid ${i === 0 ? 'var(--primary)' : 'var(--border)'}; cursor:pointer;">
            `).join('')}</div>`
          : '';

        box.innerHTML = `
          <div style="font-size:10.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase; margin-bottom:6px;">1. En el catálogo (tarjeta)</div>
          <div style="background:#FFFFFF; border:1px solid var(--border); border-radius:14px; padding:10px; display:flex; gap:10px; align-items:center; margin-bottom:14px;">
            <div style="width:74px; height:74px; border-radius:12px; background:#FAF5EF; border:1px solid var(--border); display:flex; align-items:center; justify-content:center; overflow:hidden; flex-shrink:0;">
              ${mainPhoto ? `<img src="${mainPhoto}" style="width:100%; height:100%; object-fit:contain; background:#FFF;">` : '<span style="font-size:28px;">🎨</span>'}
            </div>
            <div style="flex:1; min-width:0;">
              <div style="font-weight:800; font-size:13px; color:var(--text); line-height:1.2;">${escapeHtml(name)}</div>
              ${prepTime ? `<div style="margin-top:3px;"><span style="font-size:9.5px; font-weight:700; background:var(--primary-soft); color:var(--primary); padding:1px 6px; border-radius:6px;">⏱️ ${escapeHtml(prepTime)}</span></div>` : ''}
              <div style="display:flex; justify-content:space-between; align-items:center; margin-top:6px;">
                <span style="font-weight:800; font-size:13.5px; color:var(--primary);">$${price.toLocaleString('es-CO')} COP</span>
                <span style="background:var(--primary); color:#FFF; font-size:10.5px; font-weight:800; padding:4px 9px; border-radius:8px;">+ Carrito</span>
              </div>
            </div>
          </div>

          <div style="font-size:10.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase; margin-bottom:6px;">2. Ficha ampliada (al tocar el producto)</div>
          <div style="background:#FAF5EF; border:1px solid var(--border); border-radius:16px; padding:12px; text-align:center;">
            <div style="width:100%; max-width:250px; height:220px; margin:0 auto; background:#FFFFFF; border:1px solid var(--border); border-radius:14px; display:flex; align-items:center; justify-content:center; overflow:hidden;">
              ${mainPhoto ? `<img id="prevStuMainImg" src="${mainPhoto}" style="width:100%; height:100%; object-fit:contain;">` : '<span style="font-size:48px;">🎨</span>'}
            </div>
            ${thumbsHtml}
            <div style="text-align:left; margin-top:10px;">
              <span style="font-size:10px; font-weight:800; color:var(--primary); background:var(--primary-soft); padding:2px 8px; border-radius:8px;">${escapeHtml(cat)}</span>
              <div style="font-weight:800; font-size:15px; color:var(--text); margin-top:4px;">${escapeHtml(name)}</div>
              <div style="font-weight:800; font-size:16px; color:var(--primary); margin-top:2px;">$${price.toLocaleString('es-CO')} COP</div>
              ${desc ? `<div style="font-size:11.5px; color:var(--text-muted); margin-top:4px; line-height:1.4;">${escapeHtml(desc)}</div>` : ''}
            </div>
          </div>
        `;
      }
      document.getElementById('modalVistaPreviaCliente').style.display = 'flex';
    }

    function cambiarFotoVistaPreviaCliente(idx) {
      previewStudioFotoIdx = idx;
      const img = document.getElementById('prevStuMainImg');
      if (img && previewStudioFotos[idx]) img.src = previewStudioFotos[idx];
      document.querySelectorAll('.prev-stu-thumb').forEach((el, i) => {
        el.style.borderColor = i === idx ? 'var(--primary)' : 'var(--border)';
      });
    }

    function cerrarVistaPreviaProductoCliente() {
      document.getElementById('modalVistaPreviaCliente').style.display = 'none';
    }

    function editarItemCatalogo(id) {
      const it = catalog.find(x => x.id === id);
      if (!it) return;
      document.getElementById('lblModalCatTitle').innerText = '✏️ Editar Producto de Catálogo';
      document.getElementById('catItemIdHidden').value = it.id;
      document.getElementById('catItemNameInp').value = it.name || '';
      document.getElementById('catItemCatInp').value = it.category || it.cat || '';
      document.getElementById('catItemPriceInp').value = it.price || 0;
      document.getElementById('catItemDescInp').value = it.description || it.desc || '';
      const prepEl = document.getElementById('catItemPrepInp');
      if (prepEl) prepEl.value = it.prepTime || '';
      const visEl = document.getElementById('catItemVisibleChk');
      if (visEl) visEl.checked = it.visible !== false;

      const imgs = Array.isArray(it.images) && it.images.length
        ? it.images.filter(Boolean)
        : (it.photo || it.image ? [it.photo || it.image] : []);
      catFotosSlots = [imgs[0] || null, imgs[1] || null, imgs[2] || null];
      renderizarSlotsFotoCatalogo();

      const photoUrlEl = document.getElementById('catItemPhotoInp');
      if (photoUrlEl) photoUrlEl.value = (imgs[0] && /^https?:\/\//i.test(imgs[0])) ? imgs[0] : '';

      document.getElementById('modalItemCatalogo').style.display = 'flex';
    }

    async function guardarNuevoItemCatalogo() {
      const idExistente = document.getElementById('catItemIdHidden').value;
      const name = document.getElementById('catItemNameInp').value.trim();
      const category = document.getElementById('catItemCatInp').value.trim() || 'General';
      const price = Number(document.getElementById('catItemPriceInp').value) || 0;
      const description = document.getElementById('catItemDescInp').value.trim();
      const prepTime = (document.getElementById('catItemPrepInp')?.value || '').trim();
      const visible = document.getElementById('catItemVisibleChk') ? document.getElementById('catItemVisibleChk').checked : true;
      const photoUrl = (document.getElementById('catItemPhotoInp')?.value || '').trim();

      const imgs = catFotosSlots.filter(Boolean);
      if (photoUrl && !imgs.includes(photoUrl) && imgs.length < 3) {
        imgs.unshift(photoUrl);
      }
      const primaryPhoto = imgs[0] || null;

      const itemData = {
        id: idExistente || `prod_${Date.now()}`,
        name,
        category,
        cat: category,
        price,
        description,
        desc: description,
        prepTime,
        visible,
        photo: primaryPhoto,
        image: primaryPhoto,
        images: imgs.slice(0, 3),
        updatedAt: new Date().toISOString()
      };

      if (idExistente) {
        const idx = catalog.findIndex(x => x.id === idExistente);
        if (idx !== -1) catalog[idx] = itemData;
        mostrarStudioToast('✓ Creación actualizada y publicada');
      } else {
        catalog.unshift(itemData);
        mostrarStudioToast('✓ Creación agregada al catálogo');
      }

      cerrarModalNuevoItemCatalogo();
      renderizarCatalogo();
      await persistirDatosStudio();
    }

    async function eliminarItemCatalogo(id) {
      const it = catalog.find(x => x.id === id);
      if (!it) return;
      if (!confirm(`¿Eliminar "${it.name}" del catálogo?`)) return;
      catalog = catalog.filter(x => x.id !== id);
      renderizarCatalogo();
      await persistirDatosStudio();
      mostrarStudioToast('✓ Creación eliminada');
    }

    async function acortarUrlAutomaticoStudio(longUrl) {
      if (!longUrl || /^https?:\/\/(localhost|127\.0\.0\.1)/i.test(longUrl)) return longUrl;
      const cacheKey = `${STUDIO_LS_PREFIX}short_${longUrl}`;
      try {
        const cached = localStorage.getItem(cacheKey);
        if (cached && /^https?:\/\//i.test(cached)) return cached;
      } catch (_) {}

      const fetchWithTimeout = async (url, ms = 3500) => {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), ms);
        try { return await fetch(url, { signal: ctrl.signal }); }
        finally { clearTimeout(t); }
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

    function obtenerUrlCatalogoPublico(prodId = null) {
      const isLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
      if (!prodId && !isLocal) {
        return `${window.location.origin}/c/${currentBizId}`;
      }
      const base = new URL('catalogo.html', window.location.href);
      base.searchParams.set('biz', currentBizId);
      if (prodId) base.searchParams.set('p', prodId);
      return base.toString();
    }

    async function abrirModalCompartirCatalogo() {
      await persistirDatosStudio();
      const url = obtenerUrlCatalogoPublico();
      const lbl = document.getElementById('lblUrlCatalogoCompartir');
      if (lbl) lbl.innerText = url;
      const aviso = document.getElementById('lblAvisoLocalhostCat');
      if (aviso) {
        const isLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
        aviso.style.display = isLocal ? 'block' : 'none';
      }
      document.getElementById('modalCompartirCatalogo').style.display = 'flex';
      const shortUrl = await acortarUrlAutomaticoStudio(url);
      if (lbl && shortUrl && shortUrl !== url) lbl.innerText = shortUrl;
    }

    function cerrarModalCompartirCatalogo() {
      document.getElementById('modalCompartirCatalogo').style.display = 'none';
    }

    async function enviarCatalogoPorWhatsApp() {
      const lbl = document.getElementById('lblUrlCatalogoCompartir');
      const baseUrl = (lbl && /^https?:\/\//i.test(lbl.innerText.trim())) ? lbl.innerText.trim() : obtenerUrlCatalogoPublico();
      const url = await acortarUrlAutomaticoStudio(baseUrl);
      if (lbl) lbl.innerText = url;
      const msg = `✨ *${bizProfile.name || 'Nuestro Taller'}*\n\n` +
                  `Te comparto nuestro catálogo actualizado para que veas nuestras creaciones y hagas tu pedido directo:\n` +
                  `👉 ${url}\n\n` +
                  `¡Cualquier duda escríbeme por aquí! 🤍`;
      window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank');
    }

    async function copiarEnlaceCatalogo() {
      const lbl = document.getElementById('lblUrlCatalogoCompartir');
      const baseUrl = (lbl && /^https?:\/\//i.test(lbl.innerText.trim())) ? lbl.innerText.trim() : obtenerUrlCatalogoPublico();
      const url = await acortarUrlAutomaticoStudio(baseUrl);
      if (lbl) lbl.innerText = url;
      try {
        await navigator.clipboard.writeText(url);
        mostrarStudioToast('📋 Enlace corto del catálogo copiado');
      } catch (_) {
        mostrarStudioToast('⚠️ No se pudo copiar automáticamente');
      }
    }

    function abrirVistaPreviaCatalogo() {
      window.open(obtenerUrlCatalogoPublico(), '_blank');
    }

    async function compartirProductoCatalogo(id) {
      const prod = catalog.find(x => String(x.id) === String(id));
      if (!prod) return;
      await persistirDatosStudio();
      const url = await acortarUrlAutomaticoStudio(obtenerUrlCatalogoPublico(prod.id));
      const precio = (Number(prod.price) || 0).toLocaleString('es-CO');
      const msg = `✨ *${prod.name}* — *${bizProfile.name || 'Taller'}*\n` +
                  `💰 Precio: *$${precio} COP*\n` +
                  (prod.prepTime ? `⏱️ Elaboración: ${prod.prepTime}\n` : '') +
                  `\nMira las fotos y haz tu pedido aquí:\n👉 ${url}`;
      window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank');
    }

    function renderizarCatalogo() {
      const grid = document.getElementById('gridCatalogoStudio');
      if (!grid) return;

      // Actualizar opciones de categorías en el filtro
      const selCat = document.getElementById('selFiltroCatCatalogo');
      if (selCat) {
        const prevVal = selCat.value || 'todos';
        const cats = [...new Set(catalog.map(c => c.category || c.cat || 'General'))];
        selCat.innerHTML = `<option value="todos">Todas las categorías</option>` +
          cats.map(cat => `<option value="${escapeHtml(cat)}">${escapeHtml(cat)}</option>`).join('');
        if (cats.includes(prevVal)) selCat.value = prevVal;
      }

      if (catalog.length === 0) {
        grid.innerHTML = '<div style="grid-column:1/-1; text-align:center; padding:30px; color:var(--text-muted); font-size:12px;">No tienes productos en el catálogo. Toca "+ Agregar Ítem" para publicar creaciones.</div>';
        return;
      }

      const q = (document.getElementById('inpBuscarCatalogo')?.value || '').toLowerCase().trim();
      const catSel = selCat ? selCat.value : 'todos';

      const filtrados = catalog.filter(c => {
        const cat = c.category || c.cat || 'General';
        const matchCat = catSel === 'todos' || cat === catSel;
        const matchQ = !q ||
          (c.name && c.name.toLowerCase().includes(q)) ||
          cat.toLowerCase().includes(q) ||
          ((c.description || c.desc || '').toLowerCase().includes(q));
        return matchCat && matchQ;
      });

      if (filtrados.length === 0) {
        grid.innerHTML = '<div style="grid-column:1/-1; text-align:center; padding:26px; color:var(--text-muted); font-size:12px;">No se encontraron productos con ese filtro.</div>';
        return;
      }

      grid.innerHTML = filtrados.map(c => {
        const imgs = Array.isArray(c.images) && c.images.length ? c.images.filter(Boolean) : (c.photo || c.image ? [c.photo || c.image] : []);
        const safeImg = sanitizeMediaUrl(imgs[0]);
        const oculto = c.visible === false;
        return `
        <div class="project-card" style="${oculto ? 'opacity:0.68;' : ''}">
          <div style="display:flex; gap:12px; align-items:flex-start;">
            <div style="position:relative; width:74px; height:74px; border-radius:12px; background:#FAF5EF; border:1px solid var(--border); display:flex; align-items:center; justify-content:center; font-size:26px; overflow:hidden; flex-shrink:0;">
              ${safeImg ? `<img src="${safeImg}" style="width:100%; height:100%; object-fit:cover;" onerror="this.onerror=null;this.parentNode.innerHTML='🎨';">` : '🎨'}
              ${imgs.length > 1 ? `<span style="position:absolute; bottom:3px; right:3px; background:rgba(61,45,36,0.78); color:#FFF; font-size:9px; font-weight:800; padding:1px 5px; border-radius:6px;">📷 ${imgs.length}</span>` : ''}
            </div>
            <div style="flex:1; min-width:0;">
              <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:6px;">
                <div style="font-weight:800; font-size:14px; color:var(--text); line-height:1.2;">${escapeHtml(c.name)}</div>
                <div style="font-size:13px; font-weight:800; color:var(--primary); white-space:nowrap;">$${(Number(c.price)||0).toLocaleString('es-CO')}</div>
              </div>
              <div style="font-size:11px; color:var(--text-muted); margin-top:3px; display:flex; flex-wrap:wrap; gap:6px; align-items:center;">
                <span>📁 ${escapeHtml(c.category || c.cat || 'General')}</span>
                ${c.prepTime ? `<span>⏱️ ${escapeHtml(c.prepTime)}</span>` : ''}
                ${oculto ? `<span style="background:#FEF3C7; color:#B45309; padding:1px 6px; border-radius:6px; font-weight:700;">Oculto</span>` : ''}
              </div>
              ${(c.description || c.desc) ? `<div style="font-size:11.5px; color:var(--text-muted); margin-top:4px; line-height:1.3;">${escapeHtml(c.description || c.desc)}</div>` : ''}
              
              <div style="display:flex; gap:6px; margin-top:10px; flex-wrap:wrap;">
                <button type="button" class="btn-card-action" onclick="compartirProductoCatalogo('${escapeJsArg(c.id)}')" style="padding:4px 8px; font-size:11px; background:#DCFCE7; color:#15803D; border-color:#86EFAC;" title="Compartir solo este producto por WhatsApp">
                  <span>📲 Compartir</span>
                </button>
                <button type="button" class="btn-card-action" onclick="editarItemCatalogo('${escapeJsArg(c.id)}')" style="padding:4px 8px; font-size:11px;">
                  <span>✏️ Editar</span>
                </button>
                <button type="button" class="btn-card-action" onclick="eliminarItemCatalogo('${escapeJsArg(c.id)}')" style="padding:4px 8px; font-size:11px; color:var(--danger); border-color:var(--danger-soft);">
                  <span>🗑️</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      `;
      }).join('');
    }

    async function compartirCatalogoOnline() {
      await abrirModalCompartirCatalogo();
    }

    // ==========================================
    // CONFIGURACIÓN DE PERFIL DEL TALLER (PC)
    // ==========================================
    function cambiarTabConfig(tab) {
      ['taller', 'nube', 'seguridad'].forEach(t => {
        const cap = t.charAt(0).toUpperCase() + t.slice(1);
        const btn = document.getElementById(`btnTabConfig${cap}`);
        const sec = document.getElementById(`tabContentConfig${cap}`);
        if (btn) btn.classList.toggle('active', t === tab);
        if (sec) sec.style.display = (t === tab) ? 'block' : 'none';
      });
      const body = document.getElementById('configScrollBody');
      if (body) body.scrollTop = 0;
    }

    function abrirModalConfigPerfil() {
      document.getElementById('confBizNameInp').value = bizProfile.name || '';
      document.getElementById('confOwnerInp').value = bizProfile.owner || '';
      document.getElementById('confPhoneInp').value = bizProfile.phone || '';
      document.getElementById('confNequiInp').value = bizProfile.nequi || '';
      document.getElementById('confDaviplataInp').value = bizProfile.daviplata || '';
      document.getElementById('confBancolombiaInp').value = bizProfile.bancolombia || '';
      document.getElementById('confBrebeInp').value = bizProfile.brebe || '';
      const igInp = document.getElementById('confInstagramInp');
      if (igInp) igInp.value = bizProfile.instagram || '';
      const welInp = document.getElementById('confWelcomeInp');
      if (welInp) welInp.value = bizProfile.welcomeMessage || '';
      actualizarEstadoBackupUI();
      actualizarEstadoSeguridadUI();
      cambiarTabConfig('taller');
      document.getElementById('modalConfigPerfil').style.display = 'flex';
    }

    function cerrarModalConfigPerfil() {
      document.getElementById('modalConfigPerfil').style.display = 'none';
    }

    async function guardarConfigPerfil() {
      bizProfile.name = document.getElementById('confBizNameInp').value.trim() || 'TM Diseños Creativos';
      bizProfile.owner = document.getElementById('confOwnerInp').value.trim();
      bizProfile.phone = document.getElementById('confPhoneInp').value.trim();
      bizProfile.nequi = document.getElementById('confNequiInp').value.trim();
      bizProfile.daviplata = document.getElementById('confDaviplataInp').value.trim();
      bizProfile.bancolombia = document.getElementById('confBancolombiaInp').value.trim();
      bizProfile.brebe = document.getElementById('confBrebeInp').value.trim();
      const igEl = document.getElementById('confInstagramInp');
      if (igEl) bizProfile.instagram = igEl.value.trim();
      const welEl = document.getElementById('confWelcomeInp');
      if (welEl) bizProfile.welcomeMessage = welEl.value.trim();
      bizProfile.updatedAt = new Date().toISOString();

      cerrarModalConfigPerfil();
      actualizarUIStudio();
      await persistirDatosStudio();
      mostrarStudioToast('✓ Ajustes de taller guardados exitosamente');
    }

    // ==========================================
    // STICKER PROFESIONAL DE MEDIOS DE PAGO
    // ==========================================
    function obtenerDatosPagoActuales() {
      const getVal = (id, fallback) => {
        const el = document.getElementById(id);
        return el ? el.value.trim() : (fallback || '').trim();
      };
      return {
        name: getVal('confBizNameInp', bizProfile.name) || 'TM Diseños Creativos',
        owner: getVal('confOwnerInp', bizProfile.owner),
        phone: getVal('confPhoneInp', bizProfile.phone),
        nequi: getVal('confNequiInp', bizProfile.nequi),
        daviplata: getVal('confDaviplataInp', bizProfile.daviplata),
        bancolombia: getVal('confBancolombiaInp', bizProfile.bancolombia),
        brebe: getVal('confBrebeInp', bizProfile.brebe)
      };
    }

    function obtenerListaMediosPago(datos) {
      const items = [];
      if (datos.nequi) {
        items.push({
          label: 'NEQUI',
          value: datos.nequi,
          accent: '#6D28D9',
          soft: '#F3E8FF',
          badge: 'NQ',
          icons: ['img/pagos/Nequi.png', 'img/pagos/nequi.png', 'img/pagos/nequi.jpg', 'img/pagos/nequi.svg']
        });
      }
      if (datos.daviplata) {
        items.push({
          label: 'DAVIPLATA',
          value: datos.daviplata,
          accent: '#B45309',
          soft: '#FEF3C7',
          badge: 'DP',
          icons: ['img/pagos/Daviplata.jpg', 'img/pagos/Daviplata.png', 'img/pagos/daviplata.png', 'img/pagos/daviplata.jpg', 'img/pagos/daviplata.svg']
        });
      }
      if (datos.bancolombia) {
        items.push({
          label: 'BANCOLOMBIA',
          value: datos.bancolombia,
          accent: '#1D4ED8',
          soft: '#DBEAFE',
          badge: 'BC',
          icons: ['img/pagos/Bancolombia.png', 'img/pagos/Bancolombia.jpg', 'img/pagos/bancolombia.png', 'img/pagos/bancolombia.jpg', 'img/pagos/bancolombia.svg']
        });
      }
      if (datos.brebe) {
        items.push({
          label: 'LLAVE BRE-B',
          value: datos.brebe,
          accent: '#15803D',
          soft: '#DCFCE7',
          badge: 'BB',
          icons: ['img/pagos/bre-b-logo.png', 'img/pagos/Brebe.png', 'img/pagos/Brebe.jpg', 'img/pagos/brebe.png', 'img/pagos/brebe.jpg', 'img/pagos/brebe.svg']
        });
      }
      return items;
    }

    function cargarImagenSticker(candidatos) {
      return new Promise((resolve) => {
        const list = Array.isArray(candidatos) ? candidatos : [];
        let idx = 0;
        const next = () => {
          if (idx >= list.length) {
            resolve(null);
            return;
          }
          const src = list[idx++];
          const img = new Image();
          img.onload = () => resolve({ img, src });
          img.onerror = () => next();
          img.src = src;
        };
        next();
      });
    }

    async function abrirModalStickerPagos() {
      const datos = obtenerDatosPagoActuales();
      const medios = obtenerListaMediosPago(datos);
      if (medios.length === 0) {
        mostrarStudioToast('⚠️ Ingresa al menos un medio de pago (Nequi, Daviplata, Bancolombia o Bre-B)');
        return;
      }
      document.getElementById('modalStickerPagos').style.display = 'flex';
      await renderizarStickerMediosPago(datos, medios);
    }

    function cerrarModalStickerPagos() {
      document.getElementById('modalStickerPagos').style.display = 'none';
    }

    function roundRectPath(ctx, x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + w - r, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + r);
      ctx.lineTo(x + w, y + h - r);
      ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      ctx.lineTo(x + r, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - r);
      ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x, y, x + r, y);
      ctx.closePath();
    }

    async function renderizarStickerMediosPago(datos, medios) {
      const canvas = document.getElementById('canvasStickerPagos');
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      const W = canvas.width;
      const H = canvas.height;

      // Precargar íconos locales de medios de pago en paralelo
      const loadedIcons = await Promise.all(
        medios.map((m) => cargarImagenSticker(m.icons))
      );

      // 1. Fondo artesanal cálido degradado
      const bgGrad = ctx.createLinearGradient(0, 0, W, H);
      bgGrad.addColorStop(0, '#FBF7F2');
      bgGrad.addColorStop(0.55, '#F5EAE2');
      bgGrad.addColorStop(1, '#EFE0DC');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, W, H);

      // Círculos decorativos suaves
      ctx.save();
      ctx.fillStyle = 'rgba(212, 165, 165, 0.22)';
      ctx.beginPath();
      ctx.arc(W - 90, 120, 210, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(179, 112, 112, 0.12)';
      ctx.beginPath();
      ctx.arc(110, H - 120, 240, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // 2. Tarjeta principal elevada
      const pad = 64;
      const cardX = pad;
      const cardY = 72;
      const cardW = W - pad * 2;
      const cardH = H - 144;

      ctx.save();
      ctx.shadowColor = 'rgba(92, 74, 62, 0.14)';
      ctx.shadowBlur = 44;
      ctx.shadowOffsetY = 18;
      roundRectPath(ctx, cardX, cardY, cardW, cardH, 46);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.restore();

      // Borde sutil rosa dorado
      roundRectPath(ctx, cardX, cardY, cardW, cardH, 46);
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#E8C4C4';
      ctx.stroke();

      // Banda superior decorativa
      ctx.save();
      roundRectPath(ctx, cardX, cardY, cardW, 24, 24);
      ctx.clip();
      const topGrad = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY);
      topGrad.addColorStop(0, '#B37070');
      topGrad.addColorStop(0.5, '#D4A5A5');
      topGrad.addColorStop(1, '#B37070');
      ctx.fillStyle = topGrad;
      ctx.fillRect(cardX, cardY, cardW, 24);
      ctx.restore();

      // 3. Monograma circular con iniciales del negocio
      const initials = (datos.name || 'ZS')
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map(w => w[0].toUpperCase())
        .join('') || 'ZS';

      const cx = W / 2;
      const emblemY = cardY + 115;
      const embGrad = ctx.createLinearGradient(cx - 56, emblemY - 56, cx + 56, emblemY + 56);
      embGrad.addColorStop(0, '#B37070');
      embGrad.addColorStop(1, '#D4A5A5');
      ctx.save();
      ctx.shadowColor = 'rgba(179, 112, 112, 0.30)';
      ctx.shadowBlur = 24;
      ctx.shadowOffsetY = 10;
      ctx.beginPath();
      ctx.arc(cx, emblemY, 58, 0, Math.PI * 2);
      ctx.fillStyle = embGrad;
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 42px Poppins, "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(initials, cx, emblemY + 2);

      // 4. Nombre del negocio y subtítulo
      ctx.fillStyle = '#5C4A3E';
      ctx.font = '800 46px Poppins, "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      const bizTitle = datos.name.length > 26 ? datos.name.slice(0, 25) + '…' : datos.name;
      ctx.fillText(bizTitle, cx, emblemY + 104);

      // Pill "MEDIOS DE PAGO OFICIALES"
      const pillW = 430;
      const pillH = 44;
      const pillY = emblemY + 138;
      roundRectPath(ctx, cx - pillW / 2, pillY, pillW, pillH, 22);
      ctx.fillStyle = '#F9EBEA';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#E8C4C4';
      ctx.stroke();

      ctx.fillStyle = '#B37070';
      ctx.font = '700 20px Poppins, "Plus Jakarta Sans", sans-serif';
      ctx.fillText('MEDIOS DE PAGO OFICIALES', cx, pillY + pillH / 2 + 1);

      if (datos.owner) {
        ctx.fillStyle = '#8D7768';
        ctx.font = '600 22px Inter, Poppins, sans-serif';
        ctx.fillText(`Titular: ${datos.owner}`, cx, pillY + 76);
      }

      // 5. Tarjetas de medios de pago
      const listStartY = datos.owner ? pillY + 114 : pillY + 86;
      const footerH = 155;
      const availH = (cardY + cardH - footerH) - listStartY;
      const count = medios.length;
      const gap = 22;
      const itemH = Math.min(138, Math.max(106, Math.floor((availH - gap * (count - 1)) / count)));
      const totalListH = count * itemH + (count - 1) * gap;
      let curY = listStartY + Math.max(0, Math.floor((availH - totalListH) / 2));

      const itemX = cardX + 54;
      const itemW = cardW - 108;

      medios.forEach((m, idx) => {
        roundRectPath(ctx, itemX, curY, itemW, itemH, 26);
        ctx.fillStyle = '#FCF9F6';
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = '#EFE2DA';
        ctx.stroke();

        // Insignia lateral: logo oficial si existe, o badge estilizado de respaldo
        const bSize = 80;
        const bX = itemX + 24;
        const bY = curY + (itemH - bSize) / 2;
        const loaded = loadedIcons[idx];

        if (loaded && loaded.img) {
          ctx.save();
          roundRectPath(ctx, bX, bY, bSize, bSize, 20);
          ctx.fillStyle = '#FFFFFF';
          ctx.fill();
          ctx.clip();

          const img = loaded.img;
          const isPng = /\.png$/i.test(loaded.src);
          const padImg = isPng ? 6 : 0;
          const box = bSize - padImg * 2;
          const ratio = Math.min(box / img.naturalWidth, box / img.naturalHeight);
          const drawW = img.naturalWidth * ratio;
          const drawH = img.naturalHeight * ratio;
          const drawX = bX + (bSize - drawW) / 2;
          const drawY = bY + (bSize - drawH) / 2;
          ctx.drawImage(img, drawX, drawY, drawW, drawH);
          ctx.restore();

          roundRectPath(ctx, bX, bY, bSize, bSize, 20);
          ctx.lineWidth = 2;
          ctx.strokeStyle = '#E8DDD5';
          ctx.stroke();
        } else {
          roundRectPath(ctx, bX, bY, bSize, bSize, 20);
          ctx.fillStyle = m.soft;
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = m.accent;
          ctx.stroke();

          ctx.fillStyle = m.accent;
          ctx.font = '800 26px Poppins, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(m.badge, bX + bSize / 2, bY + bSize / 2 + 1);
        }

        // Etiqueta y número de cuenta
        const textX = bX + bSize + 26;
        ctx.textAlign = 'left';
        ctx.fillStyle = m.accent;
        ctx.font = '800 20px Inter, Poppins, sans-serif';
        ctx.fillText(m.label, textX, curY + itemH * 0.34);

        ctx.fillStyle = '#3D2D24';
        const fontSizeVal = m.value.length > 22 ? 28 : 34;
        ctx.font = `800 ${fontSizeVal}px "Plus Jakarta Sans", Poppins, sans-serif`;
        ctx.fillText(m.value, textX, curY + itemH * 0.68);

        curY += itemH + gap;
      });

      // 6. Pie de tarjeta: CTA de comprobante
      const footY = cardY + cardH - 134;
      roundRectPath(ctx, cardX + 54, footY, cardW - 108, 92, 24);
      ctx.fillStyle = '#F9EBEA';
      ctx.fill();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#5C4A3E';
      ctx.font = '700 23px Poppins, sans-serif';
      ctx.fillText('Envíanos tu comprobante de pago por WhatsApp', cx, footY + 32);

      ctx.fillStyle = '#B37070';
      ctx.font = '800 25px "Plus Jakarta Sans", Poppins, sans-serif';
      const footContact = datos.phone ? `WhatsApp: ${datos.phone}` : '¡Gracias por tu confianza!';
      ctx.fillText(footContact, cx, footY + 66);
    }

    function generarTextoMediosPago(datos) {
      const lines = [
        `✨ *${datos.name}*`,
        `💳 *Medios de Pago Oficiales*`,
        ''
      ];
      if (datos.owner) lines.push(`👤 *Titular:* ${datos.owner}`);
      if (datos.nequi) lines.push(`🟣 *Nequi:* ${datos.nequi}`);
      if (datos.daviplata) lines.push(`🟡 *Daviplata:* ${datos.daviplata}`);
      if (datos.bancolombia) lines.push(`🔵 *Bancolombia:* ${datos.bancolombia}`);
      if (datos.brebe) lines.push(`🟢 *Llave Bre-B:* ${datos.brebe}`);
      lines.push('', '📲 Por favor envíanos el comprobante por este medio para confirmar tu pedido. ¡Gracias! 🤍');
      return lines.join('\n');
    }

    function descargarStickerPagos() {
      const canvas = document.getElementById('canvasStickerPagos');
      if (!canvas) return;
      const datos = obtenerDatosPagoActuales();
      const slug = (datos.name || 'ZentraStudio').replace(/[^a-zA-Z0-9]+/g, '_');
      const link = document.createElement('a');
      link.download = `Medios_de_Pago_${slug}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
      mostrarStudioToast('⬇️ Sticker PNG descargado en alta resolución');
    }

    async function copiarTextoMediosPago() {
      const datos = obtenerDatosPagoActuales();
      const text = generarTextoMediosPago(datos);
      try {
        await navigator.clipboard.writeText(text);
        mostrarStudioToast('📋 Datos de pago copiados al portapapeles');
      } catch (_) {
        mostrarStudioToast('⚠️ No se pudo copiar automáticamente');
      }
    }

    async function compartirStickerPagosWhatsApp() {
      const canvas = document.getElementById('canvasStickerPagos');
      if (!canvas) return;
      const datos = obtenerDatosPagoActuales();
      const text = generarTextoMediosPago(datos);
      const slug = (datos.name || 'ZentraStudio').replace(/[^a-zA-Z0-9]+/g, '_');

      // En móviles compatibles con Web Share API (archivos), comparte el Sticker PNG directo a WhatsApp
      try {
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
        if (blob && navigator.canShare) {
          const file = new File([blob], `Medios_de_Pago_${slug}.png`, { type: 'image/png' });
          if (navigator.canShare({ files: [file] })) {
            await navigator.share({
              title: `Medios de Pago - ${datos.name}`,
              text: text,
              files: [file]
            });
            mostrarStudioToast('✨ Sticker compartido exitosamente');
            return;
          }
        }
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }

      // Fallback para PC: descarga el Sticker PNG y abre WhatsApp con el mensaje listo
      descargarStickerPagos();
      const waUrl = `https://wa.me/?text=${encodeURIComponent(text)}`;
      window.open(waUrl, '_blank');
      mostrarStudioToast('📲 Sticker descargado y WhatsApp abierto (adjunta la imagen)');
    }

    // ==========================================
    // PERSISTENCIA Y SINCRONIZACIÓN CLOUD
    // ==========================================
    async function persistirDatosStudio() {
      actualizarIndicadorSync('Guardando...');

      // 1. Guardar localmente en espacio aislado de ZentraStudio
      try {
        localStorage.setItem(`${STUDIO_LS_PREFIX}projects_${currentBizId}`, JSON.stringify(projects));
        localStorage.setItem(`${STUDIO_LS_PREFIX}tasks_${currentBizId}`, JSON.stringify(tasks));
        localStorage.setItem(`${STUDIO_LS_PREFIX}catalog_${currentBizId}`, JSON.stringify(catalog));
        localStorage.setItem(`${STUDIO_LS_PREFIX}clients_${currentBizId}`, JSON.stringify(clients));
        localStorage.setItem(`${STUDIO_LS_PREFIX}finances_${currentBizId}`, JSON.stringify(finances));
        localStorage.setItem(`${STUDIO_LS_PREFIX}caja_${currentBizId}`, JSON.stringify(cajaDiaria));
        localStorage.setItem(`${STUDIO_LS_PREFIX}profile_${currentBizId}`, JSON.stringify(bizProfile));
      } catch (_) {}

      // 2. Guardar exclusivamente en colecciones independientes de ZentraStudio
      if (fbDb && currentBizId) {
        try {
          const nowIso = new Date().toISOString();
          const cleanPayload = JSON.parse(JSON.stringify({
            id: currentBizId,
            app: 'ZentraStudio',
            bizProfile: bizProfile,
            projectsData: projects,
            tasks: tasks,
            catalogItems: catalog,
            clients: clients,
            finances: finances,
            cajaDiaria: cajaDiaria,
            updatedAt: nowIso
          }));
          await fbDb.collection(STUDIO_COLL_TALLERES).doc(currentBizId).set(cleanPayload, { merge: true });

          const visibles = (catalog || []).filter(it => it && it.visible !== false);
          const publicCatalogPayload = JSON.parse(JSON.stringify({
            bizId: currentBizId,
            app: 'ZentraStudio',
            theme: 'nude_blush',
            name: bizProfile.name || 'Zentra Studio',
            owner: bizProfile.owner || '',
            phone: bizProfile.phone || '',
            nequi: bizProfile.nequi || '',
            daviplata: bizProfile.daviplata || '',
            bancolombia: bizProfile.bancolombia || '',
            brebe: bizProfile.brebe || '',
            instagram: bizProfile.instagram || '',
            welcomeTitle: bizProfile.welcomeTitle || '¡Bienvenido al Mundo de la Papelería Creativa!',
            welcomeMessage: bizProfile.welcomeMessage || '',
            logo: bizProfile.logo || '',
            catalog: visibles.map((it, idx) => {
              const imgs = Array.isArray(it.images) && it.images.length
                ? it.images.filter(Boolean).slice(0, 3)
                : (it.photo || it.image ? [it.photo || it.image] : []);
              return {
                id: it.id || ('cat_' + idx),
                name: it.name || 'Creación',
                price: Number(it.price || 0),
                category: it.category || it.cat || 'Taller',
                desc: it.desc || it.description || '',
                prepTime: it.prepTime || '',
                photo: imgs[0] || '',
                images: imgs
              };
            }),
            updatedAt: nowIso
          }));
          await fbDb.collection(STUDIO_COLL_CATALOGOS).doc(currentBizId).set(publicCatalogPayload, { merge: true });
        } catch (err) {
          console.warn('Error guardando en Firestore (ZentraStudio):', err);
        }
      }

      actualizarIndicadorSync('Sincronizado');
    }

    async function sincronizarConNube() {
      mostrarStudioToast('⏳ Sincronizando con Cloud Firestore...');
      await persistirDatosStudio();
      mostrarStudioToast('☁️ Taller 100% sincronizado en la nube');
    }

    function actualizarIndicadorSync(texto) {
      const txt = document.getElementById('syncText');
      if (txt) txt.innerText = texto;
    }

    function mostrarStudioToast(msg) {
      const t = document.getElementById('studioToast');
      if (!t) return;
      t.innerText = msg;
      t.classList.add('show');
      setTimeout(() => t.classList.remove('show'), 2800);
    }

    // ==========================================
    // COPIAS DE SEGURIDAD (BACKUP Y RESTAURACIÓN)
    // ==========================================
    let backupPendienteRestaurar = null;

    function getLastBackupKey() {
      return `${STUDIO_LS_PREFIX}last_backup_${currentBizId}`;
    }

    function getPreRestoreKey() {
      return `${STUDIO_LS_PREFIX}pre_restore_${currentBizId}`;
    }

    function actualizarEstadoBackupUI() {
      const badge = document.getElementById('lblUltimoBackupBadge');
      const btnUndo = document.getElementById('btnDeshacerRestauracion');
      const lastIso = localStorage.getItem(getLastBackupKey());

      if (badge) {
        if (!lastIso) {
          badge.innerText = 'Sin respaldo aún';
          badge.style.color = '#B45309';
          badge.style.background = '#FEF3C7';
        } else {
          const dt = new Date(lastIso);
          const diffDays = Math.floor((Date.now() - dt.getTime()) / (1000 * 3600 * 24));
          const formatted = dt.toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' });
          if (diffDays >= 7) {
            badge.innerText = `⚠️ Hace ${diffDays}d (${formatted})`;
            badge.style.color = '#B45309';
            badge.style.background = '#FEF3C7';
          } else {
            badge.innerText = `✓ ${formatted}`;
            badge.style.color = '#15803D';
            badge.style.background = '#DCFCE7';
          }
        }
      }

      if (btnUndo) {
        const hasUndo = Boolean(localStorage.getItem(getPreRestoreKey()));
        btnUndo.style.display = hasUndo ? 'flex' : 'none';
      }
    }

    async function construirPaqueteBackup() {
      const data = JSON.parse(JSON.stringify({
        bizProfile,
        projects,
        tasks,
        catalog,
        clients,
        finances,
        cajaDiaria
      }));
      const checksum = await sha256Hex(JSON.stringify(data));
      return {
        app: 'ZentraStudio',
        schemaVersion: 1,
        bizId: currentBizId,
        exportedAt: new Date().toISOString(),
        checksum,
        counts: {
          projects: Array.isArray(projects) ? projects.length : 0,
          clients: Array.isArray(clients) ? clients.length : 0,
          catalog: Array.isArray(catalog) ? catalog.length : 0,
          tasks: Array.isArray(tasks) ? tasks.length : 0,
          finances: Array.isArray(finances) ? finances.length : 0
        },
        data
      };
    }

    function generarNombreArchivoBackup() {
      const slug = (bizProfile.name || 'ZentraStudio').replace(/[^a-zA-Z0-9]+/g, '_');
      const fecha = new Date().toISOString().slice(0, 10);
      return `ZentraStudio_Backup_${slug}_${fecha}.json`;
    }

    async function descargarBackupStudio() {
      try {
        const pkg = await construirPaqueteBackup();
        const jsonStr = JSON.stringify(pkg, null, 2);
        const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = generarNombreArchivoBackup();
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1500);

        localStorage.setItem(getLastBackupKey(), pkg.exportedAt);
        actualizarEstadoBackupUI();
        mostrarStudioToast('💾 Copia de seguridad descargada con verificación SHA-256');
      } catch (err) {
        console.error('Error generando backup:', err);
        mostrarStudioToast('⚠️ No se pudo generar la copia de seguridad');
      }
    }

    async function compartirBackupStudio() {
      try {
        const pkg = await construirPaqueteBackup();
        const jsonStr = JSON.stringify(pkg, null, 2);
        const fileName = generarNombreArchivoBackup();
        const file = new File([jsonStr], fileName, { type: 'application/json' });

        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: `Backup Zentra Studio - ${bizProfile.name || 'Taller'}`,
            text: `Copia de seguridad de Zentra Studio (${new Date().toLocaleDateString('es-CO')})`,
            files: [file]
          });
          localStorage.setItem(getLastBackupKey(), pkg.exportedAt);
          actualizarEstadoBackupUI();
          mostrarStudioToast('📲 Copia de seguridad compartida');
          return;
        }
        // Fallback PC: descarga normal
        await descargarBackupStudio();
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        await descargarBackupStudio();
      }
    }

    async function seleccionarArchivoBackup(event) {
      const input = event.target;
      const file = input && input.files && input.files[0];
      if (!file) return;

      try {
        const text = await file.text();
        const parsed = JSON.parse(text);

        if (!parsed || parsed.app !== 'ZentraStudio' || !parsed.data || typeof parsed.data !== 'object') {
          mostrarStudioToast('❌ Archivo inválido: no corresponde a un backup de Zentra Studio');
          input.value = '';
          return;
        }

        // Verificar integridad SHA-256 si viene incluido
        if (parsed.checksum) {
          const expected = await sha256Hex(JSON.stringify(parsed.data));
          if (expected !== parsed.checksum) {
            mostrarStudioToast('❌ El archivo de backup está alterado o corrupto (checksum inválido)');
            input.value = '';
            return;
          }
        }

        const d = parsed.data;
        if (!Array.isArray(d.projects) || !Array.isArray(d.catalog) || !Array.isArray(d.clients)) {
          mostrarStudioToast('❌ El backup está incompleto y no puede restaurarse');
          input.value = '';
          return;
        }

        backupPendienteRestaurar = parsed;
        const preview = document.getElementById('backupPreviewBox');
        const fechaTxt = parsed.exportedAt
          ? new Date(parsed.exportedAt).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' })
          : 'Desconocida';
        const bizNameTxt = (d.bizProfile && d.bizProfile.name) || 'Taller Zentra Studio';

        if (preview) {
          preview.innerHTML = `
            <div style="font-weight:800; font-size:13.5px; color:var(--text); margin-bottom:4px;">🎨 ${escapeHtml(bizNameTxt)}</div>
            <div style="font-size:11px; color:var(--text-muted); margin-bottom:10px;">
              Fecha del respaldo: <b>${escapeHtml(fechaTxt)}</b> • Integridad: <b style="color:var(--success);">✓ SHA-256 OK</b>
            </div>
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:6px; font-size:11.5px;">
              <div style="background:#FFFFFF; border:1px solid var(--border); border-radius:10px; padding:6px 10px;">📋 Proyectos: <b>${d.projects.length}</b></div>
              <div style="background:#FFFFFF; border:1px solid var(--border); border-radius:10px; padding:6px 10px;">👤 Clientes: <b>${d.clients.length}</b></div>
              <div style="background:#FFFFFF; border:1px solid var(--border); border-radius:10px; padding:6px 10px;">🛍️ Catálogo: <b>${d.catalog.length}</b></div>
              <div style="background:#FFFFFF; border:1px solid var(--border); border-radius:10px; padding:6px 10px;">✅ Tareas: <b>${Array.isArray(d.tasks) ? d.tasks.length : 0}</b></div>
              <div style="background:#FFFFFF; border:1px solid var(--border); border-radius:10px; padding:6px 10px; grid-column:1/-1;">💰 Movimientos financieros: <b>${Array.isArray(d.finances) ? d.finances.length : 0}</b></div>
            </div>
          `;
        }

        document.getElementById('modalRestaurarBackup').style.display = 'flex';
      } catch (err) {
        console.error('Error leyendo backup:', err);
        mostrarStudioToast('❌ No se pudo leer el archivo JSON');
      } finally {
        input.value = '';
      }
    }

    function cerrarModalRestaurarBackup() {
      backupPendienteRestaurar = null;
      document.getElementById('modalRestaurarBackup').style.display = 'none';
    }

    async function confirmarRestauracionBackup() {
      if (!backupPendienteRestaurar || !backupPendienteRestaurar.data) return;

      // 1. Guardar snapshot automático previo por si el usuario quiere deshacer
      try {
        const preSnapshot = await construirPaqueteBackup();
        localStorage.setItem(getPreRestoreKey(), JSON.stringify(preSnapshot));
      } catch (_) {}

      // 2. Aplicar datos del backup validado
      const d = backupPendienteRestaurar.data;
      if (d.bizProfile && typeof d.bizProfile === 'object') {
        bizProfile = { ...bizProfile, ...d.bizProfile };
      }
      projects = Array.isArray(d.projects) ? d.projects : [];
      tasks = Array.isArray(d.tasks) ? d.tasks : [];
      catalog = Array.isArray(d.catalog) ? d.catalog : [];
      clients = Array.isArray(d.clients) ? d.clients : [];
      finances = Array.isArray(d.finances) ? d.finances : [];
      if (d.cajaDiaria && typeof d.cajaDiaria === 'object') {
        cajaDiaria = normalizarCajaDiaria(d.cajaDiaria);
      }

      cerrarModalRestaurarBackup();
      cerrarModalConfigPerfil();
      actualizarUIStudio();
      await persistirDatosStudio();
      mostrarStudioToast('✅ Backup restaurado y sincronizado en la nube');
    }

    async function deshacerUltimaRestauracion() {
      const raw = localStorage.getItem(getPreRestoreKey());
      if (!raw) {
        mostrarStudioToast('No hay un punto de restauración previo disponible');
        return;
      }
      try {
        const prev = JSON.parse(raw);
        if (!prev || !prev.data) return;
        const d = prev.data;
        if (d.bizProfile) bizProfile = { ...bizProfile, ...d.bizProfile };
        projects = Array.isArray(d.projects) ? d.projects : [];
        tasks = Array.isArray(d.tasks) ? d.tasks : [];
        catalog = Array.isArray(d.catalog) ? d.catalog : [];
        clients = Array.isArray(d.clients) ? d.clients : [];
        finances = Array.isArray(d.finances) ? d.finances : [];
        if (d.cajaDiaria) cajaDiaria = normalizarCajaDiaria(d.cajaDiaria);

        localStorage.removeItem(getPreRestoreKey());
        actualizarEstadoBackupUI();
        actualizarUIStudio();
        await persistirDatosStudio();
        mostrarStudioToast('↩️ Se restauró el estado anterior al backup');
      } catch (err) {
        console.error('Error al deshacer restauración:', err);
        mostrarStudioToast('⚠️ No se pudo deshacer la restauración');
      }
    }

    // ==========================================
    // SEGURIDAD: PIN DE PROPIETARIO Y LIMPIEZA LOCAL
    // ==========================================
    let pinIntentosFallidos = 0;
    let pinBloqueoHasta = 0;

    function getPinSalt() {
      return `zentra_studio_pin_v1_${currentBizId}_`;
    }

    async function hashPin(pin) {
      return sha256Hex(getPinSalt() + String(pin).trim());
    }

    function actualizarEstadoSeguridadUI() {
      const tienePin = Boolean(bizProfile && bizProfile.securityPinHash);
      const badge = document.getElementById('lblPinStatusBadge');
      const lblBtn = document.getElementById('lblBtnConfigPin');
      const btnLock = document.getElementById('btnBloquearAhora');

      if (badge) {
        if (tienePin) {
          badge.innerText = '✓ PIN Activo';
          badge.style.color = '#15803D';
          badge.style.background = '#DCFCE7';
        } else {
          badge.innerText = 'Sin PIN activo';
          badge.style.color = '#B45309';
          badge.style.background = '#FEF3C7';
        }
      }
      if (lblBtn) lblBtn.innerText = tienePin ? 'Cambiar PIN' : 'Activar PIN';
      if (btnLock) btnLock.style.display = tienePin ? 'flex' : 'none';
    }

    function abrirModalConfigPin() {
      const tienePin = Boolean(bizProfile && bizProfile.securityPinHash);
      const grpActual = document.getElementById('grpPinActual');
      const btnQuitar = document.getElementById('btnQuitarPin');
      if (grpActual) grpActual.style.display = tienePin ? 'block' : 'none';
      if (btnQuitar) btnQuitar.style.display = tienePin ? 'inline-flex' : 'none';

      const ids = ['inpPinActual', 'inpPinNuevo', 'inpPinConfirmar'];
      ids.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
      });
      document.getElementById('modalConfigPin').style.display = 'flex';
    }

    function cerrarModalConfigPin() {
      document.getElementById('modalConfigPin').style.display = 'none';
    }

    async function guardarPinSeguridad() {
      const tienePin = Boolean(bizProfile && bizProfile.securityPinHash);
      const pinActual = (document.getElementById('inpPinActual')?.value || '').trim();
      const pinNuevo = (document.getElementById('inpPinNuevo')?.value || '').trim();
      const pinConf = (document.getElementById('inpPinConfirmar')?.value || '').trim();

      if (tienePin) {
        const actualHash = await hashPin(pinActual);
        if (actualHash !== bizProfile.securityPinHash) {
          mostrarStudioToast('❌ El PIN actual es incorrecto');
          return;
        }
      }

      if (!/^\d{4,6}$/.test(pinNuevo)) {
        mostrarStudioToast('⚠️ El PIN debe tener entre 4 y 6 dígitos numéricos');
        return;
      }

      if (pinNuevo !== pinConf) {
        mostrarStudioToast('⚠️ Los PIN ingresados no coinciden');
        return;
      }

      bizProfile.securityPinHash = await hashPin(pinNuevo);
      sessionStorage.setItem(`zentra_pin_unlocked_${currentBizId}`, '1');
      cerrarModalConfigPin();
      actualizarEstadoSeguridadUI();
      await persistirDatosStudio();
      mostrarStudioToast('🔐 PIN de seguridad activado correctamente');
    }

    async function quitarPinSeguridad() {
      const pinActual = (document.getElementById('inpPinActual')?.value || '').trim();
      if (bizProfile.securityPinHash) {
        const actualHash = await hashPin(pinActual);
        if (actualHash !== bizProfile.securityPinHash) {
          mostrarStudioToast('❌ Ingresa tu PIN actual para poder desactivarlo');
          return;
        }
      }
      delete bizProfile.securityPinHash;
      sessionStorage.removeItem(`zentra_pin_unlocked_${currentBizId}`);
      cerrarModalConfigPin();
      actualizarEstadoSeguridadUI();
      await persistirDatosStudio();
      mostrarStudioToast('🔓 PIN de acceso desactivado');
    }

    function verificarBloqueoPinAlIniciar() {
      if (!bizProfile || !bizProfile.securityPinHash) return;
      const unlocked = sessionStorage.getItem(`zentra_pin_unlocked_${currentBizId}`) === '1';
      if (!unlocked) {
        bloquearPantallaStudio();
      }
    }

    function bloquearPantallaStudio() {
      if (!bizProfile || !bizProfile.securityPinHash) {
        mostrarStudioToast('Activa un PIN primero para bloquear la pantalla');
        return;
      }
      sessionStorage.removeItem(`zentra_pin_unlocked_${currentBizId}`);
      cerrarModalConfigPerfil();
      const lbl = document.getElementById('lblLockBizName');
      if (lbl) lbl.innerText = bizProfile.name || 'Zentra Studio';
      const inp = document.getElementById('inpPinDesbloqueo');
      if (inp) inp.value = '';
      const errEl = document.getElementById('lblPinErrorMsg');
      if (errEl) errEl.innerText = '';
      document.getElementById('pinLockOverlay').style.display = 'flex';
      setTimeout(() => inp?.focus(), 100);
    }

    async function validarDesbloqueoPin() {
      const errEl = document.getElementById('lblPinErrorMsg');
      const now = Date.now();
      if (pinBloqueoHasta > now) {
        const secs = Math.ceil((pinBloqueoHasta - now) / 1000);
        if (errEl) errEl.innerText = `Demasiados intentos. Espera ${secs}s.`;
        return;
      }

      const inp = document.getElementById('inpPinDesbloqueo');
      const pinVal = (inp?.value || '').trim();
      const hash = await hashPin(pinVal);

      if (hash === bizProfile.securityPinHash) {
        pinIntentosFallidos = 0;
        pinBloqueoHasta = 0;
        sessionStorage.setItem(`zentra_pin_unlocked_${currentBizId}`, '1');
        document.getElementById('pinLockOverlay').style.display = 'none';
        if (inp) inp.value = '';
        mostrarStudioToast('🔓 Taller desbloqueado');
      } else {
        pinIntentosFallidos++;
        if (pinIntentosFallidos >= 5) {
          pinBloqueoHasta = Date.now() + 30000;
          pinIntentosFallidos = 0;
          if (errEl) errEl.innerText = '5 intentos fallidos. Bloqueado por 30 segundos.';
        } else {
          if (errEl) errEl.innerText = `PIN incorrecto (${5 - pinIntentosFallidos} intento(s) restantes)`;
        }
        if (inp) {
          inp.value = '';
          inp.focus();
        }
      }
    }

    async function cerrarSesionYLimpiarLocal() {
      const ok = confirm(
        '¿Cerrar sesión y limpiar los datos locales de este navegador?\n\n' +
        'Tus datos en la nube (Firebase) NO se borrarán. Úsalo si estás en un computador compartido.'
      );
      if (!ok) return;

      const keys = [
        `${STUDIO_LS_PREFIX}projects_${currentBizId}`,
        `${STUDIO_LS_PREFIX}tasks_${currentBizId}`,
        `${STUDIO_LS_PREFIX}catalog_${currentBizId}`,
        `${STUDIO_LS_PREFIX}clients_${currentBizId}`,
        `${STUDIO_LS_PREFIX}finances_${currentBizId}`,
        `${STUDIO_LS_PREFIX}caja_${currentBizId}`,
        `${STUDIO_LS_PREFIX}profile_${currentBizId}`,
        `${STUDIO_LS_PREFIX}web_orders_${currentBizId}`,
        getLastBackupKey(),
        getPreRestoreKey()
      ];
      keys.forEach(k => localStorage.removeItem(k));
      sessionStorage.removeItem(`zentra_pin_unlocked_${currentBizId}`);

      if (fbAuth && fbAuth.currentUser) {
        try { await fbAuth.signOut(); } catch (_) {}
      }

      mostrarStudioToast('🚪 Datos locales eliminados. Recargando...');
      setTimeout(() => location.reload(), 900);
    }

// Registro PWA Service Worker
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
