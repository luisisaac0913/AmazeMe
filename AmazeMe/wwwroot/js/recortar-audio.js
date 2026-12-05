(() => {
    "use strict";

    const dropZone = document.getElementById("audio-drop-zone");
    const fileInput = document.getElementById("audio-file-input");
    const errorBox = document.getElementById("audio-error");
    const controlsWrap = document.getElementById("audio-controls");
    const fileNameEl = document.getElementById("audio-file-name");
    const metaEl = document.getElementById("audio-meta");
    const resetBtn = document.getElementById("audio-reset-btn");
    const waveformCanvas = document.getElementById("audio-waveform");
    const selectionDurationEl = document.getElementById("audio-selection-duration");
    const startLabelEl = document.getElementById("audio-start-label");
    const endLabelEl = document.getElementById("audio-end-label");
    const startInput = document.getElementById("audio-start-input");
    const endInput = document.getElementById("audio-end-input");
    const startRange = document.getElementById("audio-start-range");
    const endRange = document.getElementById("audio-end-range");
    const formatSelect = document.getElementById("audio-format");
    const sampleRateSelect = document.getElementById("audio-sample-rate");
    const qualityWrap = document.getElementById("audio-quality-wrap");
    const bitrateSelect = document.getElementById("audio-bitrate");
    const playBtn = document.getElementById("audio-play-btn");
    const statusEl = document.getElementById("audio-status");
    const exportBtn = document.getElementById("audio-export-btn");
    const exportStatsEl = document.getElementById("audio-export-stats");

    if (!dropZone || !fileInput || !waveformCanvas) return;

    const WASM_URLS = {
        "audio/mpeg": "https://cdn.jsdelivr.net/npm/wasm-media-encoders@0.7.0/wasm/mp3.wasm",
        "audio/ogg": "https://cdn.jsdelivr.net/npm/wasm-media-encoders@0.7.0/wasm/ogg.wasm"
    };
    const MIN_CLIP_SECONDS = 0.05;
    const encoderCache = {};

    let audioCtx = null;
    let currentBuffer = null;
    let currentBaseName = "audio";
    let peaks = [];
    let startSec = 0;
    let endSec = 0;

    let activeSource = null;
    let playStartedAt = 0;
    let playOffsetStart = 0;
    let playDuration = 0;
    let playRafId = null;

    let isDragging = false;
    let dragAnchorSec = 0;
    let dragMoved = false;

    function showError(msg) {
        errorBox.textContent = msg || "";
        errorBox.classList.toggle("d-none", !msg);
    }

    function setStatus(msg) {
        statusEl.textContent = msg || "";
        statusEl.classList.toggle("d-none", !msg);
    }

    function formatBytes(bytes) {
        if (!bytes) return "0 B";
        const k = 1024;
        const sizes = ["B", "KB", "MB", "GB"];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return `${(bytes / Math.pow(k, i)).toFixed(i === 0 ? 0 : 1)} ${sizes[i]}`;
    }

    function formatTime(sec) {
        const s = Math.max(0, sec);
        const mins = Math.floor(s / 60);
        const rem = (s - mins * 60).toFixed(1).padStart(4, "0");
        return `${String(mins).padStart(2, "0")}:${rem}`;
    }

    function ensureAudioContext() {
        if (!audioCtx) {
            const Ctx = window.AudioContext || window.webkitAudioContext;
            if (!Ctx) throw new Error("Tu navegador no soporta Web Audio API.");
            audioCtx = new Ctx();
        }
        if (audioCtx.state === "suspended") {
            audioCtx.resume();
        }
        return audioCtx;
    }

    function computePeaks(buffer, binCount) {
        const ch0 = buffer.getChannelData(0);
        const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null;
        const step = Math.max(1, Math.floor(ch0.length / binCount));
        const out = new Float32Array(binCount);

        for (let i = 0; i < binCount; i++) {
            const from = i * step;
            const to = Math.min(ch0.length, from + step);
            let maxAmp = 0;
            const innerStep = Math.max(1, Math.floor((to - from) / 64));
            for (let j = from; j < to; j += innerStep) {
                const a0 = Math.abs(ch0[j]);
                const amp = ch1 ? Math.max(a0, Math.abs(ch1[j])) : a0;
                if (amp > maxAmp) maxAmp = amp;
            }
            out[i] = maxAmp;
        }
        return out;
    }

    function drawWaveform(playheadSec = null) {
        if (!currentBuffer) return;
        const rect = waveformCanvas.getBoundingClientRect();
        const cssW = Math.max(300, Math.round(rect.width || 600));
        const cssH = 150;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        if (waveformCanvas.width !== cssW * dpr || waveformCanvas.height !== cssH * dpr) {
            waveformCanvas.width = cssW * dpr;
            waveformCanvas.height = cssH * dpr;
        }

        const ctx = waveformCanvas.getContext("2d");
        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, cssW, cssH);

        const duration = currentBuffer.duration || 1;
        const selStartX = (startSec / duration) * cssW;
        const selEndX = (endSec / duration) * cssW;

        ctx.fillStyle = "rgba(22, 163, 74, 0.12)";
        ctx.fillRect(selStartX, 0, Math.max(1, selEndX - selStartX), cssH);

        const barCount = peaks.length;
        const barWidth = cssW / barCount;
        const midY = cssH / 2;
        const mutedColor = document.documentElement.getAttribute("data-bs-theme") === "dark"
            ? "rgba(173, 181, 189, 0.35)"
            : "rgba(108, 117, 125, 0.35)";

        for (let i = 0; i < barCount; i++) {
            const x = i * barWidth;
            const inSelection = x >= selStartX && x <= selEndX;
            const barH = Math.max(2, peaks[i] * (cssH - 20));
            ctx.fillStyle = inSelection ? "#16a34a" : mutedColor;
            ctx.fillRect(x, midY - barH / 2, Math.max(1, barWidth - 0.8), barH);
        }

        ctx.fillStyle = "#15803d";
        ctx.fillRect(selStartX, 0, 2, cssH);
        ctx.fillRect(Math.max(0, selEndX - 2), 0, 2, cssH);

        if (playheadSec !== null) {
            const px = (playheadSec / duration) * cssW;
            ctx.fillStyle = "#dc2626";
            ctx.fillRect(px, 0, 2, cssH);
        }

        ctx.restore();
    }

    function stopPlayback() {
        if (playRafId) {
            cancelAnimationFrame(playRafId);
            playRafId = null;
        }
        if (activeSource) {
            try {
                activeSource.onended = null;
                activeSource.stop();
                activeSource.disconnect();
            } catch {
                // Ignora si la reproducción ya había terminado
            }
            activeSource = null;
        }
        playBtn.innerHTML = '<i class="bi bi-play-fill me-1" aria-hidden="true"></i> Escuchar tramo';
        drawWaveform();
    }

    function startPlayback() {
        if (!currentBuffer) return;
        stopPlayback();
        const ctx = ensureAudioContext();
        const source = ctx.createBufferSource();
        source.buffer = currentBuffer;
        source.connect(ctx.destination);

        const clipDur = Math.max(MIN_CLIP_SECONDS, endSec - startSec);
        playStartedAt = ctx.currentTime;
        playOffsetStart = startSec;
        playDuration = clipDur;
        activeSource = source;

        playBtn.innerHTML = '<i class="bi bi-stop-fill me-1" aria-hidden="true"></i> Detener';

        source.onended = () => {
            if (activeSource === source) stopPlayback();
        };
        source.start(0, startSec, clipDur);

        const tick = () => {
            if (!activeSource) return;
            const elapsed = ctx.currentTime - playStartedAt;
            if (elapsed >= playDuration) {
                stopPlayback();
                return;
            }
            drawWaveform(playOffsetStart + elapsed);
            playRafId = requestAnimationFrame(tick);
        };
        playRafId = requestAnimationFrame(tick);
    }

    function syncRangeUi() {
        if (!currentBuffer) return;
        const roundedStart = Number(startSec.toFixed(2));
        const roundedEnd = Number(endSec.toFixed(2));
        startInput.value = String(roundedStart);
        endInput.value = String(roundedEnd);
        startRange.value = String(roundedStart);
        endRange.value = String(roundedEnd);
        startLabelEl.textContent = formatTime(startSec);
        endLabelEl.textContent = formatTime(endSec);
        selectionDurationEl.textContent = `${(endSec - startSec).toFixed(2)} s`;
        drawWaveform();
    }

    function updateBounds(newStart, newEnd, anchorChanged) {
        if (!currentBuffer) return;
        const dur = currentBuffer.duration;
        let s = Number.isFinite(newStart) ? Math.max(0, Math.min(dur - MIN_CLIP_SECONDS, newStart)) : startSec;
        let e = Number.isFinite(newEnd) ? Math.max(MIN_CLIP_SECONDS, Math.min(dur, newEnd)) : endSec;

        if (s > e - MIN_CLIP_SECONDS) {
            if (anchorChanged === "start") {
                e = Math.min(dur, s + MIN_CLIP_SECONDS);
                if (s > e - MIN_CLIP_SECONDS) s = Math.max(0, e - MIN_CLIP_SECONDS);
            } else {
                s = Math.max(0, e - MIN_CLIP_SECONDS);
            }
        }

        startSec = s;
        endSec = e;
        if (activeSource) stopPlayback();
        syncRangeUi();
    }

    function clientXToSeconds(clientX) {
        const rect = waveformCanvas.getBoundingClientRect();
        const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
        return ratio * (currentBuffer?.duration || 0);
    }

    async function sliceAndResample(buffer, fromSec, toSec, targetSampleRate) {
        const srcRate = buffer.sampleRate;
        const startFrame = Math.max(0, Math.floor(fromSec * srcRate));
        const endFrame = Math.min(buffer.length, Math.ceil(toSec * srcRate));
        const rawFrames = Math.max(1, endFrame - startFrame);
        const channelCount = Math.min(2, buffer.numberOfChannels);
        const outRate = targetSampleRate || srcRate;

        if (outRate === srcRate) {
            const channels = [];
            for (let c = 0; c < channelCount; c++) {
                channels.push(buffer.getChannelData(c).slice(startFrame, startFrame + rawFrames));
            }
            return { channels, frameCount: rawFrames, sampleRate: srcRate };
        }

        const trimmedBuf = new AudioBuffer({
            length: rawFrames,
            numberOfChannels: channelCount,
            sampleRate: srcRate
        });
        for (let c = 0; c < channelCount; c++) {
            trimmedBuf.copyToChannel(buffer.getChannelData(c).slice(startFrame, startFrame + rawFrames), c);
        }

        const outFrames = Math.max(1, Math.ceil((rawFrames / srcRate) * outRate));
        const offlineCtx = new OfflineAudioContext(channelCount, outFrames, outRate);
        const srcNode = offlineCtx.createBufferSource();
        srcNode.buffer = trimmedBuf;
        srcNode.connect(offlineCtx.destination);
        srcNode.start(0);

        const rendered = await offlineCtx.startRendering();
        const channels = [];
        for (let c = 0; c < channelCount; c++) {
            channels.push(rendered.getChannelData(c));
        }
        return { channels, frameCount: rendered.length, sampleRate: outRate };
    }

    function encodeWavBlob(channels, frameCount, sampleRate) {
        const numCh = channels.length;
        const blockAlign = numCh * 2;
        const dataBytes = frameCount * blockAlign;
        const buf = new ArrayBuffer(44 + dataBytes);
        const view = new DataView(buf);

        const writeStr = (offset, str) => {
            for (let i = 0; i < str.length; i++) {
                view.setUint8(offset + i, str.charCodeAt(i));
            }
        };

        writeStr(0, "RIFF");
        view.setUint32(4, 36 + dataBytes, true);
        writeStr(8, "WAVE");
        writeStr(12, "fmt ");
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true);
        view.setUint16(22, numCh, true);
        view.setUint32(24, sampleRate, true);
        view.setUint32(28, sampleRate * blockAlign, true);
        view.setUint16(32, blockAlign, true);
        view.setUint16(34, 16, true);
        writeStr(36, "data");
        view.setUint32(40, dataBytes, true);

        let offset = 44;
        for (let i = 0; i < frameCount; i++) {
            for (let ch = 0; ch < numCh; ch++) {
                const clamped = Math.max(-1, Math.min(1, channels[ch][i]));
                view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
                offset += 2;
            }
        }

        return new Blob([buf], { type: "audio/wav" });
    }

    async function getWasmEncoder(mimeType) {
        if (!window.WasmMediaEncoder?.createEncoder) {
            throw new Error("No se pudo cargar el codificador MP3/OGG.");
        }
        if (!encoderCache[mimeType]) {
            encoderCache[mimeType] = window.WasmMediaEncoder.createEncoder(mimeType, WASM_URLS[mimeType]);
        }
        return encoderCache[mimeType];
    }

    async function encodeWithWasm(mimeType, channels, frameCount, sampleRate, bitrateKbps) {
        setStatus("Cargando codificador...");
        const encoder = await getWasmEncoder(mimeType);
        const config = mimeType === "audio/mpeg"
            ? { channels: channels.length, sampleRate, bitrate: bitrateKbps }
            : { channels: channels.length, sampleRate, vbrQuality: bitrateKbps >= 256 ? 8 : (bitrateKbps >= 192 ? 5 : 3) };

        encoder.configure(config);

        const chunkSize = 65536;
        const encodedParts = [];
        for (let pos = 0; pos < frameCount; pos += chunkSize) {
            const end = Math.min(frameCount, pos + chunkSize);
            const sliceCh = channels.map((ch) => ch.subarray(pos, end));
            const out = encoder.encode(sliceCh);
            if (out && out.length > 0) encodedParts.push(out.slice());

            const pct = Math.round((end / frameCount) * 100);
            setStatus(`Codificando audio... ${pct}%`);
            await new Promise((r) => setTimeout(r, 0));
        }

        const tail = encoder.finalize();
        if (tail && tail.length > 0) encodedParts.push(tail.slice());

        return new Blob(encodedParts, { type: mimeType });
    }

    async function exportTrimmedAudio() {
        if (!currentBuffer) return;
        showError("");
        exportStatsEl.textContent = "";
        exportBtn.disabled = true;

        try {
            const mimeType = formatSelect.value;
            const bitrate = parseInt(bitrateSelect.value, 10) || 192;
            const selectedRate = sampleRateSelect && sampleRateSelect.value !== "original"
                ? parseInt(sampleRateSelect.value, 10)
                : currentBuffer.sampleRate;

            if (selectedRate !== currentBuffer.sampleRate) {
                setStatus(`Convirtiendo frecuencia a ${(selectedRate / 1000).toFixed(1)} kHz...`);
            }

            const { channels, frameCount, sampleRate } = await sliceAndResample(
                currentBuffer,
                startSec,
                endSec,
                selectedRate
            );

            let blob;
            if (mimeType === "audio/wav") {
                setStatus("Generando archivo WAV...");
                blob = encodeWavBlob(channels, frameCount, sampleRate);
            } else {
                blob = await encodeWithWasm(mimeType, channels, frameCount, sampleRate, bitrate);
            }

            const ext = mimeType === "audio/mpeg" ? "mp3" : (mimeType === "audio/ogg" ? "ogg" : "wav");
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.href = url;
            link.download = `${currentBaseName}-recortado-amazeme.${ext}`;
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 4000);

            setStatus("");
            exportStatsEl.textContent = `Exportado: ${formatBytes(blob.size)} · ${(endSec - startSec).toFixed(2)} s · ${(sampleRate / 1000).toFixed(1)} kHz`;
        } catch (err) {
            setStatus("");
            showError(err?.message || "No se pudo exportar el fragmento de audio.");
        } finally {
            exportBtn.disabled = false;
        }
    }

    async function handleFile(file) {
        showError("");
        setStatus("");
        exportStatsEl.textContent = "";

        if (!file || !file.type.startsWith("audio/")) {
            showError("Selecciona un archivo de audio válido (MP3, WAV, OGG, M4A o WebM).");
            return;
        }

        stopPlayback();
        currentBaseName = file.name.replace(/\.[^/.]+$/, "") || "audio";
        dropZone.classList.add("d-none");
        controlsWrap.classList.remove("d-none");
        fileNameEl.textContent = file.name;
        metaEl.textContent = "Decodificando forma de onda...";
        exportBtn.disabled = true;

        try {
            const ctx = ensureAudioContext();
            const arr = await file.arrayBuffer();
            const buffer = await ctx.decodeAudioData(arr);

            currentBuffer = buffer;
            peaks = computePeaks(buffer, 240);
            const dur = buffer.duration;
            startSec = 0;
            endSec = dur;

            startInput.max = String(dur.toFixed(2));
            endInput.max = String(dur.toFixed(2));
            startRange.max = String(dur.toFixed(2));
            endRange.max = String(dur.toFixed(2));

            const channelText = buffer.numberOfChannels === 1 ? "Mono" : "Estéreo";
            metaEl.textContent = `${formatBytes(file.size)} · ${formatTime(dur)} · ${(buffer.sampleRate / 1000).toFixed(1)} kHz · ${channelText}`;

            syncRangeUi();
            exportBtn.disabled = false;
        } catch {
            controlsWrap.classList.add("d-none");
            dropZone.classList.remove("d-none");
            showError("No se pudo decodificar este archivo de audio en tu navegador.");
        }
    }

    function resetTool() {
        stopPlayback();
        currentBuffer = null;
        peaks = [];
        fileInput.value = "";
        exportStatsEl.textContent = "";
        setStatus("");
        showError("");
        if (sampleRateSelect) sampleRateSelect.value = "original";
        controlsWrap.classList.add("d-none");
        dropZone.classList.remove("d-none");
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

    waveformCanvas.addEventListener("pointerdown", (e) => {
        if (!currentBuffer) return;
        isDragging = true;
        dragMoved = false;
        dragAnchorSec = clientXToSeconds(e.clientX);
        waveformCanvas.setPointerCapture(e.pointerId);
    });
    waveformCanvas.addEventListener("pointermove", (e) => {
        if (!isDragging || !currentBuffer) return;
        const cur = clientXToSeconds(e.clientX);
        if (Math.abs(cur - dragAnchorSec) > currentBuffer.duration * 0.008) {
            dragMoved = true;
            updateBounds(Math.min(dragAnchorSec, cur), Math.max(dragAnchorSec, cur), "drag");
        }
    });
    waveformCanvas.addEventListener("pointerup", (e) => {
        if (!isDragging || !currentBuffer) return;
        if (!dragMoved) {
            const clicked = clientXToSeconds(e.clientX);
            if (Math.abs(clicked - startSec) <= Math.abs(clicked - endSec)) {
                updateBounds(clicked, endSec, "start");
            } else {
                updateBounds(startSec, clicked, "end");
            }
        }
        isDragging = false;
    });

    startRange.addEventListener("input", () => updateBounds(parseFloat(startRange.value), endSec, "start"));
    endRange.addEventListener("input", () => updateBounds(startSec, parseFloat(endRange.value), "end"));
    startInput.addEventListener("change", () => updateBounds(parseFloat(startInput.value), endSec, "start"));
    endInput.addEventListener("change", () => updateBounds(startSec, parseFloat(endInput.value), "end"));

    formatSelect.addEventListener("change", () => {
        qualityWrap.classList.toggle("d-none", formatSelect.value === "audio/wav");
    });

    playBtn.addEventListener("click", () => {
        if (activeSource) stopPlayback();
        else startPlayback();
    });
    exportBtn.addEventListener("click", exportTrimmedAudio);
    resetBtn.addEventListener("click", resetTool);
    window.addEventListener("resize", () => drawWaveform());
})();