(() => {
    "use strict";

    const mdInput = document.getElementById("md-input");
    const mdPreview = document.getElementById("md-preview");
    const mdStats = document.getElementById("md-stats");
    const mdError = document.getElementById("md-error");
    const uploadBtn = document.getElementById("md-upload-btn");
    const fileInput = document.getElementById("md-file-input");
    const sampleBtn = document.getElementById("md-sample-btn");
    const clearBtn = document.getElementById("md-clear-btn");
    const downloadPdfBtn = document.getElementById("md-download-pdf-btn");
    const copyTextBtn = document.getElementById("md-copy-text-btn");
    const copyHtmlBtn = document.getElementById("md-copy-html-btn");
    const downloadHtmlBtn = document.getElementById("md-download-html-btn");

    if (!mdInput || !mdPreview) return;

    const SAMPLE_MARKDOWN = [
        "# Resumen de Proyecto",
        "",
        "Este documento convierte notas en **Markdown** a **HTML limpio**, **texto plano** o un **PDF estructurado**.",
        "",
        "## Puntos clave",
        "",
        "- [x] Procesamiento directo en el navegador",
        "- [x] Compatible con tablas, ==resaltados==, tachado ~~viejo~~ y listas",
        "- [ ] Exportación sin símbolos `#` ni `**`",
        "",
        "> Consejo: pega aquí cualquier respuesta generada por IA para limpiarla en un clic.",
        "",
        "| Formato | Uso recomendado |",
        "| --- | --- |",
        "| PDF | Informes y apuntes imprimibles |",
        "| HTML | Publicación web y blogs |",
        "| Texto plano | Correos, Word o mensajería |",
        "",
        "```js",
        "function saludar(nombre) {",
        '    return "Hola, " + nombre;',
        "}",
        "```"
    ].join("\n");

    let sanitizedHtml = "";

    function showError(msg) {
        mdError.textContent = msg || "";
        mdError.classList.toggle("d-none", !msg);
    }

    function preprocessMarkdown(raw) {
        if (!raw) return "";
        let text = raw.replace(/\r\n?/g, "\n");

        const codePlaceholders = [];
        text = text.replace(/(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]+`)/g, (match) => {
            const id = `@@CODE_BLOCK_${codePlaceholders.length}@@`;
            codePlaceholders.push(match);
            return id;
        });

        text = text.replace(/^(#{1,6})([^\s#])/gm, "$1 $2");
        text = text.replace(/\*\*\s+([^*\n]+?)\s+\*\*/g, "**$1**");
        text = text.replace(/__\s+([^_\n]+?)\s+__/g, "__$1__");
        text = text.replace(/==([^=\n]+)==/g, "<mark>$1</mark>");
        text = text.replace(/\^([^\s^\n]+)\^/g, "<sup>$1</sup>");
        text = text.replace(/(?<!~)~([^\s~\n]+)~(?!~)/g, "<sub>$1</sub>");
        text = text.replace(/([^\n])\n(\s*(?:[-*+]|\d+\.)\s+)/g, "$1\n\n$2");
        text = text.replace(/([^\n|])\n(\|[^\n]+\|\n\|[\s:-]+\|)/g, "$1\n\n$2");
        text = text.replace(/\$\$([\s\S]+?)\$\$/g, (_, expr) => `\n\`\`\`math\n${expr.trim()}\n\`\`\`\n`);
        text = text.replace(/(?<!\\)\$([^$\n]+?)\$/g, "`$1`");

        text = text.replace(/@@CODE_BLOCK_(\d+)@@/g, (_, idx) => codePlaceholders[Number(idx)]);

        return text;
    }

    function decodeBasicEntities(str) {
        return (str || "")
            .replace(/&amp;/g, "&")
            .replace(/&lt;/g, "<")
            .replace(/&gt;/g, ">")
            .replace(/&quot;/g, '"')
            .replace(/&#39;/g, "'")
            .replace(/<\/?(?:mark|sup|sub|u|ins|del|br)\s*\/?>/gi, "");
    }

    function normalizePdfText(str) {
        return decodeBasicEntities(str)
            .replace(/[\u2018\u2019]/g, "'")
            .replace(/[\u201C\u201D]/g, '"')
            .replace(/[\u2013\u2014]/g, "-")
            .replace(/\u2022/g, "-")
            .replace(/\u2192/g, "->")
            .replace(/\u2190/g, "<-")
            .replace(/\u2194/g, "<->")
            .replace(/\u2026/g, "...")
            .replace(/[\u2705\u2714\u2611]/g, "[x]")
            .replace(/[\u274C\u2716\u2610]/g, "[ ]")
            .replace(/[\u26A0]/g, "[!]")
            .replace(/[\u200B-\u200D\uFEFF]/g, "")
            .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, "");
    }

    function tokensToInlineText(tokens) {
        if (!tokens || !tokens.length) return "";
        return tokens
            .map((tok) => {
                if (tok.type === "text" || tok.type === "codespan" || tok.type === "escape") {
                    return decodeBasicEntities(tok.text || tok.raw || "");
                }
                if (tok.type === "html") {
                    return decodeBasicEntities(tok.text || tok.raw || "");
                }
                if (tok.type === "link" || tok.type === "strong" || tok.type === "em" || tok.type === "del") {
                    return tokensToInlineText(tok.tokens) || decodeBasicEntities(tok.text || "");
                }
                if (tok.type === "image") return tok.text || "";
                if (tok.type === "br") return "\n";
                return tok.tokens ? tokensToInlineText(tok.tokens) : decodeBasicEntities(tok.text || "");
            })
            .join("");
    }

    function renderBlocksToPlainText(tokens, indent = "") {
        const lines = [];
        for (const tok of tokens) {
            if (tok.type === "space") continue;
            if (tok.type === "heading") {
                lines.push(tokensToInlineText(tok.tokens) || tok.text);
                lines.push("");
            } else if (tok.type === "paragraph") {
                lines.push(indent + (tokensToInlineText(tok.tokens) || tok.text));
                lines.push("");
            } else if (tok.type === "blockquote") {
                lines.push(renderBlocksToPlainText(tok.tokens || [], `${indent}  `).trimEnd()); lines.push("");
            } else if (tok.type === "code") { lines.push(tok.text); lines.push(""); } else if (tok.type === "hr") { lines.push("---"); lines.push(""); } else if (tok.type === "list") {
                tok.items.forEach((item, idx) => {
                    let bullet = tok.ordered ? `${(tok.start || 1) + idx}. ` : "- ";
                    if (item.task) {
                        bullet = item.checked ? "[x] " : "[ ] ";
                    }
                    const itemText = renderBlocksToPlainText(item.tokens || [], `${indent}  `).trim(); lines.push(`${indent}${bullet}${itemText}`);
                });
                lines.push("");
            } else if (tok.type === "table") {
                const headerRow = tok.header.map((cell) => tokensToInlineText(cell.tokens) || cell.text).join(" | ");
                lines.push(headerRow);
                tok.rows.forEach((row) => {
                    lines.push(row.map((cell) => tokensToInlineText(cell.tokens) || cell.text).join(" | "));
                });
                lines.push("");
            } else if (tok.text) {
                lines.push(decodeBasicEntities(tok.text));
                lines.push("");
            }
        }
        return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
    }

    function convertToPlainText(markdown) {
        if (!markdown.trim()) return "";
        const prepared = preprocessMarkdown(markdown);
        if (!window.marked?.lexer) {
            return prepared.replace(/[#>*_`~]/g, "").trim();
        }
        const tokens = window.marked.lexer(prepared, { gfm: true, breaks: true });
        return renderBlocksToPlainText(tokens);
    }

    function updatePreview() {
        showError("");
        const raw = mdInput.value || "";
        const words = raw.trim() ? raw.trim().split(/\s+/).length : 0;
        mdStats.textContent = `${words} palabras · ${raw.length} caracteres`;

        if (!raw.trim()) {
            sanitizedHtml = "";
            mdPreview.innerHTML = '<p class="text-secondary small mb-0">La vista previa aparecerá aquí conforme escribas o pegues Markdown.</p>';
            return;
        }

        if (!window.marked || !window.DOMPurify) {
            mdPreview.textContent = raw;
            return;
        }

        const prepared = preprocessMarkdown(raw);
        window.marked.setOptions({ gfm: true, breaks: true, pedantic: false });
        const html = window.marked.parse(prepared);

        sanitizedHtml = window.DOMPurify.sanitize(html, {
            ADD_TAGS: ["mark", "sup", "sub", "input"],
            ADD_ATTR: ["type", "checked", "disabled"]
        });
        mdPreview.innerHTML = sanitizedHtml;

        mdPreview.querySelectorAll("table").forEach((tbl) => {
            tbl.classList.add("table", "table-bordered", "table-sm", "align-middle", "my-3");
        });
        mdPreview.querySelectorAll('input[type="checkbox"]').forEach((chk) => {
            chk.classList.add("form-check-input", "me-2");
        });
    }

    function buildStandaloneHtmlDocument(innerHtml) {
        return [
            "<!DOCTYPE html>",
            '<html lang="es">',
            "<head>",
            '<meta charset="UTF-8">',
            '<meta name="viewport" content="width=device-width, initial-scale=1.0">',
            "<title>Documento exportado — AmazeMe</title>",
            "<style>",
            "body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;line-height:1.6;max-width:820px;margin:2rem auto;padding:0 1.25rem;color:#1f2937;}",
            "h1,h2,h3{margin-top:1.5rem;margin-bottom:.6rem;color:#111827;}",
            "pre{background:#f3f4f6;padding:1rem;border-radius:6px;overflow-x:auto;}",
            "code{background:#f3f4f6;padding:.15rem .35rem;border-radius:4px;font-size:.9em;}",
            "pre code{background:none;padding:0;}",
            "mark{background:#fef08a;padding:.1rem .25rem;border-radius:3px;}",
            "blockquote{border-left:4px solid #16a34a;margin:1rem 0;padding:.25rem 1rem;color:#4b5563;}",
            "table{border-collapse:collapse;width:100%;margin:1rem 0;}",
            "th,td{border:1px solid #d1d5db;padding:.5rem .75rem;text-align:left;}",
            "th{background:#f9fafb;}",
            "</style>",
            "</head>",
            "<body>",
            innerHtml,
            "</body>",
            "</html>"
        ].join("\n");
    }

    function exportCleanPdf() {
        const raw = mdInput.value || "";
        if (!raw.trim()) {
            showError("Escribe o pega contenido Markdown antes de exportar a PDF.");
            return;
        }
        if (!window.jspdf?.jsPDF || !window.marked?.lexer) {
            showError("No se pudo cargar el generador PDF. Recarga la página e inténtalo de nuevo.");
            return;
        }

        showError("");
        const { jsPDF } = window.jspdf;
        const doc = new jsPDF({ orientation: "p", unit: "mm", format: "a4" });
        const pageW = doc.internal.pageSize.getWidth();
        const pageH = doc.internal.pageSize.getHeight();
        const margin = 18;
        const contentW = pageW - margin * 2;
        let y = margin;

        const ensureSpace = (neededMm) => {
            if (y + neededMm > pageH - margin) {
                doc.addPage();
                y = margin;
            }
        };

        const drawWrappedBlock = (text, opts = {}) => {
            const {
                font = "helvetica",
                style = "normal",
                size = 10.5,
                lineHeight = 5.4,
                x = margin,
                maxWidth = contentW,
                color = [31, 41, 55],
                spaceAfter = 3
            } = opts;

            const safe = normalizePdfText(text);
            if (!safe.trim()) return;

            doc.setFont(font, style);
            doc.setFontSize(size);
            doc.setTextColor(color[0], color[1], color[2]);

            const lines = doc.splitTextToSize(safe, maxWidth);
            for (const line of lines) {
                ensureSpace(lineHeight);
                doc.text(line, x, y);
                y += lineHeight;
            }
            y += spaceAfter;
        };

        const renderTokensToPdf = (tokens, listIndent = 0) => {
            for (const tok of tokens) {
                if (tok.type === "space") continue;

                if (tok.type === "heading") {
                    const sizes = { 1: 18, 2: 14.5, 3: 12.5, 4: 11, 5: 10.5, 6: 10 };
                    const pt = sizes[tok.depth] || 11;
                    const lh = pt * 0.45;
                    ensureSpace(lh + 6);
                    y += tok.depth === 1 ? 1 : 3;
                    const headingText = tokensToInlineText(tok.tokens) || tok.text;
                    drawWrappedBlock(headingText, {
                        style: "bold",
                        size: pt,
                        lineHeight: lh,
                        color: [17, 24, 39],
                        spaceAfter: tok.depth <= 2 ? 2.5 : 2
                    });
                    if (tok.depth === 1) {
                        doc.setDrawColor(220, 226, 232);
                        doc.setLineWidth(0.3);
                        doc.line(margin, y - 1, pageW - margin, y - 1);
                        y += 3;
                    }
                } else if (tok.type === "paragraph") {
                    const pText = tokensToInlineText(tok.tokens) || tok.text;
                    drawWrappedBlock(pText, { x: margin + listIndent, maxWidth: contentW - listIndent });
                } else if (tok.type === "blockquote") {
                    const qText = renderBlocksToPlainText(tok.tokens || []);
                    const safe = normalizePdfText(qText);
                    doc.setFont("helvetica", "italic");
                    doc.setFontSize(10.5);
                    const lines = doc.splitTextToSize(safe, contentW - 8);
                    const boxH = lines.length * 5.2 + 2;
                    ensureSpace(boxH + 2);
                    doc.setDrawColor(22, 163, 74);
                    doc.setLineWidth(1);
                    doc.line(margin + 1, y - 3.5, margin + 1, y - 3.5 + boxH);
                    doc.setTextColor(75, 85, 99);
                    for (const line of lines) {
                        doc.text(line, margin + 5, y);
                        y += 5.2;
                    }
                    y += 3;
                } else if (tok.type === "code") {
                    const codeLines = normalizePdfText(tok.text).split("\n");
                    doc.setFont("courier", "normal");
                    doc.setFontSize(9);
                    const wrapped = [];
                    codeLines.forEach((ln) => {
                        const split = doc.splitTextToSize(ln || " ", contentW - 8);
                        wrapped.push(...split);
                    });

                    const padY = 3;
                    const lineH = 4.4;
                    let idx = 0;
                    while (idx < wrapped.length) {
                        const availLines = Math.max(1, Math.floor((pageH - margin - y - padY * 2) / lineH));
                        const take = Math.min(availLines, wrapped.length - idx);
                        if (take <= 0) {
                            doc.addPage();
                            y = margin;
                            continue;
                        }
                        const boxH = take * lineH + padY * 2;
                        doc.setFillColor(243, 244, 246);
                        doc.roundedRect(margin, y - 3.5, contentW, boxH, 1.5, 1.5, "F");
                        doc.setTextColor(31, 41, 55);
                        for (let j = 0; j < take; j++) {
                            doc.text(wrapped[idx + j], margin + 4, y + padY - 1.5 + j * lineH);
                        }
                        y += boxH + 1;
                        idx += take;
                        if (idx < wrapped.length) {
                            doc.addPage();
                            y = margin;
                        }
                    }
                    y += 2;
                } else if (tok.type === "list") {
                    tok.items.forEach((item, idx) => {
                        let prefix = tok.ordered ? `${(tok.start || 1) + idx}. ` : "- ";
                        if (item.task) {
                            prefix = item.checked ? "[x] " : "[ ] ";
                        }
                        const itemX = margin + listIndent;
                        const textX = itemX + (item.task ? 7 : 5);
                        const subTokens = item.tokens || [];
                        const firstText = subTokens[0]?.type === "text" || subTokens[0]?.type === "paragraph"
                            ? (tokensToInlineText(subTokens[0].tokens) || subTokens[0].text)
                            : "";

                        if (firstText) {
                            const safe = normalizePdfText(firstText);
                            doc.setFont("helvetica", "normal");
                            doc.setFontSize(10.5);
                            doc.setTextColor(31, 41, 55);
                            const lines = doc.splitTextToSize(safe, contentW - listIndent - (item.task ? 7 : 5));
                            ensureSpace(5.4);
                            doc.text(prefix, itemX, y);
                            for (const ln of lines) {
                                ensureSpace(5.4);
                                doc.text(ln, textX, y);
                                y += 5.4;
                            }
                        }

                        const rest = subTokens.slice(firstText ? 1 : 0);
                        if (rest.length) {
                            renderTokensToPdf(rest, listIndent + 6);
                        }
                    });
                    y += 2;
                } else if (tok.type === "table") {
                    const colCount = Math.max(1, tok.header.length);
                    const colW = contentW / colCount;
                    const drawRow = (cells, isHeader) => {
                        doc.setFont("helvetica", isHeader ? "bold" : "normal");
                        doc.setFontSize(9.5);
                        const cellLines = cells.map((c) => {
                            const txt = normalizePdfText(tokensToInlineText(c.tokens) || c.text || "");
                            return doc.splitTextToSize(txt || " ", colW - 4);
                        });
                        const maxLines = Math.max(1, ...cellLines.map((l) => l.length));
                        const rowH = maxLines * 4.5 + 3.5;
                        ensureSpace(rowH);

                        if (isHeader) {
                            doc.setFillColor(243, 244, 246);
                            doc.rect(margin, y - 3.5, contentW, rowH, "F");
                        }

                        doc.setDrawColor(209, 213, 219);
                        doc.setLineWidth(0.25);
                        for (let c = 0; c < colCount; c++) {
                            const cx = margin + c * colW;
                            doc.rect(cx, y - 3.5, colW, rowH);
                            doc.setTextColor(31, 41, 55);
                            cellLines[c].forEach((ln, li) => {
                                doc.text(ln, cx + 2, y + li * 4.5);
                            });
                        }
                        y += rowH;
                    };

                    drawRow(tok.header, true);
                    tok.rows.forEach((r) => drawRow(r, false));
                    y += 3;
                } else if (tok.type === "hr") {
                    ensureSpace(6);
                    doc.setDrawColor(209, 213, 219);
                    doc.setLineWidth(0.4);
                    doc.line(margin, y, pageW - margin, y);
                    y += 5;
                }
            }
        };

        const prepared = preprocessMarkdown(raw);
        const tokens = window.marked.lexer(prepared, { gfm: true, breaks: true });
        renderTokensToPdf(tokens);
        doc.save("documento-amazeme.pdf");
    }

    mdInput.addEventListener("input", updatePreview);

    uploadBtn?.addEventListener("click", () => fileInput?.click());
    fileInput?.addEventListener("change", async () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        try {
            mdInput.value = await file.text();
            updatePreview();
        } catch {
            showError("No se pudo leer el archivo seleccionado.");
        }
        fileInput.value = "";
    });

    sampleBtn?.addEventListener("click", () => {
        mdInput.value = SAMPLE_MARKDOWN;
        updatePreview();
    });

    clearBtn?.addEventListener("click", () => {
        mdInput.value = "";
        updatePreview();
    });

    if (copyTextBtn) {
        const defaultHtml = copyTextBtn.innerHTML;
        copyTextBtn.addEventListener("click", () => {
            const plain = convertToPlainText(mdInput.value || "");
            if (plain && window.AmazeMeUI) {
                window.AmazeMeUI.copyText(plain, copyTextBtn, defaultHtml);
            }
        });
    }

    if (copyHtmlBtn) {
        const defaultHtml = copyHtmlBtn.innerHTML;
        copyHtmlBtn.addEventListener("click", () => {
            if (sanitizedHtml && window.AmazeMeUI) {
                window.AmazeMeUI.copyText(sanitizedHtml, copyHtmlBtn, defaultHtml);
            }
        });
    }

    downloadHtmlBtn?.addEventListener("click", () => {
        if (!sanitizedHtml) {
            showError("Escribe o pega contenido Markdown antes de descargar el HTML.");
            return;
        }
        const docHtml = buildStandaloneHtmlDocument(sanitizedHtml);
        const blob = new Blob([docHtml], { type: "text/html;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = "documento-amazeme.html";
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
    });

    downloadPdfBtn?.addEventListener("click", exportCleanPdf);

    mdInput.value = SAMPLE_MARKDOWN;
    updatePreview();
})();