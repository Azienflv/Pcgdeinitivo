import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// ============================================================
// notificar-reserva (v5)
// Envía al cliente, desde booking@puntacanagoing.com (Zoho), el
// voucher de su reserva: confirmación, edición o cancelación.
//
// SEGURIDAD: el navegador solo manda { tipo, fuente, id }. La función
// lee la reserva en la base de datos y arma el correo; nunca acepta
// destinatario ni contenido desde fuera.
//   - fuente "web" + tipo "nueva": sin login, solo una vez por reserva
//     y dentro de los 15 minutos siguientes a crearla.
//   - todo lo demás: solo staff logueado (tabla perfiles).
// ============================================================

const ZOHO_CLIENT_ID = Deno.env.get("ZOHO_CLIENT_ID")!;
const ZOHO_CLIENT_SECRET = Deno.env.get("ZOHO_CLIENT_SECRET")!;
const ZOHO_REFRESH_TOKEN = Deno.env.get("ZOHO_REFRESH_TOKEN")!;
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const FROM_ADDRESS = "booking@puntacanagoing.com";
const WHATSAPP = "18293319938";
const WEB_URL = "https://www.puntacanagoing.com";
const LOGO_URL = `${WEB_URL}/assets/imagines/logo.png`;
const VENTANA_WEB_MIN = 15;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function esc(v: unknown): string {
  return String(v ?? "").replace(/[&<>"']/g, (m) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[m]!));
}

// ---------- Zoho ----------
async function getAccessToken(): Promise<string> {
  const res = await fetch("https://accounts.zoho.com/oauth/v2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: ZOHO_CLIENT_ID,
      client_secret: ZOHO_CLIENT_SECRET,
      refresh_token: ZOHO_REFRESH_TOKEN,
    }),
  });
  const data = await res.json();
  if (!data.access_token) {
    throw new Error("Zoho token error: " + JSON.stringify(data));
  }
  return data.access_token as string;
}

async function getAccountId(accessToken: string): Promise<string> {
  const res = await fetch("https://mail.zoho.com/api/accounts", {
    headers: { Authorization: `Zoho-oauthtoken ${accessToken}` },
  });
  const data = await res.json();
  const accountId = data?.data?.[0]?.accountId;
  if (!accountId) throw new Error("Zoho accountId error: " + JSON.stringify(data));
  return String(accountId);
}

async function sendMail(to: string, subject: string, html: string) {
  const accessToken = await getAccessToken();
  const accountId = await getAccountId(accessToken);
  const res = await fetch(`https://mail.zoho.com/api/accounts/${accountId}/messages`, {
    method: "POST",
    headers: {
      Authorization: `Zoho-oauthtoken ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      fromAddress: FROM_ADDRESS,
      toAddress: to,
      bccAddress: FROM_ADDRESS, // copia para el equipo
      subject,
      content: html,
      mailFormat: "html",
      askReceipt: "no",
    }),
  });
  const data = await res.json();
  if (!res.ok || data?.status?.code >= 400) {
    throw new Error("Zoho send error: " + JSON.stringify(data));
  }
  return data;
}

// ---------- Datos ----------
type Voucher = {
  id: number;
  codigo: string;
  cliente: string;
  email: string;
  telefono: string;
  excursion: string;
  fecha: string;
  hora: string;
  hotel: string;
  habitacion: string;
  pickup: string;
  buggies: Record<string, number> | null;
  adultos: number;
  ninos: number;
  total: number;
  pago: string;
};

function etiquetaPago(status: string, metodo: string): string {
  const s = (status || "").toLowerCase();
  if (s === "paid" || s === "confirmed") return "Paid";
  if (s === "pending_payment") return "PayPal payment received – being verified";
  if (s === "pending_cash" || metodo === "cash") return "Pay in cash on pickup";
  return "Pending";
}

function formatFecha(d: string): string {
  if (!d) return "-";
  const dt = new Date(`${d}T12:00:00Z`);
  if (isNaN(dt.getTime())) return d;
  return dt.toLocaleDateString("en-US", {
    weekday: "long", year: "numeric", month: "long", day: "numeric", timeZone: "UTC",
  });
}

async function cargarReserva(fuente: string, id: number): Promise<{ v: Voucher; row: any }> {
  if (fuente === "web") {
    const { data: r, error } = await admin.from("reservations").select("*").eq("id", id).single();
    if (error || !r) throw new Error("Reservation not found");
    return {
      row: r,
      v: {
        id: r.id,
        codigo: `PCG-W${r.id}`,
        cliente: r.client_name,
        email: r.email,
        telefono: r.phone,
        excursion: r.tour_name || r.tour_slug,
        fecha: r.selected_date,
        hora: r.selected_time,
        hotel: r.hotel_name,
        habitacion: r.room_number || r.habitacion || "",
        pickup: r.pickup_time,
        buggies: r.buggies || null,
        adultos: r.adults || 0,
        ninos: r.children || 0,
        total: Number(r.total || 0),
        pago: etiquetaPago(r.status, r.payment_method),
      },
    };
  }

  const { data: r, error } = await admin.from("reservas").select("*").eq("id", id).single();
  if (error || !r) throw new Error("Reservation not found");

  // El panel guarda el slug (o a veces el nombre); al cliente se le muestra el nombre.
  let nombreExcursion = r.excursion;
  const { data: productos } = await admin.from("productos").select("id, slug, nombre");
  const prod = (productos || []).find((p: any) =>
    (r.producto_id && p.id === r.producto_id) || p.slug === r.excursion || p.nombre === r.excursion
  );
  if (prod?.nombre) nombreExcursion = prod.nombre;

  return {
    row: r,
    v: {
      id: r.id,
      codigo: `PCG-P${r.id}`,
      cliente: r.cliente,
      email: r.email,
      telefono: r.telefono,
      excursion: nombreExcursion,
      fecha: r.fecha,
      hora: r.hora || "",
      hotel: r.hotel,
      habitacion: r.habitacion || "",
      pickup: r.pickup,
      buggies: r.buggies || null,
      adultos: r.adultos || 0,
      ninos: r.ninos || 0,
      // "precio" ya es el total final (el panel le resta el descuento al calcularlo)
      total: Number(r.precio || 0),
      pago: etiquetaPago(r.estado || "", r.metodo_pago || ""),
    },
  };
}

// ---------- Correo ----------
function fila(label: string, valor: string, destacado = false) {
  return `
    <tr>
      <td style="padding:10px 0;color:#64748b;font-size:14px;border-bottom:1px solid #f1f5f9;">${label}</td>
      <td style="padding:10px 0;text-align:right;font-size:14px;border-bottom:1px solid #f1f5f9;${destacado ? "font-weight:700;color:#0f172a;" : "color:#0f172a;"}">${valor}</td>
    </tr>`;
}

function buildEmail(tipo: string, v: Voucher): { subject: string; html: string } {
  const titulos: Record<string, { subject: string; heading: string; intro: string; badge: string; color: string }> = {
    nueva: {
      subject: `Booking confirmation ${v.codigo} – Punta Cana Going`,
      heading: "Your booking is confirmed",
      intro: "Thank you for booking with Punta Cana Going Tours. Here is your voucher — please keep it on your phone for the day of the tour.",
      badge: "CONFIRMED",
      color: "#16a34a",
    },
    voucher: {
      subject: `Your voucher ${v.codigo} – Punta Cana Going`,
      heading: "Your reservation voucher",
      intro: "Here is your reservation voucher — please keep it on your phone for the day of the tour.",
      badge: "CONFIRMED",
      color: "#16a34a",
    },
    editada: {
      subject: `Booking updated ${v.codigo} – Punta Cana Going`,
      heading: "Your booking has been updated",
      intro: "Your reservation details have changed. This is your updated voucher.",
      badge: "UPDATED",
      color: "#0ea5e9",
    },
    cancelada: {
      subject: `Booking cancelled ${v.codigo} – Punta Cana Going`,
      heading: "Your booking has been cancelled",
      intro: "Your reservation has been cancelled. If you think this is a mistake, reply to this email or contact us on WhatsApp.",
      badge: "CANCELLED",
      color: "#dc2626",
    },
  };
  const t = titulos[tipo] || titulos.voucher;

  const waText = encodeURIComponent(`Hello PCG Tours, about my booking ${v.codigo}`);
  const personas = `${v.adultos} adult${v.adultos === 1 ? "" : "s"}${v.ninos ? `, ${v.ninos} child${v.ninos === 1 ? "" : "ren"}` : ""}`;

  // { "2": 1 } -> "1 buggy (2 riders)"
  const buggies = Object.entries(v.buggies || {})
    .filter(([, n]) => n > 0)
    .map(([size, n]) => `${n} ${n === 1 ? "buggy" : "buggies"} (${size} ${size === "1" ? "rider" : "riders"}${n === 1 ? "" : " each"})`)
    .join(", ");

  const detalles = tipo === "cancelada"
    ? `
      <table role="presentation" width="100%" style="border-collapse:collapse;margin:8px 0 4px;">
        ${fila("Ticket number", esc(v.codigo), true)}
        ${fila("Tour", esc(v.excursion), true)}
        ${fila("Date", esc(formatFecha(v.fecha)))}
      </table>`
    : `
      <table role="presentation" width="100%" style="border-collapse:collapse;margin:8px 0 4px;">
        ${fila("Ticket number", esc(v.codigo), true)}
        ${fila("Tour", esc(v.excursion), true)}
        ${fila("Date", esc(formatFecha(v.fecha)))}
        ${v.hora ? fila("Start time", esc(v.hora)) : ""}
        ${fila("Pickup hotel", esc(v.hotel || "-"))}
        ${v.habitacion ? fila("Room", esc(v.habitacion)) : ""}
        ${fila("Pickup time", esc(v.pickup || "We will confirm it by WhatsApp"))}
        ${buggies ? fila("Buggies", esc(buggies)) : ""}
        ${fila("Guests", esc(buggies ? `${v.adultos} ${v.adultos === 1 ? "rider" : "riders"}` : personas))}
        ${fila("Total", `$${esc(v.total.toFixed(2))} USD`, true)}
        ${fila("Payment", esc(v.pago))}
      </table>`;

  const politicas = tipo === "cancelada" ? "" : `
      <div style="margin-top:20px;padding:14px 16px;background:#f8fafc;border-radius:10px;font-size:12px;color:#475569;line-height:1.6;">
        <strong style="color:#0f172a;">Cancellation &amp; refund policy</strong><br>
        a) Cancellation/refund is valid if requested 48 hours before the tour.<br>
        b) Medical certificate required if applicable.<br>
        c) No same-day changes allowed.<br>
        d) No refund for no-show.<br>
        e) Discounts are non-refundable.<br>
        f) No cancellations for special events such as Cirque du Soleil.
      </div>`;

  const html = `
<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f1f5f9;">
  <table role="presentation" width="100%" style="background:#f1f5f9;padding:24px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;font-family:Arial,Helvetica,sans-serif;">
        <tr><td style="background:#ffffff;padding:20px 24px 16px;text-align:center;border-bottom:4px solid #0ea5e9;">
          <a href="${WEB_URL}" style="text-decoration:none;">
            <img src="${LOGO_URL}" alt="Punta Cana Going Tours" width="180" style="display:block;margin:0 auto;border:0;max-width:180px;height:auto;">
          </a>
          <div style="color:#1e3a8a;font-size:11px;letter-spacing:2px;font-weight:700;margin-top:4px;">PREMIUM TOURS &amp; EXPERIENCES</div>
          <a href="${WEB_URL}" style="display:inline-block;margin-top:10px;color:#0284c7;font-size:14px;font-weight:700;text-decoration:none;">www.puntacanagoing.com &rarr;</a>
        </td></tr>
        <tr><td style="padding:24px;">
          <table role="presentation" width="100%"><tr>
            <td><div style="font-size:20px;font-weight:700;color:#0f172a;">${t.heading}</div>
                <div style="font-size:13px;color:#64748b;margin-top:2px;">Reservation voucher</div></td>
            <td align="right"><span style="display:inline-block;padding:6px 12px;border-radius:999px;background:${t.color};color:#fff;font-size:12px;font-weight:700;">${t.badge}</span></td>
          </tr></table>
          <p style="font-size:14px;color:#334155;line-height:1.6;margin:16px 0 8px;">Hi ${esc(v.cliente)},<br>${t.intro}</p>
          ${detalles}
          ${politicas}
          <div style="text-align:center;margin:24px 0 8px;">
            <a href="https://wa.me/${WHATSAPP}?text=${waText}" style="display:inline-block;background:#22c55e;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 22px;border-radius:10px;">Contact us on WhatsApp</a>
          </div>
        </td></tr>
        <tr><td style="padding:16px 24px;background:#f8fafc;text-align:center;font-size:12px;color:#94a3b8;line-height:1.6;">
          Punta Cana Going Tours · +1 829-331-9938 · booking@puntacanagoing.com<br>
          <a href="https://www.puntacanagoing.com" style="color:#64748b;">puntacanagoing.com</a>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;

  return { subject: t.subject, html };
}

// ---------- Permisos ----------
async function esStaff(req: Request): Promise<boolean> {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return false;
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data?.user) return false;
  const { data: perfil } = await admin.from("perfiles").select("id").eq("id", data.user.id).maybeSingle();
  return !!perfil;
}

// ---------- Handler ----------
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const body = await req.json().catch(() => ({}));
    const tipo = String(body?.tipo || "");
    const fuente = String(body?.fuente || "");
    const id = Number(body?.id);

    if (!["nueva", "voucher", "editada", "cancelada"].includes(tipo) ||
        !["web", "panel"].includes(fuente) || !Number.isInteger(id) || id <= 0) {
      return json({ error: "Invalid request" }, 400);
    }

    const publico = fuente === "web" && tipo === "nueva";

    if (!publico && !(await esStaff(req))) {
      return json({ error: "Not allowed" }, 403);
    }

    const { v, row } = await cargarReserva(fuente, id);

    if (!v.email || !/^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]{2,}$/.test(v.email)) {
      return json({ error: "Reservation has no valid email" }, 422);
    }

    if (publico) {
      const creada = new Date(row.created_at).getTime();
      if (Date.now() - creada > VENTANA_WEB_MIN * 60 * 1000) {
        return json({ error: "Confirmation window expired" }, 403);
      }
      // Marca como enviada de forma atómica: solo el primer llamado pasa.
      const { data: marcada, error: errMarca } = await admin
        .from("reservations")
        .update({ confirmacion_enviada_at: new Date().toISOString() })
        .eq("id", id)
        .is("confirmacion_enviada_at", null)
        .select("id");
      if (errMarca) throw errMarca;
      if (!marcada || marcada.length === 0) {
        return json({ ok: true, skipped: "already sent" });
      }
    }

    const { subject, html } = buildEmail(tipo, v);

    try {
      await sendMail(v.email, subject, html);
    } catch (err) {
      if (publico) {
        // Permite reintentar si Zoho falló
        await admin.from("reservations").update({ confirmacion_enviada_at: null }).eq("id", id);
      }
      throw err;
    }

    return json({ ok: true, enviado_a: v.email, codigo: v.codigo });
  } catch (err) {
    // El detalle queda en los logs de Supabase; al navegador solo un mensaje genérico.
    console.error("notificar-reserva error:", err);
    return json({ error: "The email could not be sent" }, 500);
  }
});
