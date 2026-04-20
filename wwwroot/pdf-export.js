/**
 * ELIN PDF-Export  (vector rewrite – 2026-04-09)
 * Downloads the original ACC-PDF, draws ELIN stamps as vectors via pdf-lib,
 * then saves locally + uploads as new ACC version.
 * Result: 100 % vector PDF – original plan quality preserved.
 */
'use strict';

const PDF_BUTTON_ID = 'elin-pdf-export-btn';
const DEFAULT_LABEL = 'PDF Drucken';
const SCRIPT_CACHE  = new Map();

// ── helpers ───────────────────────────────────────────────────────────────────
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
            viewer.model && typeof viewer.model.getDocumentNode === 'function'
                && viewer.model.getDocumentNode() && viewer.model.getDocumentNode().data
                && viewer.model.getDocumentNode().data.name,
            viewer.model && typeof viewer.model.getData === 'function'
                && viewer.model.getData() && viewer.model.getData().loadOptions
                && viewer.model.getData().loadOptions.fileName];
        const found = cands.find(v => String(v || '').trim());
        return sanitizeFileName(String(found || 'ELIN-Export').replace(/\.pdf$/i, '') + '.pdf');
    } catch (e) { return 'ELIN-Export.pdf'; }
}

// ── script loader ─────────────────────────────────────────────────────────────
function loadScript(src, check) {
    if (typeof check === 'function' && check()) return Promise.resolve();
    if (SCRIPT_CACHE.has(src)) return SCRIPT_CACHE.get(src);
    const p = new Promise((res, rej) => {
        const el = document.createElement('script');
        el.src = src; el.async = true;
        el.onload = () => res(); el.onerror = () => rej(new Error('Script-Ladefehler: ' + src));
        document.head.appendChild(el);
    });
    SCRIPT_CACHE.set(src, p);
    return p;
}

async function ensurePdfLib() {
    await loadScript(
        'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js',
        () => typeof window.PDFLib === 'object'
    );
    if (!window.PDFLib) throw new Error('pdf-lib konnte nicht geladen werden.');
    return window.PDFLib;
}

// ── SVG parser ────────────────────────────────────────────────────────────────
function parseSvgElements(svgString) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(svgString, 'image/svg+xml');
    const root = doc.documentElement;
    const elements = [];

    for (const el of root.querySelectorAll('line, polyline, polygon, rect, circle, ellipse, path, text')) {
        const stroke = el.getAttribute('stroke') || null;
        const sw     = parseFloat(el.getAttribute('stroke-width')) || 2;
        const fill   = el.getAttribute('fill') || 'none';
        const transform = el.getAttribute('transform') || '';

        switch (el.tagName) {
            case 'line':
                elements.push({ type: 'line',
                    x1: parseFloat(el.getAttribute('x1')),
                    y1: parseFloat(el.getAttribute('y1')),
                    x2: parseFloat(el.getAttribute('x2')),
                    y2: parseFloat(el.getAttribute('y2')),
                    stroke, sw, fill });
                break;

            case 'polyline':
            case 'polygon': {
                const raw = el.getAttribute('points') || '';
                const pts = raw.trim().split(/\s+/).map(p => {
                    const [x, y] = p.split(',').map(Number);
                    return { x, y };
                });
                elements.push({ type: el.tagName, points: pts, stroke, sw, fill });
                break;
            }

            case 'rect':
                elements.push({ type: 'rect',
                    x: parseFloat(el.getAttribute('x') || 0),
                    y: parseFloat(el.getAttribute('y') || 0),
                    w: parseFloat(el.getAttribute('width')),
                    h: parseFloat(el.getAttribute('height')),
                    stroke, sw, fill });
                break;

            case 'circle':
                elements.push({ type: 'circle',
                    cx: parseFloat(el.getAttribute('cx') || 0),
                    cy: parseFloat(el.getAttribute('cy') || 0),
                    r:  parseFloat(el.getAttribute('r')  || 0),
                    stroke, sw, fill });
                break;

            case 'ellipse':
                elements.push({ type: 'ellipse',
                    cx: parseFloat(el.getAttribute('cx') || 0),
                    cy: parseFloat(el.getAttribute('cy') || 0),
                    rx: parseFloat(el.getAttribute('rx') || 0),
                    ry: parseFloat(el.getAttribute('ry') || 0),
                    stroke, sw, fill });
                break;

            case 'path':
                elements.push({ type: 'path',
                    d: el.getAttribute('d') || '',
                    transform: el.getAttribute('transform') || '',
                    stroke, sw, fill });
                break;

            case 'text': {
                // MarkupsCore text: transform="translate(tx,ty) rotate(r) scale(sx,sy)"
                // font-size is in local SVG coords, scale(0.01,-0.01) converts to model units
                const tspans = el.querySelectorAll('tspan');
                let textContent = '';
                let tspanX = 0, tspanY = 0;
                if (tspans.length) {
                    textContent = Array.from(tspans).map(t => t.textContent || '').join('\n');
                    tspanX = parseFloat(tspans[0].getAttribute('x')) || 0;
                    tspanY = parseFloat(tspans[0].getAttribute('y')) || 0;
                } else {
                    textContent = el.textContent || '';
                }
                if (!textContent.trim()) break;
                elements.push({ type: 'text',
                    text: textContent.trim(),
                    transform,
                    fontSize: parseFloat(el.getAttribute('font-size')) || 12,
                    fontFamily: el.getAttribute('font-family') || 'Arial',
                    fontWeight: el.getAttribute('font-weight') || 'normal',
                    fontStyle: el.getAttribute('font-style') || 'normal',
                    tspanX, tspanY,
                    fill });
                break;
            }
        }
    }

    const vb = root.getAttribute('viewBox');
    let viewBox = null;
    if (vb) {
        const p = vb.trim().split(/[\s,]+/).map(Number);
        if (p.length >= 4) viewBox = { x: p[0], y: p[1], w: p[2], h: p[3] };
    }
    return { elements, viewBox };
}

// ── hex → pdf-lib rgb ─────────────────────────────────────────────────────────
function hexToRgb(hex) {
    const m = String(hex || '#C00000').match(/^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
    const P = window.PDFLib;
    if (!m) return P.rgb(0.75, 0, 0);
    return P.rgb(parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255);
}

// ── draw stamp vectors on a PDF page ──────────────────────────────────────────
function drawStampOnPage(page, svgData, pdfX, pdfY, scaleFactor, rotDeg, colorHex) {
    const { elements, viewBox } = svgData;
    if (!viewBox || !elements.length) return;

    const color = hexToRgb(colorHex);
    const cx = viewBox.x + viewBox.w / 2;
    const cy = viewBox.y + viewBox.h / 2;
    // Negate because SVG rotation is CW, math rotation is CCW
    const rad  = -(rotDeg || 0) * Math.PI / 180;
    const cosR = Math.cos(rad);
    const sinR = Math.sin(rad);

    // viewBox (SVG-Y↓) → PDF (Y↑): center, scale, rotate, translate
    function tx(svgX, svgY) {
        let x = (svgX - cx) * scaleFactor;
        let y = (svgY - cy) * scaleFactor;
        const rx = x * cosR - y * sinR;
        const ry = x * sinR + y * cosR;
        return { x: pdfX + rx, y: pdfY - ry }; // -ry flips Y
    }

    for (const el of elements) {
        // SVG stroke-width übernehmen, fallback auf Standardwert
        const svgStrokeWidth = (typeof el.sw === 'number' && isFinite(el.sw)) ? el.sw : 2;
        const stampPdfSize = scaleFactor * viewBox.w;
        // Dicke proportional, SVG stroke-width direkt anwenden
        const thickness = Math.max(stampPdfSize * 0.03, 0.3) * svgStrokeWidth;
        const hasFill = el.fill && el.fill !== 'none';
        const fillColor = hasFill ? color : undefined;

        // SVG transform für alle Typen auswerten (Rotation, Skalierung)
        let svgRot = 0, svgScaleX = 1, svgScaleY = 1;
        if (el.transform) {
            const rotMatch = el.transform.match(/rotate\(\s*([\d.e+-]+)\s*\)/i);
            if (rotMatch) svgRot = parseFloat(rotMatch[1]) || 0;
            const scMatch = el.transform.match(/scale\(\s*([\d.e+-]+)\s*[\,\s]\s*([\d.e+-]+)\s*\)/i);
            if (scMatch) {
                svgScaleX = parseFloat(scMatch[1]) || 1;
                svgScaleY = parseFloat(scMatch[2]) || 1;
            }
        }

        const applyTransform = (x, y) => {
            let dx = (x - cx) * svgScaleX;
            let dy = (y - cy) * svgScaleY;
            const rad = -svgRot * Math.PI / 180;
            const rx = dx * Math.cos(rad) - dy * Math.sin(rad);
            const ry = dx * Math.sin(rad) + dy * Math.cos(rad);
            return tx(cx + rx, cy + ry);
        };

        switch (el.type) {
            case 'line': {
                // Rotation/Skalierung auf beide Endpunkte anwenden
                const a = applyTransform(el.x1, el.y1), b = applyTransform(el.x2, el.y2);
                page.drawLine({ start: a, end: b, thickness, color });
                break;
            }
            case 'polyline':
            case 'polygon': {
                const pts = el.points.map(p => applyTransform(p.x, p.y));
                for (let i = 0; i < pts.length - 1; i++) {
                    page.drawLine({ start: pts[i], end: pts[i + 1], thickness, color });
                }
                if (el.type === 'polygon' && pts.length > 2) {
                    page.drawLine({ start: pts[pts.length - 1], end: pts[0], thickness, color });
                }
                break;
            }
            case 'rect': {
                const applyTransform = (x, y) => {
                    let dx = (x - cx) * svgScaleX;
                    let dy = (y - cy) * svgScaleY;
                    const rad = -svgRot * Math.PI / 180;
                    const rx = dx * Math.cos(rad) - dy * Math.sin(rad);
                    const ry = dx * Math.sin(rad) + dy * Math.cos(rad);
                    return tx(cx + rx, cy + ry);
                };
                const corners = [
                    applyTransform(el.x, el.y), applyTransform(el.x + el.w, el.y),
                    applyTransform(el.x + el.w, el.y + el.h), applyTransform(el.x, el.y + el.h)
                ];
                for (let i = 0; i < 4; i++)
                    page.drawLine({ start: corners[i], end: corners[(i + 1) % 4], thickness, color });
                break;
            }
            case 'circle': {
                // SVG circle: Skalierung und Rotation auf Mittelpunkt und Radius anwenden
                const applyTransform = (x, y) => {
                    let dx = (x - cx) * svgScaleX;
                    let dy = (y - cy) * svgScaleY;
                    const rad = -svgRot * Math.PI / 180;
                    const rx = dx * Math.cos(rad) - dy * Math.sin(rad);
                    const ry = dx * Math.sin(rad) + dy * Math.cos(rad);
                    return tx(cx + rx, cy + ry);
                };
                const center = applyTransform(el.cx, el.cy);
                const rPt = el.r * scaleFactor * Math.abs(svgScaleX);
                page.drawEllipse({ x: center.x, y: center.y,
                    xScale: rPt, yScale: rPt,
                    borderColor: color, borderWidth: thickness,
                    color: fillColor });
                break;
            }
            case 'ellipse': {
                const applyTransform = (x, y) => {
                    let dx = (x - cx) * svgScaleX;
                    let dy = (y - cy) * svgScaleY;
                    const rad = -svgRot * Math.PI / 180;
                    const rx = dx * Math.cos(rad) - dy * Math.sin(rad);
                    const ry = dx * Math.sin(rad) + dy * Math.cos(rad);
                    return tx(cx + rx, cy + ry);
                };
                const center = applyTransform(el.cx, el.cy);
                page.drawEllipse({ x: center.x, y: center.y,
                    xScale: el.rx * scaleFactor * Math.abs(svgScaleX), yScale: el.ry * scaleFactor * Math.abs(svgScaleY),
                    borderColor: color, borderWidth: thickness,
                    color: fillColor });
                break;
            }
            case 'path': {
                // TODO: SVG transform auf Pfad anwenden (hier nicht implementiert)
                try {
                    page.drawSvgPath(el.d, {
                        x: pdfX - cx * scaleFactor,
                        y: pdfY + cy * scaleFactor,
                        scale: scaleFactor * svgScaleX, // nur uniform
                        borderColor: color,
                        borderWidth: thickness,
                        color: fillColor
                    });
                } catch (e) {
                    console.warn('[PDF-V] SVG-Path Fehler:', e.message);
                }
                break;
            }
            case 'text': {
                try {
                    const trMatch = (el.transform || '').match(
                        /translate\(\s*([\d.e+-]+)\s*,\s*([\d.e+-]+)\s*\)/i);
                    const scMatch = (el.transform || '').match(
                        /scale\(\s*([\d.e+-]+)\s*[\,\s]\s*([\d.e+-]+)\s*\)/i);
                    const rotMatch = (el.transform || '').match(
                        /rotate\(\s*([\d.e+-]+)\s*\)/i);
                    const txVal = trMatch ? parseFloat(trMatch[1]) : 0;
                    const tyVal = trMatch ? parseFloat(trMatch[2]) : 0;
                    const scX = scMatch ? parseFloat(scMatch[1]) : 1;
                    const scY = scMatch ? parseFloat(scMatch[2]) : -1;
                    const rotDeg = rotMatch ? parseFloat(rotMatch[1]) : 0;

                    const modelX = txVal + (el.tspanX || 0) * scX;
                    const modelY = tyVal + (el.tspanY || 0) * scY;
                    const modelFontSize = el.fontSize * Math.abs(scX);
                    const pdfFontSize = Math.max(0.5, scaleFactor * modelFontSize);
                    const pdfText = el.text || '';
                    const pdfXText = ((modelX - cx) * scaleFactor) + pdfX;
                    const pdfYText = pdfY - ((modelY - cy) * scaleFactor);
                    page.drawText(pdfText, {
                        x: pdfXText,
                        y: pdfYText,
                        size: pdfFontSize,
                        font: typeof font !== 'undefined' ? font : undefined,
                        color: color,
                        rotate: (rotDeg + svgRot) ? window.PDFLib.degrees(-(rotDeg + svgRot)) : undefined
                    });
                } catch (e) {
                    console.warn('[PDF-V] Text Fehler:', e.message);
                }
                break;
            }
        }
    }
}

// ── transform markup path d-string: model coords → absolute PDF coords ───────
// MarkupsCore SVG uses model coordinates (Y↑, via root CSS scale(1,-1)).
// drawSvgPath expects standard SVG (Y↓).
// Strategy (learned from drawStampOnPage): pre-transform EVERY coordinate
// through rotate → translate → model_to_pdf → svgY = pgH - pdfY,
// then call drawSvgPath(d, {x:0, y:pgH, scale:1}).
function transformMarkupPathD(d, txM, tyM, rotDeg, bbox, modelW, modelH, pgW, pgH) {
    const rad = rotDeg * Math.PI / 180;
    const cosR = Math.cos(rad), sinR = Math.sin(rad);

    // local path coord → rotate → translate → model-to-pdf → SVG-Y-flip
    function toSvg(lx, ly) {
        const rx = lx * cosR - ly * sinR;
        const ry = lx * sinR + ly * cosR;
        const pdfX = ((txM + rx - bbox.min.x) / modelW) * pgW;
        const pdfY = ((tyM + ry - bbox.min.y) / modelH) * pgH;
        return pdfX.toFixed(4) + ' ' + (pgH - pdfY).toFixed(4);
    }

    const toks = d.match(/[A-Za-z]|[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g);
    if (!toks) return d;

    let out = '', i = 0;
    let cx = 0, cy = 0, sx = 0, sy = 0; // current + subpath-start (local model)

    while (i < toks.length) {
        const t = toks[i];
        if (!/[A-Za-z]/.test(t)) { i++; continue; }
        const cmd = t; i++;
        const n = [];
        while (i < toks.length && !/[A-Za-z]/.test(toks[i])) n.push(parseFloat(toks[i++]));

        switch (cmd) {
            case 'M':
                for (let j = 0; j < n.length; j += 2) {
                    cx = n[j]; cy = n[j+1];
                    if (j === 0) { sx = cx; sy = cy; }
                    out += (j === 0 ? 'M ' : 'L ') + toSvg(cx, cy) + ' ';
                } break;
            case 'm':
                for (let j = 0; j < n.length; j += 2) {
                    cx += n[j]; cy += n[j+1];
                    if (j === 0) { sx = cx; sy = cy; }
                    out += (j === 0 ? 'M ' : 'L ') + toSvg(cx, cy) + ' ';
                } break;
            case 'L':
                for (let j = 0; j < n.length; j += 2) {
                    cx = n[j]; cy = n[j+1]; out += 'L ' + toSvg(cx, cy) + ' ';
                } break;
            case 'l':
                for (let j = 0; j < n.length; j += 2) {
                    cx += n[j]; cy += n[j+1]; out += 'L ' + toSvg(cx, cy) + ' ';
                } break;
            case 'H':
                for (let j = 0; j < n.length; j++) { cx = n[j]; out += 'L ' + toSvg(cx, cy) + ' '; }
                break;
            case 'h':
                for (let j = 0; j < n.length; j++) { cx += n[j]; out += 'L ' + toSvg(cx, cy) + ' '; }
                break;
            case 'V':
                for (let j = 0; j < n.length; j++) { cy = n[j]; out += 'L ' + toSvg(cx, cy) + ' '; }
                break;
            case 'v':
                for (let j = 0; j < n.length; j++) { cy += n[j]; out += 'L ' + toSvg(cx, cy) + ' '; }
                break;
            case 'C':
                for (let j = 0; j < n.length; j += 6) {
                    out += 'C ' + toSvg(n[j], n[j+1]) + ' ' + toSvg(n[j+2], n[j+3]) + ' ';
                    cx = n[j+4]; cy = n[j+5]; out += toSvg(cx, cy) + ' ';
                } break;
            case 'c':
                for (let j = 0; j < n.length; j += 6) {
                    out += 'C ' + toSvg(cx+n[j], cy+n[j+1]) + ' ' + toSvg(cx+n[j+2], cy+n[j+3]) + ' ';
                    cx += n[j+4]; cy += n[j+5]; out += toSvg(cx, cy) + ' ';
                } break;
            case 'Q':
                for (let j = 0; j < n.length; j += 4) {
                    out += 'Q ' + toSvg(n[j], n[j+1]) + ' ';
                    cx = n[j+2]; cy = n[j+3]; out += toSvg(cx, cy) + ' ';
                } break;
            case 'q':
                for (let j = 0; j < n.length; j += 4) {
                    out += 'Q ' + toSvg(cx+n[j], cy+n[j+1]) + ' ';
                    cx += n[j+2]; cy += n[j+3]; out += toSvg(cx, cy) + ' ';
                } break;
            case 'A':
                for (let j = 0; j < n.length; j += 7) {
                    const arx = (n[j] / modelW * pgW).toFixed(4);
                    const ary = (n[j+1] / modelH * pgH).toFixed(4);
                    out += 'A ' + arx + ' ' + ary + ' ' + (-(n[j+2]+rotDeg)) + ' '
                        + n[j+3] + ' ' + (1 - n[j+4]) + ' ';
                    cx = n[j+5]; cy = n[j+6]; out += toSvg(cx, cy) + ' ';
                } break;
            case 'a':
                for (let j = 0; j < n.length; j += 7) {
                    const arx = (n[j] / modelW * pgW).toFixed(4);
                    const ary = (n[j+1] / modelH * pgH).toFixed(4);
                    out += 'A ' + arx + ' ' + ary + ' ' + (-(n[j+2]+rotDeg)) + ' '
                        + n[j+3] + ' ' + (1 - n[j+4]) + ' ';
                    cx += n[j+5]; cy += n[j+6]; out += toSvg(cx, cy) + ' ';
                } break;
            case 'Z': case 'z':
                out += 'Z '; cx = sx; cy = sy; break;
        }
    }
    return out.trim();
}

// ── drawing markups: Modell→PDF (wie Stamps, Koordinaten einzeln transformiert)
function drawMarkupDirectOnPage(page, svgData, bbox, modelW, modelH, pgW, pgH, colorHex, font) {
    const color = hexToRgb(colorHex || '#ff0000');
    function mToLen(ml, axis) { return axis === 'x' ? (ml / modelW) * pgW : (ml / modelH) * pgH; }

    for (const el of svgData.elements) {
        const sw = Math.max(0.25, mToLen(el.sw || 0.0001, 'x'));
        const hasFill = el.fill && el.fill !== 'none';
        const elColor = color; // Prüfung-Farbe hat Vorrang
        // Prüfung-Farbe auf Fill anwenden (wie _applyStampStyle im Viewer)
        const fillColor = hasFill ? color : undefined;

        if (el.type === 'path') {
            // Parse transform="translate(tx,ty) rotate(deg)"
            const trMatch = (el.transform || '').match(
                /translate\(\s*([\d.e+-]+)\s*,\s*([\d.e+-]+)\s*\)/i);
            const rotMatch = (el.transform || '').match(
                /rotate\(\s*([\d.e+-]+)\s*\)/i);
            const tx = trMatch ? parseFloat(trMatch[1]) : 0;
            const ty = trMatch ? parseFloat(trMatch[2]) : 0;
            const rotDeg = rotMatch ? parseFloat(rotMatch[1]) : 0;

            const transformedD = transformMarkupPathD(
                el.d, tx, ty, rotDeg, bbox, modelW, modelH, pgW, pgH);
            try {
                page.drawSvgPath(transformedD, {
                    x: 0, y: pgH, scale: 1,
                    borderColor: elColor, borderWidth: sw,
                    color: fillColor
                });
            } catch (e) {
                console.warn('[PDF-V] Markup path Fehler:', e.message);
            }
        } else if (el.type === 'text' && font) {
            // MarkupsCore text: transform="translate(tx,ty) rotate(r) scale(sx,sy)"
            // fontSize is in local SVG coords; scale(sx,sy) converts to model units
            // tspan x,y are offsets in the local (pre-transform) coordinate space
            try {
                const trMatch = (el.transform || '').match(
                    /translate\(\s*([\d.e+-]+)\s*,\s*([\d.e+-]+)\s*\)/i);
                const scMatch = (el.transform || '').match(
                    /scale\(\s*([\d.e+-]+)\s*[,\s]\s*([\d.e+-]+)\s*\)/i);
                const rotMatch = (el.transform || '').match(
                    /rotate\(\s*([\d.e+-]+)\s*\)/i);
                const tx = trMatch ? parseFloat(trMatch[1]) : 0;
                const ty = trMatch ? parseFloat(trMatch[2]) : 0;
                const scX = scMatch ? parseFloat(scMatch[1]) : 1;
                const scY = scMatch ? parseFloat(scMatch[2]) : -1;
                const rotDeg = rotMatch ? parseFloat(rotMatch[1]) : 0;

                // Apply tspan offset through the transform scale
                // tspan x,y are in local text space → multiply by scale to get model offset
                const modelX = tx + (el.tspanX || 0) * scX;
                const modelY = ty + (el.tspanY || 0) * scY;

                // Model font size = SVG fontSize × |scaleX|
                const modelFontSize = el.fontSize * Math.abs(scX);
                // PDF font size = model size → PDF points (no aggressive clamp)
                const pdfFontSize = Math.max(0.5, mToLen(modelFontSize, 'x'));

                // Position: model coords → PDF coords
                const pdfX = ((modelX - bbox.min.x) / modelW) * pgW;
                const pdfY = ((modelY - bbox.min.y) / modelH) * pgH;

                page.drawText(el.text, {
                    x: pdfX,
                    y: pdfY,
                    size: pdfFontSize,
                    font,
                    color: color,
                    rotate: rotDeg ? window.PDFLib.degrees(-rotDeg) : undefined
                });
                console.log('[PDF-V] Text:', el.text, '@ PDF', pdfX.toFixed(1), pdfY.toFixed(1),
                            '| fontSize:', pdfFontSize.toFixed(1), 'pt');
            } catch (e) {
                console.warn('[PDF-V] Text Fehler:', e.message);
            }
        }
    }
}

function parseRgbaColor(str) {
    const m = String(str).match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
    if (!m) return window.PDFLib.rgb(1, 0, 0);
    return window.PDFLib.rgb(parseInt(m[1]) / 255, parseInt(m[2]) / 255, parseInt(m[3]) / 255);
}

// ── stamp text label ──────────────────────────────────────────────────────────
function drawStampText(page, text, pdfX, pdfY, stampPdfH, scaleFactor, font) {
    if (!text || !text.trim()) return;
    const fontSize = Math.max(4, Math.min(10, 6 * scaleFactor * 10));
    try {
        const tw = font.widthOfTextAtSize(text.trim(), fontSize);
        page.drawText(text.trim(), {
            x: pdfX - tw / 2,
            y: pdfY - stampPdfH / 2 - fontSize - 2,
            size: fontSize,
            font,
            color: window.PDFLib.rgb(0, 0, 0)
        });
    } catch (e) {
        console.warn('[PDF-V] Text Fehler:', e.message);
    }
}

// ── main vector export ────────────────────────────────────────────────────────
async function exportPdfBlob(viewer, fileName) {
    const PDFLib = await ensurePdfLib();

    // 1. Stamps & Library aus Extension
    const ext     = viewer.getExtension && viewer.getExtension('ElinStampExtension');
    const stamps  = (ext && Array.isArray(ext._stamps)) ? ext._stamps : [];
    const library = ext && ext._library;
    const baseSizePx = (ext && ext._baseSizePx) || 40;
    console.log('[PDF-V] Stamps:', stamps.length, '| Library:', !!(library && library.loaded),
                '| baseSizePx:', baseSizePx);


    // 2. Modell BBox
    const bbox   = viewer.model.getBoundingBox();
    const modelW = bbox.max.x - bbox.min.x;
    const modelH = bbox.max.y - bbox.min.y;
    console.log('[PDF-V] Model:', modelW.toFixed(4), 'x', modelH.toFixed(4));

    // 3. Original-PDF herunterladen (302-Redirect → Browser holt direkt von S3)
    const ctx = getTreeCtx();
    const srcUrl = `/api/pdf/source?hubId=${encodeURIComponent(ctx.hubId)}`
                 + `&projectId=${encodeURIComponent(ctx.projectId)}`
                 + `&itemId=${encodeURIComponent(ctx.itemId)}`
                 + `&versionId=${encodeURIComponent(ctx.versionId)}`;
    console.log('[PDF-V] Lade Original-PDF ...');
    const resp = await fetch(srcUrl, { redirect: 'follow' });
    if (!resp.ok) throw new Error(`PDF-Download fehlgeschlagen: ${resp.status}`);
    const pdfBytes = await resp.arrayBuffer();
    console.log('[PDF-V] PDF geladen:', (pdfBytes.byteLength / 1024).toFixed(0), 'KB');

    // 4. PDF laden
    let pdfDoc;
    try {
        pdfDoc = await PDFLib.PDFDocument.load(pdfBytes, { ignoreEncryption: true });
    } catch (loadErr) {
        console.error('[PDF-V] PDF load Fehler:', loadErr);
        throw new Error('Original-PDF konnte nicht geladen werden: ' + loadErr.message);
    }
    const page   = pdfDoc.getPages()[0];
    const pgW    = page.getWidth();
    const pgH    = page.getHeight();
    console.log('[PDF-V] Seite:', pgW.toFixed(1), 'x', pgH.toFixed(1), 'pt');

    const font = await pdfDoc.embedFont(PDFLib.StandardFonts.Helvetica);
    console.log('[PDF-V] Font eingebettet, starte Stamp-Rendering ...');

    // 5. Stamps zeichnen
    for (let si = 0; si < stamps.length; si++) {
        const s = stamps[si];
        try {
        let svgStr = null;
        if (s.sourceType === 'drawing') {
            svgStr = s.drawingSvg;
        } else if (s.stampKey && library) {
            const def = library.get(s.stampKey);
            svgStr = def && (def.accMarkupSvg || def.svg);
        }
        if (!svgStr) { console.warn('[PDF-V] Kein SVG:', s.stampKey || s.id); continue; }

        const svgData = parseSvgElements(svgStr);
        if (!svgData.viewBox) { console.warn('[PDF-V] Kein viewBox:', s.stampKey || s.id); continue; }

        if (s.sourceType === 'drawing' && s.drawingToolId === 'text') {
            // ── Text-Markups ──────────────────────────────────────────────────
            // Use worldPos (center of text box) + drawingViewBox for positioning.
            // Text content comes from parsed SVG tspan elements.
            const textEls = svgData.elements.filter(e => e.type === 'text');
            const wp = s.worldPos;
            if (textEls.length && wp) {
                const textEl = textEls[0];
                // drawingViewBox: "x y w h" in model units
                const dvb = String(s.drawingViewBox || '').split(/\s+/).map(Number);
                const dvbW = (dvb.length >= 4) ? dvb[2] : 0.01;
                const dvbH = (dvb.length >= 4) ? dvb[3] : 0.003;

                // Font size: proportional to text box height, min 6pt for print
                const textBoxPdfH = (dvbH / modelH) * pgH;
                const pdfFontSize = Math.max(6, textBoxPdfH * 0.7);

                // Position: worldPos is CENTER of text box
                const pdfCx = ((wp.x - bbox.min.x) / modelW) * pgW;
                const pdfCy = ((wp.y - bbox.min.y) / modelH) * pgH;

                // Left-align at text box left edge, vertically center baseline
                const tw = font.widthOfTextAtSize(textEl.text, pdfFontSize);
                const textBoxPdfW = (dvbW / modelW) * pgW;
                const pdfX = pdfCx - textBoxPdfW / 2;
                const pdfY = pdfCy - pdfFontSize * 0.35; // baseline below center

                const textColor = hexToRgb(s.color);
                try {
                    page.drawText(textEl.text, {
                        x: pdfX,
                        y: pdfY,
                        size: pdfFontSize,
                        font,
                        color: textColor
                    });
                    console.log('[PDF-V] TextMarkup:', textEl.text,
                                '@ PDF', pdfX.toFixed(1), pdfY.toFixed(1),
                                '| fontSize:', pdfFontSize.toFixed(1), 'pt');
                } catch (e) {
                    console.warn('[PDF-V] TextMarkup Fehler:', e.message);
                }
            }
        } else if (s.sourceType === 'drawing') {
            // ── Drawing-Markups (path-based: arrow, freehand, rect, cloud) ────
            drawMarkupDirectOnPage(page, svgData, bbox, modelW, modelH, pgW, pgH, s.color, font);
            console.log('[PDF-V] Markup:', s.drawingToolId || s.id, '(direct model→PDF)');
        } else {
            // ── Library-Stamps ────────────────────────────────────────────────
            const wp = s.worldPos || s.dbWorld;
            if (!wp) continue;
            const pdfX = ((wp.x - bbox.min.x) / modelW) * pgW;
            const pdfY = ((wp.y - bbox.min.y) / modelH) * pgH;

            const basePx  = s.baseDisplayWidth || s.baseDisplayHeight || baseSizePx;
            const refZoom = s.referenceZoom || 1;
            const fitZoom = (viewer.container ? viewer.container.clientWidth : 1400) / modelW;
            const stampModelW = (basePx * (fitZoom / refZoom)) / fitZoom;

            const userScale = s.scale || 1;
            const stampPdfW = (stampModelW / modelW) * pgW * userScale;
            const scaleFactor = stampPdfW / svgData.viewBox.w;

        console.log('[PDF-V] Stamp:', s.stampKey || s.drawingToolId || s.id,
                    '@ PDF', pdfX.toFixed(1), pdfY.toFixed(1),
                    '| stampPdfW:', stampPdfW.toFixed(1), 'pt',
                    '| sf:', scaleFactor.toFixed(5), '| rot:', s.rotation || 0);

            drawStampOnPage(page, svgData, pdfX, pdfY, scaleFactor, s.rotation, s.color);
            drawStampText(page, s.text, pdfX, pdfY, stampPdfW, scaleFactor, font);
        }
        } catch (stampErr) {
            console.error(`[PDF-V] Fehler bei Stamp ${si}/${stamps.length} (${s.stampKey || s.drawingToolId || s.id}):`, stampErr);
        }
    }
    console.log('[PDF-V] Alle Stamps gezeichnet.');

    // 6. Speichern
    const resultBytes = await pdfDoc.save();
    console.log('[PDF-V] Ergebnis:', (resultBytes.byteLength / 1024).toFixed(0), 'KB');
    return {
        blob: new Blob([resultBytes], { type: 'application/pdf' }),
        fileName: sanitizeFileName(fileName)
    };
}

// ── save / share ──────────────────────────────────────────────────────────────
async function saveLocally(blob, name) {
    const f = new File([blob], name, { type: 'application/pdf' });
    if (isMobile() && navigator.canShare && navigator.canShare({ files: [f] })) {
        try { await navigator.share({ title: name, files: [f] }); return 'shared'; } catch (e) {}
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = name; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    return 'downloaded';
}

// ── ACC upload ────────────────────────────────────────────────────────────────
async function blobToBase64(blob) {
    const buf = await blob.arrayBuffer(), bytes = new Uint8Array(buf); let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000)
        bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(bin);
}
async function uploadToAcc(ctx, name, blob) {
    const res = await fetch('/api/pdf/upload-version', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...ctx, fileName: name, pdfBase64: await blobToBase64(blob) })
    });
    const p = await res.json().catch(() => ({}));
    if (!res.ok || !p.success) throw new Error(p.message || `ACC-Upload fehlgeschlagen (${res.status}).`);
    return p;
}

// ── button state ──────────────────────────────────────────────────────────────
function setBusy(btn, busy, label) {
    if (!btn) return;
    if (!btn.dataset.defaultLabel) btn.dataset.defaultLabel = btn.textContent || DEFAULT_LABEL;
    btn.disabled = !!busy;
    btn.classList.toggle('is-busy', !!busy);
    btn.textContent = busy ? (label || DEFAULT_LABEL) : btn.dataset.defaultLabel;
}

// ── public API ────────────────────────────────────────────────────────────────
export function initPdfExport({ viewer }) {
    console.log('[PDF-INIT] initPdfExport aufgerufen. viewer:', !!viewer,
                '| #header-actions:', !!document.getElementById('header-actions'));
    const host = document.getElementById('header-actions');
    if (!host) { console.error('[PDF-INIT] #header-actions nicht gefunden!'); return null; }
    if (!viewer) { console.error('[PDF-INIT] kein viewer übergeben!'); return null; }

    const prev = document.getElementById(PDF_BUTTON_ID);
    if (prev) prev.remove();

    const btn = document.createElement('button');
    btn.id = PDF_BUTTON_ID;
    btn.type = 'button';
    btn.className = 'header-btn elin-header-tool-btn';
    btn.textContent = DEFAULT_LABEL;
    btn.dataset.defaultLabel = DEFAULT_LABEL;
    btn.title = 'Original-PDF + ELIN-Stamps als Vektoren zusammenführen';

    btn.addEventListener('click', async e => {
        e.preventDefault(); e.stopPropagation();
        console.log('[PDF] Button clicked.');
        if (!viewer.model) { alert('Es ist noch kein Plan geladen.'); return; }
        const ctx = getTreeCtx();
        if (!isCtxComplete(ctx)) { alert('Bitte zuerst im Baum ein konkretes ACC-Sheet wählen.'); return; }

        // Vor Export: Immer Markups live synchronisieren (auch wenn Panel offen)
        try {
            const elinMarkupExt = viewer.getExtension && viewer.getExtension('ElinMarkupExtension');
            if (elinMarkupExt && typeof elinMarkupExt._syncLiveMarkupsToList === 'function') {
                await elinMarkupExt._syncLiveMarkupsToList();
            }
        } catch (err) {
            console.warn('[PDF-Export] Markup-LiveSync vor Export fehlgeschlagen:', err);
        }

        let saved = '';
        try {
            setBusy(btn, true, 'PDF wird erstellt …');
            const name = resolveFileName(viewer, ctx);
            console.log('[PDF] Exporting:', name);
            const { blob } = await exportPdfBlob(viewer, name);

            setBusy(btn, true, 'PDF wird gespeichert …');
            saved = await saveLocally(blob, name);

            const act = saved === 'shared' ? 'geteilt' : 'gespeichert';

            // ACC Upload optional
            const doUpload = confirm(`PDF lokal ${act}.\n\nAuch als neue Version nach ACC hochladen?`);
            if (doUpload) {
                setBusy(btn, true, 'ACC Upload läuft …');
                const res = await uploadToAcc(ctx, name, blob);
                const msg = res.versionId ? `Neue ACC-Version: ${res.versionId}` : 'Neue ACC-Version erstellt.';
                alert(`PDF nach ACC hochgeladen. ${msg}`);
            }
        } catch (err) {
            console.error('[PDF] Failed:', err);
            alert((err.message || 'PDF konnte nicht erstellt werden.')
                + (saved ? ' (lokale PDF bereits erstellt)' : ''));
        } finally { setBusy(btn, false); }
    });

    host.appendChild(btn);
    console.log('[PDF-INIT] PDF-Button erstellt.');
    return btn;
}
