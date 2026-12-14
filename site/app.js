import {finance, policy} from "./finance.js";
import {explorer, notes} from "./explorer.js";

const $ = s => document.querySelector(s);
const text = (s, t) => { $(s).textContent = t; };
const size = n => String(n).padStart(2, "0");

async function load(url) {
  const response = await fetch(url);
  if (!response.ok) throw Error("Could not fetch " + url);
  return response.json();
}

function motion() {
  const button = $('#motion');
  // Pause the conveyor off screen. Start each one-shot reveal on arrival.
  const arrivals = new IntersectionObserver(entries => {
    for (const {target,isIntersecting} of entries) {
      if (target.matches('.visual')) target.classList.toggle('away', !isIntersecting);
      else if (isIntersecting) {
        target.classList.add('arrived');
        arrivals.unobserve(target);
      }
    }
  });
  document.querySelectorAll('.visual,.sorter,.printer,#folders,.walk,#policy').forEach(el => arrivals.observe(el));
  button.onclick = () => {
    const paused = document.documentElement.classList.toggle('paused');
    $('#again').disabled = paused;
    button.title = paused ? 'Resume motion' : 'Pause motion';
    button.setAttribute('aria-label', button.title);
    button.querySelector('use').setAttribute('href', paused ? '#play' : '#pause');
  };
}

function replay(r) {
  let calls = r.failures;
  let patch = false, index = 0;
  text('#stripped-total', r.stripped);
  text('#normal-total', r.normal);
  const button = $('#patch');
  const tray = $('#tickets');
  function choose(n) {
    index = (n + calls.length) % calls.length;
    const call = calls[index];
    tray.querySelectorAll('button').forEach((btn,i) => btn.setAttribute('aria-pressed', i === index));
    text('#position', size(index + 1) + ' / ' + size(calls.length));
    text('#call', call.mode + ' · ' + call.step);
    text('#outcome', call.stripped ? 'Tools removed for this test' : 'Retry succeeded · Gap flagged');
    $('.show-run').href = '#run=' + call.hash + '/' + call.step;
  }
  function update() {
    const detected = c => c[patch ? 'patched' : 'stock'].status === 'error';
    const count = calls.filter(detected).length;
    text('#missed', calls.length);
    $('.gauge').style.setProperty('--angle', (count / calls.length * 158 - 79) + 'deg');
    button.setAttribute('aria-checked', patch);
    text('#patch-action', patch ? 'Remove patch' : 'Apply patch');
    $('.sorter').classList.toggle('on', patch);
    text('#detected', count);
    text('#status', patch ? 'flagged with the patch' : 'flagged by Continuum');
    tray.innerHTML = calls.map((c, i) =>
      `<button style="--delay:${i * 10}ms" aria-label="Call ${i+1}, ${c.mode}, ${c.step}, ${detected(c) ? 'flagged' : 'logged as successful'}">
       <svg><use href="#${detected(c) ? 'x' : 'tick'}"/></svg></button>`).join('');
    tray.querySelectorAll('button').forEach((btn,i) => btn.onclick = () => choose(i));
    choose(index);
  }
  const groups = document.querySelectorAll('[data-subset]');
  function select(group) {
    groups.forEach(b => b.setAttribute('aria-pressed', b.dataset.subset === group));
    calls = r.failures.filter(c => group === 'all' || c.stripped === (group === 'stripped'));
    index = 0;
    update();
  }
  groups.forEach(b => b.onclick = () => select(b.dataset.subset));
  button.onclick = () => { patch = !patch; update(); };
  $('.next').onclick = () => choose(index + 1);
  $('.back').onclick = () => choose(index - 1);
  select('all');
}

function lab(report, archive) {
  const editor = $('#editor'), result = $('#result');
  let mode = 'output', ready = false, revision = 0, timer, expand = false, download;
  const samples = {output: report.probe.messages[0].content};
  const inputs = {output: 'Error: calculator unavailable', trace: ''};
  const worker = new Worker('worker.js', {type: 'module'});

  function alert(message, invalid = false) {
    if (download) URL.revokeObjectURL(download);
    editor.setAttribute('aria-invalid', invalid);
    result.replaceChildren();
    if (invalid) {
      const heading = document.createElement('h3');
      heading.textContent = 'Check the trace';
      result.append(heading);
    }
    const p = document.createElement('p');
    p.textContent = message;
    result.append(p);
  }
  function request() {
    clearTimeout(timer);
    const id = ++revision;
    if (!editor.value.trim()) return alert(mode === 'trace' ? 'Paste a trace or load a recorded run.' : 'Type a tool response to record a new step.');
    if (editor.value.length > 2000000) return alert('Use a trace under two million characters.', true);
    if (!ready) return alert('Loading Continuum in your browser…');
    alert('Reading result…');
    worker.postMessage({mode, text: editor.value, id});
  }
  function output({calls, step}) {
    const list = document.createElement('div');
    list.className = 'findings';
    const flagged = calls.filter(c => c.flag && c.status === 'ok');
    const heading = document.createElement('h3');
    heading.textContent = step ? (flagged.length ? 'Possible error marked OK' : 'Recorded step') : flagged.length + ' suspect / ' + calls.length + ' calls';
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
      field('Continuum', c.status, c.status === 'ok' ? 'pass' : 'fail');
      field('Output audit', c.signal, c.flag ? 'fail' : c.signal === 'Data' ? 'pass' : '');
      list.append(row);
    }
    const foot = document.createElement('small');
    foot.textContent = 'Text clues can mislead. Check the output.';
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
      if (data.error) alert(data.error, true);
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
      samples.trace = JSON.stringify(await load(run.source), null, 2);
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
    text('#hint', mode === 'trace' ? 'Local only · no upload' : 'Mock call · Real recorder');
    request();
  }
  document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => select(b));
  async function readFile(file) {
    if (!file) return;
    select($('[data-mode=trace]'));
    clearTimeout(timer);
    const current = ++revision;
    if (file.size > 2000000) return alert('Use a trace file under 2 MB.', true);
    try {
      const text = await file.text();
      if (current !== revision) return;
      inputs.trace = editor.value = text;
      request();
    } catch { if (current === revision) alert('Could not read this file. Paste its JSON instead.', true); }
  }
  $('#file').onchange = e => { readFile(e.target.files[0]); e.target.value = ''; };
  $('#choose').onclick = () => $('#file').click();
  editor.ondragover = e => e.preventDefault();
  editor.ondrop = e => {
    if (!e.dataTransfer.files.length) return;
    e.preventDefault();
    readFile(e.dataTransfer.files[0]);
  };
  $('.file-link').onclick = () => select($('[data-mode=trace]'));
  if (location.hash === '#lab') select($('[data-mode=trace]'));
  else select($('[data-mode]'));
}

try {
  const report = await load('report.json');
  motion();
  finance(report.close);
  policy(report.close);
  replay(report);
  const archive = load('data.json');
  lab(report, archive);
  const data = await archive;
  notes(report, data.runs);
  explorer(data, report);
} catch (error) {
  text('#scope', 'The recording could not load. Reload to try again.');
  console.error(error);
}
