/**
 * Anillos de la portada.
 *
 * Dibuja el isotipo de Bytes como una matriz de "bits" (puntos cuadrados)
 * sobre un canvas 2D con proyección 3D propia: los anillos se ensamblan al
 * cargar, se mecen despacio, se inclinan con el cursor, los puntos se apartan
 * a su paso y, al hacer scroll, la cámara los atraviesa uno a uno antes de
 * que la página cubra la portada.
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

// Vuelo: cuánto avanza la cámara, cuánto se rezagan los anillos interiores
// (para cruzarlos de uno en uno) y a qué distancia se desvanece un punto.
const FLIGHT_TRAVEL = CAMERA * 1.5;
const FLIGHT_STAGGER = 170;
const NEAR_CLIP = 60;
const NEAR_FADE = 420;
const MAX_DOT = 26;

// Niveles de opacidad con los que se agrupan los puntos para pintarlos
// en pocas pasadas (cambiar fillStyle por punto sería carísimo).
const BASE_ALPHAS = [0.14, 0.24, 0.36, 0.5, 0.66, 0.84];
const GLOW_ALPHAS = [0.55, 0.78, 1];
const BASE_COLOR = '226, 236, 224';
const GLOW_COLOR = '99, 230, 62';

const DEG = Math.PI / 180;
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const easeOutExpo = (v) => (v >= 1 ? 1 : 1 - Math.pow(2, -10 * v));
const smoothstep = (v) => v * v * (3 - 2 * v);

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

/**
 * @param {HTMLCanvasElement} canvas
 * @param {object} options
 * @param {boolean} options.reducedMotion  Dibuja el logo quieto, sin bucle.
 * @param {() => {flight: number, covered: boolean}} options.getProgress
 *        Avance del vuelo (0 a 1) y si la página ya tapa la portada.
 */
export function initRings(canvas, { reducedMotion = false, getProgress } = {}) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let count = 0;

    // Datos por punto en arrays planos: se recorren miles por fotograma.
    let ringOf, laneOf, radiusOf, cosOf, sinOf, angleOf, seedOf;
    let offX, offY, velX, velY;
    let baseBuckets, glowBuckets;

    const pointer = { x: 0, y: 0, active: false };
    const tilt = { x: 0, y: 0, targetX: 0, targetY: 0 };
    let progress = { flight: 0, covered: false };
    let running = false;
    let visible = true;
    let startTime = 0;
    let lastTime = 0;

    function allocate() {
        const dots = buildDots(width < 600 ? 13.5 : 10.5);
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

    function readProgress() {
        if (getProgress && !reducedMotion) progress = getProgress();
    }

    function draw(now) {
        const elapsed = reducedMotion ? 0 : (now - startTime) / 1000;
        const dt = Math.min(2, (now - lastTime) / 16.67) || 1;
        lastTime = now;

        const introRaw = reducedMotion ? 1 : clamp01(elapsed / INTRO_SECONDS);
        const intro = easeOutExpo(introRaw);
        const flight = progress.flight;
        const centring = smoothstep(clamp01(flight * 1.6));

        // Composición: a la derecha en pantallas anchas, arriba en móviles.
        // Durante el vuelo el conjunto se centra: se entra por el medio.
        const wide = width >= WIDE_LAYOUT;
        const restX = wide ? width * 0.72 : width * 0.5;
        const restY = wide ? height * 0.5 : height * 0.25;
        const cx = restX + (width * 0.5 - restX) * centring;
        const cy = restY + (height * 0.5 - restY) * centring;
        const radiusPx = wide ? Math.min(height * 0.4, width * 0.26) : Math.min(width * 0.4, height * 0.19);
        const scale = radiusPx / LOGO_HALF;
        const dotSize = Math.max(1.4, scale * 3.5);

        tilt.x += (tilt.targetX - tilt.x) * 0.06 * dt;
        tilt.y += (tilt.targetY - tilt.y) * 0.06 * dt;

        // Orientación y profundidad de cada anillo para este fotograma.
        const ringState = RINGS.map((ring, i) => {
            const fold = 1 - intro;
            const depth = 0.75 + i * 0.17;
            const ax = fold * ring.foldX + 0.07 * Math.sin(elapsed * 0.5 + i * 1.3) + tilt.x * depth;
            const ay = fold * ring.foldY + 0.07 * Math.cos(elapsed * 0.43 + i * 2.1) + tilt.y * depth;
            // Cada anillo se mece alrededor de su posición en el logo: está vivo,
            // pero el isotipo sigue reconociéndose. En el vuelo, además, rota.
            const direction = i % 2 ? -1 : 1;
            const rz = ring.swing * Math.sin(elapsed * ring.swingSpeed) + direction * (fold * 1.6 + flight * 0.7);
            return {
                cosX: Math.cos(ax), sinX: Math.sin(ax),
                cosY: Math.cos(ay), sinY: Math.sin(ay),
                cosZ: Math.cos(rz), sinZ: Math.sin(rz),
                // El exterior llega antes a la cámara; los interiores van rezagados.
                z: flight * flight * FLIGHT_TRAVEL - (RINGS.length - 1 - i) * flight * FLIGHT_STAGGER,
                pulsePhase: elapsed * ring.pulseSpeed,
                pulses: ring.pulses,
            };
        });

        for (const bucket of baseBuckets) bucket.length = 0;
        for (const bucket of glowBuckets) bucket.length = 0;

        const repel2 = REPEL_RADIUS * REPEL_RADIUS;
        const usePointer = pointer.active && !reducedMotion && flight < 0.05;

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

            // Ya pasó junto a la cámara: no se dibuja.
            const room = CAMERA - z2 - NEAR_CLIP;
            if (room <= 0) continue;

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
            const nearFade = clamp01(room / NEAR_FADE);
            const glow = Math.max(pulse, near * near * 1.4);
            const alpha = LANE_FADE[laneOf[i]] * depthFade * appear * nearFade;
            if (alpha < 0.02) continue;

            const size = Math.min(MAX_DOT, dotSize * perspective * (1 + glow * 0.55));
            if (sx < -size || sx > width + size || sy < -size || sy > height + size) continue;

            let bucket;
            if (glow > 0.3 && alpha > 0.2) {
                const level = Math.min(GLOW_ALPHAS.length - 1, ((glow - 0.3) / 0.7) * GLOW_ALPHAS.length | 0);
                bucket = glowBuckets[level];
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
        paint(baseBuckets, BASE_ALPHAS, BASE_COLOR);
        paint(glowBuckets, GLOW_ALPHAS, GLOW_COLOR);
    }

    function paint(buckets, alphas, color) {
        buckets.forEach((bucket, level) => {
            if (!bucket.length) return;
            ctx.fillStyle = `rgba(${color}, ${alphas[level]})`;
            const { data, length } = bucket;
            for (let k = 0; k < length; k += 3) {
                ctx.fillRect(data[k], data[k + 1], data[k + 2], data[k + 2]);
            }
        });
    }

    function loop(now) {
        // Fuera de vista o con la pestaña oculta: no se gasta ni un fotograma.
        if (!visible || document.hidden) {
            running = false;
            return;
        }
        draw(now);
        // Vuelo terminado o portada tapada: el último fotograma ya dejó el lienzo
        // como debe quedar, así que el bucle se detiene hasta el próximo scroll.
        if (progress.covered || progress.flight >= 1) {
            running = false;
            return;
        }
        requestAnimationFrame(loop);
    }

    function start() {
        if (running || reducedMotion) return;
        running = true;
        lastTime = performance.now();
        requestAnimationFrame(loop);
    }

    function onScroll() {
        readProgress();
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
    readProgress();
    resize();

    new ResizeObserver(resize).observe(canvas);

    if (!reducedMotion) {
        window.addEventListener('scroll', onScroll, { passive: true });
        window.addEventListener('pointermove', onPointerMove, { passive: true });
        document.addEventListener('visibilitychange', start);
        document.documentElement.addEventListener('pointerleave', onPointerLeave);
        new IntersectionObserver(([entry]) => {
            visible = entry.isIntersecting;
            if (visible) start();
        }).observe(canvas);
        start();
    }
}
