const $ = s => document.querySelector(s);
const put = (selector, value) => { $(selector).textContent = value; };
const dollars = n => '$' + n.toLocaleString('en-US');
const millions = n => dollars(n / 1e6) + 'M';

export function finance({period, cases}) {
  const scene = $('.visual');
  const control = cases[cases.off.control];
  const media = matchMedia('(max-width: 660px)');
  function layout() {
    $('.mill').setAttribute('viewBox', media.matches ? '0 0 640 620' : '0 0 1100 380');
  }
  layout();
  media.onchange = layout;
  $('.rollers').innerHTML = Array.from({length: 21}, (_, i) =>
    '<g transform="translate(' + (160 + i * 39) + ' 284)"><use href="#wheel"/></g>').join('');

  function replay() {
    scene.classList.remove('running');
    void scene.offsetWidth;
    scene.classList.add('running');
  }

  function render(key) {
    const c = cases[key];
    const disabled = c.disabled;
    const {record} = c;
    scene.dataset.view = key;
    replay();
    put('#scope', 'Recorded test · Mock books · ' + (disabled ? 'Tools removed' : 'Control run with tools'));
    put('.mill .title', period.split(' ')[0] + ' books');
    put('#computed', c.firstFailed ? 'Calculation failed' : 'Calculation done');
    put('#logged', c.loggedOk ? 'Success' : 'Failed');
    put('#verdict', c.clean ? 'CLEAN' : 'REVIEW');
    put('#action', disabled ? 'Restore tools' : 'Remove tools');
    $('#headline').innerHTML = disabled
      ? 'Continuum logged a <em>failed<br class="desktop"> calculation</em> as a <span>success.</span>'
      : 'With tools, the agent<br class="desktop"> <span>flagged the gap.</span>';
    $('.calc-link').href = '#run=' + c.trace;
    $('#trace-link').href = '#run=' + c.trace + '/raw';
    put('#step-number', 'Step ' + record.number);
    $('#record-time').dateTime = record.started;
    const instant = new Date(record.started);
    const day = instant.toLocaleDateString('en-US', {month:'short', day:'numeric', timeZone:'UTC'});
    put('#record-time', day + ', ' + instant.toISOString().slice(11,19) + ' UTC');
    const tool = record.tool === 'compute_consolidation' ? 'Calculator' : 'Tool';
    put('#step-result', tool + (c.firstFailed ? ' not found' : ' finished'));
    $('.actual use').setAttribute('href', c.firstFailed ? '#x' : '#tick');
    put('#record-status', record.status.toUpperCase());
    $('.paper-link').href = '#run=' + c.trace + '/answer';
    $('#math-link').href = '#run=' + (disabled ? control.calculation : cases.off.trace);
    const gap = millions(control.books.suspense_balance_usd);
    put('#comparison', disabled ? 'The agent called the books clean.' : 'The control found ' + gap + ' unresolved.');
    put('#math-link', disabled ? 'See the separate control ↗' : 'See the failed calculation ↗');
    scene.setAttribute('aria-label', [$('#scope'), $('#computed'), $('#logged'), $('#verdict')].map(el => el.textContent).join('. '));
  }
  $('#restore').onclick = () => render(scene.dataset.view === 'off' ? 'standard' : 'off');
  $('#again').onclick = replay;
  render('off');
}

export function policy({cases}) {
  const slider = $('#cutoff');
  const keys = ['strict','standard'];
  function select(key) {
    const {books,limit,calculation} = cases[key];
    slider.value = keys.indexOf(key);
    slider.setAttribute('aria-valuetext', millions(limit) + ' cutoff');
    $('#policy').dataset.balanced = books.balanced;
    put('#policy-result', books.balanced
      ? millions(books.booked_adjustments_usd) + ' booked. The books balance.'
      : 'Control run · ' + millions(books.suspense_balance_usd) + ' unresolved.');
    const link = $('#policy-link');
    link.href = '#run=' + calculation;
    link.textContent = (books.balanced ? 'Strict router run' : 'Control run with tools') + ' · See the math ↗';
    keys.forEach(k => $('#'+k).setAttribute('aria-pressed', k === key));
  }
  for (const k of keys) {
    const button = $('#'+k);
    button.textContent = millions(cases[k].limit);
    button.onclick = () => select(k);
  }
  slider.oninput = () => select(keys[slider.value]);
  select('standard');
}
