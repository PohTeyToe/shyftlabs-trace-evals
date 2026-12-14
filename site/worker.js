import { loadPyodide } from "./py/pyodide.mjs";

async function start() {
  const [py, bundle] = await Promise.all([
    loadPyodide({ indexURL: new URL("py/", self.location).href }),
    fetch("py/probe.zip").then(r => r.arrayBuffer())
  ]);
  py.unpackArchive(bundle, "zip");
  py.runPython("from lab import run_lab");
  const run = py.globals.get("run_lab");
  self.onmessage = ({data}) => {
    try {
      self.postMessage({id: data.id, ...JSON.parse(run(data.mode, data.text))});
    } catch {
      self.postMessage({id: data.id, error: "Could not read this result. Check the input and try again."});
    }
  };
  self.postMessage({ready: true});
}
start().catch(() => self.postMessage({failed: true}));
