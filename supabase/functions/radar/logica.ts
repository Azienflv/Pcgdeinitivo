// Reglas del radar sin red ni base de datos, para poder probarlas solas.

// ---------- Umbrales (ajustables) ----------
export const SCORE_ASCENSO = 1.5;
export const SCORE_VIRAL = 3;
export const SCORE_MEGA = 10;
export const MIN_VISTAS = 20_000;
export const VISTAS_MEGA = 500_000;
// Con las vistas ocultas se mide likes + comentarios: 600 ≈ 3 % de 20.000 vistas.
export const MIN_INTERACCION = 600;
export const SILENCIO_DESDE = 22; // hora de Santo Domingo
export const SILENCIO_HASTA = 7;

export const EDADES = [1, 3, 6, 12, 24, 48, 72, 168];
export const ESTADOS = ["normal", "en_ascenso", "viral", "mega_viral"];

const EXCURSIONES: [string, RegExp][] = [
  ["Isla Saona", /saona/],
  ["Isla Catalina", /isla ?catalina|catalina island/],
  ["Samaná", /samana|cayo levantado|bacardi|whale|ballena|el ?limon/],
  ["Hoyo Azul / Scape Park", /hoyo ?azul|scape ?park/],
  ["Buggies", /buggy|buggies|bugis|polaris|atv\b|four ?wheel/],
  ["Parasailing", /para-?sail/],
  ["Coco Bongo", /coco ?bongo/],
  ["Delfines", /dolphin|delfin/],
  ["Monkey Land", /monkey ?land/],
  ["Zipline", /zip ?line|tirolesa|canopy/],
  ["Caballos", /horse|caballo|cabalgata/],
  ["Pesca", /fishing|pesca\b/],
  ["Santo Domingo", /santo ?domingo|zona colonial/],
  ["Safari", /safari/],
  // Al final: muchos tours de Saona también mencionan el catamarán.
  ["Catamarán", /catamaran|party ?boat/],
];

export function detectarExcursion(texto: string): string | null {
  const t = texto.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return EXCURSIONES.find(([, re]) => re.test(t))?.[0] ?? null;
}

// Qué foto de métricas toca ahora. Si se llegó muy tarde a una edad se salta:
// guardarla inflaría lo "normal" de la cuenta. Los 7 días no caducan, porque
// el historial previo de una cuenta recién agregada entra por ahí.
export function edadPendiente(horas: number, hechas: number[]): number | null {
  const edad = EDADES.findLast((e) => e <= horas);
  if (!edad || hechas.includes(edad)) return null;
  return edad === 168 || horas - edad <= Math.max(0.5, edad * 0.1) ? edad : null;
}

export type Base = { mediana: number; p90: number } | null;

export function clasificar(valor: number, sonVistas: boolean, base: Base) {
  const score = base && base.mediana > 0 ? valor / base.mediana : null;
  const supera = valor >= (sonVistas ? MIN_VISTAS : MIN_INTERACCION);
  let estado = "normal";
  if ((sonVistas && valor >= VISTAS_MEGA) || (score !== null && score >= SCORE_MEGA && supera)) {
    estado = "mega_viral";
  } else if (score !== null && score >= SCORE_VIRAL && supera) {
    estado = "viral";
  } else if (score !== null && score >= SCORE_ASCENSO && valor >= base!.p90) {
    // A igual edad, estar en el 10 % con más vistas = estar en el 10 % más veloz.
    estado = "en_ascenso";
  }
  return { score: score === null ? null : Math.round(score * 100) / 100, estado };
}

export function enSilencio(ahora: Date): boolean {
  const h = Number(new Intl.DateTimeFormat("en-US", {
    hour: "numeric", hourCycle: "h23", timeZone: "America/Santo_Domingo",
  }).format(ahora));
  return h >= SILENCIO_DESDE || h < SILENCIO_HASTA;
}

// ---------- Mensajes ----------
export type Alerta = {
  id: number; tipo: string; post_id: number; usuario: string; permalink: string | null;
  texto: string | null; excursion: string | null; vistas: number | null; likes: number | null;
  comentarios: number | null; score: number | null; es_reel: boolean; publicado_at: string;
};

const TITULOS: Record<string, string> = {
  en_ascenso: "📈 EN ASCENSO", viral: "🔥 VIRAL", mega_viral: "🚀 MEGA VIRAL",
};
const num = (n: number | null) => n === null ? "?" : n.toLocaleString("es-ES", { useGrouping: "always" } as never);
const gancho = (t: string | null) => (t ?? "").trim().split("\n")[0].slice(0, 90);

export function mensajeEstado(a: Alerta, ahora: Date): string {
  const horas = Math.round((ahora.getTime() - new Date(a.publicado_at).getTime()) / 36e5);
  const metricas = a.vistas !== null
    ? `${num(a.vistas)} vistas`
    : `${num(a.likes)} likes y ${num(a.comentarios)} comentarios`;
  const veces = a.score !== null ? ` (${String(a.score).replace(".", ",")}× su normal)` : "";
  return [
    `${TITULOS[a.tipo]} · @${a.usuario}`,
    `${a.es_reel ? "Reel" : "Publicación"} de hace ${horas} h · ${metricas}${veces}`,
    a.excursion && `Excursión: ${a.excursion}`,
    gancho(a.texto) && `Gancho: "${gancho(a.texto)}"`,
    a.permalink && `👉 Ver: ${a.permalink}`,
  ].filter(Boolean).join("\n");
}

export function mensajeNuevas(nuevas: Alerta[]): string {
  const MAX = 15; // Telegram corta en 4.096 letras
  const lineas = nuevas.slice(0, MAX).map((a) =>
    `• @${a.usuario}${a.excursion ? ` · ${a.excursion}` : ""}\n${a.permalink ?? ""}`
  );
  if (nuevas.length > MAX) lineas.push(`… y ${nuevas.length - MAX} más en el panel`);
  return `🆕 Publicaciones nuevas (${nuevas.length})\n\n${lineas.join("\n")}`;
}
