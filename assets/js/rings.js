/**
 * Isotipo vivo de la portada.
 *
 * Dibuja el logo de Bytes como una matriz de "bits" sobre un canvas 2D con
 * proyección 3D propia. Qué hace:
 *
 *  - Se traza solo al cargar: cada anillo se despliega y su trazo se dibuja
 *    de un extremo al otro, del interior al exterior.
 *  - En reposo se queda quieto: es el logo exacto, sin movimiento.
 *  - Sólo se anima con el cursor: al acercarse, el conjunto se inclina hacia
 *    él, respira, lo recorren paquetes de datos con estela y el núcleo se
 *    enciende y late. Los puntos se apartan a su paso y un clic lanza una onda.
 *    Al alejarse, todo vuelve a quedarse quieto.
 *  - Tiene profundidad real: cada anillo vive en su propio plano, hay polvo de
 *    bits al fondo y, al hacer scroll, la cámara los atraviesa hacia el núcleo.
 */

// Geometría del isotipo en un lienzo de 860 × 860 (radio, centro del arco y
// media apertura en grados), más el carácter de cada anillo: cuántos paquetes
// lo recorren (con el cursor cerca) y desde qué pliegue se despliega al cargar.
const RINGS = [
    { r: 122, centre: 0, half: 53, pulses: 1, pulseSpeed: 0.24, foldX: 1.9, foldY: -1.2 },
    { r: 217, centre: 90, half: 74.5, pulses: 1, pulseSpeed: -0.17, foldX: -1.4, foldY: 1.5 },
    { r: 309, centre: 0, half: 76.7, pulses: 2, pulseSpeed: 0.13, foldX: 1.1, foldY: 1.0 },
    { r: 403, centre: 90, half: 82.2, pulses: 2, pulseSpeed: -0.095, foldX: -0.8, foldY: -0.7 },
];

const LOGO_HALF = 430;
const STROKE = 50;
const LANES = 5;
const LANE_FADE = [0.55, 0.85, 1, 0.85, 0.55];
const CAMERA = 1500;
const WIDE_LAYOUT = 900;
const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

// Profundidad en reposo: el anillo interior queda más cerca de quien mira.
// Es lo que da paralaje real al inclinar el conjunto.
const LAYER_DEPTH = 70;

// Entrada: retraso entre anillos, duración del trazo y del despliegue (s).
const INTRO_STAGGER = 0.22;
const INTRO_DRAW = 1.15;
const INTRO_UNFOLD = 1.9;

// Cursor: radio en que aparta los puntos y distancia a la que "despierta" el logo.
const REPEL_RADIUS = 140;
const ATTENTION_REACH = 1.5;

// Onda de clic: velocidad (px/s), grosor del frente (px), empuje (px) y vida (s).
const SHOCK_SPEED = 820;
const SHOCK_WIDTH = 90;
const SHOCK_PUSH = 16;
const SHOCK_LIFE = 1.5;
const MAX_SHOCKS = 3;

// Vuelo: cuánto avanza la cámara, cuánto se rezagan los anillos interiores
// (para cruzarlos de uno en uno) y a qué distancia se desvanece un punto.
const FLIGHT_TRAVEL = CAMERA * 1.5;
const FLIGHT_STAGGER = 170;
const NEAR_CLIP = 60;
const NEAR_FADE = 420;
const MAX_DOT = 26;

// Polvo de bits al fondo: cuántos, y el volumen en que se reparten.
const DUST_SPREAD = 1500;
const DUST_NEAR = CAMERA - 60;   // justo donde un punto deja de dibujarse
const DUST_SPAN = 4200;
const DUST_DRIFT = 26;

// Estela: fracción del fotograma anterior que se borra en cada uno.
const TRAIL_FADE = 0.4;

// Niveles de opacidad con los que se agrupan los puntos para pintarlos
// en pocas pasadas (cambiar fillStyle por punto sería carísimo).
const BASE_ALPHAS = [0.12, 0.22, 0.34, 0.48, 0.64, 0.84];
const GLOW_ALPHAS = [0.26, 0.42, 0.6, 0.8, 1];
// A partir de qué brillo un punto pasa a verde, y desde qué nivel lleva halo.
const GLOW_FROM = 0.1;
const HALO_FROM_LEVEL = 2;
const BASE_COLOR = '226, 236, 224';
const GLOW_COLOR = '99, 230, 62';

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const easeOutExpo = (v) => (v >= 1 ? 1 : 1 - Math.pow(2, -10 * v));
const easeOutCubic = (v) => 1 - Math.pow(1 - v, 3);
const smoothstep = (v) => v * v * (3 - 2 * v);

// Con estela, un punto fijo se repinta sobre sí mismo y acaba más opaco de lo
// pedido. Esto devuelve la opacidad con la que hay que pintarlo para que, ya
// acumulado, se vea con la opacidad `target`.
const trailSource = (target) => (target * TRAIL_FADE) / (1 - target * (1 - TRAIL_FADE));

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
                    const along = k / (count - 1);
                    dots.push({ ringIndex, lane, radius, along, angle: centre * DEG - half + 2 * half * along });
                }
            }
        }
    });

    return dots;
}

/** Mancha de luz suave que se estampa bajo los puntos encendidos y en el núcleo. */
function buildGlowSprite() {
    const size = 64;
    const sprite = document.createElement('canvas');
    sprite.width = size;
    sprite.height = size;
    const g = sprite.getContext('2d');
    const gradient = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, `rgba(${GLOW_COLOR}, 0.55)`);
    gradient.addColorStop(0.35, `rgba(${GLOW_COLOR}, 0.16)`);
    gradient.addColorStop(1, `rgba(${GLOW_COLOR}, 0)`);
    g.fillStyle = gradient;
    g.fillRect(0, 0, size, size);
    return sprite;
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

    const glowSprite = buildGlowSprite();
    const baseAlphas = reducedMotion ? BASE_ALPHAS : BASE_ALPHAS.map(trailSource);

    let width = 0;
    let height = 0;
    let dpr = 1;
    let count = 0;
    let dustCount = 0;

    // Datos por punto en arrays planos: se recorren miles por fotograma.
    let ringOf, laneOf, radiusOf, cosOf, sinOf, angleOf, alongOf;
    let offX, offY, velX, velY;
    let dustX, dustY, dustZ;
    let baseBuckets, glowBuckets;

    const pointer = { x: 0, y: 0, active: false };
    const tilt = { x: 0, y: 0, vx: 0, vy: 0, targetX: 0, targetY: 0 };
    const pulsePhase = RINGS.map(() => 0);
    const shocks = [];
    let target = { flight: 0, covered: false };
    let flight = 0;
    let attention = 0;
    let running = false;
    let visible = true;
    let startTime = 0;
    let lastTime = 0;
    // Reloj que sólo avanza con el cursor cerca: lo que respira o deriva usa este
    // tiempo, así en reposo no se mueve nada.
    let liveClock = 0;
    let idleFrames = 0;

    function allocate() {
        const narrow = width < 600;
        const dots = buildDots(narrow ? 13.5 : 10.5);
        count = dots.length;

        ringOf = new Uint8Array(count);
        laneOf = new Uint8Array(count);
        radiusOf = new Float32Array(count);
        cosOf = new Float32Array(count);
        sinOf = new Float32Array(count);
        angleOf = new Float32Array(count);
        alongOf = new Float32Array(count);
        offX = new Float32Array(count);
        offY = new Float32Array(count);
        velX = new Float32Array(count);
        velY = new Float32Array(count);

        dots.forEach((dot, i) => {
            ringOf[i] = dot.ringIndex;
            laneOf[i] = dot.lane;
            radiusOf[i] = dot.radius;
            angleOf[i] = dot.angle;
            alongOf[i] = dot.along;
            cosOf[i] = Math.cos(dot.angle);
            sinOf[i] = Math.sin(dot.angle);
        });

        dustCount = narrow ? 70 : 150;
        dustX = new Float32Array(dustCount);
        dustY = new Float32Array(dustCount);
        dustZ = new Float32Array(dustCount);
        for (let i = 0; i < dustCount; i++) {
            dustX[i] = (Math.random() * 2 - 1) * DUST_SPREAD;
            dustY[i] = (Math.random() * 2 - 1) * DUST_SPREAD;
            dustZ[i] = Math.random() * DUST_SPAN;
        }

        // Cada cubo guarda tríos x, y, tamaño.
        const capacity = (count + dustCount) * 3;
        baseBuckets = BASE_ALPHAS.map(() => ({ data: new Float32Array(capacity), length: 0 }));
        glowBuckets = GLOW_ALPHAS.map(() => ({ data: new Float32Array(capacity), length: 0 }));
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
        // Cambiar el tamaño borra el lienzo: se redibuja (con estela hacen falta
        // varios fotogramas para recuperar la opacidad, por eso se reanuda el bucle).
        if (reducedMotion) draw(performance.now());
        else if (!running && startTime) start();
    }

    function readProgress() {
        if (getProgress && !reducedMotion) target = getProgress();
    }

    function push(bucket, x, y, size) {
        const at = bucket.length;
        bucket.data[at] = x - size / 2;
        bucket.data[at + 1] = y - size / 2;
        bucket.data[at + 2] = size;
        bucket.length = at + 3;
    }

    function draw(now) {
        const elapsed = reducedMotion ? 60 : (now - startTime) / 1000;
        const dt = Math.min(2, (now - lastTime) / 16.67) || 1;
        const seconds = dt / 60;
        lastTime = now;

        // El scroll llega a saltos (rueda del ratón): la cámara lo sigue con suavidad.
        flight += (target.flight - flight) * Math.min(1, 0.14 * dt);
        if (Math.abs(target.flight - flight) < 0.0004) flight = target.flight;
        const centring = smoothstep(clamp01(flight * 1.6));

        // Composición: a la derecha en pantallas anchas, arriba en móviles.
        // Durante el vuelo el conjunto se centra: se entra por el medio.
        const wide = width >= WIDE_LAYOUT;
        const restX = wide ? width * 0.72 : width * 0.5;
        const restY = wide ? height * 0.5 : height * 0.25;
        const cx = restX + (width * 0.5 - restX) * centring;
        const cy = restY + (height * 0.5 - restY) * centring;
        const radiusPx = wide ? Math.min(height * 0.42, width * 0.265) : Math.min(width * 0.4, height * 0.19);
        const scale = radiusPx / LOGO_HALF;
        const dotSize = Math.max(1.4, scale * 3.5);

        // Atención: 1 con el cursor sobre el logo, 0 lejos. Todo lo "inteligente"
        // (alinearse, acelerar, encender el núcleo) cuelga de este valor.
        let wanted = 0;
        if (pointer.active && !reducedMotion && flight < 0.08) {
            const distance = Math.hypot(pointer.x - cx, pointer.y - cy) / radiusPx;
            wanted = clamp01((ATTENTION_REACH - distance) / (ATTENTION_REACH - 0.7));
        }
        attention += (wanted - attention) * Math.min(1, 0.05 * dt);
        if (attention < 0.001 && wanted === 0) attention = 0;
        liveClock += attention * seconds;
        const live = liveClock;

        // Inclinación con muelle: tiene inercia y un ligero rebote, no sigue en seco.
        // Sólo se inclina con el cursor cerca; lejos vuelve de frente.
        tilt.vx = (tilt.vx + (tilt.targetX * attention - tilt.x) * 0.022 * dt) * 0.86;
        tilt.vy = (tilt.vy + (tilt.targetY * attention - tilt.y) * 0.022 * dt) * 0.86;
        tilt.x += tilt.vx * dt;
        tilt.y += tilt.vy * dt;

        // Estado de cada anillo para este fotograma.
        const ringState = RINGS.map((ring, i) => {
            const since = elapsed - 0.2 - i * INTRO_STAGGER;
            const fold = reducedMotion ? 0 : 1 - easeOutExpo(clamp01(since / INTRO_UNFOLD));
            const sweep = reducedMotion ? 1 : easeOutCubic(clamp01(since / INTRO_DRAW));
            const depth = 0.75 + i * 0.17;
            const direction = i % 2 ? -1 : 1;
            const restZ = (1.5 - i) * LAYER_DEPTH;

            if (!reducedMotion) pulsePhase[i] += ring.pulseSpeed * 3.2 * attention * seconds;

            const ax = fold * ring.foldX + tilt.x * depth;
            const ay = fold * ring.foldY + tilt.y * depth;
            // Siempre en su sitio exacto del logo; sólo gira al desplegarse y en el vuelo.
            const rz = direction * (fold * 1.6 + flight * 0.7);
            return {
                cosX: Math.cos(ax), sinX: Math.sin(ax),
                cosY: Math.cos(ay), sinY: Math.sin(ay),
                cosZ: Math.cos(rz), sinZ: Math.sin(rz),
                // Compensa la perspectiva del plano en reposo: de frente, el logo es exacto.
                restZ,
                planeScale: (CAMERA - restZ) / CAMERA,
                // El exterior llega antes a la cámara; los interiores van rezagados.
                z: restZ + flight * flight * FLIGHT_TRAVEL - (RINGS.length - 1 - i) * flight * FLIGHT_STAGGER,
                sweep,
                drawing: sweep < 1,
                phase: pulsePhase[i],
                pulses: ring.pulses,
                forward: ring.pulseSpeed > 0,
                breathPhase: live * 0.8 - i,
            };
        });

        for (const bucket of baseBuckets) bucket.length = 0;
        for (const bucket of glowBuckets) bucket.length = 0;

        // Ondas de clic vigentes.
        for (let s = shocks.length - 1; s >= 0; s--) {
            if (now - shocks[s].start > SHOCK_LIFE * 1000) shocks.splice(s, 1);
        }

        const repel2 = REPEL_RADIUS * REPEL_RADIUS;
        const usePointer = pointer.active && !reducedMotion && flight < 0.05;
        const lift = 1 + attention * 0.28;

        for (let i = 0; i < count; i++) {
            const state = ringState[ringOf[i]];

            // Trazo que se dibuja solo: el punto no existe hasta que pasa la punta.
            const appear = clamp01((state.sweep * 1.2 - alongOf[i]) * 7);
            if (appear <= 0) continue;

            const angle = angleOf[i];
            const breath = reducedMotion ? 1 : 1 + 0.011 * attention * Math.sin(2 * angle - state.breathPhase);
            const r = radiusOf[i] * state.planeScale * breath;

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
            let sx = cx + x2 * perspective * scale;
            let sy = cy + y1 * perspective * scale;

            // El cursor aparta los puntos; un muelle los devuelve a su sitio.
            let near = 0;
            if (usePointer) {
                const dx = sx - pointer.x;
                const dy = sy - pointer.y;
                const d2 = dx * dx + dy * dy;
                if (d2 < repel2 && d2 > 0.01) {
                    const d = Math.sqrt(d2);
                    near = 1 - d / REPEL_RADIUS;
                    const force = near * near * 1.9 * dt;
                    velX[i] += (dx / d) * force;
                    velY[i] += (dy / d) * force;
                }
            }
            velX[i] = (velX[i] - offX[i] * 0.05 * dt) * 0.87;
            velY[i] = (velY[i] - offY[i] * 0.05 * dt) * 0.87;
            offX[i] += velX[i] * dt;
            offY[i] += velY[i] * dt;
            sx += offX[i];
            sy += offY[i];

            // Onda de clic: un frente que empuja y enciende lo que alcanza.
            let shockGlow = 0;
            for (let s = 0; s < shocks.length; s++) {
                const shock = shocks[s];
                const age = (now - shock.start) / 1000;
                const dx = sx - shock.x;
                const dy = sy - shock.y;
                const d = Math.sqrt(dx * dx + dy * dy) || 1;
                const front = 1 - Math.abs(d - age * SHOCK_SPEED) / SHOCK_WIDTH;
                if (front <= 0) continue;
                const strength = front * front * (1 - age / SHOCK_LIFE);
                sx += (dx / d) * strength * SHOCK_PUSH;
                sy += (dy / d) * strength * SHOCK_PUSH;
                if (strength > shockGlow) shockGlow = strength;
            }

            // Paquete de datos: cabeza nítida y estela que se apaga tras ella.
            let pulse = 0;
            if (!reducedMotion) {
                const turn = (state.pulses * angle) / TAU - state.phase;
                const position = turn - Math.floor(turn);
                const behind = state.forward ? 1 - position : position;
                const tail = 1 - behind;
                const tail2 = tail * tail;
                const tail4 = tail2 * tail2;
                pulse = tail4 * tail4 * tail2 * attention;
            }

            // Se mide respecto al plano del anillo: en reposo todos brillan igual.
            const depthFade = clamp01(0.72 + (z2 - state.restZ) / 700);
            const nearFade = clamp01(room / NEAR_FADE);
            // La punta del trazo brilla mientras el anillo se está dibujando.
            const tip = state.drawing ? 1 - appear : 0;
            const glow = Math.max(pulse, near * near * 1.4, shockGlow * 1.3, tip);
            const alpha = LANE_FADE[laneOf[i]] * depthFade * appear * nearFade * lift;
            if (alpha < 0.02) continue;

            const size = Math.min(MAX_DOT, dotSize * perspective * (1 + glow * 0.55));
            if (sx < -size || sx > width + size || sy < -size || sy > height + size) continue;

            if (glow > GLOW_FROM && alpha > 0.2) {
                const level = Math.min(GLOW_ALPHAS.length - 1, ((glow - GLOW_FROM) / (1 - GLOW_FROM)) * GLOW_ALPHAS.length | 0);
                push(glowBuckets[level], sx, sy, size);
            } else {
                const level = Math.min(BASE_ALPHAS.length - 1, (alpha * (0.8 + glow)) * BASE_ALPHAS.length | 0);
                push(baseBuckets[level], sx, sy, size);
            }
        }

        // Polvo de bits: da fondo en reposo y sensación de velocidad en el vuelo.
        if (!reducedMotion) {
            const travel = flight * flight * FLIGHT_TRAVEL + live * DUST_DRIFT;
            const dustIn = clamp01((elapsed - 1.2) / 2);
            for (let i = 0; i < dustCount; i++) {
                const wrapped = (dustZ[i] + travel) % DUST_SPAN;
                const z = DUST_NEAR - DUST_SPAN + wrapped;
                const room = CAMERA - z - NEAR_CLIP;
                if (room <= 0) continue;
                const perspective = CAMERA / (CAMERA - z);
                const sx = cx + dustX[i] * perspective * scale;
                const sy = cy + dustY[i] * perspective * scale;
                const size = Math.min(MAX_DOT * 0.5, dotSize * 0.8 * perspective);
                if (sx < -size || sx > width + size || sy < -size || sy > height + size) continue;
                // Aparece desde lejos y se apaga al acercarse: nunca "salta" a la vista.
                const fade = clamp01(wrapped / 700) * clamp01(room / NEAR_FADE) * dustIn;
                const level = Math.min(2, (fade * 0.5) * BASE_ALPHAS.length | 0);
                if (fade > 0.05) push(baseBuckets[level], sx, sy, size);
            }
        }

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (reducedMotion) {
            ctx.clearRect(0, 0, width, height);
        } else {
            // En vez de borrar, se atenúa el fotograma anterior: lo que se mueve deja estela.
            ctx.globalCompositeOperation = 'destination-out';
            ctx.fillStyle = `rgba(0, 0, 0, ${1 - Math.pow(1 - TRAIL_FADE, dt)})`;
            ctx.fillRect(0, 0, width, height);
            ctx.globalCompositeOperation = 'source-over';
        }

        // Núcleo: quieto en reposo; con el cursor se enciende y late. En el vuelo
        // crece hasta que se entra en él.
        const coreIn = reducedMotion ? 1 : clamp01((elapsed - 1.4) / 1.6);
        const beat = reducedMotion ? 0 : (0.5 + 0.5 * Math.sin(live * 1.7)) * attention;
        const coreRadius = radiusPx * (0.34 + 0.05 * beat + attention * 0.14) * (1 + flight * 5);
        const coreAlpha = (0.2 + 0.1 * beat + attention * 0.5) * coreIn * clamp01((1 - flight) * 1.6);
        ctx.globalCompositeOperation = 'lighter';
        if (coreAlpha > 0.01) {
            ctx.globalAlpha = Math.min(1, coreAlpha * (reducedMotion ? 1 : TRAIL_FADE * 1.6));
            ctx.drawImage(glowSprite, cx - coreRadius, cy - coreRadius, coreRadius * 2, coreRadius * 2);
        }

        // Halo bajo cada punto encendido.
        glowBuckets.forEach((bucket, level) => {
            if (level < HALO_FROM_LEVEL) return;
            ctx.globalAlpha = GLOW_ALPHAS[level] * 0.5;
            const { data, length } = bucket;
            for (let k = 0; k < length; k += 3) {
                const halo = data[k + 2] * 4.6;
                const offset = (halo - data[k + 2]) / 2;
                ctx.drawImage(glowSprite, data[k] - offset, data[k + 1] - offset, halo, halo);
            }
        });
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';

        paint(baseBuckets, baseAlphas, BASE_COLOR);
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
        // Vuelo terminado o portada tapada, y la cámara ya alcanzó al scroll:
        // se limpia el lienzo (que no quede estela) y el bucle espera al próximo scroll.
        const arrived = flight === target.flight;
        if (arrived && (target.covered || flight >= 1)) {
            ctx.clearRect(0, 0, width, height);
            running = false;
            return;
        }
        // En reposo (entrada terminada, cursor lejos, sin ondas ni puntos
        // desplazados) el dibujo no cambia: se deja el último fotograma y el
        // bucle se detiene hasta que vuelva el cursor, un clic o el scroll.
        if (arrived && isSettled(now)) {
            idleFrames += 1;
            if (idleFrames > 40) {
                running = false;
                return;
            }
        } else {
            idleFrames = 0;
        }
        requestAnimationFrame(loop);
    }

    function isSettled(now) {
        const introEnd = 0.2 + (RINGS.length - 1) * INTRO_STAGGER + Math.max(INTRO_DRAW, INTRO_UNFOLD) + 1.6;
        if ((now - startTime) / 1000 < introEnd + 2) return false;
        if (attention > 0 || shocks.length) return false;
        if (Math.abs(tilt.x) + Math.abs(tilt.y) + Math.abs(tilt.vx) + Math.abs(tilt.vy) > 0.0005) return false;
        for (let i = 0; i < count; i++) {
            if (Math.abs(offX[i]) + Math.abs(offY[i]) > 0.05) return false;
        }
        return true;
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
        start();
    }

    function onPointerLeave() {
        pointer.active = false;
        tilt.targetX = 0;
        tilt.targetY = 0;
    }

    function onPointerDown(event) {
        // Sólo mientras la portada está a la vista y sin atravesar.
        if (flight > 0.05 || event.clientY > height) return;
        if (shocks.length >= MAX_SHOCKS) shocks.shift();
        shocks.push({ x: event.clientX, y: event.clientY, start: performance.now() });
        start();
    }

    startTime = performance.now();
    lastTime = startTime;
    readProgress();
    flight = target.flight;
    resize();

    new ResizeObserver(resize).observe(canvas);

    if (!reducedMotion) {
        window.addEventListener('scroll', onScroll, { passive: true });
        window.addEventListener('pointermove', onPointerMove, { passive: true });
        window.addEventListener('pointerdown', onPointerDown, { passive: true });
        document.addEventListener('visibilitychange', start);
        document.documentElement.addEventListener('pointerleave', onPointerLeave);
        new IntersectionObserver(([entry]) => {
            visible = entry.isIntersecting;
            if (visible) start();
        }).observe(canvas);
        start();
    }
}
