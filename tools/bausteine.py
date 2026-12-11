#!/usr/bin/env python3
"""
Bausteinliste und Versionsangabe aus dem Hauptprojekt in die Seite schreiben.

Namen und Reihenfolge der Bausteine stehen in LAYOUT_TEILE des Overlays - seit
0.3.0 in `src/server/constants.cpp`, davor in `main.py`. Version und Dateigroesse
kommen aus dem neuesten GitHub-Release, weil der Download-Knopf genau dessen
Anhaengsel laedt. Die Version landet ausserdem in `seiten/stand.json`; danach
stellt tools/seiten.py die Weichen (<!-- AB x.y.z -->) fuer Text, der erst ab
einer bestimmten Version stimmt. Beides hier abzuschreiben
hiess, es bei jeder Aenderung nachzuziehen - und genau das ist zweimal
liegengeblieben. Die Beschreibungen bleiben Handarbeit (`bausteine.json`), denn
Prosa steht nirgends im Quellcode.

    python3 tools/bausteine.py --overlay ../KERS_Overlay

Geschrieben wird in die QUELLEN unter seiten/ - die fertigen HTML-Dateien baut
danach tools/seiten.py daraus. Ohne Fund bricht der Lauf ab, statt still eine
leere Liste auszuliefern.
"""

import argparse
import json
import os
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path

HIER = Path(__file__).resolve().parent.parent

# Genug Zahlwoerter fuer eine Bausteinliste; darueber steht die Ziffer.
ZAHLWORT = {
    "de": {10: "Zehn", 11: "Elf", 12: "Zwölf", 13: "Dreizehn", 14: "Vierzehn",
           15: "Fünfzehn", 16: "Sechzehn", 17: "Siebzehn", 18: "Achtzehn",
           19: "Neunzehn", 20: "Zwanzig"},
    "en": {10: "Ten", 11: "Eleven", 12: "Twelve", 13: "Thirteen", 14: "Fourteen",
           15: "Fifteen", 16: "Sixteen", 17: "Seventeen", 18: "Eighteen",
           19: "Nineteen", 20: "Twenty"},
}

# Steht fuer einen Baustein noch keine Beschreibung bereit, kommt dieser Text -
# sichtbar, aber nicht falsch.
PLATZHALTER = {
    "de": "Neu in dieser Version, die Beschreibung folgt.",
    "en": "New in this version, description to follow.",
}

# LAYOUT_TEILE beschriftet auf Deutsch. Fuer die englische Seite die Namen hier;
# was fehlt, behaelt den Namen aus dem Overlay.
NAMEN = {
    "en": {"trackmap": "Track map", "racemsg": "Race control banner",
           "flbanner": "Fastest lap banner", "lights": "Start lights",
           "battles": "Battle boxes", "hotlaps": "Hot lap boxes",
           "lowerthird": "Lower third", "danger": "Danger zone",
           "pitproj": "Pit projection", "pitcards": "Pit stop cards",
           "champ": "Standings"},
}

# Die Gruppen auf der Bausteine-Seite und in der Uebersicht auf der Startseite.
# Ein Baustein, der hier noch nicht steht, landet unter "Weitere" - so fehlt
# nach einem Release nie einer.
GRUPPEN = (
    ("ueberblick", {"de": "Überblick", "en": "Overview"}, ("tower", "trackmap", "champ")),
    ("rennen", {"de": "Rennen", "en": "Race"}, ("lights", "battles", "pitproj", "pitcards")),
    ("quali", {"de": "Qualifying", "en": "Qualifying"}, ("hotlaps", "danger", "bestsectors")),
    ("einblendungen", {"de": "Einblendungen", "en": "Cut-ins"}, ("racemsg", "flbanner", "lowerthird", "nameplate")),
    ("kamera", {"de": "Kamera", "en": "Camera"}, ("onboard", "virtualcam")),
)
WEITERE = ("weitere", {"de": "Weitere", "en": "More"})


# Wo LAYOUT_TEILE steht, in der Reihenfolge, in der gesucht wird. Die C++-Quelle
# zuerst: ab 0.3.0 bleibt main.py nur als Vorlage im Stand von 0.2.6 liegen und
# lernt neue Bausteine nicht mehr mit.
FUNDORTE = (
    ("src/server/constants.cpp",
     re.compile(r"^const LayoutTeil LAYOUT_TEILE\[\d*\]\s*=\s*\{(.*?)^\};", re.S | re.M),
     re.compile(r'\{\s*"([^"]+)"\s*,\s*"([^"]+)"\s*\}')),
    ("main.py",
     re.compile(r"^LAYOUT_TEILE = \[(.*?)^\]", re.S | re.M),
     re.compile(r'\(\s*"([^"]+)"\s*,\s*"([^"]+)"\s*\)')),
)


def lies_bausteine(overlay: Path) -> list[tuple[str, str]]:
    """LAYOUT_TEILE holen - Schluessel und Beschriftung, in Reihenfolge."""
    for pfad, block_muster, paar_muster in FUNDORTE:
        quelle = overlay / pfad
        if not quelle.is_file():
            continue
        block = block_muster.search(quelle.read_text(encoding="utf-8"))
        if not block:
            raise SystemExit(f"LAYOUT_TEILE nicht gefunden in {quelle}")
        paare = paar_muster.findall(block.group(1))
        if not paare:
            raise SystemExit(f"LAYOUT_TEILE ist leer in {quelle}")
        print(f"  Bausteine aus {pfad}")
        return paare
    raise SystemExit(f"Kein Overlay unter {overlay} - weder "
                     + " noch ".join(p for p, _, _ in FUNDORTE) + " gefunden")


def _tag_zu_version(tag: str) -> str | None:
    """Aus 'KERS_SubsystemsV0.2.6' die 0.2.6 holen."""
    treffer = re.search(r"(\d+\.\d+\.\d+)", tag or "")
    return treffer.group(1) if treffer else None


def _neuester_release(repo: str) -> dict | None:
    """Den neuesten Release holen (Tag, Anhaengsel); None, wenn das nicht geht."""
    ziel = f"https://api.github.com/repos/{repo}/releases/latest"
    bitte = urllib.request.Request(ziel, headers={
        "Accept": "application/vnd.github+json",
        "User-Agent": "KERS-Subsystems-Website",
    })
    # In GitHub Actions liegt ein Token bereit; ohne ihn greift das Limit fuer
    # anonyme Anfragen, was fuer einen Aufruf je Lauf reicht.
    token = os.environ.get("GITHUB_TOKEN")
    if token:
        bitte.add_header("Authorization", f"Bearer {token}")
    try:
        with urllib.request.urlopen(bitte, timeout=20) as antwort:
            return json.load(antwort)
    except (urllib.error.URLError, TimeoutError, ValueError, OSError) as fehler:
        print(f"  ⚠ Release nicht abrufbar ({fehler}) - Version aus version.txt, "
              f"Groesse bleibt, wie sie ist", file=sys.stderr)
        return None


def lies_version(overlay: Path, release: dict | None) -> str:
    """Die Version, die auch wirklich zum Download passt.

    Der Knopf auf der Seite laedt das Anhaengsel des NEUESTEN RELEASES. Die
    version.txt im Zweig main kann davon abweichen, sobald an der naechsten
    Version gearbeitet wird - dann stuende auf der Seite eine Version, die es
    zum Herunterladen noch gar nicht gibt. Deshalb zaehlt der Release; die
    version.txt bleibt nur der Rueckfall, wenn die Anfrage scheitert.
    """
    tag = (release or {}).get("tag_name")
    if tag:
        version = _tag_zu_version(tag)
        if version:
            return version
        print(f"  ⚠ Aus dem Tag '{tag}' war keine Version zu lesen", file=sys.stderr)
    return (overlay / "static" / "version.txt").read_text(encoding="utf-8").strip()


# So heisst die Datei im Release - der Download-Knopf und der Updater im
# Programm suchen genau diesen Namen.
ANHAENGSEL = "KERS_Subsystems.exe"


def lies_groesse(release: dict | None) -> str | None:
    """Groesse der EXE im neuesten Release in MB, oder None.

    Gerechnet wie im Programm selbst und im Explorer: 1 MB = 1024 x 1024 Byte.
    So steht auf der Seite dieselbe Zahl wie auf dem Update-Knopf.
    """
    for anhang in (release or {}).get("assets", []):
        if anhang.get("name") == ANHAENGSEL and anhang.get("size"):
            return str(round(anhang["size"] / (1024 * 1024)))
    if release:
        print(f"  ⚠ {ANHAENGSEL} fehlt im Release - Groesse bleibt, wie sie ist",
              file=sys.stderr)
    return None


def gruppieren(teile) -> list[tuple[str, dict, list[tuple[str, str]]]]:
    """Die Bausteine nach GRUPPEN ordnen, in der Reihenfolge von LAYOUT_TEILE."""
    bekannt = {s for _, _, liste in GRUPPEN for s in liste}
    gruppen = []
    for kennung, titel, liste in GRUPPEN:
        drin = [(s, n) for s, n in teile if s in liste]
        if drin:
            gruppen.append((kennung, titel, drin))
    rest = [(s, n) for s, n in teile if s not in bekannt]
    if rest:
        gruppen.append((WEITERE[0], WEITERE[1], rest))
    return gruppen


def baue_karten(teile, texte, sprache) -> tuple[str, str, list[str]]:
    """Die Bausteine als HTML: offen und gruppiert fuer die Bausteine-Seite, als
    knappe Liste fuer die Startseite. Dazu die Schluessel ohne Beschreibung."""
    seite, kurz, fehlen = [], [], []
    namen = NAMEN.get(sprache, {})
    for kennung, titel, drin in gruppieren(teile):
        karten = []
        for schluessel, name in drin:
            name = namen.get(schluessel, name)
            text = texte.get(schluessel)
            if not text:
                fehlen.append(schluessel)
                text = PLATZHALTER[sprache]
            karten.append(
                f'          <article class="baustein" id="b-{schluessel}">\n'
                f'            <h3>{name}</h3>\n'
                f'            <p>{text}</p>\n'
                '          </article>')
        seite.append(
            f'      <div class="bs-gruppe" id="g-{kennung}" data-nav="{titel[sprache]}">\n'
            f'        <h2 class="bs-titel">{titel[sprache]} <span>{len(drin)}</span></h2>\n'
            '        <div class="bs-raster">\n' + "\n".join(karten) + '\n'
            '        </div>\n'
            '      </div>')
        eintraege = "\n".join(
            f'          <li><a href="bausteine.html#b-{schluessel}">{namen.get(schluessel, name)}</a></li>'
            for schluessel, name in drin)
        kurz.append(
            '      <div class="ub-gruppe">\n'
            f'        <h3>{titel[sprache]}</h3>\n'
            f'        <ul>\n{eintraege}\n        </ul>\n'
            '      </div>')
    return "\n".join(seite), "\n".join(kurz), fehlen


def ersetze_zwischen(seite: str, marke: str, neu: str) -> str:
    start, ende = f"<!-- {marke}:START -->", f"<!-- {marke}:ENDE -->"
    muster = re.compile(re.escape(start) + r".*?" + re.escape(ende), re.S)
    if not muster.search(seite):
        raise SystemExit(f"Marke {marke} fehlt")
    return muster.sub(f"{start}\n{neu}\n      {ende}", seite)


def ersetze_feld(seite: str, feld: str, wert: str) -> str:
    muster = re.compile(r'(<span data-gen="' + re.escape(feld) + r'">)(.*?)(</span>)', re.S)
    if not muster.search(seite):
        raise SystemExit(f"Feld data-gen=\"{feld}\" fehlt in index.html")
    return muster.sub(lambda m: m.group(1) + wert + m.group(3), seite)


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--overlay", required=True, type=Path,
                   help="Pfad zum ausgecheckten KERS_Overlay")
    p.add_argument("--pruefen", action="store_true",
                   help="nur melden, ob die Seite aktuell waere, nichts schreiben")
    p.add_argument("--repo", default="KERSEX/KERS_Overlay",
                   help="woher der neueste Release kommt")
    a = p.parse_args()

    teile = lies_bausteine(a.overlay)
    release = _neuester_release(a.repo)
    version = lies_version(a.overlay, release)
    groesse = lies_groesse(release)
    alle_texte = json.loads((HIER / "bausteine.json").read_text(encoding="utf-8"))
    anzahl = len(teile)

    # Die Marken und Felder liegen ueber mehrere Quelldateien verteilt: die Liste
    # in bausteine.html, die knappe Uebersicht und die Anzahl auf der Startseite,
    # die Version im Download-Abschnitt. Jede Sprache hat ihren eigenen Ordner unter seiten/.
    geaendert = []
    for sprache in sorted(d.name for d in (HIER / "seiten").iterdir() if d.is_dir()):
        texte = alle_texte.get(sprache)
        if texte is None:
            print(f"  ⚠ bausteine.json kennt die Sprache '{sprache}' nicht", file=sys.stderr)
            continue

        karten, uebersicht, fehlen = baue_karten(teile, texte, sprache)
        wort = ZAHLWORT[sprache].get(anzahl, str(anzahl))

        for k in fehlen:
            print(f"  ⚠ [{sprache}] keine Beschreibung fuer '{k}' - bitte in "
                  f"bausteine.json ergaenzen", file=sys.stderr)
        for k in sorted(set(texte) - {s for s, _ in teile}):
            print(f"  ⚠ [{sprache}] '{k}' steht in bausteine.json, aber nicht mehr "
                  f"in LAYOUT_TEILE", file=sys.stderr)

        for quelle in sorted((HIER / "seiten" / sprache).glob("*.html")):
            alt = quelle.read_text(encoding="utf-8")
            neu = alt
            if "<!-- BAUSTEINE:START -->" in neu:
                neu = ersetze_zwischen(neu, "BAUSTEINE", karten)
            if "<!-- UEBERSICHT:START -->" in neu:
                neu = ersetze_zwischen(neu, "UEBERSICHT", uebersicht)
            felder = [("anzahl", str(anzahl)), ("anzahl-wort", wort), ("version", version)]
            if groesse:
                felder.append(("groesse", groesse))
            for feld, wert in felder:
                if f'data-gen="{feld}"' in neu:
                    neu = ersetze_feld(neu, feld, wert)
            if neu != alt:
                geaendert.append(f"{sprache}/{quelle.name}")
                if not a.pruefen:
                    quelle.write_text(neu, encoding="utf-8")

    mb = f", EXE {groesse} MB" if groesse else ""

    # Der Stand fuer die Weichen in tools/seiten.py.
    stand_datei = HIER / "seiten" / "stand.json"
    stand_neu = json.dumps({"version": version}, indent=2) + "\n"
    stand_alt = stand_datei.read_text(encoding="utf-8") if stand_datei.is_file() else ""
    if stand_neu != stand_alt:
        geaendert.append("stand.json")
        if not a.pruefen:
            stand_datei.write_text(stand_neu, encoding="utf-8")

    if not geaendert:
        print(f"Quellen sind aktuell: {anzahl} Bausteine, Version {version}{mb}")
        return 0
    if a.pruefen:
        print(f"Zu aendern waere: {', '.join(geaendert)} ({anzahl} Bausteine, Version {version}{mb})")
        return 1
    print(f"Aktualisiert: {', '.join(geaendert)} ({anzahl} Bausteine, Version {version}{mb})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
