# ELIN ACC Viewer – Projektüberblick

Stand: 2026-04-14

Der ELIN ACC Viewer soll 2D- und 3D-Unterlagen in ACC so nutzbar machen, dass Baustelle, Prüfung und Koordination schneller markieren, prüfen, verfolgen und übergeben können als im Standard-ACC-Workflow.

## Merkmalsfilter
"Macht Feature X das Markieren, Prüfen oder Übergeben für die Baustelle wirklich schneller als im Standard-ACC?"
Wenn JA: Ab auf die To-Do-Liste!
Wenn NEIN: Dann ist es unnötiger Ballast und gehört nicht in den ELIN Viewer.

## Zweck
Der ELIN ACC Viewer erweitert den Standard-ACC-Viewer um ELIN-spezifische Prüf-, Stempel- und Nachverfolgungsfunktionen für 2D- und 3D-Unterlagen.

## Ziel
Pläne und Modelle sollen im Baustellen- und Prüfkontext schneller markiert, geprüft, verfolgt und über Versionen hinweg nutzbar gemacht werden.

## Nicht-Ziele
- kein vollständiger CAD-Editor
- kein vollständiger Ersatz aller ACC-Markup-Funktionen in Version 1
- kein generisches Workflow-System ohne ELIN-Bezug

## Aktueller Feature-Stand (April 2026)

### Viewer Core
- APS OAuth 3-legged Login mit serverseitigem Token-Refresh
- Hub-/Projekt-/Ordner-/Versions-Navigation via InspireTree-Sidebar
- EU-Regionalkonfiguration (`derivativeV2_EU`)
- Globaler Dokumentkontext (`window.ELIN_TREE_CTX`) als zentrale Referenz fuer alle Workflows

### Stempel und Pruefung
- Stempelbibliothek aus `stamps.json` mit Suche und Vorschau
- Platzieren, Auswaehlen, Multi-Select, Verschieben, Skalieren, Rotieren und Loeschen in 2D und 3D
- ELIN Pruefungs-Panel: Status-Farbe, Text, Skalierung, Strichstaerke, Rotation, ACC-Subtype
- Serverseitige Persistenz pro Dokument-/Versionskontext (`data/stamps/`)
- Migration von localStorage auf Backend-Dateispeicherung abgeschlossen
- Bulk-Kontext-Menue-Aktionen fuer selektierte Stempel
- Draggable Text-Offsets auf Stempeln (persistiert)

### Zeichenwerkzeug (ElinMarkupExtension)
- Zeichnen mit Pfeil, Freihand, Rechteck, Wolke und Text via Autodesk MarkupsCore
- Zeichnungen werden beim Schliessen des Panels in ELIN-Stempel konvertiert
- Konvertierte Zeichnungen werden wie regulaere Stempel persistiert und exportiert
- Eigenes Launcher- und Panel-System mit Drag-Verhalten

### PDF-Export
- Vektor-basierter PDF-Export: Original-ACC-PDF wird geladen, ELIN-Inhalte werden als Vektor-Elemente aufgezeichnet
- SVG-Parser erkennt: line, polyline, polygon, rect, circle, ellipse, path, text
- Stamp-Renderer: alle Elementtypen (polygon/rect nur Outline, kein Fill)
- Markup-Renderer: nur path und text (andere Elementtypen werden uebersprungen)
- Bibliotheks-Stempel, Zeichen-Stempel und Text-Labels werden exportiert
- Nur erste PDF-Seite (mehrseitig noch offen)
- Download lokal oder Upload als neue ACC-Version moeglich
- pdf-lib wird dynamisch per CDN geladen (keine Server-Abhaengigkeit)

### ACC Issue-Integration
- Stempel koennen als ACC-Issues mit Pushpin erstellt werden (Einzel und Batch)
- Hub-aware Subtype-Validierung (nur aktive Subtypes)
- 2D-Payload mit linkedDocuments (TwoDVectorPushpin / TwoDRasterPushpin)
- 3D-Payload mit Welt-Koordinaten
- Tenant-spezifische Markup-Fallbacks mit Feature-Flags
- Runtime-Learning: bevorzugter 2D-Linked-Document-Typ wird nach Erfolg angepasst (In-Memory)
- Soft-Success bei Markup-Einschraenkungen (Issue wird erstellt, Warnung wird angezeigt)
- Hinweis: `authRefreshMiddleware` fehlt auf Issue-Routes (Token-Expiry-Risiko)

### Bekannte Luecken (Code-Analyse 2026-04-14)
- Auth-Refresh fehlt auf Issue-Routes und Issue-Type-Routes
- Cookie-Flags (`secure`, `sameSite`, `httpOnly`) nicht gesetzt
- Kein CSRF-Schutz auf POST-Endpunkten
- Kein zentrales Express Error-Middleware
- Kein OAuth-State-Parameter / PKCE
- Runtime-Caches (2D-Typ-Learning, Markup-Unavailable) nur In-Memory

### UI und Tablet
- Header-zentrierte ELIN-Aktionsbuttons (erst nach Modell-Load sichtbar)
- Responsive Sidebar mit Collapse/Expand und Viewer-Resize
- Draggable Panels mit Viewport-Begrenzung
- Tablet-optimierte Bedienung fuer Kernworkflow

## Architektur

```
Browser (wwwroot/)
├── index.html              UI-Shell, Script-Loading
├── main.js                 App-Bootstrap, Auth, Resize, PDF-Init
├── sidebar.js              ACC-Baum, Kontext-Propagation
├── viewer.js               Autodesk Viewer Init (EU)
├── ElinStampExtension.js   Stempel-Workflow, ACC-Issues, Persistenz
├── ElinMarkupExtension.js  Zeichenwerkzeuge, Markup-zu-Stempel
├── pdf-export.js           Vektor-PDF-Komposition
├── elin-stamp-library.js   Stempel-Definitionen laden
├── elin-ui-utils.js        Shared UI-Helfer (Drag, Clamp)
└── stamps.json             Stempel-Bibliothek

Server (Node.js/Express)
├── server.js               Hauptserver, ACC-API-Proxy, PDF-Source/Upload, Issues
├── routes/auth.js          OAuth Login/Callback/Token/Logout
├── routes/hubs.js          Hub-/Projekt-Navigation
├── routes/storage.js       Stempel-/Zeichnungs-Persistenz, Debug-Build
├── services/aps.js         APS SDK Wrapper
├── config.js               OAuth-Konfiguration
└── data/stamps/             Persistierte Stempel-JSON-Dateien
```

## Runtime Feature-Flags

| Flag | Zweck |
|------|-------|
| `USE_2D_VECTOR_PIN` | 2D linkedDocuments Typ (Vector vs. Raster) |
| `CLAMP_POS_DECIMALS` | Positionsrundung fuer ACC-Koordinaten |
| `ENABLE_CONTAINER_MARKUP_POST` | Zusaetzlicher Markup-POST an ACC Container |

Flags sind ueber `/api/debug/build` zur Laufzeit pruefbar.