import path from "node:path";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { config } from "./config.js";
import { conectarMongo, pingMongo, cerrarMongo } from "./db/mongo.js";
import { conectarOracle, pingOracle, cerrarOracle } from "./db/oracle.js";
import { adminRouter } from "./routes/admin.js";
import { authRouter } from "./routes/auth.js";
import { catalogoRouter } from "./routes/catalogo.js";
import { recorridosRouter } from "./routes/recorridos.js";

await conectarMongo();
await conectarOracle();

const app = new Hono();

app.onError((err, c) => {
  if (err instanceof HTTPException) {
    return c.json({ error: err.message || "Solicitud inválida." }, err.status);
  }
  const errorNum = err?.errorNum;
  if (typeof errorNum === "number" && errorNum >= 20000 && errorNum <= 20999) {
    const mensaje = String(err.message || "Error de negocio.")
      .split(/\r?\n/)[0]
      .replace(/^ORA-\d+:\s*/, "");
    return c.json({ error: mensaje }, 400);
  }
  console.error("Error no controlado:", err);
  return c.json({ error: "Error interno del servidor." }, 500);
});

app.get("/api/health", async (c) => {
  let mongo = false;
  let oracle = false;
  try {
    await pingMongo();
    mongo = true;
  } catch {
    // Se informa como false en la respuesta.
  }
  try {
    await pingOracle();
    oracle = true;
  } catch {
    // Se informa como false en la respuesta.
  }
  const ok = mongo && oracle;
  return c.json({ ok, mongo, oracle }, ok ? 200 : 503);
});

app.route("/api/auth", authRouter);
app.route("/api/admin", adminRouter);
app.route("/api/catalogo", catalogoRouter);
app.route("/api/recorridos", recorridosRouter);

app.all("/api/*", (c) => c.json({ error: "Ruta no encontrada." }, 404));

app.get("*", async (c) => {
  let rel = decodeURIComponent(new URL(c.req.url).pathname);
  if (rel === "/") rel = "/index.html";
  const filePath = path.resolve(config.frontendDir, "." + rel);
  if (!filePath.startsWith(config.frontendDir + path.sep)) {
    return c.text("No encontrado", 404);
  }
  const file = Bun.file(filePath);
  if (!(await file.exists())) return c.text("No encontrado", 404);
  return new Response(file, {
    headers: {
      "Content-Type": file.type || "application/octet-stream",
      "Cache-Control": "no-cache"
    }
  });
});

let cerrando = false;

async function cerrar(senal) {
  if (cerrando) return;
  cerrando = true;
  console.log(`${senal} recibido, cerrando conexiones...`);
  try {
    await cerrarOracle();
  } catch (error) {
    console.error("Error al cerrar Oracle:", error.message);
  }
  try {
    await cerrarMongo();
  } catch (error) {
    console.error("Error al cerrar MongoDB:", error.message);
  }
  process.exit(0);
}

process.on("SIGINT", () => {
  cerrar("SIGINT");
});
process.on("SIGTERM", () => {
  cerrar("SIGTERM");
});

console.log(`Tu Recorrido escuchando en http://0.0.0.0:${config.port} (frontend: ${config.frontendDir})`);

export default {
  port: config.port,
  hostname: "0.0.0.0",
  fetch: app.fetch
};
