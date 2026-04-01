(function () {
  'use strict';

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function safeClosest(el, sel) {
    if (!el || !el.closest) return null;
    return el.closest(sel);
  }

  function bindFloatingPanelDrag(panel, handle, options) {
    if (!panel || !handle) return () => {};

    const opts = options || {};
    const ignoreSelector = opts.ignoreSelector || 'button, input, select, textarea';
    let dragState = null;

    const resolveMinTop = () => {
      if (Number.isFinite(opts.minTop)) return opts.minTop;
      const headerSelector = opts.avoidTopSelector || '#header';
      const header = document.querySelector(headerSelector);
      if (!header) return 8;
      const headerRect = header.getBoundingClientRect();
      return Math.max(8, Math.ceil(headerRect.bottom + 8));
    };

    const resolveMinLeft = () => {
      if (Number.isFinite(opts.minLeft)) return opts.minLeft;
      const sidebarSelector = opts.avoidLeftSelector;
      if (!sidebarSelector) return 8;

      const sidebar = document.querySelector(sidebarSelector);
      if (!sidebar) return 8;

      const computed = window.getComputedStyle(sidebar);
      if (computed.display === 'none' || computed.visibility === 'hidden' || computed.pointerEvents === 'none' || Number(computed.opacity) === 0) {
        return 8;
      }

      const rect = sidebar.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return 8;

      const coversFullWidth = rect.width >= (window.innerWidth * 0.9);
      if (coversFullWidth) return 8;

      return Math.max(8, Math.ceil(rect.right + 8));
    };

    handle.style.cursor = 'grab';

    const onPointerDown = (ev) => {
      if (safeClosest(ev.target, ignoreSelector)) return;
      ev.preventDefault();
      ev.stopPropagation();

      const rect = panel.getBoundingClientRect();
      const startLeft = rect.left;
      const startTop = rect.top;
      panel.style.left = `${startLeft}px`;
      panel.style.top = `${startTop}px`;
      panel.style.right = 'auto';
      panel.style.position = 'fixed';

      dragState = {
        startX: ev.clientX,
        startY: ev.clientY,
        startLeft,
        startTop
      };
      handle.style.cursor = 'grabbing';
    };

    const onPointerMove = (ev) => {
      if (!dragState) return;

      let nextLeft = dragState.startLeft + (ev.clientX - dragState.startX);
      let nextTop = dragState.startTop + (ev.clientY - dragState.startY);

      if (opts.constrainToViewport) {
        const minTop = resolveMinTop();
        const minLeft = resolveMinLeft();
        nextLeft = clamp(nextLeft, minLeft, Math.max(minLeft, window.innerWidth - panel.offsetWidth - 8));
        nextTop = clamp(nextTop, minTop, Math.max(minTop, window.innerHeight - panel.offsetHeight - 8));
      }

      panel.style.left = `${nextLeft}px`;
      panel.style.top = `${nextTop}px`;
    };

    const onPointerUp = () => {
      dragState = null;
      handle.style.cursor = 'grab';
    };

    handle.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    return () => {
      handle.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }

  window.ELIN_UI = {
    clamp,
    safeClosest,
    bindFloatingPanelDrag
  };
})();