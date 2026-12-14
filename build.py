"""Build a static, self-contained replay after checking the saved evidence."""
import codecs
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
if DIST.exists():
    shutil.rmtree(DIST)
shutil.copytree("site", DIST, dirs_exist_ok=True)
page = DIST / "index.html"
markup = page.read_text()
for name in ("mill", "balance"):
    markup = markup.replace(f"<!-- {name} -->", Path(f"art/{name}.svg").read_text())
page.write_text(markup)
# Publish the exact trace object. The outer harness metadata stays in the repository.
for run in data["runs"]:
    path = Path(run["source"])
    (DIST / path.parent).mkdir(parents=True, exist_ok=True)
    (DIST / path).write_text(json.dumps(json.loads(path.read_text())["trace"], indent=2))
for path in ["evidence/probe.json", "evidence/stock.json", "evidence/patched.json",
             "evidence/outcome-before.txt", "evidence/outcome-after.txt",
             "evidence/gemini-before.txt", "evidence/gemini-after.txt",
             "upstream-fix/tool-outcome.patch", "upstream-fix/gemini-thought-signature.patch",
             "harness/gemini_fix.py", "harness/run.py", "runtime/SHA256SUMS",
             "evals/checks.py", "evals/cases.json", "evals/close.py", "evals/score.py",
             "evals/report.py"]:
    (DIST / path).parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(path, DIST / path)
# Vercel omits a root README.md. Plain text also needs a UTF-8 marker on servers without a charset.
(DIST / "runner-commands.txt").write_bytes(codecs.BOM_UTF8 + Path("README.md").read_bytes())
for name, body in [("data", data), ("report", summary)]:
    (DIST / f"{name}.json").write_text(json.dumps(body, separators=(",", ":")))

# Keep the replay usable while the local Python interpreter warms up.
for font in ["inter", "bricolage-grotesque", "jetbrains-mono"]:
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
