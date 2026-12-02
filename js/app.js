// app.js
pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

const state = {
    sources: {},
    pages: [],
    selectedIds: new Set(),
    history: [],
    currentStep: 1,
    dragSrcIndex: null,
    didDrag: false
};

let idCounter = 1;
const nextId = (prefix = "item") => `${prefix}_${Date.now()}_${idCounter++}`;

const el = {
    pageCountFlag: document.getElementById("pageCountFlag"),
    stepBtns: [
        document.getElementById("stepBtn1"),
        document.getElementById("stepBtn2"),
        document.getElementById("stepBtn3")
    ],
    views: [
        document.getElementById("viewStep1"),
        document.getElementById("viewStep2"),
        document.getElementById("viewStep3")
    ],
    fileInputMain: document.getElementById("fileInputMain"),
    fileInputMerge: document.getElementById("fileInputMerge"),
    dropzone: document.getElementById("dropzone"),
    btnSelectFile: document.getElementById("btnSelectFile"),
    btnMerge: document.getElementById("btnMerge"),
    btnUndo: document.getElementById("btnUndo"),
    btnClear: document.getElementById("btnClear"),
    btnGoPreview: document.getElementById("btnGoPreview"),
    selectionBadge: document.getElementById("selectionBadge"),
    btnSelectAll: document.getElementById("btnSelectAll"),
    btnDeselectAll: document.getElementById("btnDeselectAll"),
    btnRotateSelected: document.getElementById("btnRotateSelected"),
    btnDeleteSelected: document.getElementById("btnDeleteSelected"),
    btnAddBlank: document.getElementById("btnAddBlank"),
    btnInvertOrder: document.getElementById("btnInvertOrder"),
    pagesGrid: document.getElementById("pagesGrid"),
    outputFilename: document.getElementById("outputFilename"),
    lblPageNumbers: document.getElementById("lblPageNumbers"),
    chkPageNumbers: document.getElementById("chkPageNumbers"),
    btnBackToEdit: document.getElementById("btnBackToEdit"),
    btnToggleDuplex: document.getElementById("btnToggleDuplex"),
    duplexPanel: document.getElementById("duplexPanel"),
    duplexMode: document.getElementById("duplexMode"),
    lblReverseBack: document.getElementById("lblReverseBack"),
    chkReverseBack: document.getElementById("chkReverseBack"),
    lblPadBlank: document.getElementById("lblPadBlank"),
    chkPadBlank: document.getElementById("chkPadBlank"),
    btnDownloadFront: document.getElementById("btnDownloadFront"),
    btnDownloadBack: document.getElementById("btnDownloadBack"),
    duplexSummary: document.getElementById("duplexSummary"),
    btnDownloadPdf: document.getElementById("btnDownloadPdf"),
    previewGrid: document.getElementById("previewGrid"),
    loadingOverlay: document.getElementById("loadingOverlay"),
    loadingText: document.getElementById("loadingText"),
    toast: document.getElementById("toast"),
    brushModal: document.getElementById("brushModal"),
    brushModalTitle: document.getElementById("brushModalTitle"),
    drawBaseImg: document.getElementById("drawBaseImg"),
    drawCanvas: document.getElementById("drawCanvas"),
    brushSize: document.getElementById("brushSize"),
    btnUndoStroke: document.getElementById("btnUndoStroke"),
    btnClearStrokes: document.getElementById("btnClearStrokes"),
    btnCancelBrush: document.getElementById("btnCancelBrush"),
    btnApplyBrush: document.getElementById("btnApplyBrush")
};

function showLoading(text = "Processando...") {
    el.loadingText.textContent = text;
    el.loadingOverlay.classList.add("active");
}

function updateLoadingText(text) {
    el.loadingText.textContent = text;
}

function hideLoading() {
    el.loadingOverlay.classList.remove("active");
}

let toastTimer;
function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove("show"), 2600);
}

function saveSnapshot() {
    const snap = state.pages.map(p => ({ ...p }));
    state.history.push(snap);
    if (state.history.length > 25) state.history.shift();
    updateHeaderControls();
}

function undo() {
    if (!state.history.length) return;
    state.pages = state.history.pop();
    const validIds = new Set(state.pages.map(p => p.id));
    for (const id of Array.from(state.selectedIds)) {
        if (!validIds.has(id)) state.selectedIds.delete(id);
    }
    if (state.pages.length === 0) {
        goToStep(1);
    } else {
        renderCurrentView();
    }
    updateHeaderControls();
    showToast("Ação desfeita");
}

function goToStep(step) {
    if (step > 1 && state.pages.length === 0) return;
    state.currentStep = step;
    el.stepBtns.forEach((btn, idx) => {
        btn.classList.toggle("active", idx + 1 === step);
    });
    el.views.forEach((view, idx) => {
        view.classList.toggle("active", idx + 1 === step);
    });
    renderCurrentView();
    window.scrollTo({ top: 0, behavior: "smooth" });
}

function updateHeaderControls() {
    const count = state.pages.length;
    el.pageCountFlag.textContent = `${count} ${count === 1 ? "página" : "páginas"}`;
    el.pageCountFlag.classList.toggle("empty", count === 0);

    el.stepBtns[1].disabled = count === 0;
    el.stepBtns[2].disabled = count === 0;
    el.btnUndo.disabled = state.history.length === 0;
    el.btnClear.disabled = count === 0;
    el.btnGoPreview.disabled = count === 0;
}

function updateSelectionToolbar() {
    const selCount = state.selectedIds.size;
    el.selectionBadge.textContent = `${selCount} ${selCount === 1 ? "selecionada" : "selecionadas"}`;
    el.selectionBadge.classList.toggle("has-selection", selCount > 0);
    el.btnDeselectAll.disabled = selCount === 0;
    el.btnRotateSelected.disabled = selCount === 0;
    el.btnDeleteSelected.disabled = selCount === 0;
}

function togglePageSelection(pageId, cardEl) {
    const nextState = !state.selectedIds.has(pageId);
    if (nextState) state.selectedIds.add(pageId);
    else state.selectedIds.delete(pageId);

    if (cardEl) {
        cardEl.classList.toggle("selected", nextState);
        const flagBox = cardEl.querySelector(".custom-flag-box");
        if (flagBox) flagBox.setAttribute("aria-pressed", String(nextState));
    }
    updateSelectionToolbar();
}

function createBlankThumbDataUrl() {
    const canvas = document.createElement("canvas");
    canvas.width = 420;
    canvas.height = 594;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.85);
}

async function handlePdfFile(file, isMerge = false) {
    if (!file || file.type !== "application/pdf") {
        showToast("Selecione um arquivo PDF válido.");
        return;
    }

    showLoading("Abrindo PDF...");
    try {
        const arrayBuffer = await file.arrayBuffer();
        const bytes = new Uint8Array(arrayBuffer);
        const sourceId = nextId("src");
        state.sources[sourceId] = { bytes, name: file.name };

        if (!isMerge && state.pages.length === 0) {
            const baseName = file.name.replace(/\.pdf$/i, "");
            el.outputFilename.value = `${baseName}-editado.pdf`;
        }

        const loadingTask = pdfjsLib.getDocument({ data: bytes.slice() });
        const pdfDoc = await loadingTask.promise;
        const total = pdfDoc.numPages;

        if (state.pages.length > 0) saveSnapshot();

        const newPages = [];
        for (let i = 1; i <= total; i++) {
            updateLoadingText(`Carregando página ${i} de ${total}...`);

            const page = await pdfDoc.getPage(i);
            const viewport = page.getViewport({ scale: 0.55 });
            const canvas = document.createElement("canvas");
            canvas.width = viewport.width;
            canvas.height = viewport.height;
            const ctx = canvas.getContext("2d");

            await page.render({ canvasContext: ctx, viewport }).promise;
            const thumbUrl = canvas.toDataURL("image/jpeg", 0.82);

            newPages.push({
                id: nextId("pg"),
                origPageNum: i,
                sourceId,
                pageIndex: i - 1,
                rotation: 0,
                thumbUrl,
                isBlank: false,
                drawingDataUrl: null
            });

            if (i % 3 === 0) {
                await new Promise(resolve => setTimeout(resolve, 0));
            }
        }

        state.pages.push(...newPages);
        updateHeaderControls();
        goToStep(2);
        showToast(`${total} ${total === 1 ? "página carregada" : "páginas carregadas"}`);
    } catch (err) {
        console.error(err);
        showToast("Erro ao ler o PDF.");
    } finally {
        hideLoading();
    }
}

function renderPagesGrid() {
    el.pagesGrid.innerHTML = "";
    updateSelectionToolbar();

    state.pages.forEach((page, index) => {
        const isSelected = state.selectedIds.has(page.id);
        const displayNum = page.origPageNum ?? (index + 1);
        const card = document.createElement("div");
        card.className = `page-card${isSelected ? " selected" : ""}`;
        card.draggable = true;
        card.dataset.index = index;

        card.innerHTML = `
      <div class="card-top">
        <div class="card-flag-left" title="Clique para marcar ou desmarcar">
          <span class="custom-flag-box" role="button" tabindex="0" aria-label="Marcar página ${displayNum}" aria-pressed="${isSelected}">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="20 6 9 17 4 12"></polyline>
            </svg>
          </span>
          <span class="page-num-flag">Pág. ${displayNum}</span>
        </div>
        <div class="card-badges">
          ${page.drawingDataUrl ? `<span class="mini-flag drawn">Pincel</span>` : ""}
          <span class="mini-flag">${page.rotation}°</span>
        </div>
      </div>
      <div class="thumb-box" title="Clique para marcar ou arraste para reordenar">
        <img src="${page.thumbUrl}" alt="Página ${displayNum}" style="transform: rotate(${page.rotation}deg);" />
        ${page.drawingDataUrl ? `<img src="${page.drawingDataUrl}" alt="" style="position:absolute; inset:0; margin:auto; transform: rotate(${page.rotation}deg);" />` : ""}
      </div>
      <div class="card-actions">
        <button type="button" class="icon-action" data-act="brush" title="Desenhar na página">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 19l7-7 3 3-7 7-3-3z"></path>
            <path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z"></path>
          </svg>
          <span>Pincel</span>
        </button>
        <button type="button" class="icon-action" data-act="rotate" title="Girar 90°">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="23 4 23 10 17 10"></polyline>
            <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"></path>
          </svg>
          <span>90°</span>
        </button>
        <button type="button" class="icon-action" data-act="dup" title="Duplicar página">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
          </svg>
          <span>Cop.</span>
        </button>
        <button type="button" class="icon-action del" data-act="del" title="Excluir página">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="3 6 5 6 21 6"></polyline>
            <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path>
          </svg>
          <span>Del</span>
        </button>
      </div>
    `;

        card.addEventListener("click", (e) => {
            if (state.didDrag) {
                state.didDrag = false;
                return;
            }
            if (e.target.closest(".card-actions")) return;
            togglePageSelection(page.id, card);
        });

        const flagBox = card.querySelector(".custom-flag-box");
        flagBox.addEventListener("keydown", (e) => {
            if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                e.stopPropagation();
                togglePageSelection(page.id, card);
            }
        });

        card.querySelector('[data-act="brush"]').addEventListener("click", (e) => {
            e.stopPropagation();
            openBrushModal(index);
        });
        card.querySelector('[data-act="rotate"]').addEventListener("click", (e) => {
            e.stopPropagation();
            saveSnapshot();
            page.rotation = (page.rotation + 90) % 360;
            renderPagesGrid();
        });
        card.querySelector('[data-act="dup"]').addEventListener("click", (e) => {
            e.stopPropagation();
            saveSnapshot();
            const copy = { ...page, id: nextId("pg") };
            state.pages.splice(index + 1, 0, copy);
            updateHeaderControls();
            renderPagesGrid();
            showToast("Página duplicada");
        });
        card.querySelector('[data-act="del"]').addEventListener("click", (e) => {
            e.stopPropagation();
            saveSnapshot();
            state.selectedIds.delete(page.id);
            state.pages.splice(index, 1);
            updateHeaderControls();
            if (state.pages.length === 0) goToStep(1);
            else renderPagesGrid();
            showToast("Página removida");
        });

        card.addEventListener("dragstart", (e) => {
            state.dragSrcIndex = index;
            state.didDrag = true;
            card.classList.add("dragging");
            e.dataTransfer.effectAllowed = "move";
        });
        card.addEventListener("dragend", () => {
            card.classList.remove("dragging");
            document.querySelectorAll(".page-card").forEach(c => c.classList.remove("drag-over"));
            setTimeout(() => { state.didDrag = false; }, 50);
        });
        card.addEventListener("dragover", (e) => {
            e.preventDefault();
            if (state.dragSrcIndex !== index) card.classList.add("drag-over");
        });
        card.addEventListener("dragleave", () => {
            card.classList.remove("drag-over");
        });
        card.addEventListener("drop", (e) => {
            e.preventDefault();
            card.classList.remove("drag-over");
            if (state.dragSrcIndex === null || state.dragSrcIndex === index) return;
            saveSnapshot();
            const [moved] = state.pages.splice(state.dragSrcIndex, 1);
            state.pages.splice(index, 0, moved);
            state.dragSrcIndex = null;
            renderPagesGrid();
        });

        el.pagesGrid.appendChild(card);
    });
}

function computeDuplexSplit() {
    const list = [...state.pages];
    if (el.chkPadBlank.checked && list.length % 2 !== 0) {
        list.push({
            id: nextId("pad"),
            origPageNum: list.length + 1,
            sourceId: null,
            pageIndex: null,
            rotation: 0,
            thumbUrl: createBlankThumbDataUrl(),
            isBlank: true,
            drawingDataUrl: null
        });
    }

    let front = [];
    let back = [];

    if (el.duplexMode.value === "evenodd") {
        list.forEach((p, idx) => {
            if (idx % 2 === 0) front.push(p);
            else back.push(p);
        });
    } else {
        const mid = Math.ceil(list.length / 2);
        front = list.slice(0, mid);
        back = list.slice(mid);
    }

    if (el.chkReverseBack.checked) {
        back = [...back].reverse();
    }

    return { front, back };
}

function updateDuplexSummary() {
    const { front, back } = computeDuplexSplit();
    const fmtNums = (arr) => arr.map((p, i) => p.origPageNum ?? (i + 1)).join(", ");
    el.duplexSummary.innerHTML = `
    <span><strong>Frente (${front.length}):</strong> ${fmtNums(front) || "—"}</span>
    <span><strong>Verso (${back.length}):</strong> ${fmtNums(back) || "—"}</span>
  `;
}

function renderPreviewGrid() {
    el.previewGrid.innerHTML = "";
    const showNums = el.chkPageNumbers.checked;
    el.lblPageNumbers.classList.toggle("checked", showNums);
    el.lblReverseBack.classList.toggle("checked", el.chkReverseBack.checked);
    el.lblPadBlank.classList.toggle("checked", el.chkPadBlank.checked);
    updateDuplexSummary();

    const total = state.pages.length;

    state.pages.forEach((page, idx) => {
        const displayNum = page.origPageNum ?? (idx + 1);
        const item = document.createElement("div");
        item.className = "preview-item";
        item.innerHTML = `
      <div class="preview-thumb-wrap">
        <img src="${page.thumbUrl}" alt="Prévia página ${displayNum}" style="transform: rotate(${page.rotation}deg);" />
        ${page.drawingDataUrl ? `<img src="${page.drawingDataUrl}" alt="" style="position:absolute; inset:10px; margin:auto; max-width:calc(100% - 20px); max-height:calc(100% - 20px); object-fit:contain; transform: rotate(${page.rotation}deg);" />` : ""}
        ${showNums ? `<span class="preview-page-number-overlay">${displayNum} / ${total}</span>` : ""}
      </div>
      <div class="preview-meta">
        <span>Página ${displayNum}</span>
        <span>${page.rotation}°</span>
      </div>
    `;
        el.previewGrid.appendChild(item);
    });
}

function renderCurrentView() {
    if (state.currentStep === 2) renderPagesGrid();
    else if (state.currentStep === 3) renderPreviewGrid();
}

// Lógica do Modal do Pincel
const brushState = {
    pageIndex: null,
    color: "#c96b6b",
    size: 5,
    drawing: false,
    strokes: [],
    currentStroke: null,
    baseDrawingImg: null
};

function openBrushModal(pageIndex) {
    brushState.pageIndex = pageIndex;
    brushState.strokes = [];
    brushState.currentStroke = null;
    const page = state.pages[pageIndex];
    const displayNum = page.origPageNum ?? (pageIndex + 1);

    el.brushModalTitle.textContent = `Pincel — Página ${displayNum}`;
    el.drawBaseImg.src = page.thumbUrl;

    el.drawBaseImg.onload = () => {
        const canvas = el.drawCanvas;
        canvas.width = el.drawBaseImg.naturalWidth || 420;
        canvas.height = el.drawBaseImg.naturalHeight || 594;
        const ctx = canvas.getContext("2d");
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        if (page.drawingDataUrl) {
            const existingImg = new Image();
            existingImg.onload = () => {
                ctx.drawImage(existingImg, 0, 0, canvas.width, canvas.height);
                brushState.baseDrawingImg = existingImg;
            };
            existingImg.src = page.drawingDataUrl;
        } else {
            brushState.baseDrawingImg = null;
        }
    };

    el.brushModal.classList.add("open");
}

function redrawBrushCanvas() {
    const canvas = el.drawCanvas;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (brushState.baseDrawingImg) {
        ctx.drawImage(brushState.baseDrawingImg, 0, 0, canvas.width, canvas.height);
    }

    for (const stroke of brushState.strokes) {
        if (stroke.points.length < 1) continue;
        ctx.strokeStyle = stroke.color;
        ctx.lineWidth = stroke.size;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
        for (let i = 1; i < stroke.points.length; i++) {
            ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
        }
        ctx.stroke();
    }
}

function getCanvasCoords(e) {
    const rect = el.drawCanvas.getBoundingClientRect();
    const scaleX = el.drawCanvas.width / rect.width;
    const scaleY = el.drawCanvas.height / rect.height;
    return {
        x: (e.clientX - rect.left) * scaleX,
        y: (e.clientY - rect.top) * scaleY
    };
}

el.drawCanvas.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    el.drawCanvas.setPointerCapture(e.pointerId);
    brushState.drawing = true;
    const pt = getCanvasCoords(e);
    brushState.currentStroke = {
        color: brushState.color,
        size: Number(el.brushSize.value) * (el.drawCanvas.width / 420),
        points: [pt]
    };
    brushState.strokes.push(brushState.currentStroke);
    redrawBrushCanvas();
});

el.drawCanvas.addEventListener("pointermove", (e) => {
    if (!brushState.drawing || !brushState.currentStroke) return;
    const pt = getCanvasCoords(e);
    brushState.currentStroke.points.push(pt);
    redrawBrushCanvas();
});

el.drawCanvas.addEventListener("pointerup", () => {
    brushState.drawing = false;
    brushState.currentStroke = null;
});

document.querySelectorAll(".swatch").forEach(btn => {
    btn.addEventListener("click", () => {
        document.querySelectorAll(".swatch").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        brushState.color = btn.dataset.color;
    });
});

el.btnUndoStroke.addEventListener("click", () => {
    if (brushState.strokes.length > 0) {
        brushState.strokes.pop();
        redrawBrushCanvas();
    }
});

el.btnClearStrokes.addEventListener("click", () => {
    brushState.strokes = [];
    brushState.baseDrawingImg = null;
    redrawBrushCanvas();
});

el.btnCancelBrush.addEventListener("click", () => {
    el.brushModal.classList.remove("open");
});

el.btnApplyBrush.addEventListener("click", () => {
    if (brushState.pageIndex === null) return;
    saveSnapshot();
    const page = state.pages[brushState.pageIndex];
    const hasContent = brushState.strokes.length > 0 || brushState.baseDrawingImg !== null;
    page.drawingDataUrl = hasContent ? el.drawCanvas.toDataURL("image/png") : null;
    el.brushModal.classList.remove("open");
    renderPagesGrid();
    showToast("Anotação aplicada");
});

// Geração de PDF via PDF-Lib
async function buildPdfFromPages(pageList, suffix = "", labelPrefix = "Preparando") {
    if (!pageList.length) return;
    showLoading("Gerando PDF...");

    try {
        const { PDFDocument, degrees, rgb, StandardFonts } = PDFLib;
        const outDoc = await PDFDocument.create();
        const loadedSources = {};
        const font = await outDoc.embedFont(StandardFonts.HelveticaBold);
        const addNumbers = el.chkPageNumbers.checked;
        const totalDocsPages = state.pages.length;

        for (let i = 0; i < pageList.length; i++) {
            updateLoadingText(`${labelPrefix} página ${i + 1} de ${pageList.length}...`);
            const item = pageList[i];
            let targetPage;

            if (item.isBlank) {
                targetPage = outDoc.addPage([595.28, 841.89]);
            } else {
                if (!loadedSources[item.sourceId]) {
                    loadedSources[item.sourceId] = await PDFDocument.load(state.sources[item.sourceId].bytes);
                }
                const srcDoc = loadedSources[item.sourceId];
                const [copied] = await outDoc.copyPages(srcDoc, [item.pageIndex]);
                targetPage = outDoc.addPage(copied);
            }

            const currentRot = targetPage.getRotation().angle || 0;
            targetPage.setRotation(degrees((currentRot + item.rotation) % 360));

            const { width, height } = targetPage.getSize();

            if (item.drawingDataUrl) {
                const pngBytes = await fetch(item.drawingDataUrl).then(r => r.arrayBuffer());
                const pngImage = await outDoc.embedPng(pngBytes);
                targetPage.drawImage(pngImage, {
                    x: 0,
                    y: 0,
                    width,
                    height
                });
            }

            if (addNumbers) {
                const displayNum = item.origPageNum ?? (i + 1);
                const label = `${displayNum} / ${totalDocsPages}`;
                const fontSize = 10;
                const textWidth = font.widthOfTextAtSize(label, fontSize);
                targetPage.drawText(label, {
                    x: width - textWidth - 24,
                    y: 18,
                    size: fontSize,
                    font,
                    color: rgb(0.25, 0.25, 0.25)
                });
            }
        }

        const pdfBytes = await outDoc.save();
        const blob = new Blob([pdfBytes], { type: "application/pdf" });
        const url = URL.createObjectURL(blob);

        let base = (el.outputFilename.value.trim() || "documento-editado.pdf").replace(/\.pdf$/i, "");
        const filename = `${base}${suffix}.pdf`;

        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);

        showToast(`${filename} baixado!`);
    } catch (err) {
        console.error(err);
        showToast("Erro ao gerar o PDF.");
    } finally {
        hideLoading();
    }
}

// Event Listeners
el.btnSelectFile.addEventListener("click", (e) => {
    e.stopPropagation();
    el.fileInputMain.click();
});

el.dropzone.addEventListener("click", () => el.fileInputMain.click());

el.dropzone.addEventListener("dragover", (e) => {
    e.preventDefault();
    el.dropzone.classList.add("dragover");
});

el.dropzone.addEventListener("dragleave", () => {
    el.dropzone.classList.remove("dragover");
});

el.dropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    el.dropzone.classList.remove("dragover");
    const file = e.dataTransfer.files?.[0];
    if (file) handlePdfFile(file, false);
});

window.addEventListener("paste", (e) => {
    const file = e.clipboardData?.files?.[0];
    if (file && file.type === "application/pdf") {
        handlePdfFile(file, state.pages.length > 0);
    }
});

el.fileInputMain.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (file) handlePdfFile(file, false);
    e.target.value = "";
});

el.btnMerge.addEventListener("click", () => el.fileInputMerge.click());

el.fileInputMerge.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (file) handlePdfFile(file, true);
    e.target.value = "";
});

el.stepBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
        const target = Number(btn.dataset.step);
        goToStep(target);
    });
});

document.getElementById("brandHome").addEventListener("click", () => {
    goToStep(state.pages.length > 0 ? 2 : 1);
});

el.btnUndo.addEventListener("click", undo);

el.btnClear.addEventListener("click", () => {
    if (!state.pages.length) return;
    saveSnapshot();
    state.pages = [];
    state.selectedIds.clear();
    updateHeaderControls();
    goToStep(1);
    showToast("Tudo limpo");
});

el.btnGoPreview.addEventListener("click", () => goToStep(3));
el.btnBackToEdit.addEventListener("click", () => goToStep(2));

el.btnToggleDuplex.addEventListener("click", () => {
    el.duplexPanel.classList.toggle("open");
    updateDuplexSummary();
});

el.duplexMode.addEventListener("change", updateDuplexSummary);
el.chkReverseBack.addEventListener("change", renderPreviewGrid);
el.chkPadBlank.addEventListener("change", renderPreviewGrid);

el.btnDownloadFront.addEventListener("click", () => {
    const { front } = computeDuplexSplit();
    buildPdfFromPages(front, "-frente", "Frente");
});

el.btnDownloadBack.addEventListener("click", () => {
    const { back } = computeDuplexSplit();
    buildPdfFromPages(back, "-verso", "Verso");
});

el.btnSelectAll.addEventListener("click", () => {
    state.pages.forEach(p => state.selectedIds.add(p.id));
    renderPagesGrid();
});

el.btnDeselectAll.addEventListener("click", () => {
    state.selectedIds.clear();
    renderPagesGrid();
});

el.btnRotateSelected.addEventListener("click", () => {
    if (!state.selectedIds.size) return;
    saveSnapshot();
    state.pages.forEach(p => {
        if (state.selectedIds.has(p.id)) {
            p.rotation = (p.rotation + 90) % 360;
        }
    });
    renderPagesGrid();
    showToast("Páginas selecionadas giradas");
});

el.btnDeleteSelected.addEventListener("click", () => {
    if (!state.selectedIds.size) return;
    saveSnapshot();
    state.pages = state.pages.filter(p => !state.selectedIds.has(p.id));
    state.selectedIds.clear();
    updateHeaderControls();
    if (state.pages.length === 0) goToStep(1);
    else renderPagesGrid();
    showToast("Páginas selecionadas excluídas");
});

el.btnAddBlank.addEventListener("click", () => {
    saveSnapshot();
    const nextNum = state.pages.length + 1;
    state.pages.push({
        id: nextId("blank"),
        origPageNum: nextNum,
        sourceId: null,
        pageIndex: null,
        rotation: 0,
        thumbUrl: createBlankThumbDataUrl(),
        isBlank: true,
        drawingDataUrl: null
    });
    updateHeaderControls();
    renderPagesGrid();
    showToast("Página em branco adicionada");
});

el.btnInvertOrder.addEventListener("click", () => {
    if (state.pages.length < 2) return;
    saveSnapshot();
    state.pages.reverse();
    renderPagesGrid();
    showToast("Ordem invertida");
});

el.chkPageNumbers.addEventListener("change", renderPreviewGrid);
el.btnDownloadPdf.addEventListener("click", () => buildPdfFromPages(state.pages, "", "Preparando"));

window.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !el.brushModal.classList.contains("open")) {
        e.preventDefault();
        undo();
    }
});