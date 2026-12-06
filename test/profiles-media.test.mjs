import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { lintDraft } from '../src/lint.mjs';

const root = new URL('../', import.meta.url);
const system = JSON.parse(await readFile(new URL('src/voice-system.json', root), 'utf8'));
const byId = new Map(system.profiles.map((p) => [p.id, p]));
const MEDIA = ['blog', 'slack', 'customer', 'internal-docs'];
const privateTerms = /verdigris|co-?founder|head of business|slack_id|U02TBQDUR|\b(?:mark|jon|josh|seren|jimit|mike)\b|tennis|payroll|investor update|board deck|t-mobile|meridian|\/users\//i;
const ids = (text, profile) => lintDraft(text, { profile }).failures.map((f) => f.id);

test('the contract lists the public medium profiles, and board-investor stays private', () => {
  assert.deepEqual(system.profiles.map((p) => p.id).sort(), ['blog', 'customer', 'internal-docs', 'linkedin', 'slack']);
  assert.equal(byId.has('board-investor'), false, 'board-investor lives in the private overlay');
});

test('each medium profile has the profile fields, valid context, and no private detail', () => {
  const testIds = new Set(system.tests.map((t) => t.id));
  for (const id of MEDIA) {
    const p = byId.get(id);
    for (const key of ['name', 'status', 'job', 'context', 'required', 'avoid', 'checks', 'banned_patterns', 'decisions', 'sources', 'overlay', 'test_ids']) assert.ok(p[key], `${id} needs ${key}`);
    assert.ok(['active', 'todo'].includes(p.status));
    for (const [dimension, value] of Object.entries(p.context)) assert.ok(system.dimensions[dimension]?.values.includes(value), `${id}: ${dimension}=${value}`);
    for (const t of p.test_ids) assert.ok(testIds.has(t), `${id} references missing test ${t}`);
    assert.doesNotMatch(JSON.stringify(p), privateTerms, `${id} publishes private detail`);
    assert.match(p.overlay, /stricter/i);
  }
});

test('every rule in a medium profile cites a source that the profile lists, and every source is used', () => {
  for (const id of MEDIA) {
    const p = byId.get(id);
    const known = new Set(p.sources.map((s) => s.id));
    for (const s of p.sources) for (const key of ['id', 'name', 'role']) assert.ok(s[key], `${id} source needs ${key}`);
    const used = new Set();
    const cite = (where, entry) => {
      assert.ok(Array.isArray(entry.sources) && entry.sources.length, `${id} ${where} needs sources: ${JSON.stringify(entry)}`);
      for (const s of entry.sources) { assert.ok(known.has(s), `${id} ${where} cites unknown source ${s}`); used.add(s); }
    };
    for (const r of p.required) { assert.ok(r.rule, `${id} required entry needs rule`); cite('required', r); }
    for (const r of p.avoid) { assert.ok(r.rule, `${id} avoid entry needs rule`); cite('avoid', r); }
    for (const r of p.banned_patterns) { cite(r.id, r); assert.doesNotThrow(() => new RegExp(r.pattern, r.flags), r.id); assert.ok(r.id.startsWith(`${id}.`), r.id); }
    for (const d of p.decisions) { assert.ok(d.topic && d.decision); cite(`decision ${d.topic}`, d); }
    for (const s of known) assert.ok(used.has(s), `${id} lists source ${s} but no rule cites it`);
  }
});

test('blog lint catches bold numbers, vague attribution, and a team byline', () => {
  const good = 'We measured the same circuit with two meters for a week. The cheap one drifted by 3% after day four.\n\nWe do not know yet why the drift starts on day four.';
  assert.deepEqual(ids(good, 'blog'), []);
  for (const [bad, id] of [
    [`${good} Load fell by **12%** overnight.`, 'blog.bold-number'],
    [`Studies show that meters drift. ${good}`, 'blog.vague-attribution'],
    [`Some research suggests this. ${good}`, 'blog.vague-attribution'],
    [`Experts agree on this. ${good}`, 'blog.vague-attribution'],
    [`Various studies found drift. ${good}`, 'blog.vague-attribution'],
    [`Written by the Data Team\n\n${good}`, 'blog.team-byline'],
    [`By the Platform Team\n\n${good}`, 'blog.team-byline'],
  ]) assert.ok(ids(bad, 'blog').includes(id), `${id} expected`);
  assert.equal(ids(`${good} **Note** on method.`, 'blog').includes('blog.bold-number'), false, 'bold without a number is not a bold metric');
  assert.equal(ids(`${good}\n\n\`\`\`\ndef f(*args, **kwargs): return 2 ** 10\n\`\`\``, 'blog').includes('blog.bold-number'), false, 'code is not prose');
  assert.equal(ids(`The plan was approved by the team. ${good}`, 'blog').includes('blog.team-byline'), false, 'by the team in a sentence is not a byline');
  assert.equal(ids(`We tested it by the team room door. ${good}`, 'blog').includes('blog.team-byline'), false);
  assert.equal(ids(`Research suggests a 3% gain (Smith 2024, https://doi.org/x). ${good}`, 'blog').includes('blog.vague-attribution'), false, 'a cited claim is not vague');
});

test('customer lint catches internal diction and partnership labels', () => {
  const good = 'Your team asked how the readings reach your monitoring stack. In the first 90 days, we install the meters and send circuit data to the tool your operators already use.';
  assert.deepEqual(ids(good, 'customer'), []);
  for (const [bad, id] of [
    ['Once exit criteria are met, we review next steps.', 'customer.exit-criteria'],
    ['During pilot phase 1, we install hardware.', 'customer.pilot-phase'],
    ['The feature goes GA in Q3.', 'customer.roadmap-status'],
    ['The feature is generally available now.', 'customer.roadmap-status'],
    ['We formed a strategic partnership with the vendor.', 'customer.partnership-label'],
    ['Customers typically see a 30% drop in outages.', 'customer.third-person'],
    ['Customers often get the report on Monday.', 'customer.third-person'],
    ['We reached GA last week.', 'customer.roadmap-status'],
    ['The feature is now GA.', 'customer.roadmap-status'],
  ]) assert.ok(ids(bad, 'customer').includes(id), `${id} expected for: ${bad}`);
  assert.equal(ids('The GAP between sites closed.', 'customer').includes('customer.roadmap-status'), false);
});

test('internal-docs lint catches tone words, soft questions, and long sentences', () => {
  const good = 'The forecast moved by two weeks. The vendor shipped the parts late. [source: vendor-log/0412]\n\n- Owner: the operations lead\n- Next check: Friday';
  assert.deepEqual(ids(good, 'internal-docs'), []);
  for (const [bad, id] of [
    ['Please run the migration before Friday.', 'internal-docs.please'],
    ['Simply rerun the job.', 'internal-docs.minimizer'],
    ['It is worth noting that the job failed.', 'internal-docs.filler'],
    ['The vendor is late. How confident are we?', 'internal-docs.soft-question'],
    ['The vendor is late. Any thoughts?', 'internal-docs.soft-question'],
    ["What's our plan?", 'internal-docs.soft-question'],
    ['What is the plan for the migration?', 'internal-docs.soft-question'],
    ['How confident are we that the backfill finished?', 'internal-docs.soft-question'],
    ['Just run the backfill again.', 'internal-docs.minimizer'],
    ['It is easy to set up.', 'internal-docs.minimizer'],
    ['Obviously the job failed.', 'internal-docs.minimizer'],
  ]) assert.ok(ids(bad, 'internal-docs').includes(id), `${id} expected for: ${bad}`);
  for (const ok of ['Run the just-in-time compiler.', 'Set the JUST flag in the config.', 'The easy path fails; use the hard path.', 'Run `curl -s https://x.test/?simply=true` to start.']) assert.equal(ids(ok, 'internal-docs').includes('internal-docs.minimizer'), false, ok);
  const words = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
  assert.ok(ids(`${words(26)}.`, 'internal-docs').includes('internal-docs.sentence-length'), '26 words is too long');
  assert.equal(ids(`${words(25)}.`, 'internal-docs').includes('internal-docs.sentence-length'), false, '25 words is the limit');
  assert.equal(ids(`${words(20)}\n\n${words(20)}`, 'internal-docs').includes('internal-docs.sentence-length'), false, 'a blank line ends a paragraph');
  assert.equal(ids('```\n' + words(40) + '\n```', 'internal-docs').includes('internal-docs.sentence-length'), false, 'code fences are skipped');
  assert.equal(ids(`${words(20)}. ${words(20)}.`, 'internal-docs').includes('internal-docs.sentence-length'), false, 'two short sentences on one line pass');
  assert.ok(ids(`Short one. ${words(26)}.`, 'internal-docs').includes('internal-docs.sentence-length'), 'a long sentence after a short one fails');
  assert.ok(ids(`${words(14)}\n${words(14)}\n${words(12)} end.`, 'internal-docs').includes('internal-docs.sentence-length'), 'a hard-wrapped sentence is one sentence');
  assert.equal(ids(`# Heading without stop\n${words(20)}.`, 'internal-docs').includes('internal-docs.sentence-length'), false, 'a heading is its own unit');
  assert.equal(ids(`- ${words(15)}\n- ${words(15)}`, 'internal-docs').includes('internal-docs.sentence-length'), false, 'list items are their own units');
  assert.equal(ids(`He said "stop." ${words(20)} end.`, 'internal-docs').includes('internal-docs.sentence-length'), false, 'a closing quote ends a sentence');
  assert.ok(ids(`Use a tool, e.g. ${words(15)} and i.e. ${words(15)}.`, 'internal-docs').includes('internal-docs.sentence-length'), 'abbreviations do not end a sentence');
  assert.equal(ids(`Run \`${words(30)}\` now.`, 'internal-docs').includes('internal-docs.sentence-length'), false, 'inline code is not counted');
  assert.equal(ids(`Text here.\n\n    ${words(30)}`, 'internal-docs').includes('internal-docs.sentence-length'), false, 'indented code is not counted');
  assert.equal(ids(`| ${words(26).split(' ').join(' | ')} |`, 'internal-docs').includes('internal-docs.sentence-length'), false, 'a table row is not a sentence');
  assert.ok(ids(`\`\`\`\ncode\n\n${words(30)}.`, 'internal-docs').includes('internal-docs.sentence-length'), 'an unclosed fence does not hide the rest of the document');
  assert.ok(ids(`Intro.\n\`\`\`\n${words(5)}\n\`\`\`\n${words(26)}.\n\`\`\`\n`, 'internal-docs').includes('internal-docs.sentence-length'), 'an unclosed fence does not hide the text after the last closed fence');
  assert.equal(ids(`${words(26)}.`, 'blog').includes('internal-docs.sentence-length'), false, 'the sentence limit belongs to internal-docs only');
});

test('slack lint catches the corporate notice register', () => {
  const good = 'The import failed overnight. I caused it: I changed the date format on Tuesday.\n\nThe fix is live. The backfill finishes at 3 pm.';
  assert.deepEqual(ids(good, 'slack'), []);
  assert.ok(ids(`We regret to inform you that the import failed. ${good}`, 'slack').includes('slack.notice-register'));
});

test('profile rules apply only with their own profile', () => {
  assert.equal(ids('Please run the migration.', 'blog').includes('internal-docs.please'), false);
  assert.equal(ids('Once exit criteria are met, we review.', 'internal-docs').includes('customer.exit-criteria'), false);
  assert.equal(lintDraft('Studies show that meters drift.').failures.some((f) => f.id.startsWith('blog.')), false);
});

test('each medium profile has one synthetic worked example that passes its lint', () => {
  for (const id of MEDIA) {
    const specs = system.specimens.filter((s) => s.profile === id && s.polarity === 'positive');
    assert.equal(specs.length, 1, `${id} needs one positive specimen`);
    const r = lintDraft(specs[0].text, { profile: id });
    assert.equal(r.passed, true, `${id}: ${JSON.stringify(r.failures)}`);
    assert.equal(specs[0].provenance.source_class, 'synthetic');
    assert.doesNotMatch(specs[0].text, privateTerms);
  }
});
