"""Build a static, self-contained replay after checking the saved evidence."""
import json
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

from evals.report import report
from evals.close import close_examples
from evals.score import datasets

DIST = Path("dist")
subprocess.run([sys.executable, "-B", "-m", "unittest", "discover", "-s", "tests"], check=True)
data = datasets()
summary = report(data)
summary["close"] = close_examples(data)
shutil.copytree("site", DIST, dirs_exist_ok=True)
page = DIST / "index.html"
page.write_text(page.read_text().replace("<!-- office -->", Path("art/desk.svg").read_text()))
shutil.copytree("runs", DIST / "runs", dirs_exist_ok=True)
shutil.copytree("evidence", DIST / "evidence", dirs_exist_ok=True)
for name, body in [("data", data), ("report", summary)]:
    (DIST / f"{name}.json").write_text(json.dumps(body, separators=(",", ":")))

# Keep the replay usable while the local Python interpreter warms up.
for font in ["inter", "inter-tight", "caveat", "jetbrains-mono"]:
    source = Path("node_modules/@fontsource-variable") / font
    shutil.copyfile(source / f"files/{font}-latin-wght-normal.woff2", DIST / f"{font}.woff2")
    shutil.copyfile(source / "LICENSE", DIST / f"{font}-license.txt")

py = DIST / "py"
py.mkdir(exist_ok=True)
for file in ["pyodide.mjs", "pyodide.asm.js", "pyodide.asm.wasm", "pyodide-lock.json", "python_stdlib.zip"]:
    shutil.copyfile(Path("node_modules/pyodide") / file, py / file)
with zipfile.ZipFile(py / "probe.zip", "w", zipfile.ZIP_DEFLATED) as bundle:
    for file in sorted(Path("runtime").rglob("*.py")):
        bundle.write(file, file.relative_to("runtime"))
for name in ["LICENSE", "NOTICE"]:
    shutil.copyfile(Path("runtime/continuum") / name, py / f"{name}.txt")
print(f'Built {len(data["runs"])} runs, {summary["calls"]} calls, {len(summary["failures"])} missed errors')
