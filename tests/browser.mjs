import assert from 'node:assert/strict';
import { readFileSync, mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const base = process.env.DEMO_URL || 'http://127.0.0.1:8000/';
const folder = '.work/screens';
mkdirSync(folder, {recursive: true});
const browser = await chromium.launch({headless: true});

async function visible(page, locator, expected) {
  await page.waitForFunction(([css, wanted]) => document.querySelector(css)?.textContent.includes(wanted), [locator, expected]);
}

async function check(width, height) {
  const errors = [], sent = [];
  const page = await browser.newPage({viewport: {width, height}, isMobile: width < 500, hasTouch: width < 500});
  page.setDefaultTimeout(10000);
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', c => { if (c.type() === 'error') errors.push(c.text()); });
  page.on('request', r => {
    if (r.method() !== 'GET' || !r.url().startsWith(base)) sent.push(r.url());
  });
  page.on('response', r => { if (r.status() >= 400) errors.push(r.url()); });
  async function capture(name) {
    const overflow = await page.evaluate(() => {
      const nodes = [document.documentElement, ...document.querySelectorAll('.deck, .bench, #matrix, dialog[open]')];
      return nodes.filter(n => n.scrollWidth > n.clientWidth + 1).map(n => [n.tagName, n.id, n.scrollWidth, n.clientWidth]);
    });
    assert.deepEqual(overflow, [], name);
    await page.screenshot({path: folder + '/' + width + '-' + name + '.png'});
  }
  await page.goto(base);
  const scene = page.locator('.visual');
  const frame = await scene.screenshot();
  await page.waitForTimeout(5000);
  assert(!frame.equals(await scene.screenshot()), 'The report should animate');
  const words = await page.evaluate(() => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const texts = [];
    while (walker.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(walker.currentNode);
      const rect = range.getBoundingClientRect();
      if (rect.width && rect.top < innerHeight) texts.push(walker.currentNode.textContent);
    }
    return texts.join(' ').trim().split(/\s+/).length;
  });
  assert(words <= 60, 'First screen has ' + words + ' words');
  assert((await page.locator('h1').innerText()).split(/\s+/).length < 12);
  await capture('opening');
  assert.equal(await page.locator('#verdict').textContent(), 'CLEAN');
  await visible(page, '#gap', '$2,000,000');
  const first = page.locator('button').first();
  assert.equal(await first.getAttribute('data-case'), 'standard');
  const cases = [
    ['standard', 'REVIEW', 'Completed', '$2,000,000', 'flagged'],
    ['retry', 'REVIEW', 'Failed', '$2,000,000', 'caught'],
    ['strict', 'CLEAN', 'Completed', '$0', 'booked'],
    ['off', 'CLEAN', 'Failed', '$2,000,000', 'missed'],
  ];
  for (const [id, stamp, calculation, gap, finding] of cases) {
    await page.click('[data-case="' + id + '"]');
    await visible(page, '#verdict', stamp);
    await visible(page, '#computed', calculation);
    await visible(page, '#gap', gap);
    await visible(page, 'h1', finding);
    assert((await page.locator('h1').innerText()).split(/\s+/).length < 12);
    await page.waitForTimeout(1750);
    await capture(id);
    if (id === 'strict') {
      await page.click('[data-answer=yes]');
      await visible(page, '#advice', 'Good call');
      await page.evaluate(() => window.scrollTo(0, 0));
    }
  }
  await page.click('[data-answer=yes]');
  await visible(page, '#advice', 'Too soon');
  await visible(page, '#memo-label', 'You approved');
  await page.click('[data-answer=no]');
  await visible(page, '#advice', 'Good call');
  await visible(page, '#memo-label', 'On hold');
  await page.click('#trace-link');
  await visible(page, '#inspector', 'Tools removed');
  await visible(page, '.evidence', 'not found in registry');
  await visible(page, '.receipt', '$2,000,000 unresolved');
  await page.click('.receipt a');
  await visible(page, '.receipt', 'the calculator booked $0');
  await page.click('.close');
  await page.click('#math-link');
  await visible(page, '#inspector', 'Tools enabled');
  await visible(page, '.step[open]', '2000000');
  await page.click('.close');
  await visible(page, '#detected', '0');
  await page.click('#patch');
  await visible(page, '#detected', '49');
  await visible(page, '#status', 'Failure reported');
  await page.waitForTimeout(550);
  await capture('patched');
  await page.selectOption('#subset','normal');
  await visible(page, '#position', '01 / 02');
  await visible(page, '#detected', '2');
  await page.click('.next');
  await visible(page, '#position', '02 / 02');
  await page.click('.back');
  await page.click('.show-run');
  await visible(page, '.evidence', 'trace__compute_consolidation');
  await visible(page, '.evidence', 'status: ok → error');
  assert.equal(await page.locator('#inspector .step').count(), 13);
  await capture('trace');
  await page.locator('.tries a').first().click();
  await visible(page, '.tries [aria-current=true]', 'Try 1');
  await page.keyboard.press('Escape');
  await page.selectOption('#subset', 'stripped');
  await visible(page, '#detected', '47');
  await capture('stripped');
  await page.click('#patch');
  await page.click('.show-run');
  await visible(page, '#inspector', 'Tools removed');
  await page.click('.close');
  await visible(page, '#engine', 'runs locally');
  const editor = page.locator('#editor');
  await editor.fill('');
  await editor.pressSequentially('{"error":"my own test"}', {delay: 10});
  await page.click('#run');
  await visible(page, '#result', 'Error object');
  await visible(page, '#result pre', 'my own test');
  await capture('input');
  await editor.fill('{"answer":"<img src=x>"}');
  await visible(page, '#result', 'Data');
  await editor.fill('some ambiguous text');
  await visible(page, '#result', 'Unknown');
  await page.click('[data-mode=trace]');
  await editor.fill('invalid');
  await visible(page, '#result', 'Paste a full');
  await page.click('#example');
  await visible(page, '#result', '1 suspect / 4 calls');
  await page.setInputFiles('#file','runs/lite-strip-tools/parallel-plain__r1.json');
  await visible(page, '#result', '9 suspect / 9 calls');
  const download = page.waitForEvent('download');
  await page.click('#result a');
  const file = await download;
  assert.equal(JSON.parse(readFileSync(await file.path())).length, 9);
  await file.delete();
  await capture('local-trace');
  await page.locator('#explorer').scrollIntoViewIfNeeded();
  assert.equal(await page.locator('tbody tr').count(), 31);
  await page.check('#failed');
  await page.click('[data-cfg="lite-strip-tools"]');
  assert.equal(await page.locator('tbody tr').count(), 10);
  await page.locator('#explorer').evaluate(el => el.scrollIntoView());
  await capture('matrix');
  await page.locator('tbody tr a').first().click();
  await visible(page, '#run-title', 'debate-plain');
  await page.click('.close');
  await page.goto(base + '#run=lite/handoff-plain/3');
  await visible(page, '.evidence', 'trace__compute_consolidation');
  await page.click('.close');
  await page.locator('details.notes').evaluateAll(ds => ds.forEach(d => d.open = true));
  await page.locator('#method').evaluate(el => el.scrollIntoView());
  await capture('notes');
  assert.deepEqual(errors, []);
  assert.deepEqual(sent, []);
  console.log(width, words, 'words. Replay, inspector, live input, file import, download, archive and deep link passed.');
  await page.close();
}

try {
  await Promise.all([check(1440, 900), check(390, 844)]);
  const page = await browser.newPage({reducedMotion:'reduce'});
  await page.goto(base);
  await page.waitForSelector('.visual.animate');
  assert.equal(await page.locator(".ink-stamp").evaluate(el => el.getAnimations().length), 0);
  for (const width of [320, 360, 375, 412, 760, 768, 820, 900, 1024, 1280]) {
    await page.setViewportSize({width, height: 800});
    for (const key of ['off', 'standard', 'retry', 'strict']) {
      await page.locator('[data-case="' + key + '"]').evaluate(button => button.click());
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      const overlaps = await page.evaluate(() => {
        const edge = document.querySelector('.calculator').getBoundingClientRect().left;
        const check = selector => document.querySelector(selector).getBoundingClientRect().right;
        return innerWidth > 760 && Math.max(check('#gap'), check('.choices')) > edge;
      });
      assert(!overlaps, 'The controls or amounts overlap the calculator at ' + width + ' in ' + key);
    }
  }
} finally {
  await browser.close();
}
