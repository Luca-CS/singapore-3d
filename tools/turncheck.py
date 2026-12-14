"""Test du demi-tour : compare la capture d'avant (<nom>.png) à la rafale d'après (<nom>_NN.png).

Un écart élevé sur la première image du retour, qui décroît ensuite, veut dire que les tuiles
hors champ ont été jetées puis rechargées (SPEC : docs/BUGS.md, groupe A).
Usage : python tools/turncheck.py <dossier> <nom>
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image


def load(path):
    img = np.asarray(Image.open(path).convert("RGB"), dtype=np.float32) / 255.0
    lum = img @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    lum[:130, :460] = 0  # panneau d'état
    lum[-360:, -320:] = 0  # minicarte
    lum[-60:, :] = 0  # crédits
    return lum


def main():
    folder, name = Path(sys.argv[1]), sys.argv[2]
    ref = load(folder / f"{name}.png")
    frames = sorted(folder.glob(f"{name}_[0-9][0-9].png"))
    if not frames:
        sys.exit("aucune image de rafale")
    # L'exposition automatique se réadapte après le demi-tour (ciel dans le champ) : on ramène
    # chaque image à la luminosité moyenne de la référence, pour ne mesurer que la géométrie.
    def norm(img):
        m = img[img > 0].mean()
        return img * (ref[ref > 0].mean() / max(m, 1e-4))
    diffs = [float(np.abs(norm(load(f)) - ref).mean()) for f in frames]
    changed = [float((np.abs(norm(load(f)) - ref) > 0.08).mean() * 100) for f in frames[:1]]
    print(f"demi-tour : écart au retour {diffs[0]:.4f} (pixels changés {changed[0]:.1f} %), "
          f"après {len(frames)} images {diffs[-1]:.4f}")


if __name__ == "__main__":
    main()
