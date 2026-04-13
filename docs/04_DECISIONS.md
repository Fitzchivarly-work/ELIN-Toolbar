# ELIN Viewer Decisions (ADR)

Stand: 2026-04-13

Dieses Dokument sammelt die bisher gemeinsam getroffenen Produkt- und Architekturentscheidungen.

## ADR-001 - Priorisierung: PDF vor ACC Issues

- Status: Accepted
- Datum: 2026-03-16

Kontext:
- Das wichtigste Nutzerergebnis ist ein verteilbares Pruefergebnis.
- ACC-Issue-Workflows sind tenant-abhaengig und funktional variabel.

Entscheidung:
- Output & Distribution (PDF-Export, ACC-Upload, E-Mail) wird vor dem vollstaendigen Issues-Workflow umgesetzt.
- Der Issues-Ausbau folgt spaeter als eigener Ausbauschritt.

Begruendung:
- Schnellster Business-Mehrwert fuer Baustelle und Review-Meetings.
- Geringeres Risiko gegenueber tenant-spezifischen Issue/Markup-Unterschieden.

Konsequenzen:
- Epic 4 (Output) vor Epic 6 (Issues) priorisiert.
- KPI-Fokus zuerst auf PDF-Zeit und PDF-Erfolgsquote.

---

## ADR-002 - Mobile/Tablet als frueher Kern-Use-Case

- Status: Accepted
- Datum: 2026-03-16

Kontext:
- Zielnutzer arbeiten im Baustellen- und Besprechungskontext.
- Bedienbarkeit auf Touchgeraeten ist nicht optional.

Entscheidung:
- Mobile/UX/Tablet wird frueh priorisiert (vor breiter Workflow-Automatisierung).
- Kernworkflow muss ohne Maus robust bedienbar sein.

Begruendung:
- Direkter Einfluss auf Akzeptanz und reale Nutzbarkeit im Feld.

Konsequenzen:
- Tablet-spezifische UI/Interaktions-Qualitaet ist Release-Kriterium.
- Zusetzliche UX-Metriken (Abbruchrate, Task-Zeit) werden verbindlich verfolgt.

---

## ADR-003 - Persistenzmodell pro Dokument-/Versionskontext

- Status: Accepted
- Datum: 2026-03-16

Kontext:
- Stempel duerfen nicht zwischen Dokumenten/Versionen vermischt werden.

Entscheidung:
- Persistenz wird kontextgebunden umgesetzt mit hubId, projectId, itemId, versionId.
- Serverseitige Ablage in `data/stamps` bleibt vorerst Standard.

Begruendung:
- Eindeutige Zuordnung und reproduzierbare Wiederherstellung.

Konsequenzen:
- Stempel-Restore wird als zentrale Qualitaetsmetrik betrieben.
- Versionswechsel und Blattwechsel muessen Kontext strikt erhalten.

---

## ADR-004 - Offline-Strategie: Store-and-Sync statt Echtzeit-Offline-ACC

- Status: Accepted
- Datum: 2026-03-16

Kontext:
- Baustellenarbeit ohne stabile Verbindung ist realer Standardfall.
- ACC-Funktionen stehen offline nicht vollstaendig zur Verfuegung.

Entscheidung:
- Offline wird als Store-and-Sync-Architektur gebaut:
	- lokale IndexedDB Speicherung,
	- Job-Queue fuer Upload/E-Mail/Issue,
	- Synchronisation bei Reconnect mit Konfliktanzeige.

Begruendung:
- Realistisch umsetzbar unter ACC-Randbedingungen.
- Verhindert Datenverlust und stilles Scheitern im Feld.

Konsequenzen:
- Epic D als eigener Querschnitts-Epic aufgenommen.
- UI-Status fuer Online/Offline/Sync ist verpflichtend.

---

## ADR-005 - Security ueber ACC-Projektvorlage und Rollenmodell

- Status: Accepted
- Datum: 2026-03-16

Kontext:
- Zugriff und Ablage muessen organisatorisch und technisch konsistent sein.

Entscheidung:
- Security-Baseline erfolgt ueber ELIN ACC Projektvorlage (Rollen, Ordnerstruktur, lese/schreib Rechte).
- Anwendung erzwingt keine Umgehung von ACC-Berechtigungen.

Begruendung:
- Governance wird in ACC standardisiert und fuer Projekte wiederverwendbar.

Konsequenzen:
- Epic A ist verpflichtendes Querschnittsthema.
- Produktive Einfuehrung benoetigt abgestimmte Rollen-/Ordnerkonfiguration.

---

## ADR-006 - Reliability/Observability als Standard fuer alle Epics

- Status: Accepted
- Datum: 2026-03-16

Kontext:
- Auth-, API- und tenant-spezifische Fehlerbilder sind erwartbar.

Entscheidung:
- Strukturierte Logs, Monitoring und Retry-Strategien werden als Plattformstandard definiert.

Begruendung:
- Schnellere Fehleranalyse, stabilerer Betrieb, geringere Supportkosten.

Konsequenzen:
- Epic B und KPI-Tracking laufen parallel zur Feature-Umsetzung.
- Fehlerpfade muessen im UI nachvollziehbar bleiben (kein harter Abbruch ohne Rueckmeldung).

---

## ADR-007 - Regionale Viewer-Konfiguration EU

- Status: Accepted
- Datum: 2026-03-16

Kontext:
- Das Projekt arbeitet mit europaeischem ACC/APS-Kontext.

Entscheidung:
- Viewer wird mit EU-Endpunkt (`derivativeV2_EU`) betrieben.

Begruendung:
- Konsistente Datenlokation und kompatible Laufzeitkonfiguration.

Konsequenzen:
- Umgebung und Deployments muessen diese Regionalkonfiguration beibehalten.

---

## ADR-008 - Tenant-Variabilitaet bei Markup/Issue-Endpunkten

- Status: Accepted
- Datum: 2026-03-16

Kontext:
- Nicht alle ACC-Tenants unterstuetzen identische Markup-Endpunkte und Formate.

Entscheidung:
- Fallback- und Warnpfade sind Pflicht (Feature-Flags, alternative Flows, klare Meldungen).
- Issue-Erstellung und zusaetzlicher Markup-POST werden entkoppelt behandelt.

Begruendung:
- Erhoeht Robustheit zwischen unterschiedlichen Kundenumgebungen.

Konsequenzen:
- Hard-Fail wird wo moeglich durch kontrollierte Warnung + Retry ersetzt.
- Teststrategie muss Tenant-Varianten explizit abdecken.

---

## ADR-009 - Dokumentationsstruktur als Fuehrungsartefakt

- Status: Accepted
- Datum: 2026-03-16

Kontext:
- Strategie, Umsetzung und Steuerung muessen fuer Team und Stakeholder konsistent sein.

Entscheidung:
- Dokumentationssatz wird verbindlich genutzt:
	- `01_ROADMAP.md` fuer Richtung,
	- `02_EPICS.md` fuer Scope/Akzeptanz,
	- `03_PROGRESS_CONTROL.md` fuer Steuerung,
	- `04_DECISIONS.md` fuer verbindliche Entscheidungen,
	- `05_TESTS.md` fuer Qualitaetssicherung.

Begruendung:
- Einheitliche Entscheidungsbasis und klarer Projektbetrieb.

Konsequenzen:
- Aenderungen an Prioritaeten oder Architektur werden zuerst als ADR aktualisiert.

---

## ADR-010 - PDF-Export als Vektor-Komposition auf Original-PDF

- Status: Accepted
- Datum: 2026-04-09

Kontext:
- PDF-Export ist das wichtigste Endresultat fuer Baustelle und Review.
- Screenshot-basierte Ansaetze (Canvas/html2pdf) verlieren Quell-PDF-Qualitaet.
- Die Original-ACC-PDF enthaelt bereits Plandetails in hoher Qualitaet.

Entscheidung:
- PDF-Export wird als Vektor-Komposition implementiert: Original-PDF wird geladen (via `/api/pdf/source`), ELIN-Stempel und Zeichnungen werden als Vektor-Elemente (Linien, Pfade, Polygone, Text) direkt auf die PDF-Seite gezeichnet.
- pdf-lib wird dynamisch per CDN im Browser geladen (keine Server-Abhaengigkeit).
- Kein Screenshot- oder Canvas-basierter Ansatz.

Begruendung:
- Erhaelt die volle Quell-PDF-Qualitaet (Vektoren, Text, Schichten).
- Stempel und Markups werden als scharfe Vektor-Elemente gerendert.
- Keine serverseitige PDF-Verarbeitung noetig (reduziert Infrastruktur-Komplexitaet).

Konsequenzen:
- SVG-zu-PDF Mapping muss fuer alle Stempel-Elemente gepflegt werden.
- Mehrseitige PDF-Behandlung erfordert Seitenzuordnung der Stempel (noch offen).
- pdf-lib CDN-Verfuegbarkeit ist Laufzeitabhaengigkeit.

---

## ADR-011 - Zeichenwerkzeug als Draw-to-Stamp Pipeline

- Status: Accepted
- Datum: 2026-03-30

Kontext:
- Nutzer benoetigen freies Zeichnen (Pfeil, Freihand, Rechteck, Wolke, Text).
- Autodesk MarkupsCore bietet Drawing-Tools, aber keine ELIN-spezifische Persistenz.
- Stempel sind bereits persistiert, exportiert und in ACC-Issues ueberfuehrbar.

Entscheidung:
- Das Zeichenwerkzeug (ElinMarkupExtension) nutzt Autodesk MarkupsCore fuer die Zeichensession.
- Beim Schliessen des Zeichen-Panels werden alle Zeichnungen in ELIN-Stempel konvertiert.
- Konvertierte Zeichnungen werden mit SVG und viewBox als `type: "drawing"` Stempel persistiert.
- Keine separate Persistenz-Schicht fuer MarkupsCore-Daten.

Begruendung:
- Wiederverwendung der vorhandenen Stempel-Pipeline (Persistenz, PDF-Export, ACC-Issues).
- Keine doppelte Datenhaltung oder separate Restore-Logik.
- Konsistentes Verhalten aller visuellen Elemente im Viewer.

Konsequenzen:
- Zeichnungen sind nach der Konvertierung nicht mehr als MarkupsCore-Objekte editierbar.
- Nachtraegliches Bearbeiten von Zeichnungen erfordert neues Zeichnen und Loeschen des alten Stempels.
- Pipeline funktioniert fuer alle aktuellen Tooltypen (Pfeil, Freihand, Rechteck, Wolke, Text).

---

## ADR-012 - Stamp-Persistenz auf Backend-Dateispeicherung

- Status: Accepted
- Datum: 2026-03-10

Kontext:
- Stempel wurden urspruenglich im Browser localStorage gespeichert.
- localStorage ist geraete- und browsergebunden, kein Zugriff von anderen Geraeten.
- Baustellennutzer wechseln zwischen Tablet, Desktop und Besprechungsraum.

Entscheidung:
- Stamp-Persistenz wird auf serverseitige Dateispeicherung migriert (`data/stamps/`).
- API-Endpunkte: `POST /api/stamps/save` und `GET /api/stamps/load`.
- Storage-Key: Base64url-kodierter Schluessel aus Modell-URN und View-GUID.
- Legacy-Keys werden automatisch migriert.

Begruendung:
- Geraeteuebergreifender Zugriff auf gespeicherte Stempel.
- Einheitliche Datenhaltung fuer spaetere Features (Offline-Sync, Versionierung).
- Einfache Backup- und Debug-Moeglichkeit ueber Dateisystem.

Konsequenzen:
- Server muss Schreibzugriff auf `data/` haben.
- Dateigroesse waechst mit Anzahl der Stempel pro Dokument/Version.
- Spaeter ggf. Migration auf Datenbank noetig (bei Skalierung).

---

## ADR-013 - ACC Issue-Erstellung mit Soft-Success und Feature-Flags

- Status: Accepted
- Datum: 2026-03-09

Kontext:
- ACC-Tenants verhalten sich unterschiedlich bei Markup-Endpunkten und Issue-Payload-Formaten.
- Einige Tenants unterstuetzen kein Custom SVG Markup-Embedding.
- Issue-Erstellung und Markup-Embedding sind zwei getrennte ACC-Operationen.

Entscheidung:
- Issue-Erstellung und Markup-Embedding werden entkoppelt.
- Wenn Markup-Embedding fehlschlaegt, wird das Issue trotzdem als Erfolg behandelt (Soft-Success mit Warnung).
- Feature-Flags (`USE_2D_VECTOR_PIN`, `ENABLE_CONTAINER_MARKUP_POST`, `CLAMP_POS_DECIMALS`) steuern tenant-spezifisches Verhalten.
- `MARKUPS_UNAVAILABLE_CACHE` verhindert wiederholte 404-Probes.
- Runtime-Learning passt den bevorzugten 2D-Linked-Document-Typ nach Erfolg an.

Begruendung:
- Vermeidet harte Abbrueche bei funktionierender Kern-Issue-Erstellung.
- Keine verwirrenden Duplikate durch Fallback-Erstellung ohne linkedDocuments.
- Feature-Flags ermoeglichen Anpassung ohne Code-Aenderung.

Konsequenzen:
- UI muss Soft-Success-Warnungen klar kommunizieren.
- Flags muessen bei neuen Tenants ggf. angepasst werden.
- `/api/debug/build` zeigt aktuelle Flag-Konfiguration zur Laufzeit.

---

## ADR-010 - UI-Skelett im Header zentrieren und Aktionen kontextgebunden freischalten

- Status: Accepted
- Datum: 2026-04-01

Kontext:
- Die ELIN-Aktionen fuer Stempel, Zeichnen und Pruefung waren technisch vorhanden, aber im Viewer-Overlay verteilt.
- Das fuehrte zu inkonsistenter Bedienung, Ueberlagerungen mit Header/Sidebar und schwacher Orientierung zwischen Navigation und Arbeitsaktionen.

Entscheidung:
- Die zentralen ELIN-Aktionsbuttons werden in den Header verschoben und dort mittig gruppiert.
- Die Buttons bleiben unsichtbar, bis ein gueltiger Plan bzw. ein Viewer-Kontext erfolgreich geladen wurde.

Begruendung:
- Bessere Orientierung im UI: Navigation links, globale Viewer-Aktionen oben, Arbeitsflaeche rechts.
- Geringeres Risiko fuer verdeckte oder verlorene Viewer-Buttons auf Desktop, Tablet und Telefon.

Konsequenzen:
- Header ist nun Teil des produktiven Arbeitsablaufs und muss responsive mitgetestet werden.
- Viewer-Resize und Header-/Sidebar-Zustand muessen technisch gekoppelt bleiben.

---

## ADR-011 - Dragbare Panels werden an Arbeitsbereich statt an Layer-Maximierung gebunden

- Status: Accepted
- Datum: 2026-04-01

Kontext:
- Dragbare Panels konnten unter Header oder in die Sidebar geschoben werden und waren damit teilweise nicht mehr sauber schliessbar oder bedienbar.
- Ein reines Anheben aller z-indices haette neue Ueberlagerungsprobleme erzeugt.

Entscheidung:
- Panels bleiben frei dragbar, werden aber auf den tatsaechlichen Arbeitsbereich begrenzt.
- Die Begrenzung respektiert Header und sichtbare Sidebar als Sperrzonen.

Begruendung:
- Robuster als eine reine Layer-Erhoehung.
- Verhindert unbedienbare Zustande ohne neue Konflikte mit globalen Header-Elementen.

Konsequenzen:
- Panel-Drag-Logik wird als gemeinsame Utility behandelt.
- Layout-Regressionen muessen kuenftig gegen Desktop, Tablet und Telefon geprueft werden.

---

## ADR-012 - Git-Traceability ueber Branch fuer Problemstrang und Tag fuer Loesungsstand

- Status: Accepted
- Datum: 2026-04-01

Kontext:
- Mehrere parallele Entwicklungsstraenge existieren gleichzeitig fuer Tablet-UI, Stamps, Zeichnen und Hotfixes.
- Ohne klare Referenz verlieren Reviews, Vergleiche und Rueckspruenge schnell den Zusammenhang zwischen Problem und Loesungsstand.

Entscheidung:
- Branches repraesentieren Problem- oder Entwicklungsstraenge.
- Annotierte Tags markieren belastbare Loesungs- bzw. Integrationsstaende.
- Fuehrungsdokumente referenzieren relevante Branches und Tags explizit.

Begruendung:
- Schnellere Rueckverfolgbarkeit technischer Entscheidungen.
- Bessere Vergleichbarkeit von Stabilisierungs- oder Integrationsschritten.

Konsequenzen:
- Wichtige UI-/Workflow-Spruenge erhalten kuenftig einen expliziten Tag.
- Progress- und Release-Dokumente werden um Git-Referenzen gepflegt.

---

## Offene Entscheidungen (Pending)

### P-001 - PDF-Engine Auswahl
- Status: Pending
- Zieltermin: 2026-03-30
- Optionen: pdfkit, pdf-lib, browserbasierter Render-Ansatz
- Entscheidungskriterien: Layouttreue, Performance, Wartbarkeit, Integrationsaufwand

### P-002 - Versandstrategie E-Mail
- Status: Pending
- Zieltermin: 2026-03-30
- Optionen: SMTP direkt, API-Dienst, ACC-Link-only Versand
- Entscheidungskriterien: Security, Zustellbarkeit, Betriebsaufwand

### P-003 - Konfliktregel fuer Offline-Sync
- Status: Pending
- Zieltermin: vor Epic D Umsetzung
- Optionen: last-write-wins, nutzergefuehrte Aufloesung, objektbasierte Merge-Regeln
- Entscheidungskriterien: Nachvollziehbarkeit, Fehlerquote, UX-Verstaendlichkeit

