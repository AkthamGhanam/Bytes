# Bytes Technology — sitio web

Sitio estático sin dependencias ni paso de compilación, más un único archivo PHP
para el formulario de contacto.

## Verlo en local

Con PHP (el formulario funciona):

```bash
php -S localhost:8000
```

Sin PHP (todo menos el envío del formulario):

```bash
python -m http.server 8000
```

## Estructura

- `index.html` — portada.
- `web.html` — desarrollo web a medida.
- `sistemas.html` — sistemas y apps empresariales.
- `ana.html` — ANA AI: organización empresarial, kiosko que atiende por ti y métricas del negocio.
- `assets/css/styles.css` — estilos; colores y tamaños de marca en `:root`.
- `assets/js/boot.js` — marca que hay JavaScript (sin él todo el contenido se ve igual).
- `assets/js/main.js` — navegación, animaciones de scroll, efectos de cursor y formulario.
- `assets/js/rings.js` — anillos animados de la portada (canvas 2D).
- `assets/fonts/` — Inter y JetBrains Mono autoalojadas (licencia SIL OFL 1.1).
- `contacto.php` — recibe el formulario, lo valida y envía el correo.
- `almacen/` — registro de solicitudes; bloqueado al navegador (ver `almacen/LEEME.md`).
- `.htaccess` — cabeceras de seguridad y compresión (Apache).

La cabecera, el pie y el bloque de contacto están repetidos en las cuatro páginas:
un cambio en cualquiera de ellos hay que hacerlo en los cuatro archivos.

## Conectar el formulario al correo

1. Copia `contacto-config.ejemplo.php` como `contacto-config.php` (no se sube al repositorio).
2. En la cuenta de Google de Bytes activa la verificación en dos pasos y crea una
   «contraseña de aplicación».
3. Pon esa contraseña en `contacto-config.php` y deja `'modo' => 'smtp'`.

Sin ese archivo, `contacto.php` usa `mail()` del servidor: funciona sin configurar
nada, pero los mensajes suelen acabar en spam.

## Política de contenidos

`.htaccess` sólo permite cargar archivos del propio sitio: nada de CDN ni de
scripts o estilos en línea (`<script>…</script>`, `style="…"`). Si se añade un
recurso externo hay que autorizarlo en la cabecera `Content-Security-Policy`.
