/**
 * Interacciones del sitio de Bytes Technology.
 * Cada bloque es independiente: si un elemento no existe en la página,
 * su función no hace nada.
 */
import { initRings } from './rings.js';

const root = document.documentElement;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

const CONTACT_EMAIL = 'contactosbytes@gmail.com';
const FORM_TIMEOUT_MS = 20000;

const clamp01 = (value) => Math.min(1, Math.max(0, value));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/* ---------- Scroll: un único listener, un fotograma por evento ---------- */
const scrollTasks = [];
let scrollQueued = false;

function runScrollTasks() {
    scrollQueued = false;
    const y = window.scrollY;
    const viewport = window.innerHeight;
    for (const task of scrollTasks) task(y, viewport);
}

function queueScrollTasks() {
    if (scrollQueued) return;
    scrollQueued = true;
    requestAnimationFrame(runScrollTasks);
}

window.addEventListener('scroll', queueScrollTasks, { passive: true });
window.addEventListener('resize', queueScrollTasks);

/* ---------- Cabecera: fondo al bajar, se oculta bajando y vuelve subiendo ---------- */
function initHeader() {
    const header = document.getElementById('site-header');
    if (!header) return;

    const HIDE_AFTER = 480;
    let lastY = window.scrollY;

    scrollTasks.push((y) => {
        header.classList.toggle('is-scrolled', y > 24);
        const goingDown = y > lastY + 4;
        const goingUp = y < lastY - 4;
        if (goingDown && y > HIDE_AFTER && !root.classList.contains('menu-open')) {
            header.classList.add('is-hidden');
        } else if (goingUp || y <= HIDE_AFTER) {
            header.classList.remove('is-hidden');
        }
        if (goingDown || goingUp) lastY = y;
    });

    // Al tabular hacia la cabecera, que siempre sea visible.
    header.addEventListener('focusin', () => header.classList.remove('is-hidden'));
}

/* Marca en el menú la sección de esta página que se está viendo. */
function initActiveLink() {
    const links = new Map();
    document.querySelectorAll('#nav-links a[href^="#"]').forEach((link) => {
        const section = document.getElementById(link.hash.slice(1));
        if (section) links.set(section, link);
    });
    if (!links.size) return;

    const observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
            const link = links.get(entry.target);
            if (entry.isIntersecting) link.setAttribute('aria-current', 'true');
            else link.removeAttribute('aria-current');
        }
    }, { rootMargin: '-45% 0px -50% 0px' });

    links.forEach((_, section) => observer.observe(section));
}

function initMobileMenu() {
    const toggle = document.getElementById('menu-toggle');
    const menu = document.getElementById('mobile-menu');
    const main = document.querySelector('main');
    const footer = document.querySelector('.site-footer');
    if (!toggle || !menu) return;

    let closeTimer = 0;

    function setOpen(open) {
        clearTimeout(closeTimer);
        toggle.setAttribute('aria-expanded', String(open));
        toggle.setAttribute('aria-label', open ? 'Cerrar menú' : 'Abrir menú');
        root.classList.toggle('menu-open', open);
        // El contenido de fondo queda fuera del foco y de los lectores de pantalla.
        if (main) main.inert = open;
        if (footer) footer.inert = open;

        if (open) {
            menu.hidden = false;
            requestAnimationFrame(() => menu.classList.add('is-open'));
        } else {
            menu.classList.remove('is-open');
            closeTimer = setTimeout(() => { menu.hidden = true; }, 400);
        }
    }

    const isOpen = () => toggle.getAttribute('aria-expanded') === 'true';

    toggle.addEventListener('click', () => setOpen(!isOpen()));
    menu.addEventListener('click', (event) => {
        if (event.target.closest('a')) setOpen(false);
    });
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && isOpen()) {
            setOpen(false);
            toggle.focus();
        }
    });
    window.matchMedia('(min-width: 901px)').addEventListener('change', (event) => {
        if (event.matches && isOpen()) setOpen(false);
    });
}

/* ---------- Aparición de elementos ---------- */
function initReveal() {
    const items = document.querySelectorAll('.reveal');
    if (!('IntersectionObserver' in window)) {
        items.forEach((item) => item.classList.add('is-in'));
        return;
    }

    const observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            entry.target.classList.add('is-in');
            observer.unobserve(entry.target);
        }
    }, { threshold: 0.12, rootMargin: '0px 0px -7% 0px' });

    items.forEach((item) => observer.observe(item));
}

/* ---------- Portada: vuelo a través de los anillos ---------- */
function initHero() {
    const hero = document.querySelector('.hero');
    const canvas = document.getElementById('hero-canvas');
    if (!hero || !canvas) return;

    const sheet = document.querySelector('.sheet-flight');

    // El vuelo ocupa el margen que deja la hoja antes de subir y sigue mientras
    // ésta cubre la primera mitad de la portada: así nunca queda un fondo vacío.
    const FLIGHT_OVERLAP = 0.5;

    function measure() {
        const heroHeight = Math.max(1, hero.offsetHeight);
        const gap = sheet ? parseFloat(getComputedStyle(sheet).marginTop) || 0 : 0;
        const y = window.scrollY;
        return {
            flight: clamp01(y / (gap + heroHeight * FLIGHT_OVERLAP)),
            covered: y >= heroHeight + gap,
        };
    }

    if (!reducedMotion) {
        scrollTasks.push(() => hero.style.setProperty('--hp', measure().flight.toFixed(4)));
    }

    initRings(canvas, { reducedMotion, getProgress: measure });
}

/* ---------- Manifiesto: las palabras se encienden al avanzar ---------- */
function initWordReveal() {
    const block = document.querySelector('[data-words]');
    if (!block || reducedMotion) return;

    const words = block.textContent.trim().split(/\s+/);
    block.setAttribute('aria-label', words.join(' '));
    block.textContent = '';
    const spans = words.map((word, index) => {
        const span = document.createElement('span');
        span.className = 'w';
        span.setAttribute('aria-hidden', 'true');
        span.textContent = word;
        block.append(span, index < words.length - 1 ? ' ' : '');
        return span;
    });

    scrollTasks.push((_, viewport) => {
        const rect = block.getBoundingClientRect();
        const progress = clamp01((viewport * 0.86 - rect.top) / (rect.height + viewport * 0.32));
        const lit = Math.round(progress * spans.length);
        spans.forEach((span, index) => span.classList.toggle('on', index < lit));
    });
}

/* ---------- Proceso: la línea avanza y enciende cada paso ---------- */
function initStepsProgress() {
    document.querySelectorAll('[data-progress]').forEach((list) => {
        const steps = [...list.querySelectorAll('.step')];

        if (reducedMotion) {
            list.style.setProperty('--p', '1');
            steps.forEach((step) => step.classList.add('is-on'));
            return;
        }

        scrollTasks.push((_, viewport) => {
            const rect = list.getBoundingClientRect();
            const vertical = getComputedStyle(list).gridTemplateColumns.split(' ').length === 1;
            const progress = vertical
                ? clamp01((viewport * 0.62 - rect.top) / rect.height)
                : clamp01((viewport * 0.9 - rect.top) / (viewport * 0.55));

            list.style.setProperty('--p', progress.toFixed(4));
            steps.forEach((step) => {
                const nodeRect = step.querySelector('.step-node').getBoundingClientRect();
                const at = vertical
                    ? (nodeRect.top + nodeRect.height / 2 - rect.top) / rect.height
                    : (nodeRect.left + nodeRect.width / 2 - rect.left) / rect.width;
                step.classList.toggle('is-on', progress >= at);
            });
        });
    });
}

/* ---------- Rótulo de ANA: crece o se funde con el scroll ---------- */
function initWordScale() {
    if (reducedMotion) return;

    // Entra grande y se asienta al llegar al centro de la pantalla.
    document.querySelectorAll('[data-scale-in]').forEach((word) => {
        const anchor = word.parentElement;
        scrollTasks.push((_, viewport) => {
            // Se mide el contenedor, no el rótulo: su propia escala falsearía la medida.
            const top = anchor.getBoundingClientRect().top + word.offsetTop;
            word.style.setProperty('--s', clamp01((viewport * 0.98 - top) / (viewport * 0.62)).toFixed(4));
        });
    });

    // Portada de página: se aleja hacia el fondo al empezar a bajar.
    document.querySelectorAll('[data-scale-out]').forEach((word) => {
        scrollTasks.push((y, viewport) => {
            word.style.setProperty('--s', clamp01(y / (viewport * 0.7)).toFixed(4));
        });
    });
}

/* ---------- Escenario 3D: las ventanas se enderezan al acercarse ---------- */
function initStage() {
    const stage = document.querySelector('[data-stage]');
    if (!stage || reducedMotion) return;

    scrollTasks.push((_, viewport) => {
        const rect = stage.getBoundingClientRect();
        stage.style.setProperty('--sp', clamp01((viewport - rect.top) / (viewport * 0.78)).toFixed(4));
    });
}

/* ---------- Narración fijada: qué capa de ANA está en pantalla ---------- */
function initStory() {
    const story = document.querySelector('[data-story]');
    if (!story) return;
    const steps = [...story.querySelectorAll('[data-story-step]')];

    const observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            const index = steps.indexOf(entry.target);
            story.dataset.active = String(index);
            steps.forEach((step, i) => step.classList.toggle('is-active', i === index));
        }
    }, { rootMargin: '-50% 0px -50% 0px' });

    steps.forEach((step) => observer.observe(step));
    steps[0]?.classList.add('is-active');
}

/* ---------- Cursor: foco en tarjetas y resplandor ambiental ---------- */
function initSpotlight() {
    if (!finePointer) return;

    document.querySelectorAll('[data-spotlight-group]').forEach((group) => {
        const cards = [...group.querySelectorAll('[data-spotlight]')];
        let queued = false;
        let x = 0;
        let y = 0;

        group.addEventListener('pointermove', (event) => {
            x = event.clientX;
            y = event.clientY;
            if (queued) return;
            queued = true;
            requestAnimationFrame(() => {
                queued = false;
                for (const card of cards) {
                    const rect = card.getBoundingClientRect();
                    card.style.setProperty('--mx', `${x - rect.left}px`);
                    card.style.setProperty('--my', `${y - rect.top}px`);
                }
            });
        });
    });
}

function initCursorGlow() {
    const glow = document.querySelector('.cursor-glow');
    if (!glow || !finePointer || reducedMotion) return;

    const target = { x: 0, y: 0 };
    const current = { x: 0, y: 0 };
    let animating = false;
    let started = false;

    function follow() {
        current.x += (target.x - current.x) * 0.14;
        current.y += (target.y - current.y) * 0.14;
        glow.style.transform = `translate3d(${current.x.toFixed(1)}px, ${current.y.toFixed(1)}px, 0)`;
        const settled = Math.abs(target.x - current.x) < 0.3 && Math.abs(target.y - current.y) < 0.3;
        if (settled) animating = false;
        else requestAnimationFrame(follow);
    }

    window.addEventListener('pointermove', (event) => {
        if (event.pointerType === 'touch') return;
        target.x = event.clientX;
        target.y = event.clientY;
        if (!started) {
            started = true;
            current.x = target.x;
            current.y = target.y;
            glow.classList.add('is-on');
        }
        if (!animating) {
            animating = true;
            requestAnimationFrame(follow);
        }
    }, { passive: true });

    root.addEventListener('pointerleave', () => glow.classList.remove('is-on'));
    root.addEventListener('pointerenter', () => started && glow.classList.add('is-on'));

    document.querySelectorAll('.journey').forEach((lightBlock) => {
        lightBlock.addEventListener('pointerenter', () => glow.classList.add('is-muted'));
        lightBlock.addEventListener('pointerleave', () => glow.classList.remove('is-muted'));
    });
}

/* ---------- ANA: la luz del rótulo sigue al cursor ---------- */
function initCursorText() {
    if (!finePointer || reducedMotion) return;

    document.querySelectorAll('[data-cursor-text]').forEach((word) => {
        const section = word.closest('section');
        if (!section) return;

        let queued = false;
        let x = 0;
        let y = 0;

        section.addEventListener('pointermove', (event) => {
            x = event.clientX;
            y = event.clientY;
            if (queued) return;
            queued = true;
            requestAnimationFrame(() => {
                queued = false;
                const rect = word.getBoundingClientRect();
                word.style.setProperty('--tx', `${x - rect.left}px`);
                word.style.setProperty('--ty', `${y - rect.top}px`);
            });
        }, { passive: true });
    });
}

/* ---------- ANA: texto que se escribe solo ---------- */
function onceVisible(element, callback, threshold = 0.4) {
    const observer = new IntersectionObserver((entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        callback();
    }, { threshold });
    observer.observe(element);
}

async function typeInto(element, text, charDelay) {
    element.textContent = '';
    for (const char of text) {
        element.textContent += char;
        await wait(charDelay);
    }
}

function initChatDemo() {
    const chat = document.querySelector('[data-chat]');
    if (!chat) return;
    const messages = [...chat.querySelectorAll('[data-msg]')];

    if (reducedMotion) {
        messages.forEach((message) => message.classList.add('show'));
        return;
    }

    onceVisible(chat, async () => {
        for (const message of messages) {
            const text = message.textContent;
            const typed = message.hasAttribute('data-type');
            await wait(typed ? 650 : 900);
            if (typed) message.textContent = '';
            message.classList.add('show');
            if (typed) await typeInto(message, text, 17);
        }
    });
}

function initTypedPrompt() {
    const target = document.querySelector('[data-typed]');
    if (!target || reducedMotion) return;

    let phrases;
    try {
        phrases = JSON.parse(target.dataset.typed);
    } catch {
        return;
    }
    if (!Array.isArray(phrases) || !phrases.length) return;

    let visible = false;
    new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; }).observe(target);

    (async () => {
        let index = 0;
        for (;;) {
            // Fuera de pantalla no se escribe: se espera sin gastar trabajo.
            while (!visible || document.hidden) await wait(500);
            const phrase = phrases[index % phrases.length];
            await typeInto(target, phrase, 42);
            await wait(2200);
            for (let length = phrase.length; length >= 0; length--) {
                target.textContent = phrase.slice(0, length);
                await wait(16);
            }
            await wait(350);
            index++;
        }
    })();
}

/* ---------- Formulario de contacto ----------
   El trabajo de verdad lo hace contacto.php. Aquí sólo se evita la recarga:
   se envían los campos por fetch y se escribe la respuesta bajo el botón.
   Sin JavaScript el formulario hace su POST normal y contacto.php responde
   con su propia página de confirmación. */
function initContactForm() {
    document.querySelectorAll('[data-contact-form]').forEach((form) => {
        const button = form.querySelector('[type="submit"]');
        const status = form.querySelector('.form-status');
        if (!button || !status) return;

        const show = (message, kind) => {
            status.textContent = message;
            status.className = `form-status is-${kind}`;
        };

        form.addEventListener('submit', async (event) => {
            event.preventDefault();
            if (button.disabled) return;   // doble clic: un solo envío

            button.disabled = true;
            show('Enviando tu solicitud…', 'loading');

            try {
                // El Accept le dice a contacto.php que responda JSON.
                const response = await fetch(form.action, {
                    method: 'POST',
                    headers: { Accept: 'application/json' },
                    body: new FormData(form),
                    signal: AbortSignal.timeout(FORM_TIMEOUT_MS),
                });
                const result = await response.json();

                if (result.ok) {
                    show(result.mensaje, 'ok');
                    form.reset();
                } else {
                    // Validación o fallo de envío: el servidor ya explica el motivo.
                    show(result.mensaje || `No pudimos enviar tu solicitud. Escríbenos a ${CONTACT_EMAIL}.`, 'error');
                }
            } catch (error) {
                console.error('No se pudo enviar el formulario:', error);
                show(`No pudimos enviar tu solicitud. Revisa tu conexión o escríbenos a ${CONTACT_EMAIL}.`, 'error');
            } finally {
                button.disabled = false;
            }
        });
    });
}

/* ---------- Arranque ---------- */
initHeader();
initActiveLink();
initMobileMenu();
initReveal();
initHero();
initWordReveal();
initStepsProgress();
initWordScale();
initStage();
initStory();
initSpotlight();
initCursorGlow();
initCursorText();
initChatDemo();
initTypedPrompt();
initContactForm();

runScrollTasks();
