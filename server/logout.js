/**
 * Cierre de sesión con HTTP Basic (GET /api/logout?id=<aleatorio>).
 *
 * Con Basic la «sesión» es la contraseña que recuerda el navegador, y solo la olvida cuando el
 * servidor la rechaza. La primera visita con un id responde 401 aunque la contraseña sea buena
 * y deja el id en una cookie. El navegador vuelve a pedir la contraseña en esa misma dirección:
 * si se escribe bien, la cookie coincide y se entra en el panel; si se cancela, queda esta página.
 *
 * Montar después de basicAuth(): aquí solo llegan peticiones con la contraseña correcta.
 */
import { AUTH_CHALLENGE, authEnabled } from './security.js';

const COOKIE = 'edf_logout';

const page = (title, text, link) => `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · EDF Dashboard</title>
<style>body{margin:0;min-height:100vh;display:grid;place-content:center;gap:1rem;text-align:center;padding:1rem;background:#080c16;color:#e5e7eb;font-family:system-ui,sans-serif}h1{margin:0}p{margin:0;color:#9ca3af}a{color:#38bdf8}</style>
</head><body><h1>${title}</h1><p>${text}</p><p><a href="${link.href}">${link.text}</a></p></body></html>`;

export function logout(req, res) {
  res.set('Cache-Control', 'no-store');
  if (!authEnabled()) {
    return res.send(page('No hay sesión que cerrar', 'Este panel no tiene contraseña configurada.', { href: '/', text: 'Volver al panel' }));
  }

  const id = String(req.query.id ?? '');
  if (!/^[\w-]{8,64}$/.test(id)) return res.status(400).json({ error: 'Bad request', message: 'Falta el identificador' });

  const cookies = (req.headers.cookie ?? '').split(';').map((c) => c.trim());
  if (cookies.includes(`${COOKIE}=${id}`)) return res.redirect(303, '/');

  res.cookie(COOKIE, id, { httpOnly: true, sameSite: 'strict', path: '/api/logout' });
  res.set('WWW-Authenticate', AUTH_CHALLENGE);
  // Enlace a esta misma dirección: pide la contraseña y, si es correcta, lleva al panel
  res.status(401).send(page('Sesión cerrada', 'El navegador ha olvidado la contraseña del panel.', { href: `/api/logout?id=${id}`, text: 'Volver a entrar' }));
}
