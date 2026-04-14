# ELIN Viewer - Progress Control

Stand: 2026-04-14

## Executive Summary

Der ELIN Viewer hat die NOW-Phase weitgehend abgeschlossen. Viewer Core, Markup/Stamps, Tablet-UI und PDF-Export sind funktional. Der aktive Branch ist `feature/elin-zeichnen-redesign` mit Head-Tag `pdf-thickness-text-v2`. Eine Code-Analyse vom 2026-04-14 hat die Completion-Werte korrigiert und Haertungsluecken identifiziert (Auth-Refresh auf Issue-Routes, Cookie-Flags, PDF-Renderer-Abdeckung). Naechste Prioritaeten: Auth/Security-Haertung, PDF-Renderer-Korrektur, dann Mehrseitige PDF-Behandlung und E-Mail-Versand.

---

## Roadmap Status nach Phasen

### NOW-Phase — Weitgehend abgeschlossen

| Epic | Status | Completion | Bemerkung |
|------|--------|------------|-----------|
| Epic 1: Viewer Core | � Haertung noetig | 78% | Auth-Refresh fehlt auf Issue-/PDF-Routes, kein Express Error-Middleware |
| Epic 2: Markup & Stamps | 🟢 Stabil | 86% | Kernfunktionen produktiv, Text-Tool und MarkupsCore-Deletion fragil |
| Epic 3: Mobile / UX / Tablet | 🟢 Stabil | 84% | Layout responsive, wenig geraete-spezifische Touch-Tiefe |
| Epic 4: Output & Distribution | 🟡 In Progress | 60% | PDF Einzelseite funktional, Renderer-Luecken bei Markup-Elementen |

### NEXT-Phase — Teilweise begonnen

| Epic | Status | Completion | Bemerkung |
|------|--------|------------|-----------|
| Epic 6: Pruefung & Workflow (Issues) | 🟡 In Progress | 72% | Issue-Erstellung funktional, Batch existiert, Auth-Refresh fehlt auf Routes |
| Epic 5: Versionierung & Blattwechsel | 🔴 Not Started | 0% | Abhaengig von stabilem Stamp/Issue-Kontext |

### LATER-Phase — Roadmap

| Epic | Status | Completion | Abhaengigkeiten |
|------|--------|------------|-----------------|
| Epic D: Offline & Sync | 🔴 Not Started | 0% | Epic 4, Epic 1, Querschnitts-Epic B |

### Querschnitts-Epics (kontinuierlich)

| Epic | Status | Completion | Fokus |
|------|--------|------------|-------|
| Epic A: Security & Permissions | � Haertung noetig | 28% | Cookie-Flags fehlen, kein CSRF, kein OAuth-State, Refresh-Token im Client-Cookie |
| Epic B: Reliability & Observability | 🟡 In Progress | 55% | Feature-Flags aktiv, aber Runtime-Caches nur In-Memory (Verlust bei Restart) |
| Epic C: Datenqualitaet & Nachvollziehbarkeit | 🟢 Stabil | 75% | Kontextgebundene Persistenz, ID-Konsistenz |

---

## Git Meilensteine

### Branch-Uebersicht

| Branch | Status | Zweck | Head |
|--------|--------|-------|------|
| `feature/elin-zeichnen-redesign` | **Aktiv** | Zeichnen-Redesign, PDF-Export, aktuelle Entwicklung | `f4aae16` |
| `feature/zeichenwerkzeug-integration-v1` | Merged | UI-Skelett, Panel-Konsolidierung | `10aed1f` |
| `feature/stamps-dropdown-search` | Abgeschlossen | Stamp-Suche, ACC 2D Issue-Flow | `50999ce` |
| `feature/tablet-ui-fixes` | Abgeschlossen | Tablet-Bedienung, Security-Doku | `41a34e2` |
| `feature/zeichnen-markieren-parallel-v1` | Vorarbeit | Parallele Zeichen-/Markup-Integration | `3117066` |
| `2D-Stamps_Place` | Abgeschlossen | Fruehe 2D-Stamp-Platzierung | `b81a654` |
| `develop` | Basis | Upstream-Sync | `59bcdd2` |
| `hotfix-from-v0.7.0` | Abgeschlossen | Escape-Button Restore | `31f3e94` |
| `hotfix-from-be5b01c` | Abgeschlossen | Test-UI Hotfix | `cfcedfe` |

### Abgeschlossene Releases und Tags

| Tag | Datum | Focus |
|-----|-------|-------|
| `pdf-thickness-text-v2` | 2026-04-10 | Strichstaerke, Markup-Stroke-Width, Text-Rendering Final |
| `pdf-text-pos-fix` | 2026-04-10 | Text-Position/Skalierung + Markup-Stroke-Width |
| `pdf-text-rendering` | 2026-04-10 | Text-Markup-Rendering im PDF |
| `pdf-pruefung-color-fix` | 2026-04-10 | Pruefungs-Farbe in PDF-Fuellungen |
| `pdf-vector-markups-fix` | 2026-04-10 | Markup-Rendering mit Pre-Transform |
| `pdf-ok_aufloesung-verbessern` | 2026-04-09 | Native Canvas-Aufloesung, echte Blattgroesse, Auto-Crop |
| `pdf-druecken-funktion` | 2026-04-08 | Erste PDF-Drucken-Funktion |
| `ui-skellet-fertig` | 2026-04-01 | UI-Skelett: Header-Buttons, Sidebar-Collapse, Panel-Drag |
| `pre-draw-markup-integration-2026-03-20` | 2026-03-19 | Pre-Integration Checkpoint, Security-Doku |
| `milestone-2026-03-16-dokumentation-komplett` | 2026-03-16 | Projekt-Dokumentation vollstaendig |
| `milestone-2026-03-16-dokumentations-rahmen-erstellt` | 2026-03-16 | Docs-Rahmen erstellt |
| `milestone-2026-03-16-tablet-ui-readme` | 2026-03-16 | Tablet UI + README fertig |
| `v0.8.0-phase1-tablet-ui` | 2026-03-12 | Phase 1 Tablet-UI Fixes |
| `milestone-tablet-10.74.36.113-20260312` | 2026-03-12 | Hotfix Escape-Button |
| `v0.7.0` | 2026-03-12 | QA Volltest v0.7.0-text-drag |
| `v0.7.0-text-drag` | 2026-03-12 | Text-Drag Milestone |
| `milestone-2026-03-10-central-stamp-storage` | 2026-03-10 | Zentrale Stamp-Speicherung |
| `milestone-2026-03-10-pretest` | 2026-03-10 | Pretest: 3D stabil, 2D Link, A/B Flags |
| `stable-backup-pre-svg` | 2026-03-09 | ACC 2D Issue Flow stabilisiert |

### Entwicklungsverlauf (Zusammenfassung)

| Zeitraum | Schwerpunkt | Ergebnis |
|----------|-------------|----------|
| Maerz 2026 Woche 1 | ACC 2D/3D Issue-Flows | Strikte Validierung, Fallbacks, A/B Flags |
| Maerz 2026 Woche 1 | Zentrale Stamp-Speicherung | Backend Persistenz statt localStorage |
| Maerz 2026 Woche 2 | Tablet-UI Phase 1 | Sidebar, Panel-Drag, Touch-Fixes |
| Maerz 2026 Woche 2 | QA Volltest v0.7.0 | Ergebnisse in CSV dokumentiert |
| Maerz 2026 Woche 3 | Security-Konzept | SECURITY.md erstellt |
| Maerz 2026 Woche 3 | Dokumentation | Roadmap, Epics, Progress, Decisions, Tests |
| Maerz 2026 Woche 4-5 | Zeichenwerkzeug-Integration | ElinMarkupExtension, Draw-to-Stamp Pipeline |
| April 2026 Woche 1 | UI-Skelett Fertigstellung | Header-Buttons, Sidebar-Collapse, Viewer-Resize |
| April 2026 Woche 2 | Markups und Issue-Speicherung | Markup-Flow und Issue-Persistenz |
| April 2026 Woche 2 | PDF-Export Implementierung | Vektor-PDF, Source-Abruf, Upload als neue Version |
| April 2026 Woche 2 | PDF-Feinschliff | 5 Fix-Iterationen fuer Markup-Rendering, Text, Farbe, Strichstaerke |

---

## Key Performance Indicators (KPIs)

### Viewer Core (Epic 1)
- **Model-Load-Quote**: Target >= 98%, aktuell: ~98% (stabil im Standardablauf)
- **Auth-Fehlerquote**: Target < 2%, aktuell: < 2% (Token-Refresh auf Hub-/PDF-Routes funktional)
- **Auth-Refresh-Abdeckung**: LUECKE — Issue-Routes (`/api/issues/*`) und Issue-Type-Routes nutzen NICHT `authRefreshMiddleware`
- **API-Fehlerquote Navigationsendpunkte**: Target < 1%, aktuell: < 1%
- **Express Error-Middleware**: FEHLEND — kein zentraler Error-Handler

### Markup & Stamps (Epic 2)
- **Restore-Quote gespeicherter Stempel**: Target >= 99%, aktuell: ~99% (Backend-Persistenz)
- **Fehlerquote Stamp-Aktionen**: Target < 1%, aktuell: < 1% (stabil)
- **Supportfaelle zu verlorenen Markups**: Target = 0, aktuell: ~0 (nach Backend-Migration)

### Mobile / UX / Tablet (Epic 3)
- **Tablet-Abbruchrate im Workflow**: Target < 5%, aktuell: < 5% (nach UI-Skelett)
- **Kernworkflow auf Tablet ohne Maus**: ERREICHT

### Output & Distribution (Epic 4)
- **PDF-Erzeugung Erfolgsquote**: Target >= 99%, aktuell: ~95% (Einzelseite, stabil)
- **ACC-Upload Erfolgsquote**: Target >= 98%, aktuell: funktional (noch wenige Produktivtests)
- **E-Mail-Versand Erfolgsquote**: Target >= 95%, aktuell: OFFEN

### Pruefung & Workflow (Epic 6)
- **Erfolgsquote Issue-Erstellung**: Target >= 95%, aktuell: >= 95% (bei gueltigem Kontext)
- **Anteil Warning vs. Hard Error**: Soft-Success implementiert, keine harten Abbrueche
- **2D-Linked-Document Runtime-Learning**: Aktiv

### Querschnittliche KPIs
- **Feature-Flag Pruefbarkeit**: `/api/debug/build` aktiv
- **Tenant-Fallback-Caching**: MARKUPS_UNAVAILABLE_CACHE aktiv (nur In-Memory, Verlust bei Restart)
- **Runtime-Learning 2D-Typ**: Aktiv (nur In-Memory, Verlust bei Restart)
- **Cookie-Security-Flags**: FEHLEND (secure, sameSite, httpOnly nicht gesetzt)
- **CSRF-Schutz**: FEHLEND (kein Middleware auf POST-Endpunkten)
- **OAuth-State-Validierung**: FEHLEND (kein State-Parameter, kein PKCE)

---

## Ressourcen & Kapazitaet

### Team Zuweisung
- Frontend (ElinStampExtension.js, ElinMarkupExtension.js, pdf-export.js, UI): 1-2 Entwickler
- Backend (server.js, routes/, Persistenz, ACC-APIs): 1 Entwickler
- Testing & QA: 0.5-1 Entwickler
- Product/Tech Lead: Oversight

### Abhaengigkeiten zu Dritten
- Autodesk APS (OAuth, Data Management, Viewer): Cloud-Plattform
- Autodesk ACC (Issues, Markups, Files, PDF-Konvertierung): Cloud-Service
- pdf-lib (CDN): PDF-Komposition im Browser
- Node.js Runtime: Infrastruktur

---

## Known Issues & Blockers

### Kritisch (Haertung vor neuen Features)
1. **Auth-Refresh auf Issue-Routes fehlend**: `/api/issues/create`, `/api/issues/types` und `/api/hubs/:hubId/projects/:projectId/issuetypes` nutzen nicht `authRefreshMiddleware`. Bei abgelaufenem Token bricht der wichtigste Schreib-Flow ab.
2. **Cookie-Security-Flags fehlend**: `secure`, `sameSite`, `httpOnly` nicht in der Session-Konfiguration gesetzt. Refresh-Token liegt im Client-Cookie ohne Haertung.
3. **Kein CSRF-Schutz**: Kein CSRF-Middleware auf POST-Endpunkten (`/api/issues/create`, `/api/stamps/save`, `/api/pdf/upload-version`).

### Hohe Prioritaet
4. **PDF Markup-Renderer Luecken**: Direkter Markup-Renderer behandelt nur `path` und `text`. Andere SVG-Elemente (line, polyline, polygon, rect, circle, ellipse) als Markup-Zeichnung werden uebersprungen. Polygon/Rect im Stamp-Renderer nur Outline ohne Fill.
5. **Mehrseitige PDF-Behandlung**: Aktuell wird nur die erste Seite exportiert (`pdfDoc.getPages()[0]`).
6. **ACC-Tenant Markup-Endpunkt-Varianz**: Tenant-abhaengiges Verhalten bei Custom SVG Markup. Loesungsansatz: MARKUPS_UNAVAILABLE_CACHE und Feature-Flags (umgesetzt).

### Mittlere Prioritaet
7. **E-Mail-Versand**: Noch nicht implementiert. Kein Code vorhanden. Design-Entscheidung offen.
8. **Runtime-Caches nur In-Memory**: Bevorzugter 2D-Typ und MARKUPS_UNAVAILABLE_CACHE gehen bei Server-Neustart verloren. Persistierung als Datei empfohlen.
9. **Express Error-Middleware fehlend**: Kein zentraler Error-Handler. Unerwartete Fehler werden nicht einheitlich abgefangen.
10. **Zeichenwerkzeug Text-Tool fragil**: Live-Sync absichtlich deaktiviert wegen Inline-Editor-Konflikt. MarkupsCore-Deletion greift auf Internals zu.
11. **PDF-Upload Metadaten**: Upload funktional, aber Metadaten (Ersteller, Zeitstempel) noch minimal.

### Backlog / Gering
12. **Performance bei 1000+ Stamps**: Grosse Stempel-Sammlungen koennen UI verlangsamen (Edge Case).
13. **OAuth State/PKCE**: Kein State-Parameter und kein PKCE im Auth-Flow.

---

## Naechste Ziele

1. **Auth-Refresh und Security-Haertung** (Kritisch)
   - Scope: `authRefreshMiddleware` auf Issue-Routes, Cookie-Flags, CSRF-Schutz
   - Status: OFFEN — kleiner Aufwand, kritischer Impact

2. **PDF Markup-Renderer vervollstaendigen** (Hoch)
   - Scope: Alle SVG-Elemente im Markup-Renderer, Fill-Farbe fuer Polygon/Rect
   - Status: OFFEN

3. **Mehrseitige PDF-Behandlung** (Hoch)
   - Scope: Stempel auf korrekte PDF-Seite zuordnen und rendern
   - Status: OFFEN

4. **Runtime-Caches persistieren** (Mittel)
   - Scope: 2D-Typ-Learning und MARKUPS_UNAVAILABLE_CACHE als Datei statt In-Memory
   - Status: OFFEN

5. **Express Error-Middleware** (Mittel)
   - Scope: Zentraler Error-Handler fuer unerwartete Fehler
   - Status: OFFEN

6. **E-Mail-Versand Design & Prototyp**
   - Scope: Versandweg entscheiden, Dialog-UI, Statusrueckmeldung
   - Status: OFFEN

7. **Epic 5: Versionierung & Blattwechsel starten**
   - Scope: Blattwechsel ohne Kontextverlust, Versionsvergleich
   - Status: OFFEN

8. **Epic 6: Issue-UX verbessern**
   - Scope: Klarere Success/Warning Rueckmeldungen
   - Status: OFFEN (Batch-Erstellung bereits implementiert)

---

## Changelog

| Datum | Ereignis |
|-------|----------|
| 2026-04-14 | Code-Analyse: Completion-Werte korrigiert, Haertungsluecken identifiziert (Auth-Refresh, Cookie-Flags, CSRF, PDF-Renderer), Batch-Issue als implementiert erkannt |
| 2026-04-10 | Tags `pdf-vector-markups-fix` bis `pdf-thickness-text-v2`: PDF-Export Feinschliff in 5 Iterationen (Markup-Rendering, Pruefungs-Farbe, Text-Rendering, Text-Position, Strichstaerke) |
| 2026-04-09 | Tag `pdf-ok_aufloesung-verbessern`: Vektor-PDF-Export implementiert (Plan + Markups, native Aufloesung, echte Blattgroesse, Auto-Crop) |
| 2026-04-08 | Tags `pdf-druecken-funktion`: Erste PDF-Drucken-Funktion, Markup-Flow und Issue-Speicherung, ACC Sheet Context Fix |
| 2026-04-01 | Tag `ui-skellet-fertig`: UI-Skelett abgeschlossen (Header-Aktionen, Sidebar-Collapse, Panel-Drag-Grenzen, Viewer-Resize) |
| 2026-03-30 | Zeichenwerkzeug-Integration und Draw-to-Stamp Pipeline auf Branch `feature/elin-zeichnen-redesign` |
| 2026-03-19 | Tag `pre-draw-markup-integration-2026-03-20`: Security-Konzept dokumentiert (SECURITY.md) |
| 2026-03-17 | Tablet-UI Refinements: Launcher-Cancel, Panel-Collapse, Stamp-Folder-Ignore |
| 2026-03-16 | Meilenstein `milestone-2026-03-16-dokumentation-komplett`: Dokumentation (Roadmap, Epics, Progress, Decisions, Tests) vollstaendig |
| 2026-03-12 | Phase 1 Tablet UI Fixes, QA Volltest v0.7.0 |
| 2026-03-10 | Zentrale Stamp-Speicherung, ACC Fallback-Hardening, A/B Flags |
| 2026-03-09 | ACC 2D Issue Flow stabilisiert, strikte Kontext-Validierung |
| 2026-03-05 | Stable Baseline: 3D Viewer + ACC Task Conversion |
| Frueher | APS Hubs Browser Basis, erste Stamp-Extension |

---

## Naechste Review

- **Naechstes Planning**: 2026-04-xx
- **Naechster Meilenstein Target**: Mehrseitige PDF-Behandlung und E-Mail-Versand-Design
