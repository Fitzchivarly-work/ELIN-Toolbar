# ELIN Viewer Roadmap

Stand: 2026-04-13

## Produktbereiche

1. Viewer Core
2. Markup & Stamps
3. Output & Distribution
4. Versionierung & Blattwechsel
5. Mobile / UX / Tablet
6. Pruefung & Workflow

## Zielbild

Der ELIN Viewer ist die zentrale Pruef- und Kollaborationsflaeche fuer 2D/3D-Modelle in ACC. Nutzer sollen schnell markieren, nachvollziehbar pruefen, eindeutig versionieren und Ergebnisse sicher verteilen koennen (inkl. PDF-Export, ACC-Upload und E-Mail-Versand).

## Phasenplanung (Now / Next / Later)

### NOW (abgeschlossen oder in Stabilisierung)

#### 1) Viewer Core — STABIL
- APS OAuth 3-legged Login mit serverseitigem Token-Refresh
- Hub-/Projekt-/Ordner-/Datei-/Versions-Navigation via InspireTree-Sidebar
- Globaler Dokumentkontext (`window.ELIN_TREE_CTX`) als zentrale Referenz
- EU-Regionalkonfiguration (`derivativeV2_EU`)
- Fehlerhandling bei API-/Session-/Netzwerk-Fehlern

Status: Grundfunktionen stabil. Session-Token-Refresh und Error-Paths im Standardablauf funktional.

#### 2) Markup & Stamps — STABIL
- Stempelbibliothek aus `stamps.json` mit Suche und Vorschau
- Platzieren, Auswaehlen, Multi-Select, Verschieben, Skalieren, Rotieren und Loeschen in 2D und 3D
- ELIN Pruefungs-Panel mit Status-Farbe, Text, Skalierung, Strichstaerke, Rotation, ACC-Subtype
- Zeichenwerkzeug (Pfeil, Freihand, Rechteck, Wolke, Text) mit Konvertierung in Stempel
- Serverseitige Persistenz pro Dokument-/Versionskontext in `data/stamps/`

Status: Kernworkflow produktiv nutzbar. Zeichnen-zu-Stempel Pipeline funktional.

#### 3) Output & Distribution — PDF FUNKTIONAL
- Vektor-basierter PDF-Export implementiert (Original-ACC-PDF + ELIN-Overlays)
- Bibliotheks-Stempel, Zeichen-Stempel und Text-Labels im PDF korrekt
- Strichstaerke, Pruefungs-Farbe und Textdarstellung konsistent
- Download lokal oder Upload als neue ACC-Version
- pdf-lib wird dynamisch per CDN geladen

Status: PDF-Erzeugung fuer Einzelseiten stabil. Mehrseitige Plaene und E-Mail-Versand noch offen.

Definition of Done (offen):
- Mehrseitige PDF-Behandlung
- ACC-Upload mit vollstaendigen Metadaten (Ersteller, Zeitstempel)
- E-Mail-Versand mit nachvollziehbarem Status

#### 5) Mobile / UX / Tablet — STABIL
- Header-zentrierte ELIN-Aktionsbuttons (erst nach Modell-Load sichtbar)
- Responsive Sidebar mit Collapse/Expand und automatischem Viewer-Resize
- Draggable Panels mit Viewport-Begrenzung
- Tablet-optimierte Touch-Bedienung fuer Kernworkflow

Status: UI-Skelett und Panel-Verhalten auf Desktop und Tablet stabil.

### NEXT (in Arbeit oder naechste Prioritaet)

#### 6) Pruefung & Workflow mit ACC Issues — TEILWEISE UMGESETZT
- Stempel zu ACC-Issues mit Pushpin-Erstellung funktional
- Hub-aware Subtype-Validierung (nur aktive Subtypes)
- 2D-Payload mit linkedDocuments (TwoDVectorPushpin / TwoDRasterPushpin)
- 3D-Payload mit Welt-Koordinaten
- Tenant-spezifische Markup-Fallbacks mit Feature-Flags
- Runtime-Learning fuer bevorzugten 2D-Linked-Document-Typ
- Soft-Success bei Markup-Einschraenkungen

Status: Issue-Erstellung funktional. Custom SVG Markup-Embedding tenant-abhaengig. Stabilisierung und UX-Verbesserung als naechster Schritt.

#### 4) Versionierung & Blattwechsel — NOCH OFFEN
- Vergleich zwischen Dokumentversionen vereinfachen
- Blattwechsel in 2D ohne Kontextverlust
- Nachvollziehbarkeit: Wer hat wann in welcher Version geprueft

Status: Nicht begonnen. Abhaengig von stabilem Stamp/Issue-Kontext.

### LATER (3-6 Monate)

#### Offline & Synchronisation
- Lokale IndexedDB Speicherung fuer Loesungen ohne Netz
- Job-Queue mit Sync-Engine beim Reconnect
- Robuste Konfliktaufloesung und Status-Anzeige

Status: Konzept definiert (ADR-004), Umsetzung noch nicht begonnen.

## Querschnittsthemen

Diese Themen gelten fuer alle Produktbereiche und sollten kontinuierlich mitlaufen.

### Security & Permissions
- ACC-Projektvorlage definiert Rollen und Zugriffe verbindlich vorab
- Benutzer haben in ACC eine lesbare Ordnerstruktur nach Vorgabe (ELIN ACC Vorlage) wo die lese/schreib Rechte haben
- Sichere API-Endpoints und Session-Handling
- Sicherheitskonzept dokumentiert in `SECURITY.md`

### Reliability & Observability
- Strukturierte Logs fuer Client und Server
- Monitoring fuer Fehlerquoten in Auth, Laden, Issue-Erstellung, Upload und Versand
- Retry-Strategien bei transienten ACC-Fehlern
- Feature-Flag-basierte Fallbacks fuer tenant-spezifisches Verhalten
- Runtime-Flags pruefbar ueber `/api/debug/build`

### Offline & Synchronisation
- Lokale IndexedDB Speicherung fuer Loesungen ohne Netz
- Job-Queue mit Sync-Engine beim Reconnect
- Robuste Konfliktaufloesung und Status-Anzeige

### Datenqualitaet & Nachvollziehbarkeit
- Konsistente IDs/Kontexte (hubId, projectId, itemId, versionId)
- Revisionssichere Historie fuer Pruefentscheidungen
- Stempel-Persistenz kontextgebunden pro Modell/Version

## Priorisierte Outcomes

1. PDF als wichtigstes Endresultat schnell und reproduzierbar bereitstellen
2. Ergebnisse direkt in ACC hochladen und bei Bedarf per E-Mail verteilen
3. Hoehere Prozesssicherheit (weniger Kontext-/Sync-Fehler)
4. Bessere Nutzbarkeit auf Tablet und in Meetings
5. ACC-Issue-Workflow als nachgelagerte Ausbaustufe

## Messgroessen (Vorschlag)

- Time-to-First-Markup
- Zeit von Markup bis exportiertem PDF
- Erfolgsquote PDF-Erzeugung
- Erfolgsquote ACC-Upload und E-Mail-Versand
