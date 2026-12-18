// Correr:  deno test supabase/functions/radar/logica_test.ts
import { strictEqual as igual } from "node:assert";
import { clasificar, detectarExcursion, edadPendiente, enSilencio } from "./logica.ts";

const base = { mediana: 10_000, p90: 18_000 };
const estado = (v: number, b: typeof base | null = base) => clasificar(v, true, b).estado;

Deno.test("clasificar", () => {
  igual(estado(14_000), "normal");
  igual(estado(16_000), "normal"); // 1,6× pero fuera del 10 % superior
  igual(estado(18_000), "en_ascenso");
  igual(estado(30_000), "viral");
  igual(estado(100_000), "mega_viral");
  igual(estado(500_000, null), "mega_viral"); // sin historial, cuenta el total
  igual(estado(400_000, null), "normal");
  // Cuenta diminuta: 20× su normal, pero sin llegar al mínimo de vistas
  igual(estado(2_000, { mediana: 100, p90: 200 }), "en_ascenso");
  // Vistas ocultas: cuenta la interacción
  igual(clasificar(700, false, { mediana: 100, p90: 200 }).estado, "viral");
  igual(clasificar(5, true, { mediana: 0, p90: 0 }).score, null);
});

Deno.test("edadPendiente", () => {
  igual(edadPendiente(0.5, []), null);
  igual(edadPendiente(1.2, []), 1);
  igual(edadPendiente(1.2, [1]), null);
  igual(edadPendiente(2, []), null); // tarde para 1 h, temprano para 3 h
  igual(edadPendiente(6.3, [1, 3]), 6);
  igual(edadPendiente(2000, []), 168);
  igual(edadPendiente(2000, [168]), null);
});

Deno.test("enSilencio usa la hora de Santo Domingo (UTC-4)", () => {
  igual(enSilencio(new Date("2026-12-18T01:59:00Z")), false); // 21:59
  igual(enSilencio(new Date("2026-12-18T02:00:00Z")), true); // 22:00
  igual(enSilencio(new Date("2026-12-18T10:59:00Z")), true); // 06:59
  igual(enSilencio(new Date("2026-12-18T11:00:00Z")), false); // 07:00
});

Deno.test("detectarExcursion", () => {
  igual(detectarExcursion("Catamarán a SAONA 🏝"), "Isla Saona");
  igual(detectarExcursion("Ballenas en Samaná"), "Samaná");
  igual(detectarExcursion("Feliz viernes"), null);
});
