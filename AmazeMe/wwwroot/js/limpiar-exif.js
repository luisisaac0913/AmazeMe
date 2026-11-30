(() => {
    "use strict";

    const dropZone = document.getElementById("exif-drop-zone");
    const fileInput = document.getElementById("exif-file-input");
    const errorBox = document.getElementById("exif-error");
    const controlsWrap = document.getElementById("exif-controls");
    const dimensionsEl = document.getElementById("exif-dimensions");
    const previewImg = document.getElementById("exif-preview");
    const origSizeEl = document.getElementById("exif-orig-size");
    const cleanSizeEl = document.getElementById("exif-clean-size");
    const summaryEl = document.getElementById("exif-summary");
    const listEl = document.getElementById("exif-list");
    const formatSelect = document.getElementById("exif-format");
    const qualityWrap = document.getElementById("exif-quality-wrap");
    const qualityRange = document.getElementById("exif-quality");
    const qualityVal = document.getElementById("exif-quality-val");
    const downloadBtn = document.getElementById("exif-download-btn");
    const resetBtn = document.getElementById("exif-reset-btn");

    if (!dropZone || !fileInput) return;

    let currentSourceCanvas = null;
    let currentBaseName = "imagen";
    let cleanBlob = null;
    let cleanUrl = null;

    function showError(msg) {
        errorBox.textContent = msg || "";
        errorBox.classList.toggle("d-none", !msg);
    }

    function formatBytes(bytes) {
        if (!bytes) return "0 B";
        const k = 1024;
        const sizes = ["B", "KB", "MB", "GB"];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return `${(bytes / Math.pow(k, i)).toFixed(i === 0 ? 0 : 1)} ${sizes[i]}`;
    }

    function readAscii(view, offset, maxLen) {
        let str = "";
        const limit = Math.min(view.byteLength, offset + maxLen);
        for (let i = offset; i < limit; i++) {
            const code = view.getUint8(i);
            if (code === 0) break;
            if (code >= 32 && code <= 126) str += String.fromCharCode(code);
        }
        return str.trim();
    }

    function parseIfdEntries(view, tiffStart, ifdOffset, le) {
        const entries = [];
        if (ifdOffset < 0 || tiffStart + ifdOffset + 2 > view.byteLength) return entries;
        const count = view.getUint16(tiffStart + ifdOffset, le);

        for (let i = 0; i < count; i++) {
            const entryPos = tiffStart + ifdOffset + 2 + i * 12;
            if (entryPos + 12 > view.byteLength) break;

            const tag = view.getUint16(entryPos, le);
            const type = view.getUint16(entryPos + 2, le);
            const numValues = view.getUint32(entryPos + 4, le);
            const typeSize = type === 1 || type === 2 ? 1 : (type === 3 ? 2 : (type === 4 ? 4 : (type === 5 ? 8 : 0)));
            const totalSize = typeSize * numValues;
            const valueOffset = totalSize <= 4
                ? entryPos + 8
                : tiffStart + view.getUint32(entryPos + 8, le);

            entries.push({ tag, type, numValues, valueOffset });
        }
        return entries;
    }

    function readTagString(view, entry) {
        if (entry.type !== 2 || entry.valueOffset < 0 || entry.valueOffset >= view.byteLength) return "";
        return readAscii(view, entry.valueOffset, Math.min(256, entry.numValues));
    }

    function readTagShort(view, entry, le) {
        if (entry.type !== 3 || entry.valueOffset + 2 > view.byteLength) return null;
        return view.getUint16(entry.valueOffset, le);
    }

    function readTagPointer(view, entry, le) {
        if (entry.type !== 4 || entry.valueOffset + 4 > view.byteLength) return null;
        return view.getUint32(entry.valueOffset, le);
    }

    function readGpsDms(view, entry, le) {
        if (entry.type !== 5 || entry.numValues < 3 || entry.valueOffset + 24 > view.byteLength) return null;
        const vals = [];
        for (let i = 0; i < 3; i++) {
            const num = view.getUint32(entry.valueOffset + i * 8, le);
            const den = view.getUint32(entry.valueOffset + i * 8 + 4, le);
            if (!den) return null;
            vals.push(num / den);
        }
        return vals[0] + vals[1] / 60 + vals[2] / 3600;
    }

    function parseTiffMetadata(view, tiffStart) {
        const items = [];
        if (tiffStart + 8 > view.byteLength) return items;

        const endian = view.getUint16(tiffStart, false);
        if (endian !== 0x4949 && endian !== 0x4d4d) return items;
        const le = endian === 0x4949;
        if (view.getUint16(tiffStart + 2, le) !== 42) return items;

        const ifd0Offset = view.getUint32(tiffStart + 4, le);
        const ifd0 = parseIfdEntries(view, tiffStart, ifd0Offset, le);

        let exifOffset = null;
        let gpsOffset = null;

        for (const e of ifd0) {
            if (e.tag === 0x010f) {
                const v = readTagString(view, e);
                if (v) items.push({ label: "Fabricante", value: v });
            } else if (e.tag === 0x0110) {
                const v = readTagString(view, e);
                if (v) items.push({ label: "Modelo de cámara", value: v });
            } else if (e.tag === 0x0131) {
                const v = readTagString(view, e);
                if (v) items.push({ label: "Software", value: v });
            } else if (e.tag === 0x0132) {
                const v = readTagString(view, e);
                if (v) items.push({ label: "Fecha de modificación", value: v });
            } else if (e.tag === 0x0112) {
                const ori = readTagShort(view, e, le);
                if (ori && ori > 1) items.push({ label: "Orientación EXIF", value: `Etiqueta ${ori}` });
            } else if (e.tag === 0x8769) {
                exifOffset = readTagPointer(view, e, le);
            } else if (e.tag === 0x8825) {
                gpsOffset = readTagPointer(view, e, le);
            }
        }

        if (exifOffset !== null) {
            const exifEntries = parseIfdEntries(view, tiffStart, exifOffset, le);
            for (const e of exifEntries) {
                if (e.tag === 0x9003) {
                    const v = readTagString(view, e);
                    if (v) items.push({ label: "Fecha de captura", value: v });
                } else if (e.tag === 0xa434) {
                    const v = readTagString(view, e);
                    if (v) items.push({ label: "Lente", value: v });
                }
            }
        }

        if (gpsOffset !== null) {
            const gpsEntries = parseIfdEntries(view, tiffStart, gpsOffset, le);
            let lat = null, latRef = "N", lon = null, lonRef = "E";
            for (const e of gpsEntries) {
                if (e.tag === 0x0001) latRef = readTagString(view, e) || "N";
                else if (e.tag === 0x0002) lat = readGpsDms(view, e, le);
                else if (e.tag === 0x0003) lonRef = readTagString(view, e) || "E";
                else if (e.tag === 0x0004) lon = readGpsDms(view, e, le);
            }
            if (lat !== null && lon !== null) {
                const signedLat = (latRef.startsWith("S") ? -lat : lat).toFixed(5);
                const signedLon = (lonRef.startsWith("W") ? -lon : lon).toFixed(5);
                items.unshift({ label: "Ubicación GPS", value: `${signedLat}, ${signedLon}`, sensitive: true });
            } else if (gpsEntries.length > 0) {
                items.unshift({ label: "Bloque GPS", value: "Presente en el archivo", sensitive: true });
            }
        }

        return items;
    }

    function inspectImageMetadata(buffer) {
        const view = new DataView(buffer);
        const found = [];

        if (view.byteLength >= 4 && view.getUint16(0, false) === 0xffd8) {
            let offset = 2;
            while (offset + 4 <= view.byteLength) {
                const marker = view.getUint16(offset, false);
                if (marker === 0xffda || marker === 0xffd9) break;
                if ((marker & 0xff00) !== 0xff00) break;

                const segLen = view.getUint16(offset + 2, false);
                if (segLen < 2 || offset + 2 + segLen > view.byteLength) break;

                if (marker === 0xffe1) {
                    const header = readAscii(view, offset + 4, 32);
                    if (header === "Exif") {
                        found.push(...parseTiffMetadata(view, offset + 10));
                    } else if (header.includes("adobe.com/xap")) {
                        found.push({ label: "Metadatos XMP", value: "Bloque XML detectado" });
                    }
                } else if (marker === 0xffed) {
                    found.push({ label: "IPTC / Photoshop", value: "Bloque presente" });
                } else if (marker === 0xfffe) {
                    const comment = readAscii(view, offset + 4, Math.min(120, segLen - 2));
                    if (comment) found.push({ label: "Comentario JPEG", value: comment });
                }

                offset += 2 + segLen;
            }
        } else if (view.byteLength >= 8 && view.getUint32(0, false) === 0x89504e47) {
            let offset = 8;
            while (offset + 12 <= view.byteLength) {
                const len = view.getUint32(offset, false);
                const type = readAscii(view, offset + 4, 4);
                if (type === "eXIf" && offset + 8 + len <= view.byteLength) {
                    found.push(...parseTiffMetadata(view, offset + 8));
                } else if (type === "tEXt" || type === "iTXt" || type === "zTXt") {
                    found.push({ label: `Texto PNG (${type})`, value: "Bloque de texto presente" });
                }
                if (type === "IEND") break;
                offset += 12 + len;
            }
        } else if (view.byteLength >= 12 && readAscii(view, 0, 4) === "RIFF" && readAscii(view, 8, 4) === "WEBP") {
            let offset = 12;
            while (offset + 8 <= view.byteLength) {
                const fourcc = readAscii(view, offset, 4);
                const size = view.getUint32(offset + 4, true);
                if (fourcc === "EXIF" && offset + 8 + size <= view.byteLength) {
                    const sig = readAscii(view, offset + 8, 6);
                    found.push(...parseTiffMetadata(view, sig === "Exif" ? offset + 14 : offset + 8));
                } else if (fourcc === "XMP") {
                    found.push({ label: "Metadatos XMP", value: "Bloque presente en WebP" });
                }
                offset += 8 + size + (size % 2);
            }
        }

        // Evita duplicados exactos por etiqueta+valor
        const unique = [];
        const seen = new Set();
        for (const item of found) {
            const key = `${item.label}:${item.value}`;
            if (!seen.has(key)) {
                seen.add(key);
                unique.push(item);
            }
        }
        return unique;
    }

    function renderMetadataList(items) {
        listEl.innerHTML = "";
        if (!items.length) {
            summaryEl.textContent = "Sin metadatos visibles";
            const p = document.createElement("p");
            p.className = "text-secondary mb-0";
            p.textContent = "No se detectaron etiquetas EXIF, GPS ni bloques XMP legibles. Aun así, se re-renderizará una copia limpia sin cabeceras extra.";
            listEl.appendChild(p);
            return;
        }

        const hasGps = items.some((it) => it.sensitive);
        summaryEl.textContent = `${items.length} ${items.length === 1 ? "dato detectado" : "datos detectados"}${hasGps ? " (incluye GPS)" : ""}`;

        const dl = document.createElement("dl");
        dl.className = "row mb-0 gy-1";
        for (const item of items) {
            const dt = document.createElement("dt");
            dt.className = `col-sm-5 fw-semibold ${item.sensitive ? "text-danger" : "text-secondary"}`;
            dt.textContent = item.label;

            const dd = document.createElement("dd");
            dd.className = `col-sm-7 mb-0 text-break ${item.sensitive ? "text-danger fw-medium" : ""}`;
            dd.textContent = item.value;

            dl.appendChild(dt);
            dl.appendChild(dd);
        }
        listEl.appendChild(dl);
    }

    async function decodeOrientedCanvas(file) {
        if (window.createImageBitmap) {
            try {
                const bitmap = await window.createImageBitmap(file, { imageOrientation: "from-image" });
                const canvas = document.createElement("canvas");
                canvas.width = bitmap.width;
                canvas.height = bitmap.height;
                const ctx = canvas.getContext("2d");
                ctx.drawImage(bitmap, 0, 0);
                bitmap.close?.();
                return canvas;
            } catch {
                // Fallback a <img> estándar si el navegador no soporta imageOrientation
            }
        }

        return new Promise((resolve, reject) => {
            const tempUrl = URL.createObjectURL(file);
            const img = new Image();
            img.onload = () => {
                const canvas = document.createElement("canvas");
                canvas.width = img.naturalWidth;
                canvas.height = img.naturalHeight;
                const ctx = canvas.getContext("2d");
                ctx.drawImage(img, 0, 0);
                URL.revokeObjectURL(tempUrl);
                resolve(canvas);
            };
            img.onerror = () => {
                URL.revokeObjectURL(tempUrl);
                reject(new Error("No se pudo decodificar la imagen."));
            };
            img.src = tempUrl;
        });
    }

    function renderCleanOutput() {
        if (!currentSourceCanvas) return;
        downloadBtn.disabled = true;

        const mimeType = formatSelect.value;
        const quality = (parseInt(qualityRange.value, 10) || 92) / 100;
        const isLossy = mimeType === "image/jpeg" || mimeType === "image/webp";
        qualityWrap.classList.toggle("d-none", !isLossy);

        // Si exporta a JPG y tenía canal alfa, rellena fondo blanco antes de codificar
        let exportCanvas = currentSourceCanvas;
        if (mimeType === "image/jpeg") {
            exportCanvas = document.createElement("canvas");
            exportCanvas.width = currentSourceCanvas.width;
            exportCanvas.height = currentSourceCanvas.height;
            const ctx = exportCanvas.getContext("2d");
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, exportCanvas.width, exportCanvas.height);
            ctx.drawImage(currentSourceCanvas, 0, 0);
        }

        exportCanvas.toBlob((blob) => {
            if (!blob) {
                showError("No se pudo generar la imagen limpia en este formato.");
                return;
            }
            cleanBlob = blob;
            if (cleanUrl) URL.revokeObjectURL(cleanUrl);
            cleanUrl = URL.createObjectURL(blob);
            previewImg.src = cleanUrl;
            cleanSizeEl.textContent = `Limpia: ${formatBytes(blob.size)}`;
            downloadBtn.disabled = false;
        }, mimeType, isLossy ? quality : undefined);
    }

    async function handleFile(file) {
        showError("");
        if (!file || !file.type.startsWith("image/")) {
            showError("Selecciona una fotografía válida en formato JPG, PNG o WebP.");
            return;
        }

        currentBaseName = file.name.replace(/\.[^/.]+$/, "") || "imagen";
        origSizeEl.textContent = `Original: ${formatBytes(file.size)}`;

        if (file.type === "image/png" || file.type === "image/webp" || file.type === "image/jpeg") {
            formatSelect.value = file.type;
        } else {
            formatSelect.value = "image/jpeg";
        }

        try {
            const [buffer, canvas] = await Promise.all([
                file.arrayBuffer(),
                decodeOrientedCanvas(file)
            ]);

            currentSourceCanvas = canvas;
            dimensionsEl.textContent = `${canvas.width} × ${canvas.height} px`;

            const detected = inspectImageMetadata(buffer);
            renderMetadataList(detected);

            dropZone.classList.add("d-none");
            controlsWrap.classList.remove("d-none");
            renderCleanOutput();
        } catch (err) {
            showError(err?.message || "No se pudo procesar la imagen.");
        }
    }

    function resetTool() {
        currentSourceCanvas = null;
        cleanBlob = null;
        if (cleanUrl) {
            URL.revokeObjectURL(cleanUrl);
            cleanUrl = null;
        }
        fileInput.value = "";
        previewImg.removeAttribute("src");
        listEl.innerHTML = "";
        summaryEl.textContent = "—";
        origSizeEl.textContent = "Original: —";
        cleanSizeEl.textContent = "Limpia: —";
        downloadBtn.disabled = true;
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

    formatSelect.addEventListener("change", renderCleanOutput);
    qualityRange.addEventListener("input", () => {
        qualityVal.textContent = `${qualityRange.value}%`;
        renderCleanOutput();
    });

    downloadBtn.addEventListener("click", () => {
        if (!cleanBlob) return;
        const mime = formatSelect.value;
        const ext = mime === "image/png" ? "png" : (mime === "image/webp" ? "webp" : "jpg");
        const url = URL.createObjectURL(cleanBlob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `${currentBaseName}-sin-exif-amazeme.${ext}`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
    });

    resetBtn.addEventListener("click", resetTool);
})();

