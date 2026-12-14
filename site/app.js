import {signal} from "./signal.js";
import {explorer, notes} from "./explorer.js";

const $ = s => document.querySelector(s);
const text = (s, t) => { $(s).textContent = t; };
const icon = (s, name) => $(s + ' use').setAttribute('href', '#' + name);
const size = n => String(n).padStart(2, "0");

async function load(url) {
  const response = await fetch(url);
  if (!response.ok) throw Error("Could not fetch " + url);
  return response.json();
}

function replay(r) {
  let calls = r.failures;
  const art = signal($('canvas'), calls.length);
  let patch = false, index = 0;
  text('#count', calls.length);
  text('#scope', 'Recorded · ' + r.normal + ' with tools enabled, ' + r.stripped + ' with tools removed.');

  const button = $('#patch');
  function update() {
    const call = calls[index];
    const version = patch ? 'patched' : 'stock';
    const detected = calls.filter(c => c[version].status === 'error').length;
    text('#missed', calls.length);
    button.setAttribute('aria-checked', patch);
    $('.deck').classList.toggle('on', patch);
    icon('.right', detected ? 'x' : 'tick');
    text('#detected', detected);
    text('#metric', patch ? 'Errors caught' : 'Trace errors');
    text('#position', size(index + 1) + ' / ' + size(calls.length));
    text('#call', call.tool);
    text('#message', call.signal);
    text('#status', 'status: ' + call[version].status);
    $('.show-run').href = '#run=' + call.hash + '/' + call.step;
    art.update(patch, index, calls.length);
  }
  function motion() {
    icon('.motion', art.paused ? 'play' : 'pause');
    $('.motion').ariaLabel = art.paused ? 'Play animation' : 'Pause animation';
  }
  $('#subset').onchange = e => {
    const group = e.target.value;
    calls = r.failures.filter(c => group === 'all' || c.stripped === (group === 'stripped'));
    index = 0;
    update();
  };
  button.onclick = () => { patch = !patch; update(); };
  $('.motion').onclick = () => { art.toggle(); motion(); };
  $('.next').onclick = () => { index = (index + 1) % calls.length; update(); };
  $('.back').onclick = () => { index = (index + calls.length - 1) % calls.length; update(); };
  motion();
  update();
}

function lab(report, archive) {
  const editor = $('#editor'), result = $('#result');
  let mode = 'output', ready = false, revision = 0, timer, expand = false, download;
  const samples = {output: report.probe.messages[0].content};
  const inputs = {output: samples.output, trace: ''};
  const worker = new Worker('worker.js', {type: 'module'});

  function alert(message) {
    if (download) URL.revokeObjectURL(download);
    result.replaceChildren();
    const p = document.createElement('p');
    p.textContent = message;
    result.append(p);
  }
  function request() {
    clearTimeout(timer);
    const id = ++revision;
    if (!editor.value.trim()) return alert(mode === 'trace' ? 'Paste a trace or load a recorded run.' : 'Type a tool response to record a new step.');
    if (editor.value.length > 2000000) return alert('Use a trace under two million characters.');
    if (!ready) return alert('Loading Continuum in your browser…');
    alert('Reading result…');
    worker.postMessage({mode, text: editor.value, id});
  }
  function output({calls, step}) {
    const list = document.createElement('div');
    list.className = 'findings';
    const flagged = calls.filter(c => c.flag && c.status === 'ok');
    const heading = document.createElement('h3');
    heading.textContent = step ? 'DecisionStep' : flagged.length + ' suspect / ' + calls.length + ' calls';
    if (!step) calls.sort((a, b) => Number(b.flag && b.status === 'ok') - Number(a.flag && a.status === 'ok'));
    list.append(heading);
    for (const c of calls) {
      const row = document.createElement('div');
      row.className = 'outcome';
      const field = (name, value, variant = '') => {
        const p = document.createElement('p'), code = document.createElement('code');
        code.className = variant;
        code.textContent = value;
        p.append(name, code);
        row.append(p);
      };
      if (!step) field(c.step, c.tool || 'Unknown tool');
      field('Trace status', c.status, c.status === 'ok' ? 'pass' : 'fail');
      field('Output audit', c.signal, c.flag ? 'fail' : c.signal === 'Data' ? 'pass' : '');
      list.append(row);
    }
    const foot = document.createElement('small');
    foot.textContent = 'Heuristic only. A tool can return misleading text.';
    result.replaceChildren(list, foot);
    if (!step) {
      const link = document.createElement('a');
      link.href = download = URL.createObjectURL(new Blob([JSON.stringify(calls, null, 2)], {type: 'application/json'}));
      link.download = 'trace-audit.json';
      link.textContent = 'Download audit ↓';
      result.append(link);
    } else {
      const raw = document.createElement('details');
      const summary = document.createElement('summary');
      const block = document.createElement('pre');
      summary.textContent = 'Raw Python result';
      block.textContent = JSON.stringify(step, null, 2);
      raw.open = expand;
      expand = false;
      raw.append(summary, block);
      result.append(raw);
    }
  }
  function failed() {
    text('#engine', 'Python unavailable');
    alert('Python could not load. Reload the page to try again.');
    $('#run').disabled = true;
  }
  worker.onerror = failed;
  worker.onmessage = ({data}) => {
    if (data.failed) return failed();
    if (data.ready) {
      ready = true;
      text('#engine', 'Python · runs locally');
      $('#engine').classList.add('ready');
      request();
    } else if (revision === data.id) {
      if (data.error) alert(data.error);
      else output(data);
    }
  };
  $('#run').onclick = () => {
    expand = mode === 'output';
    request();
    if (innerWidth <= 850) result.scrollIntoView({block:'nearest'});
  };
  editor.oninput = () => {
    expand = Boolean(result.querySelector('details[open]'));
    revision++;
    inputs[mode] = editor.value;
    clearTimeout(timer);
    timer = setTimeout(request, 220);
  };
  $('#example').onclick = async () => {
    const current = revision;
    if (mode === 'trace' && !samples.trace) {
      const data = await archive;
      const run = data.runs.find(r => r.config + '/' + r.case + '/' + r.repeat === report.failures[0].hash);
      samples.trace = JSON.stringify((await load(run.source)).trace, null, 2);
    }
    if (current !== revision) return;
    inputs[mode] = editor.value = samples[mode];
    request();
  };
  function select(button) {
    document.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', b === button));
    expand = false;
    mode = button.dataset.mode;
    $('#choose').hidden = mode !== 'trace';
    editor.value = inputs[mode];
    editor.setAttribute('aria-label', button.textContent);
    editor.placeholder = mode === 'trace' ? 'Paste DecisionTrace JSON or a harness run…' : 'Type any tool result…';
    text('#hint', mode === 'trace' ? 'Local only · no upload' : 'Mock call · real Continuum recorder');
    request();
  }
  document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => select(b));
  async function readFile(file) {
    if (!file) return;
    select($('[data-mode=trace]'));
    clearTimeout(timer);
    const current = ++revision;
    if (file.size > 2000000) return alert('Use a trace file under 2 MB.');
    try {
      const text = await file.text();
      if (current !== revision) return;
      inputs.trace = editor.value = text;
      request();
    } catch { alert('Could not read this file. Paste its JSON instead.'); }
  }
  $('#file').onchange = e => { readFile(e.target.files[0]); e.target.value = ''; };
  $('#choose').onclick = () => $('#file').click();
  editor.ondragover = e => e.preventDefault();
  editor.ondrop = e => {
    if (!e.dataTransfer.files.length) return;
    e.preventDefault();
    readFile(e.dataTransfer.files[0]);
  };
  select($('[data-mode]'));
}

try {
  const report = await load('report.json');
  replay(report);
  const archive = load('data.json');
  lab(report, archive);
  notes(report);
  explorer(await archive, report);
} catch (error) {
  text('#scope', 'The recording could not load. Reload to try again.');
  console.error(error);
}
