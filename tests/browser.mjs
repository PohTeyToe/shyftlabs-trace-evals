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
      const nodes = [document.documentElement, ...document.querySelectorAll('.sorter, .bench, #folders, #dossier, dialog[open], .scene')];
      return nodes.filter(n => n.scrollWidth > n.clientWidth + 1).map(n => [n.tagName, n.id, n.scrollWidth, n.clientWidth]);
    });
    assert.deepEqual(overflow, [], name);
    await page.screenshot({path: folder + '/' + width + '-' + name + '.png'});
  }
  await page.goto(base);
  const scene = page.locator('.visual.running');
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
  const close = async () => {
    await page.click('.close');
    await page.waitForSelector('#inspector', {state:'hidden'});
  };
  const duplicate = await page.evaluate(() => {
    const ids = [...document.querySelectorAll('[id]')].map(n => n.id);
    return ids.filter((id,i) => ids.indexOf(id) !== i);
  });
  assert.deepEqual(duplicate, []);
  assert.equal((await page.locator('h1').textContent()).trim(), 'Continuum logged a failed calculation as a success.');
  await visible(page, '#scope', 'Tools removed');
  const slip = page.locator('#trace-link');
  const recording = config => JSON.parse(readFileSync('runs/'+config+'/debate-plain__r1.json')).trace;
  const missed = recording('lite-strip-tools').steps[8];
  assert.equal(await slip.getAttribute('href'), '#run=lite-strip-tools/debate-plain/1/s9/raw');
  assert.equal(await page.locator('#record-time').getAttribute('datetime'),missed.started_at);
  assert.equal(await page.locator('#record-status').innerText(),missed.status.toUpperCase());
  await visible(page,'#step-result','Calculator not found');
  assert.doesNotMatch(await page.locator('#april').innerText(),/\$|compute_consolidation|status:|MCP_TOOL_ERROR/);
  assert((await slip.boundingBox()).y + (await slip.boundingBox()).height < height);
  await page.click('#again');
  const beats = await scene.evaluate(el => {
    const animations = document.getAnimations();
    const sample = fraction => {
      for (const a of animations) {
        a.pause();
        a.currentTime = fraction * a.effect.getTiming().duration;
      }
      const opacity = s => Number(getComputedStyle(el.querySelector(s)).opacity);
      return [opacity('.before-press'),opacity('.after-press'),opacity('.sign'),opacity('.stamp')];
    };
    const states = [.14,.34,.51].map(sample);
    animations.forEach(a=>a.play());
    return states;
  });
  assert.deepEqual(beats,[[1,0,0,0],[0,1,1,0],[0,1,1,1]]);
  await visible(page, '#math-link', 'See the separate control');
  assert.equal(await page.locator('#math-link').getAttribute('href'), '#run=lite/debate-plain/1/s7');
  const first = page.locator('button').first();
  assert.equal(await first.getAttribute('id'), 'restore');
  await first.click();
  await visible(page,'#computed','Calculation done');
  await visible(page,'#verdict','REVIEW');
  await visible(page,'#scope','Control run with tools');
  await visible(page,'#step-result','Calculator finished');
  assert.equal(await slip.getAttribute('href'),'#run=lite/debate-plain/1/s7/raw');
  await slip.click();
  assert.deepEqual(JSON.parse(await page.locator('#detail details[open] pre').textContent()),recording('lite').steps[6]);
  await close();
  await page.waitForTimeout(880);
  await capture('control');
  await page.click('.calc-link');
  await visible(page, '.receipt', '$2,000,000 unresolved');
  await visible(page, '#inspector', 'Tools enabled');
  await visible(page, '.decision', 'CONTROL_ISSUE');
  await close();
  await first.click();
  await visible(page,'#computed','Calculation failed');
  await visible(page,'#verdict','CLEAN');
  await page.click('#motion');
  assert.equal(await page.locator('#motion').getAttribute('aria-label'), 'Resume motion');
  const paused = await scene.screenshot();
  await page.waitForTimeout(400);
  assert(paused.equals(await scene.screenshot()), 'Motion should stay paused');
  await page.click('#motion');
  await page.click('.paper-link');
  await visible(page, '.answer','DECISION: CLEAN');
  assert(await page.locator('.answer').isVisible());
  await close();
  await page.click('#trace-link');
  const raw = page.locator('#detail details[open] pre');
  assert.deepEqual(JSON.parse(await raw.textContent()),missed);
  assert((await raw.boundingBox()).y < height/2);
  await visible(page,'#inspector','Tools removed');
  await visible(page,'.evidence','not found in registry');
  await visible(page,'.receipt','Separate control with tools · $2,000,000 unresolved');
  await visible(page,'.decision','CLEAN');
  await visible(page,'.timeline','Step 9 of 10');
  await capture('trace');
  await page.click('[aria-label="Previous step"]');
  await visible(page,'.timeline','Step 8 of 10');
  await page.click('[aria-label="Next step"]');
  await visible(page,'.timeline','Step 9 of 10');
  await page.keyboard.press('ArrowRight');
  await visible(page,'.timeline','Step 10 of 10');
  await page.keyboard.press('ArrowLeft');
  await visible(page,'.timeline','Step 9 of 10');
  await page.locator('.steps .frame').first().click();
  await visible(page,'.timeline','Step 1 of 10');
  await page.locator('.steps .frame').nth(8).click();
  await page.click('.receipt a');
  await visible(page,'.receipt','the calculator booked $0');
  await close();
  await page.click('#math-link');
  await visible(page,'#inspector','Tools enabled');
  await page.locator('#detail summary').first().click();
  await visible(page,'#detail details[open]', '2000000');
  await close();
  await page.click('.machine-link');
  await visible(page,'#detected','0');
  assert.equal(await page.locator('#tickets button').count(),49);
  await page.click('#patch');
  await visible(page,'#detected','49');
  await visible(page,'#status','flagged with the patch');
  await page.waitForTimeout(880);
  await capture('patched');
  await page.locator('#tickets button').nth(6).click();
  await visible(page,'#position','07 / 49');
  await visible(page,'#subset','47 forced');
  await visible(page,'#subset','2 ordinary');
  await page.click('[data-subset=normal]');
  await visible(page,'#position','01 / 02');
  await visible(page,'#detected','2');
  await visible(page,'#outcome','Retry succeeded');
  await page.click('.next');
  await visible(page,'#position','02 / 02');
  await page.click('.back');
  await page.click('.show-run');
  await visible(page,'.evidence','trace__compute_consolidation');
  await visible(page,'.evidence','status: ok → error');
  assert.equal(await page.locator('#inspector .frame').count(),13);
  await page.click('.evidence p a');
  await visible(page,'.receipt','$2,000,000 unresolved');
  await visible(page,'.timeline','Step 12');
  await page.locator('.tries a').first().click();
  await visible(page,'.tries [aria-current=true]','Try 1');
  await page.keyboard.press('Escape');
  await page.click('[data-subset=stripped]');
  await visible(page,'#detected','47');
  await visible(page,'#outcome','Tools removed');
  await capture('stripped');
  await page.click('#patch');
  await page.click('.show-run');
  await visible(page,'#inspector','Tools removed');
  await close();
  await page.click('[data-subset=all]');
  assert.equal(await page.locator('#tickets button').count(),49);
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
  await page.click('#example');
  await visible(page,'#result','MCP_TOOL_ERROR');
  await page.click('[data-mode=trace]');
  await editor.fill('invalid');
  await visible(page, '#result', 'Check the JSON at line');
  await editor.fill('{"steps":[]}');
  await visible(page, '#result', 'Add run_id and root_agent');
  assert.equal(await editor.getAttribute('aria-invalid'),'true');
  await editor.fill('{"trace":{"run_id":"mine","root_agent":"bot","steps":[{"kind":"tool_call"}]}}');
  await visible(page, '#result', 'Step 1 needs step_id, agent_name and status');
  await capture('missing-fields');
  const trace = JSON.parse(readFileSync('runs/lite-strip-tools/parallel-plain__r1.json')).trace;
  await editor.fill(JSON.stringify(trace));
  await page.click('#run');
  await visible(page, '#result', '9 suspect / 9 calls');
  assert.equal(await editor.getAttribute('aria-invalid'),'false');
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
  await page.click('.file-link');
  assert.equal(await page.locator('[data-mode=trace]').getAttribute('aria-pressed'),'true');
  await visible(page,'button#strict','$1M');
  await visible(page,'button#standard','$5M');
  await visible(page,'#policy-result','Control run · $2M unresolved');
  await page.locator('#cutoff').press('ArrowLeft');
  await visible(page,'#policy-result','$2M booked');
  await page.locator('#policy').evaluate(el => el.scrollIntoView());
  await page.waitForTimeout(800);
  await capture('balanced');
  await page.click('#policy-link');
  await visible(page,'.receipt','$0 unresolved');
  await close();
  await page.click('#standard');
  await visible(page,'#policy-result','unresolved');
  await page.click('#strict');
  await visible(page,'#policy-result','balance');
  await page.click('#standard');
  await page.click('#policy-link');
  await visible(page,'.receipt','$2,000,000 unresolved');
  await close();

  const folders = page.locator('#folders button');
  await visible(page,'#how','62 of 93 runs passed all 7 checks');
  assert.equal(await folders.locator('.marks .hit').count(),62);
  assert.equal(await folders.locator('.marks .miss').count(),31);
  assert.equal(await folders.count(),10);
  const runs = new Set();
  for (const cfg of ['lite','lite-strip-tools']) {
    await page.click('[data-cfg="'+cfg+'"]');
    for (const folder of await folders.all()) {
      await folder.click();
      assert.equal(await folder.getAttribute('aria-pressed'),'true');
      for (const a of await page.locator('#dossier a').all()) runs.add(await a.getAttribute('href'));
    }
  }
  assert.equal(runs.size,103);
  const opened = await page.evaluate(async routes => {
    const data = await (await fetch('data.json')).json();
    const original = location.hash;
    const visit = hash => {
      history.replaceState(null,'',hash);
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    };
    let count = 0;
    for (const r of data.runs) {
      const hash = '#run='+r.config+'/'+r.case+'/'+r.repeat;
      if (!routes.includes(hash)) throw Error('Inaccessible recording '+hash);
      visit(hash);
      const dialog = document.querySelector('dialog');
      if (!dialog.open || dialog.scrollWidth > dialog.clientWidth + 1 ||
          dialog.querySelector('.answer').textContent !== r.answer ||
          dialog.querySelectorAll('.frame').length !== r.steps.length ||
          dialog.querySelector('.context a').getAttribute('href') !== r.source) {
        throw Error('Incomplete recording '+hash);
      }
      count++;
    }
    visit(original || '#explorer');
    return count;
  }, [...runs]);
  assert.equal(opened,103);
  await page.click('[data-cfg=lite]');
  await page.click('[data-folder=router]');
  await page.locator('#dossier summary').last().click();
  await visible(page,'#dossier details[open]','Right verdict');
  await page.locator('#explorer').evaluate(el => el.scrollIntoView());
  await capture('folders');
  await page.check('#failed');
  await visible(page, '#how','Showing the 31');
  await page.click('[data-cfg="lite-strip-tools"]');
  await visible(page,'#how','Showing the 10');
  await page.click('[data-folder=debate]');
  await page.locator('#dossier a').first().click();
  await visible(page,'#run-title','debate-plain');
  for (const summary of await page.locator('#detail summary').all()) await summary.click();
  await capture('details');
  await close();
  await page.uncheck('#failed');
  await page.click('[data-cfg=lite]');
  for (const summary of await page.locator('#explorer > .wrap > details > summary').all()) await summary.click();
  await visible(page,'#metrics','5,427');
  await visible(page,'#metrics','$0.28');
  assert.equal(await page.locator('#metrics meter').count(),7);
  for (const summary of await page.locator('#rules summary').all()) await summary.click();
  await capture('rules');

  for (const stage of ['Service','Capture','Recorder','Lookup']) {
    await page.click('#advance');
    await visible(page,'#stations [aria-pressed=true]',stage);
  }
  for (const stage of await page.locator('#stations button').all()) {
    await stage.click();
    assert.equal(await stage.getAttribute('aria-pressed'),'true');
  }
  await page.locator('#method').evaluate(el => el.scrollIntoView());
  await page.waitForTimeout(650);
  await capture('method');
  const gemini = page.locator('#notes details').filter({hasText: 'Gemini 3 tool calls'});
  const title = await gemini.locator('summary').innerText();
  for (const term of ['Gemini 3', 'gemini/', 'turn 2']) assert(title.includes(term), term);
  for (const summary of await page.locator('#notes summary').all()) await summary.click();
  const proof = await gemini.innerText();
  await visible(page,'#notes','tools=[]');
  await visible(page,'#notes','ho-controller');
  await visible(page,'#notes','3 of 4 new tests failed');
  await visible(page,'#notes','All 344 LLM tests passed');
  const verdicts = await page.locator('.verdicts a').all();
  assert.equal(verdicts.length,10);
  for (const link of verdicts) {
    await link.click();
    await page.locator('#inspector[open] .answer').waitFor({state:'visible'});
    await visible(page,'#run-title', (await link.textContent()).split(' ')[0]+'-plain');
    assert.equal(new URL(page.url()).hash,await link.getAttribute('href'));
    await close();
  }
  assert(proof.includes('Source code and Google’s docs · No live recording'));
  assert(!/HTTP 400|prepayment|RESOURCE_EXHAUSTED/.test(proof));
  assert.equal(await gemini.locator('a[href*="llm/types.py#L163-L176"]').count(), 1);
  assert.equal(await gemini.locator('a[href*="thought-signatures?generate-content=true#function-calling"]').count(), 1);
  await gemini.evaluate(d => d.scrollIntoView({block: 'center', behavior: 'instant'}));
  await capture('gemini');
  for (const fact of ['103 traces recorded zero errors','1,324 steps','4 of 10 answers said CLEAN','Another 4 gave','$0.28 total','5,427 tokens','898 selected tests','344 LLM tests']) {
    await visible(page,'#notes',fact);
  }
  for (const path of ['evidence/gemini-before.txt', 'evidence/gemini-after.txt', 'runner-commands.txt']) {
    const link = page.locator(`#notes a[href="${path}"]`);
    assert(await link.isVisible(), path);
    const response = await page.request.get(await link.evaluate(a => a.href));
    assert.equal(response.status(), 200, path);
    const expected = path === 'runner-commands.txt'
      ? Buffer.concat([Buffer.from('\uFEFF'), readFileSync('README.md')])
      : readFileSync(path);
    assert.deepEqual(await response.body(), expected, path);
  }
  await capture('notes');
  await page.goto(base + '#run=lite/handoff-plain/3');
  await visible(page,'.evidence','trace__compute_consolidation');
  await close();
  const links = await page.locator('a[href]').evaluateAll(anchors => anchors.map(a=>a.href));
  for (const link of new Set(links)) {
    assert(!link.startsWith('https://github.com/PohTeyToe/shyftlabs-trace-evals/'), link);
    if (link.startsWith(base) && !link.startsWith(base+'#')) {
      const response = await page.request.get(link);
      assert.equal(response.status(), 200, link);
    }
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(sent, []);
  console.log(width, words, 'words. Both recordings, animation, all 103 runs, replay, file import, live Python, cutoff slider, method and trace links passed.');
  await page.close();
}

try {
  await Promise.all([check(1440,900),check(390,844)]);
  const page = await browser.newPage({reducedMotion:'reduce'});
  await page.goto(base);
  await page.waitForSelector('.visual.running');
  assert.equal(await page.evaluate(()=> document.getAnimations().length),0);
  assert(!await page.locator('#again').isVisible());
  await visible(page,'#record-status','OK');
  for (const width of [320,360,375,390,412,540,660,661,760,768,820,900,1024,1280,1440]) {
    await page.setViewportSize({width,height:800});
    for (let i=0;i<2;i++) {
      await page.click('#restore');
      const problems = await page.evaluate(() => {
        const problems = [];
        if (document.documentElement.scrollWidth > innerWidth) problems.push('overflow');
        for (const item of document.querySelectorAll('#trace-link,#trace-link > *,#subset button,#folders button')) {
          if(item.scrollWidth > item.clientWidth + 1) problems.push('wide '+item.innerText);
        }
        const bounds = sel => document.querySelector(sel).getBoundingClientRect();
        const scene = bounds('.visual');
        const labels = ['#logged','#verdict','#computed','.maker'];
        for (const label of labels) {
          const box = bounds(label);
          if (box.left < 0 || box.right > innerWidth || box.height < 8) problems.push(label);
          if (!document.elementsFromPoint(box.x + box.width/2,box.y + box.height/2).includes(document.querySelector(label))) problems.push('hidden '+label);
        }
        for (const wheel of document.querySelectorAll('.rollers use')) {
          const b = wheel.getBoundingClientRect();
          if (b.y < scene.top || b.bottom > scene.bottom) problems.push('wheel');
        }
        return problems;
      });
      assert.deepEqual(problems,[],String(width));
    }
  }
} finally {
  await browser.close();
}
