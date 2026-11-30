(() => {
    "use strict";

    const dropZone = document.getElementById("fav-drop-zone");
    const fileInput = document.getElementById("fav-file-input");
    const errorBox = document.getElementById("fav-error");
    const controlsWrap = document.getElementById("fav-controls");
    const fitSelect = document.getElementById("fav-fit");
    const paddingRange = document.getElementById("fav-padding");
    const paddingVal = document.getElementById("fav-padding-val");
    const radiusSelect = document.getElementById("fav-radius");
    const bgModeSelect = document.getElementById("fav-bg-mode");
    const bgColorInput = document.getElementById("fav-bg-color");
    const sourceMetaEl = document.getElementById("fav-source-meta");
    const prev16 = document.getElementById("fav-prev-16");
    const prev32 = document.getElementById("fav-prev-32");
    const prev180 = document.getElementById("fav-prev-180");
    const prev512 = document.getElementById("fav-prev-512");
    const htmlCodeArea = document.getElementById("fav-html-code");
    const copyHtmlBtn = document.getElementById("fav-copy-html-btn");
    const downloadZipBtn = document.getElementById("fav-download-zip-btn");
    const resetBtn = document.getElementById("fav-reset-btn");

    if (!dropZone || !fileInput) return;

    const PNG_OUTPUTS = [
        { name: "favicon-16x16.png", size: 16 },
        { name: "favicon-32x32.png", size: 32 },
        { name: "apple-touch-icon.png", size: 180 },
        { name: "android-chrome-192x192.png", size: 192 },
        { name: "android-chrome-512x512.png", size: 512 }
    ];
    const ICO_SIZES = [16, 32, 48];

    const HTML_SNIPPET = [
        '<link rel="icon" href="/favicon.ico" sizes="any">',
        '<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">',
        '<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png">',
        '<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">',
        '<link rel="manifest" href="/site.webmanifest">'
    ].join("\n");

    let currentImg = null;
    let previewUrls = [];

    function showError(msg) {
        errorBox.textContent = msg || "";
        errorBox.classList.toggle("d-none", !msg);
    }

    function clearPreviewUrls() {
        previewUrls.forEach((u) => URL.revokeObjectURL(u));
        previewUrls = [];
    }

    function loadImage(file) {
        return new Promise((resolve, reject) => {
            const tempUrl = URL.createObjectURL(file);
            const img = new Image();
            img.onload = () => {
                URL.revokeObjectURL(tempUrl);
                resolve(img);
            };
            img.onerror = () => {
                URL.revokeObjectURL(tempUrl);
                reject(new Error("No se pudo leer la imagen seleccionada."));
            };
            img.src = tempUrl;
        });
    }

    function drawRoundedRectPath(ctx, x, y, w, h, r) {
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.arcTo(x + w, y, x + w, y + h, r);
        ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r);
        ctx.arcTo(x, y, x + w, y, r);
        ctx.closePath();
    }

    function renderIconBlob(img, targetSize) {
        const canvas = document.createElement("canvas");
        canvas.width = targetSize;
        canvas.height = targetSize;
        const ctx = canvas.getContext("2d");
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";

        const radiusRatio = parseFloat(radiusSelect.value) || 0;
        const radiusPx = targetSize * radiusRatio;

        if (radiusPx > 0) {
            drawRoundedRectPath(ctx, 0, 0, targetSize, targetSize, radiusPx);
            ctx.clip();
        }

        if (bgModeSelect.value === "solid") {
            ctx.fillStyle = bgColorInput.value || "#ffffff";
            ctx.fillRect(0, 0, targetSize, targetSize);
        }

        const padRatio = (parseInt(paddingRange.value, 10) || 0) / 100;
        const padPx = targetSize * padRatio;
        const innerSize = Math.max(1, targetSize - padPx * 2);

        const sw = img.naturalWidth || targetSize;
        const sh = img.naturalHeight || targetSize;
        const ratio = fitSelect.value === "cover"
            ? Math.max(innerSize / sw, innerSize / sh)
            : Math.min(innerSize / sw, innerSize / sh);

        const dw = sw * ratio;
        const dh = sh * ratio;
        const dx = (targetSize - dw) / 2;
        const dy = (targetSize - dh) / 2;

        ctx.drawImage(img, dx, dy, dw, dh);

        return new Promise((resolve, reject) => {
            canvas.toBlob((blob) => {
                canvas.width = 0;
                canvas.height = 0;
                if (blob) resolve(blob);
                else reject(new Error("No se pudo generar el PNG."));
            }, "image/png");
        });
    }

    async function buildMultiSizeIco(pngEntries) {
        const buffers = await Promise.all(
            pngEntries.map(async (entry) => ({
                size: entry.size,
                bytes: new Uint8Array(await entry.blob.arrayBuffer())
            }))
        );

        const count = buffers.length;
        const headerSize = 6 + count * 16;
        const totalPayload = buffers.reduce((sum, b) => sum + b.bytes.length, 0);
        const out = new Uint8Array(headerSize + totalPayload);
        const view = new DataView(out.buffer);

        view.setUint16(0, 0, true);
        view.setUint16(2, 1, true);
        view.setUint16(4, count, true);

        let dataOffset = headerSize;
        buffers.forEach((entry, idx) => {
            const dir = 6 + idx * 16;
            const dimByte = entry.size >= 256 ? 0 : entry.size;
            out[dir] = dimByte;
            out[dir + 1] = dimByte;
            out[dir + 2] = 0;
            out[dir + 3] = 0;
            view.setUint16(dir + 4, 1, true);
            view.setUint16(dir + 6, 32, true);
            view.setUint32(dir + 8, entry.bytes.length, true);
            view.setUint32(dir + 12, dataOffset, true);

            out.set(entry.bytes, dataOffset);
            dataOffset += entry.bytes.length;
        });

        return new Blob([out], { type: "image/x-icon" });
    }

    async function updatePreviews() {
        if (!currentImg) return;
        clearPreviewUrls();

        const [b16, b32, b180, b512] = await Promise.all([
            renderIconBlob(currentImg, 16),
            renderIconBlob(currentImg, 32),
            renderIconBlob(currentImg, 180),
            renderIconBlob(currentImg, 512)
        ]);

        const map = [
            [prev16, b16],
            [prev32, b32],
            [prev180, b180],
            [prev512, b512]
        ];
        map.forEach(([imgEl, blob]) => {
            const url = URL.createObjectURL(blob);
            previewUrls.push(url);
            imgEl.src = url;
        });
    }

    async function downloadZipPackage() {
        if (!currentImg) return;
        if (!window.JSZip) {
            showError("No se pudo cargar JSZip. Recarga la página e inténtalo de nuevo.");
            return;
        }

        showError("");
        downloadZipBtn.disabled = true;
        const defaultBtnHtml = downloadZipBtn.innerHTML;
        downloadZipBtn.innerHTML = '<span class="spinner-border spinner-border-sm me-2" aria-hidden="true"></span>Empaquetando...';

        try {
            const zip = new window.JSZip();
            const generatedPngs = await Promise.all(
                PNG_OUTPUTS.map(async (item) => ({
                    name: item.name,
                    size: item.size,
                    blob: await renderIconBlob(currentImg, item.size)
                }))
            );

            generatedPngs.forEach((item) => zip.file(item.name, item.blob));

            const icoPngs = await Promise.all(
                ICO_SIZES.map(async (size) => {
                    const existing = generatedPngs.find((p) => p.size === size);
                    return {
                        size,
                        blob: existing ? existing.blob : await renderIconBlob(currentImg, size)
                    };
                })
            );
            const icoBlob = await buildMultiSizeIco(icoPngs);
            zip.file("favicon.ico", icoBlob);

            const manifest = {
                name: "Mi Sitio Web",
                short_name: "MiApp",
                icons: [
                    { src: "/android-chrome-192x192.png", sizes: "192x192", type: "image/png" },
                    { src: "/android-chrome-512x512.png", sizes: "512x512", type: "image/png" }
                ],
                theme_color: bgModeSelect.value === "solid" ? (bgColorInput.value || "#ffffff") : "#ffffff",
                background_color: bgModeSelect.value === "solid" ? (bgColorInput.value || "#ffffff") : "#ffffff",
                display: "standalone"
            };
            zip.file("site.webmanifest", JSON.stringify(manifest, null, 2));

            const zipBlob = await zip.generateAsync({ type: "blob" });
            const url = URL.createObjectURL(zipBlob);
            const link = document.createElement("a");
            link.href = url;
            link.download = "amazeme-favicons.zip";
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 4000);
        } catch (err) {
            showError(err?.message || "No se pudo generar el paquete .zip.");
        } finally {
            downloadZipBtn.innerHTML = defaultBtnHtml;
            downloadZipBtn.disabled = false;
        }
    }

    async function handleFile(file) {
        showError("");
        if (!file || !file.type.startsWith("image/")) {
            showError("Selecciona una imagen válida en formato PNG, SVG, JPG o WebP.");
            return;
        }

        try {
            const img = await loadImage(file);
            currentImg = img;
            sourceMetaEl.textContent = `${img.naturalWidth} × ${img.naturalHeight} px`;
            htmlCodeArea.value = HTML_SNIPPET;

            dropZone.classList.add("d-none");
            controlsWrap.classList.remove("d-none");
            downloadZipBtn.disabled = false;

            await updatePreviews();
        } catch (err) {
            showError(err?.message || "No se pudo leer la imagen.");
        }
    }

    function resetTool() {
        currentImg = null;
        clearPreviewUrls();
        fileInput.value = "";
        [prev16, prev32, prev180, prev512].forEach((el) => el.removeAttribute("src"));
        downloadZipBtn.disabled = true;
        controlsWrap.classList.add("d-none");
        dropZone.classList.remove("d-none");
        showError("");
    }

    dropZone.addEventListener("click", () => fileInput.click());
    dropZone.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            fileInput.click();
        }
    });
    dropZone.addEventListener("dragover", (e) => {
        e.preventDefault();
        dropZone.classList.add("drag-over");
    });
    dropZone.addEventListener("dragleave", () => dropZone.classList.remove("drag-over"));
    dropZone.addEventListener("drop", (e) => {
        e.preventDefault();
        dropZone.classList.remove("drag-over");
        const file = e.dataTransfer?.files?.[0];
        if (file) handleFile(file);
    });
    fileInput.addEventListener("change", () => {
        const file = fileInput.files?.[0];
        if (file) handleFile(file);
        fileInput.value = "";
    });

    fitSelect.addEventListener("change", updatePreviews);
    radiusSelect.addEventListener("change", updatePreviews);
    paddingRange.addEventListener("input", () => {
        paddingVal.textContent = `${paddingRange.value}%`;
        updatePreviews();
    });
    bgModeSelect.addEventListener("change", () => {
        bgColorInput.classList.toggle("d-none", bgModeSelect.value !== "solid");
        updatePreviews();
    });
    bgColorInput.addEventListener("input", updatePreviews);

    if (copyHtmlBtn) {
        const defaultHtml = copyHtmlBtn.innerHTML;
        copyHtmlBtn.addEventListener("click", () => {
            if (htmlCodeArea.value && window.AmazeMeUI) {
                window.AmazeMeUI.copyText(htmlCodeArea.value, copyHtmlBtn, defaultHtml);
            }
        });
    }

    downloadZipBtn.addEventListener("click", downloadZipPackage);
    resetBtn.addEventListener("click", resetTool);
})();

