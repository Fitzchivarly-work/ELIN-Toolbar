# ELIN Viewer Epics

Stand: 2026-04-14

Diese Epics sind aus der Roadmap abgeleitet und in derselben Prioritaet geordnet.

## Priorisierte Produkt-Epics

1. Epic 1: Viewer Core Stabilitaet und Performance — HAERTUNG NOETIG
2. Epic 2: Markup und Stamps Produktivbetrieb — STABIL
3. Epic 3: Mobile, UX und Tablet — STABIL
4. Epic 4: Output und Distribution (PDF zuerst) — PDF TEILWEISE
5. Epic 5: Versionierung und Blattwechsel — OFFEN
6. Epic 6: Pruefung und Workflow mit ACC Issues — TEILWEISE UMGESETZT

---

## Epic 1: Viewer Core Stabilitaet und Performance

Status: HAERTUNG NOETIG (Code-Analyse 2026-04-14: 78%)

Ziel:
Eine stabile und schnelle Basis fuer alle Folgefunktionen schaffen.

Scope:
- APS OAuth Login, Session und Token-Refresh robust machen
- Hub-, Projekt-, Ordner-, Datei- und Versionsnavigation stabilisieren
- Fehlerhandling bei API-, Netzwerk- und Sessionfehlern verbessern

Umgesetzt:
- 3-legged OAuth mit serverseitigem Token-Refresh (`authRefreshMiddleware`)
- InspireTree-Sidebar mit progressiver Kontext-Propagation (`window.ELIN_TREE_CTX`)
- EU-Regionalkonfiguration (`derivativeV2_EU`)
- Error-Handling bei Auth-, API- und Netzwerkfehlern im UI

Luecken (Code-Analyse):
- `authRefreshMiddleware` fehlt auf Issue-Routes (`/api/issues/create`, `/api/issues/types`, `/api/hubs/:hubId/projects/:projectId/issuetypes`) — Token-Expiry bricht den wichtigsten Schreib-Flow ab
- Kein zentrales Express Error-Middleware — unerwartete Fehler werden nicht einheitlich abgefangen
- Kein OAuth-State-Parameter und kein PKCE im Auth-Flow
- Viewer-Initialisierung: Token-Fetch-Fehler wird nur geloggt, kein UI-Fehler
- Kontext-Propagation beschraenkt auf hubId, projectId, itemId, versionId, documentName (kein folderId etc.)

Akzeptanzkriterien:
- Modell-/Dokumentladequote >= 98 Prozent bei gueltigem Zugriff — ERREICHT
- Keine reproduzierbaren Session-Abbrueche im Standardablauf — TEILWEISE (Issue-Routes betroffen)
- Fehler sind im UI verstaendlich und handhabbar — TEILWEISE (kein zentraler Error-Handler)

Metriken:
- Time-to-First-Model
- Auth-Fehlerquote
- API-Fehlerquote fuer Navigationsendpunkte

---

## Epic 2: Markup und Stamps Produktivbetrieb

Status: STABIL (seit Maerz/April 2026, Code-Analyse 2026-04-14: 86%)

Ziel:
Stempel als verlaessliches Kernwerkzeug fuer 2D/3D etablieren.

Scope:
- Stempelbibliothek stabil laden und nutzbar machen
- Platzieren, Auswaehlen, Verschieben, Skalieren, Rotieren und Loeschen stabil betreiben
- Persistenz pro Kontext (hubId, projectId, itemId, versionId) sicherstellen
- Zeichenwerkzeug mit Konvertierung in Stempel

Umgesetzt:
- Stempelbibliothek aus `stamps.json` mit Suche und Vorschau (`elin-stamp-library.js`)
- Vollstaendiger Stamp-Lifecycle: Platzieren, Select, Multi-Select, Verschieben, Skalieren, Rotieren, Loeschen
- ELIN Pruefungs-Panel: Status-Farbe, Text, Skalierung, Strichstaerke, Rotation, ACC-Subtype
- Serverseitige Persistenz in `data/stamps/` (Migration von localStorage abgeschlossen)
- Zeichenwerkzeug (ElinMarkupExtension): Pfeil, Freihand, Rechteck, Wolke, Text
- Draw-to-Stamp Pipeline: Zeichnungen werden beim Panel-Schliessen in Stempel konvertiert
- Zwei Stempel-Quellen: Bibliotheks-Stempel und Zeichen-Stempel
- Bulk-Kontext-Menü-Aktionen fuer selektierte Stempel
- Draggable Text-Offsets auf Stempeln (implementiert und persistiert)

Luecken (Code-Analyse):
- Text-Tool Live-Sync absichtlich deaktiviert (Inline-Editor-Konflikt) — fragiler Workaround
- MarkupsCore-Deletion greift auf Internals zu — Code warnt selbst vor Fragilitaet
- Skalierung und Rotation nur ueber Properties-Panel (kein On-Canvas-Resize-Handle)

Out of Scope:
- Vollstaendige ACC-Issue-Orchestrierung
- Ergebnisverteilung per PDF/ACC-Upload/E-Mail

Akzeptanzkriterien:
- Wiederherstellung gespeicherter Stempel nach Reload >= 99 Prozent — ERREICHT
- Kein Datenverlust bei normaler Bearbeitung — ERREICHT
- Mehrfachauswahl und Eigenschaftsaenderung funktionieren konsistent — ERREICHT

Metriken:
- Restore-Quote gespeicherter Stempel
- Fehlerquote bei Stamp-Aktionen
- Anzahl Supportfaelle zu verlorenen Markups

---

## Epic 3: Mobile, UX und Tablet

Status: STABIL (seit April 2026, Code-Analyse 2026-04-14: 84%)

Ziel:
Robuste Bedienung fuer Baustelle und Besprechung sicherstellen.

Scope:
- Tablet-first Kernworkflow (oeffnen, markieren, speichern, exportieren)
- Touch-Interaktionen fuer Stempelbearbeitung verbessern
- Fokus auf robuste Bedienung im Baustellenkontext statt reiner Viewport-Optimierung

Umgesetzt:
- Header-zentrierte ELIN-Aktionsbuttons (erst nach Modell-Load sichtbar)
- Responsive Sidebar mit Collapse/Expand und automatischem Viewer-Resize (ResizeObserver)
- Draggable Panels mit Viewport-Begrenzung (Header/Sidebar-Ausschluss)
- Tablet-spezifisches Sidebar-Verhalten (Auto-Collapse bei Versionsauswahl)
- Konsistentes Panel-Verhalten fuer Stempel-, Pruefungs- und Zeichen-Workflows

Luecken (Code-Analyse):
- Responsive Layout vorhanden, aber wenig geraete-spezifische Touch-Interaktionstiefe
- Kein dedizierter Touch-Event-Layer fuer Stempelbearbeitung (nur Standard-Touch-Mapping)

Out of Scope:
- Native Mobile App
- Offline-Modus (siehe Epic D fuer Offline-Sync)

Akzeptanzkriterien:
- Kernworkflow auf Tablet ohne Maus voll nutzbar — ERREICHT
- Keine kritischen UI-Ueberlagerungen auf Zielgeraeten — ERREICHT

Metriken:
- Tablet-Abbruchrate im Workflow
- Zeit pro Kernaufgabe auf Tablet
- UX-bezogene Fehlermeldungen pro Release

---

## Epic 4: Output und Distribution (PDF zuerst)

Status: PDF TEILWEISE (seit April 2026, Code-Analyse 2026-04-14: 60%), Upload funktional, E-Mail offen

Ziel:
Das wichtigste Endresultat schnell liefern: verteilbares PDF aus dem Pruefstand.

Scope:
- PDF aus aktueller Pruefansicht erzeugen (inkl. Markups und Stamps)
- Ergebnis nach ACC hochladen (als neue Version auf dem Originaldokument)
- Optionaler Versand per E-Mail (Anhang oder ACC-Link)

Umgesetzt:
- Vektor-basierter PDF-Export: Original-ACC-PDF wird geladen, ELIN-Inhalte als Vektor-Elemente aufgezeichnet
- SVG-zu-PDF Stamp-Rendering: line, polyline, polygon, rect, circle, ellipse, path, text (Parser vollstaendig)
- Bibliotheks-Stempel, Zeichen-Stempel und Text-Labels im PDF
- Lokaler Download und ACC-Upload als neue Version (`/api/pdf/upload-version`)
- PDF-Source-Abruf via `/api/pdf/source` (inkl. APS-Konvertierung fuer Nicht-PDF-Quellen)
- pdf-lib dynamisch per CDN geladen (keine Server-Abhaengigkeit)
- Mobile Share-API Fallback

Luecken (Code-Analyse):
- **Markup-Renderer nur path + text**: Der direkte Markup-Renderer (fuer Zeichen-Stempel) behandelt nur `path` und `text`. Andere SVG-Elemente (line, polyline, polygon, rect, circle, ellipse) als Markup-Zeichnung werden uebersprungen.
- **Polygon/Rect nur Outline**: Im Stamp-Renderer werden `polygon` und `rect` als Umriss gezeichnet, Fill-Farbe wird nicht gerendert.
- **Nur erste Seite**: `pdfDoc.getPages()[0]` — keine Mehrseitenbehandlung
- **Strichstaerke und Pruefungs-Farbe**: Weitgehend konsistent, aber Fill-Verhalten unvollstaendig

Offen:
- Mehrseitige PDF-Behandlung
- Markup-Renderer auf alle SVG-Elementtypen erweitern
- Fill-Farbe fuer Polygon/Rect im Stamp-Renderer
- Bemassungs-Masstab im PDF
- E-Mail-Versand (kein Code vorhanden)
- ACC-Upload Metadaten-Erweiterung (Ersteller, Zeitstempel)

Akzeptanzkriterien:
- PDF-Erzeugung fuer Standardplaene reproduzierbar und performant — ERREICHT (Einzelseite)
- ACC-Upload inkl. Metadaten stabil — TEILWEISE (Upload funktional, Metadaten minimal)
- E-Mail-Versand mit nachvollziehbarem Status — OFFEN

Git-Tags (PDF-Entwicklung):
- `pdf-druecken-funktion` — Erste PDF-Funktion
- `pdf-ok_aufloesung-verbessern` — Native Canvas-Aufloesung, echte Blattgroesse
- `pdf-vector-markups-fix` — Markup-Rendering mit Pre-Transform
- `pdf-pruefung-color-fix` — Pruefungs-Farbe in PDF-Fuellungen
- `pdf-text-rendering` — Text-Markup-Rendering
- `pdf-text-pos-fix` — Text-Position und Skalierung
- `pdf-thickness-text-v2` — Strichstaerke und Text-Rendering final

Metriken:
- Zeit von Markup bis exportiertem PDF
- Erfolgsquote PDF-Erzeugung
- Erfolgsquote ACC-Upload
- Erfolgsquote E-Mail-Versand

---

## Epic 5: Versionierung und Blattwechsel

Ziel:
Kontextsicheres Arbeiten zwischen Versionen und Blaettern ohne Informationsverlust.

Scope:
- Blattwechsel in 2D ohne Kontextverlust
- Versionen vergleichbar machen und Zuordnung transparent halten
- Nachvollziehbarkeit je Version verbessern

Out of Scope:
- Geometrischer CAD-Diff auf Expertenniveau
- Historische BI-Auswertung

Akzeptanzkriterien:
- Versionswechsel ohne manuellen Reset von Arbeitskontext
- Eindeutige Zuordnung von Stempeln und spaeter Issues zur Dokumentversion
- Keine stillen Kontextspruenge im Workflow

Metriken:
- Fehlerquote bei Kontextwechsel
- Zeit fuer Version wechseln und weiterarbeiten
- Anteil korrekt zugeordneter Daten je Version

---

## Epic 6: Pruefung und Workflow mit ACC Issues

Status: TEILWEISE UMGESETZT (seit Maerz 2026, Code-Analyse 2026-04-14: 72%)

Ziel:
Stempel robust in ACC-Issues ueberfuehren.

Scope:
- Stempel zu ACC-Issues umwandeln (inkl. Subtype-Validierung)
- Robustes Verhalten bei tenant-spezifischen ACC-Markup-Einschraenkungen
- Klare Rueckmeldungen fuer Success, Warning und Error

Umgesetzt:
- Issue-Erstellung via `/api/issues/create` mit vollstaendiger Kontext-Validierung
- Hub-aware Issue-Container-Lookup (`/project/v1/hubs/{hubId}/projects/{projectId}`)
- Aktive Subtype-Filterung server-seitig (`/api/issues/types`, `/api/hubs/:hubId/projects/:projectId/issuetypes`)
- 2D-Payload mit linkedDocuments (TwoDVectorPushpin / TwoDRasterPushpin)
- 3D-Payload mit Welt-Koordinaten (xyz)
- Tenant-spezifische Markup-Fallbacks: zwei Endpunkt-Familien, mehrere Body-Varianten
- MARKUPS_UNAVAILABLE_CACHE: 404-Tenants werden gecacht, keine wiederholten Probes
- Feature-Flags: `USE_2D_VECTOR_PIN`, `CLAMP_POS_DECIMALS`, `ENABLE_CONTAINER_MARKUP_POST`
- Runtime-Learning: bevorzugter 2D-Typ wird nach erfolgreichem Create angepasst
- Soft-Success: Issue wird erstellt auch wenn Markup-Embedding fehlschlaegt (Warnung statt Fehler)
- Eventual-Consistency Retry bei metadata.issueId nach ISSUES_SERVICE_FAILED_TO_UPDATE_MARKUPS
- **Batch-Issue-Erstellung**: Frontend sendet alle selektierten Stamps, Backend iteriert — FUNKTIONAL
- Standalone Markup-Endpunkt `/api/markups/create` als sekundaerer Fallback vorhanden

Luecken (Code-Analyse):
- `authRefreshMiddleware` fehlt auf allen Issue-Routes — Token-Expiry bricht Schreib-Flow ab
- Runtime-Learning nur In-Memory (Verlust bei Restart)
- MARKUPS_UNAVAILABLE_CACHE nur In-Memory (Verlust bei Restart, keine Eviction)

Offen:
- Auth-Refresh auf Issue-Routes hinzufuegen
- UX-Verbesserung der Success/Warning-Rueckmeldungen
- Runtime-Caches persistieren

Akzeptanzkriterien:
- Erfolgsquote Issue-Erstellung >= 95 Prozent bei gueltigem Kontext — ERREICHT
- Warnpfade sind nachvollziehbar und ohne harte Abbrueche — ERREICHT

Metriken:
- Erfolgsquote /api/issues/create
- Anteil Warning-Faelle gegenueber Hard Errors
- Zeit von Markup bis erstelltem ACC-Issue

---

## Querschnitts-Epics

### Epic A: Security und Permissions

Ziel:
Sichere und klare Zugriffsstrukturen auf Basis der ACC-Projektvorlage.

Scope:
- ACC-Projektvorlage definiert Rollen und Zugriffe verbindlich vorab
- Benutzer haben in ACC eine lesbare Ordnerstruktur nach Vorgabe (ELIN ACC Vorlage) wo die lese/schreib Rechte haben
- API-Endpunkte und Session-Handling sicher betreiben

Akzeptanzkriterien:
- Keine privilegierte Aktion ohne passende Berechtigung
- Ablagestruktur und Schreibrechte sind fuer Zielrollen produktiv nutzbar

### Epic B: Reliability und Observability

Ziel:
Stoerungen schnell erkennen, eingrenzen und beheben.

Scope:
- Strukturierte Logs fuer Client und Server
- Monitoring fuer Auth, Laden, PDF, Upload, Versand und Issues
- Retry-Strategien bei transienten Fehlern

Akzeptanzkriterien:
- Standardfehler in kurzer Zeit triagierbar
- Reproduzierbare Ausfaelle im Monitoring sichtbar

### Epic C: Datenqualitaet und Nachvollziehbarkeit

Ziel:
Konsistente Kontexte und revisionssichere Entscheidungen ueber den gesamten Ablauf.

Scope:
- Konsistente IDs und Kontexte (hubId, projectId, itemId, versionId)
- Nachvollziehbare Historie fuer Pruefentscheidungen und Exporte

Akzeptanzkriterien:
- Keine stillen Kontextmischungen zwischen Dokumenten/Versionen
- Pruefentscheidungen sind dokumentiert und rueckverfolgbar

### Epic D: Offline-Field-Workflow und Synchronisation

Ziel:
Auf der Baustelle ohne Netz arbeiten und Ergebnisse sicher nach Reconnect synchronisieren.

Scope:
- Lokale Speicherung (IndexedDB) von Stempeln, Metadaten und PDF-Exports
- Offline-PDF-Erzeugung und lokale Verfuegbarkeit
- Job-Queue fuer ACC-Upload, E-Mail und Issues mit Status-Verfolgung
- Sync-Engine mit idempotenten Operationen und Konfliktaufloesung
- UI-Badges fuer Online, Offline, Sync-lauft, Sync-Fehler

Out of Scope:
- Vollstaendige ACC-Funktionalitaet offline
- Echtzeit-Kollaboration ohne Verbindung

Akzeptanzkriterien:
- Ohne Netz: oeffnen, markieren, speichern, PDF erzeugen funktioniert vollstaendig
- Nach Netzrueckkehr werden Queue-Aktionen zuverlassig synchronisiert
- Konflikte sind sichtbar und werden nicht still verloren
- Sync-Status ist fuer Nutzer deutlich erkennbar

Metriken:
- Offline-Session-Erfolgsquote
- Sync-Erfolgsquote beim Reconnect
- Konfliktrate pro 100 Sync-Vorgaenge
- Zeit vom Reconnect bis alle Aktionen synchronisiert

