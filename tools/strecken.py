#!/usr/bin/env python3
"""
Streckenkonturen fuer die VirtualCam im Browser aus dem Hauptprojekt holen.

Die VirtualCam auf der Seite (assets/js/vcam.js) zeichnet dieselben Strecken wie
die im Overlay: die Mittellinien aus `static/tracks.json`, in Weltkoordinaten des
Spiels gelernt. Dieses Skript nimmt daraus ein paar Strecken, beginnt sie an der
Ziellinie (kleinster Rundenanteil) und schreibt sie kompakt nach
`assets/js/vcam-strecken.js` - Dezimeter als ganze Zahlen, jeder Punkt als
Abstand zum vorigen.

Die Hoehe steht nicht in tracks.json - das Overlay lernt sie im Rennen aus dem
Motion-Paket. Hier kommt sie deshalb aus groben Stuetzstellen (HOEHEN unten),
die Seite schreibt dazu, dass sie nachgestellt ist.

    python3 tools/strecken.py --overlay ../KERS_Overlay
"""

import argparse
import json
from pathlib import Path

HIER = Path(__file__).resolve().parent.parent
ZIEL = HIER / "assets" / "js" / "vcam-strecken.js"

# Welche Strecken (Track-ID des Spiels) und in welcher Reihenfolge. Die erste
# ist die Vorgabe.
AUSWAHL = (7, 17, 5, 13)

# Grobe Hoehen in Metern ueber dem Rundenanteil 0..1 - nachgestellt, nicht
# gemessen. Silverstone ist fast flach, der Red Bull Ring steigt bis Kurve 3 und
# faellt dann ab, Monaco klettert vom Hafen zum Casino und kommt am Portier
# wieder unten an. Suzuka hat die Bruecke - die rechnet vcam.js selbst aus der
# Kreuzung der Kontur.
HOEHEN = {
    7: [(0.0, 0), (0.2, 2), (0.45, -1), (0.7, 3), (0.9, 1)],
    17: [(0.0, 0), (0.07, 9), (0.17, 26), (0.24, 31), (0.42, 12), (0.6, 2), (0.78, -6), (0.9, -3)],
    5: [(0.0, 0), (0.06, 3), (0.14, 22), (0.22, 38), (0.3, 30), (0.38, 14), (0.47, 2), (0.6, 0), (0.8, 1)],
    13: [(0.0, 0), (0.06, -4), (0.16, 6), (0.27, 10), (0.4, 4), (0.5, -2), (0.62, 2), (0.75, 8), (0.88, 6)],
}


def lade(overlay: Path) -> dict:
    quelle = overlay / "static" / "tracks.json"
    if not quelle.is_file():
        raise SystemExit(f"Keine Strecken unter {quelle}")
    return json.loads(quelle.read_text(encoding="utf-8"))


def kompakt(eintrag: dict) -> list[int]:
    """Punkte ab der Ziellinie, in Dezimetern, jeder als Abstand zum vorigen."""
    pts = eintrag["pts"]
    start = min(range(len(pts)), key=lambda i: pts[i][2])
    reihe = pts[start:] + pts[:start]
    raus, vorher = [], (0, 0)
    for x, z, *_ in reihe:
        jetzt = (round(x * 10), round(z * 10))
        raus += [jetzt[0] - vorher[0], jetzt[1] - vorher[1]]
        vorher = jetzt
    return raus


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--overlay", required=True, type=Path, help="Pfad zum ausgecheckten KERS_Overlay")
    a = p.parse_args()

    alle = lade(a.overlay)
    strecken = []
    for tid in AUSWAHL:
        eintrag = alle.get(str(tid))
        if not eintrag:
            raise SystemExit(f"Strecke {tid} fehlt in tracks.json")
        strecken.append({
            "id": tid,
            "name": eintrag["name"],
            "laenge": eintrag["len"],
            "hoehe": HOEHEN.get(tid, [(0.0, 0)]),
            "pts": kompakt(eintrag),
        })

    zeilen = ",\n".join("  " + json.dumps(s, ensure_ascii=False, separators=(",", ":")) for s in strecken)
    text = ("// Erzeugt von tools/strecken.py aus static/tracks.json des Overlays - nicht von Hand aendern.\n"
            "// pts: Dezimeter, (x, z) je Punkt als Abstand zum vorigen, ab der Ziellinie in Fahrtrichtung.\n"
            "window.KERS_STRECKEN = [\n" + zeilen + "\n];\n")
    ZIEL.write_text(text, encoding="utf-8")
    print(f"{len(strecken)} Strecken nach {ZIEL.relative_to(HIER)} ({len(text) // 1024} KB): "
          + ", ".join(s["name"] for s in strecken))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
