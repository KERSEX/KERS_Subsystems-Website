# KERS Subsystems — Website

Die Projektseite zu **[KERS Subsystems](https://github.com/KERSEX/KERS_Overlay)**, dem
Live-Telemetrie-Overlay für F1 26.

**→ https://kersex.github.io/KERS_Subsystems-Website/**

Statische Seite aus HTML, CSS und JavaScript — kein Framework, keine Abhängigkeiten,
keine externen Quellen zur Laufzeit. Schriften, Bilder und Skripte liegen im Repo,
damit die Seite ohne CDN auskommt. Zusammengesetzt wird sie von zwei kleinen
Python-Skripten (siehe *Seiten bauen*).

## Ansehen

```bash
python -m http.server 8000
```

Dann `http://localhost:8000` öffnen. Ein Doppelklick auf `index.html` tut es auch.

## Aufbau

```
seiten/rahmen.html    Kopfzeile, Navigation und Fußbereich — einmal für alle Seiten
seiten/texte.json     Navigation, Fußzeile und Umschalter je Sprache
seiten/de/*.html      der deutsche Inhalt je Seite, mit Titel und Beschreibung im Kopf
seiten/en/*.html      dasselbe auf Englisch
tools/seiten.py       setzt Rahmen und Inhalt zusammen → *.html und en/*.html
tools/bausteine.py    schreibt Bausteinliste und Version aus dem Overlay in seiten/
bausteine.json        die Beschreibungen der Bausteine je Sprache (Handarbeit)
tools/strecken.py     holt Streckenkonturen aus dem Overlay für die VirtualCam
assets/css/site.css   Farben und Layout — Tokens 1:1 aus dem Overlay (core.css)
assets/js/site.js     Kopfzeile mit Menügruppen, Einblenden, Tower-, Battle- und
                      F1-TV-Nachbau, Ankerraster, Galerie; lädt vcam.js bei Bedarf
assets/js/vcam.js     die VirtualCam im Browser (WebGL), siehe unten
assets/js/vcam-strecken.js  Streckenkonturen dafür — erzeugt von tools/strecken.py
assets/css/builder.css  Design Builder: Bedienung (bb-*) und Vorschau-Bausteine (m-*)
assets/js/builder.js  Design Builder: Vorschau, Ziehen, Vorlagen, Export/Import
assets/fonts/         Inter, Teko und Titillium Web (woff2), aus dem Overlay übernommen
assets/img/           Logo, Icon, Favicon, Link-Vorschau; bilder/ Aufnahmen aus dem Overlay
*.html                erzeugt — nicht von Hand ändern, sondern seiten/ bearbeiten
```

Die Seite besteht aus einer Startseite und je einer Unterseite pro Thema, im Menü
in Gruppen: **Overlay** (`virtualcam`, `besonders`, `bausteine`, `layout`), dazu
`regie`, `builder`, `obs`, **Hilfe** (`start`, `technik`, `versionen`) und `leaks`.

## Design Builder

`builder.html` stellt Farben, Deckkraft, Ecken, Schriften und die Lage aller
Bausteine über einer Vorschau zusammen, die wie das Overlay rechnet. Exportiert wird genau das,
was das Overlay liest:

* `design.json` — wie `designs/kers/design.json` bzw. `designs/f1tv/design.json`
  im Overlay (Basis KERS oder F1 TV), für `data\designs\<Name>\`
* das Layout `{baustein: {ecke, dx, dy, z, groesse}}` — als Konsolenbefehl für
  `/settings` (setzt `layout` und legt es unter *Eigene Layouts* ab) oder als
  `layouts.json`

Die Lage rechnet wie `lx`/`ly` in `hud/qml/Overlay.qml`, der Tower skaliert wie
`Tower.qml` (autoFit). Gezählt wird wie ab 0.3.5 in `hud/qml/Buehne.qml` in Einheiten
einer Bühne von 1440 Höhe (die Breite folgt dem Seitenverhältnis der gewählten
Auflösung); das Raster rastet wie *Layout bearbeiten* im Overlay ein (Versatz in
20er-Schritten, Größe in 5-%-Schritten, Alt frei). Ändert sich im Overlay das Format von `design.json`, die
Bausteinliste oder die Standard-Lage, müssen `KERS`, `F1TV`, `TEILE` und
`STANDARD` oben in `assets/js/builder.js` nachgezogen werden. Der Builder lädt
nichts hoch; gemerkt wird nur im `localStorage` (`kers-builder-v1`) und im
Teilen-Link (`#d=…`).

## VirtualCam im Browser

`assets/js/vcam.js` baut das Bild-im-Bild aus dem Overlay (ab 0.3.3,
`src/hud/vcam*.cpp`) mit WebGL nach: dieselben prozeduralen Netze (Auto nach den
2026er Regeln, Strecke auf Gelände mit Randsteinen und Start/Ziel-Strich), dieselben
Kameras (Vogel, Heli, Verfolger, Onboard, Heck, TV mit denselben Standorten), die
Auto-Regie mit Punkten, Sperrzone um das Spielbild und Wiederholungen samt Wischer (ab 0.3.4), die
Namensschilder samt Entzerren und beide Looks (KERS und F1 TV). Erfunden ist nur das
Rennen darauf — ein kleines Modell mit Tempoprofil aus der Kurvenkrümmung,
Windschatten-Überholen und einem Gummiband, das das Feld beisammenhält.

Die Strecken sind echte Konturen aus `static/tracks.json` des Overlays:

```bash
python3 tools/strecken.py --overlay /tmp/overlay   # schreibt assets/js/vcam-strecken.js
```

Welche Strecken, steht in `AUSWAHL` dort. Die Höhe kennt `tracks.json` nicht (das
Overlay lernt sie im Rennen) — `HOEHEN` setzt grobe Stützstellen, Kreuzungen wie
in Suzuka bekommen eine Brücke. Die Seite schreibt dazu, dass Rennen und Höhen
nachgestellt sind. Ändert sich im Overlay etwas an Netzen, Kameras oder Regie,
gehört es hier nachgezogen.

Eingebunden wird eine VirtualCam mit einem leeren Element:

```html
<div data-vcam data-strecke="7"></div>            <!-- optional: data-design="f1tv", data-kamera="heli", data-saat="7" -->
```

`site.js` holt `vcam-strecken.js` und `vcam.js` erst, wenn so ein Element in die Nähe
kommt; bis dahin steht ein leerer Rahmen. Bedienelemente stehen im umgebenden
`[data-vcam-buehne]` oder irgendwo mit `data-vcam-steuert="<id>"`:
`[data-vc-kamera]`, `[data-vc-design]`, `select[data-vc-strecke|ziel|spielkamera]`,
`canvas[data-vc-karte]` (Karte mit Sperrzone), `[data-vc-info="kamera|motiv"]`,
`[data-vc-lauf]`. Gerechnet wird nur, solange die VirtualCam sichtbar ist; bei
„weniger Bewegung“ steht sie, bis jemand auf Abspielen drückt. `?vcsaat=N` in der
Adresse macht das Rennen wiederholbar — praktisch für Aufnahmen.

## Zwei Sprachen

Deutsch liegt im Wurzelverzeichnis, Englisch unter `en/`. Beides sind echte
Dateien — kein Austausch per Skript, jede Sprache funktioniert also auch ohne
JavaScript und ist einzeln verlinkbar (`hreflang` steht in jedem Kopf).

Welche Sprache jemand sieht, entscheidet ein kleines Skript im `<head>`, noch
vor dem ersten Anstrich:

1. Eine früher getroffene Wahl (`localStorage`, Schlüssel `kers-sprache`) gilt.
2. Sonst die Sprache des Geräts: beginnt sie mit `de`, bleibt es Deutsch, alles
   andere bekommt Englisch.

Wer automatisch umgeleitet wurde, sieht einmal einen Hinweis mit dem Weg zurück;
das Kürzel oben rechts (`DE`/`EN`) wechselt jederzeit und merkt sich die Wahl.
Ohne JavaScript findet keine Umleitung statt — dann bleibt es bei der Adresse,
die aufgerufen wurde.

**Eine neue Seite braucht beide Sprachen.** `tools/seiten.py` bricht ab, wenn
eine Datei nur in einem der beiden Ordner liegt — sonst führte der Umschalter
dort ins Leere.

## Seiten bauen

```bash
python3 tools/seiten.py            # baut alle Seiten neu
python3 tools/seiten.py --pruefen  # meldet nur, ob etwas abweicht
```

Geändert wird immer in `seiten/` — die Dateien im Wurzelverzeichnis werden dabei
überschrieben. Im Rahmen stehen außer Titel, Inhalt und Texten `{{STAND}}` (die
Version aus `seiten/stand.json`, etwa für das Versions-Schild im Menü) und
`{{GRUPPE:a,b}}` (markiert eine Menügruppe, wenn eine ihrer Seiten offen ist). Das Cache-Kennzeichen `?v=N` steht als `VERSION` oben in
`tools/seiten.py`; nach einer Änderung an CSS oder JS dort hochzählen.

## Veröffentlichen

`.github/workflows/pages.yml` legt die Seite bei jedem Push auf `main` auf GitHub Pages —
zu erreichen unter <https://kersex.github.io/KERS_Subsystems-Website/>.

Damit das greift, muss unter **Settings → Pages → Source** einmalig *GitHub Actions*
ausgewählt sein; der Workflow kann das nicht selbst nachholen. Fehlt es, bricht der Lauf
mit *„Get Pages site failed: Not Found"* ab.

## Bausteinliste, Version und Größe

Das kommt aus dem Hauptprojekt, damit es nicht still veraltet:

* **Namen und Reihenfolge** der Bausteine aus `LAYOUT_TEILE` — seit 0.3.0 in
  `src/server/constants.cpp`, davor in `main.py` (das ab 0.3.0 nur noch als
  Vorlage im Stand von 0.2.6 liegen bleibt)
* **die Version** und **die Dateigröße** der EXE aus dem neuesten GitHub-Release —
  der Download-Knopf lädt genau dessen Anhängsel

`tools/bausteine.py` schreibt daraus die Karten zwischen den Marken
`<!-- BAUSTEINE:START -->` und `<!-- BAUSTEINE:ENDE -->` (offen und nach den
`GRUPPEN` im Skript sortiert; ein Baustein ohne Gruppe landet unter „Weitere“),
die knappe Übersicht auf der Startseite zwischen `<!-- UEBERSICHT:START -->` und
`<!-- UEBERSICHT:ENDE -->`, die englischen Namen aus `NAMEN`, die Felder
`data-gen="anzahl"`, `"anzahl-wort"`, `"version"` und `"groesse"` sowie
`seiten/stand.json` — in die Quellen unter `seiten/`, aus denen `tools/seiten.py`
danach die Seiten baut. Der Pages-Workflow holt das Overlay dafür im Stand des
neuesten Releases, nicht des Standardzweigs, und ruft beides bei jedem Deploy auf
und zusätzlich einmal täglich.

Zeigt der Tag eines Releases auf älteren Code als die Release-Version (bei 0.3.1
sitzt der Tag auf dem 0.3.0-Commit, die EXE kam von `main`), merkt der Workflow
das an `static/version.txt`: Steht am Tag eine andere Version, im Standardzweig
aber genau die des Releases, nimmt er den Standardzweig und schreibt eine Warnung
in den Lauf. Sauberer ist es, den Tag beim Veröffentlichen auf den Commit zu
setzen, aus dem die EXE gebaut ist.

Von Hand, in dieser Reihenfolge:

```bash
git clone --depth 1 https://github.com/KERSEX/KERS_Overlay /tmp/overlay
python3 tools/bausteine.py --overlay /tmp/overlay
python3 tools/seiten.py
```

Scheitert die Anfrage an GitHub, fällt das Skript für die Version auf
`static/version.txt` zurück, lässt die Größe stehen, wie sie ist, und sagt es auf
stderr. Die Größe rechnet es wie das Programm selbst und der Explorer
(1 MB = 1024 × 1024 Byte), damit auf der Seite dieselbe Zahl steht wie auf dem
Update-Knopf.

Die **Beschreibungen** stehen in `bausteine.json`, je Sprache und mit dem
Schlüssel aus `LAYOUT_TEILE`. Sie sind Prosa und können nicht aus dem Quelltext kommen — ein
neuer Baustein bekommt deshalb zunächst einen Platzhalter, und das Skript meldet
ihn auf stderr. Ein Schlüssel, den es im Overlay nicht mehr gibt, wird ebenfalls
gemeldet.

## Sprungleiste „Auf dieser Seite“

Steht in einer Inhaltsdatei die Marke `<!-- SEITENNAV -->`, baut `tools/seiten.py`
dort die Leiste aus allen Elementen mit `id` und `data-nav="Beschriftung"`, in der
Reihenfolge auf der Seite. Sie klebt unter der Kopfzeile; `site.js` markiert den
Abschnitt, in dem man gerade liest.

## Text für die nächste Version vorab

Was erst ab einer bestimmten Version stimmt, steht in einer Weiche — als ganze
Zeilen oder mitten im Satz, in Inhaltsdateien wie im Rahmen:

```html
<!-- AB 0.3.0 -->so ist es ab 0.3.0<!-- SONST -->so ist es bisher<!-- ENDE -->
```

Das Gegenstück ist `VOR`: Inhalt, der nur gilt, solange die Version noch
*nicht* draußen ist — eine Ankündigung, die mit dem Release von selbst
verschwindet:

```html
<!-- VOR 0.3.0 -->Bald: 0.3.0<!-- ENDE -->
```

Der `SONST`-Teil darf bei beiden fehlen; verschachteln geht nicht. `tools/seiten.py` stellt
jede Weiche nach der Version in `seiten/stand.json`. So kann der Text für die
nächste Version schon auf `main` liegen, ohne dass die Seite etwas verspricht,
was der Download noch nicht kann — mit dem Release springt sie beim nächsten
Tageslauf von selbst um, sofort über *Actions → Deploy to GitHub Pages → Run
workflow*. Eine **Vorabversion** (Pre-release) zählt dabei nicht: GitHub nennt
sie nicht „latest", also bleiben Seite und Download-Knopf auf dem letzten
richtigen Release.

Vorschau, als wäre die Version schon draußen (danach normal neu bauen):

```bash
python3 tools/seiten.py --stand 0.3.0
python3 tools/seiten.py
```

Ist eine Version draußen, meldet `tools/seiten.py` das bei jedem Lauf. Dann
räumt

```bash
python3 tools/seiten.py --aufraeumen
```

die entschiedenen Weichen aus den Quellen: Bei `AB` bleibt der erste Teil, bei
`VOR` der `SONST`-Teil, alles Übrige fliegt raus. Weichen für Versionen, die noch
nicht erschienen sind, bleiben stehen. Das fertige HTML ändert sich dabei nicht.

## Sonst noch pflegen

* **Leaks** — `seiten/{de,en}/leaks.html` zeigt, was gerade entsteht. Ein neuer
  Eintrag steht in einer `VOR`-Weiche auf die kommende Version, dann verschwindet
  er mit dem Release von selbst; ist die Seite leer, zeigt sie den Hinweis aus dem
  `SONST`-Teil. Einen roten Punkt am Menüeintrag gibt
  `<!-- VOR x.y.z --><span class="menu-neu"></span><!-- ENDE -->` in `seiten/rahmen.html`.

* **Eine neue Version** — oben auf `seiten/{de,en}/versionen.html` einen Block
  dazu, auf der Startseite die Zeitleiste unter `#neu` um einen Eintrag nach vorn
  schieben. Was „Neu“ heißt (Plakette im Kopf, Etiketten, `aktuell`), steht in
  `VOR`-Weichen auf die übernächste Version und verschwindet so von selbst.

* **Schnellstart** — die vier Schritte unter `#start`, Gegenstück zur README dort.
* **Farben** — `:root` in `site.css`, gespiegelt aus `static/css/core.css`.
* **Cache** — `VERSION` in `tools/seiten.py` hochzählen, sonst behalten Browser
  nach einem Update die alten CSS- und JS-Dateien.

## Rechtliches

Privates Projekt, kein offizielles Produkt von EA oder Codemasters.
Alle Marken gehören ihren jeweiligen Eigentümern.
