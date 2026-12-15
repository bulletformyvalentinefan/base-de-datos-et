import { Hono } from "hono";
import { bindIn, bindOutNumero, bindOutTexto, conOracle } from "../db/oracle.js";
import { leerBody, validar } from "../lib/http.js";
import { abrirSesion, cerrarSesion, esAdmin } from "../lib/sesion.js";
import { loginBody, registroBody, usuarioParamsSchema } from "../schemas.js";

export const authRouter = new Hono();

authRouter.post("/login", async (c) => {
  const { usuario, clave } = await leerBody(c, loginBody);
  const out = await conOracle(async (conn) => {
    const res = await conn.execute(
      "BEGIN PKG_CUENTAS.PR_LOGIN(:usuario, :clave, :exito, :mensaje, :nombre); END;",
      {
        usuario: bindIn(usuario),
        clave: bindIn(clave),
        exito: bindOutNumero(),
        mensaje: bindOutTexto(400),
        nombre: bindOutTexto(120)
      }
    );
    return res.outBinds;
  }, { commit: true });

  const ok = Number(out.exito) === 1;
  if (ok) abrirSesion(c, usuario);

  return c.json({
    ok,
    mensaje: out.mensaje,
    nombre: out.nombre || null,
    usuario,
    admin: ok && await esAdmin(usuario)
  });
});

authRouter.post("/logout", (c) => {
  cerrarSesion(c);
  return c.json({ ok: true });
});

authRouter.post("/registro", async (c) => {
  const body = await leerBody(c, registroBody);
  const out = await conOracle(async (conn) => {
    const res = await conn.execute(
      "BEGIN PKG_CUENTAS.PR_REGISTRAR_USUARIO(:nombre, :usuario, :correo, :clave, :exito, :mensaje); END;",
      {
        nombre: bindIn(body.nombre),
        usuario: bindIn(body.usuario),
        correo: bindIn(body.correo),
        clave: bindIn(body.clave),
        exito: bindOutNumero(),
        mensaje: bindOutTexto(400)
      }
    );
    return res.outBinds;
  }, { commit: true });

  const ok = Number(out.exito) === 1;
  return c.json({ ok, mensaje: out.mensaje }, ok ? 201 : 409);
});

authRouter.get("/estado/:usuario", async (c) => {
  const { usuario } = validar({ usuario: c.req.param("usuario") }, usuarioParamsSchema);
  const estado = await conOracle(async (conn) => {
    const res = await conn.execute(
      "SELECT PKG_CUENTAS.FN_ESTADO_CUENTA(:usuario) AS estado FROM DUAL",
      { usuario: bindIn(usuario) }
    );
    return res.rows[0].ESTADO;
  });
  return c.json({ usuario, estado });
});
