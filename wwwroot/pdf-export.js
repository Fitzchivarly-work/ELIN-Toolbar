/**
 * ELIN PDF-Export  (clean rewrite – 2026-04-09)
 * Uses the official APS Viewer v7 overlayRenderer API.
 */
'use strict';

const PDF_BUTTON_ID   = 'elin-pdf-export-btn';
const DEFAULT_LABEL   = 'PDF Drucken';
const A4_PT           = { w: 841.89, h: 595.28 };
const PDF_MARGIN_PT   = 0;   // kein Rand – Plan füllt die A4-Seite maximal
const SCRIPT_CACHE    = new Map();

function delay(ms)    { return new Promise(r => setTimeout(r, ms)); }
function nextFrame()  { return new Promise(r => requestAnimationFrame(r)); }

function sanitizeFileName(name) {
    const raw = String(name || '').trim() || 'ELIN-Export.pdf';
    const s = raw.replace(/[<>:"/\\|?*\x00-\x1F]/g, '-').replace(/\s+/g, ' ').trim() || 'ELIN-Export.pdf';
    return /\.pdf$/i.test(s) ? s : s.replace(/\.[^.]+$/i, '') + '.pdf';
}

function isMobile() { return /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent || ''); }

// ── tree context ──────────────────────────────────────────────────────────────
function getTreeCtx() {
    const c = (window.ELIN_TREE_CTX && typeof window.ELIN_TREE_CTX === 'object') ? window.ELIN_TREE_CTX : {};
    return { hubId: String(c.hubId||'').trim(), projectId: String(c.projectId||'').trim(),
             itemId: String(c.itemId||'').trim(), versionId: String(c.versionId||'').trim(),
             documentName: String(c.documentName||'').trim() };
}
function isCtxComplete(ctx) { return !!(ctx.hubId && ctx.projectId && ctx.itemId && ctx.versionId); }
function resolveFileName(viewer, ctx) {
    try {
        const cands = [ctx.documentName,
            viewer.model && typeof viewer.model.getDocumentNode==='function' && viewer.model.getDocumentNode() && viewer.model.getDocumentNode().data && viewer.model.getDocumentNode().data.name,
            viewer.model && typeof viewer.model.getData==='function' && viewer.model.getData() && viewer.model.getData().loadOptions && viewer.model.getData().loadOptions.fileName];
        const found = cands.find(v => String(v||'').trim());
        return sanitizeFileName(String(found||'ELIN-Export').replace(/\.pdf$/i,'') + '.pdf');
    } catch(e) { return 'ELIN-Export.pdf'; }
}

// ── script loader ─────────────────────────────────────────────────────────────
function loadScript(src, check) {
    if (typeof check==='function' && check()) return Promise.resolve();
    if (SCRIPT_CACHE.has(src)) return SCRIPT_CACHE.get(src);
    const p = new Promise((res,rej) => {
        const el = document.createElement('script');
        el.src=src; el.async=true;
        el.onload=()=>res(); el.onerror=()=>rej(new Error('Script-Ladefehler: '+src));
        document.head.appendChild(el);
    });
    SCRIPT_CACHE.set(src, p);
    return p;
}
async function loadLibraries() {
    await loadScript('https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js', ()=>typeof window.html2canvas==='function');
    await loadScript('https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js', ()=>!!(window.jspdf&&window.jspdf.jsPDF));
    if (typeof window.html2canvas!=='function' || !(window.jspdf&&window.jspdf.jsPDF)) throw new Error('PDF-Bibliotheken nicht geladen.');
    return { html2canvas: window.html2canvas, jsPDF: window.jspdf.jsPDF };
}

// ── viewer helpers ────────────────────────────────────────────────────────────
function getViewerState(v) { try { return v.getState({viewport:true,renderOptions:false,objectSet:false}); } catch(e){return null;} }
async function settleViewer(v) {
    try { v.resize(); } catch(e){}
    await nextFrame(); await delay(200); await nextFrame();
}

// ── overlay capture ───────────────────────────────────────────────────────────
function isUiElement(el) {
    if (!el) return false;
    const skip = ['docking-panel','adsk-control','adsk-toolbar','toolbar-menu',
                   'viewcubeWrapper','homeViewWrapper','loading-mask','eline-ignore-export'];
    if (el.classList && skip.some(c=>el.classList.contains(c))) return true;
    if (typeof el.closest==='function') {
        if (el.closest('.elin-stamp-picker,.elin-properties-panel,.elin-markup-panel')) return true;
        if (el.closest('.adsk-toolbar,.viewcubeWrapper,.homeViewWrapper,.docking-panel')) return true;
    }
    return false;
}
function ignoreForOverlay(el) { return !el?false : el.tagName==='CANVAS' || isUiElement(el); }

async function overlayToImage(viewer, preview, html2canvas, scale) {
    // Temporarily make all background layers transparent so html2canvas only
    // captures the ELIN stamp/markup SVGs — not the body/preview background colour.
    const els = [preview, viewer && viewer.container].filter(Boolean);
    const saved = els.map(el => el.style.background);
    for (const el of els) el.style.background = 'transparent';

    let oc;
    try {
        oc = await html2canvas(preview, {
            backgroundColor: null, scale, useCORS: true, logging: false,
            ignoreElements: ignoreForOverlay
        });
    } finally {
        for (let i = 0; i < els.length; i++) els[i].style.background = saved[i];
    }

    return new Promise((res,rej) => {
        oc.toBlob(blob => {
            if (!blob) { rej(new Error('Overlay-Blob fehlgeschlagen.')); return; }
            const url = URL.createObjectURL(blob);
            const img = new Image();
            img.onload  = () => { URL.revokeObjectURL(url); res(img); };
            img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Overlay-Image konnte nicht geladen werden.')); };
            img.src = url;
        }, 'image/png');
    });
}

// ── screenshot helpers ────────────────────────────────────────────────────────
// Pass explicit pixel dimensions so getScreenShot renders at full device resolution.
// w=0 / h=0 would use CSS pixels (half res on 2x DPR displays → ~120 DPI on A4).
function screenshotWithOverlay(viewer, overlayImg, w, h) {
    return new Promise((res,rej) => {
        const t = setTimeout(()=>rej(new Error('getScreenShot timed out.')), 15000);
        viewer.getScreenShot(w, h, url => {
            clearTimeout(t);
            if (url) res(url); else rej(new Error('getScreenShot gab null zurück.'));
        }, ctx => {
            // SYNCHRONOUS – overlayImg must be pre-loaded!
            if (overlayImg && ctx) ctx.drawImage(overlayImg, 0, 0, ctx.canvas.width, ctx.canvas.height);
        });
    });
}

function screenshotPlanOnly(viewer, w, h) {
    return new Promise((res,rej) => {
        const t = setTimeout(()=>rej(new Error('getScreenShot (plan) timed out.')), 15000);
        viewer.getScreenShot(w, h, url => {
            clearTimeout(t);
            if (url) res(url); else rej(new Error('getScreenShot (plan) gab null zurück.'));
        });
    });
}

function loadImg(src) {
    return new Promise((res,rej) => { const i=new Image(); i.onload=()=>res(i); i.onerror=()=>rej(new Error('Image-Load fehlgeschlagen.')); i.src=src; });
}

// ── auto-crop: entfernt weiße/helle Ränder (fitToView-Padding) ──────────────────────
function autoCrop(dataUrl) {
    return new Promise(resolve => {
        const img = new Image();
        img.onerror = () => resolve(dataUrl);
        img.onload = () => {
            const cw = img.naturalWidth, ch = img.naturalHeight;
            const tmp = document.createElement('canvas');
            tmp.width = cw; tmp.height = ch;
            const cx = tmp.getContext('2d');
            cx.drawImage(img, 0, 0);
            const d = cx.getImageData(0, 0, cw, ch).data;
            // pixel gilt als Hintergrund wenn R,G,B alle ≥ 242
            const isBg = (x, y) => { const i = (y*cw+x)*4; return d[i]>=242 && d[i+1]>=242 && d[i+2]>=242; };
            let top = 0, btm = ch-1, lft = 0, rgt = cw-1;
            outerTop: for (; top < ch;  top++) { for (let x=0; x<cw; x++) if (!isBg(x,top))   break outerTop; }
            outerBtm: for (; btm > top; btm--) { for (let x=0; x<cw; x++) if (!isBg(x,btm))   break outerBtm; }
            outerLft: for (; lft < cw;  lft++) { for (let y=0; y<ch; y++) if (!isBg(lft,y))   break outerLft; }
            outerRgt: for (; rgt > lft; rgt--) { for (let y=0; y<ch; y++) if (!isBg(rgt,y))   break outerRgt; }
            if (top >= btm || lft >= rgt) { resolve(dataUrl); return; }
            // 0.8% Puffer damit Planrahmenlinien nicht abgeschnitten werden
            const pad = Math.round(Math.min(cw, ch) * 0.008);
            const x0 = Math.max(0, lft-pad), y0 = Math.max(0, top-pad);
            const w2 = Math.min(cw, rgt+1+pad) - x0;
            const h2 = Math.min(ch, btm+1+pad) - y0;
            const out = document.createElement('canvas'); out.width = w2; out.height = h2;
            out.getContext('2d').drawImage(tmp, x0, y0, w2, h2, 0, 0, w2, h2);
            console.log('[PDF] autoCrop:', cw, 'x', ch, '→', w2, 'x', h2);
            resolve(out.toDataURL('image/png'));
        };
        img.src = dataUrl;
    });
}

// ── main export ───────────────────────────────────────────────────────────────────────

/**
 * Liest die echte Blattgröße aus dem APS-Modell-Bounding-Box in Millimetern.
 * Gibt null zurück wenn die Dimension nicht sinnvoll ermittelt werden kann.
 */
function getSheetDimMm(viewer) {
    try {
        const model = viewer.model;
        const bbox  = model.getBoundingBox();
        const w = Math.abs(bbox.max.x - bbox.min.x);
        const h = Math.abs(bbox.max.y - bbox.min.y);
        if (!w || !h) return null;

        // Einheit ermitteln
        let unitStr = '';
        try { unitStr = String(model.getUnitString ? model.getUnitString() : '').toLowerCase(); } catch(e){}

        let toMm;
        if      (unitStr==='mm'||unitStr==='millimeter')       toMm = 1;
        else if (unitStr==='cm'||unitStr==='centimeter')       toMm = 10;
        else if (unitStr==='m' ||unitStr==='meter')            toMm = 1000;
        else if (unitStr.includes('in'))                       toMm = 25.4;
        else if (unitStr.includes('ft')||unitStr.includes('foot')) toMm = 304.8;
        else if (unitStr==='pt'||unitStr==='point')            toMm = 25.4/72;
        else {
            // Auto-Detect: APS-2D-Sheets oft in ft (0.5–10 Einheiten = typisch A0–A4)
            toMm = (w > 0.3 && w < 15) ? 304.8 : 1;
        }

        const wMm = w * toMm, hMm = h * toMm;
        console.log('[PDF] Bbox:', w.toFixed(3), 'x', h.toFixed(3), unitStr||'(auto-ft→mm)', '→', wMm.toFixed(0), 'x', hMm.toFixed(0), 'mm');
        // Plausibilitätsprüfung: A8 (~52mm) bis Rolle (~3000mm)
        if (wMm < 50 || wMm > 3000 || hMm < 50 || hMm > 3000) return null;
        return { widthMm: wMm, heightMm: hMm };
    } catch(e) {
        console.warn('[PDF] getSheetDimMm Fehler:', e.message);
        return null;
    }
}

async function exportPdfBlob(viewer, fileName) {
    const { html2canvas, jsPDF } = await loadLibraries();
    const preview = document.getElementById('preview');
    if (!preview) throw new Error('#preview nicht gefunden.');

    // Auflösung: Viewer-eigene Canvas-Größe (= DPR × CSS-Pixel) verwenden.
    // Damit stimmt das Seitenverhältnis exakt → Markups verschieben sich nicht.
    // getScreenShot(w,h) mit exakt diesen Dimensionen = bereits geladene Tiles.
    const nativeCanvas = viewer.impl && viewer.impl.canvas;
    const cssW = viewer.container ? viewer.container.clientWidth  : 1920;
    const cssH = viewer.container ? viewer.container.clientHeight : 1080;
    const ssW  = nativeCanvas ? nativeCanvas.width  : Math.round(cssW * (window.devicePixelRatio || 2));
    const ssH  = nativeCanvas ? nativeCanvas.height : Math.round(cssH * (window.devicePixelRatio || 2));
    // captureScale muss exakt = ssW/cssW sein → 1:1 Pixel-Alignment mit getScreenShot
    const captureScale = ssW / cssW;
    console.log('[PDF] Canvas:', ssW, 'x', ssH, '| captureScale:', captureScale.toFixed(2));
    const saved = getViewerState(viewer);
    try {
        if (typeof viewer.waitForLoadDone==='function') { try { await viewer.waitForLoadDone(); } catch(e){} }

        // White background – 2D ACC sheets render on a transparent canvas.
        // Wait for RENDER_PRESENTED_EVENT to confirm the viewer has actually redrawn.
        try { viewer.setBackgroundColor(255,255,255,255,255,255); } catch(e){}
        try { viewer.fitToView(); } catch(e){}
        await settleViewer(viewer);

        await new Promise(res => {
            let done = false;
            const finish = () => { if (done) return; done = true; clearTimeout(t); res(); };
            const t = setTimeout(finish, 800); // fallback after 800 ms
            const EVT = Autodesk && Autodesk.Viewing && Autodesk.Viewing.RENDER_PRESENTED_EVENT;
            if (EVT) {
                try {
                    viewer.addEventListener(EVT, function onPres() {
                        viewer.removeEventListener(EVT, onPres);
                        finish();
                    });
                } catch(e) { finish(); }
            } else { finish(); }
            // Trigger the re-render
            if (viewer.impl && typeof viewer.impl.invalidate==='function') {
                try { viewer.impl.invalidate(true,true,true); } catch(e){}
            }
        });

        // Step 1: capture ELIN stamps as pre-loaded Image (transparent bg, no canvas)
        console.log('[PDF] Capturing overlay ...');
        const overlayImg = await overlayToImage(viewer, preview, html2canvas, captureScale);
        console.log('[PDF] Overlay ready:', overlayImg.naturalWidth, 'x', overlayImg.naturalHeight);

        // Step 2: getScreenShot with synchronous overlayRenderer
        let composite = null;
        try {
            console.log('[PDF] getScreenShot + overlayRenderer ...');
            composite = await screenshotWithOverlay(viewer, overlayImg, ssW, ssH);
            console.log('[PDF] Screenshot + overlay: OK');
        } catch(e) {
            console.warn('[PDF] overlayRenderer failed:', e.message, '→ fallback');
        }

        // Step 3: fallback – manual composite
        if (!composite) {
            console.log('[PDF] Fallback: manual composite ...');
            const planUrl = await screenshotPlanOnly(viewer, ssW, ssH);
            const planImg = await loadImg(planUrl);
            const w = planImg.naturalWidth||ssW, h = planImg.naturalHeight||ssH;
            const c = document.createElement('canvas'); c.width=w; c.height=h;
            const cc = c.getContext('2d');
            cc.fillStyle='#ffffff'; cc.fillRect(0,0,w,h);
            cc.drawImage(planImg,0,0,w,h);
            cc.drawImage(overlayImg,0,0,w,h);
            composite = c.toDataURL('image/png');
            console.log('[PDF] Fallback composite: OK');
        }
        if (!composite) throw new Error('Kein Screenshot verfügbar.');

        // Auto-Crop: fitToView-Padding und Seitenverhältnis-Reste wegschneiden
        console.log('[PDF] Auto-Crop läuft ...');
        composite = await autoCrop(composite);

        // Step 4: PDF-Seitengröße aus Modell-Bounding-Box ableiten (kein fixes A4)
        const sheetDim = getSheetDimMm(viewer);
        const mmToPt   = 72 / 25.4;
        const pgW_pt   = sheetDim ? sheetDim.widthMm  * mmToPt : A4_PT.w;
        const pgH_pt   = sheetDim ? sheetDim.heightMm * mmToPt : A4_PT.h;
        const orient   = pgW_pt >= pgH_pt ? 'landscape' : 'portrait';
        console.log('[PDF] PDF-Seite:', sheetDim ? `${sheetDim.widthMm.toFixed(0)}×${sheetDim.heightMm.toFixed(0)} mm` : 'A4-Fallback',
                    `→ ${pgW_pt.toFixed(0)}×${pgH_pt.toFixed(0)} pt, ${orient}`);

        const im  = await loadImg(composite);
        const iw  = im.naturalWidth  || ssW;
        const ih  = im.naturalHeight || ssH;
        const s   = Math.min(pgW_pt / iw, pgH_pt / ih);
        const px  = (pgW_pt - iw * s) / 2;
        const py  = (pgH_pt - ih * s) / 2;
        const pdf = new jsPDF({ orientation: orient, unit: 'pt', format: [pgW_pt, pgH_pt], compress: true });
        pdf.addImage(composite, 'PNG', px, py, iw * s, ih * s, undefined, 'MEDIUM');
        return { blob: pdf.output('blob'), fileName: sanitizeFileName(fileName) };
    } finally {
        try { viewer.setBackgroundColor(169,169,169,169,169,169); } catch(e){}
        if (saved && typeof viewer.restoreState==='function') {
            try { viewer.restoreState(saved); await settleViewer(viewer); } catch(e){}
        }
    }
}

// ── local save / share ────────────────────────────────────────────────────────
async function saveLocally(blob, name) {
    const f = new File([blob], name, {type:'application/pdf'});
    if (isMobile() && navigator.canShare && navigator.canShare({files:[f]})) {
        try { await navigator.share({title:name,files:[f]}); return 'shared'; } catch(e){}
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href=url; a.download=name; a.rel='noopener';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(url), 30000);
    return 'downloaded';
}

// ── ACC upload ────────────────────────────────────────────────────────────────
async function blobToBase64(blob) {
    const buf=await blob.arrayBuffer(), bytes=new Uint8Array(buf); let bin='';
    for(let i=0;i<bytes.length;i+=0x8000) bin+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
    return btoa(bin);
}
async function uploadToAcc(ctx, name, blob) {
    const res = await fetch('/api/pdf/upload-version',{
        method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({...ctx, fileName:name, pdfBase64: await blobToBase64(blob)})
    });
    const p = await res.json().catch(()=>({}));
    if (!res.ok||!p.success) throw new Error(p.message||`ACC-Upload fehlgeschlagen (${res.status}).`);
    return p;
}

// ── button state ──────────────────────────────────────────────────────────────
function setBusy(btn, busy, label) {
    if (!btn) return;
    if (!btn.dataset.defaultLabel) btn.dataset.defaultLabel = btn.textContent||DEFAULT_LABEL;
    btn.disabled=!!busy; btn.classList.toggle('is-busy',!!busy);
    btn.textContent = busy ? (label||DEFAULT_LABEL) : btn.dataset.defaultLabel;
}

// ── public API ────────────────────────────────────────────────────────────────
export function initPdfExport({ viewer }) {
    console.log('[PDF-INIT] initPdfExport aufgerufen. viewer:', !!viewer, '| #header-actions:', !!document.getElementById('header-actions'));
    const host = document.getElementById('header-actions');
    if (!host) { console.error('[PDF-INIT] FEHLER: #header-actions nicht gefunden!'); return null; }
    if (!viewer) { console.error('[PDF-INIT] FEHLER: kein viewer übergeben!'); return null; }
    const prev = document.getElementById(PDF_BUTTON_ID);
    if (prev) prev.remove();

    const btn = document.createElement('button');
    btn.id=PDF_BUTTON_ID; btn.type='button';
    btn.className='header-btn elin-header-tool-btn';
    btn.textContent=DEFAULT_LABEL; btn.dataset.defaultLabel=DEFAULT_LABEL;
    btn.title='Aktuelle Ansicht als PDF speichern und als neue ACC-Version hochladen';

    btn.addEventListener('click', async e => {
        e.preventDefault(); e.stopPropagation();
        console.log('[PDF] Button clicked.');
        if (!viewer.model) { alert('Es ist noch kein Plan geladen.'); return; }
        const ctx = getTreeCtx();
        if (!isCtxComplete(ctx)) { alert('Bitte zuerst im Baum ein konkretes ACC-Sheet wählen.'); return; }

        let saved='';
        try {
            setBusy(btn,true,'PDF wird erstellt …');
            const name = resolveFileName(viewer, ctx);
            console.log('[PDF] Exporting:', name);
            const {blob} = await exportPdfBlob(viewer, name);

            setBusy(btn,true,'PDF wird gespeichert …');
            saved = await saveLocally(blob, name);

            setBusy(btn,true,'ACC Upload läuft …');
            const res  = await uploadToAcc(ctx, name, blob);
            const act  = saved==='shared'?'geteilt':'gespeichert';
            const msg  = res.versionId ? `Neue ACC-Version: ${res.versionId}` : 'Neue ACC-Version erstellt.';
            alert(`PDF lokal ${act} und nach ACC hochgeladen. ${msg}`);
        } catch(err) {
            console.error('[PDF] Failed:', err);
            alert((err.message||'PDF konnte nicht erstellt werden.') + (saved?' (lokale PDF bereits erstellt)':''));
        } finally { setBusy(btn,false); }
    });

    host.appendChild(btn);
    console.log('[PDF-INIT] PDF-Button erstellt und in DOM eingefügt. id:', btn.id);
    return btn;
}
