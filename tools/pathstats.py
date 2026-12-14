"""Résumé d'une trajectoire de test (-ShotPath) à partir du journal du jeu.

Usage : python tools/pathstats.py <SingaporeRTX.log> [étiquette]
Lit les lignes « Trajet t=... » : temps d'image, pire image, à-coups (> 50 ms), progression
minimale des tuiles par seconde. Les images qui suivent une capture d'écran sont déjà exclues
par le jeu.
"""
import re
import sys

LINE = re.compile(r"Trajet t=\s*(\d+) s : .*tuiles min\s+([\d.]+) %, image\s+([\d.]+) ms \(pire\s+(\d+)\), GPU\s+([\d.]+) ms, à-coups (\d+)(?:, jeu\s+([\d.]+) ms, rendu\s+([\d.]+) ms)?")


def main():
    path = sys.argv[1]
    label = sys.argv[2] if len(sys.argv) > 2 else ""
    rows = []
    with open(path, encoding="utf-8", errors="replace") as f:
        for line in f:
            m = LINE.search(line)
            if m:
                rows.append(tuple(float(x) if x else 0.0 for x in m.groups()))
    if not rows:
        sys.exit("aucune ligne « Trajet » dans le journal")
    prog = [r[1] for r in rows]
    frame = [r[2] for r in rows]
    worst = sorted(r[3] for r in rows)
    gpu = [r[4] for r in rows]
    hitches = sum(r[5] for r in rows)
    below50 = sum(1 for p in prog if p < 50)
    game = sum(r[6] for r in rows) / len(rows)
    render = sum(r[7] for r in rows) / len(rows)
    print(f"{label:>18} : {len(rows)} s, image {sum(frame)/len(frame):.1f} ms (GPU {sum(gpu)/len(gpu):.1f}, jeu {game:.1f}, rendu {render:.1f}), "
          f"pire {worst[-1]:.0f} ms, médiane des pires {worst[len(worst)//2]:.0f} ms, à-coups {hitches:.0f}, "
          f"tuiles min moyenne {sum(prog)/len(prog):.0f} %, secondes sous 50 % : {below50}")


if __name__ == "__main__":
    main()
