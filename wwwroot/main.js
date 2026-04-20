import { initViewer, loadModel } from './viewer.js?v=20260410g';
import { initTree } from './sidebar.js?v=20260410g';
import { initPdfExport } from './pdf-export.js?v=20260410g';

console.log('[MAIN] Modul geladen v=20260410g. initPdfExport Type:', typeof initPdfExport);

const login = document.getElementById('login');
const sidebarToggle = document.getElementById('sidebar-toggle');
const body = document.body;
const preview = document.getElementById('preview');
const headerActions = document.getElementById('header-actions');
let activeViewer = null;
let previewResizeObserver = null;
let resizeTimer = null;

function isTabletLayout() {
    return window.matchMedia('(max-width: 1400px)').matches;
}

function setHeaderToolsVisible(visible) {
    if (!headerActions) return;
    headerActions.classList.toggle('is-hidden', !visible);
    headerActions.setAttribute('aria-hidden', String(!visible));
}

function scheduleViewerResize() {
    if (!activeViewer) return;

    window.requestAnimationFrame(() => {
        try {
            activeViewer.resize();
        } catch (err) {
            console.warn('Viewer resize failed during animation frame:', err);
        }
    });

    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
        if (!activeViewer) return;
        try {
            activeViewer.resize();
        } catch (err) {
            console.warn('Viewer resize failed after layout settle:', err);
        }
    }, 320);
}

function attachViewerResizeHandling(viewer) {
    activeViewer = viewer;

    if (previewResizeObserver) {
        previewResizeObserver.disconnect();
        previewResizeObserver = null;
    }

    if (typeof ResizeObserver === 'function' && preview) {
        previewResizeObserver = new ResizeObserver(() => {
            scheduleViewerResize();
        });
        previewResizeObserver.observe(preview);
    }

    scheduleViewerResize();
}

function syncSidebarState() {
    const collapsed = body.classList.contains('sidebar-collapsed');

    if (isTabletLayout()) {
        body.classList.add('tablet-layout');
        if (!body.classList.contains('sidebar-open') && !collapsed) {
            body.classList.add('sidebar-collapsed');
        }
    } else {
        body.classList.remove('tablet-layout');
    }

    body.classList.toggle('sidebar-open', !body.classList.contains('sidebar-collapsed'));

    if (sidebarToggle) {
        const expanded = !body.classList.contains('sidebar-collapsed');
        sidebarToggle.setAttribute('aria-expanded', String(expanded));
    }

    scheduleViewerResize();
}

if (sidebarToggle) {
    sidebarToggle.addEventListener('click', () => {
        body.classList.toggle('sidebar-collapsed');
        body.classList.toggle('sidebar-open', !body.classList.contains('sidebar-collapsed'));
        syncSidebarState();
    });
}

window.addEventListener('resize', syncSidebarState);
syncSidebarState();
setHeaderToolsVisible(false);

try {
    const resp = await fetch('/api/auth/profile');
    if (resp.ok) {
        const user = await resp.json();
        login.innerText = `Logout (${user.name})`;
        login.onclick = () => {
            const iframe = document.createElement('iframe');
            iframe.style.visibility = 'hidden';
            iframe.src = 'https://accounts.autodesk.com/Authentication/LogOut';
            document.body.appendChild(iframe);
            iframe.onload = () => {
                window.location.replace('/api/auth/logout');
                document.body.removeChild(iframe);
            };
        }
        const viewer = await initViewer(preview);
        console.log('[MAIN] initViewer fertig. viewer:', !!viewer);

        console.log('[MAIN] Rufe initPdfExport auf ...');
        if (typeof initPdfExport === 'function') {
            try {
                initPdfExport({ viewer });
            } catch (pdfErr) {
                console.error('[MAIN] initPdfExport Laufzeitfehler:', pdfErr);
            }
        } else {
            console.error('[MAIN] initPdfExport ist kein Function! Typ:', typeof initPdfExport);
        }

        console.log('[MAIN] initTree wird registriert ...');
        attachViewerResizeHandling(viewer);
        initTree('#tree', (id) => {
            setHeaderToolsVisible(false);
            if (isTabletLayout()) {
                body.classList.add('sidebar-collapsed');
                body.classList.remove('sidebar-open');
                syncSidebarState();
            }
            loadModel(viewer, Autodesk.Viewing.toUrlSafeBase64(id))
                .then(() => {
                    setHeaderToolsVisible(true);
                    scheduleViewerResize();
                })
                .catch((err) => {
                    console.error('Model load failed:', err);
                    setHeaderToolsVisible(false);
                    alert('Plan konnte nicht geladen werden. Details in der Konsole.');
                });
        });
    } else {
        login.innerText = 'Login';
        login.onclick = () => window.location.replace('/api/auth/login');
    }
    login.style.visibility = 'visible';
} catch (err) {
    alert('Could not initialize the application. See console for more details.');
    console.error(err);
}

// Helper: Prüft, ob ein 2D-PDF/Plan geladen ist (ACC Kontext)
function isAcc2dPlanLoaded() {
    // Prüfe, ob window.ELIN_TREE_CTX und window.activeViewer/model existieren und ob das Model 2D ist
    const ctx = window.ELIN_TREE_CTX || {};
    const viewer = window.activeViewer || (window.NOP_VIEWER && window.NOP_VIEWER.viewer);
    if (!ctx || !ctx.hubId || !ctx.projectId || !ctx.itemId || !ctx.versionId) return false;
    if (!viewer || !viewer.model) return false;
    // Prüfe, ob das Model 2D ist (Forge API)
    try {
        if (typeof viewer.model.is2d === 'function') return !!viewer.model.is2d();
        const data = viewer.model.getData && viewer.model.getData();
        if (data && typeof data.is2d === 'boolean') return data.is2d;
    } catch (e) {}
    return false;
}

// Panels erst sichtbar machen, wenn ein 2D-PDF/Plan geladen ist
function updatePanelButtonsVisibility() {
    const visible = isAcc2dPlanLoaded();
    setHeaderToolsVisible(visible);
}

// Reagiere auf Kontextwechsel und Model-Ladevorgänge
window.addEventListener('elin-tree-context-changed', updatePanelButtonsVisibility);
window.addEventListener('viewer-model-loaded', updatePanelButtonsVisibility);
// Initial prüfen
setTimeout(updatePanelButtonsVisibility, 500);

