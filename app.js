function getContent() {
  return document.getElementById("content");
}

// Escapa texto antes de meterlo en innerHTML (datos que vienen de clientes)
function esc(str) {
  return String(str ?? "").replace(/[&<>"']/g, (m) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[m]));
}

// Precio que se cobra hoy: misma regla que la web (cotizar_reserva en Supabase).
function precioVigente(p) {
  const adulto = parseFloat(p.adulto) || 0;
  const nino = parseFloat(p.nino) || 0;
  const promoAdulto = parseFloat(p.precio_promo_adulto) || 0;
  if (!p.en_promocion || promoAdulto <= 0) return { adulto, nino };
  return { adulto: promoAdulto, nino: parseFloat(p.precio_promo_nino) || nino };
}

// Total sin descuento. precio_grupo = { precio, personas incluidas, extra por persona de más, maximo }
function totalPersonas(producto, adultos, ninos) {
  const g = producto.precio_grupo;
  if (g) return g.precio + Math.max(0, adultos + ninos - g.personas) * g.extra;
  const precio = precioVigente(producto);
  return adultos * precio.adulto + ninos * precio.nino;
}

// Si la excursión tiene límite de reservas y ese horario (o día) ya está lleno, pide confirmación.
async function confirmaCupo(producto, fecha, hora, excluirId = null) {
  if (!producto?.limite_reservas || !fecha) return true;
  const { data: ocupadas, error } = await supabaseClient.rpc("reservas_ocupadas", {
    p_producto: producto.id, p_fecha: fecha, p_hora: hora || "", p_excluir_panel: excluirId
  });
  if (error) {
    console.error("Error contando reservas:", error);
    return confirm("No se pudo comprobar el límite de reservas. ¿Guardar igual?");
  }
  if (ocupadas < producto.limite_reservas) return true;
  const cuando = Array.isArray(producto.horarios) && producto.horarios.length ? `el ${fecha} a las ${hora || "-"}` : `el ${fecha}`;
  return confirm(`${producto.nombre} ya tiene ${ocupadas} de ${producto.limite_reservas} reservas ${cuando} ⚠️\n\n¿Guardar igual?`);
}

// Avisa si la reserva pasa del máximo de personas del grupo.
function pasaDelMaximo(producto, personas) {
  const maximo = producto?.precio_grupo?.maximo;
  if (!maximo || personas <= maximo) return false;
  alert(`El máximo es de ${maximo} personas por bote ⚠️`);
  return true;
}

// Excursiones que se cobran por buggy: producto.precios_buggy = { personas en el buggy: precio del buggy }
// y reserva.buggies = { personas en el buggy: cantidad }.
function buggiesTexto(buggies, ingles = false) {
  return Object.entries(buggies || {})
    .filter(([, n]) => n > 0)
    .map(([size, n]) => ingles
      ? `${n} ${n == 1 ? "buggy" : "buggies"} (${size} ${size == 1 ? "rider" : "riders"}${n == 1 ? "" : " each"})`
      : `${n} ${n == 1 ? "buggy" : "buggies"} de ${size} pers.`)
    .join(", ");
}

function buggiesCamposHtml(precios, buggies) {
  return `
    <div style="border:1px solid #334155; border-radius:10px; padding:10px;">
      <strong>🏎️ ¿Cuántos buggies?</strong>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-top:8px;">
        ${Object.entries(precios).map(([size, precio]) => `
          <label>Buggy de ${esc(size)} pers. ($${esc(precio)})
            <input type="number" data-buggy="${esc(size)}" min="0" max="30" value="${esc(buggies?.[size] || 0)}">
          </label>`).join("")}
      </div>
      <small>Los niños mayores de 3 años cuentan como una persona.</small>
    </div>`;
}

// Lee los campos de arriba. null si no hay ninguno en pantalla o están todos a cero.
function leerBuggies(precios) {
  const buggies = {};
  let personas = 0;
  let total = 0;
  document.querySelectorAll("[data-buggy]").forEach(input => {
    const n = parseInt(input.value) || 0;
    if (n <= 0) return;
    const size = input.dataset.buggy;
    buggies[size] = n;
    personas += n * size;
    total += n * (Number(precios?.[size]) || 0);
  });
  return personas ? { buggies, personas, total } : null;
}

// Un horario puede tener un pickup (texto) o varios (lista): siempre devuelve lista.
function listaPickups(valor) {
  return (Array.isArray(valor) ? valor : [valor])
    .map(v => String(v ?? "").trim())
    .filter(Boolean);
}

function safeId(text) {
  return String(text || "").replace(/\s+/g, "_").replace(/[^\w]/g, "");
}

function slugify(text) {
  return String(text || "")
    .toLowerCase()
    .normalize("NFD").replace(/[̀-ͯ]/g, "") // quita acentos
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// Lista de líneas no vacías, a partir de un textarea (una por línea)
function lineasA(texto) {
  return String(texto || "")
    .split("\n")
    .map(l => l.trim())
    .filter(Boolean);
}

// Lista separada por comas
function comasA(texto) {
  return String(texto || "")
    .split(",")
    .map(l => l.trim())
    .filter(Boolean);
}

// Párrafos separados por línea en blanco
function parrafosA(texto) {
  return String(texto || "")
    .split(/\n\s*\n/)
    .map(l => l.trim())
    .filter(Boolean);
}

// =======================
// 📝 CAMPOS DE CONTENIDO (para plantilla dinámica tour.html)
// =======================
function renderContenidoFields(prefix, c) {
  c = c && typeof c === "object" ? c : {};
  return `
    <div style="border-top:1px dashed #334155; margin-top:14px; padding-top:14px;">
      <h4 style="margin:0 0 10px 0; color:#e2e8f0;">📝 Contenido de la página (web)</h4>

      <label style="font-size:13px; color:#94a3b8;">Subtítulo</label>
      <input type="text" id="c-subtitulo-${prefix}" value="${(c.subtitulo || "").replace(/"/g, "&quot;")}" placeholder="Frase corta debajo del título">

      <label style="font-size:13px; color:#94a3b8;">Aviso de urgencia</label>
      <input type="text" id="c-urgency-${prefix}" value="${(c.urgency || "").replace(/"/g, "&quot;")}" placeholder="Ej: ⚠️ Cupos limitados">

      <div style="display:grid; grid-template-columns:1fr 2fr; gap:10px;">
        <div>
          <label style="font-size:13px; color:#94a3b8;">Calificación (1-5)</label>
          <input type="number" step="0.1" min="0" max="5" id="c-rating-${prefix}" value="${c.rating || ""}" placeholder="Ej: 4.5">
        </div>
        <div>
          <label style="font-size:13px; color:#94a3b8;">Texto junto a la calificación</label>
          <input type="text" id="c-rating-label-${prefix}" value="${(c.rating_label || "").replace(/"/g, "&quot;")}" placeholder="Ej: (popular choice)">
        </div>
      </div>

      <label style="font-size:13px; color:#94a3b8;">Insignias (separadas por coma)</label>
      <input type="text" id="c-badges-${prefix}" value="${(Array.isArray(c.badges) ? c.badges.join(", ") : "")}" placeholder="Ej: 🔥 Best Seller, 🌴 Most Popular">

      <label style="font-size:13px; color:#94a3b8;">Info rápida (separada por coma)</label>
      <input type="text" id="c-quickinfo-${prefix}" value="${(Array.isArray(c.quick_info) ? c.quick_info.join(", ") : "")}" placeholder="Ej: ⏱ Full day, 🚐 Hotel pickup included">

      <label style="font-size:13px; color:#94a3b8;">Highlights (uno por línea)</label>
      <textarea id="c-highlights-${prefix}" rows="4" placeholder="Un punto destacado por línea">${(Array.isArray(c.highlights) ? c.highlights.join("\n") : "")}</textarea>

      <label style="font-size:13px; color:#94a3b8;">Descripción / About (párrafos separados por línea en blanco)</label>
      <textarea id="c-about-${prefix}" rows="5" placeholder="Un párrafo, línea en blanco, otro párrafo...">${(Array.isArray(c.about) ? c.about.join("\n\n") : "")}</textarea>

      <label style="font-size:13px; color:#94a3b8;">Qué incluye (uno por línea)</label>
      <textarea id="c-incluye-${prefix}" rows="4" placeholder="Un ítem por línea">${(Array.isArray(c.incluye) ? c.incluye.join("\n") : "")}</textarea>

      <label style="font-size:13px; color:#94a3b8;">No incluye (uno por línea)</label>
      <textarea id="c-no-incluye-${prefix}" rows="3" placeholder="Un ítem por línea">${(Array.isArray(c.no_incluye) ? c.no_incluye.join("\n") : "")}</textarea>

      <label style="font-size:13px; color:#94a3b8;">Good to know (uno por línea)</label>
      <textarea id="c-good-${prefix}" rows="3" placeholder="Un ítem por línea">${(Array.isArray(c.good_to_know) ? c.good_to_know.join("\n") : "")}</textarea>
    </div>
  `;
}

// Lee los campos de contenido del formulario y arma el objeto "contenido".
// whyBookExistente se conserva tal cual (esa sección no tiene UI propia todavía).
function leerContenidoFields(prefix, whyBookExistente) {
  const rating = parseFloat(document.getElementById(`c-rating-${prefix}`)?.value);
  return {
    subtitulo: document.getElementById(`c-subtitulo-${prefix}`)?.value.trim() || "",
    urgency: document.getElementById(`c-urgency-${prefix}`)?.value.trim() || "",
    rating: isNaN(rating) ? null : rating,
    rating_label: document.getElementById(`c-rating-label-${prefix}`)?.value.trim() || "",
    badges: comasA(document.getElementById(`c-badges-${prefix}`)?.value),
    quick_info: comasA(document.getElementById(`c-quickinfo-${prefix}`)?.value),
    highlights: lineasA(document.getElementById(`c-highlights-${prefix}`)?.value),
    about: parrafosA(document.getElementById(`c-about-${prefix}`)?.value),
    incluye: lineasA(document.getElementById(`c-incluye-${prefix}`)?.value),
    no_incluye: lineasA(document.getElementById(`c-no-incluye-${prefix}`)?.value),
    good_to_know: lineasA(document.getElementById(`c-good-${prefix}`)?.value),
    why_book: Array.isArray(whyBookExistente) ? whyBookExistente : []
  };
}

// =======================
// ☁️ SUPABASE
// =======================
const SUPABASE_URL = "https://gqurgezuuytxrcmudnik.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImdxdXJnZXp1dXl0eHJjbXVkbmlrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQ2MTAyMjIsImV4cCI6MjA5MDE4NjIyMn0.1EW73snm3LvXPW0jK-g_-Klze0FyIbXI4dzv0J2XGr4";

let supabaseClient = null;

if (typeof supabase !== "undefined" && SUPABASE_URL && SUPABASE_ANON_KEY) {
  supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  console.log("Supabase conectado ✅");
} else {
  console.warn("Supabase no está configurado.");
}

// =======================
// 📧 NOTIFICACIONES POR CORREO (Zoho, vía Edge Function)
// =======================
// La función lee la reserva en la base de datos y arma el voucher:
// aquí solo se manda tipo ("nueva" | "voucher" | "editada" | "cancelada"),
// fuente ("panel" = tabla reservas, "web" = tabla reservations) e id.
// No detiene ni rompe el guardado si el correo falla. Devuelve true/false.
// Tras editar: pregunta si se avisa al cliente y devuelve el texto para el mensaje final.
async function avisarCambio(tipo, fuente, id, email) {
  if (!email) return "\n(Sin email: no se avisó al cliente)";
  const que = tipo === "cancelada" ? "el aviso de cancelación" : "el voucher actualizado";
  if (!confirm(`¿Enviar ${que} a ${email}?`)) return "\n(No se envió correo)";
  return await notificarCliente(tipo, fuente, id)
    ? `\nCorreo enviado a ${email} ✉️`
    : "\n⚠️ El correo NO se pudo enviar. Usa el botón ✉️ para reintentarlo.";
}

async function notificarCliente(tipo, fuente, id) {
  try {
    const { data, error } = await supabaseClient.functions.invoke("notificar-reserva", {
      body: { tipo, fuente, id }
    });
    if (error) throw error;
    console.log("Notificación enviada:", data);
    return !!data?.ok;
  } catch (err) {
    console.error("No se pudo enviar la notificación al cliente:", err);
    return false;
  }
}

// =======================
// 🔐 LOGIN / LOGOUT
// =======================
async function login() {
  // El campo "username" del formulario ahora debe contener el EMAIL
  // (el que se usó para crear la cuenta en Supabase Auth).
  const email = document.getElementById("username")?.value.trim();
  const pass = document.getElementById("password")?.value.trim();
  const loginError = document.getElementById("loginError");

  try {
    if (!supabaseClient) throw new Error("Supabase no está conectado");

    const { data: authData, error: authError } = await supabaseClient.auth.signInWithPassword({
      email,
      password: pass,
    });

    if (authError || !authData?.user) {
      if (loginError) loginError.style.display = "block";
      return;
    }

    const { data: perfil, error: perfilError } = await supabaseClient
      .from("perfiles")
      .select("*")
      .eq("id", authData.user.id)
      .single();

    if (perfilError || !perfil) {
      // Tiene cuenta en Auth pero no tiene perfil asignado -> sin acceso al panel
      await supabaseClient.auth.signOut();
      if (loginError) {
        loginError.style.display = "block";
        loginError.textContent = "Esta cuenta no tiene acceso al panel.";
      }
      return;
    }

    localStorage.setItem("currentUser", JSON.stringify(perfil));

    if (loginError) loginError.style.display = "none";
    document.getElementById("loginScreen").style.display = "none";
    document.getElementById("app").style.display = "flex";

    mostrarReservas();
  } catch (err) {
    console.error("Error en login:", err);
    if (loginError) loginError.style.display = "block";
  }
}

async function logout() {
  await supabaseClient.auth.signOut();
  localStorage.removeItem("currentUser");

  document.getElementById("app").style.display = "none";
  document.getElementById("loginScreen").style.display = "flex";

  const username = document.getElementById("username");
  const password = document.getElementById("password");
  const loginError = document.getElementById("loginError");

  if (username) username.value = "";
  if (password) password.value = "";
  if (loginError) loginError.style.display = "none";
}

// =======================
// 📱 HELPERS UI
// =======================
function isMobile() {
  return window.innerWidth <= 768;
}

function openSidebar() {
  const sidebar = document.getElementById("sidebar");
  const main = document.getElementById("main");
  const overlay = document.getElementById("mobileOverlay");

  if (!sidebar || !main) return;

  if (isMobile()) {
    sidebar.classList.add("active");
    main.classList.remove("shift");
    if (overlay) overlay.classList.add("active");
  } else {
    sidebar.classList.toggle("active");
    main.classList.toggle("shift");
  }
}

function closeSidebarMobile() {
  const sidebar = document.getElementById("sidebar");
  const main = document.getElementById("main");
  const overlay = document.getElementById("mobileOverlay");

  if (!isMobile()) return;
  if (sidebar) sidebar.classList.remove("active");
  if (main) main.classList.remove("shift");
  if (overlay) overlay.classList.remove("active");
}

// =======================
// 🚀 INIT
// =======================
document.addEventListener("DOMContentLoaded", () => {
  console.log("App cargada correctamente ✅");

  // 🆕 Inyectar nuevos ítems de menú (Catálogo / Proveedores) sin tocar index.html
  const sidebarEl = document.getElementById("sidebar");
  if (sidebarEl && !sidebarEl.querySelector('[data-menu="catalogo"]')) {
    const logoutBtn = sidebarEl.querySelector("button");

    const catalogoLink = document.createElement("a");
    catalogoLink.href = "#";
    catalogoLink.className = "menu-item";
    catalogoLink.dataset.menu = "catalogo";
    catalogoLink.textContent = "Nueva Reserva";

    const proveedoresLink = document.createElement("a");
    proveedoresLink.href = "#";
    proveedoresLink.className = "menu-item";
    proveedoresLink.dataset.menu = "proveedores";
    proveedoresLink.textContent = "Proveedores";

    const blogLink = document.createElement("a");
    blogLink.href = "#";
    blogLink.className = "menu-item";
    blogLink.dataset.menu = "blog";
    blogLink.textContent = "Blog";

    const radarLink = document.createElement("a");
    radarLink.href = "#";
    radarLink.className = "menu-item";
    radarLink.dataset.menu = "radar";
    radarLink.textContent = "Radar";

    // "Nueva Reserva" (el catálogo) va justo debajo de "Reservas"
    sidebarEl.querySelector(".menu-item").after(catalogoLink);

    if (logoutBtn) {
      sidebarEl.insertBefore(proveedoresLink, logoutBtn);
      sidebarEl.insertBefore(blogLink, logoutBtn);
      sidebarEl.insertBefore(radarLink, logoutBtn);
    } else {
      sidebarEl.appendChild(proveedoresLink);
      sidebarEl.appendChild(blogLink);
      sidebarEl.appendChild(radarLink);
    }
  }

  const toggleBtn = document.getElementById("toggleBtn");
  const menuItems = document.querySelectorAll(".menu-item");
  const overlay = document.getElementById("mobileOverlay");

  if (toggleBtn) {
    toggleBtn.addEventListener("click", () => {
      openSidebar();
    });
  }

  if (overlay) {
    overlay.addEventListener("click", () => {
      closeSidebarMobile();
    });
  }

  if (menuItems.length > 0) {
    menuItems.forEach(item => {
      item.addEventListener("click", async (e) => {
        e.preventDefault();

        menuItems.forEach(i => i.classList.remove("active"));
        item.classList.add("active");

        const text = item.textContent.trim();

        if (text === "Reportes") await menuReportes();
        else if (text === "Reservas") await mostrarReservas();
        else if (text === "Nuevo Producto") menuProductos();
        else if (text === "Usuarios") await menuUsuarios();
        else if (text === "Reviews") await menuReviews();
        else if (item.dataset.menu === "catalogo") await menuCatalogoReservas();
        else if (item.dataset.menu === "proveedores") await menuProveedores();
        else if (item.dataset.menu === "blog") await menuBlog();
        else if (item.dataset.menu === "radar") await menuRadar();

        closeSidebarMobile();
      });
    });
  }

  window.addEventListener("resize", () => {
    if (isMobile()) {
      const main = document.getElementById("main");
      if (main) main.classList.remove("shift");
    } else {
      const overlayEl = document.getElementById("mobileOverlay");
      if (overlayEl) overlayEl.classList.remove("active");
    }
  });
});

// =======================
// 🔄 RESTAURAR SESIÓN
// =======================
window.onload = async function () {
  const { data: { session } } = await supabaseClient.auth.getSession();

  if (session) {
    const { data: perfil, error: perfilError } = await supabaseClient
      .from("perfiles")
      .select("*")
      .eq("id", session.user.id)
      .single();

    if (perfilError || !perfil) {
      // Sesión válida en Auth pero sin perfil de panel -> se cierra la sesión
      await supabaseClient.auth.signOut();
      document.getElementById("loginScreen").style.display = "flex";
      document.getElementById("app").style.display = "none";
      return;
    }

    localStorage.setItem("currentUser", JSON.stringify(perfil));
    document.getElementById("loginScreen").style.display = "none";
    document.getElementById("app").style.display = "flex";

    mostrarReservas();
  } else {
    document.getElementById("loginScreen").style.display = "flex";
    document.getElementById("app").style.display = "none";
  }
};

// =======================
// 🧰 HELPERS DATA
// =======================
async function fetchProductos() {
  // Los costos netos viven en "productos_costos" (privada, solo staff),
  // no en "productos" (pública para la web). Se combinan aquí para que
  // el resto del panel siga usando p.costo_neto_adulto / p.costo_neto_nino.
  const [{ data, error }, { data: costos, error: errCostos }] = await Promise.all([
    supabaseClient.from("productos").select("*").order("nombre", { ascending: true }),
    supabaseClient.from("productos_costos").select("producto_id, costo_neto_adulto, costo_neto_nino")
  ]);

  if (error) throw error;
  if (errCostos) console.error("Error cargando costos netos:", errCostos);

  const costosPorId = new Map((costos || []).map(c => [c.producto_id, c]));

  return (data || []).map(p => {
    const c = costosPorId.get(p.id);
    return {
      ...p,
      costo_neto_adulto: c ? c.costo_neto_adulto : null,
      costo_neto_nino: c ? c.costo_neto_nino : null
    };
  });
}

async function fetchProveedores() {
  const { data, error } = await supabaseClient
    .from("proveedores")
    .select("*")
    .order("nombre", { ascending: true });

  if (error) throw error;
  return data || [];
}

async function fetchHoteles() {
  const { data, error } = await supabaseClient
    .from("hoteles")
    .select("*")
    .order("nombre", { ascending: true });

  if (error) throw error;
  return data || [];
}

async function fetchReservas() {
  const { data, error } = await supabaseClient
    .from("reservas")
    .select("*")
    .order("fecha", { ascending: false });

  if (error) throw error;
  return data || [];
}

async function fetchReservaById(id) {
  const { data, error } = await supabaseClient
    .from("reservas")
    .select("*")
    .eq("id", id)
    .single();

  if (error) throw error;
  return data;
}

async function fetchWebReservations() {
  const { data, error } = await supabaseClient
    .from("reservations")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) throw error;
  return data || [];
}

async function fetchWebReservationById(id) {
  const { data, error } = await supabaseClient
    .from("reservations")
    .select("*")
    .eq("id", id)
    .single();

  if (error) throw error;
  return data;
}

// Número de ticket que ve el cliente (igual que en el correo): PCG-P12 panel, PCG-W17 web.
function codigoTicket(tipo, id) {
  return `PCG-${tipo === "web" ? "W" : "P"}${id}`;
}

// "pcg-p12", "P12", "p 12" -> "P12"; "12" -> "12"
function normalizarBusquedaTicket(texto) {
  return String(texto || "").toUpperCase().replace(/PCG/g, "").replace(/[^A-Z0-9]/g, "");
}

function normalizeVoucherData(reserva, tipo = "panel") {
  if (tipo === "panel") {
    return {
      cliente: reserva.cliente || "-",
      telefono: reserva.telefono || "-",
      email: reserva.email || "-",
      hotel: reserva.hotel || "-",
      habitacion: reserva.habitacion || "",
      excursion: reserva.excursion || "-",
      pickup: reserva.pickup || "-",
      fecha: reserva.fecha || "-",
      buggies: reserva.buggies || null,
      adultos: reserva.adultos || 0,
      ninos: reserva.ninos || 0,
      precio: reserva.precio || 0
    };
  }

  return {
    cliente: reserva.client_name || "-",
    telefono: reserva.phone || "-",
    email: reserva.email || "-",
    hotel: reserva.hotel_name || "-",
    excursion: reserva.tour_name || reserva.tour_slug || "-",
    hora: reserva.selected_time || "-",
    pickup: reserva.pickup_time || "-",
    fecha: reserva.selected_date || "-",
    buggies: reserva.buggies || null,
    adultos: reserva.adults || 0,
    ninos: reserva.children || 0,
    precio: reserva.total || 0
  };
}

function getEstadoBadge(estado) {
  const value = (estado || "").toLowerCase();

  if (value === "pending_cash") {
    return `<span class="badge badge-cash">Pending Cash</span>`;
  }

  if (value === "pending_payment") {
    return `<span class="badge badge-payment">Pending Payment</span>`;
  }

  if (value === "paid") {
    return `<span class="badge badge-paid">Paid</span>`;
  }

  if (value === "confirmed") {
    return `<span class="badge badge-confirmed">Confirmed</span>`;
  }

  if (value === "manual") {
    return `<span class="badge badge-manual">Manual</span>`;
  }

  if (value === "cancelled") {
    return `<span class="badge badge-default" style="background:#fee2e2;color:#b91c1c;">Cancelled</span>`;
  }

  return `<span class="badge badge-default">${esc(estado || "-")}</span>`;
}

function getFuenteBadge(fuente) {
  const value = (fuente || "").toLowerCase();

  if (value === "web") {
    return `<span class="badge badge-web">Web</span>`;
  }

  if (value === "panel") {
    return `<span class="badge badge-panel">Panel</span>`;
  }

  return `<span class="badge badge-default">${fuente || "-"}</span>`;
}

// =======================
// 📦 MENÚ PRODUCTOS
// =======================
function menuProductos() {
  getContent().innerHTML = `
    <h2>Gestión de Productos</h2>

    <div style="display:flex; gap:10px; margin-bottom:20px; flex-wrap:wrap;">
      <button onclick="loadProducto()">➕ Excursiones</button>
      <button onclick="editarProductos()">✏️ Editar Productos</button>
      <button onclick="menuHoteles()">🏨 Hoteles</button>
    </div>
  `;
}

// =======================
// ➕ CREAR PRODUCTO
// =======================
async function loadProducto() {
  let familiasExistentes = [];
  try {
    const productos = await fetchProductos();
    familiasExistentes = [...new Set(productos.map(p => p.family).filter(Boolean))];
  } catch (err) {
    console.warn("No se pudieron cargar familias existentes:", err);
  }

  getContent().innerHTML = `
    <h2>Nueva Excursión</h2>
    <p style="color:#94a3b8; font-size:13px;">
      Esto crea una excursión nueva, completa, que va a aparecer en la web usando la plantilla
      dinámica (tour.html). Después de guardarla podrás subirle imágenes desde "Editar Productos".
    </p>

    <form id="productoForm">
      <label style="font-size:13px; color:#94a3b8;">Nombre visible</label>
      <input type="text" id="nombreExcursion" placeholder="Ej: Saona Premium" required oninput="
        document.getElementById('slugExcursion').value = slugify(this.value);
      ">

      <label style="font-size:13px; color:#94a3b8;">Slug (URL, se genera solo, puedes editarlo)</label>
      <input type="text" id="slugExcursion" placeholder="Ej: saona-premium" required>

      <label style="font-size:13px; color:#94a3b8;">Familia (agrupa variantes, ej: "saona"). ${familiasExistentes.length ? "Ya existen: " + familiasExistentes.join(", ") : ""}</label>
      <input type="text" id="familyExcursion" list="familiasList" placeholder="Ej: saona">
      <datalist id="familiasList">
        ${familiasExistentes.map(f => `<option value="${f}">`).join("")}
      </datalist>

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
        <div>
          <label style="font-size:13px; color:#94a3b8;">Precio adulto</label>
          <input type="number" id="precioAdulto" placeholder="Precio Adulto" required>
        </div>
        <div>
          <label style="font-size:13px; color:#94a3b8;">Precio niño</label>
          <input type="number" id="precioNino" placeholder="Precio Niño" required>
        </div>
      </div>

      <label style="font-size:13px; color:#94a3b8;">Capacidad máxima</label>
      <input type="number" id="capacidadExcursion" placeholder="Ej: 20">

      <label style="font-size:13px; color:#94a3b8;">Límite de reservas por horario (0 = sin límite)</label>
      <input type="number" id="limiteExcursion" min="0" value="0">

      <label style="font-size:13px; color:#94a3b8;">Horarios disponibles (separados por coma)</label>
      <input type="text" id="horariosExcursion" placeholder="Ej: 7:00 AM, 8:20 AM, 9:45 AM">

      <label style="display:flex; align-items:center; gap:8px; font-size:14px; margin-top:6px;">
        <input type="checkbox" id="activoExcursion" checked style="width:auto; margin:0;">
        Activa en la web
      </label>

      <div style="display:flex; gap:10px; flex-wrap:wrap; margin-top:16px;">
        <button type="submit">💾 Guardar Excursión</button>
        <button type="button" onclick="menuProductos()">⬅ Volver</button>
      </div>
    </form>
  `;

  document.getElementById("productoForm")
    .addEventListener("submit", guardarProducto);
}

async function guardarProducto(e) {
  e.preventDefault();

  const nombre = document.getElementById("nombreExcursion").value.trim();
  const slug = slugify(document.getElementById("slugExcursion").value) || slugify(nombre);
  const family = document.getElementById("familyExcursion").value.trim() || null;
  const adulto = parseFloat(document.getElementById("precioAdulto").value) || 0;
  const nino = parseFloat(document.getElementById("precioNino").value) || 0;
  const capacidad_maxima = parseInt(document.getElementById("capacidadExcursion").value) || 0;
  const limite_reservas = Math.max(0, parseInt(document.getElementById("limiteExcursion").value) || 0);
  const activo_web = document.getElementById("activoExcursion").checked;

  const horariosInput = document.getElementById("horariosExcursion").value.trim();
  const horarios = horariosInput ? comasA(horariosInput) : [];

  const producto = {
    nombre,
    slug,
    family,
    adulto,
    nino,
    capacidad_maxima,
    limite_reservas,
    activo_web,
    horarios
  };

  try {
    const { error } = await supabaseClient
      .from("productos")
      .insert([producto]);

    if (error) {
      console.error("Supabase error productos:", error);
      throw error;
    }

    alert("Excursión guardada ✅ Ahora puedes subirle imágenes desde 'Editar Productos'.");
    editarProductos();

  } catch (err) {
    console.error("Error guardando producto:", err);
    alert("No se pudo guardar el producto: " + (err.message || "Error desconocido") + " ⚠️");
  }
}

async function editarProductos() {
  try {
    const [productos, proveedores] = await Promise.all([
      fetchProductos(),
      fetchProveedores()
    ]);

    if (productos.length === 0) {
      getContent().innerHTML = `
        <h2>No hay productos aún</h2>
        <button onclick="menuProductos()">⬅ Volver</button>
      `;
      return;
    }

    let html = `<h2>Editar Excursiones Web</h2>`;

    window.__productosCache = {};
    productos.forEach(p => { window.__productosCache[p.id] = p; });

    productos.forEach((p) => {
      const horariosTexto = Array.isArray(p.horarios)
        ? p.horarios.join(", ")
        : "";

      const diasDisponibles = Array.isArray(p.dias_disponibles)
        ? p.dias_disponibles
        : [];

      const fechasBloqueadasTexto = Array.isArray(p.fechas_bloqueadas)
        ? p.fechas_bloqueadas.join(", ")
        : "";

      const diasSemana = [
        ["monday", "Monday"],
        ["tuesday", "Tuesday"],
        ["wednesday", "Wednesday"],
        ["thursday", "Thursday"],
        ["friday", "Friday"],
        ["saturday", "Saturday"],
        ["sunday", "Sunday"]
      ];

      html += `
        <div style="border:1px solid #334155; padding:14px; margin-bottom:14px; border-radius:10px; background:#111827;">
          <div style="display:grid; gap:10px;">

            <label style="font-size:13px; color:#94a3b8;">Nombre visible</label>
            <input type="text" value="${p.nombre || ""}" id="nombre-${p.id}">

            ${p.precios_buggy ? `
            <label style="font-size:13px; color:#94a3b8;">🏎️ Precio de cada buggy según cuántos van en él</label>
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
              ${Object.entries(p.precios_buggy).map(([size, precio]) => `
              <label style="font-size:13px;">${esc(size)} ${size == 1 ? "persona" : "personas"}
                <input type="number" min="1" value="${esc(precio)}" data-precio-buggy="${esc(size)}" data-producto="${p.id}">
              </label>`).join("")}
            </div>` : ""}

            ${p.precio_grupo ? `
            <label style="font-size:13px; color:#94a3b8;">👥 Precio por grupo (privado)</label>
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
              ${[["precio", "Precio del grupo ($)"], ["personas", "Personas incluidas"], ["extra", "Cada persona de más ($)"], ["maximo", "Máximo de personas"]].map(([campo, texto]) => `
              <label style="font-size:13px;">${texto}
                <input type="number" min="1" value="${esc(p.precio_grupo[campo])}" data-precio-grupo="${campo}" data-producto="${p.id}">
              </label>`).join("")}
            </div>` : ""}

            <div style="display:${p.precios_buggy || p.precio_grupo ? "none" : "grid"}; grid-template-columns:1fr 1fr; gap:10px;">
              <div>
                <label style="font-size:13px; color:#94a3b8;">Precio adulto</label>
                <input type="number" value="${p.adulto || 0}" id="adulto-${p.id}">
              </div>

              <div>
                <label style="font-size:13px; color:#94a3b8;">Precio niño</label>
                <input type="number" value="${p.nino || 0}" id="nino-${p.id}">
              </div>
            </div>

            <label style="display:${p.precios_buggy || p.precio_grupo ? "none" : "flex"}; align-items:center; gap:8px; font-size:14px; margin-top:6px;">
              <input type="checkbox" id="promo-${p.id}" ${p.en_promocion ? "checked" : ""} style="width:auto; margin:0;">
              🔥 En promoción
            </label>

            <div style="display:${p.precios_buggy || p.precio_grupo ? "none" : "grid"}; grid-template-columns:1fr 1fr; gap:10px;">
              <div>
                <label style="font-size:13px; color:#94a3b8;">Precio promo adulto</label>
                <input type="number" value="${p.precio_promo_adulto || ""}" id="promo-adulto-${p.id}" placeholder="Ej: 69">
              </div>

              <div>
                <label style="font-size:13px; color:#94a3b8;">Precio promo niño</label>
                <input type="number" value="${p.precio_promo_nino || ""}" id="promo-nino-${p.id}" placeholder="Ej: 35">
              </div>
            </div>

            <label style="font-size:13px; color:#94a3b8;">Capacidad máxima</label>
            <input
            type="number"
           id="capacidad-${p.id}"
            value="${p.capacidad_maxima || 0}"
            placeholder="Ej: 20"
            />

            <label style="font-size:13px; color:#94a3b8;">Límite de reservas por horario (0 = sin límite)</label>
            <input type="number" min="0" id="limite-${p.id}" value="${esc(p.limite_reservas || 0)}">
           
            <label style="font-size:13px; color:#94a3b8;">Horarios disponibles</label>
            <input
              type="text"
              value="${horariosTexto}"
              id="horarios-${p.id}"
              placeholder="Ej: 7:00 AM, 8:20 AM, 9:45 AM"
            >

            <label style="font-size:13px; color:#94a3b8;">Available days</label>
            <div style="display:grid; grid-template-columns:repeat(2, 1fr); gap:8px;">
              ${diasSemana.map(([value, label]) => `
                <label style="display:flex; align-items:center; gap:8px; font-size:14px;">
                  <input
                    type="checkbox"
                    id="dia-${value}-${p.id}"
                    ${diasDisponibles.includes(value) ? "checked" : ""}
                    style="width:auto; margin:0;"
                  >
                  ${label}
                </label>
              `).join("")}
            </div>

            <label style="font-size:13px; color:#94a3b8;">Booking cut-off time</label>
            <input
              type="time"
              id="hora-limite-${p.id}"
              value="${p.hora_limite_reserva || ""}"
            >

            <label style="font-size:13px; color:#94a3b8;">Blocked dates</label>
            <input
              type="text"
              id="fechas-bloqueadas-${p.id}"
              value="${fechasBloqueadasTexto}"
              placeholder="Ej: 2026-05-10, 2026-05-18"
            >

            <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
              <div>
                <label style="font-size:13px; color:#94a3b8;">Slug (solo lectura)</label>
                <input type="text" value="${p.slug || ""}" readonly style="background:#1f2937; color:#9ca3af;">
              </div>

              <div>
                <label style="font-size:13px; color:#94a3b8;">Family (solo lectura)</label>
                <input type="text" value="${p.family || ""}" readonly style="background:#1f2937; color:#9ca3af;">
              </div>
            </div>

            <label style="font-size:13px; color:#94a3b8;">Proveedor</label>
            <select id="proveedor-${p.id}">
              <option value="">Sin proveedor asignado</option>
              ${proveedores.map(prov => `
                <option value="${prov.id}" ${p.proveedor_id === prov.id ? "selected" : ""}>
                  ${prov.nombre}
                </option>
              `).join("")}
            </select>

            <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
              <div>
                <label style="font-size:13px; color:#94a3b8;">Costo neto adulto (a proveedor)</label>
                <input type="number" step="0.01" min="0" id="costo-neto-adulto-${p.id}" value="${p.costo_neto_adulto ?? ""}" placeholder="Ej: 45">
              </div>

              <div>
                <label style="font-size:13px; color:#94a3b8;">Costo neto niño (a proveedor)</label>
                <input type="number" step="0.01" min="0" id="costo-neto-nino-${p.id}" value="${p.costo_neto_nino ?? ""}" placeholder="Ej: 25">
              </div>
            </div>

            <label style="display:flex; align-items:center; gap:8px; font-size:14px;">
              <input type="checkbox" id="activo-${p.id}" ${p.activo_web ? "checked" : ""} style="width:auto; margin:0;">
              Activa en la web
            </label>

            <label style="font-size:13px; color:#94a3b8;">Galería (la primera foto es la portada en la web)</label>
            <div id="galeria-${p.id}" style="display:flex; gap:10px; flex-wrap:wrap; margin:6px 0 10px;">
              ${galeriaProductoHTML(p)}
            </div>

            <input type="file" id="imagen-${p.id}" accept="image/*" multiple style="margin-top:4px;">

<div style="display:flex; gap:10px; flex-wrap:wrap; margin-top:12px;">
  <button type="button" onclick="subirImagenProducto(${p.id})">
    📸 Subir imágenes
  </button>

  <button type="button" onclick="actualizarProducto(${p.id})">
    💾 Guardar
  </button>

  <button type="button" onclick="eliminarProducto(${p.id})">
    ❌ Eliminar
  </button>
</div>
            </div>
          </div>
        </div>
      `;
    });

    html += `<button onclick="menuProductos()">⬅ Volver</button>`;
    getContent().innerHTML = html;

  } catch (err) {
    console.error("Error cargando productos:", err);
    alert("No se pudieron cargar los productos ⚠️");
  }
}
async function actualizarProducto(id) {
  const nombre = document.getElementById(`nombre-${id}`).value.trim();
  const adulto = parseFloat(document.getElementById(`adulto-${id}`).value) || 0;
  const nino = parseFloat(document.getElementById(`nino-${id}`).value) || 0;
  const activo_web = document.getElementById(`activo-${id}`).checked;
  const en_promocion = document.getElementById(`promo-${id}`).checked;
  const precio_promo_adulto = parseFloat(document.getElementById(`promo-adulto-${id}`).value) || null;
  const precio_promo_nino = parseFloat(document.getElementById(`promo-nino-${id}`).value) || null;

  // Por buggy: lo que enseña la web ("desde" y tachado) sale de la propia tabla de precios.
  const camposBuggy = [...document.querySelectorAll(`[data-precio-buggy][data-producto="${id}"]`)];
  let porBuggy = {};
  if (camposBuggy.length) {
    const precios_buggy = Object.fromEntries(camposBuggy.map(i => [i.dataset.precioBuggy, parseFloat(i.value) || 0]));
    if (Object.values(precios_buggy).some(v => v <= 0)) {
      alert("Todos los precios por buggy deben ser mayores que 0 ⚠️");
      return;
    }
    const solo = precios_buggy[1];
    const enPareja = precios_buggy[2] / 2;
    porBuggy = {
      precios_buggy,
      adulto: solo,
      nino: solo,
      en_promocion: enPareja < solo,
      precio_promo_adulto: enPareja,
      precio_promo_nino: enPareja
    };
  }

  // Por grupo: el "desde" de la web es el precio del grupo.
  const camposGrupo = [...document.querySelectorAll(`[data-precio-grupo][data-producto="${id}"]`)];
  let porGrupo = {};
  if (camposGrupo.length) {
    const precio_grupo = Object.fromEntries(camposGrupo.map(i => [i.dataset.precioGrupo, Number(i.value) || 0]));
    if (Object.values(precio_grupo).some(v => v <= 0) || !Number.isInteger(precio_grupo.personas) || !Number.isInteger(precio_grupo.maximo)) {
      alert("Los datos del precio por grupo deben ser mayores que 0, y las personas sin decimales ⚠️");
      return;
    }
    porGrupo = { precio_grupo, adulto: precio_grupo.precio, nino: precio_grupo.precio, en_promocion: false };
  }

  const horariosInput = document.getElementById(`horarios-${id}`).value.trim();

  const horarios = horariosInput
    ? horariosInput
        .split(",")
        .map(h => h.trim())
        .filter(Boolean)
    : [];

const diasSemana = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday"
];

const dias_disponibles = diasSemana.filter((dia) => {
  const checkbox = document.getElementById(`dia-${dia}-${id}`);
  return checkbox && checkbox.checked;
});

const hora_limite_reserva =
  document.getElementById(`hora-limite-${id}`)?.value || null;

const fechasInput =
  document.getElementById(`fechas-bloqueadas-${id}`)?.value.trim() || "";

const fechas_bloqueadas = fechasInput
  ? fechasInput.split(",").map(f => f.trim()).filter(Boolean)
  : [];

const capacidad_maxima =
  parseInt(document.getElementById(`capacidad-${id}`)?.value) || 0;

const limite_reservas = Math.max(0, parseInt(document.getElementById(`limite-${id}`)?.value) || 0);

const proveedorSelect = document.getElementById(`proveedor-${id}`)?.value || "";
const proveedor_id = proveedorSelect ? parseInt(proveedorSelect) : null;

const costoNetoAdultoInput = document.getElementById(`costo-neto-adulto-${id}`)?.value;
const costoNetoNinoInput = document.getElementById(`costo-neto-nino-${id}`)?.value;

const costo_neto_adulto = costoNetoAdultoInput !== "" && costoNetoAdultoInput != null
  ? parseFloat(costoNetoAdultoInput)
  : null;

const costo_neto_nino = costoNetoNinoInput !== "" && costoNetoNinoInput != null
  ? parseFloat(costoNetoNinoInput)
  : null;

try {
  const { error } = await supabaseClient
    .from("productos")
    .update({
      nombre,
      adulto,
      nino,
      horarios,
      activo_web,
      dias_disponibles,
      hora_limite_reserva,
      fechas_bloqueadas,
      capacidad_maxima,
      limite_reservas,
      en_promocion,
      precio_promo_adulto,
      precio_promo_nino,
      proveedor_id,
      ...porBuggy,
      ...porGrupo
    })
    .eq("id", id);

  if (error) throw error;

  const { error: errorCostos } = await supabaseClient
    .from("productos_costos")
    .upsert({
      producto_id: id,
      costo_neto_adulto,
      costo_neto_nino,
      updated_at: new Date().toISOString()
    });

  if (errorCostos) throw errorCostos;

  alert("Excursión actualizada ✅");
  editarProductos();

} catch (err) {
  console.error("Error actualizando producto:", err);

  alert(
    "No se pudo actualizar la excursión ⚠️\n\n" +
    "Error: " + (err.message || JSON.stringify(err))
  );
}
}  
async function eliminarProducto(id) {
  if (!confirm("¿Eliminar este producto?")) return;

  try {
    const { error } = await supabaseClient
      .from("productos")
      .delete()
      .eq("id", id);

    if (error) throw error;

    alert("Producto eliminado ✅");
    editarProductos();
  } catch (err) {
    console.error("Error eliminando producto:", err);
    alert("No se pudo eliminar el producto ⚠️");
  }
}

// =======================
// 🏨 HOTELES
// =======================
function menuHoteles() {
  getContent().innerHTML = `
    <h2>Hoteles</h2>

    <button onclick="crearHotel()">➕ Crear Hotel</button>
    <button onclick="verHoteles()">📋 Ver Hoteles</button>
    <br><br>
    <button onclick="menuProductos()">⬅ Volver</button>
  `;
}

async function crearHotel() {
  try {
    const productos = await fetchProductos();

    let inputs = productos.map(p => {
  const id = safeId(p.slug || p.nombre);
  const horarios = Array.isArray(p.horarios) && p.horarios.length
    ? p.horarios
    : ["default"];

  return `
    <div style="margin-bottom:16px; padding:12px; border:1px solid #334155; border-radius:10px;">
      <label style="display:block; margin-bottom:10px;">
        <strong>${p.nombre}</strong>
      </label>

      ${horarios.map((hora, index) => `
        <div style="margin-bottom:10px;">
          <label style="display:block; font-size:13px; color:#94a3b8; margin-bottom:5px;">
            ${hora === "default" ? "Pickup" : `Pickup for ${hora}`}
          </label>

          <input
            type="time"
            id="pickup_${id}_${index}"
            data-tour-key="${p.slug || p.nombre}"
            data-tour-time="${hora}"
          >
        </div>
      `).join("")}
    </div>
  `;
}).join("");

    getContent().innerHTML = `
      <h2>Nuevo Hotel</h2>

      <form id="hotelForm">
        <input type="text" id="nombreHotel" placeholder="Nombre del hotel" required>

        <h4>Horarios por excursión</h4>
        ${inputs}

        <button type="submit">Guardar Hotel</button>
        <button type="button" onclick="menuHoteles()">⬅ Volver</button>
      </form>
    `;

    document.getElementById("hotelForm")
      .addEventListener("submit", guardarHotel);

  } catch (err) {
    console.error("Error cargando productos para hotel:", err);
    alert("No se pudieron cargar los productos ⚠️");
  }
}

async function guardarHotel(e) {
  e.preventDefault();

  try {
    const productos = await fetchProductos();

    const hotel = {
      nombre: document.getElementById("nombreHotel").value.trim(),
      pickups: {}
    };

    productos.forEach(p => {
  const key = p.slug || p.nombre;
  const id = safeId(key);
  const horarios = Array.isArray(p.horarios) && p.horarios.length
    ? p.horarios
    : ["default"];

  hotel.pickups[key] = {};

  horarios.forEach((hora, index) => {
    const input = document.getElementById(`pickup_${id}_${index}`);
    const pickupValue = input?.value || "";

    if (pickupValue) {
      hotel.pickups[key][hora] = pickupValue;
    }
  });
});

    const { error } = await supabaseClient
      .from("hoteles")
      .insert([hotel]);

    if (error) throw error;

    alert("Hotel guardado ✅");
    menuHoteles();

  } catch (err) {
    console.error("Error guardando hotel:", err);
    alert("No se pudo guardar el hotel ⚠️");
  }
}

async function verHoteles() {
  try {
    const hoteles = await fetchHoteles();

    if (hoteles.length === 0) {
      getContent().innerHTML = `<h2>No hay hoteles</h2>`;
      return;
    }

    let html = `<h2>Hoteles</h2>`;

    hoteles.forEach((h) => {
      html += `<h4>${h.nombre}</h4><ul>`;

      for (let exc in h.pickups) {
        const guardado = h.pickups[exc];
        const turnos = guardado && typeof guardado === "object" && !Array.isArray(guardado)
          ? guardado
          : { default: guardado };
        const texto = Object.entries(turnos)
          .map(([hora, v]) => [hora, listaPickups(v).join(", ")])
          .filter(([, v]) => v)
          .map(([hora, v]) => hora === "default" ? v : `${hora}: ${v}`)
          .join(" · ");
        if (texto) html += `<li>${esc(exc)} → ${esc(texto)}</li>`;
      }

      html += `</ul>
        <button onclick="editarHotel(${h.id})">✏️</button>
        <button onclick="eliminarHotel(${h.id})">❌</button>
      `;
    });

    html += `<br><button onclick="menuHoteles()">⬅ Volver</button>`;
    getContent().innerHTML = html;
  } catch (err) {
    console.error("Error cargando hoteles:", err);
    alert("No se pudieron cargar los hoteles ⚠️");
  }
}

async function editarHotel(id) {
  try {
    const { data: hotel, error: hotelError } = await supabaseClient
      .from("hoteles")
      .select("*")
      .eq("id", id)
      .single();

    if (hotelError) throw hotelError;

    const productos = await fetchProductos();

    let inputs = productos.map(p => {
  const key = p.slug || p.nombre;
  const pid = safeId(key);

  const horariosProducto = Array.isArray(p.horarios) && p.horarios.length
    ? p.horarios
    : ["default"];

  const savedBySlug = hotel.pickups?.[p.slug];
  const savedByName = hotel.pickups?.[p.nombre];
  const savedPickup = savedBySlug || savedByName || {};

  function getSavedPickup(hora, index) {
    if (Array.isArray(savedPickup)) {
      return savedPickup[index] || "";
    }

    if (typeof savedPickup === "object" && savedPickup !== null) {
      return listaPickups(savedPickup[hora] || savedPickup.default).join("; ");
    }

    return savedPickup || "";
  }

  return `
    <div style="margin-bottom:16px; padding:12px; border:1px solid #334155; border-radius:10px;">
      <label style="display:block; margin-bottom:10px;">
        <strong>${p.nombre}</strong>
      </label>

      ${horariosProducto.map((hora, index) => `
        <div style="margin-bottom:10px;">
          <label style="display:block; font-size:13px; color:#94a3b8; margin-bottom:5px;">
            ${hora === "default" ? "Pickup" : `Pickup for ${hora}`}
          </label>

          <input
            type="text"
            id="edit_pickup_${pid}_${index}"
            placeholder="Ej: 7:15 AM (varios: separados por ;)"
            value="${esc(getSavedPickup(hora, index))}"
          >
        </div>
      `).join("")}
    </div>
  `;
}).join("");

    getContent().innerHTML = `
      <h2>Editar Hotel</h2>

      <form id="editHotelForm">
        <input type="text" id="edit_nombreHotel" value="${hotel.nombre}" required>

        <h4>Horarios por excursión</h4>
        ${inputs}

        <button type="submit">💾 Guardar Cambios</button>
        <button type="button" onclick="verHoteles()">⬅ Volver</button>
      </form>
    `;

    document.getElementById("editHotelForm")
      .addEventListener("submit", function(e) {
        e.preventDefault();
        guardarEdicionHotel(id);
      });

  } catch (err) {
    console.error("Error cargando hotel:", err);
    alert("No se pudo cargar el hotel ⚠️");
  }
}

async function guardarEdicionHotel(id) {
  try {
    const productos = await fetchProductos();

    let pickups = {};

productos.forEach(p => {
  const key = p.slug || p.nombre;
  const pid = safeId(key);

  const horariosProducto = Array.isArray(p.horarios) && p.horarios.length
    ? p.horarios
    : ["default"];

  pickups[key] = {};

  horariosProducto.forEach((hora, index) => {
    const input = document.getElementById(`edit_pickup_${pid}_${index}`);
    const lista = listaPickups((input?.value || "").split(";"));

    if (lista.length) {
      pickups[key][hora] = lista.length === 1 ? lista[0] : lista;
    }
  });
});

    const nombre = document.getElementById("edit_nombreHotel").value.trim();

    const { error } = await supabaseClient
      .from("hoteles")
      .update({ nombre, pickups })
      .eq("id", id);

    if (error) throw error;

    alert("Hotel actualizado ✅");
    verHoteles();

  } catch (err) {
    console.error("Error actualizando hotel:", err);
    alert("No se pudo actualizar el hotel ⚠️");
  }
}

async function eliminarHotel(id) {
  if (!confirm("¿Eliminar hotel?")) return;

  try {
    const { error } = await supabaseClient
      .from("hoteles")
      .delete()
      .eq("id", id);

    if (error) throw error;

    alert("Hotel eliminado ✅");
    verHoteles();
  } catch (err) {
    console.error("Error eliminando hotel:", err);
    alert("No se pudo eliminar el hotel ⚠️");
  }
}

async function mostrarReservas() {
  try {
    const [reservasPanel, reservasWeb] = await Promise.all([
      fetchReservas(),
      fetchWebReservations()
    ]);

    const reservasNormalizadas = [
      ...(reservasPanel || []).map(normalizePanelReservation),
      ...(reservasWeb || []).map(normalizeWebReservation)
    ];

    reservasNormalizadas.sort((a, b) => {
      const fechaA = new Date(a.fecha || 0).getTime();
      const fechaB = new Date(b.fecha || 0).getTime();
      return fechaB - fechaA;
    });

    if (reservasNormalizadas.length === 0) {
      getContent().innerHTML = "<h2>No hay reservas aún</h2>";
      return;
    }

    getContent().innerHTML = `
      <h2>Reservas</h2>

      <div style="display:flex; gap:10px; flex-wrap:wrap; margin-bottom:20px;">
        <input type="search" id="filterTicket" placeholder="🔍 Nº de ticket (ej: PCG-P12)" autocomplete="off" style="max-width:260px;">
        <label style="display:flex; align-items:center; gap:6px;">Mes <input type="month" id="filterMes"></label>
        <label style="display:flex; align-items:center; gap:6px;">Día <input type="date" id="filterDia"></label>
        <button type="button" data-dias="0">Hoy</button>
        <button type="button" data-dias="1">Mañana</button>
        <button type="button" data-dias="2">Pasado mañana</button>
        <select id="filterFuente">
          <option value="">Todas las fuentes</option>
          <option value="panel">Panel</option>
          <option value="web">Web</option>
        </select>

        <select id="filterEstado">
          <option value="">Todos los estados</option>
          <option value="manual">Manual</option>
          <option value="pending_cash">Pending Cash</option>
          <option value="pending_payment">Pending Payment</option>
          <option value="paid">Paid</option>
          <option value="confirmed">Confirmed</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </div>

      <div id="reservasTablaWrap"></div>
    `;

    const filterTicket = document.getElementById("filterTicket");
    const filterMes = document.getElementById("filterMes");
    const filterDia = document.getElementById("filterDia");
    const filterFuente = document.getElementById("filterFuente");
    const filterEstado = document.getElementById("filterEstado");
    const tablaWrap = document.getElementById("reservasTablaWrap");

    // Casillas Proveedor / Recogida: guardan la hora en que se marcaron (vacío = sin marcar).
    function checkReserva(r, campo) {
      const at = r[campo];
      const titulo = at ? `Marcado el ${new Date(at).toLocaleString()}` : "Sin marcar";
      return `<input type="checkbox" data-campo="${campo}" data-tipo="${r.tipo}" data-id="${r.id}" ${at ? "checked" : ""} title="${esc(titulo)}" style="width:20px;height:20px;cursor:pointer;">`;
    }

    tablaWrap.addEventListener("change", async (e) => {
      const box = e.target.closest("input[data-campo]");
      if (!box) return;
      const { campo, tipo } = box.dataset;
      const id = Number(box.dataset.id);
      const valor = box.checked ? new Date().toISOString() : null;
      box.disabled = true;
      const { error } = await supabaseClient
        .from(tipo === "panel" ? "reservas" : "reservations")
        .update({ [campo]: valor })
        .eq("id", id);
      box.disabled = false;
      if (error) {
        console.error("Error guardando casilla:", error);
        box.checked = !box.checked;
        alert("No se pudo guardar ⚠️");
        return;
      }
      const r = reservasNormalizadas.find(x => x.tipo === tipo && x.id === id);
      if (r) r[campo] = valor;
      box.title = valor ? `Marcado el ${new Date(valor).toLocaleString()}` : "Sin marcar";
    });

    function renderTabla(data) {
      if (!data.length) {
        tablaWrap.innerHTML = "<p>No hay reservas con ese filtro.</p>";
        return;
      }

      let tabla = `
        <table class="reservations-table">
          <tr>
            <th>Ticket</th>
            <th>Cliente</th>
            <th>Teléfono</th>
            <th>Hotel</th>
            <th>Habitación</th>
            <th>Excursión</th>
            <th>Horario</th>
            <th>Pickup</th>
            <th>Fecha</th>
            <th>Precio</th>
            <th>Estado</th>
            <th>Fuente</th>
            <th title="Ya le pasé la información al proveedor">Proveedor</th>
            <th title="Confirmé la recogida con el huésped">Recogida</th>
            <th>Acciones</th>
          </tr>
      `;

      data.forEach((r) => {
        let acciones = "";

        if (r.tipo === "panel") {
          acciones = `
            <button onclick="verVoucher(${r.id})">📄</button>
            <button onclick="enviarEmail(${r.id})" title="Reenviar voucher por correo">✉️</button>
            <button onclick="editarReserva(${r.id})">✏️</button>
            <button onclick="eliminarReserva(${r.id})">❌</button>
          `;
        } else {
          acciones = `
            <button onclick="verVoucherWeb(${r.id})">📄</button>
            <button onclick="enviarEmailWeb(${r.id})" title="Reenviar voucher por correo">✉️</button>
            <button onclick="editarReservaWeb(${r.id})">✏️</button>
            <button onclick="abrirWhatsAppReservaWeb(${r.id})">💬</button>
          `;
        }

        tabla += `
          <tr>
            <td><strong>${esc(r.ticket)}</strong></td>
            <td>${esc(r.cliente)}</td>
            <td>${esc(r.telefono)}</td>
            <td>${esc(r.hotel)}</td>
            <td>${esc(r.habitacion)}</td>
            <td>${esc(r.excursion)}${r.buggies ? `<br><small>${esc(buggiesTexto(r.buggies))}</small>` : ""}</td>
            <td>${esc(r.hora)}</td>
            <td>${esc(r.pickup)}</td>
            <td>${esc(r.fecha)}</td>
            <td>$${esc(r.precio)}</td>
            <td>${getEstadoBadge(r.estado)}</td>
            <td>${getFuenteBadge(r.fuente)}</td>
            <td>${checkReserva(r, "enviado_proveedor_at")}</td>
            <td>${checkReserva(r, "pickup_confirmado_at")}</td>
            <td>${acciones}</td>
          </tr>
        `;
      });

      tabla += `</table>`;
      tablaWrap.innerHTML = tabla;
    }

    function applyFilters() {
      const fuente = filterFuente.value;
      const estado = filterEstado.value;

      let filtradas = [...reservasNormalizadas];

      // Ticket: "PCG-P12" / "P12" busca exacto; solo números ("12") busca ese id en panel y web.
      const buscado = normalizarBusquedaTicket(filterTicket.value);
      if (buscado) {
        filtradas = filtradas.filter(r => {
          const t = normalizarBusquedaTicket(r.ticket); // "P12" / "W17"
          return /^[PW]/.test(buscado) ? t === buscado : t.slice(1) === buscado;
        });
      }

      // Fechas en formato YYYY-MM-DD: el día manda sobre el mes.
      if (filterDia.value) {
        filtradas = filtradas.filter(r => r.fecha === filterDia.value);
      } else if (filterMes.value) {
        filtradas = filtradas.filter(r => String(r.fecha).startsWith(filterMes.value));
      }

      if (fuente) {
        filtradas = filtradas.filter(r => (r.fuente || "").toLowerCase() === fuente.toLowerCase());
      }

      if (estado) {
        filtradas = filtradas.filter(r => (r.estado || "").toLowerCase() === estado.toLowerCase());
      }

      renderTabla(filtradas);
    }

    filterTicket.addEventListener("input", applyFilters);
    // Atajos: fecha local (no UTC) de hoy + N días.
    getContent().querySelectorAll("[data-dias]").forEach(btn => btn.addEventListener("click", () => {
      const d = new Date();
      d.setDate(d.getDate() + Number(btn.dataset.dias));
      filterDia.value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      applyFilters();
    }));

    filterMes.addEventListener("change", applyFilters);
    filterDia.addEventListener("change", applyFilters);
    filterFuente.addEventListener("change", applyFilters);
    filterEstado.addEventListener("change", applyFilters);

    renderTabla(reservasNormalizadas);

  } catch (err) {
    console.error("Error cargando reservas:", err);
    alert("No se pudieron cargar las reservas ⚠️");
  }
}

// =======================
// ✏️ EDITAR RESERVA
// =======================
async function editarReserva(id) {
  try {
    const reserva = await fetchReservaById(id);
    const productos = await fetchProductos();
    const hoteles = await fetchHoteles();

    // Las reservas viejas pueden tener el slug o el nombre: se acepta cualquiera.
    const productoActual = productos.find(p =>
      (reserva.producto_id && p.id === reserva.producto_id) ||
      p.slug === reserva.excursion || p.nombre === reserva.excursion
    );

    let opcionesExc = productos.map(p => {
      const valor = p.slug || p.nombre;
      const sel = productoActual && productoActual.id === p.id ? "selected" : "";
      return `<option value="${esc(valor)}" data-id="${p.id}" ${sel}>${esc(p.nombre)}</option>`;
    }).join("");

    let opcionesHoteles = hoteles.map(h =>
      `<option value="${h.nombre}" ${h.nombre === reserva.hotel ? "selected" : ""}>${h.nombre}</option>`
    ).join("");

    getContent().innerHTML = `
      <h2>Editar Reserva</h2>

      <form id="editReservaForm">
        <input type="text" id="edit_cliente" placeholder="Nombre del cliente" value="${esc(reserva.cliente || "")}" required>
        <input type="tel" id="edit_telefono" placeholder="Teléfono" value="${esc(reserva.telefono || "")}" required>
        <input type="email" id="edit_email" placeholder="Email" value="${esc(reserva.email || "")}" required>

        <select id="edit_hotel" required>
          <option value="">Seleccionar hotel</option>
          ${opcionesHoteles}
        </select>

        <input type="text" id="edit_habitacion" placeholder="Habitación (ej: 1204)" value="${esc(reserva.habitacion || "")}">

        <select id="edit_excursion" required>
          <option value="">Seleccionar excursión</option>
          ${opcionesExc}
        </select>

        <div id="edit_buggies"></div>

        <div id="edit_personas" style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
          <label>Adultos <input type="number" id="edit_adultos" placeholder="Adultos" min="1" value="${esc(reserva.adultos || 1)}" required></label>
          <label>Niños <input type="number" id="edit_ninos" placeholder="Niños" min="0" value="${esc(reserva.ninos || 0)}"></label>
        </div>

        <label>Horario de la excursión</label>
        <select id="edit_hora" data-original="${esc(reserva.hora || "")}">
          <option value="${esc(reserva.hora || "")}">${esc(reserva.hora || "Sin horario")}</option>
        </select>

        <label>Pick Up Time</label>
        <select id="edit_pickup" required>
          <option value="">Seleccionar pickup</option>
        </select>

        <input type="date" id="edit_fecha" value="${esc(reserva.fecha || "")}" required>

        <input type="number" id="edit_precio" placeholder="Precio total" value="${esc(reserva.precio || 0)}" min="0" step="0.01">

<label style="display:flex; align-items:center; gap:8px; font-size:14px;">
  <input type="checkbox" id="edit_precioManual" style="width:auto;">
  🔒 Precio manual
</label>

        <label>Descuento ($)</label>
        <input type="number" id="edit_descuento" value="${esc(reserva.descuento || 0)}" min="0">

        <button type="submit">💾 Guardar Cambios</button>
        <button type="button" onclick="mostrarReservas()">⬅ Volver</button>
      </form>
    `;

    const recalcular = () => autoDatosEdicion(reserva.pickup, true);

    // Los campos de buggies solo salen en las excursiones que se cobran por buggy.
    const pintarBuggies = (buggies) => {
      const idProducto = Number(document.getElementById("edit_excursion").selectedOptions[0]?.dataset.id);
      const precios = productos.find(p => p.id === idProducto)?.precios_buggy;
      document.getElementById("edit_buggies").innerHTML = precios ? buggiesCamposHtml(precios, buggies) : "";
    };
    pintarBuggies(reserva.buggies);
    document.getElementById("edit_buggies").addEventListener("input", recalcular);
    document.getElementById("edit_excursion").addEventListener("change", () => {
      pintarBuggies(null);
      recalcular();
    });
    document.getElementById("edit_hotel").addEventListener("change", recalcular);
    document.getElementById("edit_adultos").addEventListener("input", recalcular);
    document.getElementById("edit_ninos").addEventListener("input", recalcular);
    document.getElementById("edit_descuento").addEventListener("input", recalcular);
    document.getElementById("edit_precioManual").addEventListener("change", recalcular);

    // Al abrir solo se cargan los pickups: el precio guardado no se toca.
    await autoDatosEdicion(reserva.pickup, false);

    document.getElementById("editReservaForm")
      .addEventListener("submit", function(e) {
        e.preventDefault();
        guardarEdicionReserva(id);
      });

  } catch (err) {
    console.error("Error cargando reserva para editar:", err);
    alert("No se pudo cargar la reserva ⚠️");
  }
}

function normalizePanelReservation(r) {
  return {
    id: r.id,
    tipo: "panel",
    ticket: codigoTicket("panel", r.id),
    cliente: r.cliente || "-",
    telefono: r.telefono || "-",
    email: r.email || "-",
    hotel: r.hotel || "-",
    habitacion: r.habitacion || "-",
    excursion: r.excursion || "-",
    hora: r.hora || "-",
    pickup: r.pickup || "-",
    fecha: r.fecha || "-",
    buggies: r.buggies || null,
    adultos: r.adultos || 0,
    ninos: r.ninos || 0,
    precio: r.precio || 0,
    estado: "manual",
    fuente: "panel",
    enviado_proveedor_at: r.enviado_proveedor_at || null,
    pickup_confirmado_at: r.pickup_confirmado_at || null
  };
}

function normalizeWebReservation(r) {
  return {
    id: r.id,
    tipo: "web",
    ticket: codigoTicket("web", r.id),
    cliente: r.client_name || "-",
    telefono: r.phone || "-",
    email: r.email || "-",
    hotel: r.hotel_name || "-",
    habitacion: r.room_number || r.habitacion || "-",
    excursion: r.tour_name || r.tour_slug || "-",
    hora: r.selected_time || "-",
    pickup: r.pickup_time || "-",
    fecha: r.selected_date || "-",
    buggies: r.buggies || null,
    adultos: r.adults || 0,
    ninos: r.children || 0,
    precio: r.total || 0,
    estado: r.status || "pending",
    fuente: r.source || "web",
    enviado_proveedor_at: r.enviado_proveedor_at || null,
    pickup_confirmado_at: r.pickup_confirmado_at || null
  };
}

// =======================
// ⚡ AUTO DATOS EDICIÓN
// =======================
async function autoDatosEdicion(pickupActual = "", recalcularPrecio = true) {
  try {
    const productos = await fetchProductos();
    const hoteles = await fetchHoteles();

    const excursion = document.getElementById("edit_excursion").value;
    const hotelNombre = document.getElementById("edit_hotel").value;

    const adultos = parseInt(document.getElementById("edit_adultos").value) || 0;
    const ninos = parseInt(document.getElementById("edit_ninos").value) || 0;
    const descuento = parseFloat(document.getElementById("edit_descuento").value) || 0;

    // ✅ IMPORTANTE: buscar por slug o nombre
    const producto = productos.find(p => (p.slug || p.nombre) === excursion);

    // =====================
    // 💰 CALCULAR PRECIO
    // =====================
    const precioManual = document.getElementById("edit_precioManual")?.checked;
    const elegidos = leerBuggies(producto?.precios_buggy);
    document.getElementById("edit_personas").style.display = elegidos ? "none" : "grid";

    // Reserva vieja sin buggies elegidos: no se sabe el reparto, así que el precio guardado no se toca.
    if (recalcularPrecio && !precioManual && producto && (elegidos || !producto.precios_buggy)) {
      const bruto = elegidos ? elegidos.total : totalPersonas(producto, adultos, ninos);
      document.getElementById("edit_precio").value = Math.max(0, bruto - descuento);
    }

    // =====================
    // 🕐 HORARIO
    // =====================
    const horaSelect = document.getElementById("edit_hora");
    const horarios = Array.isArray(producto?.horarios) ? producto.horarios : [];
    horaSelect.dataset.excursion ??= excursion; // la excursión con la que se abrió
    const cambioExcursion = excursion !== horaSelect.dataset.excursion;
    const horaPrevia = horaSelect.value;
    const opcionesHora = [...horarios];
    // La hora guardada se conserva aunque ya no esté en el producto, salvo que cambie la excursión.
    if (!cambioExcursion && horaSelect.dataset.original && !opcionesHora.includes(horaSelect.dataset.original)) {
      opcionesHora.unshift(horaSelect.dataset.original);
    }
    horaSelect.innerHTML = `<option value="">${horarios.length ? "Elegir horario" : "Sin horario"}</option>` +
      opcionesHora.map(h => `<option value="${esc(h)}">${esc(h)}</option>`).join("");
    horaSelect.value = opcionesHora.includes(horaPrevia) ? horaPrevia
      : (cambioExcursion && horarios.length === 1 ? horarios[0] : "");
    // Las reservas viejas no tienen hora guardada: solo se exige si ya la tenía o si cambia la excursión.
    horaSelect.required = opcionesHora.length > 0 && (cambioExcursion || !!horaSelect.dataset.original);

    // =====================
    // 🚐 PICKUPS
    // =====================
    const pickupSelect = document.getElementById("edit_pickup");
    pickupActual = pickupSelect.value || pickupActual; // respeta lo que se acaba de elegir
    pickupSelect.innerHTML = `<option value="">Seleccionar pickup</option>`;

    const hotel = hoteles.find(h => h.nombre === hotelNombre);

    if (hotel && hotel.pickups && hotel.pickups[excursion]) {
      const horariosObj = hotel.pickups[excursion];

      if (horariosObj && typeof horariosObj === "object" && !Array.isArray(horariosObj)) {
        Object.entries(horariosObj).forEach(([horaTour, guardados]) => {
          listaPickups(guardados).forEach(pickup => {
            pickupSelect.innerHTML += `
              <option value="${esc(pickup)}">
                ${esc(horaTour === "default" ? pickup : `${horaTour} → ${pickup}`)}
              </option>
            `;
          });
        });
      }

    }

    // ✅ Mantener el pickup actual aunque ya no esté en la lista del hotel
    if (pickupActual) {
      if (![...pickupSelect.options].some(o => o.value === pickupActual)) {
        pickupSelect.innerHTML += `<option value="${esc(pickupActual)}">${esc(pickupActual)}</option>`;
      }
      pickupSelect.value = pickupActual;
    }

  } catch (err) {
    console.error("Error recalculando edición:", err);
  }
}

// =======================
// 💾 GUARDAR EDICIÓN RESERVA
// =======================
async function guardarEdicionReserva(id) {
  try {
    const elegidos = leerBuggies();
    const excursionCambiada = document.getElementById("edit_excursion").value !== document.getElementById("edit_hora").dataset.excursion;
    if (!elegidos && excursionCambiada && document.querySelector("[data-buggy]")) {
      alert("Indica cuántos buggies lleva la reserva ⚠️");
      return;
    }

    const reservaActualizada = {
      cliente: document.getElementById("edit_cliente").value.trim(),
      telefono: document.getElementById("edit_telefono").value.trim(),
      email: document.getElementById("edit_email").value.trim(),
      hotel: document.getElementById("edit_hotel").value,
      habitacion: document.getElementById("edit_habitacion").value.trim() || null,
      excursion: document.getElementById("edit_excursion").value,
      producto_id: Number(document.getElementById("edit_excursion").selectedOptions[0]?.dataset.id) || null,
      hora: document.getElementById("edit_hora").value || null,
      buggies: elegidos?.buggies || null,
      adultos: elegidos?.personas || parseInt(document.getElementById("edit_adultos").value) || 1,
      ninos: elegidos ? 0 : parseInt(document.getElementById("edit_ninos").value) || 0,
      pickup: document.getElementById("edit_pickup").value,
      fecha: document.getElementById("edit_fecha").value,
      precio: parseFloat(document.getElementById("edit_precio").value) || 0,
      descuento: parseFloat(document.getElementById("edit_descuento").value) || 0
    };

    const producto = (await fetchProductos()).find(p => p.id === reservaActualizada.producto_id);
    if (pasaDelMaximo(producto, reservaActualizada.adultos + reservaActualizada.ninos)) return;
    if (!await confirmaCupo(producto, reservaActualizada.fecha, reservaActualizada.hora, id)) return;

    const { error } = await supabaseClient
      .from("reservas")
      .update(reservaActualizada)
      .eq("id", id);

    if (error) throw error;

    alert("Reserva actualizada ✅" + await avisarCambio("editada", "panel", id, reservaActualizada.email));
    mostrarReservas();

  } catch (err) {
    console.error("Error actualizando reserva:", err);
    alert("No se pudo actualizar la reserva ⚠️");
  }
}

async function editarReservaWeb(id) {
  try {
    const reserva = await fetchWebReservationById(id);
    const preciosBuggy = reserva.buggies
      ? (await fetchProductos()).find(p => p.slug === reserva.tour_slug)?.precios_buggy
      : null;

    getContent().innerHTML = `
      <h2>Editar Reserva Web</h2>

      <form id="editReservaWebForm">
        <input type="text" id="edit_web_cliente" placeholder="Nombre del cliente" value="${esc(reserva.client_name || "")}" required>
        <input type="tel" id="edit_web_telefono" placeholder="Teléfono" value="${esc(reserva.phone || "")}" required>
        <input type="email" id="edit_web_email" placeholder="Email" value="${esc(reserva.email || "")}" required>

        <input type="text" id="edit_web_hotel" placeholder="Hotel" value="${esc(reserva.hotel_name || "")}" required>
        <input type="text" id="edit_web_excursion" placeholder="Excursión" value="${esc(reserva.tour_name || reserva.tour_slug || "")}" required>
        <input type="text" id="edit_web_pickup" placeholder="Pickup" value="${esc(reserva.pickup_time || "")}">

        <input type="date" id="edit_web_fecha" value="${esc(reserva.selected_date || "")}" required>
        <input type="text" id="edit_web_hora" placeholder="Hora" value="${esc(reserva.selected_time || "")}" required>

        ${preciosBuggy ? `<div id="edit_web_buggies">${buggiesCamposHtml(preciosBuggy, reserva.buggies)}</div>` : ""}

        <div style="display:${preciosBuggy ? "none" : "grid"}; grid-template-columns:1fr 1fr; gap:10px;">
          <label>Adultos <input type="number" id="edit_web_adultos" placeholder="Adultos" min="1" value="${esc(reserva.adults || 1)}" required></label>
          <label>Niños <input type="number" id="edit_web_ninos" placeholder="Niños" min="0" value="${esc(reserva.children || 0)}" required></label>
        </div>

        <input type="number" id="edit_web_total" placeholder="Total" value="${esc(reserva.total || 0)}" required>

        <select id="edit_web_status">
          <option value="pending_cash" ${(reserva.status || "") === "pending_cash" ? "selected" : ""}>Pending Cash</option>
          <option value="pending_payment" ${(reserva.status || "") === "pending_payment" ? "selected" : ""}>Pending Payment</option>
          <option value="paid" ${(reserva.status || "") === "paid" ? "selected" : ""}>Paid</option>
          <option value="confirmed" ${(reserva.status || "") === "confirmed" ? "selected" : ""}>Confirmed</option>
          <option value="cancelled" ${(reserva.status || "") === "cancelled" ? "selected" : ""}>Cancelled</option>
        </select>

        <div style="display:flex; gap:10px; flex-wrap:wrap; margin-top:16px;">
          <button type="submit">💾 Guardar Cambios</button>
          <button type="button" onclick="mostrarReservas()">⬅ Volver</button>
        </div>
      </form>
    `;

    document.getElementById("edit_web_buggies")?.addEventListener("input", () => {
      document.getElementById("edit_web_total").value = leerBuggies(preciosBuggy)?.total || 0;
    });

    document.getElementById("editReservaWebForm")
      .addEventListener("submit", function(e) {
        e.preventDefault();
        guardarEdicionReservaWeb(id, reserva.tour_slug);
      });

  } catch (err) {
    console.error("Error cargando reserva web para editar:", err);
    alert("No se pudo cargar la reserva web ⚠️");
  }
}

async function guardarEdicionReservaWeb(id, originalTourSlug) {
  try {
    const elegidos = leerBuggies();
    if (!elegidos && document.querySelector("[data-buggy]")) {
      alert("Indica cuántos buggies lleva la reserva ⚠️");
      return;
    }

    const reservaActualizada = {
      client_name: document.getElementById("edit_web_cliente").value.trim(),
      phone: document.getElementById("edit_web_telefono").value.trim(),
      email: document.getElementById("edit_web_email").value.trim(),
      hotel_name: document.getElementById("edit_web_hotel").value.trim(),
      tour_name: document.getElementById("edit_web_excursion").value.trim(),
      pickup_time: document.getElementById("edit_web_pickup").value.trim(),
      selected_date: document.getElementById("edit_web_fecha").value,
      selected_time: document.getElementById("edit_web_hora").value.trim(),
      ...(elegidos ? { buggies: elegidos.buggies } : {}),
      adults: elegidos?.personas || parseInt(document.getElementById("edit_web_adultos").value) || 1,
      children: parseInt(document.getElementById("edit_web_ninos").value) || 0,
      total: parseFloat(document.getElementById("edit_web_total").value) || 0,
      status: document.getElementById("edit_web_status").value,
      tour_slug: originalTourSlug
    };

    const { error } = await supabaseClient
      .from("reservations")
      .update(reservaActualizada)
      .eq("id", id);

    if (error) throw error;

    const tipoAviso = reservaActualizada.status === "cancelled" ? "cancelada" : "editada";
    alert("Reserva web actualizada ✅" + await avisarCambio(tipoAviso, "web", id, reservaActualizada.email));
    mostrarReservas();

  } catch (err) {
    console.error("Error actualizando reserva web:", err);
    alert("No se pudo actualizar la reserva web ⚠️");
  }
}

async function eliminarReserva(id) {
  if (!confirm("¿Seguro que quieres eliminar esta reserva?")) return;

  try {
    const { data: reservaAEliminar } = await supabaseClient
      .from("reservas")
      .select("id, email")
      .eq("id", id)
      .single();

    // El aviso se envía ANTES de borrar: la función necesita leer la reserva.
    if (reservaAEliminar?.email) {
      await notificarCliente("cancelada", "panel", id);
    }

    const { error } = await supabaseClient
      .from("reservas")
      .delete()
      .eq("id", id);

    if (error) throw error;

    alert("Reserva eliminada ✅");
    mostrarReservas();
  } catch (err) {
    console.error("Error eliminando reserva:", err);
    alert("No se pudo eliminar la reserva ⚠️");
  }
}

async function abrirWhatsAppReservaWeb(id) {
  try {
    const r = await fetchWebReservationById(id);

    const message =
      `Hola ${r.client_name || ""}, te escribimos de Punta Cana Going.\n\n` +
      `Tu reserva fue recibida correctamente:\n` +
      `Tour: ${r.tour_name || r.tour_slug || "-"}\n` +
      `Fecha: ${r.selected_date || "-"}\n` +
      `Hora: ${r.selected_time || "-"}\n` +
      `Hotel: ${r.hotel_name || "-"}\n` +
      (r.buggies
        ? `Buggies: ${buggiesTexto(r.buggies)}\nPersonas: ${r.adults || 0}\n`
        : `Adultos: ${r.adults || 0}\nNiños: ${r.children || 0}\n`) +
      `Total: $${r.total || 0} USD`;

    const phone = (r.phone || "").replace(/[^\d]/g, "");

    if (!phone) {
      alert("Esta reserva no tiene teléfono ⚠️");
      return;
    }

    const whatsappUrl = `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
    window.open(whatsappUrl, "_blank");

  } catch (err) {
    console.error("Error abriendo WhatsApp:", err);
    alert("No se pudo abrir WhatsApp ⚠️");
  }
}

// =======================
// 📊 REPORTES
// =======================
async function menuReportes() {
  getContent().innerHTML = `
    <h2>📊 Reportes</h2>

    <div style="display:flex; gap:10px; margin-bottom:20px; flex-wrap:wrap;">
      <button onclick="reporteVentas()">💰 Ventas</button>
      <button onclick="verContactos()">👥 Contactos</button>
    </div>
  `;
}

async function reporteVentas() {
  try {
    const reservas = await fetchReservas();

    if (reservas.length === 0) {
      getContent().innerHTML = "<h2>No hay ventas aún</h2>";
      return;
    }

    let porMes = {};
    let porDia = {};
    let totalGeneral = 0;

    reservas.forEach(r => {
      const mes = (r.fecha || "").slice(0, 7);
      const dia = r.fecha || "";
      const precio = parseFloat(r.precio) || 0;

      if (!porMes[mes]) porMes[mes] = 0;
      porMes[mes] += precio;

      if (!porDia[dia]) porDia[dia] = 0;
      porDia[dia] += precio;

      totalGeneral += precio;
    });

    let html = `<h2>📊 Reporte de Ventas</h2>`;
    html += `<h3>💰 Total General: $${totalGeneral.toFixed(2)}</h3>`;

    html += `<h4>📅 Ventas por Mes</h4><ul>`;
    Object.keys(porMes).sort().reverse().forEach(mes => {
      html += `<li>${mes} → $${porMes[mes].toFixed(2)}</li>`;
    });
    html += `</ul>`;

    html += `<h4>📆 Ventas por Día</h4><ul>`;
    Object.keys(porDia).sort().reverse().forEach(dia => {
      html += `<li>${dia} → $${porDia[dia].toFixed(2)}</li>`;
    });
    html += `</ul>`;

    html += `<button onclick="menuReportes()">⬅ Volver</button>`;
    getContent().innerHTML = html;
  } catch (err) {
    console.error("Error generando reporte:", err);
    alert("No se pudo generar el reporte ⚠️");
  }
}

async function verContactos() {
  try {
    const [{ data: reservasPanel, error: errorPanel }, { data: reservasWeb, error: errorWeb }] =
      await Promise.all([
        supabaseClient
          .from("reservas")
          .select("cliente, telefono, email, fecha")
          .order("fecha", { ascending: false }),
        supabaseClient
          .from("reservations")
          .select("client_name, phone, email, selected_date")
          .order("selected_date", { ascending: false }),
      ]);

    if (errorPanel) throw errorPanel;
    if (errorWeb) throw errorWeb;

    // Normalizamos ambas fuentes al mismo formato antes de juntarlas
    const todas = [
      ...(reservasPanel || []).map(r => ({
        nombre: r.cliente || "",
        telefono: r.telefono || "",
        email: r.email || "",
        fecha: r.fecha || "",
      })),
      ...(reservasWeb || []).map(r => ({
        nombre: r.client_name || "",
        telefono: r.phone || "",
        email: r.email || "",
        fecha: r.selected_date || "",
      })),
    ];

    if (todas.length === 0) {
      getContent().innerHTML = "<h2>No hay contactos aún</h2>";
      return;
    }

    // Ordenamos por fecha más reciente primero (juntando ambas fuentes)
    todas.sort((a, b) => (b.fecha || "").localeCompare(a.fecha || ""));

    const contactosMap = new Map();

    todas.forEach(r => {
      const key = (r.telefono || r.email || r.nombre || "").trim().toLowerCase();
      if (!key) return;

      // Como ya viene ordenado por fecha desc, el primero que aparece
      // por cada contacto es su reserva más reciente
      if (!contactosMap.has(key)) {
        contactosMap.set(key, r);
      }
    });

    const contactos = Array.from(contactosMap.values());

    let html = `<h2>👥 Contactos</h2><ul>`;

    contactos.forEach(c => {
      html += `
        <li style="margin-bottom:12px;">
          <strong>${c.nombre}</strong><br>
          📞 ${c.telefono || "-"}<br>
          ✉️ ${c.email || "-"}<br>
          📅 Última reserva: ${c.fecha || "-"}
        </li>
      `;
    });

    html += `</ul>
      <button onclick="menuReportes()">⬅ Volver</button>
    `;

    getContent().innerHTML = html;
  } catch (err) {
    console.error("Error cargando contactos:", err);
    alert("No se pudieron cargar los contactos ⚠️");
  }
}

// =======================
// 🎟️ VOUCHER
// =======================
async function verVoucher(id) {
  try {
    const r = await fetchReservaById(id);

    // El panel guarda el slug; al cliente se le enseña el nombre de la excursión.
    const productos = await fetchProductos().catch(() => []);
    const prod = productos.find(p =>
      (r.producto_id && p.id === r.producto_id) || p.slug === r.excursion || p.nombre === r.excursion);
    const nombreExcursion = prod?.nombre || r.excursion;

    getContent().innerHTML = `
      <div class="voucher-container premium-voucher">

        <div class="voucher-header">
          <img src="assets/logo.png" class="voucher-logo">
          <p class="voucher-tagline">Premium Tours & Experiences</p>
          <p class="voucher-contact">📞 +1 829-331-9938 &nbsp;|&nbsp; 📧 info@puntacanagoing.com</p>
        </div>

        <div class="voucher-topbar">
          <div>
            <h2 class="voucher-title">Reservation Voucher</h2>
            <p class="voucher-subtitle">Punta Cana Going Tours</p>
          </div>
          <div class="voucher-status">CONFIRMED</div>
        </div>

        <div class="voucher-card">
          <h3>Client Information</h3>
          <div class="voucher-grid">
            <div><span>Ticket</span><strong>${esc(codigoTicket("panel", r.id))}</strong></div>
            <div><span>Client</span><strong>${esc(r.cliente)}</strong></div>
            <div><span>Hotel</span><strong>${esc(r.hotel)}</strong></div>
            <div><span>Room</span><strong>${esc(r.habitacion || "-")}</strong></div>
            <div><span>Date</span><strong>${esc(r.fecha)}</strong></div>
            <div><span>Start Time</span><strong>${esc(r.hora || "-")}</strong></div>
            <div><span>Pick Up</span><strong>${esc(r.pickup || "-")}</strong></div>
          </div>
        </div>

        <div class="voucher-card voucher-highlight">
          <h3>Tour Details</h3>
          <div class="voucher-grid">
            <div><span>Excursion</span><strong>${esc(nombreExcursion)}</strong></div>
            ${r.buggies ? `
            <div><span>Buggies</span><strong>${esc(buggiesTexto(r.buggies, true))}</strong></div>
            <div><span>Riders</span><strong>${esc(r.adultos)}</strong></div>
            ` : `
            <div><span>Adults</span><strong>${esc(r.adultos)}</strong></div>
            <div><span>Children</span><strong>${esc(r.ninos)}</strong></div>
            `}
            <div><span>Total</span><strong class="voucher-total">$${esc(r.precio)}</strong></div>
          </div>
        </div>

        <div class="voucher-card">
          <h3>Cancellation & Refund Policies</h3>
          <div class="voucher-policies">
            <h4>ES</h4>
            <p>
              a) Cancelaciones/reembolsos proceden con más de 48 horas antes del inicio del tour.<br>
              b) Se requiere certificado médico en caso de enfermedad.<br>
              c) No se permiten cambios el mismo día del tour.<br>
              d) No hay reembolso por no presentación (no show).<br>
              e) Descuentos aplicados no son reembolsables.<br>
              f) No cancelaciones para eventos especiales como Cirque du Soleil.
            </p>

            <h4>EN</h4>
            <p>
              a) Cancellation/refund is valid if requested 48 hours before the tour.<br>
              b) Medical certificate required if applicable.<br>
              c) No same-day changes allowed.<br>
              d) No refund for no-show.<br>
              e) Discounts are non-refundable.<br>
              f) No cancellations for special events such as Cirque du Soleil.
            </p>
          </div>
        </div>

        <div class="voucher-footer">
          <p>Thank you for choosing <strong>Punta Cana Going Tours</strong></p>
        </div>

        <div class="voucher-actions">
          <button onclick="window.print()">🖨️ Imprimir</button>
          <button onclick="enviarEmail(${r.id})">✉️ Email</button>
          <button onclick="descargarPDF(${r.id})">📄 Descargar PDF</button>
          <button onclick="compartirPDF(${r.id})">📲 Compartir PDF</button>
          <button onclick="compartirImagen(${r.id})">🖼️ Compartir Imagen</button>
        </div>
      </div>
    `;
  } catch (err) {
    console.error("Error cargando voucher:", err);
    alert("No se pudo cargar el voucher ⚠️");
  }
}

async function verVoucherWeb(id) {
  try {
    const reservaWeb = await fetchWebReservationById(id);
    const r = normalizeVoucherData(reservaWeb, "web");

    getContent().innerHTML = `
      <div class="voucher-container premium-voucher">

        <div class="voucher-header">
          <img src="assets/logo.png" class="voucher-logo">
          <p class="voucher-tagline">Premium Tours & Experiences</p>
          <p class="voucher-contact">📞 +1 829-331-9938 &nbsp;|&nbsp; 📧 info@puntacanagoing.com</p>
        </div>

        <div class="voucher-topbar">
          <div>
            <h2 class="voucher-title">Reservation Voucher</h2>
            <p class="voucher-subtitle">Punta Cana Going Tours</p>
          </div>
          <div class="voucher-status">PENDING</div>
        </div>

        <div class="voucher-card">
          <h3>Client Information</h3>
          <div class="voucher-grid">
            <div><span>Ticket</span><strong>${esc(codigoTicket("web", reservaWeb.id))}</strong></div>
            <div><span>Client</span><strong>${esc(r.cliente)}</strong></div>
            <div><span>Hotel</span><strong>${esc(r.hotel)}</strong></div>
            <div><span>Date</span><strong>${esc(r.fecha)}</strong></div>
            <div><span>Start Time</span><strong>${esc(r.hora || "-")}</strong></div>
            <div><span>Pick Up</span><strong>${esc(r.pickup || "-")}</strong></div>
          </div>
        </div>

        <div class="voucher-card voucher-highlight">
          <h3>Tour Details</h3>
          <div class="voucher-grid">
            <div><span>Excursion</span><strong>${esc(r.excursion)}</strong></div>
            ${r.buggies ? `
            <div><span>Buggies</span><strong>${esc(buggiesTexto(r.buggies, true))}</strong></div>
            <div><span>Riders</span><strong>${esc(r.adultos)}</strong></div>
            ` : `
            <div><span>Adults</span><strong>${esc(r.adultos)}</strong></div>
            <div><span>Children</span><strong>${esc(r.ninos)}</strong></div>
            `}
            <div><span>Total</span><strong class="voucher-total">$${esc(r.precio)}</strong></div>
          </div>
        </div>

        <div class="voucher-card">
          <h3>Cancellation & Refund Policies</h3>
          <div class="voucher-policies">
            <h4>ES</h4>
            <p>
              a) Cancelaciones/reembolsos proceden con más de 48 horas antes del inicio del tour.<br>
              b) Se requiere certificado médico en caso de enfermedad.<br>
              c) No se permiten cambios el mismo día del tour.<br>
              d) No hay reembolso por no presentación (no show).<br>
              e) Descuentos aplicados no son reembolsables.<br>
              f) No cancelaciones para eventos especiales como Cirque du Soleil.
            </p>

            <h4>EN</h4>
            <p>
              a) Cancellation/refund is valid if requested 48 hours before the tour.<br>
              b) Medical certificate required if applicable.<br>
              c) No same-day changes allowed.<br>
              d) No refund for no-show.<br>
              e) Discounts are non-refundable.<br>
              f) No cancellations for special events such as Cirque du Soleil.
            </p>
          </div>
        </div>

        <div class="voucher-footer">
          <p>Thank you for choosing <strong>Punta Cana Going Tours</strong></p>
        </div>

        <div class="voucher-actions">
          <button onclick="window.print()">🖨️ Imprimir</button>
          <button onclick="enviarEmailWeb(${reservaWeb.id})">✉️ Email</button>
          <button onclick="descargarPDFWeb(${reservaWeb.id})">📄 Descargar PDF</button>
          <button onclick="compartirPDFWeb(${reservaWeb.id})">📲 Compartir PDF</button>
          <button onclick="compartirImagenWeb(${reservaWeb.id})">🖼️ Compartir Imagen</button>
          <button onclick="mostrarReservas()">⬅ Volver</button>
        </div>
      </div>
    `;
  } catch (err) {
    console.error("Error cargando voucher web:", err);
    alert("No se pudo cargar el voucher web ⚠️");
  }
}
// =======================
// ✉️ EMAIL
// =======================
async function enviarEmail(id) {
  // Envía el voucher por correo desde booking@puntacanagoing.com (Zoho)
  const r = await fetchReservaById(id).catch(() => null);
  if (!r?.email) {
    alert("Esta reserva no tiene email ⚠️");
    return;
  }
  if (!confirm(`¿Enviar el voucher a ${r.email}?`)) return;

  const enviado = await notificarCliente("voucher", "panel", id);
  alert(enviado ? `Voucher enviado a ${r.email} ✅` : "No se pudo enviar el voucher ⚠️ (revisa la consola)");
}

async function enviarEmailWeb(id) {
  // Envía el voucher por correo desde booking@puntacanagoing.com (Zoho)
  const r = await fetchWebReservationById(id).catch(() => null);
  if (!r?.email) {
    alert("Esta reserva no tiene email ⚠️");
    return;
  }
  if (!confirm(`¿Enviar el voucher a ${r.email}?`)) return;

  const enviado = await notificarCliente("voucher", "web", id);
  alert(enviado ? `Voucher enviado a ${r.email} ✅` : "No se pudo enviar el voucher ⚠️ (revisa la consola)");
}

async function generarPDFFromElement(element) {
  const { jsPDF } = window.jspdf;

  element.classList.add("export-mode");

  const actions = element.querySelector(".voucher-actions");
  const oldDisplay = actions ? actions.style.display : "";
  if (actions) actions.style.display = "none";

  try {
    const canvas = await html2canvas(element, {
      scale: 2,
      useCORS: true,
      backgroundColor: "#ffffff"
    });

    const imgData = canvas.toDataURL("image/jpeg", 0.95);

    const pdf = new jsPDF("p", "mm", "a4");
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();

    const margin = 6;
    const usableWidth = pageWidth - margin * 2;
    const usableHeight = pageHeight - margin * 2;

    const imgWidth = usableWidth;
    const imgHeight = (canvas.height * imgWidth) / canvas.width;

    // Si cabe en una sola hoja, lo mete en una sola hoja
    if (imgHeight <= usableHeight) {
      pdf.addImage(imgData, "JPEG", margin, margin, imgWidth, imgHeight);
    } else {
      // Si no cabe, lo divide, pero sin capturar botones
      let heightLeft = imgHeight;
      let position = margin;

      pdf.addImage(imgData, "JPEG", margin, position, imgWidth, imgHeight);
      heightLeft -= usableHeight;

      while (heightLeft > 0) {
        position = heightLeft - imgHeight + margin;
        pdf.addPage();
        pdf.addImage(imgData, "JPEG", margin, position, imgWidth, imgHeight);
        heightLeft -= usableHeight;
      }
    }

    return {
      pdf,
      blob: pdf.output("blob")
    };
  } finally {
    element.classList.remove("export-mode");
    if (actions) actions.style.display = oldDisplay;
  }
}

async function descargarPDF(id) {
  try {
    const r = await fetchReservaById(id);
    const voucher = document.querySelector(".premium-voucher");
    if (!voucher) return alert("No se encontró el voucher.");

    const { pdf } = await generarPDFFromElement(voucher);
    const nombre = (r?.cliente || "voucher").replace(/\s+/g, "_");
    pdf.save(`Voucher_${nombre}.pdf`);
  } catch (err) {
    console.error("Error descargando PDF:", err);
    alert("No se pudo generar el PDF ⚠️");
  }
}

async function descargarPDFWeb(id) {
  try {
    const r = await fetchWebReservationById(id);
    const voucher = document.querySelector(".premium-voucher");
    if (!voucher) return alert("No se encontró el voucher.");

    const { pdf } = await generarPDFFromElement(voucher);
    const nombre = (r?.client_name || "voucher").replace(/\s+/g, "_");
    pdf.save(`Voucher_${nombre}.pdf`);
  } catch (err) {
    console.error("Error descargando PDF web:", err);
    alert("No se pudo generar el PDF ⚠️");
  }
}

async function compartirPDFWeb(id) {
  try {
    const r = await fetchWebReservationById(id);
    const voucher = document.querySelector(".premium-voucher");
    if (!voucher) return alert("No se encontró el voucher.");

    const { blob } = await generarPDFFromElement(voucher);
    const nombre = (r?.client_name || "voucher").replace(/\s+/g, "_");
    const file = new File([blob], `Voucher_${nombre}.pdf`, { type: "application/pdf" });

    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({
        title: "Voucher Punta Cana Going",
        text: `Voucher de ${r?.client_name || "cliente"}`,
        files: [file]
      });
    } else {
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Voucher_${nombre}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
      alert("Tu navegador no permite compartir PDF directamente. Se descargó el archivo.");
    }
  } catch (err) {
    console.error("Error compartiendo PDF web:", err);
    alert("No se pudo compartir el PDF ⚠️");
  }
}

async function compartirImagenWeb(id) {
  try {
    const r = await fetchWebReservationById(id);
    const voucher = document.querySelector(".premium-voucher");
    if (!voucher) return alert("No se encontró el voucher.");

    const blob = await generarImagenVoucher(voucher);
    const nombre = (r?.client_name || "voucher").replace(/\s+/g, "_");
    const file = new File([blob], `Voucher_${nombre}.png`, { type: "image/png" });

    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({
        title: "Voucher Punta Cana Going",
        text: `Voucher de ${r?.client_name || "cliente"}`,
        files: [file]
      });
    } else {
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Voucher_${nombre}.png`;
      a.click();
      URL.revokeObjectURL(url);
      alert("Tu navegador no permite compartir imagen directamente. Se descargó.");
    }
  } catch (err) {
    console.error("Error compartiendo imagen web:", err);
    alert("No se pudo compartir la imagen ⚠️");
  }
}

async function compartirPDF(id) {
  try {
    const r = await fetchReservaById(id);
    const voucher = document.querySelector(".premium-voucher");
    if (!voucher) return alert("No se encontró el voucher.");

    const { blob } = await generarPDFFromElement(voucher);
    const nombre = (r?.cliente || "voucher").replace(/\s+/g, "_");
    const file = new File([blob], `Voucher_${nombre}.pdf`, { type: "application/pdf" });

    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({
        title: "Voucher Punta Cana Going",
        text: `Voucher de ${r?.cliente || "cliente"}`,
        files: [file]
      });
    } else {
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Voucher_${nombre}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
      alert("Tu navegador no permite compartir PDF directamente. Se descargó el archivo.");
    }
  } catch (err) {
    console.error("Error compartiendo PDF:", err);
    alert("No se pudo compartir el PDF ⚠️");
  }
}

// =======================
// 🖼️ IMAGEN
// =======================
async function generarImagenVoucher(element) {
  element.classList.add("export-mode");

  const actions = element.querySelector(".voucher-actions");
  const oldDisplay = actions ? actions.style.display : "";
  if (actions) actions.style.display = "none";

  try {
    const canvas = await html2canvas(element, {
      scale: 2,
      useCORS: true,
      backgroundColor: "#ffffff"
    });

    return new Promise((resolve) => {
      canvas.toBlob((blob) => {
        resolve(blob);
      }, "image/jpeg", 0.95);
    });
  } finally {
    element.classList.remove("export-mode");
    if (actions) actions.style.display = oldDisplay;
  }
}
async function compartirImagen(id) {
  try {
    const r = await fetchReservaById(id);
    const voucher = document.querySelector(".premium-voucher");
    if (!voucher) return alert("No se encontró el voucher.");

    const blob = await generarImagenVoucher(voucher);
    const nombre = (r?.cliente || "voucher").replace(/\s+/g, "_");
    const file = new File([blob], `Voucher_${nombre}.png`, { type: "image/png" });

    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({
        title: "Voucher Punta Cana Going",
        text: `Voucher de ${r?.cliente || "cliente"}`,
        files: [file]
      });
    } else {
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Voucher_${nombre}.png`;
      a.click();
      URL.revokeObjectURL(url);
      alert("Tu navegador no permite compartir imagen directamente. Se descargó.");
    }
  } catch (err) {
    console.error("Error compartiendo imagen:", err);
    alert("No se pudo compartir la imagen ⚠️");
  }
}

// =======================
// 👥 USUARIOS
// =======================
async function menuUsuarios() {
  const currentUser = JSON.parse(localStorage.getItem("currentUser") || "null");

  if (!currentUser || currentUser.rol !== "admin") {
    getContent().innerHTML = `
      <h2>Acceso denegado</h2>
      <p>Solo el administrador puede gestionar usuarios.</p>
    `;
    return;
  }

  try {
    const { data, error } = await supabaseClient
      .from("perfiles")
      .select("*")
      .order("nombre", { ascending: true });

    if (error) throw error;

    let html = `
      <h2>Usuarios del panel</h2>
      <p style="color:#666; font-size:0.9em;">
        Para agregar a alguien nuevo: créale la cuenta en Supabase
        (Authentication → Users → Add user) y pídeme que le asigne perfil.
      </p>

      <h3>Lista de usuarios</h3>
    `;

    (data || []).forEach((u) => {
      html += `
        <div style="border:1px solid #ccc; padding:10px; margin-bottom:10px; border-radius:8px;">
          <strong>${u.nombre}</strong> — ${u.rol === "admin" ? "Administrador" : "Vendedor"}
          <div style="margin-top:10px;">
            <button onclick="eliminarUsuario('${u.id}')">❌ Quitar acceso</button>
          </div>
        </div>
      `;
    });

    getContent().innerHTML = html;

  } catch (err) {
    console.error("Error cargando usuarios:", err);
    alert("No se pudieron cargar los usuarios ⚠️");
  }
}

async function eliminarUsuario(id) {
  const currentUser = JSON.parse(localStorage.getItem("currentUser") || "null");
  if (!confirm("¿Quitar el acceso al panel de este usuario?")) return;

  if (currentUser && id === currentUser.id) {
    alert("No puedes quitarte el acceso a ti mismo mientras estás logueado");
    return;
  }

  try {
    const { error } = await supabaseClient
      .from("perfiles")
      .delete()
      .eq("id", id);

    if (error) throw error;

    alert("Acceso eliminado ✅");
    menuUsuarios();
  } catch (err) {
    console.error("Error eliminando usuario:", err);
    alert("No se pudo quitar el acceso ⚠️");
  }
}

// =======================
// 📦 SERVICE WORKER
// =======================
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./worker.js")
      .then(() => console.log("Service Worker registrado ✅"))
      .catch(error => console.log("Error registrando Service Worker ❌", error));
  });
}

// =======================
// reviwrs
// =======================


async function fetchPendingReviews() {
  const { data, error } = await supabaseClient
    .from("reviews")
    .select("*")
    .eq("status", "pending")
    .order("created_at", { ascending: false });

  if (error) throw error;
  return data || [];
}

async function fetchApprovedReviews() {
  const { data, error } = await supabaseClient
    .from("reviews")
    .select("*")
    .eq("status", "approved")
    .order("created_at", { ascending: false });

  if (error) throw error;
  return data || [];
}

async function menuReviews() {
  try {
    const pending = await fetchPendingReviews();
    const approved = await fetchApprovedReviews();

    let html = `
      <h2>Reviews</h2>

      <div style="display:flex; gap:10px; flex-wrap:wrap; margin-bottom:20px;">
        <button type="button" onclick="menuReviews()">🔄 Refresh</button>
      </div>
    `;

    html += `<h3>Pending Reviews</h3>`;

    if (!pending.length) {
      html += `<p>No pending reviews.</p>`;
    } else {
      pending.forEach((review) => {
        html += `
          <div style="border:1px solid #334155; padding:14px; border-radius:10px; margin-bottom:12px; background:#111827;">
            <div style="margin-bottom:8px;">
              <strong>${esc(review.client_name || "Traveler")}</strong>
              <span style="color:#94a3b8;"> — ${esc(review.tour_slug || "-")}</span>
            </div>

            <div style="margin-bottom:8px; color:#facc15;">
              ${"⭐".repeat(Math.max(0, Math.min(5, Number(review.rating) || 0)))}
            </div>

            <div style="margin-bottom:8px; color:#e5e7eb;">
              ${esc(review.comment)}
            </div>

            <div style="margin-bottom:12px; color:#94a3b8; font-size:13px;">
              ${esc(review.client_email || "-")}<br>
              ${esc(review.created_at)}
            </div>

            <div style="display:flex; gap:10px; flex-wrap:wrap;">
              <button type="button" onclick="aprobarReview(${Number(review.id)})">✅ Approve</button>
              <button type="button" onclick="eliminarReview(${Number(review.id)})">❌ Delete</button>
            </div>
          </div>
        `;
      });
    }

    html += `<h3 style="margin-top:30px;">Approved Reviews</h3>`;

    if (!approved.length) {
      html += `<p>No approved reviews yet.</p>`;
    } else {
      approved.forEach((review) => {
        html += `
          <div style="border:1px solid #334155; padding:14px; border-radius:10px; margin-bottom:12px; background:#0f172a;">
            <div style="margin-bottom:8px;">
              <strong>${esc(review.client_name || "Traveler")}</strong>
              <span style="color:#94a3b8;"> — ${esc(review.tour_slug || "-")}</span>
            </div>

            <div style="margin-bottom:8px; color:#facc15;">
              ${"⭐".repeat(Math.max(0, Math.min(5, Number(review.rating) || 0)))}
            </div>

            <div style="margin-bottom:8px; color:#e5e7eb;">
              ${esc(review.comment)}
            </div>

            <div style="margin-bottom:12px; color:#94a3b8; font-size:13px;">
              ${esc(review.client_email || "-")}<br>
              ${esc(review.created_at)}
            </div>

            <div style="display:flex; gap:10px; flex-wrap:wrap;">
              <button type="button" onclick="eliminarReview(${Number(review.id)})">🗑️ Delete</button>
            </div>
          </div>
        `;
      });
    }

    getContent().innerHTML = html;
  } catch (err) {
    console.error("Error loading reviews:", err);
    alert("Could not load reviews ⚠️");
  }
}

async function aprobarReview(id) {
  try {
    const { error } = await supabaseClient
      .from("reviews")
      .update({ status: "approved" })
      .eq("id", id);

    if (error) throw error;

    alert("Review approved ✅");
    menuReviews();
  } catch (err) {
    console.error("Error approving review:", err);
    alert("Could not approve review ⚠️");
  }
}

async function eliminarReview(id) {
  if (!confirm("Delete this review?")) return;

  try {
    const { error } = await supabaseClient
      .from("reviews")
      .delete()
      .eq("id", id);

    if (error) throw error;

    alert("Review deleted ✅");
    menuReviews();
  } catch (err) {
    console.error("Error deleting review:", err);
    alert("Could not delete review ⚠️");
  }
}


// =======================
// SubirImagen 
// =======================

const WEB_BASE_URL = "https://www.puntacanagoing.com/";

// Las fotos antiguas guardan rutas locales de la web ("assets/..."); en el panel
// hay que apuntarlas al dominio de la web para poder verlas.
function urlImagenProducto(img) {
  const s = String(img || "").trim();
  if (!s) return "";
  if (/^https?:\/\//i.test(s)) return s;
  return WEB_BASE_URL + s.replace(/^\.?\//, "");
}

function galeriaProductoHTML(p) {
  const imgs = Array.isArray(p.imagenes_urls) ? p.imagenes_urls : [];
  if (!imgs.length) {
    return `<span style="font-size:13px; color:#f59e0b;">Sin fotos: la página del tour se verá sin galería.</span>`;
  }
  return imgs.map((img, i) => `
    <div style="position:relative; width:120px;">
      <img src="${esc(urlImagenProducto(img))}" alt=""
        onerror="this.style.opacity=0.25; this.nextElementSibling.style.display='block';"
        style="width:120px; height:90px; object-fit:cover; border-radius:10px; border:1px solid ${i === 0 ? "#0ea5e9" : "#334155"};">
      <span style="display:none; position:absolute; top:30px; left:0; right:0; text-align:center; font-size:12px; font-weight:700; color:#f87171;">ROTA</span>
      ${i === 0 ? `<span style="position:absolute; top:4px; left:4px; background:#0ea5e9; color:#fff; font-size:10px; padding:1px 6px; border-radius:6px;">Portada</span>` : ""}
      <div style="display:flex; gap:4px; margin-top:4px;">
        ${i > 0 ? `<button type="button" title="Usar como portada" style="flex:1; padding:2px; font-size:12px;" onclick="portadaImagenProducto(${p.id}, ${i})">⭐</button>` : ""}
        <button type="button" title="Quitar de la galería" style="flex:1; padding:2px; font-size:12px;" onclick="quitarImagenProducto(${p.id}, ${i})">🗑</button>
      </div>
    </div>
  `).join("");
}

async function leerGaleriaProducto(productoId) {
  const { data, error } = await supabaseClient
    .from("productos")
    .select("imagenes_urls")
    .eq("id", productoId)
    .single();
  if (error) throw error;
  return Array.isArray(data.imagenes_urls) ? data.imagenes_urls : [];
}

async function guardarGaleriaProducto(productoId, galeria) {
  const { error } = await supabaseClient
    .from("productos")
    .update({ imagenes_urls: galeria, imagen_url: galeria[0] || null })
    .eq("id", productoId);
  if (error) throw error;
}

// Ruta interna del archivo dentro del bucket, si la imagen vive en nuestro Storage.
function rutaStorageProducto(url) {
  const marca = "/storage/v1/object/public/product-images/";
  const i = String(url || "").indexOf(marca);
  return i >= 0 ? decodeURIComponent(String(url).slice(i + marca.length)) : null;
}

async function subirImagenProducto(productoId) {
  const input = document.getElementById(`imagen-${productoId}`);
  const files = Array.from(input?.files || []);

  if (!files.length) {
    alert("Selecciona una o varias imágenes");
    return;
  }

  const subidas = [];
  const fallidas = [];

  for (const file of files) {
    try {
      if (!file.type.startsWith("image/")) throw new Error("no es una imagen");
      if (file.size > 8 * 1024 * 1024) throw new Error("pesa más de 8 MB");

      const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
      const fileName = `producto-${productoId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;

      const { error: uploadError } = await supabaseClient.storage
        .from("product-images")
        .upload(fileName, file, { contentType: file.type, cacheControl: "31536000" });
      if (uploadError) throw uploadError;

      const { data } = supabaseClient.storage.from("product-images").getPublicUrl(fileName);
      subidas.push(data.publicUrl);
    } catch (err) {
      console.error("Error subiendo imagen:", file.name, err);
      fallidas.push(`${file.name}: ${err.message || err}`);
    }
  }

  try {
    if (subidas.length) {
      const galeria = await leerGaleriaProducto(productoId);
      await guardarGaleriaProducto(productoId, [...galeria, ...subidas]);
    }
  } catch (err) {
    console.error("Error guardando galería:", err);
    alert("Las fotos se subieron pero no se pudo guardar la galería ⚠️\n\n" + (err.message || err));
    return;
  }

  alert(
    (subidas.length ? `${subidas.length} foto(s) agregada(s) a la galería ✅` : "No se subió ninguna foto ⚠️") +
    (fallidas.length ? "\n\nFallaron:\n" + fallidas.join("\n") : "")
  );
  editarProductos();
}

async function quitarImagenProducto(productoId, index) {
  if (!confirm("¿Quitar esta foto de la galería?")) return;
  try {
    const galeria = await leerGaleriaProducto(productoId);
    const url = galeria[index];
    if (url === undefined) return;

    await guardarGaleriaProducto(productoId, galeria.filter((_, i) => i !== index));

    // Si la foto estaba en nuestro Storage y ningún otro producto la usa, se borra el archivo.
    const ruta = rutaStorageProducto(url);
    if (ruta) {
      const { data: usos } = await supabaseClient
        .from("productos")
        .select("id")
        .contains("imagenes_urls", [url]);
      if (!usos || usos.length === 0) {
        const { error } = await supabaseClient.storage.from("product-images").remove([ruta]);
        if (error) console.warn("No se pudo borrar el archivo:", error);
      }
    }

    editarProductos();
  } catch (err) {
    console.error("Error quitando imagen:", err);
    alert("No se pudo quitar la foto ⚠️\n\n" + (err.message || err));
  }
}

async function portadaImagenProducto(productoId, index) {
  try {
    const galeria = await leerGaleriaProducto(productoId);
    if (galeria[index] === undefined) return;
    const nueva = [galeria[index], ...galeria.filter((_, i) => i !== index)];
    await guardarGaleriaProducto(productoId, nueva);
    editarProductos();
  } catch (err) {
    console.error("Error cambiando portada:", err);
    alert("No se pudo cambiar la portada ⚠️\n\n" + (err.message || err));
  }
}

// =======================
// 🚚 PROVEEDORES
// =======================
async function menuProveedores() {
  getContent().innerHTML = `
    <h2>Proveedores</h2>

    <button onclick="crearProveedor()">➕ Crear Proveedor</button>
    <button onclick="verProveedores()">📋 Ver Proveedores</button>
    <button onclick="reporteProveedores()">📊 Reporte de Proveedores</button>
  `;
}

function formularioProveedorHTML(p = {}) {
  return `
    <div style="display:grid; gap:10px; max-width:500px;">
      <label style="font-size:13px; color:#94a3b8;">Nombre *</label>
      <input type="text" id="prov-nombre" value="${p.nombre || ""}" placeholder="Ej: Island Action Tours" required>

      <label style="font-size:13px; color:#94a3b8;">Teléfono</label>
      <input type="text" id="prov-telefono" value="${p.telefono || ""}" placeholder="Ej: +1 809 000 0000">

      <label style="font-size:13px; color:#94a3b8;">WhatsApp</label>
      <input type="text" id="prov-whatsapp" value="${p.whatsapp || ""}" placeholder="Ej: +1 809 000 0000">

      <label style="font-size:13px; color:#94a3b8;">Email</label>
      <input type="email" id="prov-email" value="${p.email || ""}" placeholder="contacto@proveedor.com">

      <label style="font-size:13px; color:#94a3b8;">Términos de pago</label>
      <input type="text" id="prov-terminos" value="${p.terminos_pago || ""}" placeholder="Ej: Se paga semanal, los lunes">

      <label style="font-size:13px; color:#94a3b8;">Notas internas</label>
      <textarea id="prov-notas" rows="3" placeholder="Notas internas sobre este proveedor">${p.notas || ""}</textarea>

      <label style="display:flex; align-items:center; gap:8px; font-size:14px;">
        <input type="checkbox" id="prov-activo" ${p.id ? (p.activo ? "checked" : "") : "checked"} style="width:auto; margin:0;">
        Proveedor activo
      </label>
    </div>
  `;
}

function crearProveedor() {
  getContent().innerHTML = `
    <h2>Nuevo Proveedor</h2>

    <form id="proveedorForm">
      ${formularioProveedorHTML()}

      <br>
      <button type="submit">Guardar Proveedor</button>
      <button type="button" onclick="menuProveedores()">⬅ Volver</button>
    </form>
  `;

  document.getElementById("proveedorForm")
    .addEventListener("submit", guardarProveedor);
}

function leerFormularioProveedor() {
  return {
    nombre: document.getElementById("prov-nombre").value.trim(),
    telefono: document.getElementById("prov-telefono").value.trim() || null,
    whatsapp: document.getElementById("prov-whatsapp").value.trim() || null,
    email: document.getElementById("prov-email").value.trim() || null,
    terminos_pago: document.getElementById("prov-terminos").value.trim() || null,
    notas: document.getElementById("prov-notas").value.trim() || null,
    activo: document.getElementById("prov-activo").checked
  };
}

async function guardarProveedor(e) {
  e.preventDefault();

  const proveedor = leerFormularioProveedor();

  if (!proveedor.nombre) {
    alert("El nombre del proveedor es obligatorio");
    return;
  }

  try {
    const { error } = await supabaseClient
      .from("proveedores")
      .insert([proveedor]);

    if (error) throw error;

    alert("Proveedor guardado ✅");
    menuProveedores();
  } catch (err) {
    console.error("Error guardando proveedor:", err);
    alert(
      "No se pudo guardar el proveedor ⚠️\n\n" +
      "Error: " + (err.message || JSON.stringify(err))
    );
  }
}

async function verProveedores() {
  try {
    const proveedores = await fetchProveedores();

    if (proveedores.length === 0) {
      getContent().innerHTML = `
        <h2>No hay proveedores aún</h2>
        <button onclick="menuProveedores()">⬅ Volver</button>
      `;
      return;
    }

    let html = `<h2>Proveedores</h2>`;

    proveedores.forEach((p) => {
      html += `
        <div style="border:1px solid #334155; padding:14px; margin-bottom:12px; border-radius:10px; background:#111827;">
          <h4 style="margin:0 0 6px 0;">
            ${p.nombre} ${p.activo ? "" : "<span style='color:#f87171; font-size:12px;'>(inactivo)</span>"}
          </h4>
          <p style="margin:2px 0; font-size:13px; color:#94a3b8;">
            📞 ${p.telefono || "—"} &nbsp; 💬 ${p.whatsapp || "—"} &nbsp; ✉️ ${p.email || "—"}
          </p>
          ${p.terminos_pago ? `<p style="margin:2px 0; font-size:13px; color:#94a3b8;">💰 ${p.terminos_pago}</p>` : ""}
          ${p.notas ? `<p style="margin:2px 0; font-size:13px; color:#94a3b8;">📝 ${p.notas}</p>` : ""}

          <div style="margin-top:8px;">
            <button onclick="editarProveedor(${p.id})">✏️ Editar</button>
            <button onclick="eliminarProveedor(${p.id})">❌ Eliminar</button>
          </div>
        </div>
      `;
    });

    html += `<button onclick="menuProveedores()">⬅ Volver</button>`;
    getContent().innerHTML = html;
  } catch (err) {
    console.error("Error cargando proveedores:", err);
    alert("No se pudieron cargar los proveedores ⚠️");
  }
}

async function editarProveedor(id) {
  try {
    const { data: proveedor, error } = await supabaseClient
      .from("proveedores")
      .select("*")
      .eq("id", id)
      .single();

    if (error) throw error;

    getContent().innerHTML = `
      <h2>Editar Proveedor</h2>

      <form id="proveedorForm">
        ${formularioProveedorHTML(proveedor)}

        <br>
        <button type="submit">Guardar Cambios</button>
        <button type="button" onclick="verProveedores()">⬅ Volver</button>
      </form>
    `;

    document.getElementById("proveedorForm")
      .addEventListener("submit", (e) => actualizarProveedor(e, id));

  } catch (err) {
    console.error("Error cargando proveedor:", err);
    alert("No se pudo cargar el proveedor ⚠️");
  }
}

async function actualizarProveedor(e, id) {
  e.preventDefault();

  const proveedor = leerFormularioProveedor();

  if (!proveedor.nombre) {
    alert("El nombre del proveedor es obligatorio");
    return;
  }

  try {
    const { error } = await supabaseClient
      .from("proveedores")
      .update(proveedor)
      .eq("id", id);

    if (error) throw error;

    alert("Proveedor actualizado ✅");
    verProveedores();
  } catch (err) {
    console.error("Error actualizando proveedor:", err);
    alert(
      "No se pudo actualizar el proveedor ⚠️\n\n" +
      "Error: " + (err.message || JSON.stringify(err))
    );
  }
}

async function eliminarProveedor(id) {
  if (!confirm("¿Eliminar este proveedor? Los productos que lo tengan asignado quedarán sin proveedor.")) return;

  try {
    const { error } = await supabaseClient
      .from("proveedores")
      .delete()
      .eq("id", id);

    if (error) throw error;

    alert("Proveedor eliminado ✅");
    verProveedores();
  } catch (err) {
    console.error("Error eliminando proveedor:", err);
    alert("No se pudo eliminar el proveedor ⚠️");
  }
}

// =======================
// 📊 REPORTE DE PROVEEDORES
// =======================

// Encuentra el producto asociado a una reserva del panel (tabla "reservas")
function matchProductoReservaPanel(r, productos) {
  if (r.producto_id) {
    const porId = productos.find(p => p.id === r.producto_id);
    if (porId) return porId;
  }
  return productos.find(p => (p.slug || p.nombre) === r.excursion) || null;
}

// Encuentra el producto asociado a una reserva web (tabla "reservations")
function matchProductoReservaWeb(r, productos) {
  return productos.find(p => p.slug === r.tour_slug) || null;
}

async function reporteProveedores() {
  try {
    getContent().innerHTML = `<h2>Reporte de Proveedores</h2><p>Cargando datos...</p>`;

    const [productos, proveedores, reservasPanel, reservasWeb] = await Promise.all([
      fetchProductos(),
      fetchProveedores(),
      fetchReservas(),
      fetchWebReservations()
    ]);

    getContent().innerHTML = `
      <h2>Reporte de Proveedores</h2>

      <div style="display:flex; gap:10px; flex-wrap:wrap; align-items:flex-end; margin-bottom:20px;">
        <div>
          <label style="display:block; font-size:13px; color:#94a3b8;">Desde</label>
          <input type="date" id="rep-prov-desde">
        </div>
        <div>
          <label style="display:block; font-size:13px; color:#94a3b8;">Hasta</label>
          <input type="date" id="rep-prov-hasta">
        </div>
        <button type="button" onclick="renderReporteProveedores()">🔍 Filtrar</button>
        <button type="button" onclick="reporteProveedores()">↺ Limpiar</button>
      </div>

      <div id="reporteProveedoresWrap">Cargando...</div>
    `;

    window.__reporteProveedoresData = { productos, proveedores, reservasPanel, reservasWeb };
    renderReporteProveedores();

  } catch (err) {
    console.error("Error generando reporte de proveedores:", err);
    getContent().innerHTML = `<h2>Reporte de Proveedores</h2><p>⚠️ No se pudo generar el reporte.</p>`;
  }
}

function renderReporteProveedores() {
  const wrap = document.getElementById("reporteProveedoresWrap");
  if (!wrap) return;

  const { productos, proveedores, reservasPanel, reservasWeb } = window.__reporteProveedoresData || {};
  if (!productos) return;

  const desde = document.getElementById("rep-prov-desde")?.value || "";
  const hasta = document.getElementById("rep-prov-hasta")?.value || "";

  const dentroDeRango = (fechaStr) => {
    if (!fechaStr) return true;
    if (desde && fechaStr < desde) return false;
    if (hasta && fechaStr > hasta) return false;
    return true;
  };

  // Bucket por proveedor (incluye un bucket especial "sin_proveedor")
  const buckets = {};

  const getBucket = (proveedorId, nombre) => {
    const key = proveedorId ?? "sin_proveedor";
    if (!buckets[key]) {
      buckets[key] = {
        nombre: nombre || "Sin proveedor asignado",
        reservas: 0,
        adultos: 0,
        ninos: 0,
        totalVendido: 0,
        totalAPagar: 0
      };
    }
    return buckets[key];
  };

  (reservasPanel || []).forEach((r) => {
    if (!dentroDeRango(r.fecha)) return;

    const producto = matchProductoReservaPanel(r, productos);
    const proveedor = producto?.proveedor_id
      ? proveedores.find(p => p.id === producto.proveedor_id)
      : null;

    const bucket = getBucket(producto?.proveedor_id, proveedor?.nombre);
    const adultos = Number(r.adultos) || 0;
    const ninos = Number(r.ninos) || 0;

    bucket.reservas += 1;
    bucket.adultos += adultos;
    bucket.ninos += ninos;
    bucket.totalVendido += Number(r.precio) || 0;

    if (producto) {
      bucket.totalAPagar +=
        (adultos * (Number(producto.costo_neto_adulto) || 0)) +
        (ninos * (Number(producto.costo_neto_nino) || 0));
    }
  });

  (reservasWeb || []).forEach((r) => {
    if (!dentroDeRango(r.selected_date)) return;

    const producto = matchProductoReservaWeb(r, productos);
    const proveedor = producto?.proveedor_id
      ? proveedores.find(p => p.id === producto.proveedor_id)
      : null;

    const bucket = getBucket(producto?.proveedor_id, proveedor?.nombre);
    const adultos = Number(r.adults) || 0;
    const ninos = Number(r.children) || 0;

    bucket.reservas += 1;
    bucket.adultos += adultos;
    bucket.ninos += ninos;
    bucket.totalVendido += Number(r.total) || 0;

    if (producto) {
      bucket.totalAPagar +=
        (adultos * (Number(producto.costo_neto_adulto) || 0)) +
        (ninos * (Number(producto.costo_neto_nino) || 0));
    }
  });

  const filas = Object.entries(buckets)
    .sort(([, a], [, b]) => b.totalVendido - a.totalVendido);

  if (filas.length === 0) {
    wrap.innerHTML = "<p>No hay reservas en este rango de fechas.</p>";
    return;
  }

  let totalVendidoGeneral = 0;
  let totalAPagarGeneral = 0;

  let tabla = `
    <table class="reservations-table">
      <tr>
        <th>Proveedor</th>
        <th>Reservas</th>
        <th>Adultos</th>
        <th>Niños</th>
        <th>Total Vendido</th>
        <th>Total a Pagar</th>
        <th>Margen</th>
      </tr>
  `;

  filas.forEach(([key, b]) => {
    const margen = b.totalVendido - b.totalAPagar;
    totalVendidoGeneral += b.totalVendido;
    totalAPagarGeneral += b.totalAPagar;

    tabla += `
      <tr ${key === "sin_proveedor" ? 'style="opacity:0.7;"' : ""}>
        <td>${b.nombre}</td>
        <td>${b.reservas}</td>
        <td>${b.adultos}</td>
        <td>${b.ninos}</td>
        <td>$${b.totalVendido.toFixed(2)}</td>
        <td>$${b.totalAPagar.toFixed(2)}</td>
        <td>$${margen.toFixed(2)}</td>
      </tr>
    `;
  });

  tabla += `
      <tr style="font-weight:bold; border-top:2px solid #334155;">
        <td colspan="4">Total general</td>
        <td>$${totalVendidoGeneral.toFixed(2)}</td>
        <td>$${totalAPagarGeneral.toFixed(2)}</td>
        <td>$${(totalVendidoGeneral - totalAPagarGeneral).toFixed(2)}</td>
      </tr>
    </table>
  `;

  wrap.innerHTML = tabla;
}

// =======================
// 🗂️ NUEVA RESERVA (catálogo de excursiones)
// =======================
async function menuCatalogoReservas() {
  try {
    getContent().innerHTML = `<h2>Nueva Reserva</h2><p>Cargando...</p>`;

    const productos = await fetchProductos();
    window.__catalogoProductos = productos;

    if (productos.length === 0) {
      getContent().innerHTML = `<h2>Nueva Reserva</h2><p>No hay excursiones creadas aún.</p>`;
      return;
    }

    getContent().innerHTML = `
      <h2>Nueva Reserva</h2>
      <input type="text" id="catalogo-buscar" placeholder="🔍 Buscar excursión..." style="margin-bottom:16px; max-width:320px;">
      <div id="catalogoGrid" style="display:grid; grid-template-columns:repeat(auto-fill, minmax(220px, 1fr)); gap:14px;"></div>
    `;

    document.getElementById("catalogo-buscar").addEventListener("input", renderCatalogoGrid);
    renderCatalogoGrid();

  } catch (err) {
    console.error("Error cargando catálogo:", err);
    getContent().innerHTML = `<h2>Nueva Reserva</h2><p>⚠️ No se pudo cargar el catálogo.</p>`;
  }
}

function renderCatalogoGrid() {
  const grid = document.getElementById("catalogoGrid");
  if (!grid) return;

  const productos = window.__catalogoProductos || [];
  const filtro = (document.getElementById("catalogo-buscar")?.value || "").toLowerCase().trim();

  const filtrados = filtro
    ? productos.filter(p => (p.nombre || "").toLowerCase().includes(filtro))
    : productos;

  if (filtrados.length === 0) {
    grid.innerHTML = "<p>No se encontraron excursiones.</p>";
    return;
  }

  grid.innerHTML = filtrados.map(p => {
    const horarios = Array.isArray(p.horarios) && p.horarios.length ? p.horarios : [];
    const horaBadge = horarios[0] || "Horario libre";
    const precio = precioVigente(p);
    const img = p.imagen_url || (Array.isArray(p.imagenes_urls) && p.imagenes_urls[0]) || "";

    return `
      <div class="catalogo-card" onclick="abrirReservaCatalogo(${p.id})" style="
        cursor:pointer;
        border:1px solid #334155;
        border-radius:12px;
        overflow:hidden;
        background:#111827;
      ">
        <div style="
          height:110px;
          background:${img ? `url('${img}') center/cover no-repeat` : "#1f2937"};
          position:relative;
        ">
          <span style="
            position:absolute; top:8px; left:8px;
            background:#ea580c; color:#fff; font-size:12px;
            padding:3px 8px; border-radius:6px;
          ">🕐 ${horaBadge}</span>
        </div>

        <div style="padding:10px;">
          <h4 style="margin:0 0 8px 0; font-size:15px;">${p.nombre}</h4>
          <div style="display:flex; justify-content:space-between; font-size:13px; color:#94a3b8;">
            ${p.precios_buggy
              ? `<span>Por buggy: ${Object.entries(p.precios_buggy).map(([n, $]) => `${esc(n)}p <strong style="color:#e2e8f0;">$${esc($)}</strong>`).join(" · ")}</span>`
              : p.precio_grupo
              ? `<span>Grupo hasta ${esc(p.precio_grupo.personas)}: <strong style="color:#e2e8f0;">$${esc(p.precio_grupo.precio)}</strong> · extra <strong style="color:#e2e8f0;">$${esc(p.precio_grupo.extra)}</strong></span>`
              : `<span>Adulto: <strong style="color:#e2e8f0;">$${precio.adulto}</strong></span>
            <span>Niño: <strong style="color:#e2e8f0;">$${precio.nino}</strong></span>`}
          </div>
        </div>
      </div>
    `;
  }).join("");
}

async function abrirReservaCatalogo(productoId) {
  try {
    const producto = (window.__catalogoProductos || []).find(p => p.id === productoId);
    if (!producto) {
      alert("No se encontró la excursión seleccionada");
      return;
    }

    const hoteles = await fetchHoteles();
    window.__catalogoHoteles = hoteles;
    window.__catalogoProductoActual = producto;

    const opcionesHoteles = hoteles.map(h => `<option value="${h.nombre}">${h.nombre}</option>`).join("");

    const horariosProducto = Array.isArray(producto.horarios) && producto.horarios.length
      ? producto.horarios
      : [];

    const turnoHTML = horariosProducto.length > 0 ? `
      <label style="font-size:13px; color:#94a3b8;">Horario</label>
      <select id="cat-turno" required>
        ${horariosProducto.length > 1 ? `<option value="">Elegir horario</option>` : ""}
        ${horariosProducto.map(h => `<option value="${esc(h)}">${esc(h)}</option>`).join("")}
      </select>
    ` : "";

    getContent().innerHTML = `
      <div style="display:flex; align-items:center; gap:10px; margin-bottom:16px; flex-wrap:wrap;">
        <button type="button" onclick="menuCatalogoReservas()">⬅ Volver al catálogo</button>
        <h2 style="margin:0;">${producto.nombre}</h2>
      </div>

      <form id="catalogoReservaForm" style="display:grid; gap:10px; max-width:520px;">
        <input type="text" id="cat-cliente" placeholder="Nombre del cliente" required>
        <input type="tel" id="cat-telefono" placeholder="Teléfono" required>
        <input type="email" id="cat-email" placeholder="Email" required>

        <select id="cat-hotel" required>
          <option value="">Seleccionar hotel</option>
          ${opcionesHoteles}
        </select>

        <label style="font-size:13px; color:#94a3b8;">Número de habitación</label>
        <input type="text" id="cat-habitacion" placeholder="Ej: 1204">

        ${producto.precios_buggy ? `<div id="cat-buggies">${buggiesCamposHtml(producto.precios_buggy)}</div>` : `
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
          <div>
            <label style="font-size:13px; color:#94a3b8;">Adultos</label>
            <input type="number" id="cat-adultos" min="1" value="1" required>
          </div>
          <div>
            <label style="font-size:13px; color:#94a3b8;">Niños</label>
            <input type="number" id="cat-ninos" min="0" value="0">
          </div>
        </div>`}

        ${turnoHTML}

        <label style="font-size:13px; color:#94a3b8;">Pick Up Time</label>
        <select id="cat-pickup-select" style="display:none;"></select>
        <input type="text" id="cat-pickup-nuevo" placeholder="Ej: 7:15 AM Lobby">
        <small id="cat-pickup-hint" style="color:#64748b; font-size:12px; margin-top:-4px;"></small>

        <label style="font-size:13px; color:#94a3b8;">Fecha</label>
        <input type="date" id="cat-fecha" required>

        <label style="font-size:13px; color:#94a3b8;">Descuento ($)</label>
        <input type="number" id="cat-descuento" value="0" min="0">

        <label style="font-size:13px; color:#94a3b8;">Precio total</label>
        <input type="number" id="cat-precio" min="0" step="0.01">

        <label style="display:flex; align-items:center; gap:8px; font-size:14px;">
          <input type="checkbox" id="cat-precioManual" style="width:auto;">
          🔒 Precio manual
        </label>

        <div style="font-size:18px; font-weight:bold; margin-top:6px;">
          Total: $<span id="cat-total-preview">0.00</span>
        </div>

        <button type="submit">💾 Guardar Reserva</button>
      </form>
    `;

    document.getElementById("cat-hotel").addEventListener("change", () => {
      autoDatosCatalogo();
      sugerirPickupCatalogo();
    });
    document.getElementById("cat-buggies")?.addEventListener("input", autoDatosCatalogo);
    document.getElementById("cat-adultos")?.addEventListener("input", autoDatosCatalogo);
    document.getElementById("cat-ninos")?.addEventListener("input", autoDatosCatalogo);
    document.getElementById("cat-descuento").addEventListener("input", autoDatosCatalogo);
    document.getElementById("cat-precioManual").addEventListener("change", autoDatosCatalogo);
    // Escribir un precio a mano lo marca como manual, para que no se recalcule encima.
    document.getElementById("cat-precio").addEventListener("input", () => {
      document.getElementById("cat-precioManual").checked = true;
      autoDatosCatalogo();
    });

    document.getElementById("cat-turno")?.addEventListener("change", sugerirPickupCatalogo);

    document.getElementById("cat-pickup-select")?.addEventListener("change", () => {
      const select = document.getElementById("cat-pickup-select");
      const nuevoInput = document.getElementById("cat-pickup-nuevo");
      if (select.value === "__nuevo__") {
        nuevoInput.style.display = "";
        nuevoInput.value = "";
        nuevoInput.focus();
      } else {
        nuevoInput.style.display = "none";
      }
    });

    document.getElementById("catalogoReservaForm")
      .addEventListener("submit", guardarReservaCatalogo);

    autoDatosCatalogo();

  } catch (err) {
    console.error("Error abriendo formulario de catálogo:", err);
    alert("No se pudo abrir el formulario ⚠️");
  }
}

function autoDatosCatalogo() {
  const producto = window.__catalogoProductoActual;
  if (!producto) return;

  const adultos = parseInt(document.getElementById("cat-adultos")?.value) || 0;
  const ninos = parseInt(document.getElementById("cat-ninos")?.value) || 0;
  const descuento = parseFloat(document.getElementById("cat-descuento")?.value) || 0;
  const precioManual = document.getElementById("cat-precioManual")?.checked;

  const precioInput = document.getElementById("cat-precio");
  const totalPreview = document.getElementById("cat-total-preview");

  const bruto = producto.precios_buggy
    ? leerBuggies(producto.precios_buggy)?.total || 0
    : totalPersonas(producto, adultos, ninos);
  const total = Math.max(0, bruto - descuento);

  if (!precioManual && precioInput) {
    precioInput.value = total;
  }

  if (totalPreview) {
    const totalMostrado = precioManual ? (parseFloat(precioInput?.value) || 0) : total;
    totalPreview.textContent = totalMostrado.toFixed(2);
  }
}

// Devuelve el turno seleccionado en el formulario, o "default" si la
// excursión no tiene turnos/horarios configurados
function getTurnoActualCatalogo() {
  return document.getElementById("cat-turno")?.value || "default";
}

// Busca TODOS los pickups guardados para hotel + excursión + turno específico
// (se van acumulando cada vez que se usa uno nuevo en una reserva)
function obtenerPickupsGuardados(hotel, excursionKey, turno) {
  if (!hotel || !hotel.pickups || !hotel.pickups[excursionKey]) return [];

  const guardado = hotel.pickups[excursionKey];
  if (!guardado || typeof guardado !== "object") return [];

  const lista = listaPickups(guardado[turno]);

  // Si no hay nada para este turno pero sí un "default" (reservas hechas
  // antes de tener turnos), lo sumamos como opción también
  if (turno !== "default") {
    listaPickups(guardado.default).forEach(v => {
      if (!lista.includes(v)) lista.push(v);
    });
  }

  return lista;
}

// Rellena el desplegable con los pickups ya guardados para este
// hotel+excursión+turno. Si no hay ninguno, muestra el campo de texto
// para escribir uno nuevo (que quedará guardado para la próxima vez).
function sugerirPickupCatalogo() {
  const producto = window.__catalogoProductoActual;
  const hoteles = window.__catalogoHoteles || [];
  const select = document.getElementById("cat-pickup-select");
  const nuevoInput = document.getElementById("cat-pickup-nuevo");
  const hint = document.getElementById("cat-pickup-hint");
  if (!producto || !select || !nuevoInput) return;

  const hotelNombre = document.getElementById("cat-hotel")?.value || "";
  const excursionKey = producto.slug || producto.nombre;
  const turno = getTurnoActualCatalogo();
  const hotel = hoteles.find(h => h.nombre === hotelNombre);

  const guardados = obtenerPickupsGuardados(hotel, excursionKey, turno);

  if (guardados.length > 0) {
    select.innerHTML = guardados.map(p => `<option value="${esc(p)}">${esc(p)}</option>`).join("")
      + `<option value="__nuevo__">➕ Otro / nuevo pickup...</option>`;
    select.style.display = "";
    select.value = guardados[0];
    nuevoInput.style.display = "none";
    nuevoInput.value = "";
    if (hint) {
      const plural = guardados.length > 1 ? "s" : "";
      hint.textContent = `📌 ${guardados.length} pickup${plural} guardado${plural} para ${hotelNombre}${turno !== "default" ? ` (horario ${turno})` : ""}. Elige uno o agrega uno nuevo.`;
    }
  } else {
    select.innerHTML = "";
    select.style.display = "none";
    nuevoInput.style.display = "";
    nuevoInput.value = "";
    if (hint) hint.textContent = hotelNombre ? "Sin pickup guardado aún para este horario, escríbelo y se recordará." : "";
  }
}

async function guardarReservaCatalogo(e) {
  e.preventDefault();

  const producto = window.__catalogoProductoActual;
  if (!producto) return;

  const pickupSelect = document.getElementById("cat-pickup-select");
  const pickupNuevo = document.getElementById("cat-pickup-nuevo");
  const usandoSelect = pickupSelect && pickupSelect.style.display !== "none" && pickupSelect.value !== "__nuevo__";
  const pickupFinal = usandoSelect ? pickupSelect.value : (pickupNuevo?.value.trim() || "");

  if (!pickupFinal) {
    alert("Debes indicar el pickup: selecciona uno guardado o escribe uno nuevo ⚠️");
    return;
  }

  const elegidos = leerBuggies();
  if (producto.precios_buggy && !elegidos) {
    alert("Indica cuántos buggies lleva la reserva ⚠️");
    return;
  }

  const reserva = {
    cliente: document.getElementById("cat-cliente").value.trim(),
    telefono: document.getElementById("cat-telefono").value.trim(),
    email: document.getElementById("cat-email").value.trim(),
    hotel: document.getElementById("cat-hotel").value,
    habitacion: document.getElementById("cat-habitacion").value.trim() || null,
    excursion: producto.slug || producto.nombre,
    producto_id: producto.id,
    hora: document.getElementById("cat-turno")?.value || null,
    buggies: elegidos?.buggies || null,
    adultos: elegidos?.personas || parseInt(document.getElementById("cat-adultos")?.value) || 1,
    ninos: parseInt(document.getElementById("cat-ninos")?.value) || 0,
    pickup: pickupFinal,
    fecha: document.getElementById("cat-fecha").value,
    precio: parseFloat(document.getElementById("cat-precio").value) || 0,
    descuento: parseFloat(document.getElementById("cat-descuento").value) || 0
  };

  if (pasaDelMaximo(producto, reserva.adultos + reserva.ninos)) return;
  if (!await confirmaCupo(producto, reserva.fecha, reserva.hora)) return;

  // Guardar también envía el voucher (tarda): sin esto, un doble clic crea dos reservas.
  const boton = e.target.querySelector('button[type="submit"]');
  boton.disabled = true;
  boton.textContent = "Guardando...";

  try {
    const { data: creada, error } = await supabaseClient
      .from("reservas")
      .insert([reserva])
      .select("id")
      .single();

    if (error) throw error;

    // Suma el pickup a los guardados de este hotel + excursión + turno.
    await recordarPickupCatalogo(reserva.hotel, reserva.excursion, getTurnoActualCatalogo(), pickupFinal);

    let aviso = `Reserva guardada ✅\n\nTicket: ${codigoTicket("panel", creada.id)}`;
    if (reserva.email && creada?.id) {
      const enviado = await notificarCliente("nueva", "panel", creada.id);
      aviso += enviado
        ? `\n\nVoucher enviado a ${reserva.email} ✉️`
        : "\n\n⚠️ No se pudo enviar el voucher por correo. Puedes reenviarlo desde el botón ✉️ Email.";
    }
    alert(aviso);
    mostrarReservas();
  } catch (err) {
    console.error("Error guardando reserva desde catálogo:", err);
    boton.disabled = false;
    boton.textContent = "💾 Guardar Reserva";
    alert(
      "No se pudo guardar la reserva ⚠️\n\n" +
      "Error: " + (err.message || JSON.stringify(err))
    );
  }
}

// Añade el pickup a hoteles.pickups para hotel+excursión+turno, sin borrar los anteriores.
// El primero de la lista es el habitual: es el que enseña la web.
async function recordarPickupCatalogo(hotelNombre, excursionKey, turno, pickupValue) {
  if (!hotelNombre || !excursionKey || !pickupValue || !pickupValue.trim()) return;

  try {
    // Se lee de nuevo: otra persona pudo añadir pickups mientras se llenaba el formulario.
    const { data: hotel, error: errHotel } = await supabaseClient
      .from("hoteles")
      .select("id, pickups")
      .eq("nombre", hotelNombre)
      .limit(1)
      .single();
    if (errHotel) throw errHotel;

    const guardados = obtenerPickupsGuardados(hotel, excursionKey, turno);
    if (guardados.includes(pickupValue.trim())) return;
    guardados.push(pickupValue.trim());

    const pickupsActual = (hotel.pickups && typeof hotel.pickups === "object") ? hotel.pickups : {};
    const pickupsExcursion = (pickupsActual[excursionKey] && typeof pickupsActual[excursionKey] === "object")
      ? pickupsActual[excursionKey]
      : {};

    const nuevosPickups = {
      ...pickupsActual,
      [excursionKey]: {
        ...pickupsExcursion,
        [turno]: guardados.length === 1 ? guardados[0] : guardados
      }
    };

    const { error } = await supabaseClient
      .from("hoteles")
      .update({ pickups: nuevosPickups })
      .eq("id", hotel.id);

    if (error) throw error;

  } catch (err) {
    // No bloqueamos el flujo de reserva por esto, solo lo dejamos en consola
    console.error("No se pudo recordar el pickup para la próxima vez:", err);
  }
}

// =======================
// 📝 BLOG (artículos de puntacanagoing.com/blog)
// =======================
// El texto se escribe en Markdown; la web lo convierte a HTML (marked + DOMPurify).

function mdAHtmlSeguro(md) {
  if (!window.marked || !window.DOMPurify) return `<pre>${esc(md)}</pre>`;
  return DOMPurify.sanitize(marked.parse(String(md || "")));
}

async function menuBlog() {
  getContent().innerHTML = `<h2>Blog</h2><p>Cargando...</p>`;
  const { data, error } = await supabaseClient
    .from("posts")
    .select("id, slug, titulo, publicado, publicado_at, updated_at")
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Error cargando posts:", error);
    getContent().innerHTML = `<h2>Blog</h2><p>⚠️ No se pudieron cargar los artículos.</p>`;
    return;
  }

  const filas = (data || []).map(p => `
    <tr>
      <td><strong>${esc(p.titulo)}</strong><br><small style="opacity:.7;">/blog/${esc(p.slug)}</small></td>
      <td>${p.publicado ? "🟢 Publicado" : "⚪ Borrador"}</td>
      <td>${p.publicado_at ? esc(new Date(p.publicado_at).toLocaleDateString("es-DO")) : "-"}</td>
      <td>
        <button onclick="formBlog(${p.id})">✏️ Editar</button>
        ${p.publicado ? `<a href="${WEB_BASE_URL}blog/${esc(p.slug)}" target="_blank" rel="noopener"><button type="button">🔗 Ver</button></a>` : ""}
        <button onclick="eliminarPost(${p.id})">❌</button>
      </td>
    </tr>`).join("");

  getContent().innerHTML = `
    <h2>Blog</h2>
    <p style="opacity:.8;">Artículos para Google y ChatGPT. Solo se ven en la web los que están <strong>publicados</strong>.</p>
    <button type="button" onclick="formBlog()" style="margin-bottom:16px;">➕ Nuevo artículo</button>
    ${data?.length ? `
      <table class="reservations-table">
        <tr><th>Título</th><th>Estado</th><th>Publicado</th><th>Acciones</th></tr>
        ${filas}
      </table>` : `<p>Todavía no hay artículos.</p>`}
  `;
}

async function formBlog(id) {
  let post = { titulo: "", slug: "", resumen: "", contenido: "", portada_url: "", tours: [], publicado: false };

  const [{ data: productos }, postRes] = await Promise.all([
    supabaseClient.from("productos").select("slug, nombre").eq("activo_web", true).order("nombre"),
    id ? supabaseClient.from("posts").select("*").eq("id", id).single() : Promise.resolve({ data: null })
  ]);
  if (id) {
    if (postRes.error || !postRes.data) { alert("No se encontró el artículo ⚠️"); return menuBlog(); }
    post = postRes.data;
  }
  const elegidos = new Set(Array.isArray(post.tours) ? post.tours : []);

  getContent().innerHTML = `
    <button type="button" onclick="menuBlog()">⬅ Volver</button>
    <h2>${id ? "Editar artículo" : "Nuevo artículo"}</h2>

    <div style="display:grid; gap:14px; max-width:860px;">
      <label>Título
        <input id="post_titulo" value="${esc(post.titulo)}" placeholder="Ej: What to bring to Saona Island">
      </label>

      <label>Dirección (se genera sola del título)
        <div style="display:flex; align-items:center; gap:6px;">
          <span style="opacity:.7;">/blog/</span>
          <input id="post_slug" value="${esc(post.slug)}" placeholder="what-to-bring-to-saona-island">
        </div>
      </label>

      <label>Resumen (lo que sale en Google y al compartir; ideal 120–160 letras)
        <textarea id="post_resumen" rows="2" maxlength="300">${esc(post.resumen)}</textarea>
        <small id="post_resumen_n" style="opacity:.7;"></small>
      </label>

      <div>
        <div>Foto de portada</div>
        <img id="post_portada_img" src="${esc(post.portada_url || "")}" alt=""
          style="${post.portada_url ? "" : "display:none;"} width:260px; height:150px; object-fit:cover; border-radius:10px; margin:6px 0;">
        <input type="file" id="post_portada_file" accept="image/*">
      </div>

      <label>Texto del artículo (Markdown)
        <small style="display:block; opacity:.7; margin:4px 0;">
          ## Título de sección · **negrita** · - lista · [texto del enlace](https://www.puntacanagoing.com/tour/saona-classic) · ![foto](https://...)
        </small>
        <textarea id="post_contenido" rows="18" style="font-family:monospace;">${esc(post.contenido)}</textarea>
      </label>

      <div>
        <div>Excursiones relacionadas (salen al final del artículo con botón de reservar)</div>
        <div style="display:flex; flex-wrap:wrap; gap:6px 16px; margin-top:6px; max-height:180px; overflow:auto;">
          ${(productos || []).map(p => `
            <label style="display:flex; gap:6px; align-items:center; font-weight:400;">
              <input type="checkbox" class="post_tour" value="${esc(p.slug)}" ${elegidos.has(p.slug) ? "checked" : ""}> ${esc(p.nombre)}
            </label>`).join("")}
        </div>
      </div>

      <label style="display:flex; gap:8px; align-items:center;">
        <input type="checkbox" id="post_publicado" ${post.publicado ? "checked" : ""}> Publicado (visible en la web)
      </label>

      <div style="display:flex; gap:10px;">
        <button type="button" onclick="guardarPost(${id || "null"})">💾 Guardar</button>
        <button type="button" onclick="vistaPreviaPost()">👁 Vista previa</button>
      </div>

      <div id="post_preview" style="display:none; background:#fff; color:#111; padding:20px; border-radius:12px; line-height:1.7;"></div>
    </div>
  `;

  const titulo = document.getElementById("post_titulo");
  const slug = document.getElementById("post_slug");
  let slugManual = !!post.slug;
  slug.addEventListener("input", () => { slugManual = true; });
  titulo.addEventListener("input", () => { if (!slugManual) slug.value = slugify(titulo.value); });

  const resumen = document.getElementById("post_resumen");
  const contador = () => { document.getElementById("post_resumen_n").textContent = `${resumen.value.length} letras`; };
  resumen.addEventListener("input", contador);
  contador();

  document.getElementById("post_portada_file").addEventListener("change", (e) => {
    const f = e.target.files[0];
    const img = document.getElementById("post_portada_img");
    if (f) { img.src = URL.createObjectURL(f); img.style.display = ""; }
  });
}

function vistaPreviaPost() {
  const box = document.getElementById("post_preview");
  box.innerHTML = `<h1>${esc(document.getElementById("post_titulo").value)}</h1>` +
    mdAHtmlSeguro(document.getElementById("post_contenido").value);
  box.style.display = "block";
  box.scrollIntoView({ behavior: "smooth" });
}

async function guardarPost(id) {
  const titulo = document.getElementById("post_titulo").value.trim();
  const slug = slugify(document.getElementById("post_slug").value || titulo);
  const resumen = document.getElementById("post_resumen").value.trim();
  const contenido = document.getElementById("post_contenido").value;
  const publicado = document.getElementById("post_publicado").checked;
  const tours = [...document.querySelectorAll(".post_tour:checked")].map(c => c.value);
  const file = document.getElementById("post_portada_file").files[0];

  if (!titulo || !slug) return alert("Pon un título ⚠️");
  if (publicado && (!resumen || !contenido.trim())) return alert("Para publicar hace falta resumen y texto ⚠️");

  const datos = { titulo, slug, resumen, contenido, tours, publicado, updated_at: new Date().toISOString() };

  try {
    if (file) {
      if (!file.type.startsWith("image/")) throw new Error("La portada no es una imagen");
      if (file.size > 8 * 1024 * 1024) throw new Error("La portada pesa más de 8 MB");
      const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
      const ruta = `blog/${slug}-${Date.now()}.${ext}`;
      const { error: upErr } = await supabaseClient.storage
        .from("product-images")
        .upload(ruta, file, { contentType: file.type, cacheControl: "31536000" });
      if (upErr) throw upErr;
      datos.portada_url = supabaseClient.storage.from("product-images").getPublicUrl(ruta).data.publicUrl;
    }

    // La fecha de publicación se fija la primera vez que se publica.
    if (publicado) {
      const previo = id ? (await supabaseClient.from("posts").select("publicado_at").eq("id", id).single()).data : null;
      datos.publicado_at = previo?.publicado_at || new Date().toISOString();
    }

    const { error } = id
      ? await supabaseClient.from("posts").update(datos).eq("id", id)
      : await supabaseClient.from("posts").insert([datos]);
    if (error) throw error;

    alert(publicado ? `Artículo publicado ✅\n\n${WEB_BASE_URL}blog/${slug}` : "Borrador guardado ✅");
    menuBlog();
  } catch (err) {
    console.error("Error guardando post:", err);
    const msg = String(err.message || err);
    alert(msg.includes("duplicate") ? "Ya existe un artículo con esa dirección. Cambia la dirección ⚠️" : "No se pudo guardar ⚠️\n\n" + msg);
  }
}

async function eliminarPost(id) {
  if (!confirm("¿Borrar este artículo? No se puede deshacer.")) return;
  const { error } = await supabaseClient.from("posts").delete().eq("id", id);
  if (error) { console.error(error); alert("No se pudo borrar ⚠️"); return; }
  menuBlog();
}

// =======================
// 📡 RADAR (Instagram de la competencia)
// =======================
// Los datos los recoge la Edge Function "radar" cada 15 min. Aquí solo se leen;
// agregar, pausar, silenciar y quitar competidores es solo para admin.
const RADAR_ESTADOS = {
  normal: ["Normal", "badge-default"],
  en_ascenso: ["📈 En ascenso", "badge-cash"],
  viral: ["🔥 Viral", "badge-paid"],
  mega_viral: ["🚀 Mega viral", "badge-manual"]
};
let radarDatos = { cuentas: [], posts: [] };

function radarNum(n) {
  return n === null || n === undefined ? "—" : Number(n).toLocaleString("es-DO");
}

function radarFecha(f) {
  return new Date(f).toLocaleString("es-DO", {
    timeZone: "America/Santo_Domingo", day: "numeric", month: "short", hour: "numeric", minute: "2-digit"
  });
}

function radarEsAdmin() {
  return JSON.parse(localStorage.getItem("currentUser") || "{}").rol === "admin";
}

async function menuRadar() {
  getContent().innerHTML = `<h2>Radar</h2><p>Cargando...</p>`;
  const hace72h = new Date(Date.now() - 72 * 36e5).toISOString();

  const [cuentas, posts, ultima] = await Promise.all([
    supabaseClient.from("radar_competidores").select("*").order("usuario"),
    supabaseClient.from("radar_posts").select("*").gte("publicado_at", hace72h)
      .order("score", { ascending: false, nullsFirst: false }).order("publicado_at", { ascending: false }),
    supabaseClient.from("radar_ejecuciones").select("inicio, duracion_ms, ok, errores").order("id", { ascending: false }).limit(1)
  ]);
  const error = cuentas.error || posts.error || ultima.error;
  if (error) {
    console.error("Error cargando el radar:", error);
    getContent().innerHTML = `<h2>Radar</h2><p>⚠️ No se pudo cargar el radar.</p>`;
    return;
  }

  radarDatos = { cuentas: cuentas.data, posts: posts.data };
  const admin = radarEsAdmin();
  const rev = ultima.data[0];
  const enCurso = rev && rev.duracion_ms === null && Date.now() - new Date(rev.inicio) < 3 * 6e4;
  const excursiones = [...new Set(posts.data.map(p => p.excursion).filter(Boolean))].sort();

  getContent().innerHTML = `
    <h2>Radar</h2>
    <p style="opacity:.8;">
      ${rev ? `Última revisión: ${esc(radarFecha(rev.inicio))} ${rev.ok ? "✅" : enCurso ? "⏳ en curso" : `⚠️ ${esc(rev.errores[0]?.error || "no terminó")}`}`
            : "Todavía no se ha hecho ninguna revisión."}
      ${admin ? `<button type="button" id="radar_revisar" onclick="revisarRadar()">🔄 Revisar ahora</button>` : ""}
    </p>

    <h3>Publicaciones de las últimas 72 horas</h3>
    <div style="display:flex; flex-wrap:wrap; gap:10px; margin-bottom:12px;">
      <select id="radar_f_estado" aria-label="Filtrar por estado" onchange="pintarRadarPosts()">
        <option value="">Todos los estados</option>
        ${Object.entries(RADAR_ESTADOS).map(([k, [t]]) => `<option value="${k}">${t}</option>`).join("")}
      </select>
      <select id="radar_f_cuenta" aria-label="Filtrar por competidor" onchange="pintarRadarPosts()">
        <option value="">Todos los competidores</option>
        ${cuentas.data.map(c => `<option value="${c.id}">@${esc(c.usuario)}</option>`).join("")}
      </select>
      <select id="radar_f_excursion" aria-label="Filtrar por excursión" onchange="pintarRadarPosts()">
        <option value="">Todas las excursiones</option>
        ${excursiones.map(x => `<option>${esc(x)}</option>`).join("")}
      </select>
    </div>
    <div id="radar_posts"></div>

    <h3 style="margin-top:28px;">Competidores (${cuentas.data.length})</h3>
    ${admin ? `
      <form onsubmit="agregarCompetidor(event)" style="display:flex; flex-wrap:wrap; gap:10px; margin-bottom:12px;">
        <input id="radar_usuario" aria-label="Usuario de Instagram" placeholder="@usuario de Instagram" required
          autocapitalize="off" autocorrect="off" spellcheck="false" style="max-width:280px;">
        <button type="submit" id="radar_agregar">➕ Agregar</button>
      </form>` : ""}
    ${cuentas.data.length ? `
      <table class="reservations-table">
        <tr><th>Cuenta</th><th>Seguidores</th><th>Estado</th>${admin ? "<th>Acciones</th>" : ""}</tr>
        ${cuentas.data.map(c => `
          <tr>
            <td>
              ${c.foto_url ? `<img src="${esc(c.foto_url)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()"
                style="width:32px; height:32px; border-radius:50%; vertical-align:middle; margin-right:6px;">` : ""}
              <a href="https://www.instagram.com/${esc(c.usuario)}/" target="_blank" rel="noopener" style="color:inherit;">@${esc(c.usuario)}</a>
            </td>
            <td>${radarNum(c.seguidores)}</td>
            <td>${!c.activo ? "⏸ Pausado" : c.error ? `⚠️ ${esc(c.error)}` : "🟢 Vigilando"}${c.silenciado ? " · 🔕 Sin alertas" : ""}</td>
            ${admin ? `<td>
              <button onclick="cambiarCompetidor(${c.id}, { activo: ${!c.activo} })">${c.activo ? "⏸ Pausar" : "▶️ Reanudar"}</button>
              <button onclick="cambiarCompetidor(${c.id}, { silenciado: ${!c.silenciado} })">${c.silenciado ? "🔔 Activar alertas" : "🔕 Silenciar"}</button>
              <button onclick="quitarCompetidor(${c.id})" aria-label="Quitar a @${esc(c.usuario)}">❌</button>
            </td>` : ""}
          </tr>`).join("")}
      </table>` : `<p>Todavía no hay competidores en la lista.</p>`}
  `;
  pintarRadarPosts();
}

function pintarRadarPosts() {
  const estado = document.getElementById("radar_f_estado").value;
  const cuenta = document.getElementById("radar_f_cuenta").value;
  const excursion = document.getElementById("radar_f_excursion").value;
  const usuarios = new Map(radarDatos.cuentas.map(c => [c.id, c.usuario]));

  const posts = radarDatos.posts.filter(p =>
    (!estado || p.estado === estado) &&
    (!cuenta || p.competidor_id === Number(cuenta)) &&
    (!excursion || p.excursion === excursion));

  document.getElementById("radar_posts").innerHTML = posts.length ? `
    <table class="reservations-table">
      <tr><th></th><th>Publicación</th><th>Estado</th><th>Vistas</th><th>Likes</th><th>Coment.</th><th>Interacción</th></tr>
      ${posts.map(p => {
        const horas = Math.max(1, (Date.now() - new Date(p.publicado_at)) / 36e5);
        const [texto, clase] = RADAR_ESTADOS[p.estado];
        const link = /^https:/.test(p.permalink || "") ? p.permalink : "";
        return `
        <tr>
          <td>${p.miniatura_url ? `<img src="${esc(p.miniatura_url)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()"
            style="width:54px; height:72px; object-fit:cover; border-radius:8px;">` : ""}</td>
          <td style="white-space:normal; min-width:240px;">
            <strong>@${esc(usuarios.get(p.competidor_id))}</strong> · ${p.es_reel ? "Reel" : "Publicación"} · ${esc(radarFecha(p.publicado_at))}
            ${p.excursion ? `<br>${esc(p.excursion)}` : ""}
            <br><small style="opacity:.75;">${esc((p.texto || "").slice(0, 140))}</small>
            ${link ? `<br><a href="${esc(link)}" target="_blank" rel="noopener" style="color:#7dd3fc;">Ver en Instagram</a>` : ""}
          </td>
          <td><span class="badge ${clase}">${texto}</span>${p.score !== null ? `<br><small>${radarNum(p.score)}× su normal</small>` : ""}</td>
          <td>${radarNum(p.vistas)}${p.vistas !== null ? `<br><small>${radarNum(Math.round(p.vistas / horas))}/h</small>` : ""}</td>
          <td>${radarNum(p.likes)}</td>
          <td>${radarNum(p.comentarios)}</td>
          <td>${p.vistas && p.likes !== null && p.comentarios !== null ? ((p.likes + p.comentarios) / p.vistas * 100).toFixed(1) + " %" : "—"}</td>
        </tr>`;
      }).join("")}
    </table>` : `<p>No hay publicaciones que mostrar.</p>`;
}

// Llama a la función y devuelve su respuesta; si falla, lanza el mensaje que dio el servidor.
async function llamarRadar(body) {
  const { data, error } = await supabaseClient.functions.invoke("radar", { body });
  if (!error) return data;
  const detalle = await error.context?.json?.().catch(() => null);
  throw new Error(detalle?.error || "El radar no responde");
}

async function agregarCompetidor(e) {
  e.preventDefault();
  const btn = document.getElementById("radar_agregar");
  btn.disabled = true;
  btn.textContent = "Comprobando...";
  try {
    await llamarRadar({ accion: "agregar", usuario: document.getElementById("radar_usuario").value });
    await menuRadar();
  } catch (err) {
    alert("No se pudo agregar ⚠️\n\n" + err.message);
    btn.disabled = false;
    btn.textContent = "➕ Agregar";
  }
}

async function revisarRadar() {
  const btn = document.getElementById("radar_revisar");
  btn.disabled = true;
  btn.textContent = "Revisando...";
  try {
    await llamarRadar({ accion: "ciclo" });
  } catch (err) {
    alert("No se pudo revisar ⚠️\n\n" + err.message);
  }
  await menuRadar();
}

async function cambiarCompetidor(id, cambio) {
  const { error } = await supabaseClient.from("radar_competidores").update(cambio).eq("id", id);
  if (error) { console.error(error); alert("No se pudo guardar ⚠️"); return; }
  menuRadar();
}

async function quitarCompetidor(id) {
  if (!confirm("¿Quitar este competidor? Se borra también todo su historial y no se puede deshacer.\n\nPara dejar de vigilarlo sin perder el historial, usa Pausar.")) return;
  const { error } = await supabaseClient.from("radar_competidores").delete().eq("id", id);
  if (error) { console.error(error); alert("No se pudo quitar ⚠️"); return; }
  menuRadar();
}
