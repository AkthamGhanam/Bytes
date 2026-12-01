# Bytes Technology — sitio web

Portada estática, sin dependencias ni paso de compilación: basta con servir la carpeta.

```bash
python3 -m http.server 8000
```

## Estructura

- `index.html` — contenido y logo en vector (sprite SVG al inicio del `<body>`).
- `assets/css/styles.css` — estilos; los colores y tamaños de marca están en `:root`.
- `assets/js/boot.js` — marca que hay JavaScript (sin él todo el contenido se ve igual).
- `assets/js/main.js` — navegación, apariciones al hacer scroll y efectos de cursor.
- `assets/js/rings.js` — anillos animados de la portada (canvas 2D).
- `assets/fonts/` — Inter y JetBrains Mono autoalojadas (licencia SIL OFL 1.1).
