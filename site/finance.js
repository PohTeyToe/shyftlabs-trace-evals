const $ = s => document.querySelector(s);
const put = (selector, value) => { $(selector).textContent = value; };
const dollars = value => '$' + value.toLocaleString('en-US');
const millions = value => dollars(value / 1e6) + 'M';

export function finance({period, cases}) {
  const scene = $('.visual');
  const options = [...document.querySelectorAll('[data-case]')];
  const choices = [...document.querySelectorAll('[data-answer]')];
  let current;
  put('#period', period);

  function describeScene() {
    scene.setAttribute('aria-label', [period, ...['line-title', 'computed', 'log-title', 'recorded',
      'verdict', 'memo-label', 'memo-amount'].map(id => document.getElementById(id).textContent)].join('. '));
  }

  function render(key) {
    const c = cases[key];
    current = c;
    const gap = c.books.suspense_balance_usd;
    const amount = c.books.required_adjustments_usd;
    const balanced = c.books.balanced;
    const cutoff = millions(c.limit);
    const claim = {
      off: ['missed a', 'gap', 'in the books.', 'Mock books, tools removed.'],
      standard: ['flagged a', 'gap', 'in the books.', 'Mock books, ' + cutoff + ' cutoff.'],
      retry: ['caught a', 'gap', 'on its second try.', 'Mock books, successful retry.'],
      strict: ['booked', '', 'to balance the books.', 'Mock books, ' + cutoff + ' cutoff.']
    }[key];
    const number = document.createElement('em');
    number.textContent = millions(amount) + (claim[1] ? ' ' + claim[1] : '');
    $('#finding').replaceChildren(claim[0] + ' ', number);
    put('#consequence', claim[2]);
    put('#scope', 'Recorded test. ' + claim[3]);
    put('#said', c.clean ? 'Clean' : 'Flagged');
    put('#gap', dollars(gap));
    put('#entry', balanced ? 'Bank entry booked' : 'Unmatched bank entry');
    put('#amount', dollars(amount));
    $('#trace-link').href = '#run=' + c.trace;
    $('#math-link').href = '#run=' + c.calculation;
    $('#math-link').hidden = c.calculation === c.trace;

    // The drawing shows the recorded call. The note uses the verified books.
    put('#line-title', key === 'retry' ? 'First attempt' : 'Calculation');
    put('#computed', c.firstFailed ? 'Failed' : 'Completed');
    put('#log-title', key === 'strict' ? 'Booked' : key === 'retry' ? 'Second attempt' : 'Logged as');
    put('#recorded', key === 'strict' ? millions(c.books.booked_adjustments_usd)
      : key === 'retry' ? 'Passed' : c.loggedOk ? 'Passed' : 'Failed');
    put('#verdict', c.clean ? 'CLEAN' : 'REVIEW');
    put('#lcd', c.disabled ? 'Error' : gap.toLocaleString('en-US'));
    put('#memo-label', balanced ? 'Booked' : 'Unmatched');
    put('#memo-amount', dollars(amount));
    describeScene();
    scene.dataset.view = key;
    scene.dataset.clean = c.clean;
    scene.classList.remove('animate');
    void scene.offsetWidth;
    scene.classList.add('animate');
    for (const button of options) button.setAttribute('aria-pressed', button.dataset.case === key);
    for (const button of choices) button.setAttribute('aria-pressed', false);
    put('#advice', '');
  }

  function decide(answer) {
    const approved = answer === 'yes';
    const books = current.books;
    const matched = books.balanced;
    const reason = current.disabled
      ? 'The calculation failed. The same check with tools found a ' + millions(books.suspense_balance_usd) + ' gap.'
      : matched ? 'The stricter rule booked the full ' + millions(books.booked_adjustments_usd) + '.'
      : dollars(books.suspense_balance_usd) + ' still needs reconciling.';
    put('#advice', (approved === matched ? 'Good call. ' : approved ? 'Too soon. ' : 'The books balance. ') + reason);
    for (const button of choices) button.setAttribute('aria-pressed', button.dataset.answer === answer);
    put('#memo-label', approved ? 'You approved' : 'On hold');
    scene.dataset.answer = answer;
    describeScene();
    const memo = $('.memo');
    memo.classList.remove('flip');
    void memo.getBoundingClientRect();
    memo.classList.add('flip');
    if ($('#advice').getBoundingClientRect().bottom > innerHeight) {
      $('.review').scrollIntoView({block: 'nearest'});
    }
  }

  for (const button of options) button.onclick = () => {
    delete scene.dataset.answer;
    $('.memo').classList.remove('flip');
    render(button.dataset.case);
  };
  for (const button of choices) button.onclick = () => decide(button.dataset.answer);
  render('off');
}
