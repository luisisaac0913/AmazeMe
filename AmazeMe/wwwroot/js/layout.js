(() => {
    "use strict";

    const THEME_STORAGE_KEY = "amazeme-theme";
    const RECENT_COOKIE_NAME = "amazeme_recent";
    const RECENT_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
    const MAX_RECENT_TOOLS = 3;

    const TOOLS_CATALOG = {
        "/herramientas/comprimir-imagen": { title: "Comprimir Imagen", icon: "bi-file-earmark-image" },
        "/herramientas/redimensionar-imagen": { title: "Redimensionar Imagen", icon: "bi-aspect-ratio" },
        "/herramientas/quitar-fondo": { title: "Quitar Fondo con IA", icon: "bi-eraser-fill" },
        "/herramientas/extraer-colores": { title: "Extraer Colores", icon: "bi-palette" },
        "/herramientas/limpiar-exif": { title: "Quitar Metadatos (EXIF)", icon: "bi-shield-lock" },
        "/herramientas/generador-favicon": { title: "Generar Favicon Pack", icon: "bi-app-indicator" },
        "/herramientas/unir-pdf": { title: "Unir Archivos PDF", icon: "bi-file-earmark-pdf" },
        "/herramientas/dividir-pdf": { title: "Dividir PDF", icon: "bi-scissors" },
        "/herramientas/comprimir-pdf": { title: "Comprimir PDF", icon: "bi-file-earmark-zip" },
        "/herramientas/imagenes-a-pdf": { title: "Imágenes a PDF", icon: "bi-images" },
        "/herramientas/recortar-audio": { title: "Recortar y Convertir Audio", icon: "bi-soundwave" },
        "/herramientas/markdown-a-pdf": { title: "Markdown a HTML / PDF", icon: "bi-markdown" },
        "/herramientas/generar-qr": { title: "Generador de Códigos QR", icon: "bi-qr-code" },
        "/herramientas/limpiar-texto": { title: "Limpiador de Texto", icon: "bi-fonts" },
        "/herramientas/generar-contrasena": { title: "Generador de Contraseñas", icon: "bi-key-fill" }
    };

    function readCookie(name) {
        const prefix = `${name}=`;
        const parts = document.cookie ? document.cookie.split("; ") : [];
        for (let i = 0; i < parts.length; i++) {
            if (parts[i].startsWith(prefix)) {
                return decodeURIComponent(parts[i].slice(prefix.length));
            }
        }
        return null;
    }

    function writeCookie(name, value, maxAgeSeconds) {
        document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${maxAgeSeconds}; SameSite=Lax`;
    }

    function readRecentTools() {
        let raw = null;
        try {
            raw = readCookie(RECENT_COOKIE_NAME);
            if (!raw && window.location.protocol === "file:") {
                raw = localStorage.getItem(RECENT_COOKIE_NAME);
            }
            const parsed = raw ? JSON.parse(raw) : [];
            if (!Array.isArray(parsed)) return [];
            return parsed.filter((p) => typeof p === "string" && Object.prototype.hasOwnProperty.call(TOOLS_CATALOG, p)).slice(0, MAX_RECENT_TOOLS);
        } catch {
            return [];
        }
    }

    function writeRecentTools(paths) {
        const clean = paths.slice(0, MAX_RECENT_TOOLS);
        const serialized = JSON.stringify(clean);
        try {
            if (clean.length === 0) {
                writeCookie(RECENT_COOKIE_NAME, "", 0);
                if (window.location.protocol === "file:") localStorage.removeItem(RECENT_COOKIE_NAME);
            } else {
                writeCookie(RECENT_COOKIE_NAME, serialized, RECENT_COOKIE_MAX_AGE);
                if (window.location.protocol === "file:") localStorage.setItem(RECENT_COOKIE_NAME, serialized);
            }
        } catch {
            // Ignora si las cookies están bloqueadas por la configuración del navegador
        }
    }

    function trackRecentToolVisit() {
        const currentPath = window.location.pathname.replace(/\/+$/, "") || "/";
        if (!Object.prototype.hasOwnProperty.call(TOOLS_CATALOG, currentPath)) return;

        const existing = readRecentTools().filter((p) => p !== currentPath);
        existing.unshift(currentPath);
        writeRecentTools(existing.slice(0, MAX_RECENT_TOOLS));
    }

    function initQuickAccessRow() {
        const section = document.getElementById("quick-access-section");
        const grid = document.getElementById("quick-access-grid");
        const clearBtn = document.getElementById("quick-access-clear");
        if (!section || !grid) return;

        const recent = readRecentTools();
        if (!recent.length) {
            section.classList.add("d-none");
            return;
        }

        grid.innerHTML = "";
        recent.forEach((path) => {
            const meta = TOOLS_CATALOG[path];
            if (!meta) return;

            const col = document.createElement("div");
            col.className = "col-md-4";

            const link = document.createElement("a");
            link.href = path;
            link.className = "card h-100 text-decoration-none shadow-sm quick-access-card";

            const body = document.createElement("div");
            body.className = "card-body d-flex align-items-center gap-3 py-3 px-3";

            const iconWrap = document.createElement("div");
            iconWrap.className = "text-primary fs-4 flex-shrink-0";
            const icon = document.createElement("i");
            icon.className = `bi ${meta.icon}`;
            icon.setAttribute("aria-hidden", "true");
            iconWrap.appendChild(icon);

            const textWrap = document.createElement("div");
            textWrap.className = "min-w-0 flex-grow-1";
            const titleEl = document.createElement("div");
            titleEl.className = "fw-semibold text-body text-truncate";
            titleEl.textContent = meta.title;
            const subEl = document.createElement("div");
            subEl.className = "small text-secondary";
            subEl.textContent = "Abrir reciente";
            textWrap.appendChild(titleEl);
            textWrap.appendChild(subEl);

            const arrow = document.createElement("i");
            arrow.className = "bi bi-arrow-right text-secondary flex-shrink-0";
            arrow.setAttribute("aria-hidden", "true");

            body.appendChild(iconWrap);
            body.appendChild(textWrap);
            body.appendChild(arrow);
            link.appendChild(body);
            col.appendChild(link);
            grid.appendChild(col);
        });

        section.classList.remove("d-none");

        clearBtn?.addEventListener("click", () => {
            writeRecentTools([]);
            grid.innerHTML = "";
            section.classList.add("d-none");
        });
    }

    /**
     * Aplica el tema claro/oscuro en el documento y actualiza el icono del botón.
     */
    function applyTheme(theme) {
        const resolved = theme === "dark" ? "dark" : "light";
        document.documentElement.setAttribute("data-bs-theme", resolved);

        const toggleBtn = document.getElementById("theme-toggle");
        if (toggleBtn) {
            const icon = toggleBtn.querySelector("i");
            const isDark = resolved === "dark";
            toggleBtn.setAttribute("aria-label", isDark ? "Cambiar a modo claro" : "Cambiar a modo oscuro");
            toggleBtn.setAttribute("title", isDark ? "Cambiar a modo claro" : "Cambiar a modo oscuro");
            toggleBtn.setAttribute("aria-pressed", String(isDark));
            if (icon) {
                icon.className = isDark ? "bi bi-sun-fill" : "bi bi-moon-stars-fill";
            }
        }
    }

    /**
     * Inicializa el tema persistido en localStorage y su botón en el navbar.
     */
    function initThemeToggle() {
        let savedTheme = null;
        try {
            savedTheme = localStorage.getItem(THEME_STORAGE_KEY);
        } catch {
            savedTheme = null;
        }

        const initialTheme = savedTheme === "dark" || savedTheme === "light"
            ? savedTheme
            : (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");

        applyTheme(initialTheme);

        const toggleBtn = document.getElementById("theme-toggle");
        if (toggleBtn) {
            toggleBtn.addEventListener("click", () => {
                const current = document.documentElement.getAttribute("data-bs-theme") === "dark" ? "dark" : "light";
                const next = current === "dark" ? "light" : "dark";
                applyTheme(next);
                try {
                    localStorage.setItem(THEME_STORAGE_KEY, next);
                } catch {
                    // Ignora si el almacenamiento local está bloqueado
                }
            });
        }
    }

    /**
     * Marca el enlace activo en la barra de navegación (incluyendo menús desplegables) comparando rutas limpias.
     */
    function highlightActiveNavLink() {
        const currentPath = window.location.pathname.replace(/\/+$/, "") || "/";
        const navLinks = document.querySelectorAll("header .nav-link[href]");
        const dropdownItems = document.querySelectorAll("header .dropdown-item[href]");

        navLinks.forEach((link) => {
            const href = link.getAttribute("href");
            if (!href) return;
            const normalizedHref = href.replace(/\/+$/, "") || "/";
            if (currentPath === normalizedHref) {
                link.classList.add("active", "fw-semibold");
                link.setAttribute("aria-current", "page");
            }
        });

        dropdownItems.forEach((item) => {
            const href = item.getAttribute("href");
            if (!href) return;
            const normalizedHref = href.replace(/\/+$/, "") || "/";
            if (currentPath === normalizedHref) {
                item.classList.add("active");
                item.setAttribute("aria-current", "page");
                const parentDropdown = item.closest(".nav-item.dropdown");
                const toggle = parentDropdown?.querySelector(".nav-link.dropdown-toggle");
                if (toggle) {
                    toggle.classList.add("active", "fw-semibold");
                }
            }
        });
    }

    /**
     * Actualiza el año del copyright en el footer.
     */
    function updateFooterYear() {
        const yearEl = document.getElementById("current-year");
        if (yearEl) {
            yearEl.textContent = String(new Date().getFullYear());
        }
    }

    /**
     * Normaliza texto eliminando tildes/diacríticos para búsquedas tolerantes.
     */
    function normalizeText(value) {
        return (value || "")
            .toLowerCase()
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "");
    }

    /**
     * Inicializa el filtro rápido del catálogo en la página principal.
     */
    function initCatalogFilter() {
        const searchInput = document.getElementById("tool-search");
        const cards = document.querySelectorAll("[data-tool-item]");
        const emptyState = document.getElementById("no-tools-found");

        if (!searchInput || cards.length === 0) return;

        searchInput.addEventListener("input", () => {
            const query = normalizeText(searchInput.value.trim());
            let visibleCount = 0;

            cards.forEach((card) => {
                const keywords = normalizeText(card.getAttribute("data-keywords"));
                const text = normalizeText(card.textContent);
                const matches = !query || keywords.includes(query) || text.includes(query);
                card.classList.toggle("d-none", !matches);
                if (matches) visibleCount++;
            });

            if (emptyState) {
                emptyState.classList.toggle("d-none", visibleCount > 0);
            }
        });
    }

    /**
     * Helper reutilizable para copiar texto al portapapeles con feedback visual en botón.
     */
    window.AmazeMeUI = {
        async copyText(text, buttonEl, defaultHtml) {
            if (!text) return false;
            try {
                await navigator.clipboard.writeText(text);
                if (buttonEl) {
                    const original = defaultHtml || buttonEl.innerHTML;
                    buttonEl.innerHTML = '<i class="bi bi-check2 me-1"></i>¡Copiado!';
                    buttonEl.classList.add("btn-success");
                    buttonEl.classList.remove("btn-outline-primary", "btn-primary");
                    setTimeout(() => {
                        buttonEl.innerHTML = original;
                        buttonEl.classList.remove("btn-success");
                        buttonEl.classList.add("btn-primary");
                    }, 1800);
                }
                return true;
            } catch {
                return false;
            }
        }
    };

    document.addEventListener("DOMContentLoaded", () => {
        initThemeToggle();
        highlightActiveNavLink();
        trackRecentToolVisit();
        initQuickAccessRow();
        updateFooterYear();
        initCatalogFilter();
    });
})();
