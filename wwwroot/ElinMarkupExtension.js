/* global Autodesk */
(function () {
  'use strict';

  const elinUi = window.ELIN_UI || {};

  /* ─── Tool definitions ──────────────────────────────────────── */
  const MARKUP_TOOL_DEFS = [
    { id: 'arrow',     label: 'Pfeil',     ctor: 'EditModeArrow' },
    { id: 'freehand',  label: 'Freihand',  ctor: 'EditModeFreehand' },
    { id: 'rectangle', label: 'Rechteck',  ctor: 'EditModeRectangle' },
    { id: 'cloud',     label: 'Wolke',     ctor: 'EditModeCloud' },
    { id: 'text',      label: 'Text',      ctor: 'EditModeText' }
  ];

  /* ─── Utility helpers ───────────────────────────────────────── */
  const safeClosest = elinUi.safeClosest || function (el, sel) {
    if (!el || !el.closest) return null;
    return el.closest(sel);
  };

  const bindFloatingPanelDrag = elinUi.bindFloatingPanelDrag || function () {
    return function () {};
  };

  function uid() {
    return 'drawing-' + Date.now().toString(36) + '-' + Math.random().toString(16).slice(2);
  }

  function getToolLabel(toolId) {
    const def = MARKUP_TOOL_DEFS.find((t) => t.id === toolId);
    return def ? def.label : 'Markierung';
  }

  /* ─── SVG helpers ───────────────────────────────────────────── */
  function parseSvgViewBox(svgText) {
    const m = String(svgText || '').match(/viewBox\s*=\s*['"]([^'"]+)['"]/i);
    if (!m) return null;
    const p = m[1].trim().split(/[\s,]+/).map(Number);
    if (p.length !== 4 || p.some((v) => !Number.isFinite(v))) return null;
    return { minX: p[0], minY: p[1], width: Math.abs(p[2]) || 1, height: Math.abs(p[3]) || 1 };
  }

  function inferToolIdFromSvg(svgText, fallback) {
    const src = String(svgText || '').toLowerCase();
    if (!src) return fallback || 'freehand';
    const metaMatch = src.match(/<markup_element\b[^>]*\btype=["']([^"']+)["']/i);
    if (metaMatch) {
      const t = metaMatch[1].trim().toLowerCase();
      if (t === 'label' || t === 'text') return 'text';
      if (t === 'cloud') return 'cloud';
      if (t === 'rectangle') return 'rectangle';
      if (t === 'arrow') return 'arrow';
      if (t === 'freehand') return 'freehand';
    }
    if (/<text\b|type="label"/i.test(src)) return 'text';
    if (/cloud/i.test(src)) return 'cloud';
    if (/<rect\b/i.test(src)) return 'rectangle';
    if (/arrow|marker-end/i.test(src)) return 'arrow';
    return fallback || 'freehand';
  }

  function isMeaningfulSvgElement(node) {
    if (!node || node.nodeType !== 1) return false;
    const tag = (node.nodeName || '').toLowerCase();
    if (!tag) return false;
    if (['metadata', 'defs', 'clippath', 'title', 'desc', 'style'].indexOf(tag) >= 0) return false;
    if (['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'image', 'foreignobject'].indexOf(tag) >= 0) return true;
    return Array.from(node.childNodes || []).some(isMeaningfulSvgElement);
  }

  function splitSvgPayload(svgText) {
    const src = String(svgText || '').trim();
    if (!src) return [];
    let doc;
    try { doc = new DOMParser().parseFromString(src, 'image/svg+xml'); } catch (_) { return []; }
    const root = doc && doc.documentElement;
    if (!root || root.nodeName.toLowerCase() === 'parsererror') return [];

    const children = Array.from(root.childNodes).filter(isMeaningfulSvgElement);
    if (children.length === 0) {
      return isMeaningfulSvgElement(root) ? [src] : [];
    }

    const ser = new XMLSerializer();
    return children.map((child) => {
      const standalone = doc.implementation.createDocument('http://www.w3.org/2000/svg', 'svg', null);
      const svgEl = standalone.documentElement;
      Array.from(root.attributes).forEach((a) => svgEl.setAttribute(a.name, a.value));
      svgEl.appendChild(child.cloneNode(true));
      return ser.serializeToString(svgEl);
    }).filter(Boolean);
  }

  /* ─── Extension ─────────────────────────────────────────────── */
  class ElinMarkupExtension extends Autodesk.Viewing.Extension {
    constructor(viewer, options) {
      super(viewer, options);
      this._ctxMenuId = 'elin-markup-menu';
      this._panel = null;
      this._launcherBtn = null;
      this._styleEl = null;
      this._markupsCore = null;

      this._drawings = [];
      this._baseDrawingCount = 0;
      this._knownEditLayerCount = 0;
      this._selectedDrawingId = '';
      this._activeToolId = 'arrow';
      this._isPanelOpen = false;
      this._isEditMode = false;
      this._syncDebounceTimer = null;
      this._hasPendingEdits = false;
      this._persistedDrawingCounters = { arrow: 0, freehand: 0, rectangle: 0, cloud: 0, text: 0 };

      this._onModelChangingBound = () => this._handleModelChanging();
      this._onKeyDownBound = (ev) => this._handleKeyDown(ev);
      this._onMarkupChangedBound = () => this._onMarkupChanged();
    }

        /* ── Lifecycle ────────────────────────────────────────────── */
    load() {
      this._injectStyles();
      this._createLauncherButton();
      this._createPanel();

      /* On model change: clean up state. MODEL_ROOT_LOADED fires inside
         EventDispatcher - only safe to reset state, not touch MarkupsCore. */
      this.viewer.addEventListener(Autodesk.Viewing.MODEL_ROOT_LOADED_EVENT, this._onModelChangingBound);
      this.viewer.container.addEventListener('keydown', this._onKeyDownBound, true);

      this.viewer.registerContextMenuCallback(this._ctxMenuId, (menu) => {
        menu.addMenuItem('ELIN: Zeichnen/Markieren öffnen', () => {
          this._togglePanel(true).catch((err) => console.warn('[ELIN-MARKUP]', err));
        });
      });

      return true;
    }

    unload() {
      this.viewer.removeEventListener(Autodesk.Viewing.MODEL_ROOT_LOADED_EVENT, this._onModelChangingBound);
      this.viewer.container.removeEventListener('keydown', this._onKeyDownBound, true);
      if (this._syncDebounceTimer) { clearTimeout(this._syncDebounceTimer); this._syncDebounceTimer = null; }
      try { this.viewer.unregisterContextMenuCallback(this._ctxMenuId); } catch (_) {}

      if (this._panel) this._panel.remove();
      if (this._launcherBtn) this._launcherBtn.remove();
      if (this._styleEl) this._styleEl.remove();

      this._panel = null;
      this._launcherBtn = null;
      this._styleEl = null;
      this._markupsCore = null;
      this._drawings = [];
      this._selectedDrawingId = '';
      this._isPanelOpen = false;
      this._isEditMode = false;
      this._persistedDrawingCounters = { arrow: 0, freehand: 0, rectangle: 0, cloud: 0, text: 0 };
      return true;
    }

    /* MODEL_ROOT_LOADED: safe state reset only */
    _handleModelChanging() {
      console.log('[ELIN-MARKUP] MODEL_ROOT_LOADED - state reset');
      if (this._syncDebounceTimer) { clearTimeout(this._syncDebounceTimer); this._syncDebounceTimer = null; }
      this._detachMarkupChangeListener();
      this._isEditMode = false;
      this._hasPendingEdits = false;
      this._drawings = [];
      this._baseDrawingCount = 0;
      this._knownEditLayerCount = 0;
      this._selectedDrawingId = '';
      this._persistedDrawingCounters = this._readPersistedDrawingCounters();
      if (this._isPanelOpen) {
        this._isPanelOpen = false;
        if (this._panel) this._panel.style.display = 'none';
        if (this._launcherBtn) this._launcherBtn.style.display = '';
      }
    }

    _handleKeyDown(ev) {
      if (!this._isPanelOpen) return;
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        this._togglePanel(false).catch((err) => this._setMeta('Fehler: ' + err.message));
      }
    }

    /* ── MarkupsCore management ──────────────────────────────── */
    async _ensureMarkupsCore() {
      if (this._markupsCore) return this._markupsCore;
      try {
        this._markupsCore = await this.viewer.loadExtension('Autodesk.Viewing.MarkupsCore');
      } catch (e) {
        console.warn('[ELIN-MARKUP] MarkupsCore nicht verfuegbar:', e);
      }
      return this._markupsCore;
    }

    async _resetMarkupsCore() {
      this._detachMarkupChangeListener();
      if (this._markupsCore) {
        try { if (this._isEditMode) this._markupsCore.leaveEditMode(); } catch (_) {}
        try { this.viewer.unloadExtension('Autodesk.Viewing.MarkupsCore'); } catch (_) {}
      }
      this._markupsCore = null;
      this._isEditMode = false;
      return this._ensureMarkupsCore();
    }

    /* ── Panel toggle ────────────────────────────────────────── */
    async _togglePanel(forceOpen) {
      const open = typeof forceOpen === 'boolean' ? forceOpen : !this._isPanelOpen;
      if (open === this._isPanelOpen) return;
      if (open) { await this._openPanel(); }
      else { await this._closePanel(); }
    }

    async _openPanel() {
      if (!this._panel) return;
      this._isPanelOpen = true;
      this._panel.style.display = 'block';
      if (this._launcherBtn) this._launcherBtn.style.display = 'none';

      /* Always start fresh edit mode – MarkupsCore is cleared on close
         because drawings are converted to stamps on panel close. */
      this._refreshPanelState();
      await this._enterEditWithMarkups();
    }

    async _closePanel() {
      if (!this._panel) return;
      this._detachMarkupChangeListener();

      console.log('[ELIN-MARKUP DEBUG] close panel start', {
        isEditMode: this._isEditMode,
        drawingsCount: this._drawings.length,
        baseDrawingCount: this._baseDrawingCount,
        knownEditLayerCount: this._knownEditLayerCount,
        activeToolId: this._activeToolId
      });

      /* Final sync before conversion: do this unconditionally while edit mode is active.
         Relying on history events or the debounce timer is not sufficient because users can
         close the panel immediately after drawing, before any pending sync has run. */
      if (this._isEditMode) {
        this._syncLiveMarkupsToList();
      }
      this._hasPendingEdits = false;

      /* Update SVGs for any moved/resized edit-layer markups before saving */
      this._refreshEditLayerSvgs();

      /* Extract world positions from MarkupsCore shapes BEFORE clearing.
         Each markup shape's bounding rect center is converted to world coordinates
         so the drawing stamp lands at the exact same position as the markup.
         The display size is computed later via worldToClient projection in ElinStampExtension. */
      const markupWorldPositions = [];
      const core = this._markupsCore;
      if (core && Array.isArray(core.markups)) {
        const canvasRect = this.viewer.canvas.getBoundingClientRect();
        for (const markup of core.markups) {
          const shape = markup.shape || markup.markup;
          let wp = null;
          if (shape) {
            try {
              const r = shape.getBoundingClientRect();
              if (r.width > 0 || r.height > 0) {
                const cx = (r.left + r.width / 2) - canvasRect.left;
                const cy = (r.top + r.height / 2) - canvasRect.top;
                const hit = this.viewer.clientToWorld(cx, cy, true);
                const p = hit ? (hit.point || hit.intersectPoint || hit) : null;
                if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) {
                  wp = { x: p.x, y: p.y, z: Number.isFinite(p.z) ? p.z : 0 };
                }
              }
            } catch (_) {}
          }
          markupWorldPositions.push(wp);
        }
      }

      /* Convert edit-layer markups to stamps.
         Use the current MarkupsCore SVG payload as source of truth because the live list in
         this._drawings can legitimately lag behind or miss the latest markup. */
      let convertedCount = 0;
      const nextCounters = { ...this._persistedDrawingCounters };
      const stampExt = this.viewer.getExtension('ElinStampExtension');
      if (stampExt && typeof stampExt.addDrawingStamp === 'function') {
        let currentParts = [];
        if (core) {
          try {
            const svgPayload = core.generateData ? String(core.generateData() || '').trim() : String((core.getData && core.getData()) || '').trim();
            currentParts = splitSvgPayload(svgPayload);
          } catch (_) {
            currentParts = [];
          }
        }

        const listDrawings = this._drawings.slice(this._baseDrawingCount);
        const sourceCount = Math.max(currentParts.length, listDrawings.length);
        console.log('[ELIN-MARKUP DEBUG] close panel conversion sources', {
          currentPartsCount: currentParts.length,
          listDrawingsCount: listDrawings.length,
          markupWorldPositionsCount: markupWorldPositions.length,
          sourceCount,
          stampCountBefore: Array.isArray(stampExt._stamps) ? stampExt._stamps.length : 'n/a'
        });
        for (let i = 0; i < sourceCount; i++) {
          const svg = currentParts[i] || (listDrawings[i] && listDrawings[i].svg) || '';
          if (!svg) continue;

          const existing = listDrawings[i] || null;
          const toolId = existing && existing.toolId ? existing.toolId : inferToolIdFromSvg(svg, this._activeToolId);
          let title = existing && existing.title ? existing.title : '';
          if (!title) {
            const titleKey = Object.prototype.hasOwnProperty.call(nextCounters, toolId) ? toolId : 'freehand';
            nextCounters[titleKey] = (nextCounters[titleKey] || 0) + 1;
            title = getToolLabel(titleKey) + ' ' + nextCounters[titleKey];
          } else if (Object.prototype.hasOwnProperty.call(nextCounters, toolId || '')) {
            const match = String(title).match(/(\d+)\s*$/);
            const index = match ? parseInt(match[1], 10) : 0;
            if (Number.isFinite(index) && index > nextCounters[toolId]) nextCounters[toolId] = index;
          }

          const svgViewBox = (existing && existing.svgViewBox) || parseSvgViewBox(svg);
          const vb = svgViewBox
            ? (svgViewBox.minX + ' ' + svgViewBox.minY + ' ' + svgViewBox.width + ' ' + svgViewBox.height)
            : '0 0 1 1';

          stampExt.addDrawingStamp({
            svg,
            viewBox: vb,
            toolId: toolId || 'freehand',
            label: title,
            worldPos: markupWorldPositions[i] || null,
            save: false
          });
          console.log('[ELIN-MARKUP DEBUG] converted markup to stamp', {
            index: i,
            label: title,
            toolId: toolId || 'freehand',
            stampCountNow: Array.isArray(stampExt._stamps) ? stampExt._stamps.length : 'n/a'
          });
          convertedCount++;
        }
        if (convertedCount > 0) {
          if (typeof stampExt.setDrawingCounters === 'function') {
            stampExt.setDrawingCounters(nextCounters, false);
          }
          this._persistedDrawingCounters = nextCounters;
          console.log('[ELIN-MARKUP DEBUG] conversion summary', {
            convertedCount,
            stampCountBeforeSave: Array.isArray(stampExt._stamps) ? stampExt._stamps.length : 'n/a',
            libraryCountBeforeSave: Array.isArray(stampExt._stamps) ? stampExt._stamps.filter((s) => (s.sourceType || 'library') === 'library').length : 'n/a',
            drawingCountBeforeSave: Array.isArray(stampExt._stamps) ? stampExt._stamps.filter((s) => s.sourceType === 'drawing').length : 'n/a'
          });
          if (stampExt._saveStampsToServer) await stampExt._saveStampsToServer();
        } else {
          console.log('[ELIN-MARKUP DEBUG] conversion produced no stamps');
        }
      } else {
        console.warn('[ELIN-MARKUP DEBUG] stamp extension missing during close conversion');
      }

      /* Clear MarkupsCore - drawings are now stamps */
      if (this._markupsCore) {
        try { if (this._isEditMode) this._markupsCore.leaveEditMode(); } catch (_) {}
        try { if (this._markupsCore.hide) this._markupsCore.hide(); } catch (_) {}
      }
      this._isEditMode = false;
      this._drawings = [];
      this._baseDrawingCount = 0;
      this._knownEditLayerCount = 0;

      this._isPanelOpen = false;
      this._panel.style.display = 'none';
      if (this._launcherBtn) this._launcherBtn.style.display = '';
      this._refreshPanelState();
      this._setMeta(convertedCount > 0 ? convertedCount + ' Markierung(en) als Stempel gespeichert.' : 'Panel geschlossen.');
    }

    /* ── Edit mode with markups ──────────────────────────────── */
    async _enterEditWithMarkups() {
      const core = await this._resetMarkupsCore();
      if (!core) return;

      /* Start clean edit session – no base drawings to load.
         Drawings are converted to stamps on panel close, so each
         session starts fresh. */
      if (core.show) core.show();
      if (core.enterEditMode) core.enterEditMode();
      this._isEditMode = true;
      this._hasPendingEdits = false;
      this._drawings = [];
      this._baseDrawingCount = 0;
      this._knownEditLayerCount = 0;
      this._persistedDrawingCounters = this._readPersistedDrawingCounters();
      await this._applyActiveTool(core);

      /* Listen for live markup changes to update the list immediately */
      this._attachMarkupChangeListener(core);
      this._setMeta('Zeichenmodus aktiv – neues Werkzeug wählen und zeichnen.');
    }

    /* ── Live sync: markup list updates on every draw action ── */
    _attachMarkupChangeListener(core) {
      this._detachMarkupChangeListener();
      if (!core) return;
      const ns = Autodesk && Autodesk.Viewing && Autodesk.Viewing.Extensions
        && Autodesk.Viewing.Extensions.Markups && Autodesk.Viewing.Extensions.Markups.Core
        ? Autodesk.Viewing.Extensions.Markups.Core : null;
      const evName = (ns && ns.EVENT_HISTORY_CHANGED) || 'EVENT_HISTORY_CHANGED';
      core.addEventListener(evName, this._onMarkupChangedBound);
      this._liveListenerEvent = evName;
    }

    _detachMarkupChangeListener() {
      if (this._liveListenerEvent && this._markupsCore) {
        try { this._markupsCore.removeEventListener(this._liveListenerEvent, this._onMarkupChangedBound); } catch (_) {}
      }
      this._liveListenerEvent = null;
      if (this._syncDebounceTimer) { clearTimeout(this._syncDebounceTimer); this._syncDebounceTimer = null; }
    }

    _onMarkupChanged() {
      this._hasPendingEdits = true;
      /* Skip live sync for text tool – generateData() disrupts the inline text editor */
      if (this._activeToolId === 'text') return;
      /* Debounce: wait 350ms after last change before syncing list */
      if (this._syncDebounceTimer) clearTimeout(this._syncDebounceTimer);
      this._syncDebounceTimer = setTimeout(() => {
        this._syncDebounceTimer = null;
        this._syncLiveMarkupsToList();
      }, 350);
    }

    _syncLiveMarkupsToList() {
      const core = this._markupsCore;
      if (!core || !this._isEditMode) return;

      let svgPayload = '';
      try {
        if (core.generateData) svgPayload = String(core.generateData() || '').trim();
        else if (core.getData) svgPayload = String(core.getData() || '').trim();
      } catch (err) {
        console.warn('[ELIN-MARKUP] generateData failed during live-sync:', err);
        return;
      }
      if (!svgPayload) return;

      const parts = splitSvgPayload(svgPayload);
      const baseLen = this._baseDrawingCount;
      const now = new Date().toISOString();

      if (parts.length < this._knownEditLayerCount) {
        this._drawings.splice(baseLen + parts.length, Math.max(0, this._knownEditLayerCount - parts.length));
        this._knownEditLayerCount = parts.length;
        if (this._selectedDrawingId && !this._drawings.some((d) => d.id === this._selectedDrawingId)) {
          const fallback = this._drawings[this._drawings.length - 1] || null;
          this._selectedDrawingId = fallback ? fallback.id : '';
        }
      }

      /* Append new markups (edit-layer count increased) */
      if (parts.length > this._knownEditLayerCount) {
        const addedCount = parts.length - this._knownEditLayerCount;
        for (let i = this._knownEditLayerCount; i < parts.length; i++) {
          const svg = parts[i];
          const toolId = inferToolIdFromSvg(svg, this._activeToolId);
          const title = this._allocateDrawingTitle(toolId);
          this._drawings.push({
            id: uid(),
            title,
            isCustomTitle: false,
            toolId,
            svg,
            svgViewBox: parseSvgViewBox(svg),
            createdAt: now,
            updatedAt: now,
            ...this._buildMetadata(svg, toolId)
          });
        }
        this._knownEditLayerCount = parts.length;
        console.log('[ELIN-MARKUP] live-sync: added', addedCount, 'new, total', this._drawings.length);
      }

      /* Update SVGs for existing edit-layer drawings (moves, resizes) */
      for (let i = 0; i < Math.min(parts.length, this._knownEditLayerCount); i++) {
        const drawIdx = baseLen + i;
        if (drawIdx < this._drawings.length) {
          this._drawings[drawIdx].svg = parts[i];
          this._drawings[drawIdx].svgViewBox = parseSvgViewBox(parts[i]);
          this._drawings[drawIdx].updatedAt = now;
        }
      }
      this._refreshPanelState();
    }

    /* Update edit-layer SVGs (captures moves/resizes) */
    _refreshEditLayerSvgs() {
      const core = this._markupsCore;
      if (!core || !this._isEditMode) return;

      let svgPayload = '';
      try {
        if (core.generateData) svgPayload = String(core.generateData() || '').trim();
        else if (core.getData) svgPayload = String(core.getData() || '').trim();
      } catch (_) { return; }
      if (!svgPayload) return;

      const parts = splitSvgPayload(svgPayload);
      const baseLen = this._baseDrawingCount;
      const now = new Date().toISOString();
      for (let i = 0; i < parts.length && (baseLen + i) < this._drawings.length; i++) {
        this._drawings[baseLen + i].svg = parts[i];
        this._drawings[baseLen + i].svgViewBox = parseSvgViewBox(parts[i]);
        this._drawings[baseLen + i].updatedAt = now;
      }
    }

    async _applyActiveTool(coreInstance) {
      const core = coreInstance || this._markupsCore;
      if (!core || !this._isEditMode) return;

      const toolDef = MARKUP_TOOL_DEFS.find((t) => t.id === this._activeToolId) || MARKUP_TOOL_DEFS[0];
      const ns = Autodesk && Autodesk.Viewing && Autodesk.Viewing.Extensions
        && Autodesk.Viewing.Extensions.Markups && Autodesk.Viewing.Extensions.Markups.Core
        ? Autodesk.Viewing.Extensions.Markups.Core
        : null;

      if (ns && toolDef.ctor && ns[toolDef.ctor] && core.changeEditMode) {
        core.changeEditMode(new ns[toolDef.ctor](core));
        return;
      }
      if (core.setEditMode) { core.setEditMode(toolDef.id); return; }
      if (core.selectTool) { core.selectTool(toolDef.id); return; }
      if (core.activateTool) { core.activateTool(toolDef.id); return; }
    }

    /* ── CRUD operations ─────────────────────────────────────── */
    async _renameSelectedDrawing() {
      const drawing = this._drawings.find((d) => d.id === this._selectedDrawingId);
      if (!drawing) { this._setMeta('Keine Markierung ausgewählt.'); return; }

      const newTitle = window.prompt('Neuer Name:', drawing.title || '');
      if (newTitle === null) return;
      const trimmed = newTitle.trim();
      if (!trimmed) { this._setMeta('Name darf nicht leer sein.'); return; }

      drawing.title = trimmed;
      drawing.isCustomTitle = true;
      drawing.updatedAt = new Date().toISOString();
            this._refreshPanelState();
      this._setMeta('Umbenannt.');
    }

    async _deleteSelectedDrawing() {
      const targetId = this._selectedDrawingId;
      if (!targetId) { this._setMeta('Keine Markierung ausgewählt.'); return; }

      const idx = this._drawings.findIndex((d) => d.id === targetId);
      if (idx < 0) {
        this._setMeta('Markierung nicht mehr vorhanden.');
        this._refreshPanelState();
        return;
      }

      const editIdx = idx - this._baseDrawingCount;
      let needsFullReset = false;

      if (editIdx >= 0) {
        /* Edit-layer drawing: try to remove from MarkupsCore's internal array */
        const core = this._markupsCore;
        if (core && Array.isArray(core.markups) && editIdx < core.markups.length) {
          try {
            const markup = core.markups[editIdx];
            /* Deselect if this is the selected markup */
            if (core.selectedMarkup === markup && core.selectMarkup) {
              core.selectMarkup(null);
            }
            /* Remove SVG element from DOM */
            const svgNode = markup.shape || markup.markup;
            if (svgNode && svgNode.parentNode) {
              svgNode.parentNode.removeChild(svgNode);
            }
            /* Remove bounds/handles if any */
            if (markup.boundingBox && markup.boundingBox.parentNode) {
              markup.boundingBox.parentNode.removeChild(markup.boundingBox);
            }
            /* Remove from MarkupsCore internal array */
            core.markups.splice(editIdx, 1);
            this._knownEditLayerCount = Math.max(0, this._knownEditLayerCount - 1);
            console.log('[ELIN-MARKUP] removed markup from edit layer at index', editIdx);
          } catch (err) {
            console.warn('[ELIN-MARKUP] failed to remove markup from MarkupsCore:', err);
            needsFullReset = true;
          }
        } else {
          console.warn('[ELIN-MARKUP] core.markups not accessible or index out of range');
          needsFullReset = true;
        }
      } else {
        /* Base (view-layer) drawing: can't remove from MarkupsCore view layer */
        this._baseDrawingCount = Math.max(0, this._baseDrawingCount - 1);
        needsFullReset = true;
      }

      /* Remove from our data */
      this._drawings.splice(idx, 1);
      const fallback = this._drawings[idx] || this._drawings[idx - 1] || null;
      this._selectedDrawingId = fallback ? fallback.id : '';
      this._refreshPanelState();

      if (needsFullReset && this._isPanelOpen) {
        /* Can't surgically remove from view layer – do a full reset */
        await this._enterEditWithMarkups();
      }

      this._setMeta('Gelöscht.');
    }

    /* ── Auto-Titles ─────────────────────────────────────────── */
    _normalizeDrawingCounters(raw) {
      const base = { arrow: 0, freehand: 0, rectangle: 0, cloud: 0, text: 0 };
      const src = (raw && typeof raw === 'object') ? raw : {};
      for (const key of Object.keys(base)) {
        const value = Number(src[key]);
        base[key] = Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
      }
      return base;
    }

    _readPersistedDrawingCounters() {
      const stampExt = this.viewer && this.viewer.getExtension ? this.viewer.getExtension('ElinStampExtension') : null;
      if (stampExt && typeof stampExt.getDrawingCounters === 'function') {
        return this._normalizeDrawingCounters(stampExt.getDrawingCounters());
      }
      return this._normalizeDrawingCounters(this._persistedDrawingCounters);
    }

    _allocateDrawingTitle(toolId) {
      const key = Object.prototype.hasOwnProperty.call(this._persistedDrawingCounters, toolId) ? toolId : 'freehand';
      this._persistedDrawingCounters[key] = (this._persistedDrawingCounters[key] || 0) + 1;
      return getToolLabel(key) + ' ' + this._persistedDrawingCounters[key];
    }

    /* ── Metadata ─────────────────────────────────────────────── */
    _resolveTreeCtx() {
      const ctx = (window.ELIN_TREE_CTX && typeof window.ELIN_TREE_CTX === 'object') ? window.ELIN_TREE_CTX : {};
      return {
        hubId: String(ctx.hubId || '').trim(),
        projectId: String(ctx.projectId || '').trim(),
        itemId: String(ctx.itemId || '').trim(),
        versionId: String(ctx.versionId || '').trim()
      };
    }

    _buildMetadata(svgText, toolId) {
      const model = this.viewer.model;
      const docNode = model && model.getDocumentNode ? model.getDocumentNode() : null;
      const ctx = this._resolveTreeCtx();
      return {
        schemaVersion: 2,
        sourceType: 'drawing',
        toolId,
        hubId: ctx.hubId,
        projectId: ctx.projectId,
        itemId: ctx.itemId,
        versionId: ctx.versionId,
        viewId: (docNode && docNode.data && docNode.data.guid) ? String(docNode.data.guid) : '',
        viewName: (docNode && docNode.data && docNode.data.name) ? String(docNode.data.name) : ''
      };
    }

    /* ── UI: Launcher button ─────────────────────────────────── */
    _createLauncherButton() {
      const host = document.getElementById('header-actions');
      if (!host) return;

      const existing = document.getElementById('elin-markup-launcher-btn');
      if (existing) existing.remove();

      const btn = document.createElement('button');
      btn.id = 'elin-markup-launcher-btn';
      btn.type = 'button';
      btn.className = 'header-btn elin-header-tool-btn elin-markup-launcher-btn';
      btn.textContent = 'ELIN Zeichnen';
      btn.title = 'Zeichnen/Markieren öffnen';
      btn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this._togglePanel().catch((err) => this._setMeta('Fehler: ' + err.message));
      });
      host.appendChild(btn);
      this._launcherBtn = btn;
    }

    /* ── UI: Panel ────────────────────────────────────────────── */
    _createPanel() {
      const panel = document.createElement('div');
      panel.className = 'elin-markup-panel';
      panel.style.display = 'none';

      panel.innerHTML = [
        '<div class="elin-markup-panel__header">',
        '  <div class="elin-markup-panel__title">ELIN Zeichnen/Markieren</div>',
        '  <button class="elin-btn elin-btn--ghost" type="button" data-action="close">\u2715</button>',
        '</div>',
        '<div class="elin-markup-panel__body">',
        '  <div class="elin-markup-panel__section">',
        '    <div class="elin-markup-panel__label">Werkzeug</div>',
        '    <select class="elin-select" data-role="toolselect"></select>',
        '  </div>',
        '  <div class="elin-markup-panel__section">',
        '    <div class="elin-markup-panel__label">Gespeicherte Markierungen</div>',
        '    <select class="elin-select" data-role="drawingselect" size="6"></select>',
        '  </div>',
        '  <div class="elin-markup-panel__actions">',
        '    <button class="elin-btn" type="button" data-action="rename">Umbenennen</button>',
        '    <button class="elin-btn elin-btn--danger" type="button" data-action="delete">Löschen</button>',
        '  </div>',
        '  <div class="elin-markup-panel__meta" data-role="meta">Bereit.</div>',
        '</div>'
      ].join('\n');

      /* Tool dropdown */
      const toolSel = panel.querySelector('[data-role="toolselect"]');
      toolSel.innerHTML = MARKUP_TOOL_DEFS.map((t) => '<option value="' + t.id + '">' + t.label + '</option>').join('');
      toolSel.value = this._activeToolId;
      toolSel.addEventListener('change', () => {
        const prevTool = this._activeToolId;
        this._activeToolId = toolSel.value || 'arrow';
        if (this._isEditMode) {
          /* Sync list when leaving text tool (was skipped during text editing) */
          if (prevTool === 'text') this._syncLiveMarkupsToList();
          this._applyActiveTool().catch((err) => this._setMeta('Werkzeug Fehler: ' + err.message));
        }
      });

      /* Drawing list */
      const drawingSel = panel.querySelector('[data-role="drawingselect"]');
      drawingSel.addEventListener('change', () => {
        this._selectedDrawingId = String(drawingSel.value || '').trim();
        this._refreshPanelState();
      });

      /* Action buttons */
      panel.addEventListener('click', (ev) => {
        if (safeClosest(ev.target, '[data-action="close"]')) {
          this._togglePanel(false).catch((err) => this._setMeta('Fehler: ' + err.message));
        } else if (safeClosest(ev.target, '[data-action="rename"]')) {
          this._renameSelectedDrawing().catch((err) => this._setMeta('Fehler: ' + err.message));
        } else if (safeClosest(ev.target, '[data-action="delete"]')) {
          this._deleteSelectedDrawing().catch((err) => this._setMeta('Fehler: ' + err.message));
        }
      });

      /* Position and drag */
      panel.style.position = 'fixed';
      panel.style.top = '80px';
      panel.style.right = '40px';
      panel.style.left = 'auto';
      bindFloatingPanelDrag(panel, panel.querySelector('.elin-markup-panel__header'), {
        constrainToViewport: true,
        avoidTopSelector: '#header',
        avoidLeftSelector: '#sidebar'
      });

      this.viewer.container.appendChild(panel);
      this._panel = panel;
      this._refreshPanelState();
    }

    /* ── UI: Panel state ─────────────────────────────────────── */
    _refreshPanelState() {
      if (!this._panel) return;

      const toolSel = this._panel.querySelector('[data-role="toolselect"]');
      if (toolSel) toolSel.value = this._activeToolId;

      const drawingSel = this._panel.querySelector('[data-role="drawingselect"]');
      if (drawingSel) {
        drawingSel.innerHTML = '';
        if (this._drawings.length === 0) {
          const opt = document.createElement('option');
          opt.value = '';
          opt.textContent = 'Keine Markierungen';
          drawingSel.appendChild(opt);
        } else {
          for (const d of this._drawings) {
            const opt = document.createElement('option');
            opt.value = d.id;
            opt.textContent = d.title || d.id;
            opt.selected = (d.id === this._selectedDrawingId);
            drawingSel.appendChild(opt);
          }
        }
      }

      const hasSel = !!this._selectedDrawingId;
      const renameBtn = this._panel.querySelector('[data-action="rename"]');
      const delBtn = this._panel.querySelector('[data-action="delete"]');
      if (renameBtn) renameBtn.disabled = !hasSel;
      if (delBtn) delBtn.disabled = !hasSel;
    }

    _setMeta(text) {
      if (!this._panel) return;
      const el = this._panel.querySelector('[data-role="meta"]');
      if (el) el.textContent = String(text || '');
    }

    /* ── Styles ───────────────────────────────────────────────── */
    _injectStyles() {
      if (document.getElementById('elin-markup-extension-styles')) {
        this._styleEl = document.getElementById('elin-markup-extension-styles');
        return;
      }

      const style = document.createElement('style');
      style.id = 'elin-markup-extension-styles';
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
        .elin-btn:disabled { opacity: 0.45; cursor: not-allowed; }

        .elin-select {
          width: 100%;
          padding: 6px 10px;
          border-radius: 8px;
          border: 1px solid #c7c7c7;
          font-size: 12px;
          background: rgba(255,255,255,0.9);
          color: #000;
        }

        .elin-markup-launcher-btn {
          position: static;
          z-index: auto;
        }

        .elin-markup-panel {
          position: absolute;
          top: 48px;
          left: 10px;
          width: 340px;
          max-height: 75%;
          max-width: calc(100% - 20px);
          z-index: 10001;
          background: #fff;
          border: 1px solid #d0d0d0;
          border-radius: 12px;
          box-shadow: 0 8px 30px rgba(0,0,0,0.18);
          display: flex;
          flex-direction: column;
          overflow: hidden;
        }

        .elin-markup-panel__header {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 8px 10px;
          border-bottom: 1px solid #eee;
          background: #fff;
          cursor: move;
        }

        .elin-markup-panel__title {
          font-size: 13px;
          font-weight: 700;
          margin-right: auto;
        }

        .elin-markup-panel__body {
          padding: 10px;
          display: flex;
          flex-direction: column;
          gap: 10px;
          overflow: auto;
        }

        .elin-markup-panel__section {
          display: flex;
          flex-direction: column;
          gap: 4px;
        }

        .elin-markup-panel__label {
          font-size: 12px;
          font-weight: 600;
          color: #333;
        }

        .elin-markup-panel__actions {
          display: flex;
          gap: 6px;
        }
        .elin-markup-panel__actions .elin-btn {
          flex: 1;
          text-align: center;
        }

        .elin-markup-panel__meta {
          font-size: 11px;
          color: #666;
          background: #fafafa;
          border: 1px solid #eee;
          border-radius: 8px;
          padding: 7px 8px;
        }

        @media (max-width: 1400px) {
          .elin-markup-panel {
            left: 10px;
            right: auto;
            bottom: 10px;
            top: auto;
            width: min(340px, calc(100vw - 20px));
          }
        }
      `;

      document.head.appendChild(style);
      this._styleEl = style;
    }
  }

  Autodesk.Viewing.theExtensionManager.registerExtension('ElinMarkupExtension', ElinMarkupExtension);
})();
