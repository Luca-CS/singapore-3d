"""Mesure du scintillement d'une rafale de captures (tools/shot.ps1 -Seq N, caméra fixe).

Caméra immobile : tout changement d'un pixel d'une image à l'autre est un artefact temporel
(clignotement, grouillement, instabilité de l'anticrénelage). Le script affiche :
  - l'écart moyen entre images successives (luminance 0..1) ;
  - la part des pixels qui clignotent (écart > seuil entre deux images) ;
et écrit <nom>_flicker.png : carte de chaleur des pixels instables sur la première image.

Usage : python tools/flicker.py <dossier Screenshots> <nom> [seuil=0.06]
"""
import glob
import os
import sys

import numpy as np
from PIL import Image


def luminance(path):
    a = np.asarray(Image.open(path).convert("RGB"), dtype=np.float32) / 255.0
    return a, a @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)


def main():
    folder, name = sys.argv[1], sys.argv[2]
    threshold = float(sys.argv[3]) if len(sys.argv) > 3 else 0.06
    files = sorted(glob.glob(os.path.join(folder, name + "_[0-9][0-9].png")))
    if len(files) < 3:
        sys.exit("rafale introuvable : %s_NN.png" % name)
    frames = [luminance(f) for f in files]
    rgb0 = frames[0][0]
    lum = np.stack([f[1] for f in frames])
    h = lum.shape[1]
    # On ignore le HUD : bandeau du haut, minicarte et crédits (bas de l'image).
    mask = np.ones(lum.shape[1:], dtype=bool)
    mask[: int(h * 0.12), : int(lum.shape[2] * 0.25)] = False
    mask[int(h * 0.93):, :] = False
    mask[int(h * 0.66):, int(lum.shape[2] * 0.83):] = False

    diffs = np.abs(np.diff(lum, axis=0))                     # écarts entre images successives
    flicker_count = (diffs > threshold).sum(axis=0)          # nombre d'inversions par pixel
    unstable = (flicker_count >= max(2, len(files) // 4)) & mask
    mean_diff = diffs[:, mask].mean()
    print("%d images, écart moyen %.4f, pixels qui clignotent %.3f %% (seuil %.2f)"
          % (len(files), mean_diff, 100.0 * unstable.sum() / mask.sum(), threshold))

    heat = (rgb0 * 0.35).copy()
    heat[unstable] = [1.0, 0.1, 0.1]
    Image.fromarray((heat * 255).astype(np.uint8)).save(os.path.join(folder, name + "_flicker.png"))


if __name__ == "__main__":
    main()
