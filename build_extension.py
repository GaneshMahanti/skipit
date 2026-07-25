import os
import shutil
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parent
DIST = ROOT / "dist"
OUT = DIST / "skipit"

# Avoid generating `__pycache__` inside the extension source folder.
sys.dont_write_bytecode = True


ALLOW_ROOT_FILES = {
    "manifest.json",
    "content.js",
    "injected.js",
    "background.js",
    "brain.py",
    "popup.html",
    "popup.js",
    "py_worker.js",
    "pyscript-2026.3.1.zip",
}


def should_exclude_path(p: Path) -> bool:
    name = p.name
    if name == "_locales":
        return False
    if name.startswith("_"):
        return True
    if name == ".DS_Store":
        return True
    return False


def clean_out_dir() -> None:
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir(parents=True, exist_ok=True)


def copy_tree(src: Path, dst: Path) -> None:
    for root, dirs, files in os.walk(src):
        root_p = Path(root)
        # mutate dirs in-place to prune walk
        dirs[:] = [d for d in dirs if not should_exclude_path(root_p / d)]

        rel = root_p.relative_to(src)
        target_dir = dst / rel
        target_dir.mkdir(parents=True, exist_ok=True)

        for f in files:
            fp = root_p / f
            if should_exclude_path(fp):
                continue
            shutil.copy2(fp, target_dir / f)


def main() -> None:
    clean_out_dir()

    # Copy root-level allowlisted files
    for name in sorted(ALLOW_ROOT_FILES):
        src = ROOT / name
        if src.exists() and src.is_file():
            shutil.copy2(src, OUT / name)

    # Copy vendor runtime
    vendor = ROOT / "vendor"
    if vendor.exists() and vendor.is_dir():
        copy_tree(vendor, OUT / "vendor")

    print(f"Built extension folder: {OUT}")
    print("Load this folder in chrome://extensions (Developer mode).")


if __name__ == "__main__":
    main()

