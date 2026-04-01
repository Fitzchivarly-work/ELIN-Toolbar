(function () {
  'use strict';

  class StampLibrary {
    constructor(url) {
      const raw = String(url || '/stamps.json').trim();
      this.url = raw.startsWith('/') ? raw : `/${raw}`;
      this.loaded = false;
      this.error = null;
      this.map = new Map();
      this.list = [];
    }

    async load() {
      this.loaded = false;
      this.error = null;
      this.map.clear();
      this.list = [];

      try {
        const cacheBustedUrl = this._withCacheBuster(this.url);
        const res = await fetch(cacheBustedUrl, { cache: 'no-store' });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} ${res.statusText} beim Laden von ${cacheBustedUrl}`);
        }

        let json;
        try {
          json = await res.json();
        } catch (parseErr) {
          console.error('[ELIN] stamps.json JSON Parse Error', {
            url: cacheBustedUrl,
            message: parseErr && parseErr.message ? parseErr.message : String(parseErr)
          });
          throw new Error(`JSON Parse Error in ${cacheBustedUrl}: ${parseErr.message || parseErr}`);
        }

        const addDef = (key, def) => {
          if (!key || !def) return;

          const normalized = this._normalizeSvgDefinition(def);
          if (!normalized) {
            console.warn(`[ELIN] Ungueltige Stamp-Definition uebersprungen: ${key}`);
            return;
          }

          this.map.set(String(key), {
            key: String(key),
            label: def.label || '',
            viewBox: normalized.viewBox,
            svg: normalized.svg,
            accMarkupSvg: normalized.accMarkupSvg,
            width: normalized.width,
            height: normalized.height
          });
        };

        if (Array.isArray(json)) {
          for (const item of json) addDef(item && (item.key || item.id), item);
        } else if (json && typeof json === 'object') {
          Object.keys(json).forEach((key) => addDef(key, json[key]));
        } else {
          throw new Error('stamps.json hat kein gültiges Format (Objekt oder Array erwartet).');
        }

        this.list = Array.from(this.map.values()).sort((a, b) => a.key.localeCompare(b.key));
        this.loaded = true;
      } catch (e) {
        this.error = e;
        this.loaded = false;
        console.error('[ELIN] stamps.json konnte nicht geladen werden', {
          url: this.url,
          message: e && e.message ? e.message : String(e)
        });
      }
      return this.loaded;
    }

    _withCacheBuster(url) {
      const sep = String(url).includes('?') ? '&' : '?';
      return `${url}${sep}v=${Date.now()}`;
    }

    _normalizeSvgDefinition(def) {
      const rawViewBox = typeof def.viewBox === 'string' ? def.viewBox.trim() : '';
      const rawSvg = typeof def.svg === 'string' ? def.svg.trim() : '';
      const rawAccMarkupSvg = typeof def.accMarkupSvg === 'string' ? def.accMarkupSvg.trim() : '';

      const svgParts = this._extractSvgParts(rawSvg || rawAccMarkupSvg);
      const viewBox = rawViewBox || svgParts.viewBox || '';
      const svg = svgParts.innerSvg || '';

      if (!viewBox || !svg) return null;

      const accMarkupSvg = rawAccMarkupSvg || `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${svg}</svg>`;
      const width = Number(def.width) || 0;
      const height = Number(def.height) || 0;

      return { viewBox, svg, accMarkupSvg, width, height };
    }

    _extractSvgParts(svgText) {
      const text = typeof svgText === 'string' ? svgText.trim() : '';
      if (!text) return { viewBox: '', innerSvg: '' };

      const svgTagMatch = text.match(/<svg\b([^>]*)>([\s\S]*?)<\/svg>/i);
      if (!svgTagMatch) {
        return { viewBox: '', innerSvg: text };
      }

      const attrs = svgTagMatch[1] || '';
      const innerSvg = (svgTagMatch[2] || '').trim();
      const viewBoxMatch = attrs.match(/viewBox\s*=\s*["']([^"']+)["']/i);
      const viewBox = viewBoxMatch ? String(viewBoxMatch[1]).trim() : '';
      return { viewBox, innerSvg };
    }

    get(key) {
      return this.map.get(String(key)) || null;
    }

    search(query, limit) {
      const max = Number.isFinite(limit) ? limit : 120;
      const q = (query || '').trim().toLowerCase();
      if (!q) return this.list.slice(0, max);

      const out = [];
      for (const d of this.list) {
        const hay = (d.key + ' ' + (d.label || '')).toLowerCase();
        if (hay.includes(q)) out.push(d);
        if (out.length >= max) break;
      }
      return out;
    }
  }

  window.ELIN_StampLibrary = StampLibrary;
})();