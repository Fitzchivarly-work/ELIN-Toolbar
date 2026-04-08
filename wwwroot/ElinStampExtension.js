/* global Autodesk, THREE */
/**
 * ELIN Stamp Extension
 * - Loads stamps dynamically from /stamps.json
 * - Stamp picker with search
 * - Place stamps in 2D (DWG/PDF) and 3D
 * - Select (Shift/Ctrl multi-select), drag to move, resize handle to scale
 * - Delete selected stamps (fixed)
 * - Convert selected stamps to ACC Issues (/api/issues/create)
 *
 * Requirements:
 * - stamps.json must be served from /stamps.json (put into wwwroot/stamps.json)
 */

(function () {
  'use strict';

  const elinUi = window.ELIN_UI || {};
  const StampLibrary = window.ELIN_StampLibrary;
  const USE_2D_VECTOR_PIN = !!(window.ELIN_FLAGS && window.ELIN_FLAGS.USE_2D_VECTOR_PIN);
  const DEFAULT_STAMP_COLOR = '#C00000';
  const DEFAULT_STROKE_WIDTH = 15;

  if (!StampLibrary) {
    throw new Error('ELIN_StampLibrary fehlt. Bitte Script-Reihenfolge in index.html prüfen.');
  }

  // ----------------------------- Small utilities -----------------------------
  const clamp = elinUi.clamp || function (v, min, max) { return Math.max(min, Math.min(max, v)); };

  function uid() {
    return 'stamp-' + Date.now().toString(36) + '-' + Math.random().toString(16).slice(2);
  }

  const safeClosest = elinUi.safeClosest || function (el, sel) {
    if (!el || !el.closest) return null;
    return el.closest(sel);
  };

  const bindFloatingPanelDrag = elinUi.bindFloatingPanelDrag || function () { return function () {}; };

  function vecToPlain(v) {
    return { x: Number(v.x) || 0, y: Number(v.y) || 0, z: (typeof v.z === 'number' ? v.z : 0) };
  }

  function plainToVec3(p) {
    if (!p) return new THREE.Vector3(0, 0, 0);
    return new THREE.Vector3(Number(p.x) || 0, Number(p.y) || 0, Number(p.z) || 0);
  }

  function isFinitePoint(p) {
    return p && Number.isFinite(p.x) && Number.isFinite(p.y);
  }

  function angleDegBetweenPoints(cx, cy, px, py) {
    return Math.atan2(py - cy, px - cx) * (180 / Math.PI);
  }

  function tryDecodeBase64ToText(value) {
    const raw = String(value || '').trim();
    if (!raw) return '';
    try {
      const normalized = raw.replace(/-/g, '+').replace(/_/g, '/');
      const pad = normalized.length % 4;
      const padded = pad ? (normalized + '='.repeat(4 - pad)) : normalized;
      return atob(padded);
    } catch (e) {
      return '';
    }
  }

  function normalizeStorageUrn(rawUrn) {
    const raw = String(rawUrn || '').trim();
    if (!raw) return 'unknownUrn';

    let decodedUrl = raw;
    try { decodedUrl = decodeURIComponent(raw); } catch (e) { /* ignore */ }
    if (/^urn:adsk\./i.test(decodedUrl)) return decodedUrl;

    const b64Decoded = tryDecodeBase64ToText(decodedUrl);
    if (/^urn:adsk\./i.test(b64Decoded)) return b64Decoded;

    return decodedUrl;
  }

  /**
   * Extract a tight SVG viewBox from <markup_element> metadata when getBBox fails.
   * Works for text markups whose clip-path prevents reliable DOM measurement.
   */
  function _markupElementMetaViewBox(svgText) {
    try {
      const m = String(svgText || '').match(/<markup_element\b([^>]*)>/i);
      if (!m) return null;
      const attrs = m[1];
      const posMatch = attrs.match(/\bposition="([^"]+)"/i);
      const sizeMatch = attrs.match(/\bsize="([^"]+)"/i);
      if (!posMatch || !sizeMatch) return null;
      const pos = posMatch[1].trim().split(/\s+/).map(Number);
      const sz = sizeMatch[1].trim().split(/\s+/).map(Number);
      if (pos.length < 2 || sz.length < 2) return null;
      const [cx, cy] = pos;
      const [w, h] = sz;
      if (!Number.isFinite(cx) || !Number.isFinite(cy) || !(w > 0) || !(h > 0)) return null;
      /* Generous vertical padding: text glyphs extend above/below the logical line height */
      const padX = Math.max(w * 0.15, 1e-6);
      const padY = Math.max(h * 2.0, w * 0.05, 1e-6);
      return viewBoxToString({ x: cx - w / 2 - padX, y: cy - h / 2 - padY, width: w + 2 * padX, height: h + 2 * padY });
    } catch (_) {
      return null;
    }
  }

  function emptyDrawingCounters() {
    return {
      arrow: 0,
      freehand: 0,
      rectangle: 0,
      cloud: 0,
      text: 0
    };
  }

  function parseViewBoxString(value) {
    const raw = String(value || '').trim();
    if (!raw) return null;
    const parts = raw.split(/[\s,]+/).map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
    return { x: parts[0], y: parts[1], width: parts[2], height: parts[3] };
  }

  function viewBoxToString(box) {
    if (!box) return '0 0 1 1';
    return `${box.x} ${box.y} ${box.width} ${box.height}`;
  }

  function getAspectFitSize(maxSize, width, height, minSize) {
    const safeMax = Math.max(1, Number(maxSize) || 40);
    const safeMin = Math.max(1, Number(minSize) || 8);
    const w = Math.max(1e-6, Number(width) || 1);
    const h = Math.max(1e-6, Number(height) || 1);

    if (w >= h) {
      return {
        width: safeMax,
        height: Math.max(safeMin, safeMax * (h / w))
      };
    }

    return {
      width: Math.max(safeMin, safeMax * (w / h)),
      height: safeMax
    };
  }

  // ----------------------------- Main Extension -----------------------------
  class ElinStampExtension extends Autodesk.Viewing.Extension {
    constructor(viewer, options) {
      super(viewer, options);

      this.options = options || {};

      // Data
      this._library = new StampLibrary(this.options.stampsUrl || '/stamps.json');
      this._stamps = [];
      this._selected = [];
      this._activeStampKey = null;

      // State
      this._placing = false;
      this._dragState = null;
      this._defaultIssueType = 'allgemein';
      this._issueSubtypeOptions = [];
      this._defaultIssueSubtypeId = null;
      this._lastCompleteTreeCtx = null;
      this._pickerPanel = null;
      this._propsPanel = null;
      this._launcherBtn = null;
      this._pruefungLauncherBtn = null;
      this._styleEl = null;
      this._libraryLoading = false;
      this._ignoreNextContainerClick = false;
      this._multiSelectMode = false;
      this._issueSubtypeRequestSeq = 0;
      this._drawingCounters = emptyDrawingCounters();

      // Config
      this._baseSizePx = Number(this.options.baseSizePx) || 40;
      this._minScale = Number(this.options.minScale) || 0.25;
      this._maxScale = Number(this.options.maxScale) || 6;
      this._ctxMenuId = 'elin-stamp-menu';
      this._acc2dYMode = this.options.acc2dYMode || 'bbox-min'; // 'bbox-min' | 'bbox-max-inverted'
      this._acc2dInvertY = this.options.acc2dInvertY !== false;

      // Bound handlers
      this._onCameraChange = () => this._updateAllStamps();
      this._onModelLoaded = () => {
        this._onModelRootLoaded().catch((e) => {
          console.warn('[ELIN] Model load sync failed:', e);
        });
      };
      this._onKeyDownBound = (ev) => this._handleKeyDown(ev);
      this._onTreeContextChangedBound = () => {
        this._loadIssueSubtypeOptions();
      };
      this._onContainerPointerDownCaptureBound = (ev) => this._handleContainerPointerDownCapture(ev);
      this._onContainerPointerUpCaptureBound = () => {
        if (this._ignoreNextContainerClick) this._ignoreNextContainerClick = false;
      };
    }

    load() {
      this._injectStyles();
      this._createLauncherButton();
      this._createPickerPanel();
      this._createPropertiesPanel(); // Prüfungspanel direkt erzeugen (bleibt unsichtbar)
      this._createPruefungLauncherButton();

      this.viewer.addEventListener(Autodesk.Viewing.CAMERA_CHANGE_EVENT, this._onCameraChange);
      this.viewer.addEventListener(Autodesk.Viewing.MODEL_ROOT_LOADED_EVENT, this._onModelLoaded);

      this.viewer.container.addEventListener('pointerdown', this._onContainerPointerDownCaptureBound, true);
      this._onEscapeKeyBound = (ev) => this._onEscapeKey(ev);
      window.addEventListener('keydown', this._onEscapeKeyBound);
      this.viewer.container.addEventListener('pointerup', this._onContainerPointerUpCaptureBound, true);
      window.addEventListener('keydown', this._onKeyDownBound, true);
      window.addEventListener('elin-tree-context-changed', this._onTreeContextChangedBound);

      // Right click menu: keep Autodesk items and add ELIN items
      this.viewer.registerContextMenuCallback(this._ctxMenuId, (menu) => {
        menu.addMenuItem('ELIN: Stempel-Bibliothek öffnen', () => {
          this._togglePicker(true);
          this._ensureLibraryLoaded();
        });

        if (this._selected.length > 0) {
          menu.addMenuItem(`ELIN: ${this._selected.length} Stempel in ACC Aufgabe umwandeln`, () => {
            this._sendSelectedToAcc().catch((e) => {
              console.error(e);
              alert('ACC Fehler: ' + e.message);
            });
          });
          menu.addMenuItem(`ELIN: ${this._selected.length} Stempel löschen`, () => {
            this._deleteSelectedStamps();
          });
        }
      });

      // Initialisiere model-abhaengige Daten erst, wenn das Model wirklich da ist.
      if (this.viewer.model) {
        this._onModelRootLoaded().catch((e) => {
          console.warn('[ELIN] Initial model sync failed:', e);
        });
      }

      return true;
    }

    unload() {
      this.viewer.removeEventListener(Autodesk.Viewing.CAMERA_CHANGE_EVENT, this._onCameraChange);
      this.viewer.removeEventListener(Autodesk.Viewing.MODEL_ROOT_LOADED_EVENT, this._onModelLoaded);

      try { this.viewer.unregisterContextMenuCallback(this._ctxMenuId); } catch (e) { /* ignore */ }

      this.viewer.container.removeEventListener('pointerdown', this._onContainerPointerDownCaptureBound, true);
      if (this._onEscapeKeyBound) window.removeEventListener('keydown', this._onEscapeKeyBound);
      this.viewer.container.removeEventListener('pointerup', this._onContainerPointerUpCaptureBound, true);
      window.removeEventListener('keydown', this._onKeyDownBound, true);
      window.removeEventListener('elin-tree-context-changed', this._onTreeContextChangedBound);

      this._clearSelection();
      this._clearAllStampsDom();

      if (this._pickerPanel) { this._pickerPanel.remove(); this._pickerPanel = null; }
      if (this._propsPanel) { this._propsPanel.remove(); this._propsPanel = null; }
      if (this._launcherBtn) { this._launcherBtn.remove(); this._launcherBtn = null; }
      if (this._styleEl) { this._styleEl.remove(); this._styleEl = null; }

      if (this.viewer && this.viewer.canvas) this.viewer.canvas.style.cursor = 'default';
      return true;
    }

    // -------------------- Helpers (keine externen Imports nötig) --------------------
    _toInt(n, fallback) {
      const v = Number(n);
      return Number.isFinite(v) ? Math.round(v) : (fallback || 0);
    }

    _is2DModel() {
      const model = this.viewer && this.viewer.model;
      if (!model) return false;
      
      // Methode 1: is2d() Funktion
      try {
        if (typeof model.is2d === 'function') {
          const result = model.is2d();
          console.log('[ELIN] 2D Detection (model.is2d):', result);
          return !!result;
        }
      } catch (e) { /* ignore */ }
      
      // Methode 2: getData().is2d
      const data = model.getData && model.getData();
      if (data && typeof data.is2d === 'boolean') {
        console.log('[ELIN] 2D Detection (getData):', data.is2d);
        return data.is2d;
      }
      
      // Methode 3: Fallback über geometry type
      try {
        const geom = this.viewer.model.getGeometryList && this.viewer.model.getGeometryList();
        if (geom && geom.is2d !== undefined) {
          console.log('[ELIN] 2D Detection (geometry):', geom.is2d);
          return !!geom.is2d;
        }
      } catch (e) { /* ignore */ }
      
      console.warn('[ELIN] 2D Detection failed - assuming 3D');
      return false;
    }

    _getAcc2DPosition(worldPos) {
      const model = this.viewer && this.viewer.model;
      if (!model) return this._toPlainPos(worldPos);

      const m = this._get2DSheetMetrics();
      if (!m || !m.valid) return this._toPlainPos(worldPos);

      const clamp01 = (n) => Math.max(0, Math.min(1, n));
      const toPrecise = (n) => {
        const v = Number(n);
        if (!Number.isFinite(v)) return 0;
        return Math.round(v * 1000) / 1000;
      };

      const nxRaw = (Number(worldPos.x) - m.minX) / m.width;
      const nyRaw = (Number(worldPos.y) - m.minY) / m.height;
      const nx = clamp01(nxRaw);
      const nyModel = clamp01(nyRaw);

      const xAbs = nx * m.pageWidth;
      const yAbs = nyModel * m.pageHeight;
      return { x: toPrecise(xAbs), y: toPrecise(yAbs), z: 0 };
    }

    _getAcc2DNormalizedPosition(worldPos) {
      const m = this._get2DSheetMetrics();
      if (!m || !m.valid) return { x: 0, y: 0, z: 0 };

      const clamp01 = (n) => Math.max(0, Math.min(1, n));
      const nxRaw = (Number(worldPos.x) - m.minX) / m.width;
      const nyRaw = (Number(worldPos.y) - m.minY) / m.height;
      const nx = clamp01(nxRaw);
      const nyModel = clamp01(nyRaw);

      return {
        x: Math.round(nx * 1000000) / 1000000,
        y: Math.round(nyModel * 1000000) / 1000000,
        z: 0
      };
    }

    _get2DSheetMetrics() {
      const model = this.viewer && this.viewer.model;
      if (!model) return null;

      const data = model.getData && model.getData();
      const md = data && data.metadata ? data.metadata : {};

      const bbox = (data && data.bbox) || (model.getBoundingBox && model.getBoundingBox()) || null;
      if (!bbox || !bbox.min || !bbox.max) return null;

      const minX = Number(bbox.min.x);
      const minY = Number(bbox.min.y);
      const maxX = Number(bbox.max.x);
      const maxY = Number(bbox.max.y);
      const width = maxX - minX;
      const height = maxY - minY;

      const pageW = Number(md.page_width || md.pageWidth || md.width || md.sheetWidth || width);
      const pageH = Number(md.page_height || md.pageHeight || md.height || md.sheetHeight || height);

      return {
        valid: Number.isFinite(minX) && Number.isFinite(minY)
          && Number.isFinite(width) && width > 0
          && Number.isFinite(height) && height > 0
          && Number.isFinite(pageW) && pageW > 0
          && Number.isFinite(pageH) && pageH > 0,
        minX,
        minY,
        width,
        height,
        pageWidth: pageW,
        pageHeight: pageH
      };
    }

    _toPlainPos(v) {
      if (!v) return { x: 0, y: 0, z: 0 };
      return { x: Number(v.x) || 0, y: Number(v.y) || 0, z: Number(v.z) || 0 };
    }

    /**
     * Berechnet den aktuellen Zoom-Faktor (Pixel pro Welteinheit).
     * Wird für absolute Skalierung in 2D verwendet.
     * @returns {number} Pixel pro Welteinheit
     */
    _getCurrentZoomFactor() {
      try {
        // Zwei Punkte im Welt-Koordinatensystem (100 Einheiten auseinander)
        const worldP1 = new THREE.Vector3(0, 0, 0);
        const worldP2 = new THREE.Vector3(100, 0, 0);

        // In Bildschirm-Koordinaten konvertieren
        const screenP1 = this.viewer.worldToClient(worldP1);
        const screenP2 = this.viewer.worldToClient(worldP2);

        if (!screenP1 || !screenP2 || !Number.isFinite(screenP1.x) || !Number.isFinite(screenP2.x)) {
          return 1; // Fallback
        }

        // Pixel-Distanz
        const dx = screenP2.x - screenP1.x;
        const dy = screenP2.y - screenP1.y;
        const pixelDist = Math.sqrt(dx * dx + dy * dy);

        // Pixel pro Welteinheit (100 Welteinheiten = pixelDist Pixel)
        return pixelDist / 100;
      } catch (e) {
        console.warn('[ELIN] Zoom factor calculation failed:', e);
        return 1;
      }
    }

    async _ensureLibraryLoaded() {
      if (this._library.loaded || this._libraryLoading) {
        this._refreshLibraryUI();
        return this._library.loaded;
      }

      this._libraryLoading = true;
      this._refreshLibraryUI('Lade stamps.json …');
      try {
        const ok = await this._library.load();
        if (!ok && this._library.error) {
          console.error('ELIN: stamps.json konnte nicht geladen werden', this._library.error);
        } else {
          this._rerenderAllStampSvgs();
          if (!this._activeStampKey && this._library.list.length > 0) {
            this._activeStampKey = this._library.list[0].key;
          }
        }
      } finally {
        this._libraryLoading = false;
        this._refreshLibraryUI();
      }
      return this._library.loaded;
    }

    _rerenderAllStampSvgs() {
      for (const s of this._stamps) {
        if (s.sourceType === 'drawing') {
          s.label = s.label || ('Zeichnung: ' + (s.drawingToolId || 'Markierung'));
        } else {
          const def = this._library.get(s.stampKey);
          s.label = def ? (def.label || '') : (s.label || '');
        }
        this._refreshStampHtml(s);
      }
    }

    _normalizeDrawingCounters(raw) {
      const base = emptyDrawingCounters();
      const src = (raw && typeof raw === 'object') ? raw : {};
      for (const key of Object.keys(base)) {
        const value = Number(src[key]);
        base[key] = Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
      }
      return base;
    }

    _inferDrawingCountersFromStamps(stamps) {
      const counters = emptyDrawingCounters();
      const list = Array.isArray(stamps) ? stamps : [];

      for (const stamp of list) {
        if (!stamp || stamp.sourceType !== 'drawing') continue;
        const toolId = String(stamp.drawingToolId || '').trim();
        if (!Object.prototype.hasOwnProperty.call(counters, toolId)) continue;

        const label = String(stamp.label || '').trim();
        const match = label.match(/(\d+)\s*$/);
        const index = match ? parseInt(match[1], 10) : 0;
        if (Number.isFinite(index) && index > counters[toolId]) {
          counters[toolId] = index;
        }
      }

      return counters;
    }

    getDrawingCounters() {
      return { ...this._drawingCounters };
    }

    setDrawingCounters(counters, save) {
      this._drawingCounters = this._normalizeDrawingCounters(counters);
      if (save) this._saveStampsToServer();
    }

    _measureDrawingViewBox(svgText, fallbackViewBox) {
      const src = String(svgText || '').trim();
      if (!src) return String(fallbackViewBox || '0 0 1 1');

      /* Strip clip-path attributes before DOM measurement so getBBox() returns the actual
         glyph extents. MarkupsCore uses clip-path to restrict the editing hit-area which
         creates a tiny clip window that breaks measurement for text markups. */
      const strippedSrc = src.replace(/\s*clip-path="[^"]*"/gi, '');

      let parsed;
      try {
        parsed = new DOMParser().parseFromString(strippedSrc, 'image/svg+xml');
      } catch (_) {
        return String(fallbackViewBox || '0 0 1 1');
      }

      const root = parsed && parsed.documentElement;
      if (!root || String(root.nodeName || '').toLowerCase() === 'parsererror') {
        return String(fallbackViewBox || '0 0 1 1');
      }

      const tempSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      for (const attr of Array.from(root.attributes || [])) {
        if (attr && attr.name) tempSvg.setAttribute(attr.name, attr.value);
      }

      if (!tempSvg.getAttribute('viewBox')) {
        const fallback = parseViewBoxString(fallbackViewBox);
        if (fallback) tempSvg.setAttribute('viewBox', viewBoxToString(fallback));
      }

      tempSvg.style.position = 'absolute';
      tempSvg.style.left = '-10000px';
      tempSvg.style.top = '-10000px';
      tempSvg.style.width = '1000px';
      tempSvg.style.height = '1000px';
      tempSvg.style.visibility = 'hidden';
      tempSvg.style.pointerEvents = 'none';
      tempSvg.style.overflow = 'visible';

      const topLevelGraphics = [];
      for (const child of Array.from(root.childNodes || [])) {
        const clone = document.importNode(child, true);
        tempSvg.appendChild(clone);
        if (clone.nodeType === 1) {
          const tag = String(clone.nodeName || '').toLowerCase();
          if (!['metadata', 'defs', 'clippath', 'title', 'desc', 'style'].includes(tag)) {
            topLevelGraphics.push(clone);
          }
        }
      }

      document.body.appendChild(tempSvg);
      try {
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        let maxStroke = 0;

        for (const node of topLevelGraphics) {
          if (!node || typeof node.getBBox !== 'function') continue;
          let box;
          try {
            box = node.getBBox();
          } catch (_) {
            continue;
          }
          if (!box || !Number.isFinite(box.x) || !Number.isFinite(box.y) || !Number.isFinite(box.width) || !Number.isFinite(box.height)) continue;

          minX = Math.min(minX, box.x);
          minY = Math.min(minY, box.y);
          maxX = Math.max(maxX, box.x + box.width);
          maxY = Math.max(maxY, box.y + box.height);

          const stroked = node.querySelectorAll ? node.querySelectorAll('[stroke-width]') : [];
          const ownStroke = Number(node.getAttribute && node.getAttribute('stroke-width'));
          if (Number.isFinite(ownStroke)) maxStroke = Math.max(maxStroke, ownStroke);
          for (const el of Array.from(stroked || [])) {
            const sw = Number(el.getAttribute('stroke-width'));
            if (Number.isFinite(sw)) maxStroke = Math.max(maxStroke, sw);
          }
        }

        if (!Number.isFinite(minX) || !Number.isFinite(minY) || !Number.isFinite(maxX) || !Number.isFinite(maxY)) {
           /* Even with clip-path stripped getBBox can fail for text (off-screen fonts, etc.).
             Fall back to parsing position+size from <markup_element> metadata. */
           const metaVb = _markupElementMetaViewBox(src);
           if (metaVb) return metaVb;
           return String(fallbackViewBox || tempSvg.getAttribute('viewBox') || '0 0 1 1');
        }

        const width = Math.max(1e-6, maxX - minX);
        const height = Math.max(1e-6, maxY - minY);
        const pad = Math.max(maxStroke * 1.5, Math.max(width, height) * 0.04, 1e-6);
        return viewBoxToString({
          x: minX - pad,
          y: minY - pad,
          width: width + (pad * 2),
          height: height + (pad * 2)
        });
      } finally {
        tempSvg.remove();
      }
    }

    _normalizeDrawingStampData(data) {
      if (!data || data.sourceType !== 'drawing') return data;
      const normalizedViewBox = this._measureDrawingViewBox(data.drawingSvg || '', data.drawingViewBox || '');
      const parsedViewBox = parseViewBoxString(normalizedViewBox);

      /* Aspect-fit fallback (used when projection isn't available) */
      const aspectFit = parsedViewBox
        ? getAspectFitSize(this._baseSizePx, parsedViewBox.width, parsedViewBox.height, 8)
        : { width: this._baseSizePx, height: this._baseSizePx };

      /* For loaded stamps data.baseDisplayWidth/Height are already stored → keep them.
         For brand-new stamps (no stored value), compute from world-to-screen projection
         of the precisely measured viewBox so the stamp matches the drawn markup exactly. */
      let resolvedWidth = Number(data.baseDisplayWidth) || 0;
      let resolvedHeight = Number(data.baseDisplayHeight) || 0;

      if ((!resolvedWidth || !resolvedHeight) && parsedViewBox && this.viewer) {
        try {
          const p1 = this.viewer.worldToClient(
            new THREE.Vector3(parsedViewBox.x, parsedViewBox.y, 0)
          );
          const p2 = this.viewer.worldToClient(
            new THREE.Vector3(parsedViewBox.x + parsedViewBox.width, parsedViewBox.y + parsedViewBox.height, 0)
          );
          if (p1 && p2 && Number.isFinite(p1.x) && Number.isFinite(p2.x)) {
            const pw = Math.abs(p2.x - p1.x);
            const ph = Math.abs(p2.y - p1.y);
            if (pw > 0 && ph > 0) {
              resolvedWidth = Math.max(8, pw);
              resolvedHeight = Math.max(8, ph);
            }
          }
        } catch (_) {}
      }

      return {
        ...data,
        drawingViewBox: normalizedViewBox,
        baseDisplayWidth: resolvedWidth || aspectFit.width,
        baseDisplayHeight: resolvedHeight || aspectFit.height
      };
    }

    _applyStampStyle(svgText, stampColor, strokeWidth, options) {
      const svg = String(svgText || '');
      const opts = (options && typeof options === 'object') ? options : {};
      const preserveStrokeWidth = !!opts.preserveStrokeWidth;
      let out = svg;

      if (stampColor) {
        out = out.replace(/stroke=(["'])(?!none\b)[^"']+\1/gi, `stroke="${stampColor}"`);
        out = out.replace(/fill=(["'])(?!none\b|url\()[^"']+\1/gi, `fill="${stampColor}"`);
        out = out.replace(/style=(["'])([^"']*)\1/gi, (match, quote, styleText) => {
          const updated = String(styleText || '')
            .replace(/stroke\s*:\s*[^;]+/gi, `stroke:${stampColor}`)
            .replace(/fill\s*:\s*(?!none\b|url\()[^;]+/gi, `fill:${stampColor}`);
          return `style=${quote}${updated}${quote}`;
        });
      }

      if (!preserveStrokeWidth && typeof strokeWidth === 'number' && Number.isFinite(strokeWidth)) {
        out = out.replace(/stroke-width=(["'])[0-9.]+\1/gi, `stroke-width="${strokeWidth}"`);
      }

      return out;
    }

    _refreshStampHtml(stamp) {
      if (!stamp || !stamp.el) return;
      const body = stamp.el.querySelector('.elin-stamp__body');
      if (!body) return;
      if (stamp.sourceType === 'drawing') {
        body.innerHTML = this._getDrawingBodySvgHtml(stamp);
      } else {
        const def = this._library.get(stamp.stampKey);
        body.innerHTML = this._getStampBodySvgHtml(def, stamp.color, stamp.strokeWidth);
      }
    }

    _getStampBodySvgHtml(def, stampColor, strokeWidth) {
      if (def) {
        const colorizedSvg = this._applyStampStyle(def.svg, stampColor, strokeWidth);
        return `<svg class="elin-stamp__svg" viewBox="${def.viewBox}" xmlns="http://www.w3.org/2000/svg">${colorizedSvg}</svg>`;
      }
      return `<svg class="elin-stamp__svg" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
        <rect x="5" y="5" width="90" height="90" fill="none" stroke="#ff0000" stroke-width="5"/>
        <text x="50" y="58" text-anchor="middle" font-size="16" fill="#ff0000">NO LIB</text>
      </svg>`;
    }

    /* Generate SVG HTML for a drawing-type stamp (sourceType === 'drawing') */
    _getDrawingBodySvgHtml(stamp) {
      const svg = String(stamp.drawingSvg || '').trim();
      if (!svg) {
        return `<svg class="elin-stamp__svg" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
          <text x="50" y="55" text-anchor="middle" font-size="12" fill="#999">Leer</text></svg>`;
      }
      const styled = this._applyStampStyle(svg, stamp.color, stamp.strokeWidth, { preserveStrokeWidth: true });
      const openMatch = styled.match(/<svg\b([^>]*)>/i);
      const innerMatch = styled.match(/<svg\b[^>]*>([\s\S]*?)<\/svg>\s*$/i);
      if (innerMatch) {
        const vb = stamp.drawingViewBox || '0 0 1 1';
        const attrText = openMatch ? String(openMatch[1] || '') : '';
        const styleMatch = attrText.match(/\bstyle=(["'])([^"']*)\1/i);
              /* Remove clip-path from rendered content – the clip was for MarkupsCore editing hit-area
                only. In stamp context the SVG viewBox boundary provides sufficient clipping. */
              const innerNoClip = innerMatch[1].replace(/\s*clip-path="[^"]*"/gi, '');
        let preservedStyle = '';
        if (styleMatch) {
          const declarations = String(styleMatch[2] || '')
            .split(';')
            .map((part) => part.trim())
            .filter(Boolean)
            .filter((part) => /^transform\s*:|^transform-origin\s*:/i.test(part));
          preservedStyle = declarations.join('; ');
        }
        const styleAttr = preservedStyle ? ` style="${preservedStyle}"` : '';
        return `<svg class="elin-stamp__svg" viewBox="${vb}" xmlns="http://www.w3.org/2000/svg"${styleAttr}>${innerNoClip}</svg>`;
      }
      const vb = stamp.drawingViewBox || '0 0 1 1';
      return `<svg class="elin-stamp__svg" viewBox="${vb}" xmlns="http://www.w3.org/2000/svg">${styled}</svg>`;
    }

    // ----------------------------- UI: launcher button -----------------------------
    _createLauncherButton() {
      const host = document.getElementById('header-actions');
      if (!host) return;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'header-btn elin-header-tool-btn elin-launcher-btn';
      btn.textContent = 'ELIN Stempel';
      btn.title = 'Stempel-Bibliothek öffnen';

      btn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        // Toggle placing mode directly from the launcher button on tablet.
        if (this._placing) {
          this._setPlacingMode(false);
          this._activeStampKey = null;
          if (this._pickerPanel && this._pickerPanel.style.display !== 'none') this._togglePicker(false);
          return;
        }

        this._togglePicker();
        this._ensureLibraryLoaded();
      });

      host.appendChild(btn);
      this._launcherBtn = btn;
    }

    // ----------------------------- UI: Prüfung launcher button -----------------------------
    _createPruefungLauncherButton() {
      const host = document.getElementById('header-actions');
      if (!host) return;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'header-btn elin-header-tool-btn elin-launcher-btn';
      btn.textContent = 'ELIN Prüfung';
      btn.title = 'Prüfungs-Panel öffnen';

      btn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this._togglePropertiesPanel();
      });

      host.appendChild(btn);
      this._pruefungLauncherBtn = btn;
    }

    _togglePropertiesPanel(forceOpen) {
      if (!this._propsPanel) return;

      const open = (typeof forceOpen === 'boolean') ? forceOpen : (this._propsPanel.style.display === 'none');
      this._propsPanel.style.display = open ? 'flex' : 'none';
      this._propsPanel.style.zIndex = open ? '10010' : '';
      if (this._pruefungLauncherBtn) this._pruefungLauncherBtn.style.display = open ? 'none' : '';

      if (open) {
        this._propsPanel.classList.remove('is-collapsed');
        if (this._propsPanel.style.left === '' && this._propsPanel.style.right === '') {
          this._propsPanel.style.position = 'fixed';
          this._propsPanel.style.top = '80px';
          this._propsPanel.style.left = 'auto';
          this._propsPanel.style.right = '40px';
        }
      }
    }

    // ----------------------------- UI: picker panel -----------------------------
    _createPickerPanel() {
      const panel = document.createElement('div');
      panel.className = 'elin-stamp-picker';
      panel.style.display = 'none';

      panel.innerHTML = `
        <div class="elin-stamp-picker__header">
          <div class="elin-stamp-picker__title">ELIN Stempel-Bibliothek</div>
          <div class="elin-stamp-picker__header-actions">
            <button class="elin-btn" data-action="reload">Neu laden</button>
            <button class="elin-btn elin-btn--ghost" data-action="close">✕</button>
          </div>
        </div>

        <div class="elin-stamp-picker__body">
          <input class="elin-input" type="text" placeholder="Suche (Key/Label) …" data-role="search" />
          <div class="elin-stamp-picker__meta" data-role="meta"></div>
          <div class="elin-stamp-picker__list" data-role="list"></div>
        </div>

        <div class="elin-stamp-picker__footer">
          <div class="elin-stamp-picker__hint">
            <b>Platzieren:</b> Stempel wählen → Klick im Viewer.<br/>
            <b>Move:</b> Drag am Stempel. <b>Scale/Rotation:</b> über Eigenschaften-Panel.<br/>
            <b>Multi-Select:</b> Shift (additiv) / Ctrl (toggle).
          </div>
        </div>
      `;

      panel.addEventListener('click', (ev) => {
        const closeBtn = safeClosest(ev.target, 'button[data-action="close"]');
        const reloadBtn = safeClosest(ev.target, 'button[data-action="reload"]');
        const header = safeClosest(ev.target, '.elin-stamp-picker__header');

        if (closeBtn) {
          ev.preventDefault();
          ev.stopPropagation();
          this._togglePicker(false);
          return;
        }

        if (reloadBtn) {
          ev.preventDefault();
          ev.stopPropagation();
          this._library.loaded = false;
          this._library.error = null;
          this._ensureLibraryLoaded();
          return;
        }

        // Minimieren/Maximieren bei Klick auf Header (außer Buttons)
        if (header && !safeClosest(ev.target, 'button')) {
          ev.preventDefault();
          ev.stopPropagation();
          panel.classList.toggle('is-collapsed');
          return;
        }
      });

      const search = panel.querySelector('[data-role="search"]');
      search.addEventListener('input', () => this._refreshLibraryUI());

      // Panel initial an eine feste Position setzen (wie Prüfungspanel)
      panel.style.position = 'fixed';
      panel.style.top = '80px';
      panel.style.left = 'auto';
      panel.style.right = '40px';
     
      this.viewer.container.appendChild(panel);
      this._pickerPanel = panel;
      // Drag-Logik für das Stempel-Panel (über Header)
      bindFloatingPanelDrag(panel, panel.querySelector('.elin-stamp-picker__header'), {
        constrainToViewport: true,
        avoidTopSelector: '#header',
        avoidLeftSelector: '#sidebar'
      });
    }

    _togglePicker(forceOpen) {
      if (!this._pickerPanel) return;
      const open = (typeof forceOpen === 'boolean') ? forceOpen : (this._pickerPanel.style.display === 'none');
      this._pickerPanel.style.display = open ? 'flex' : 'none';
      if (this._launcherBtn) this._launcherBtn.style.display = open ? 'none' : '';

      if (open) {
        // Always set picker panel to default position when opening
        this._pickerPanel.style.position = 'fixed';
        this._pickerPanel.style.top = '80px';
        this._pickerPanel.style.left = 'auto';
        this._pickerPanel.style.right = '40px';
        // Debug-Log für Panel-Position
        setTimeout(() => {
          const rect = this._pickerPanel.getBoundingClientRect();
          console.log('[ELIN DEBUG] PickerPanel style.left:', this._pickerPanel.style.left, 'offsetLeft:', this._pickerPanel.offsetLeft, 'getBoundingClientRect.left:', rect.left);
        }, 100);
        const input = this._pickerPanel.querySelector('[data-role="search"]');
        if (input) input.focus();
        this._refreshLibraryUI();
      }
    }

    _refreshLibraryUI(statusText) {
      if (!this._pickerPanel) return;

      const meta = this._pickerPanel.querySelector('[data-role="meta"]');
      const listEl = this._pickerPanel.querySelector('[data-role="list"]');
      const q = ((this._pickerPanel.querySelector('[data-role="search"]') || {}).value || '').trim();

      listEl.innerHTML = '';

      if (statusText) {
        meta.textContent = statusText;
        return;
      }

      if (!this._library.loaded) {
        meta.textContent = this._library.error ? `Fehler: ${this._library.error.message}` : 'Lade stamps.json …';
        return;
      }

      const results = this._library.search(q, 160);
      meta.textContent = `${results.length} Treffer${q ? ` für „${q}“` : ''}`;

      for (const def of results) {
        const row = document.createElement('button');
        row.className = 'elin-stamp-item';
        row.type = 'button';
        row.dataset.key = def.key;
        if (def.key === this._activeStampKey) row.classList.add('is-active');

        row.innerHTML = `
          <span class="elin-stamp-item__preview">
            <svg viewBox="${def.viewBox}" xmlns="http://www.w3.org/2000/svg">${def.svg}</svg>
          </span>
          <span class="elin-stamp-item__text">
            <span class="elin-stamp-item__key">${def.key}</span>
            <span class="elin-stamp-item__label">${def.label || ''}</span>
          </span>
          <span class="elin-stamp-item__action">Platzieren</span>
        `;

        row.addEventListener('click', (ev) => {
          ev.preventDefault();
          ev.stopPropagation();

          this._activeStampKey = def.key;
          this._setPlacingMode(true);
          this._togglePicker(false);
        });

        listEl.appendChild(row);
      }

      if (results.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'elin-stamp-picker__empty';
        empty.textContent = 'Keine Stempel gefunden.';
        listEl.appendChild(empty);
      }
    }

    _setPlacingMode(on) {
      this._placing = !!on;
      if (this.viewer && this.viewer.canvas) {
        this.viewer.canvas.style.cursor = this._placing ? 'crosshair' : 'default';
      }
      if (this._launcherBtn) {
        this._launcherBtn.classList.toggle('is-placing', this._placing);
        this._launcherBtn.title = this._placing ? 'Platzierungsmodus abbrechen' : 'Stempel-Bibliothek öffnen';
      }
    }

    _onEscapeKey(ev) {
      if (ev.key === 'Escape' && this._placing) {
        this._setPlacingMode(false);
        this._activeStampKey = null;
      }
    }

    _setMultiSelectMode(on) {
      this._multiSelectMode = !!on;
      if (!this._propsPanel) return;

      const btn = this._propsPanel.querySelector('[data-action="multiselect"]');
      if (!btn) return;

      btn.classList.toggle('is-active', this._multiSelectMode);
      btn.setAttribute('aria-pressed', String(this._multiSelectMode));
      btn.textContent = this._multiSelectMode ? 'Mehrfachauswahl: An' : 'Mehrfachauswahl';
    }

    // ----------------------------- UI: properties panel -----------------------------
    _createPropertiesPanel() {
      const panel = document.createElement('div');
      panel.className = 'elin-properties-panel is-collapsed';
      panel.style.display = 'none';

      panel.innerHTML = `
        <div class="elin-properties-panel__header" data-role="paneldrag">
          <div class="elin-properties-panel__title">ELIN Prüfung</div>
          <div class="elin-properties-panel__header-actions">
            <button class="elin-btn elin-btn--toggle" type="button" data-action="multiselect" aria-pressed="false">Mehrfachauswahl</button>
            <button class="elin-btn elin-btn--ghost" data-action="close">✕</button>
          </div>
        </div>
        <div class="elin-properties-panel__content">

        <div class="elin-properties-panel__row">
          <div class="elin-properties-panel__label">Selektiert</div>
          <div class="elin-properties-panel__value" data-role="selcount">0</div>
        </div>

        <div class="elin-properties-panel__row">
          <div class="elin-properties-panel__label">ACC Typ</div>
          <select class="elin-select" data-role="issuetype"></select>
        </div>

        <div class="elin-properties-panel__row">
          <div class="elin-properties-panel__label">Status-Farbe</div>
          <select class="elin-select" data-role="stampcolor">
            <option value="#00B050">OK</option>
            <option value="#C00000" selected>Korrektur</option>
            <option value="#FFC000">Aufpassen</option>
            <option value="#000000">Zurück</option>
          </select>
        </div>

        <div class="elin-properties-panel__row">
          <div class="elin-properties-panel__label">Text</div>
          <input class="elin-input" type="text" placeholder="Optionaler Text..." data-role="stamptext" />
        </div>

        <div class="elin-properties-panel__row">
          <div class="elin-properties-panel__label">Skalierung</div>
          <input class="elin-range" type="range" min="0.25" max="6" step="0.05" value="1" data-role="scale" />
        </div>

        <div class="elin-properties-panel__row">
          <div class="elin-properties-panel__label">Liniendicke</div>
          <input class="elin-range" type="range" min="1" max="50" step="1" value="15" data-role="strokewidth" />
        </div>

        <div class="elin-properties-panel__row">
          <div class="elin-properties-panel__label">Rotation</div>
          <input class="elin-range" type="range" min="0" max="360" step="1" value="0" data-role="rotation" />
        </div>

        <div class="elin-properties-panel__actions">
          <button class="elin-btn" data-action="acc">In ACC Aufgabe umwandeln</button>
          <button class="elin-btn elin-btn--danger" data-action="del">Löschen</button>
        </div>
        </div>
      `;

      panel.addEventListener('click', (ev) => {
        const accBtn = safeClosest(ev.target, 'button[data-action="acc"]');
        const delBtn = safeClosest(ev.target, 'button[data-action="del"]');
        const multiBtn = safeClosest(ev.target, 'button[data-action="multiselect"]');
        const closeBtn = safeClosest(ev.target, 'button[data-action="close"]');
        const header = safeClosest(ev.target, '.elin-properties-panel__header');

        if (closeBtn) {
          ev.preventDefault();
          ev.stopPropagation();
          this._togglePropertiesPanel(false);
          return;
        }

        if (header && !safeClosest(ev.target, 'button')) {
          ev.preventDefault();
          ev.stopPropagation();
          const isCollapsed = panel.classList.toggle('is-collapsed');
          return;
        }

        if (multiBtn) {
          ev.preventDefault();
          ev.stopPropagation();
          this._setMultiSelectMode(!this._multiSelectMode);
          return;
        }

        if (accBtn) {
          ev.preventDefault();
          ev.stopPropagation();
          this._sendSelectedToAcc().catch((e) => {
            console.error(e);
            alert('ACC Fehler: ' + e.message);
          });
          return;
        }

        if (delBtn) {
          ev.preventDefault();
          ev.stopPropagation();
          this._deleteSelectedStamps();
        }
      });

  panel.style.position = 'fixed';
  panel.style.top = '80px';
  panel.style.left = 'auto';
  panel.style.right = '40px';

      bindFloatingPanelDrag(panel, panel.querySelector('[data-role="paneldrag"]'), {
        constrainToViewport: true,
        avoidTopSelector: '#header',
        avoidLeftSelector: '#sidebar'
      });

      const issueTypeSel = panel.querySelector('[data-role="issuetype"]');
      issueTypeSel.innerHTML = '<option value="">Lade aktive ACC Subtypes ...</option>';
      issueTypeSel.addEventListener('change', () => {
        const v = issueTypeSel.value;
        if (!v) return;
        this._defaultIssueSubtypeId = v;
        for (const s of this._selected) s.issueSubtypeId = v;
        this._saveStampsToServer();
      });

      const colorSel = panel.querySelector('[data-role="stampcolor"]');
      colorSel.addEventListener('change', () => {
        const v = colorSel.value || DEFAULT_STAMP_COLOR;
        for (const s of this._selected) {
          s.color = v;
          this._refreshStampHtml(s);
          this._updateStampTextDom(s);
        }
        this._saveStampsToServer();
      });

      const textInput = panel.querySelector('[data-role="stamptext"]');
      textInput.addEventListener('keydown', (ev) => {
        ev.stopPropagation();
      });
      textInput.addEventListener('input', () => {
        const v = String(textInput.value || '');
        for (const s of this._selected) {
          s.text = v;
          this._updateStampTextDom(s);
        }
        this._saveStampsToServer();
      });

      const scaleRange = panel.querySelector('[data-role="scale"]');
      scaleRange.addEventListener('input', () => {
        const v = clamp(parseFloat(scaleRange.value), this._minScale, this._maxScale);
        for (const s of this._selected) {
          s.scale = v;
          this._updateStampDom(s);
        }
      });
      scaleRange.addEventListener('change', () => {
        const v = clamp(parseFloat(scaleRange.value), this._minScale, this._maxScale);
        for (const s of this._selected) {
          s.scale = v;
          this._updateStampDom(s);
        }
        this._saveStampsToServer();
      });

      const strokeWidthRange = panel.querySelector('[data-role="strokewidth"]');
      strokeWidthRange.addEventListener('input', () => {
        const raw = Number(strokeWidthRange.value);
        const v = clamp(raw, 1, 50);
        for (const s of this._selected) {
          s.strokeWidth = v;
          this._refreshStampHtml(s);
          this._updateStampTextDom(s);
        }
      });
      strokeWidthRange.addEventListener('change', () => {
        const raw = Number(strokeWidthRange.value);
        const v = clamp(raw, 1, 50);
        for (const s of this._selected) {
          s.strokeWidth = v;
          this._refreshStampHtml(s);
          this._updateStampTextDom(s);
        }
        this._saveStampsToServer();
      });

      const rotationRange = panel.querySelector('[data-role="rotation"]');
      rotationRange.addEventListener('input', () => {
        const raw = clamp(Number(rotationRange.value), 0, 360);
        const snapPoints = [0, 90, 180, 270, 360];
        const snapTolerance = 5;
        let snapped = raw;
        for (const p of snapPoints) {
          if (Math.abs(raw - p) <= snapTolerance) {
            snapped = p;
            break;
          }
        }
        rotationRange.value = String(snapped);
        for (const s of this._selected) {
          s.rotation = snapped;
          this._updateStampDom(s);
        }
      });
      rotationRange.addEventListener('change', () => {
        const raw = clamp(Number(rotationRange.value), 0, 360);
        const snapPoints = [0, 90, 180, 270, 360];
        const snapTolerance = 5;
        let snapped = raw;
        for (const p of snapPoints) {
          if (Math.abs(raw - p) <= snapTolerance) {
            snapped = p;
            break;
          }
        }
        rotationRange.value = String(snapped);
        for (const s of this._selected) {
          s.rotation = snapped;
          this._updateStampDom(s);
        }
        this._saveStampsToServer();
      });

      this.viewer.container.appendChild(panel);
      this._propsPanel = panel;
      this._setMultiSelectMode(false);
      this._updatePropertiesPanel();
    }

    _updatePropertiesPanel() {
      if (!this._propsPanel) return;

      if (!this._issueSubtypeOptions || this._issueSubtypeOptions.length === 0) {
        this._loadIssueSubtypeOptions();
      }

      // Panel-Sichtbarkeit wird nur noch durch den Button gesteuert!
      this._propsPanel.querySelector('[data-role="selcount"]').textContent = String(this._selected.length);

      const accBtn = this._propsPanel.querySelector('button[data-action="acc"]');
      const delBtn = this._propsPanel.querySelector('button[data-action="del"]');
      const hasSelection = this._selected.length > 0;
      if (accBtn) accBtn.disabled = !hasSelection;
      if (delBtn) delBtn.disabled = !hasSelection;

      if (!hasSelection) {
        const issueSel = this._propsPanel.querySelector('[data-role="issuetype"]');
        const colorSel = this._propsPanel.querySelector('[data-role="stampcolor"]');
        const textInput = this._propsPanel.querySelector('[data-role="stamptext"]');
        issueSel.value = this._defaultIssueSubtypeId || '';
        colorSel.value = DEFAULT_STAMP_COLOR;
        textInput.value = '';
        this._propsPanel.querySelector('[data-role="scale"]').value = '1';
        this._propsPanel.querySelector('[data-role="strokewidth"]').value = String(DEFAULT_STROKE_WIDTH);
        this._propsPanel.querySelector('[data-role="rotation"]').value = '0';
        return;
      }

      const types = new Set(this._selected.map((s) => s.issueSubtypeId || this._defaultIssueSubtypeId || ''));
      const issueSel = this._propsPanel.querySelector('[data-role="issuetype"]');
      if (types.size === 1) issueSel.value = Array.from(types)[0];
      else issueSel.value = this._defaultIssueSubtypeId || '';

      const colorSel = this._propsPanel.querySelector('[data-role="stampcolor"]');
      const colors = new Set(this._selected.map((s) => (s.color || DEFAULT_STAMP_COLOR)));
      if (colors.size === 1) colorSel.value = Array.from(colors)[0];
      else colorSel.value = DEFAULT_STAMP_COLOR;

      const textInput = this._propsPanel.querySelector('[data-role="stamptext"]');
      const texts = new Set(this._selected.map((s) => String(s.text || '')));
      textInput.value = texts.size === 1 ? Array.from(texts)[0] : '';

      const scales = this._selected.map((s) => (typeof s.scale === 'number' ? s.scale : 1));
      const avg = scales.reduce((a, b) => a + b, 0) / Math.max(1, scales.length);
      this._propsPanel.querySelector('[data-role="scale"]').value = String(clamp(avg, this._minScale, this._maxScale));

      const strokeWidths = this._selected.map((s) => (typeof s.strokeWidth === 'number' ? s.strokeWidth : DEFAULT_STROKE_WIDTH));
      const avgStroke = strokeWidths.reduce((a, b) => a + b, 0) / Math.max(1, strokeWidths.length);
      this._propsPanel.querySelector('[data-role="strokewidth"]').value = String(clamp(avgStroke, 1, 50));

      const rotations = this._selected.map((s) => (typeof s.rotation === 'number' ? s.rotation : 0));
      const avgRot = rotations.reduce((a, b) => a + b, 0) / Math.max(1, rotations.length);
      const normalizedRot = ((avgRot % 360) + 360) % 360;
      this._propsPanel.querySelector('[data-role="rotation"]').value = String(Math.round(normalizedRot));
    }

    // ----------------------------- Model/view lifecycle -----------------------------
    async _onModelRootLoaded() {
      this._clearAllStampsDom();
      this._clearSelection();
      console.log('[ELIN-STAMP DEBUG] model root loaded: starting stamp reload', {
        existingStampCount: this._stamps.length
      });
      await this._loadStampsFromServer();
      console.log('[ELIN-STAMP DEBUG] model root loaded: reload finished', {
        loadedStampCount: this._stamps.length,
        libraryCount: this._stamps.filter((s) => (s.sourceType || 'library') === 'library').length,
        drawingCount: this._stamps.filter((s) => s.sourceType === 'drawing').length
      });
      this._loadIssueSubtypeOptions();
      this._updateAllStamps();
      this._ensureLibraryLoaded();
    }

    _resolveProjectId() {
      const treeCtx = (window.ELIN_TREE_CTX && typeof window.ELIN_TREE_CTX === 'object') ? window.ELIN_TREE_CTX : {};
      const fromTree = treeCtx.projectId ? String(treeCtx.projectId).trim() : '';
      if (fromTree) return fromTree;

      const fromUrl = (() => {
        try {
          const path = `${window.location.pathname || ''}${window.location.search || ''}${window.location.hash || ''}`;
          const m = path.match(/projects\/(b\.[0-9a-f-]{8,})/i);
          if (m && m[1]) return m[1];

          const query = new URLSearchParams(window.location.search || '');
          return query.get('projectId') || query.get('bimProjectId') || '';
        } catch (e) {
          return '';
        }
      })();
      if (fromUrl) return fromUrl;

      const model = this.viewer && this.viewer.model;
      const docNode = model && model.getDocumentNode ? model.getDocumentNode() : null;
      const rawConfig = docNode && docNode.getRawConfig ? docNode.getRawConfig() : null;
      const seedUrn = rawConfig && rawConfig.seedURN ? String(rawConfig.seedURN) : '';
      const data = model && model.getData ? model.getData() : null;
      const fromModelCandidates = [
        data && data.projectId,
        data && data.loadOptions && data.loadOptions.projectId,
        data && data.metadata && data.metadata.projectId,
        model && model.myData && model.myData.projectId,
        model && model.myData && model.myData.loadOptions && model.myData.loadOptions.projectId,
        rawConfig && rawConfig.projectId,
        rawConfig && rawConfig.project,
        rawConfig && rawConfig['x-ads-project-id']
      ];

      for (const candidate of fromModelCandidates) {
        const value = candidate ? String(candidate).trim() : '';
        if (value) return value;
      }

      if (seedUrn) {
        const seedMatch = seedUrn.match(/projects\/(b\.[0-9a-f-]{8,})/i);
        if (seedMatch && seedMatch[1]) return seedMatch[1];
      }

      return null;
    }

    _resolveHubId() {
      const treeCtx = (window.ELIN_TREE_CTX && typeof window.ELIN_TREE_CTX === 'object') ? window.ELIN_TREE_CTX : {};
      const fromTree = treeCtx.hubId ? String(treeCtx.hubId).trim() : '';
      if (fromTree) return fromTree;

      const fromUrl = (() => {
        try {
          const path = `${window.location.pathname || ''}${window.location.search || ''}${window.location.hash || ''}`;
          const m = path.match(/hubs\/(b\.[0-9a-f-]{8,})/i);
          if (m && m[1]) return m[1];
          const query = new URLSearchParams(window.location.search || '');
          return query.get('hubId') || query.get('bimHubId') || '';
        } catch (e) {
          return '';
        }
      })();
      if (fromUrl) return fromUrl;

      const model = this.viewer && this.viewer.model;
      const data = model && model.getData ? model.getData() : null;
      const candidates = [
        data && data.hubId,
        data && data.loadOptions && data.loadOptions.hubId,
        data && data.metadata && data.metadata.hubId,
        model && model.myData && model.myData.hubId,
        model && model.myData && model.myData.loadOptions && model.myData.loadOptions.hubId
      ];
      for (const candidate of candidates) {
        const value = candidate ? String(candidate).trim() : '';
        if (value) return value;
      }
      return null;
    }

    async _loadIssueSubtypeOptions() {
      const requestSeq = ++this._issueSubtypeRequestSeq;
      try {
        const hubId = this._resolveHubId() || '';
        const projectId = this._resolveProjectId() || '';
        const sel = this._propsPanel ? this._propsPanel.querySelector('[data-role="issuetype"]') : null;

        if (sel) {
          sel.innerHTML = '<option value="">Lade aktive ACC Subtypes ...</option>';
        }

        if (!projectId) {
          if (sel) {
            sel.innerHTML = '<option value="">ACC Kontext wählen</option>';
          }
          return;
        }

        let out = null;
        const primaryUrl = hubId
          ? `/api/hubs/${encodeURIComponent(hubId)}/projects/${encodeURIComponent(projectId)}/issuetypes`
          : '';
        const fallbackUrl = `/api/issues/types?projectId=${encodeURIComponent(projectId)}`;

        let res = null;
        if (primaryUrl) {
          res = await fetch(primaryUrl, { cache: 'no-store' });
        }

        if (!res || !res.ok) {
          console.warn('[ELIN] Hub/Projekt-Issue-Types Endpoint fehlgeschlagen, versuche Fallback.', {
            url: primaryUrl,
            status: res ? res.status : 'n/a',
            statusText: res ? res.statusText : 'n/a'
          });
          res = await fetch(fallbackUrl, { cache: 'no-store' });
        }

        if (!res.ok) {
          console.warn('[ELIN] Issue-Subtypes konnten nicht geladen werden.', {
            primaryUrl,
            fallbackUrl,
            status: res.status,
            statusText: res.statusText
          });
          if (sel) sel.innerHTML = '<option value="">ACC Subtypes konnten nicht geladen werden</option>';
          return;
        }

        out = await res.json();
        if (requestSeq !== this._issueSubtypeRequestSeq) return;
        if (!out || !Array.isArray(out.options) || out.options.length === 0) {
          if (sel) sel.innerHTML = '<option value="">Keine aktiven ACC Subtypes gefunden</option>';
          return;
        }

        this._issueSubtypeOptions = out.options
          .filter((o) => o && o.value)
          .map((o) => ({
            value: String(o.value),
            label: String(o.label || o.title || o.value)
          }));

        const suggestedDefault = out && out.defaultSubtypeId ? String(out.defaultSubtypeId) : '';
        const hasSuggestedDefault = suggestedDefault && this._issueSubtypeOptions.some((o) => o.value === suggestedDefault);

        if (hasSuggestedDefault) {
          this._defaultIssueSubtypeId = suggestedDefault;
        } else if (!this._defaultIssueSubtypeId || !this._issueSubtypeOptions.some((o) => o.value === this._defaultIssueSubtypeId)) {
          this._defaultIssueSubtypeId = this._issueSubtypeOptions[0].value;
        }

        if (sel) {
          sel.innerHTML = this._issueSubtypeOptions
            .map((o) => `<option value="${o.value}">${o.label}</option>`)
            .join('');
          sel.value = this._defaultIssueSubtypeId || this._issueSubtypeOptions[0].value;
        }

        for (const stamp of this._stamps) {
          if (!stamp.issueSubtypeId) {
            stamp.issueSubtypeId = this._defaultIssueSubtypeId;
          }
        }
      } catch (e) {
        console.warn('[ELIN] Issue-Subtypes konnten nicht geladen werden:', e);
      }
    }

    _currentStorageKey(useNormalized = true) {
      const model = this.viewer.model;
      if (!model) return null;

      // Robuste URN-Ermittlung (siehe _sendSelectedToAcc)
      let urn = null;
      if (model.getSeedUrn && typeof model.getSeedUrn === 'function') {
        urn = model.getSeedUrn();
      }
      if (!urn && model.myData && model.myData.urn) {
        urn = model.myData.urn;
      }
      if (!urn && model.loader && model.loader.svfUrn) {
        urn = model.loader.svfUrn;
      }
      urn = useNormalized ? normalizeStorageUrn(urn || 'unknownUrn') : String(urn || 'unknownUrn');

      const docNode = model.getDocumentNode && model.getDocumentNode();
      const guid = (docNode && docNode.data && docNode.data.guid) ? docNode.data.guid : 'unknownView';
      return `elin_${urn}_${guid}`;
    }

    async _saveStampsToServer() {
      const key = this._currentStorageKey();
        if (!key) return; // Ensure we have a valid key before proceeding

      const payload = this._stamps.map((s) => ({
        id: s.id,
        stampKey: s.stampKey || null,
        sourceType: s.sourceType || 'library',
        label: s.label || '',
        drawingSvg: s.sourceType === 'drawing' ? (s.drawingSvg || '') : undefined,
        drawingViewBox: s.sourceType === 'drawing' ? (s.drawingViewBox || '') : undefined,
        drawingToolId: s.sourceType === 'drawing' ? (s.drawingToolId || '') : undefined,
        baseDisplayWidth: s.sourceType === 'drawing' ? (Number(s.baseDisplayWidth) || undefined) : undefined,
        baseDisplayHeight: s.sourceType === 'drawing' ? (Number(s.baseDisplayHeight) || undefined) : undefined,
        color: s.color || null,
        text: s.text || '',
        textOffset: {
          x: Number(s.textOffset && s.textOffset.x) || 0,
          y: Number(s.textOffset && s.textOffset.y) || 0
        },
        worldPos: vecToPlain(s.worldPos),
        dbWorld: vecToPlain(s.dbWorld || s.worldPos),
        scale: (typeof s.scale === 'number' ? s.scale : 1),
        strokeWidth: (typeof s.strokeWidth === 'number' ? s.strokeWidth : DEFAULT_STROKE_WIDTH),
        rotation: (typeof s.rotation === 'number' ? s.rotation : 0),
        issueType: s.issueType || 'allgemein',
        issueSubtypeId: s.issueSubtypeId || null,
        referenceZoom: s.referenceZoom || 1  // Für absolute Skalierung
      }));

      console.log('[ELIN-STAMP DEBUG] saving stamps', {
        key,
        totalCount: payload.length,
        libraryCount: payload.filter((s) => (s.sourceType || 'library') === 'library').length,
        drawingCount: payload.filter((s) => s.sourceType === 'drawing').length,
        lastItems: payload.slice(-5).map((s) => ({
          label: s.label,
          sourceType: s.sourceType,
          stampKey: s.stampKey,
          drawingToolId: s.drawingToolId
        }))
      });

      try {
        const res = await fetch('/api/stamps/save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ key, stamps: payload, drawingCounters: this._drawingCounters })
        });
        if (!res.ok) {
          const txt = await res.text();
          console.warn('ELIN: Could not save stamps to server', res.status, txt);
        } else {
          console.log('[ELIN-STAMP DEBUG] save completed', { key, count: payload.length });
        }
      } catch (e) {
        console.warn('ELIN: Could not save stamps to server', e);
      }
    }

    async _loadStampsFromServer() {
      let normalizedKey = this._currentStorageKey(true);
      let legacyKey = this._currentStorageKey(false);

      // On some model lifecycle timings, URN/guid arrive slightly after MODEL_ROOT_LOADED.
      for (let i = 0; i < 8; i += 1) {
        const invalidNormalized = !normalizedKey || normalizedKey.includes('unknownView') || normalizedKey.includes('unknownUrn');
        const invalidLegacy = !legacyKey || legacyKey.includes('unknownView') || legacyKey.includes('unknownUrn');
        if (!invalidNormalized || !invalidLegacy) break;
        await new Promise((resolve) => setTimeout(resolve, 150));
        normalizedKey = this._currentStorageKey(true);
        legacyKey = this._currentStorageKey(false);
      }

      const keyCandidates = Array.from(new Set([normalizedKey, legacyKey].filter(Boolean)));
      if (keyCandidates.length === 0) return;

      console.log('[ELIN-STAMP DEBUG] loading stamps', {
        normalizedKey,
        legacyKey,
        keyCandidates
      });

      try {
        let arr = [];
        let loadedDrawingCounters = null;
        for (const key of keyCandidates) {
          const res = await fetch(`/api/stamps/load?key=${encodeURIComponent(key)}`, { cache: 'no-store' });
          if (!res.ok) {
            const txt = await res.text();
            console.warn('ELIN: Could not load stamps from server', res.status, txt, { key });
            continue;
          }

          const out = await res.json();
          arr = out && Array.isArray(out.stamps) ? out.stamps : [];
          loadedDrawingCounters = out && out.drawingCounters && typeof out.drawingCounters === 'object'
            ? out.drawingCounters
            : null;
          console.log('[ELIN-STAMP DEBUG] load candidate result', {
            key,
            totalCount: arr.length,
            libraryCount: arr.filter((s) => (s.sourceType || 'library') === 'library').length,
            drawingCount: arr.filter((s) => s && s.sourceType === 'drawing').length
          });
          if (arr.length > 0 || loadedDrawingCounters) {
            // Migrate legacy key to normalized key in-place for future loads.
            if (key !== normalizedKey && normalizedKey) {
              await fetch('/api/stamps/save', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  key: normalizedKey,
                  stamps: arr,
                  drawingCounters: this._normalizeDrawingCounters(loadedDrawingCounters || this._inferDrawingCountersFromStamps(arr))
                })
              });
            }
            break;
          }
        }

        if (!Array.isArray(arr)) return;
        this._drawingCounters = this._normalizeDrawingCounters(loadedDrawingCounters || this._inferDrawingCountersFromStamps(arr));
        console.log('[ELIN-STAMP DEBUG] creating stamp instances from loaded data', {
          totalCount: arr.length,
          libraryCount: arr.filter((s) => (s.sourceType || 'library') === 'library').length,
          drawingCount: arr.filter((s) => s && s.sourceType === 'drawing').length
        });

        for (const d of arr) {
          if (!d || (!d.stampKey && d.sourceType !== 'drawing')) continue;
          this._createStampInstance({
            id: d.id || uid(),
            stampKey: d.stampKey || null,
            sourceType: d.sourceType || 'library',
            label: d.label || '',
            drawingSvg: d.drawingSvg || '',
            drawingViewBox: d.drawingViewBox || '',
            drawingToolId: d.drawingToolId || '',
            baseDisplayWidth: Number(d.baseDisplayWidth) || undefined,
            baseDisplayHeight: Number(d.baseDisplayHeight) || undefined,
            color: d.color || null,
            text: d.text || '',
            textOffset: d.textOffset || { x: 0, y: 0 },
            worldPos: plainToVec3(d.worldPos),
            dbWorld: plainToVec3(d.dbWorld || d.worldPos),
            scale: (typeof d.scale === 'number' ? d.scale : 1),
            strokeWidth: d.strokeWidth || (d.sourceType === 'drawing' ? 3 : 15),
            rotation: (typeof d.rotation === 'number' ? d.rotation : 0),
            issueType: d.issueType || 'allgemein',
            issueSubtypeId: d.issueSubtypeId || null,
            referenceZoom: d.referenceZoom || this._getCurrentZoomFactor()
          }, false);
        }
        console.log('[ELIN-STAMP DEBUG] load complete in memory', {
          totalCount: this._stamps.length,
          libraryCount: this._stamps.filter((s) => (s.sourceType || 'library') === 'library').length,
          drawingCount: this._stamps.filter((s) => s.sourceType === 'drawing').length
        });
      } catch (e) {
        console.warn('ELIN: Could not load/parse saved stamps from server', e);
        this._drawingCounters = emptyDrawingCounters();
      }
    }

    _clearAllStampsDom() {
      for (const s of this._stamps) {
        if (s.el) s.el.remove();
      }
      this._stamps = [];
    }

    // ----------------------------- Pointer / Keyboard handling -----------------------------
    _handleKeyDown(ev) {
      if (this._isEditableKeyTarget(ev.target)) {
        return;
      }

      if (ev.key === 'Escape') {
        this._setPlacingMode(false);
        if (this._pickerPanel && this._pickerPanel.style.display !== 'none') this._togglePicker(false);
      }

      if (ev.key === 'Delete' || ev.key === 'Backspace') {
        if (this._selected.length > 0) {
          ev.preventDefault();
          ev.stopPropagation();
          this._deleteSelectedStamps();
        }
      }
    }

    _isEditableKeyTarget(target) {
      const el = target && target.nodeType === 1 ? target : null;
      if (!el) return false;
      if (el.isContentEditable) return true;
      const tag = String(el.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
      return !!safeClosest(el, 'input, textarea, select, [contenteditable="true"]');
    }

    _handleContainerPointerDownCapture(ev) {
      // ignore clicks inside our UI
      if (safeClosest(ev.target, '.elin-stamp-picker') ||
          safeClosest(ev.target, '.elin-properties-panel') ||
          safeClosest(ev.target, '.elin-launcher-btn')) {
        return;
      }

      // Placing mode: left click on canvas creates a stamp
      if (this._placing && ev.button === 0) {
        const pt = this._eventToWorldPoint(ev, null);
        if (!pt) return;

        if (!this._activeStampKey) {
          alert('Bitte zuerst einen Stempel auswählen.');
          return;
        }

        this._createStampInstance({
          id: uid(),
          stampKey: this._activeStampKey,
          worldPos: pt,
          scale: 1,
          issueType: this._defaultIssueType
        }, true);

        this._ignoreNextContainerClick = true;
        ev.preventDefault();
        ev.stopPropagation();
        return;
      }

      // Click on empty area clears selection (unless drag just started on a stamp)
      if (!safeClosest(ev.target, '.elin-stamp') && !this._ignoreNextContainerClick) {
        this._clearSelection();
      }
    }

    _eventToCanvasXY(ev) {
      const rect = this.viewer.canvas.getBoundingClientRect();
      return {
        x: ev.clientX - rect.left,
        y: ev.clientY - rect.top
      };
    }

    _eventToWorldPoint(ev, fallbackPlanePoint) {
      const ptCanvas = this._eventToCanvasXY(ev);
      const x = ptCanvas.x;
      const y = ptCanvas.y;

      // 1) clientToWorld (works well in 2D and on 3D geometry)
      try {
        const res = this.viewer.clientToWorld(x, y, true);
        const p = res ? (res.point || res.intersectPoint || res) : null;
        if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) {
          return new THREE.Vector3(p.x, p.y, Number.isFinite(p.z) ? p.z : 0);
        }
      } catch (e) {
        // ignore
      }

      // 2) 3D fallback: ray-plane through original point
      if (!fallbackPlanePoint) return null;

      try {
        const canvas = this.viewer.canvas;
        const ndc = {
          x: (x / canvas.clientWidth) * 2 - 1,
          y: -((y / canvas.clientHeight) * 2 - 1)
        };

        const cam = this.viewer.impl.camera;
        const raycaster = new THREE.Raycaster();
        raycaster.setFromCamera(ndc, cam);

        const n = new THREE.Vector3();
        cam.getWorldDirection(n);
        const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n, fallbackPlanePoint);

        const hit = new THREE.Vector3();
        const ok = raycaster.ray.intersectPlane(plane, hit);
        if (ok) return hit;
      } catch (e) {
        // ignore
      }

      return null;
    }

    // ----------------------------- Stamp creation / DOM -----------------------------
    _createStampInstance(data, save) {
      const preparedData = data && data.sourceType === 'drawing'
        ? this._normalizeDrawingStampData(data)
        : data;
      const isDrawing = preparedData.sourceType === 'drawing';
      const def = isDrawing ? null : this._library.get(preparedData.stampKey);

      const stamp = {
        id: preparedData.id || uid(),
        stampKey: preparedData.stampKey || null,
        sourceType: preparedData.sourceType || 'library',     // 'library' | 'drawing'
        drawingSvg: preparedData.drawingSvg || '',             // full SVG for drawing stamps
        drawingViewBox: preparedData.drawingViewBox || '',     // viewBox string for drawing stamps
        drawingToolId: preparedData.drawingToolId || '',       // original tool (arrow, freehand, etc.)
        baseDisplayWidth: Number(preparedData.baseDisplayWidth) || this._baseSizePx,
        baseDisplayHeight: Number(preparedData.baseDisplayHeight) || this._baseSizePx,
        label: isDrawing
          ? (preparedData.label || ('Zeichnung: ' + (preparedData.drawingToolId || 'Markierung')))
          : (def ? (def.label || '') : ''),
        worldPos: preparedData.worldPos instanceof THREE.Vector3 ? preparedData.worldPos.clone() : plainToVec3(preparedData.worldPos),
        dbWorld: preparedData.dbWorld instanceof THREE.Vector3
          ? preparedData.dbWorld.clone()
          : (preparedData.worldPos instanceof THREE.Vector3 ? preparedData.worldPos.clone() : plainToVec3(preparedData.worldPos)),
        scale: (typeof preparedData.scale === 'number' ? preparedData.scale : 1),
        strokeWidth: preparedData.strokeWidth || (isDrawing ? 3 : 15),
        rotation: (typeof preparedData.rotation === 'number' ? preparedData.rotation : 0),
        color: preparedData.color || null,
        text: preparedData.text || '',
        textOffset: {
          x: Number(preparedData.textOffset && preparedData.textOffset.x) || 0,
          y: Number(preparedData.textOffset && preparedData.textOffset.y) || 0
        },
        issueType: preparedData.issueType || 'allgemein',
        issueSubtypeId: preparedData.issueSubtypeId || null,
        referenceZoom: preparedData.referenceZoom || this._getCurrentZoomFactor(),
        el: null
      };

      stamp.el = this._buildStampElement(stamp, def);
      this.viewer.container.appendChild(stamp.el);
      this._stamps.push(stamp);

      this._updateStampDom(stamp);
      this._updateStampTextDom(stamp);

      if (save) this._saveStampsToServer();
      return stamp;
    }

    /**
     * Public API: Add a drawn markup as a stamp.
     * Called by ElinMarkupExtension when the drawing panel is closed.
     * @param {Object} opts
     * @param {string} opts.svg       – Full SVG string of the drawing
     * @param {string} opts.viewBox   – SVG viewBox string (e.g. '0 0 1 1')
     * @param {string} opts.toolId    – Original tool (arrow, freehand, rectangle, cloud, text)
     * @param {string} [opts.label]   – Optional custom label
     * @param {boolean} [opts.save]   – Whether to save immediately (default: false)
     * @returns {Object} The created stamp instance
     */
    addDrawingStamp(opts) {
      if (!opts || !opts.svg) return null;

      /* Position: use provided worldPos (from markup center) or fall back to view center */
      let worldPos = null;
      if (opts.worldPos && Number.isFinite(opts.worldPos.x) && Number.isFinite(opts.worldPos.y)) {
        worldPos = new THREE.Vector3(opts.worldPos.x, opts.worldPos.y, Number.isFinite(opts.worldPos.z) ? opts.worldPos.z : 0);
      } else {
        const canvas = this.viewer.canvas;
        const cx = canvas.clientWidth / 2;
        const cy = canvas.clientHeight / 2;
        try {
          const res = this.viewer.clientToWorld(cx, cy, true);
          const p = res ? (res.point || res.intersectPoint || res) : null;
          if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) {
            worldPos = new THREE.Vector3(p.x, p.y, Number.isFinite(p.z) ? p.z : 0);
          }
        } catch (_) {}
      }
      if (!worldPos) worldPos = new THREE.Vector3(0, 0, 0);

      return this._createStampInstance({
        sourceType: 'drawing',
        drawingSvg: opts.svg,
        drawingViewBox: opts.viewBox || '0 0 1 1',
        drawingToolId: opts.toolId || '',
        label: opts.label || '',
        worldPos,
        scale: 1,
        strokeWidth: 3,
        color: '#C00000'
      }, opts.save !== false);
    }

    _buildStampElement(stamp, def) {
      const root = document.createElement('div');
      root.className = 'elin-stamp';
      if (stamp.sourceType === 'drawing') root.classList.add('elin-stamp--drawing');
      root.dataset.id = stamp.id;

      const bodyHtml = stamp.sourceType === 'drawing'
        ? this._getDrawingBodySvgHtml(stamp)
        : this._getStampBodySvgHtml(def, stamp.color, stamp.strokeWidth);

      root.innerHTML = `
        <div class="elin-stamp__body">${bodyHtml}</div>
        <div class="elin-stamp__custom-text"></div>
      `;

      // selection + move
      root.addEventListener('pointerdown', (ev) => {
        if (ev.button !== 0) return;

        const isTextEl = ev.target && ev.target.closest && ev.target.closest('.elin-stamp__custom-text');
        if (isTextEl) {
          ev.stopPropagation();
          ev.preventDefault();

          const additive = !!ev.shiftKey;
          const toggle = !!ev.ctrlKey || !!ev.metaKey;
          if (this._multiSelectMode) {
            this._toggleSelection(stamp);
            return;
          }
          if (toggle) this._toggleSelection(stamp);
          else this._selectStamp(stamp, additive);

          this._dragState = {
            mode: 'move-text',
            target: stamp,
            startClient: { x: ev.clientX, y: ev.clientY },
            startOffset: {
              x: Number(stamp.textOffset && stamp.textOffset.x) || 0,
              y: Number(stamp.textOffset && stamp.textOffset.y) || 0
            }
          };

          this._ignoreNextContainerClick = true;
          try { root.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }

          const onMove = (mv) => this._onStampPointerMove(mv);
          const onUp = (up) => {
            this._onStampPointerUp(up);
            window.removeEventListener('pointermove', onMove, true);
            window.removeEventListener('pointerup', onUp, true);
          };

          window.addEventListener('pointermove', onMove, true);
          window.addEventListener('pointerup', onUp, true);
          return;
        }

        ev.stopPropagation();
        ev.preventDefault();

        const additive = !!ev.shiftKey;
        const toggle = !!ev.ctrlKey || !!ev.metaKey;

        // In multi-select mode: if stamp is already part of the selection,
        // keep the group intact and start a group-move instead of toggling.
        if (this._multiSelectMode && this._selected.includes(stamp) && this._selected.length > 1) {
          // fall through to group-move below without changing selection
        } else if (this._multiSelectMode) {
          this._toggleSelection(stamp);
          return;
        } else if (toggle) {
          this._toggleSelection(stamp);
        } else {
          this._selectStamp(stamp, additive);
        }

        // Move single or multi-selected group
        const targets = (this._selected.includes(stamp) && this._selected.length > 0)
          ? this._selected.slice()
          : [stamp];

        const startWorldById = new Map();
        for (const s of targets) startWorldById.set(s.id, s.worldPos.clone());

        this._dragState = {
          mode: 'move',
          anchorStamp: stamp,
          targets,
          startWorldById,
          anchorStartWorld: stamp.worldPos.clone()
        };

        this._ignoreNextContainerClick = true;
        try { root.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }

        const onMove = (mv) => this._onStampPointerMove(mv);
        const onUp = (up) => {
          this._onStampPointerUp(up);
          window.removeEventListener('pointermove', onMove, true);
          window.removeEventListener('pointerup', onUp, true);
        };

        window.addEventListener('pointermove', onMove, true);
        window.addEventListener('pointerup', onUp, true);
      }, true);

      return root;
    }

    _updateStampTextDom(stamp) {
      if (!stamp || !stamp.el) return;
      const textEl = stamp.el.querySelector('.elin-stamp__custom-text');
      if (!textEl) return;
      const text = stamp.text || '';
      const textOffsetX = Number(stamp.textOffset && stamp.textOffset.x) || 0;
      const textOffsetY = Number(stamp.textOffset && stamp.textOffset.y) || 0;
      const textBorderWidth = Math.max(1, Math.min(3, (stamp.strokeWidth || 15) * 0.1));
      textEl.textContent = text;
      textEl.style.display = text ? 'block' : 'none';
      textEl.style.color = stamp.color || DEFAULT_STAMP_COLOR;
      textEl.style.border = `${textBorderWidth}px solid ${stamp.color || DEFAULT_STAMP_COLOR}`;
      textEl.style.background = 'rgba(255, 255, 255, 0.85)';
      textEl.style.padding = '1px 2px';
      textEl.style.transform = `translate(calc(-50% + ${textOffsetX}px), ${textOffsetY}px)`;
    }

    _onStampPointerMove(ev) {
      if (!this._dragState) return;

      const st = this._dragState;

      if (st.mode === 'move-text') {
        const currentZoom = this._getCurrentZoomFactor();
        const zoomRatio = currentZoom / (st.target.referenceZoom || 1);
        const finalScale = (st.target.scale || 1) * zoomRatio;

        const dx = ev.clientX - st.startClient.x;
        const dy = ev.clientY - st.startClient.y;

        const safeScale = (finalScale && Number.isFinite(finalScale) && Math.abs(finalScale) > 1e-6) ? finalScale : 1;
        st.target.textOffset.x = st.startOffset.x + (dx / safeScale);
        st.target.textOffset.y = st.startOffset.y + (dy / safeScale);

        this._updateStampTextDom(st.target);
        return;
      } else if (st.mode === 'move') {
        const world = this._eventToWorldPoint(ev, st.anchorStartWorld);
        if (!world) return;

        const delta = new THREE.Vector3().subVectors(world, st.anchorStartWorld);

        for (const s of st.targets) {
          const startWorld = st.startWorldById.get(s.id);
          if (!startWorld) continue;
          s.worldPos.copy(startWorld.clone().add(delta));
          s.dbWorld.copy(s.worldPos);
          this._updateStampDom(s);
        }

        this._updatePropertiesPanel();
        return;
      }

    }

    _onStampPointerUp() {
      if (!this._dragState) return;
      this._dragState = null;
      this._saveStampsToServer();
    }

    _updateStampDom(stamp) {
      if (!stamp || !stamp.el) return;
      const baseWidth = Number(stamp.baseDisplayWidth) || this._baseSizePx;
      const baseHeight = Number(stamp.baseDisplayHeight) || this._baseSizePx;
      stamp.el.style.width = `${baseWidth}px`;
      stamp.el.style.height = `${baseHeight}px`;

      const p = this.viewer.worldToClient(stamp.worldPos);
      if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) {
        stamp.el.style.display = 'none';
        return;
      }

      stamp.el.style.left = `${p.x}px`;
      stamp.el.style.top = `${p.y}px`;

      // ABSOLUTE SKALIERUNG: Stempel skaliert mit dem Plan
      // Je näher man zoomt, desto größer wird der Stempel (proportional zum Weltinhalt)
      const currentZoom = this._getCurrentZoomFactor();
      const referenceZoom = stamp.referenceZoom || 1;
      const zoomRatio = currentZoom / referenceZoom;
      const finalScale = (stamp.scale || 1) * zoomRatio;

      stamp.el.style.transform = `translate(-50%, -50%) scale(${finalScale})`;
      const body = stamp.el.querySelector('.elin-stamp__body');
      if (body) {
        const rot = (typeof stamp.rotation === 'number' ? stamp.rotation : 0);
        body.style.transform = `rotate(${rot}deg)`;
      }
      stamp.el.style.display = 'block';
    }

    _updateAllStamps() {
      for (const s of this._stamps) this._updateStampDom(s);
    }

    // ----------------------------- Selection -----------------------------
    _selectStamp(stamp, additive) {
      if (!additive) this._clearSelection();

      if (!this._selected.includes(stamp)) {
        this._selected.push(stamp);
        if (stamp.el) stamp.el.classList.add('selected');
      }

      this._updatePropertiesPanel();
    }

    _toggleSelection(stamp) {
      const idx = this._selected.indexOf(stamp);
      if (idx >= 0) {
        this._selected.splice(idx, 1);
        if (stamp.el) stamp.el.classList.remove('selected');
      } else {
        this._selected.push(stamp);
        if (stamp.el) stamp.el.classList.add('selected');
      }
      this._updatePropertiesPanel();
    }

    _clearSelection() {
      for (const s of this._selected) {
        if (s.el) s.el.classList.remove('selected');
      }
      this._selected = [];
      this._updatePropertiesPanel();
    }

    // ----------------------------- Delete -----------------------------
    _deleteSelectedStamps() {
      if (this._selected.length === 0) return;

      const toDelete = new Set(this._selected.map((s) => s.id));
      this._stamps = this._stamps.filter((s) => {
        if (!toDelete.has(s.id)) return true;
        if (s.el) s.el.remove();
        return false;
      });

      this._clearSelection();
      this._saveStampsToServer();
    }

    // ----------------------------- ACC sync -----------------------------
    async _sendSelectedToAcc() {
      if (this._selected.length === 0) return;

      const model = this.viewer.model;
      if (!model) throw new Error('Kein Model geladen.');

      // Definiere is2D frueh, damit es in allen folgenden Logs/Abfragen sicher verfuegbar ist.
      const is2D = (model && typeof model.is2d === 'function') ? !!model.is2d() : this._is2DModel();

      console.log('[ELIN] Model Debug:', {
        hasGetSeedUrn: typeof model.getSeedUrn === 'function',
        hasGetDocumentNode: typeof model.getDocumentNode === 'function',
        modelType: model.constructor.name
      });

      const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const normalizeCtx = (raw) => {
        const c = (raw && typeof raw === 'object') ? raw : {};
        return {
          hubId: c.hubId ? String(c.hubId).trim() : '',
          projectId: c.projectId ? String(c.projectId).trim() : '',
          itemId: c.itemId ? String(c.itemId).trim() : '',
          versionId: c.versionId ? String(c.versionId).trim() : ''
        };
      };

      let mergedCtx = normalizeCtx(window.ELIN_TREE_CTX);
      const isCtxComplete = (c) => !!(c.hubId && c.projectId && c.itemId && c.versionId);

      if (!isCtxComplete(mergedCtx) && this._lastCompleteTreeCtx) {
        mergedCtx = {
          hubId: mergedCtx.hubId || this._lastCompleteTreeCtx.hubId,
          projectId: mergedCtx.projectId || this._lastCompleteTreeCtx.projectId,
          itemId: mergedCtx.itemId || this._lastCompleteTreeCtx.itemId,
          versionId: mergedCtx.versionId || this._lastCompleteTreeCtx.versionId
        };
      }

      if (!isCtxComplete(mergedCtx)) {
        // Sidebar updates hub/project/item/version in separate UI events; wait briefly for completion.
        for (let i = 0; i < 6; i += 1) {
          await sleep(120);
          let latest = normalizeCtx(window.ELIN_TREE_CTX);
          if (!isCtxComplete(latest) && this._lastCompleteTreeCtx) {
            latest = {
              hubId: latest.hubId || this._lastCompleteTreeCtx.hubId,
              projectId: latest.projectId || this._lastCompleteTreeCtx.projectId,
              itemId: latest.itemId || this._lastCompleteTreeCtx.itemId,
              versionId: latest.versionId || this._lastCompleteTreeCtx.versionId
            };
          }
          mergedCtx = latest;
          if (isCtxComplete(mergedCtx)) break;
        }
      }

      if (isCtxComplete(mergedCtx)) {
        this._lastCompleteTreeCtx = { ...mergedCtx };
      }

      const selectedHubId = mergedCtx.hubId;
      const selectedProjectId = mergedCtx.projectId;
      const ctxItemId = mergedCtx.itemId;
      const ctxVersionId = mergedCtx.versionId;

      const docNode = model.getDocumentNode && model.getDocumentNode();
      const viewableId = (docNode && docNode.data && docNode.data.guid) ? String(docNode.data.guid).trim() : '';
      const viewableName = (docNode && docNode.data && docNode.data.name) ? String(docNode.data.name) : 'ELIN Plan Prüfung';

      const toLineageUrn = (rawItemId) => {
        const raw = String(rawItemId || '').trim();
        if (!raw) return '';
        const idPart = raw.includes(':') ? raw.split(':').pop() : raw;
        return idPart ? `urn:adsk.wipemea:dm.lineage:${idPart}` : '';
      };

      const linkedDocumentUrnFromCtx = toLineageUrn(ctxItemId);
      const versionMatch = String(ctxVersionId || '').match(/[?&]version=(\d+)/i);
      const versionNum = (versionMatch && Number.isFinite(parseInt(versionMatch[1], 10)) && parseInt(versionMatch[1], 10) > 0)
        ? parseInt(versionMatch[1], 10)
        : 1;

      if (!selectedHubId || !selectedProjectId || !ctxItemId || !ctxVersionId || !linkedDocumentUrnFromCtx) {
        throw new Error('Strict Mode: hubId/projectId/itemId/versionId fehlen im Sidebar-Kontext. Bitte im Baum ein konkretes Sheet waehlen.');
      }
      if (!viewableId) {
        throw new Error('Strict Mode: viewId (aktuelles Sheet guid) konnte nicht bestimmt werden.');
      }

      await this._loadIssueSubtypeOptions();
      const activeSubtypeIds = new Set((this._issueSubtypeOptions || []).map((o) => String(o.value)));
      const activeDefaultSubtypeId = this._defaultIssueSubtypeId && activeSubtypeIds.has(String(this._defaultIssueSubtypeId))
        ? String(this._defaultIssueSubtypeId)
        : ((this._issueSubtypeOptions[0] && this._issueSubtypeOptions[0].value) ? String(this._issueSubtypeOptions[0].value) : '');

      if (!activeDefaultSubtypeId) {
        throw new Error('Kein aktiver Issue-Subtype verfuegbar. Bitte ACC-Issue-Typen im Projekt pruefen.');
      }

      console.log('[ELIN] Sending to ACC - Model is 2D:', is2D);
      console.log('[ELIN] ViewableId:', viewableId);
      console.log('[ELIN] ViewableName:', viewableName);
      console.log('[ELIN] projectId:', selectedProjectId);
      console.log('[ELIN] hubId:', selectedHubId);
      console.log('[ELIN] itemId:', ctxItemId);
      console.log('[ELIN] versionId:', ctxVersionId);
      console.log('[ELIN] createdAtVersion (strict from versionId):', versionNum);

      const payload = this._selected.map((s) => {
        const def = this._library.get(s.stampKey);
        const label = def ? (def.label || '') : (s.label || '');

        const type = s.issueType || 'allgemein';
        const status = (type === 'mangel') ? 'open' : 'closed';
        const customText = String(s.text || '').trim();
        const titleSuffix = customText ? ` | Text: ${customText}` : '';

        const dbWorldPosition = vecToPlain(s.dbWorld || s.worldPos);
        const worldPosition = vecToPlain(s.worldPos);

        // 2D: keep sheet coordinates with decimal precision; 3D: send true world xyz.
        const modelData = (this.viewer && this.viewer.model && this.viewer.model.getData)
          ? this.viewer.model.getData()
          : null;
        const metricsUsed = is2D ? this._get2DSheetMetrics() : null;

        if (is2D) {
          console.log(`[ELIN][2D][${s.id}] raw viewer coordinates (dbWorld/world):`, {
            dbWorld: dbWorldPosition,
            world: worldPosition
          });
          try {
            console.log(`[ELIN][2D][${s.id}] model.getData().bbox + metadata START`);
            console.log(JSON.stringify({
              bbox: modelData && modelData.bbox ? modelData.bbox : null,
              metadata: modelData && modelData.metadata ? modelData.metadata : null,
              derivedSheetMetrics: metricsUsed
            }, null, 2));
            console.log(`[ELIN][2D][${s.id}] model.getData().bbox + metadata END`);
          } catch (metaErr) {
            console.warn(`[ELIN][2D][${s.id}] Could not stringify bbox/metadata:`, metaErr && metaErr.message ? metaErr.message : metaErr);
          }
        }

        const accPosition = is2D
          ? this._getAcc2DPosition(s.dbWorld || s.worldPos)
          : dbWorldPosition;
        let accNormalizedPosition = is2D
          ? this._getAcc2DNormalizedPosition(s.dbWorld || s.worldPos)
          : dbWorldPosition;

        if (is2D && this._acc2dInvertY && accNormalizedPosition && Number.isFinite(accNormalizedPosition.y)) {
          const clamp01 = (n) => Math.max(0, Math.min(1, n));
          const yBeforeInvert = clamp01(Number(accNormalizedPosition.y));
          const invertedY = clamp01(1 - yBeforeInvert);
          console.log(`[ELIN][2D][${s.id}] Y inversion formula: 1.0 - y`, {
            yBeforeInvert,
            expression: `1.0 - ${yBeforeInvert}`,
            invertedY
          });
          accNormalizedPosition = {
            x: clamp01(Number(accNormalizedPosition.x)),
            y: Math.round(invertedY * 1000000) / 1000000,
            z: 0
          };

          const metrics = metricsUsed || this._get2DSheetMetrics();
          if (metrics && metrics.valid) {
            accPosition.y = Math.round((accNormalizedPosition.y * metrics.pageHeight) * 1000) / 1000;
          }
        }

        if (is2D) {
          console.log(`[ELIN][2D][${s.id}] final payload coordinates`, {
            accPosition,
            accNormalizedPosition,
            finalXY: {
              x: accPosition && Number.isFinite(accPosition.x) ? accPosition.x : null,
              y: accPosition && Number.isFinite(accPosition.y) ? accPosition.y : null
            }
          });
        }
        
        const linkedType = is2D
          ? (USE_2D_VECTOR_PIN ? 'TwoDVectorPushpin' : 'TwoDRasterPushpin')
          : 'ThreeDVectorPushpin';
        const strokeWidth = (typeof s.strokeWidth === 'number' ? s.strokeWidth : DEFAULT_STROKE_WIDTH);
        const coloredStampSvg = def ? this._applyStampStyle(def.svg, s.color, strokeWidth) : null;
        const coloredAccMarkupSvg = def ? this._applyStampStyle(def.accMarkupSvg || '', s.color, strokeWidth) : '';
        console.log(`[ELIN] Stamp ${s.id}: linkedDocumentType = ${linkedType}, accPosition =`, accPosition);

        return {
          id: s.id,

          // Backend-Mapping (issueSubtypeId)
          type,
          issueSubtypeId: (s.issueSubtypeId && activeSubtypeIds.has(String(s.issueSubtypeId)))
            ? String(s.issueSubtypeId)
            : activeDefaultSubtypeId,
          status,

          // Sichtbarer ACC-Titel + eindeutige Stempel-ID
          title: `ELIN: ${s.stampKey}${label ? ' [' + label + ']' : ''}${titleSuffix}`,
          description: customText ? `StampLabel: ${label || s.stampKey} | Text: ${customText}` : '',

          // Zusätzliche Metadaten (server kann sie verwenden oder ignorieren)
          stampKey: s.stampKey,
          stampLabel: label,
          color: s.color || null,
          text: s.text || '',
          scale: Number(s.scale) || 1,
          is3D: !is2D,
          linkedDocumentType: linkedType,

          // Wichtig für 2D ACC Pushpin
          position: accPosition,      // kompatibel zum bestehenden Backend
          accPosition: accPosition,   // explizit
          accNormalizedPosition,
          worldPosition: worldPosition,
          dbWorld: dbWorldPosition,

          viewId: viewableId,
          viewName: viewableName,
          projectId: selectedProjectId,
          hubId: selectedHubId,
          versionId: ctxVersionId,
          versionUrn: ctxVersionId,
          version: versionNum,
          createdAtVersion: versionNum,
          itemId: ctxItemId,
          containerId: null,
          linkedDocumentUrn: linkedDocumentUrnFromCtx,

          // SVG-Fragment + viewBox fuer Markups API POST.
          stampSvg: coloredStampSvg,
          stampViewBox: def ? def.viewBox : null,
          accMarkupSvg: coloredAccMarkupSvg,
          stampWidth: def ? (def.width || 0) : 0,
          stampHeight: def ? (def.height || 0) : 0
        };
      });

      const requestBody = {
        hubId: selectedHubId,
        projectId: selectedProjectId,
        stamps: payload.map((s) => {
          if (!is2D) return s;
          return {
            ...s,
            linkedDocumentUrn: linkedDocumentUrnFromCtx
          };
        })
      };

      try {
        console.log('[ELIN] /api/issues/create payload START');
        console.log(JSON.stringify(requestBody, null, 2));
        console.log('[ELIN] /api/issues/create payload END');
      } catch (payloadErr) {
        console.warn('[ELIN] Could not stringify /api/issues/create payload:', payloadErr && payloadErr.message ? payloadErr.message : payloadErr);
        console.log('[ELIN] /api/issues/create payload fallback object:', requestBody);
      }

      const res = await fetch('/api/issues/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody)
      });

      if (!res.ok) {
        let msg = res.statusText;
        try {
          const err = await res.json();
          if (err && err.message) msg = err.message;
        } catch (e) { /* ignore */ }
        throw new Error(msg);
      }

      let okMsg = `Erfolgreich: ${this._selected.length} Aufgabe(n) in ACC erstellt.`;
      try {
        const out = await res.json();
        if (out && out.message) okMsg = out.message;
      } catch (e) { /* ignore */ }
      alert(okMsg);
    }

    // ----------------------------- Styles -----------------------------
    _injectStyles() {
      if (document.getElementById('elin-stamp-extension-styles')) {
        this._styleEl = document.getElementById('elin-stamp-extension-styles');
        return;
      }

      const style = document.createElement('style');
      style.id = 'elin-stamp-extension-styles';
      style.textContent = `
        .elin-btn {
          border: 1px solid #c7c7c7;
          background: #ffffff;
          padding: 6px 10px;
          border-radius: 6px;
          cursor: pointer;
          font-size: 12px;
        }
        .elin-btn:hover { background: #f5f5f5; }
        .elin-btn--danger { border-color: #e16b6b; color: #b10000; }
        .elin-btn--danger:hover { background: #fff0f0; }
        .elin-btn--ghost { border: none; background: transparent; font-size: 14px; padding: 4px 8px; }
        .elin-btn--toggle.is-active { border-color: #005eb8; background: #e9f4ff; color: #005eb8; }
        .elin-btn:disabled { opacity: 0.45; cursor: not-allowed; }

        .elin-input {
          width: 100%;
          box-sizing: border-box;
          padding: 8px 10px;
          border-radius: 8px;
          border: 1px solid #c7c7c7;
          font-size: 12px;
          outline: none;
          background: rgba(255,255,255,0.9);
          color: #000;
        }

        .elin-select {
          width: 100%;
          padding: 6px 10px;
          border-radius: 8px;
          border: 1px solid #c7c7c7;
          font-size: 12px;
          background: rgba(255,255,255,0.9);
          color: #000;
        }

        .elin-range { width: 100%; }

        .elin-launcher-btn {
          position: static;
          z-index: auto;
        }
        .elin-launcher-btn:hover { background: rgba(255,255,255,0.2); }
        .elin-launcher-btn.is-placing {
          border-color: rgba(255,255,255,0.7);
          box-shadow: 0 0 0 3px rgba(255,255,255,0.14);
        }

        /* Stamp overlay */
        .elin-stamp {
          position: absolute;
          z-index: 1000;
          pointer-events: auto;
          width: ${this._baseSizePx}px;
          height: ${this._baseSizePx}px;
          transform: translate(-50%, -50%) scale(1);
          transform-origin: center center;
          user-select: none;
          touch-action: none;
        }

        .elin-stamp__body {
          width: 100%;
          height: 100%;
          background: transparent;
          border-radius: 0;
          border: none;
          display: flex;
          align-items: center;
          justify-content: center;
          box-shadow: none;
          overflow: hidden;
        }

        .elin-stamp__svg { width: 88%; height: 88%; }
        .elin-stamp--drawing .elin-stamp__svg { width: 100%; height: 100%; }

        .elin-stamp__custom-text {
          position: absolute;
          top: 100%;
          left: 50%;
          transform: translateX(-50%);
          margin-top: 2px;
          white-space: nowrap;
          font-size: 12px;
          font-weight: 700;
          pointer-events: auto;
          cursor: grab;
          user-select: none;
          text-shadow: 1px 1px 0 #fff, -1px -1px 0 #fff, 1px -1px 0 #fff, -1px 1px 0 #fff;
        }

        .elin-stamp__custom-text:active { cursor: grabbing; }

        .elin-stamp.selected .elin-stamp__body {
          outline: none;
          box-shadow: none;
        }

        /* Picker panel */
        .elin-stamp-picker {
          position: absolute;
          top: 48px;
          left: 10px;
          width: 420px;
          max-height: 75%;
          z-index: 10001;
          background: white;
          border: 1px solid #d0d0d0;
          border-radius: 12px;
          box-shadow: 0 8px 30px rgba(0,0,0,0.18);
          display: flex;
          flex-direction: column;
          overflow: hidden;
        }

        .elin-stamp-picker__header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 8px;
          padding: 10px 10px;
          border-bottom: 1px solid #eee;
        }
        .elin-stamp-picker__header-actions { display: flex; align-items: center; gap: 6px; }
        .elin-stamp-picker__title { font-weight: 700; font-size: 13px; }
        .elin-stamp-picker__body { padding: 10px; display: flex; flex-direction: column; gap: 8px; }
        .elin-stamp-picker__meta { font-size: 11px; color: #666; }
        .elin-stamp-picker__list {
          overflow: auto;
          border: 1px solid #eee;
          border-radius: 10px;
          max-height: 380px;
          background: #fff;
        }
        .elin-stamp-picker__empty {
          padding: 12px;
          font-size: 12px;
          color: #666;
        }

        .elin-stamp-item {
          width: 100%;
          display: grid;
          grid-template-columns: 42px 1fr auto;
          align-items: center;
          gap: 10px;
          padding: 8px 10px;
          border: none;
          background: white;
          cursor: pointer;
          text-align: left;
          border-bottom: 1px solid #f1f1f1;
        }
        .elin-stamp-item:hover { background: #f7fbff; }
        .elin-stamp-item.is-active { background: #eef7ff; }
        .elin-stamp-item__preview {
          width: 36px;
          height: 36px;
          border: 1px solid #eee;
          border-radius: 8px;
          display: flex;
          align-items: center;
          justify-content: center;
          background: rgba(255,255,255,0.8);
        }
        .elin-stamp-item__preview svg { width: 85%; height: 85%; }
        .elin-stamp-item__key { font-size: 12px; font-weight: 700; display: block; }
        .elin-stamp-item__label { font-size: 11px; color: #666; display: block; }
        .elin-stamp-item__action {
          font-size: 11px;
          color: #005eb8;
          white-space: nowrap;
          padding-left: 6px;
        }

        .elin-stamp-picker__footer {
          border-top: 1px solid #eee;
          padding: 10px;
          font-size: 11px;
          color: #666;
          background: #fafafa;
          line-height: 1.35;
        }

        /* Properties panel */
        .elin-properties-panel {
          position: absolute;
          top: 10px;
          right: 10px;
          width: min(320px, calc(100vw - 20px));
          z-index: 10001;
          background: rgba(255,255,255,0.96);
          border: 1px solid #d0d0d0;
          border-radius: 12px;
          box-shadow: 0 8px 30px rgba(0,0,0,0.18);
          padding: 12px;
          display: flex;
          flex-direction: column;
          gap: 10px;
          touch-action: none;
          max-height: 50vh;
          overflow-y: auto;
        }
        .elin-properties-panel.is-collapsed {
          max-height: none;
          overflow: hidden;
          gap: 0;
          padding-top: 8px;
          padding-bottom: 8px;
        }
        .elin-properties-panel__content {
          display: flex;
          flex-direction: column;
          gap: 10px;
          overflow-y: auto;
        }
        .elin-properties-panel.is-collapsed .elin-properties-panel__content {
          display: none;
        }
        .elin-panel-collapse-btn {
          margin-left: auto;
          min-width: 24px;
          font-size: 14px;
          line-height: 1;
          padding: 0 6px;
        }
        .elin-properties-panel__header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          cursor: grab;
          touch-action: none;
        }
        .elin-properties-panel__header:active { cursor: grabbing; }
        .elin-properties-panel__title { font-weight: 700; font-size: 13px; }
        .elin-properties-panel__row {
          display: grid;
          grid-template-columns: 90px 1fr;
          gap: 10px;
          align-items: center;
        }
        .elin-properties-panel__label { font-size: 11px; color: #666; }
        .elin-properties-panel__value { font-size: 12px; font-weight: 700; }
        .elin-properties-panel__actions { display: flex; gap: 8px; }
        .elin-properties-panel__actions .elin-btn {
          flex: 1 1 0;
          min-width: 0;
          min-height: 36px;
          height: 36px;
          display: flex;
          align-items: center;
          justify-content: center;
        }

        .adsk-viewing-viewer .screen-mode-mask,
        .adsk-viewing-viewer [class*="loading-mask"],
        .adsk-viewing-viewer .docking-panel-container-solid-color-a,
        .adsk-viewing-viewer .docking-panel-container-solid-color-b {
          background: transparent !important;
          box-shadow: none !important;
        }

        @media (max-width: 1400px) {
          .elin-properties-panel {
            left: 10px;
            right: auto;
            bottom: 10px;
            top: auto;
            width: min(360px, calc(100vw - 20px));
          }

        }
      `;
      document.head.appendChild(style);
      this._styleEl = style;
    }
  }

  Autodesk.Viewing.theExtensionManager.registerExtension('ElinStampExtension', ElinStampExtension);
})();
