/**
 * Anillos de la portada.
 *
 * Dibuja el isotipo de Bytes como una matriz de "bits" (puntos cuadrados)
 * sobre un canvas 2D con proyección 3D propia: los anillos se ensamblan al
 * cargar, se mecen despacio, se inclinan con el cursor, los puntos se apartan
 * a su paso y, al hacer scroll, el conjunto se tumba como un sistema de
 * anillos planetarios antes de quedar cubierto por la página.
 */

// Geometría del isotipo en un lienzo de 860 × 860 (radio, centro del arco y
// media apertura en grados), más cómo se mueve cada anillo: cuánto se mece,
// cuántos pulsos lo recorren y desde qué pliegue se ensambla al cargar.
const RINGS = [
    { r: 122, centre: 0, half: 53, swing: 0.62, swingSpeed: 0.31, pulses: 1, pulseSpeed: 1.5, foldX: 1.9, foldY: -1.2 },
    { r: 217, centre: 90, half: 74.5, swing: -0.44, swingSpeed: 0.24, pulses: 2, pulseSpeed: -1.1, foldX: -1.4, foldY: 1.5 },
    { r: 309, centre: 0, half: 76.7, swing: 0.3, swingSpeed: 0.19, pulses: 2, pulseSpeed: 0.8, foldX: 1.1, foldY: 1.0 },
    { r: 403, centre: 90, half: 82.2, swing: -0.2, swingSpeed: 0.15, pulses: 3, pulseSpeed: -0.6, foldX: -0.8, foldY: -0.7 },
];

const LOGO_HALF = 430;
const STROKE = 50;
const LANES = 5;
const LANE_FADE = [0.55, 0.85, 1, 0.85, 0.55];
const CAMERA = 1500;
const INTRO_SECONDS = 2.6;
const REPEL_RADIUS = 130;
const WIDE_LAYOUT = 900;

// Niveles de opacidad con los que se agrupan los puntos para pintarlos
// en pocas pasadas (cambiar fillStyle por punto sería carísimo).
const BASE_ALPHAS = [0.14, 0.24, 0.36, 0.5, 0.66, 0.84];
const GLOW_ALPHAS = [0.55, 0.78, 1];
const BASE_COLOR = '226, 236, 224';
const GLOW_COLOR = '99, 230, 62';

const DEG = Math.PI / 180;
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const easeOutExpo = (v) => (v >= 1 ? 1 : 1 - Math.pow(2, -10 * v));

function buildDots(step) {
    const dots = [];
    const laneGap = (STROKE - 8) / (LANES - 1);
    const capRadius = STROKE / 2 - 2;

    RINGS.forEach((ring, ringIndex) => {
        for (let lane = 0; lane < LANES; lane++) {
            const offset = (lane - (LANES - 1) / 2) * laneGap;
            const radius = ring.r + offset;
            // Extremos redondeados: los carriles centrales llegan más lejos.
            const cap = Math.sqrt(Math.max(0, capRadius * capRadius - offset * offset)) / radius;
            const half = ring.half * DEG + cap;
            const count = Math.max(2, Math.round((2 * half * radius) / step));

            for (const centre of [ring.centre, ring.centre + 180]) {
                for (let k = 0; k < count; k++) {
                    const angle = centre * DEG - half + (2 * half * k) / (count - 1);
                    dots.push({ ringIndex, lane, radius, angle });
                }
            }
        }
    });

    return dots;
}

export function initRings(canvas, { reducedMotion = false } = {}) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let dots = [];
    let count = 0;

    // Datos por punto en arrays planos: se recorren miles por fotograma.
    let ringOf, laneOf, radiusOf, cosOf, sinOf, angleOf, seedOf;
    let offX, offY, velX, velY;
    let baseBuckets, glowBuckets;

    const pointer = { x: 0, y: 0, active: false };
    const tilt = { x: 0, y: 0, targetX: 0, targetY: 0 };
    let scrollProgress = 0;
    let running = false;
    let visible = true;
    let startTime = 0;
    let lastTime = 0;
    let frameId = 0;

    function allocate() {
        const step = width < 600 ? 13.5 : 10.5;
        dots = buildDots(step);
        count = dots.length;

        ringOf = new Uint8Array(count);
        laneOf = new Uint8Array(count);
        radiusOf = new Float32Array(count);
        cosOf = new Float32Array(count);
        sinOf = new Float32Array(count);
        angleOf = new Float32Array(count);
        seedOf = new Float32Array(count);
        offX = new Float32Array(count);
        offY = new Float32Array(count);
        velX = new Float32Array(count);
        velY = new Float32Array(count);

        dots.forEach((dot, i) => {
            ringOf[i] = dot.ringIndex;
            laneOf[i] = dot.lane;
            radiusOf[i] = dot.radius;
            angleOf[i] = dot.angle;
            cosOf[i] = Math.cos(dot.angle);
            sinOf[i] = Math.sin(dot.angle);
            seedOf[i] = Math.random();
        });

        // Cada cubo guarda tríos x, y, tamaño.
        baseBuckets = BASE_ALPHAS.map(() => ({ data: new Float32Array(count * 3), length: 0 }));
        glowBuckets = GLOW_ALPHAS.map(() => ({ data: new Float32Array(count * 3), length: 0 }));
    }

    function resize() {
        const rect = canvas.getBoundingClientRect();
        const wasNarrow = width < 600;
        width = rect.width;
        height = rect.height;
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);

        if (!count || wasNarrow !== width < 600) allocate();
        if (!running) draw(performance.now());
    }

    function readScroll() {
        const span = Math.max(1, canvas.offsetHeight);
        scrollProgress = clamp01(window.scrollY / span);
    }

    function draw(now) {
        const elapsed = reducedMotion ? 0 : (now - startTime) / 1000;
        const dt = Math.min(2, (now - lastTime) / 16.67) || 1;
        lastTime = now;

        const introRaw = reducedMotion ? 1 : clamp01(elapsed / INTRO_SECONDS);
        const intro = easeOutExpo(introRaw);
        const p = scrollProgress;

        // Composición: a la derecha en pantallas anchas, arriba en móviles.
        const wide = width >= WIDE_LAYOUT;
        const cx = wide ? width * 0.72 : width * 0.5;
        const cy = (wide ? height * 0.5 : height * 0.25) - p * height * 0.06;
        const radiusPx = wide ? Math.min(height * 0.4, width * 0.26) : Math.min(width * 0.4, height * 0.19);
        const scale = (radiusPx / LOGO_HALF) * (1 + p * 0.3);
        const dotSize = Math.max(1.4, scale * 3.5);

        tilt.x += (tilt.targetX - tilt.x) * 0.06 * dt;
        tilt.y += (tilt.targetY - tilt.y) * 0.06 * dt;

        // Orientación de cada anillo para este fotograma.
        const ringState = RINGS.map((ring, i) => {
            const fold = 1 - intro;
            const depth = 0.75 + i * 0.17;
            const ax = fold * ring.foldX + 0.07 * Math.sin(elapsed * 0.5 + i * 1.3) + tilt.x * depth + p * 1.12;
            const ay = fold * ring.foldY + 0.07 * Math.cos(elapsed * 0.43 + i * 2.1) + tilt.y * depth;
            // Cada anillo se mece alrededor de su posición en el logo: está vivo,
            // pero el isotipo sigue reconociéndose.
            const rz = ring.swing * Math.sin(elapsed * ring.swingSpeed) + fold * (i % 2 ? -1.6 : 1.6);
            return {
                cosX: Math.cos(ax), sinX: Math.sin(ax),
                cosY: Math.cos(ay), sinY: Math.sin(ay),
                cosZ: Math.cos(rz), sinZ: Math.sin(rz),
                z: (1.5 - i) * p * 170,
                pulsePhase: elapsed * ring.pulseSpeed,
                pulses: ring.pulses,
            };
        });

        for (const bucket of baseBuckets) bucket.length = 0;
        for (const bucket of glowBuckets) bucket.length = 0;

        const fadeOut = 1 - p * 0.72;
        const repel2 = REPEL_RADIUS * REPEL_RADIUS;
        const usePointer = pointer.active && !reducedMotion;

        for (let i = 0; i < count; i++) {
            const state = ringState[ringOf[i]];
            const r = radiusOf[i];

            // Giro del anillo sobre su eje y proyección a pantalla.
            const x0 = r * (cosOf[i] * state.cosZ - sinOf[i] * state.sinZ);
            const y0 = r * (sinOf[i] * state.cosZ + cosOf[i] * state.sinZ);
            const y1 = y0 * state.cosX;
            const z1 = y0 * state.sinX;
            const x2 = x0 * state.cosY + z1 * state.sinY;
            const z2 = z1 * state.cosY - x0 * state.sinY + state.z;
            const perspective = CAMERA / (CAMERA - z2);
            const sx = cx + x2 * perspective * scale;
            const sy = cy + y1 * perspective * scale;

            // El cursor aparta los puntos; un muelle los devuelve a su sitio.
            let near = 0;
            if (usePointer) {
                const dx = sx - pointer.x;
                const dy = sy - pointer.y;
                const d2 = dx * dx + dy * dy;
                if (d2 < repel2 && d2 > 0.01) {
                    const d = Math.sqrt(d2);
                    near = 1 - d / REPEL_RADIUS;
                    const force = near * near * 2.4 * dt;
                    velX[i] += (dx / d) * force;
                    velY[i] += (dy / d) * force;
                }
            }
            velX[i] = (velX[i] - offX[i] * 0.06 * dt) * 0.86;
            velY[i] = (velY[i] - offY[i] * 0.06 * dt) * 0.86;
            offX[i] += velX[i] * dt;
            offY[i] += velY[i] * dt;

            // Pulso de datos que recorre cada anillo.
            const wave = 0.5 + 0.5 * Math.cos(state.pulses * angleOf[i] - state.pulsePhase);
            const wave2 = wave * wave;
            const wave4 = wave2 * wave2;
            const pulse = reducedMotion ? 0 : wave4 * wave4;

            const appear = clamp01((introRaw * 1.5 - seedOf[i] * 0.5) * 3);
            const depthFade = clamp01(0.62 + z2 / 700);
            const glow = Math.max(pulse, near * near * 1.4);
            const alpha = LANE_FADE[laneOf[i]] * depthFade * appear * fadeOut;
            if (alpha < 0.02) continue;

            const size = dotSize * perspective * (1 + glow * 0.55);
            let bucket;
            if (glow > 0.3) {
                const level = Math.min(GLOW_ALPHAS.length - 1, ((glow - 0.3) / 0.7) * GLOW_ALPHAS.length | 0);
                bucket = alpha * fadeOut > 0.2 ? glowBuckets[level] : baseBuckets[0];
            } else {
                const level = Math.min(BASE_ALPHAS.length - 1, (alpha * (0.8 + glow)) * BASE_ALPHAS.length | 0);
                bucket = baseBuckets[level];
            }
            const at = bucket.length;
            bucket.data[at] = sx + offX[i] - size / 2;
            bucket.data[at + 1] = sy + offY[i] - size / 2;
            bucket.data[at + 2] = size;
            bucket.length = at + 3;
        }

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, width, height);
        paint(baseBuckets, BASE_ALPHAS, BASE_COLOR, fadeOut);
        paint(glowBuckets, GLOW_ALPHAS, GLOW_COLOR, fadeOut);
    }

    function paint(buckets, alphas, color, fade) {
        buckets.forEach((bucket, level) => {
            if (!bucket.length) return;
            ctx.fillStyle = `rgba(${color}, ${alphas[level] * (0.4 + 0.6 * fade)})`;
            const { data, length } = bucket;
            for (let k = 0; k < length; k += 3) {
                ctx.fillRect(data[k], data[k + 1], data[k + 2], data[k + 2]);
            }
        });
    }

    function loop(now) {
        // Cubierta por la página o fuera de vista: no se gasta ni un fotograma.
        if (!visible || document.hidden || scrollProgress >= 1) {
            running = false;
            return;
        }
        draw(now);
        frameId = requestAnimationFrame(loop);
    }

    function start() {
        if (running || reducedMotion) return;
        running = true;
        lastTime = performance.now();
        frameId = requestAnimationFrame(loop);
    }

    function onScroll() {
        readScroll();
        if (reducedMotion) return;
        start();
    }

    function onPointerMove(event) {
        if (event.pointerType === 'touch') return;
        pointer.x = event.clientX;
        pointer.y = event.clientY;
        pointer.active = true;
        tilt.targetX = -(event.clientY / Math.max(1, height) - 0.5) * 0.5;
        tilt.targetY = (event.clientX / Math.max(1, width) - 0.5) * 0.62;
    }

    function onPointerLeave() {
        pointer.active = false;
        tilt.targetX = 0;
        tilt.targetY = 0;
    }

    startTime = performance.now();
    lastTime = startTime;
    readScroll();
    resize();

    new ResizeObserver(resize).observe(canvas);
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('visibilitychange', start);

    if (!reducedMotion) {
        window.addEventListener('pointermove', onPointerMove, { passive: true });
        document.documentElement.addEventListener('pointerleave', onPointerLeave);
        new IntersectionObserver(([entry]) => {
            visible = entry.isIntersecting;
            if (visible) start();
        }).observe(canvas);
        start();
    }

    return () => cancelAnimationFrame(frameId);
}
