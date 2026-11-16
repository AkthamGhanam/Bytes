/* ============================================================
   SCRIPT.JS — Lógica exclusiva de la portada (index.html).
   El menú móvil vive ahora en nav.js y los efectos genéricos
   en effects.js.
   ============================================================ */
(function () {
    'use strict';

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    /* ── Intro: el logo se ensambla al cargar la portada ──
       El video (blanco sobre negro) se pinta en un <canvas> convirtiendo el
       brillo en transparencia, así se ve el fondo de estrellas detrás. Su
       último cuadro coincide con el logo fijo, que es el que queda al final.
       Si el navegador no deja reproducirlo (ahorro de batería, datos, error
       de red), se muestra el logo fijo sin esperar. */
    (function logoIntro() {
        const root = document.documentElement;
        if (!root.classList.contains('intro')) return;

        const SRC = 'recursos_bytes/logo-ensamblaje.mp4';
        const SIZE = 480;          // px del video (3x del logo a 160px)
        const TEXT_AT = 2.3;       // s: el logo ya está formado, entra el título
        const START_TIMEOUT = 3000; // ms máximos esperando a que arranque
        const LUMA_LO = 14, LUMA_HI = 236; // por debajo/encima: 0% / 100% opaco

        const mark = document.querySelector('.hero-mark');
        let finished = false;
        let canvas = null;
        let video = null;
        let watchdog = 0;

        const finish = () => {
            if (finished) return;
            finished = true;
            clearTimeout(watchdog);
            root.classList.add('intro-done');
            if (video) { video.pause(); video.removeAttribute('src'); video.load(); }
            if (canvas) setTimeout(() => canvas.remove(), 400);
        };

        if (!mark) { finish(); return; }

        try {
            canvas = document.createElement('canvas');
            canvas.width = canvas.height = SIZE;
            canvas.className = 'hero-intro';
            canvas.setAttribute('aria-hidden', 'true');
            const ctx = canvas.getContext('2d', { willReadFrequently: true });

            video = document.createElement('video');
            video.muted = true;
            video.defaultMuted = true;
            video.playsInline = true;
            video.setAttribute('muted', '');
            video.setAttribute('playsinline', '');
            video.preload = 'auto';

            const scale = 255 / (LUMA_HI - LUMA_LO);
            const paint = () => {
                ctx.drawImage(video, 0, 0, SIZE, SIZE);
                const frame = ctx.getImageData(0, 0, SIZE, SIZE);
                const px = frame.data;
                for (let i = 0; i < px.length; i += 4) {
                    const luma = px[i];
                    px[i] = px[i + 1] = px[i + 2] = 255;
                    px[i + 3] = luma <= LUMA_LO ? 0 : luma >= LUMA_HI ? 255 : (luma - LUMA_LO) * scale;
                }
                ctx.putImageData(frame, 0, 0);
            };

            const useVideoFrames = 'requestVideoFrameCallback' in video;
            const loop = () => {
                if (finished) return;
                try { paint(); } catch (err) { finish(); return; }
                if (video.currentTime >= TEXT_AT) root.classList.add('intro-text');
                if (useVideoFrames) video.requestVideoFrameCallback(loop);
                else requestAnimationFrame(loop);
            };

            video.addEventListener('playing', () => {
                clearTimeout(watchdog);
                // Si se atasca a mitad, no dejar el hero a medias.
                watchdog = setTimeout(finish, (video.duration || 5) * 1000 + 1500);
                mark.appendChild(canvas);
                loop();
            }, { once: true });
            video.addEventListener('ended', () => {
                try { paint(); } catch (err) { /* se queda el logo fijo */ }
                finish();
            }, { once: true });
            video.addEventListener('error', finish, { once: true });

            watchdog = setTimeout(finish, START_TIMEOUT);
            video.src = SRC;
            const started = video.play();
            if (started && started.catch) started.catch(finish);
        } catch (err) {
            finish();
        }
    })();

    /* ── Entrada de las tarjetas de producto ── */
    const products = document.querySelectorAll('.product-card');

    if (products.length) {
        if (reduceMotion || !('IntersectionObserver' in window)) {
            products.forEach(p => p.classList.add('is-visible'));
        } else {
            const productObserver = new IntersectionObserver((entries) => {
                entries.forEach(entry => {
                    entry.target.classList.toggle('is-visible', entry.isIntersecting);
                });
            }, { threshold: 0.3 });

            products.forEach(product => productObserver.observe(product));
        }
    }

    /* ── Desvanecido del hero al hacer scroll ──
       Antes se escribía en el DOM dentro del propio evento de scroll,
       lo que forzaba un reflow por evento. Ahora se agrupa en un rAF. */
    const heroSection = document.querySelector('.brand-landing');

    if (heroSection && !reduceMotion) {
        const FADE_DISTANCE = 500; // px hasta la opacidad 0
        let queued = false;

        const paint = () => {
            queued = false;
            const scrollPosition = window.scrollY;
            const opacity = Math.max(0, Math.min(1, 1 - scrollPosition / FADE_DISTANCE));

            heroSection.style.opacity = opacity;
            heroSection.style.transform = `translate3d(0, ${-scrollPosition * 0.2}px, 0)`;
            // Sin repintar cuando ya es invisible
            heroSection.style.visibility = opacity === 0 ? 'hidden' : '';
        };

        window.addEventListener('scroll', () => {
            if (!queued) { queued = true; requestAnimationFrame(paint); }
        }, { passive: true });

        paint();
    }
})();
