import { Hono } from "hono";
import { bindIn, bindOutNumero, bindOutTexto, conOracle } from "../db/oracle.js";
import { leerBody, validar } from "../lib/http.js";
import { abrirSesion, cerrarSesion, esAdmin } from "../lib/sesion.js";
import { loginBody, registroBody, usuarioParamsSchema } from "../schemas.js";

export const authRouter = new Hono();

authRouter.post("/login", async (c) => {
  const { nombre, rut, clave } = await leerBody(c, loginBody);
  const out = await conOracle(async (conn) => {
    const res = await conn.execute(
      "BEGIN PKG_CUENTAS.PR_LOGIN(:nombre, :rut, :clave, :exito, :mensaje, :nombreOut, :usuarioOut); END;",
      {
        nombre: bindIn(nombre),
        rut: bindIn(rut),
        clave: bindIn(clave),
        exito: bindOutNumero(),
        mensaje: bindOutTexto(400),
        nombreOut: bindOutTexto(120),
        usuarioOut: bindOutTexto(40)
      }
    );
    return res.outBinds;
  }, { commit: true });

  const ok = Number(out.exito) === 1;
  const usuario = out.usuarioOut || rut;
  if (ok) abrirSesion(c, usuario);

  return c.json({
    ok,
    mensaje: out.mensaje,
    nombre: out.nombreOut || null,
    usuario,
    rut,
    admin: ok && await esAdmin(usuario)
  });
});

authRouter.post("/logout", (c) => {
  cerrarSesion(c);
  return c.json({ ok: true });
});

authRouter.post("/registro", async (c) => {
  const body = await leerBody(c, registroBody);
  const correo = `${body.rut.toLowerCase()}@turecorrido.cl`;
  const out = await conOracle(async (conn) => {
    const res = await conn.execute(
      "BEGIN PKG_CUENTAS.PR_REGISTRAR_USUARIO(:nombre, :rut, :correo, :clave, :exito, :mensaje); END;",
      {
        nombre: bindIn(body.nombre),
        rut: bindIn(body.rut),
        correo: bindIn(correo),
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
