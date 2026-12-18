import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import {
  type Alerta, clasificar, detectarExcursion, edadPendiente, enSilencio, ESTADOS,
  mensajeEstado, mensajeNuevas,
} from "./logica.ts";

// ============================================================
// radar — vigila los Instagram de la competencia
//
//   { accion: "ciclo" }             programador (x-radar-secret) o admin
//   { accion: "agregar", usuario }  admin
//
// Claves (Supabase → Edge Functions → Secrets):
//   IG_USER_ID, IG_TOKEN, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID
// Solo API oficial (Business Discovery). Nunca se guarda el video.
// ============================================================

const GRAPH = "https://graph.facebook.com/v27.0";
const IG_USER_ID = Deno.env.get("IG_USER_ID");
const IG_TOKEN = Deno.env.get("IG_TOKEN");
const TELEGRAM_BOT_TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN");
const TELEGRAM_CHAT_ID = Deno.env.get("TELEGRAM_CHAT_ID");

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// deno-lint-ignore no-explicit-any
async function q(consulta: any): Promise<any> {
  const { data, error } = await consulta;
  if (error) throw new Error(`Base de datos: ${error.message}`);
  return data;
}

// ---------- Instagram ----------
let llamadas = 0;

class ErrorIG extends Error {
  // general = afecta a todas las cuentas: no tiene sentido seguir con las demás
  constructor(msg: string, public general = false) { super(msg); }
}

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

// deno-lint-ignore no-explicit-any
async function consultarCuenta(usuario: string, conFoto = true): Promise<any> {
  if (!IG_USER_ID || !IG_TOKEN) throw new ErrorIG("Faltan las claves de Instagram (IG_USER_ID, IG_TOKEN)", true);

  // shortcut: solo las últimas 50 publicaciones; paginar si alguien publica más de 50 en 7 días
  const fields = `business_discovery.username(${usuario}){id,followers_count${conFoto ? ",profile_picture_url" : ""},` +
    "media.limit(50){id,media_type,media_product_type,permalink,caption,timestamp,like_count,comments_count,view_count,thumbnail_url}}";
  const url = `${GRAPH}/${IG_USER_ID}?fields=${encodeURIComponent(fields)}`;

  for (let intento = 1; ; intento++) {
    llamadas++;
    let res: Response | null = null;
    // deno-lint-ignore no-explicit-any
    let data: any = null;
    try {
      res = await fetch(url, {
        headers: { Authorization: `Bearer ${IG_TOKEN}` },
        signal: AbortSignal.timeout(15_000),
      });
      data = await res.json();
    } catch { /* red caída o respuesta ilegible: se reintenta abajo */ }

    if (res?.ok && data?.business_discovery) return data.business_discovery;

    const e = data?.error;
    // La foto ajena no figura como campo público en la documentación de Meta
    if (conFoto && String(e?.message).includes("profile_picture_url")) return consultarCuenta(usuario, false);
    if (e?.code === 190) throw new ErrorIG("El token de Instagram caducó o no es válido: hay que renovarlo", true);
    if ([4, 17, 32, 613].includes(e?.code)) throw new ErrorIG("Límite de llamadas de Instagram alcanzado", true);
    if (e?.code === 10 || e?.code === 200) throw new ErrorIG(`Faltan permisos en la app de Meta: ${e.message}`, true);
    if (e?.code === 110 || e?.error_subcode === 2207013) {
      throw new ErrorIG("No existe o no es una cuenta Business/Creator pública");
    }
    const pasajero = !e || e.is_transient || (res?.status ?? 500) >= 500;
    if (!pasajero || intento === 3) throw new ErrorIG(e?.message ?? "Instagram no responde");
    await espera(1000 * 2 ** (intento - 1));
  }
}

// ---------- Guardar, medir y clasificar una cuenta ----------
type Competidor = { id: number; usuario: string; silenciado: boolean; creado_at: string };

// deno-lint-ignore no-explicit-any
async function procesarCuenta(c: Competidor, cuenta: any) {
  const ahora = Date.now();
  // deno-lint-ignore no-explicit-any
  const media: any[] = cuenta.media?.data ?? [];

  if (media.length) {
    const posts = await q(admin.from("radar_posts").upsert(
      media.map((m) => ({
        competidor_id: c.id,
        ig_media_id: m.id,
        es_reel: m.media_product_type === "REELS" || m.media_type === "VIDEO",
        tipo: m.media_type,
        permalink: m.permalink ?? null,
        texto: m.caption ?? null,
        miniatura_url: m.thumbnail_url ?? null,
        publicado_at: m.timestamp,
        excursion: detectarExcursion(m.caption ?? ""),
        vistas: m.view_count ?? null,
        likes: m.like_count ?? null,
        comentarios: m.comments_count ?? null,
      })),
      { onConflict: "ig_media_id" },
    ).select("id, es_reel, publicado_at, vistas, likes, comentarios, estado"));

    const previas = await q(admin.from("radar_snapshots").select("post_id, edad_h")
      .in("post_id", posts.map((p: { id: number }) => p.id)));

    const alertas: { post_id: number; tipo: string }[] = [];
    const snapshots = [];
    const cambios = [];

    for (const p of posts) {
      const horas = (ahora - new Date(p.publicado_at).getTime()) / 36e5;

      if (horas < 24 && new Date(p.publicado_at) > new Date(c.creado_at)) {
        alertas.push({ post_id: p.id, tipo: "nueva" });
      }

      const edad = edadPendiente(horas, previas
        .filter((s: { post_id: number }) => s.post_id === p.id)
        .map((s: { edad_h: number }) => s.edad_h));
      if (edad === null) continue;

      const metricas = { vistas: p.vistas, likes: p.likes, comentarios: p.comentarios };
      const valor = p.vistas ?? (p.likes !== null && p.comentarios !== null ? p.likes + p.comentarios : null);
      let score: number | null = null;

      // Lo que ya pasó de 8 días es historial: sirve de referencia, no de alerta.
      if (valor !== null && horas < 192) {
        const [base] = await q(admin.rpc("radar_base", {
          p_competidor: c.id, p_reel: p.es_reel, p_edad: edad, p_vistas: p.vistas !== null,
        }));
        const r = clasificar(valor, p.vistas !== null, base ?? null);
        score = r.score;
        const sube = ESTADOS.indexOf(r.estado) > ESTADOS.indexOf(p.estado);
        if (sube) alertas.push({ post_id: p.id, tipo: r.estado });
        cambios.push({ id: p.id, score, ...(sube ? { estado: r.estado } : {}) });
      }
      snapshots.push({ post_id: p.id, edad_h: edad, ...metricas, score });
    }

    // La foto de métricas va al final: si algo falla antes, el próximo ciclo lo repite entero.
    if (alertas.length && !c.silenciado) {
      await q(admin.from("radar_alertas").upsert(alertas, { onConflict: "post_id,tipo", ignoreDuplicates: true }));
    }
    for (const { id, ...cambio } of cambios) await q(admin.from("radar_posts").update(cambio).eq("id", id));
    if (snapshots.length) {
      await q(admin.from("radar_snapshots").upsert(snapshots, { onConflict: "post_id,edad_h", ignoreDuplicates: true }));
    }
  }

  await q(admin.from("radar_competidores").update({
    ig_user_id: cuenta.id,
    seguidores: cuenta.followers_count ?? null,
    foto_url: cuenta.profile_picture_url ?? null,
    error: null,
    revisado_at: new Date().toISOString(),
  }).eq("id", c.id));
}

// ---------- Telegram ----------
async function telegram(text: string) {
  let res: Response;
  try {
    res = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: TELEGRAM_CHAT_ID, text }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new Error("Telegram no responde"); // el error original lleva el token en la URL
  }
  if (!res.ok) throw new Error(`Telegram respondió ${res.status}: ${(await res.json().catch(() => ({}))).description ?? ""}`);
}

// Reserva las alertas antes de enviar: si dos ciclos coinciden, solo uno las manda.
async function enviar(ids: number[], texto: string) {
  const mias = await q(admin.from("radar_alertas").update({ enviada_at: new Date().toISOString() })
    .in("id", ids).is("enviada_at", null).select("id"));
  if (!mias.length) return;
  try {
    await telegram(texto);
  } catch (err) {
    await q(admin.from("radar_alertas").update({ enviada_at: null }).in("id", mias.map((m: { id: number }) => m.id)));
    throw err;
  }
}

async function enviarAlertas() {
  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) throw new Error("Faltan las claves de Telegram");
  const ahora = new Date();
  const silencio = enSilencio(ahora);
  const pendientes: Alerta[] = await q(admin.rpc("radar_pendientes"));

  // Si una publicación subió varias veces, solo se cuenta el estado más alto.
  const porPost = new Map<number, Alerta[]>();
  for (const a of pendientes) {
    if (a.tipo !== "nueva") porPost.set(a.post_id, [...(porPost.get(a.post_id) ?? []), a]);
  }
  for (const grupo of porPost.values()) {
    const alta = grupo.reduce((x, y) => ESTADOS.indexOf(y.tipo) > ESTADOS.indexOf(x.tipo) ? y : x);
    if (silencio && alta.tipo !== "mega_viral") continue;
    await enviar(grupo.map((a) => a.id), mensajeEstado(alta, ahora));
  }

  const nuevas = pendientes.filter((a) => a.tipo === "nueva");
  if (silencio || !nuevas.length) return;
  const hace3h = new Date(ahora.getTime() - 3 * 36e5).toISOString();
  const recientes = await q(admin.from("radar_alertas").select("id")
    .eq("tipo", "nueva").gt("enviada_at", hace3h).limit(1));
  if (!recientes.length) await enviar(nuevas.map((a) => a.id), mensajeNuevas(nuevas));
}

// ---------- Ciclo completo ----------
async function ciclo() {
  const inicio = Date.now();
  llamadas = 0;
  const [{ id }] = await q(admin.from("radar_ejecuciones").insert({}).select("id"));
  const errores: { cuenta?: string; error: string }[] = [];
  let ok = true;

  try {
    const cuentas: Competidor[] = await q(admin.from("radar_competidores")
      .select("id, usuario, silenciado, creado_at").eq("activo", true).order("id"));
    let fallidas = 0;
    let parar = false;

    for (let i = 0; i < cuentas.length && !parar; i += 5) {
      await Promise.all(cuentas.slice(i, i + 5).map(async (c) => {
        try {
          await procesarCuenta(c, await consultarCuenta(c.usuario));
        } catch (err) {
          fallidas++;
          const error = (err as Error).message;
          errores.push({ cuenta: c.usuario, error });
          if (err instanceof ErrorIG && err.general) parar = true;
          await admin.from("radar_competidores").update({ error }).eq("id", c.id);
        }
      }));
    }
    ok = !parar && (cuentas.length === 0 || fallidas < cuentas.length);
  } catch (err) {
    ok = false;
    errores.push({ error: (err as Error).message });
  }

  try {
    await enviarAlertas();
  } catch (err) {
    ok = false;
    errores.push({ error: (err as Error).message });
  }

  await q(admin.from("radar_ejecuciones")
    .update({ ok, errores, llamadas, duracion_ms: Date.now() - inicio }).eq("id", id));

  // Avisa una sola vez, justo al tercer fallo seguido
  if (!ok) {
    const ultimas = await q(admin.from("radar_ejecuciones").select("ok").order("id", { ascending: false }).limit(4));
    if (ultimas.length >= 3 && ultimas.slice(0, 3).every((e: { ok: boolean }) => !e.ok) && ultimas[3]?.ok !== false) {
      await telegram(`⚠️ El radar lleva 3 revisiones fallando.\n${errores[0]?.error ?? ""}`).catch(console.error);
    }
  }
  return { ok, errores };
}

async function agregar(entrada: unknown) {
  const usuario = String(entrada ?? "").trim().toLowerCase()
    .replace(/^https?:\/\/(www\.)?instagram\.com\//, "").replace(/^@/, "").replace(/[/?].*$/, "");
  // Va dentro de la consulta a Meta: solo letras, números, punto y guion bajo
  if (!/^[a-z0-9._]{1,30}$/.test(usuario)) return json({ error: "Ese @usuario no es válido" }, 400);

  const existe = await q(admin.from("radar_competidores").select("id").eq("usuario", usuario).maybeSingle());
  if (existe) return json({ error: `@${usuario} ya está en la lista` }, 409);

  let cuenta;
  try {
    cuenta = await consultarCuenta(usuario);
  } catch (err) {
    return json({ error: `@${usuario}: ${(err as Error).message}` }, 422);
  }
  const [c] = await q(admin.from("radar_competidores").insert({ usuario }).select("id, usuario, silenciado, creado_at"));
  await procesarCuenta(c, cuenta);
  return json({ ok: true, usuario, seguidores: cuenta.followers_count ?? null });
}

// ---------- Permisos ----------
async function esAdmin(req: Request): Promise<boolean> {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return false;
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data?.user) return false;
  const { data: perfil } = await admin.from("perfiles").select("rol").eq("id", data.user.id).maybeSingle();
  return perfil?.rol === "admin";
}

async function esProgramador(req: Request): Promise<boolean> {
  const secreto = req.headers.get("x-radar-secret");
  return !!secreto && await q(admin.rpc("radar_secreto_ok", { p_secreto: secreto })) === true;
}

// ---------- Handler ----------
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    if (body?.accion === "ciclo") {
      if (!(await esProgramador(req)) && !(await esAdmin(req))) return json({ error: "Sin permiso" }, 403);
      return json(await ciclo());
    }
    if (body?.accion === "agregar") {
      if (!(await esAdmin(req))) return json({ error: "Solo un admin puede agregar competidores" }, 403);
      return await agregar(body.usuario);
    }
    return json({ error: "Acción no válida" }, 400);
  } catch (err) {
    console.error("radar error:", err);
    return json({ error: "Error interno del radar" }, 500);
  }
});
