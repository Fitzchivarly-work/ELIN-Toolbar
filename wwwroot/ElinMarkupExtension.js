/* global Autodesk, THREE */
(function () {
  'use strict';

  const MARKUP_TOOL_DEFS = [
    { id: 'arrow', label: 'Pfeil', ctor: 'EditModeArrow' },
    { id: 'freehand', label: 'Freihand', ctor: 'EditModeFreehand' },
    { id: 'rectangle', label: 'Rechteck', ctor: 'EditModeRectangle' },
    { id: 'cloud', label: 'Wolke', ctor: 'EditModeCloud' },
    { id: 'text', label: 'Text', ctor: 'EditModeText' }
  ];
  const DEFAULT_MARKUP_STROKE_WIDTH = 15;
  const MIN_MARKUP_SCALE = 0.25;
  const MAX_MARKUP_SCALE = 6;

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function uid() {
    return 'drawing-' + Date.now().toString(36) + '-' + Math.random().toString(16).slice(2);
  }

  function safeClosest(el, sel) {
    if (!el || !el.closest) return null;
    return el.closest(sel);
  }

  function normalizeStorageUrn(rawUrn) {
    return String(rawUrn || '')
      .trim()
      .replace(/^urn:/i, '')
      .replace(/[/?#:&]/g, '_')
      .replace(/[^A-Za-z0-9._-]/g, '_');
  }

  function parseSvgViewBox(svgText) {
    const input = String(svgText || '').trim();
    const match = input.match(/viewBox\s*=\s*['\"]([^'\"]+)['\"]/i);
    if (!match) return null;
    const parts = String(match[1]).trim().split(/[\s,]+/).map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
    return { minX: parts[0], minY: parts[1], width: Math.abs(parts[2]) || 1, height: Math.abs(parts[3]) || 1 };
  }

  class ElinMarkupExtension extends Autodesk.Viewing.Extension {
    constructor(viewer, options) {
      super(viewer, options);
      this.options = options || {};
      this._ctxMenuId = 'elin-markup-menu';
      this._panel = null;
      this._launcherBtn = null;
      this._styleEl = null;
      this._markupsCore = null;
      this._drawMode = false;
      this._drawings = [];
      this._activeDrawingId = '';
      this._selectedDrawingIds = [];
      this._multiSelectMode = false;
      this._issueSubtypeOptions = [];
      this._defaultIssueSubtypeId = '';
      this._activeToolId = 'arrow';
      this._issueSubtypeRequestSeq = 0;
      this._onModelLoaded = () => {
        this._loadDrawingsFromServer().catch((e) => console.warn('[ELIN-MARKUP] load drawings failed', e));
        this._loadIssueSubtypeOptions().catch((e) => console.warn('[ELIN-MARKUP] load subtypes failed', e));
      };
      this._onTreeContextChangedBound = () => {
        this._loadIssueSubtypeOptions().catch((e) => console.warn('[ELIN-MARKUP] tree subtype reload failed', e));
      };
    }

    load() {
      this._injectStyles();
      this._createLauncherButton();
      this._createPanel();

      this._ensureMarkupsCore();
      this.viewer.addEventListener(Autodesk.Viewing.MODEL_ROOT_LOADED_EVENT, this._onModelLoaded);
      window.addEventListener('elin-tree-context-changed', this._onTreeContextChangedBound);

      this.viewer.registerContextMenuCallback(this._ctxMenuId, (menu) => {
        menu.addMenuItem('ELIN: Zeichnen/Markieren öffnen', () => {
          this._togglePanel(true);
        });
      });

      if (this.viewer.model) this._onModelLoaded();
      return true;
    }

    unload() {
      this.viewer.removeEventListener(Autodesk.Viewing.MODEL_ROOT_LOADED_EVENT, this._onModelLoaded);
      window.removeEventListener('elin-tree-context-changed', this._onTreeContextChangedBound);
      try { this.viewer.unregisterContextMenuCallback(this._ctxMenuId); } catch (e) { }
      if (this._panel) this._panel.remove();
      if (this._launcherBtn) this._launcherBtn.remove();
      if (this._styleEl) this._styleEl.remove();
      this._panel = null;
      this._launcherBtn = null;
      this._styleEl = null;
      this._drawings = [];
      return true;
    }

    async _ensureMarkupsCore() {
      if (this._markupsCore) return this._markupsCore;
      try {
        this._markupsCore = await this.viewer.loadExtension('Autodesk.Viewing.MarkupsCore');
        if (this._markupsCore && this._markupsCore.hide) this._markupsCore.hide();
      } catch (e) {
        console.warn('[ELIN-MARKUP] MarkupsCore nicht verfuegbar:', e);
      }
      return this._markupsCore;
    }

    _createLauncherButton() {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'elin-markup-launcher-btn';
      btn.textContent = 'ELIN Zeichnen';
      btn.title = 'Zeichnen/Markieren öffnen';
      btn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this._togglePanel();
      });
      this.viewer.container.appendChild(btn);
      this._launcherBtn = btn;
    }

    _createPanel() {
      const panel = document.createElement('div');
      panel.className = 'elin-markup-panel';
      panel.style.display = 'none';
      panel.innerHTML = [
        '<div class="elin-markup-panel__header">',
        '  <div class="elin-markup-panel__title">ELIN Zeichnen/Markieren</div>',
        '  <button class="elin-btn elin-btn--toggle" type="button" data-action="multiselect" aria-pressed="false">Mehrfachauswahl</button>',
        '  <button class="elin-btn elin-btn--ghost" data-action="close">✕</button>',
        '</div>',
        '<div class="elin-markup-panel__body">',
        '  <div class="elin-markup-panel__row">',
        '    <button class="elin-btn" data-action="toggle-draw">Zeichnen starten</button>',
        '    <button class="elin-btn" data-action="capture">Markierung übernehmen</button>',
        '  </div>',
        '  <div class="elin-markup-panel__row">',
        '    <div class="elin-markup-panel__label">Werkzeug</div>',
        '    <select class="elin-select" data-role="toolselect"></select>',
        '  </div>',
        '  <div class="elin-markup-panel__row">',
        '    <div class="elin-markup-panel__label">ACC Typ</div>',
        '    <select class="elin-select" data-role="issuetype"></select>',
        '  </div>',
        '  <div class="elin-markup-panel__row">',
        '    <div class="elin-markup-panel__label">Gespeicherte Markierungen</div>',
        '    <select class="elin-select" data-role="drawingselect" size="5"></select>',
        '  </div>',
        '  <div class="elin-markup-panel__row">',
        '    <div class="elin-markup-panel__label">Selektiert</div>',
        '    <div class="elin-markup-panel__value" data-role="selcount">0</div>',
        '  </div>',
        '  <div class="elin-markup-panel__row">',
        '    <div class="elin-markup-panel__label">Skalierung</div>',
        '    <input class="elin-range" type="range" min="0.25" max="6" step="0.05" value="1" data-role="scale" />',
        '  </div>',
        '  <div class="elin-markup-panel__row">',
        '    <div class="elin-markup-panel__label">Liniendicke</div>',
        '    <input class="elin-range" type="range" min="1" max="50" step="1" value="15" data-role="strokewidth" />',
        '  </div>',
        '  <div class="elin-markup-panel__row">',
        '    <div class="elin-markup-panel__label">Rotation</div>',
        '    <input class="elin-range" type="range" min="0" max="360" step="1" value="0" data-role="rotation" />',
        '  </div>',
        '  <div class="elin-markup-panel__row">',
        '    <button class="elin-btn" data-action="to-issue">Als ACC Aufgabe senden</button>',
        '    <button class="elin-btn" data-action="to-markup">Als ACC Markup senden</button>',
        '  </div>',
        '  <div class="elin-markup-panel__row elin-markup-panel__row--single">',
        '    <button class="elin-btn elin-btn--danger" data-action="delete">Löschen</button>',
        '  </div>',
        '  <div class="elin-markup-panel__meta" data-role="meta">Keine Markierung gespeichert.</div>',
        '</div>'
      ].join('');

      panel.addEventListener('click', (ev) => {
        const closeBtn = safeClosest(ev.target, 'button[data-action="close"]');
        const multiBtn = safeClosest(ev.target, 'button[data-action="multiselect"]');
        const toggleDrawBtn = safeClosest(ev.target, 'button[data-action="toggle-draw"]');
        const captureBtn = safeClosest(ev.target, 'button[data-action="capture"]');
        const issueBtn = safeClosest(ev.target, 'button[data-action="to-issue"]');
        const markupBtn = safeClosest(ev.target, 'button[data-action="to-markup"]');
        const deleteBtn = safeClosest(ev.target, 'button[data-action="delete"]');
        const header = safeClosest(ev.target, '.elin-markup-panel__header');

        if (closeBtn) {
          this._togglePanel(false);
          return;
        }
        if (multiBtn) {
          this._setMultiSelectMode(!this._multiSelectMode);
          return;
        }
        if (toggleDrawBtn) {
          this._toggleDrawMode().catch((e) => this._setMeta('Zeichenmodus Fehler: ' + e.message));
          return;
        }
        if (captureBtn) {
          this._captureMarkup().catch((e) => this._setMeta('Übernahme Fehler: ' + e.message));
          return;
        }
        if (issueBtn) {
          this._sendActiveToAcc('issue').catch((e) => this._setMeta('ACC Fehler: ' + e.message));
          return;
        }
        if (markupBtn) {
          this._sendActiveToAcc('markup').catch((e) => this._setMeta('ACC Fehler: ' + e.message));
          return;
        }
        if (deleteBtn) {
          this._deleteSelectedDrawings();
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

      const drawingSelect = panel.querySelector('[data-role="drawingselect"]');
      drawingSelect.multiple = false;
      drawingSelect.addEventListener('change', () => {
        this._updateSelectedDrawingsFromSelect();
        this._refreshPanelState();
      });

      const issueSel = panel.querySelector('[data-role="issuetype"]');
      issueSel.innerHTML = '<option value="">Lade aktive ACC Subtypes ...</option>';
      issueSel.addEventListener('change', () => {
        const value = issueSel.value;
        if (value) this._defaultIssueSubtypeId = value;
      });

      const toolSel = panel.querySelector('[data-role="toolselect"]');
      toolSel.innerHTML = MARKUP_TOOL_DEFS
        .map((tool) => `<option value="${tool.id}">${tool.label}</option>`)
        .join('');
      toolSel.value = this._activeToolId;
      toolSel.addEventListener('change', () => {
        this._activeToolId = toolSel.value || 'arrow';
        this._applyActiveTool().catch((e) => this._setMeta('Werkzeug Fehler: ' + e.message));
      });

      const scaleRange = panel.querySelector('[data-role="scale"]');
      scaleRange.addEventListener('input', () => {
        const value = clamp(Number(scaleRange.value), MIN_MARKUP_SCALE, MAX_MARKUP_SCALE);
        this._applyPropertyToSelectedDrawings((drawing) => {
          drawing.scale = value;
        }, false);
      });
      scaleRange.addEventListener('change', () => {
        const value = clamp(Number(scaleRange.value), MIN_MARKUP_SCALE, MAX_MARKUP_SCALE);
        this._applyPropertyToSelectedDrawings((drawing) => {
          drawing.scale = value;
        }, true);
      });

      const strokeRange = panel.querySelector('[data-role="strokewidth"]');
      strokeRange.addEventListener('input', () => {
        const value = clamp(Number(strokeRange.value), 1, 50);
        this._applyPropertyToSelectedDrawings((drawing) => {
          drawing.strokeWidth = value;
        }, false);
      });
      strokeRange.addEventListener('change', () => {
        const value = clamp(Number(strokeRange.value), 1, 50);
        this._applyPropertyToSelectedDrawings((drawing) => {
          drawing.strokeWidth = value;
        }, true);
      });

      const rotationRange = panel.querySelector('[data-role="rotation"]');
      rotationRange.addEventListener('input', () => {
        const value = clamp(Number(rotationRange.value), 0, 360);
        this._applyPropertyToSelectedDrawings((drawing) => {
          drawing.rotation = value;
        }, false);
      });
      rotationRange.addEventListener('change', () => {
        const value = clamp(Number(rotationRange.value), 0, 360);
        this._applyPropertyToSelectedDrawings((drawing) => {
          drawing.rotation = value;
        }, true);
      });

      // Panel initial an eine feste Position setzen (wie die anderen Panels)
      panel.style.position = 'fixed';
      panel.style.top = '80px';
      panel.style.left = 'auto';
      panel.style.right = '40px';

      // Drag-Logik für das Zeichnen-Panel (über Header)
      const dragHandle = panel.querySelector('.elin-markup-panel__header');
      if (dragHandle) {
        let dragState = null;
        dragHandle.style.cursor = 'grab';
        dragHandle.addEventListener('pointerdown', (ev) => {
          if (safeClosest(ev.target, 'button, input, select, textarea')) return;
          ev.preventDefault();
          ev.stopPropagation();
          dragState = {
            startX: ev.clientX,
            startY: ev.clientY,
            startLeft: panel.offsetLeft,
            startTop: panel.offsetTop
          };
          dragHandle.style.cursor = 'grabbing';
        });
        window.addEventListener('pointermove', (ev) => {
          if (!dragState) return;
          const dx = ev.clientX - dragState.startX;
          const dy = ev.clientY - dragState.startY;
          panel.style.left = (dragState.startLeft + dx) + 'px';
          panel.style.top = (dragState.startTop + dy) + 'px';
          panel.style.right = 'auto';
          panel.style.position = 'fixed';
        });
        window.addEventListener('pointerup', () => {
          dragState = null;
          dragHandle.style.cursor = 'grab';
        });
      }

      this.viewer.container.appendChild(panel);
      this._panel = panel;
      this._setMultiSelectMode(false);
      this._refreshPanelState();
    }

    _setMultiSelectMode(on) {
      this._multiSelectMode = !!on;
      if (!this._panel) return;

      const btn = this._panel.querySelector('button[data-action="multiselect"]');
      if (btn) {
        btn.classList.toggle('is-active', this._multiSelectMode);
        btn.setAttribute('aria-pressed', String(this._multiSelectMode));
        btn.textContent = this._multiSelectMode ? 'Mehrfachauswahl: An' : 'Mehrfachauswahl';
      }

      const select = this._panel.querySelector('[data-role="drawingselect"]');
      if (!select) return;
      select.multiple = this._multiSelectMode;
      if (!this._multiSelectMode && this._selectedDrawingIds.length > 1) {
        this._selectedDrawingIds = this._selectedDrawingIds.slice(-1);
      }
      this._syncSelectFromState();
      this._refreshPanelState();
    }

    _updateSelectedDrawingsFromSelect() {
      if (!this._panel) return;
      const select = this._panel.querySelector('[data-role="drawingselect"]');
      if (!select) return;

      if (select.multiple) {
        this._selectedDrawingIds = Array.from(select.selectedOptions)
          .map((opt) => String(opt.value || '').trim())
          .filter(Boolean);
      } else {
        const value = String(select.value || '').trim();
        this._selectedDrawingIds = value ? [value] : [];
      }
      this._activeDrawingId = this._selectedDrawingIds.length > 0 ? this._selectedDrawingIds[this._selectedDrawingIds.length - 1] : '';
    }

    _syncSelectFromState() {
      if (!this._panel) return;
      const select = this._panel.querySelector('[data-role="drawingselect"]');
      if (!select) return;

      const selectedSet = new Set(this._selectedDrawingIds);
      for (const option of Array.from(select.options)) {
        option.selected = selectedSet.has(option.value);
      }
    }

    _getSelectedDrawings() {
      if (!Array.isArray(this._selectedDrawingIds) || this._selectedDrawingIds.length === 0) {
        return [];
      }
      const selectedSet = new Set(this._selectedDrawingIds);
      return this._drawings.filter((drawing) => selectedSet.has(drawing.id));
    }

    _buildExportSvg(drawing) {
      const base = String((drawing && (drawing.baseDrawingSvg || drawing.drawingSvg || drawing.drawingJson)) || '').trim();
      if (!base) return '';

      const strokeWidth = clamp(Number(drawing && drawing.strokeWidth), 1, 50);
      const scale = clamp(Number(drawing && drawing.scale), MIN_MARKUP_SCALE, MAX_MARKUP_SCALE);
      const rotation = ((Number(drawing && drawing.rotation) % 360) + 360) % 360;
      const withStroke = base.replace(/stroke-width\s*=\s*(["'])[^"']*\1/gi, `stroke-width="${strokeWidth}"`);

      if ((Math.abs(scale - 1) < 1e-6) && (Math.abs(rotation) < 1e-6)) {
        return withStroke;
      }

      const viewBox = parseSvgViewBox(withStroke);
      if (!viewBox) {
        return withStroke;
      }

      const cx = viewBox.minX + (viewBox.width / 2);
      const cy = viewBox.minY + (viewBox.height / 2);
      const transform = `translate(${cx} ${cy}) rotate(${rotation}) scale(${scale}) translate(${-cx} ${-cy})`;
      return withStroke.replace(/<svg\b([^>]*)>([\s\S]*?)<\/svg>\s*$/i, (all, attrs, inner) => {
        return `<svg${attrs}><g transform="${transform}">${inner}</g></svg>`;
      });
    }

    _applyPropertyToSelectedDrawings(mutator, persist) {
      const selected = this._getSelectedDrawings();
      if (selected.length === 0) return;
      for (const drawing of selected) {
        mutator(drawing);
        drawing.updatedAt = new Date().toISOString();
      }
      this._refreshPanelState();
      if (persist) this._saveDrawingsToServer();
    }

    _togglePanel(forceOpen) {
      if (!this._panel) return;
      const open = (typeof forceOpen === 'boolean') ? forceOpen : (this._panel.style.display === 'none');
      this._panel.style.display = open ? 'block' : 'none';
      if (this._launcherBtn) this._launcherBtn.style.display = open ? 'none' : '';
      if (open) {
        this._loadIssueSubtypeOptions().catch((e) => console.warn('[ELIN-MARKUP] subtype refresh failed', e));
      }
      this._refreshPanelState();
    }

    _setMeta(text) {
      if (!this._panel) return;
      const meta = this._panel.querySelector('[data-role="meta"]');
      if (meta) meta.textContent = text;
    }

    _refreshPanelState() {
      if (!this._panel) return;

      const toggleBtn = this._panel.querySelector('button[data-action="toggle-draw"]');
      if (toggleBtn) toggleBtn.textContent = this._drawMode ? 'Zeichnen stoppen' : 'Zeichnen starten';

      const toolSel = this._panel.querySelector('[data-role="toolselect"]');
      if (toolSel) toolSel.value = this._activeToolId;

      const select = this._panel.querySelector('[data-role="drawingselect"]');
      if (!select) return;
      select.innerHTML = '';

      if (this._drawings.length === 0) {
        const empty = document.createElement('option');
        empty.value = '';
        empty.textContent = 'Keine Markierungen';
        select.appendChild(empty);
        this._activeDrawingId = '';
        this._selectedDrawingIds = [];
        const selCountEmpty = this._panel.querySelector('[data-role="selcount"]');
        if (selCountEmpty) selCountEmpty.textContent = '0';
        this._setMeta('Keine Markierung gespeichert.');
        return;
      }

      for (const drawing of this._drawings) {
        const opt = document.createElement('option');
        opt.value = drawing.id;
        opt.textContent = drawing.title || drawing.id;
        select.appendChild(opt);
      }

      if (!this._activeDrawingId || !this._drawings.some((drawing) => drawing.id === this._activeDrawingId)) {
        this._activeDrawingId = this._drawings[this._drawings.length - 1].id;
      }

      if (!this._selectedDrawingIds.length) {
        this._selectedDrawingIds = [this._activeDrawingId];
      }
      this._selectedDrawingIds = this._selectedDrawingIds.filter((id) => this._drawings.some((drawing) => drawing.id === id));
      if (!this._selectedDrawingIds.length) {
        this._selectedDrawingIds = [this._activeDrawingId];
      }

      this._syncSelectFromState();

      const selected = this._getSelectedDrawings();
      const selCount = this._panel.querySelector('[data-role="selcount"]');
      if (selCount) selCount.textContent = String(selected.length);

      const deleteBtn = this._panel.querySelector('button[data-action="delete"]');
      if (deleteBtn) deleteBtn.disabled = selected.length === 0;

      const scales = selected.map((drawing) => Number(drawing.scale));
      const avgScale = scales.length > 0
        ? (scales.reduce((sum, value) => sum + (Number.isFinite(value) ? value : 1), 0) / scales.length)
        : 1;
      const scaleRange = this._panel.querySelector('[data-role="scale"]');
      if (scaleRange) scaleRange.value = String(clamp(avgScale, MIN_MARKUP_SCALE, MAX_MARKUP_SCALE));

      const strokeValues = selected.map((drawing) => Number(drawing.strokeWidth));
      const avgStroke = strokeValues.length > 0
        ? (strokeValues.reduce((sum, value) => sum + (Number.isFinite(value) ? value : DEFAULT_MARKUP_STROKE_WIDTH), 0) / strokeValues.length)
        : DEFAULT_MARKUP_STROKE_WIDTH;
      const strokeRange = this._panel.querySelector('[data-role="strokewidth"]');
      if (strokeRange) strokeRange.value = String(clamp(avgStroke, 1, 50));

      const rotationValues = selected.map((drawing) => Number(drawing.rotation));
      const avgRotation = rotationValues.length > 0
        ? (rotationValues.reduce((sum, value) => sum + (Number.isFinite(value) ? value : 0), 0) / rotationValues.length)
        : 0;
      const normalizedRotation = ((avgRotation % 360) + 360) % 360;
      const rotationRange = this._panel.querySelector('[data-role="rotation"]');
      if (rotationRange) rotationRange.value = String(Math.round(normalizedRotation));

      this._setMeta(this._drawings.length + ' Markierung(en) lokal gespeichert.');
    }

    _getActiveDrawing() {
      if (this._activeDrawingId) {
        const active = this._drawings.find((drawing) => drawing.id === this._activeDrawingId);
        if (active) return active;
      }
      const selected = this._getSelectedDrawings();
      return selected.length > 0 ? selected[selected.length - 1] : null;
    }

    _is2DModel() {
      const model = this.viewer && this.viewer.model;
      if (!model) return false;
      try {
        if (typeof model.is2d === 'function') return !!model.is2d();
      } catch (e) { }
      const data = model.getData && model.getData();
      return !!(data && data.is2d);
    }

    _resolveTreeCtx() {
      const ctx = (window.ELIN_TREE_CTX && typeof window.ELIN_TREE_CTX === 'object') ? window.ELIN_TREE_CTX : {};
      return {
        hubId: String(ctx.hubId || '').trim(),
        projectId: String(ctx.projectId || '').trim(),
        itemId: String(ctx.itemId || '').trim(),
        versionId: String(ctx.versionId || '').trim()
      };
    }

    _resolveProjectId() {
      const fromTree = this._resolveTreeCtx().projectId;
      if (fromTree) return fromTree;

      try {
        const query = new URLSearchParams(window.location.search || '');
        const fromUrl = query.get('projectId') || query.get('bimProjectId') || '';
        if (fromUrl) return fromUrl;
      } catch (e) { }

      const model = this.viewer && this.viewer.model;
      const docNode = model && model.getDocumentNode ? model.getDocumentNode() : null;
      const rawConfig = docNode && docNode.getRawConfig ? docNode.getRawConfig() : null;
      const data = model && model.getData ? model.getData() : null;
      const candidates = [
        data && data.projectId,
        data && data.loadOptions && data.loadOptions.projectId,
        data && data.metadata && data.metadata.projectId,
        model && model.myData && model.myData.projectId,
        model && model.myData && model.myData.loadOptions && model.myData.loadOptions.projectId,
        rawConfig && rawConfig.projectId,
        rawConfig && rawConfig.project,
        rawConfig && rawConfig['x-ads-project-id']
      ];

      for (const candidate of candidates) {
        const value = candidate ? String(candidate).trim() : '';
        if (value) return value;
      }
      return '';
    }

    _resolveHubId() {
      const fromTree = this._resolveTreeCtx().hubId;
      if (fromTree) return fromTree;

      try {
        const query = new URLSearchParams(window.location.search || '');
        const fromUrl = query.get('hubId') || query.get('bimHubId') || '';
        if (fromUrl) return fromUrl;
      } catch (e) { }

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
      return '';
    }

    _getCurrentStorageKey() {
      const model = this.viewer.model;
      if (!model) return null;

      let urn = '';
      if (model.getSeedUrn && typeof model.getSeedUrn === 'function') urn = model.getSeedUrn() || '';
      if (!urn && model.myData && model.myData.urn) urn = model.myData.urn;
      if (!urn && model.loader && model.loader.svfUrn) urn = model.loader.svfUrn;
      urn = normalizeStorageUrn(urn || 'unknownUrn');

      const docNode = model.getDocumentNode && model.getDocumentNode();
      const guid = (docNode && docNode.data && docNode.data.guid) ? docNode.data.guid : 'unknownView';
      return 'elin_drawings_' + urn + '_' + guid;
    }

    async _toggleDrawMode() {
      const core = await this._ensureMarkupsCore();
      if (!core) throw new Error('Autodesk.Viewing.MarkupsCore konnte nicht geladen werden.');

      if (!this._drawMode) {
        if (core.show) core.show();
        if (core.enterEditMode) core.enterEditMode();
        this._drawMode = true;
        await this._applyActiveTool(core);
        this._setMeta('Zeichenmodus aktiv. Zeichnen Sie im Viewer und klicken Sie auf "Markierung übernehmen".');
      } else {
        if (core.leaveEditMode) core.leaveEditMode();
        this._drawMode = false;
        this._setMeta('Zeichenmodus beendet. Markups bleiben sichtbar.');
      }
      this._refreshPanelState();
    }

    async _applyActiveTool(coreInstance) {
      const core = coreInstance || await this._ensureMarkupsCore();
      if (!core || !this._drawMode) return;

      const toolDef = MARKUP_TOOL_DEFS.find((tool) => tool.id === this._activeToolId) || MARKUP_TOOL_DEFS[0];
      const markupsNs = Autodesk && Autodesk.Viewing && Autodesk.Viewing.Extensions
        && Autodesk.Viewing.Extensions.Markups && Autodesk.Viewing.Extensions.Markups.Core
        ? Autodesk.Viewing.Extensions.Markups.Core
        : null;

      if (markupsNs && toolDef && markupsNs[toolDef.ctor] && core.changeEditMode) {
        core.changeEditMode(new markupsNs[toolDef.ctor](core));
        return;
      }
      if (core.setEditMode) {
        core.setEditMode(toolDef.id);
        return;
      }
      if (core.selectTool) {
        core.selectTool(toolDef.id);
        return;
      }
      if (core.activateTool) {
        core.activateTool(toolDef.id);
        return;
      }

      throw new Error('Keine kompatible Werkzeug-API in MarkupsCore gefunden.');
    }

    _extractSvgData(core) {
      if (!core) return '';
      if (core.generateData) return String(core.generateData() || '').trim();
      if (core.getData) return String(core.getData() || '').trim();
      return '';
    }

    _clearCurrentMarkupLayer(core) {
      if (!core) return;
      if (core.clear) {
        core.clear();
        return;
      }
      if (core.clearMarkups) {
        core.clearMarkups();
      }
    }

    _buildMetadata(svgText) {
      const model = this.viewer.model;
      const docNode = model && model.getDocumentNode ? model.getDocumentNode() : null;
      const ctx = this._resolveTreeCtx();
      const is2D = this._is2DModel();
      const createdAt = new Date().toISOString();
      const viewBox = parseSvgViewBox(svgText);

      const camera = this.viewer.getState ? this.viewer.getState({ viewport: true, seedURN: true }) : {};
      const nav = this.viewer.navigation;
      const target = nav && nav.getTarget ? nav.getTarget() : new THREE.Vector3(0, 0, 0);

      return {
        schemaVersion: 1,
        sourceType: 'drawing',
        is3D: !is2D,
        toolId: this._activeToolId,
        createdAt,
        updatedAt: createdAt,
        authorName: (window.USER_NAME || 'ACC Benutzer'),
        hubId: ctx.hubId,
        projectId: ctx.projectId,
        itemId: ctx.itemId,
        versionId: ctx.versionId,
        viewId: docNode && docNode.data && docNode.data.guid ? String(docNode.data.guid) : '',
        viewName: docNode && docNode.data && docNode.data.name ? String(docNode.data.name) : 'ELIN Plan Prüfung',
        linkedDocumentUrn: ctx.itemId ? ('urn:adsk.wipemea:dm.lineage:' + String(ctx.itemId).split(':').pop()) : '',
        createdAtVersion: (() => {
          const m = String(ctx.versionId || '').match(/[?&]version=(\d+)/i);
          if (m && Number.isFinite(parseInt(m[1], 10))) return parseInt(m[1], 10);
          return 1;
        })(),
        camera,
        anchorWorld: {
          x: Number(target.x) || 0,
          y: Number(target.y) || 0,
          z: Number(target.z) || 0
        },
        svgViewBox: viewBox
      };
    }

    async _captureMarkup() {
      const core = await this._ensureMarkupsCore();
      if (!core) throw new Error('MarkupsCore nicht verfuegbar.');

      const svgText = this._extractSvgData(core);
      if (!svgText) {
        throw new Error('Keine Markierung gefunden. Bitte erst zeichnen.');
      }

      const meta = this._buildMetadata(svgText);
      const toolDef = MARKUP_TOOL_DEFS.find((tool) => tool.id === this._activeToolId) || MARKUP_TOOL_DEFS[0];
      const drawing = {
        id: uid(),
        title: toolDef.label + ' ' + (this._drawings.length + 1),
        drawingJson: svgText,
        drawingSvg: svgText,
        baseDrawingSvg: svgText,
        scale: 1,
        rotation: 0,
        strokeWidth: DEFAULT_MARKUP_STROKE_WIDTH,
        ...meta
      };

      this._drawings.push(drawing);
      this._activeDrawingId = drawing.id;
      this._selectedDrawingIds = [drawing.id];
      await this._saveDrawingsToServer();
      this._refreshPanelState();
      this._setMeta('Markierung übernommen, gespeichert und sichtbar belassen.');
    }

    _deleteActiveDrawing() {
      this._deleteSelectedDrawings();
    }

    _deleteSelectedDrawings() {
      const selectedSet = new Set(this._selectedDrawingIds);
      if (selectedSet.size === 0 && this._activeDrawingId) selectedSet.add(this._activeDrawingId);
      if (selectedSet.size === 0) return;

      this._drawings = this._drawings.filter((drawing) => !selectedSet.has(drawing.id));
      this._activeDrawingId = this._drawings.length > 0 ? this._drawings[this._drawings.length - 1].id : '';
      this._selectedDrawingIds = this._activeDrawingId ? [this._activeDrawingId] : [];
      this._saveDrawingsToServer();
      this._refreshPanelState();
    }

    async _saveDrawingsToServer() {
      const key = this._getCurrentStorageKey();
      if (!key) return;
      const res = await fetch('/api/drawings/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, drawings: this._drawings })
      });
      if (!res.ok) {
        const txt = await res.text();
        console.warn('[ELIN-MARKUP] drawings save failed', res.status, txt);
      }
    }

    async _loadDrawingsFromServer() {
      const key = this._getCurrentStorageKey();
      if (!key) return;
      const res = await fetch('/api/drawings/load?key=' + encodeURIComponent(key), { cache: 'no-store' });
      if (!res.ok) {
        const txt = await res.text();
        console.warn('[ELIN-MARKUP] drawings load failed', res.status, txt);
        return;
      }
      const out = await res.json();
      const arr = out && Array.isArray(out.drawings) ? out.drawings : [];
      this._drawings = arr.map((drawing, index) => {
        const normalized = { ...drawing };
        if (!normalized.id) normalized.id = uid() + '-' + index;
        if (!normalized.title) normalized.title = 'Markierung ' + (index + 1);
        normalized.baseDrawingSvg = String(normalized.baseDrawingSvg || normalized.drawingSvg || normalized.drawingJson || '').trim();
        normalized.drawingSvg = normalized.baseDrawingSvg;
        normalized.drawingJson = normalized.baseDrawingSvg;
        normalized.scale = Number.isFinite(Number(normalized.scale)) ? Number(normalized.scale) : 1;
        normalized.rotation = Number.isFinite(Number(normalized.rotation)) ? Number(normalized.rotation) : 0;
        normalized.strokeWidth = Number.isFinite(Number(normalized.strokeWidth)) ? Number(normalized.strokeWidth) : DEFAULT_MARKUP_STROKE_WIDTH;
        normalized.svgViewBox = parseSvgViewBox(normalized.baseDrawingSvg) || normalized.svgViewBox || null;
        return normalized;
      });
      this._activeDrawingId = this._drawings.length > 0 ? this._drawings[this._drawings.length - 1].id : '';
      this._selectedDrawingIds = this._activeDrawingId ? [this._activeDrawingId] : [];
      this._refreshPanelState();
    }

    async _loadIssueSubtypeOptions() {
      const requestSeq = ++this._issueSubtypeRequestSeq;
      const hubId = this._resolveHubId();
      const projectId = this._resolveProjectId();
      const sel = this._panel ? this._panel.querySelector('[data-role="issuetype"]') : null;

      if (sel) {
        sel.innerHTML = '<option value="">Lade aktive ACC Subtypes ...</option>';
      }

      if (!projectId) {
        if (sel) sel.innerHTML = '<option value="">ACC Kontext wählen</option>';
        return;
      }

      const primaryUrl = hubId
        ? `/api/hubs/${encodeURIComponent(hubId)}/projects/${encodeURIComponent(projectId)}/issuetypes`
        : '';
      const fallbackUrl = `/api/issues/types?projectId=${encodeURIComponent(projectId)}`;

      let response = null;
      if (primaryUrl) {
        response = await fetch(primaryUrl, { cache: 'no-store' });
      }
      if (!response || !response.ok) {
        response = await fetch(fallbackUrl, { cache: 'no-store' });
      }

      if (!response.ok) {
        if (sel) sel.innerHTML = '<option value="">ACC Subtypes konnten nicht geladen werden</option>';
        return;
      }

      const out = await response.json();
      if (requestSeq !== this._issueSubtypeRequestSeq) return;

      this._issueSubtypeOptions = Array.isArray(out && out.options)
        ? out.options.filter((opt) => opt && opt.value).map((opt) => ({
          value: String(opt.value),
          label: String(opt.label || opt.value)
        }))
        : [];

      this._defaultIssueSubtypeId = (out && out.defaultSubtypeId) ? String(out.defaultSubtypeId) : (this._issueSubtypeOptions[0] ? String(this._issueSubtypeOptions[0].value) : '');

      if (!sel) return;
      sel.innerHTML = '';

      if (this._issueSubtypeOptions.length === 0) {
        sel.innerHTML = '<option value="">Keine aktiven Subtypes gefunden</option>';
        return;
      }

      for (const opt of this._issueSubtypeOptions) {
        const option = document.createElement('option');
        option.value = String(opt.value || '');
        option.textContent = String(opt.label || opt.value || '');
        sel.appendChild(option);
      }
      sel.value = this._defaultIssueSubtypeId;
    }

    _convertDrawingToStampPayload(drawing) {
      const is2D = !drawing.is3D;
      const subtypeId = this._defaultIssueSubtypeId || (this._issueSubtypeOptions[0] ? this._issueSubtypeOptions[0].value : '');
      if (!subtypeId) throw new Error('Kein aktiver ACC Subtype verfügbar.');
      if (!drawing.projectId || !drawing.hubId || !drawing.itemId || !drawing.versionId) {
        throw new Error('Strict Mode: hubId/projectId/itemId/versionId fehlen. Bitte zuerst Datei im Baum auswaehlen.');
      }

      const exportSvg = this._buildExportSvg(drawing);
      const viewBox = drawing.svgViewBox || parseSvgViewBox(exportSvg) || parseSvgViewBox(drawing.baseDrawingSvg || drawing.drawingSvg) || { minX: 0, minY: 0, width: 1, height: 1 };
      const centerX = viewBox.minX + (viewBox.width / 2);
      const centerY = viewBox.minY + (viewBox.height / 2);

      const model = this.viewer.model;
      const data = model && model.getData ? model.getData() : null;
      const bbox = data && data.bbox ? data.bbox : null;
      const minX = bbox && bbox.min ? Number(bbox.min.x) : 0;
      const minY = bbox && bbox.min ? Number(bbox.min.y) : 0;
      const width = bbox && bbox.max ? Math.max(1e-6, Number(bbox.max.x) - Number(bbox.min.x)) : 1;
      const height = bbox && bbox.max ? Math.max(1e-6, Number(bbox.max.y) - Number(bbox.min.y)) : 1;

      const normX = Math.max(0, Math.min(1, (centerX - minX) / width));
      const normY = Math.max(0, Math.min(1, (centerY - minY) / height));
      const pageWidth = Number(data && data.metadata && (data.metadata.page_width || data.metadata.pageWidth || data.metadata.width)) || width;
      const pageHeight = Number(data && data.metadata && (data.metadata.page_height || data.metadata.pageHeight || data.metadata.height)) || height;

      const accPosition2D = {
        x: Math.round(normX * pageWidth * 1000) / 1000,
        y: Math.round(normY * pageHeight * 1000) / 1000,
        z: 0
      };

      const world3D = drawing.anchorWorld || { x: 0, y: 0, z: 0 };
      const linkedType = is2D ? 'TwoDRasterPushpin' : 'ThreeDVectorPushpin';

      return {
        id: drawing.id,
        stampKey: 'zeichnung',
        stampLabel: 'Markierung',
        title: 'ELIN Markierung: ' + (drawing.title || drawing.id),
        description: 'Zeichnung aus ELIN Viewer',
        issueSubtypeId: String(subtypeId),
        color: '#C00000',
        text: drawing.title || '',
        scale: 1,
        is3D: !is2D,
        linkedDocumentType: linkedType,
        position: is2D ? accPosition2D : world3D,
        accPosition: is2D ? accPosition2D : world3D,
        accNormalizedPosition: is2D ? { x: normX, y: normY, z: 0 } : world3D,
        worldPosition: world3D,
        dbWorld: world3D,
        viewId: drawing.viewId,
        viewName: drawing.viewName,
        projectId: drawing.projectId,
        hubId: drawing.hubId,
        versionId: drawing.versionId,
        versionUrn: drawing.versionId,
        version: Number(drawing.createdAtVersion) || 1,
        createdAtVersion: Number(drawing.createdAtVersion) || 1,
        itemId: drawing.itemId,
        containerId: drawing.issuesContainerId || null,
        linkedDocumentUrn: drawing.linkedDocumentUrn,
        stampSvg: String(exportSvg || drawing.drawingSvg || ''),
        stampViewBox: viewBox.minX + ' ' + viewBox.minY + ' ' + viewBox.width + ' ' + viewBox.height,
        accMarkupSvg: String(exportSvg || drawing.drawingSvg || ''),
        stampWidth: Number(viewBox.width) || 1,
        stampHeight: Number(viewBox.height) || 1
      };
    }

    async _sendActiveToAcc(mode) {
      const active = this._getActiveDrawing();
      if (!active) throw new Error('Keine Markierung ausgewählt.');

      const stampPayload = this._convertDrawingToStampPayload(active);
      const endpoint = mode === 'markup' ? '/api/markups/create' : '/api/issues/create';
      const body = {
        hubId: stampPayload.hubId,
        projectId: stampPayload.projectId,
        stamps: [stampPayload]
      };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });

      const out = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(out && out.message ? out.message : ('HTTP ' + res.status));
      }

      this._setMeta(out && out.message ? out.message : 'Erfolgreich an ACC gesendet.');
      alert(out && out.message ? out.message : 'Erfolgreich an ACC gesendet.');
    }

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

        .elin-range { width: 100%; }

        .elin-markup-launcher-btn {
          position: absolute;
          top: 10px;
          left: 120px;
          z-index: 10002;
          border: 1px solid #c7c7c7;
          background: #ffffff;
          border-radius: 8px;
          padding: 7px 10px;
          font-size: 12px;
          cursor: pointer;
          box-shadow: 0 4px 16px rgba(0,0,0,0.12);
        }

        .elin-markup-panel {
          position: absolute;
          top: 48px;
          left: 10px;
          width: 420px;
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
          justify-content: flex-start;
          gap: 8px;
          padding: 8px 10px;
          border-bottom: 1px solid #eee;
          background: #fff;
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
          overflow: auto;
          gap: 8px;
        }

        .elin-markup-panel__row {
          display: grid;
          gap: 6px;
          grid-template-columns: 1fr 1fr;
          align-items: center;
        }

        .elin-markup-panel__row--single {
          grid-template-columns: 1fr;
        }

        .elin-markup-panel__label {
          grid-column: 1 / -1;
          font-size: 12px;
          font-weight: 600;
          color: #333;
        }

        .elin-markup-panel__meta {
          font-size: 11px;
          color: #666;
          background: #fafafa;
          border: 1px solid #eee;
          border-radius: 8px;
          padding: 7px 8px;
        }

        .elin-markup-panel__value {
          font-size: 12px;
          color: #223;
          background: #f3f7fb;
          border: 1px solid #e1e8ef;
          border-radius: 8px;
          padding: 6px 8px;
        }

        .elin-btn--toggle.is-active {
          border-color: #005eb8;
          background: #e9f4ff;
          color: #005eb8;
        }

        @media (max-width: 1400px) {
          .elin-markup-launcher-btn {
            top: 64px;
          }

          .elin-markup-panel {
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

  Autodesk.Viewing.theExtensionManager.registerExtension('ElinMarkupExtension', ElinMarkupExtension);
})();
