# ELIN Viewer - Progress Control

Stand: 2026-04-13

## Executive Summary

Der ELIN Viewer hat die NOW-Phase weitgehend abgeschlossen. Viewer Core, Markup/Stamps, Tablet-UI und PDF-Export sind funktional. Der aktive Branch ist `feature/elin-zeichnen-redesign` mit Head-Tag `pdf-thickness-text-v2`. Die wichtigsten Ergebnisse seit dem letzten Review: Vektor-basierter PDF-Export ist produktiv nutzbar, ACC Issue-Erstellung ist mit tenant-spezifischen Fallbacks stabil, das Zeichenwerkzeug konvertiert Markups in persistierte Stempel. Naechste Prioritaeten: Mehrseitige PDF-Behandlung, E-Mail-Versand und Versionierung/Blattwechsel.

---

## Roadmap Status nach Phasen

### NOW-Phase — Weitgehend abgeschlossen

| Epic | Status | Completion | Bemerkung |
|------|--------|------------|-----------|
| Epic 1: Viewer Core | 🟢 Stabil | 95% | Auth, Navigation, Error-Handling funktional |
| Epic 2: Markup & Stamps | 🟢 Stabil | 97% | Stempel + Zeichnen + Persistenz produktiv |
| Epic 3: Mobile / UX / Tablet | 🟢 Stabil | 95% | Header, Sidebar, Panels responsive |
| Epic 4: Output & Distribution | 🟡 In Progress | 70% | PDF funktional, Upload funktional, E-Mail offen |

### NEXT-Phase — Teilweise begonnen

| Epic | Status | Completion | Bemerkung |
|------|--------|------------|-----------|
| Epic 6: Pruefung & Workflow (Issues) | 🟡 In Progress | 75% | Issue-Erstellung funktional, UX-Verbesserung offen |
| Epic 5: Versionierung & Blattwechsel | 🔴 Not Started | 0% | Abhaengig von stabilem Stamp/Issue-Kontext |

### LATER-Phase — Roadmap

| Epic | Status | Completion | Abhaengigkeiten |
|------|--------|------------|-----------------|
| Epic D: Offline & Sync | 🔴 Not Started | 0% | Epic 4, Epic 1, Querschnitts-Epic B |

### Querschnitts-Epics (kontinuierlich)

| Epic | Status | Completion | Fokus |
|------|--------|------------|-------|
| Epic A: Security & Permissions | 🟡 In Progress | 45% | Sicherheitskonzept dokumentiert, Cookie-Haertung offen |
| Epic B: Reliability & Observability | 🟡 In Progress | 60% | Feature-Flags, Fallback-Caching, strukturierte Logs |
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
- **Auth-Fehlerquote**: Target < 2%, aktuell: < 2% (Token-Refresh funktional)
- **API-Fehlerquote Navigationsendpunkte**: Target < 1%, aktuell: < 1%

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
- **Tenant-Fallback-Caching**: MARKUPS_UNAVAILABLE_CACHE aktiv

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

### Hohe Prioritaet
1. **Mehrseitige PDF-Behandlung**: Aktuell wird nur die erste Seite exportiert. Relevant fuer Plaene mit mehreren Blaettern.
2. **ACC-Tenant Markup-Endpunkt-Varianz**: Tenant-abhaengiges Verhalten bei Custom SVG Markup. Loesungsansatz: MARKUPS_UNAVAILABLE_CACHE und Feature-Flags (umgesetzt).

### Mittlere Prioritaet
3. **E-Mail-Versand**: Noch nicht implementiert. Design-Entscheidung offen (SMTP, ACC-Link, Anhang).
4. **Session-Ablauf bei langen Feldarbeiten**: OAuth-Token koennen auf Baustelle ohne Netz ablaufen. Loesungsansatz: Epic D Offline-Queue.
5. **PDF-Upload Metadaten**: Upload funktional, aber Metadaten (Ersteller, Zeitstempel) noch minimal.

### Backlog / Gering
6. **Performance bei 1000+ Stamps**: Grosse Stempel-Sammlungen koennen UI verlangsamen (Edge Case).
7. **Batch-Issue-Erstellung**: Mehrere Stempel gleichzeitig als Issues erstellen.

---

## Naechste Ziele

1. **Mehrseitige PDF-Behandlung**
   - Scope: Stempel auf korrekte PDF-Seite zuordnen und rendern
   - Status: OFFEN

2. **E-Mail-Versand Design & Prototyp**
   - Scope: Versandweg entscheiden, Dialog-UI, Statusrueckmeldung
   - Status: OFFEN

3. **Epic 5: Versionierung & Blattwechsel starten**
   - Scope: Blattwechsel ohne Kontextverlust, Versionsvergleich
   - Status: OFFEN

4. **Epic 6: Issue-UX verbessern**
   - Scope: Klarere Success/Warning Rueckmeldungen, Batch-Erstellung
   - Status: OFFEN

5. **Querschnitts-Epic A: Cookie-Haertung und Session-Store**
   - Scope: Empfehlungen aus SECURITY.md umsetzen
   - Status: OFFEN

---

## Changelog

| Datum | Ereignis |
|-------|----------|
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
