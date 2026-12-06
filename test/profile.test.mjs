import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { lintDraft, bannedPatterns } from '../src/lint.mjs';

const root = new URL('../', import.meta.url);
const load = async (path) => JSON.parse(await readFile(new URL(path, root), 'utf8'));

// Words that would publish private habits, relationships, or employer detail.
const privateTerms = /verdigris|co-?founder|head of business|slack_id|U02TBQDUR|\b(?:mark|jon|josh|seren|jimit)\b|tennis|payroll|investor update|board deck/i;

test('core banned patterns are data that merges the three earlier lists', async () => {
  const system = await load('src/voice-system.json');
  const banned = system.banned_patterns;
  assert.ok(banned, 'voice-system.json needs banned_patterns');
  assert.deepEqual(banned.sources.map((source) => source.id).sort(), ['finance-ai-profile', 'humanizer-catalog', 'thomas-voice-lint'].sort());
  assert.ok(banned.patterns.length >= 20);
  const ids = new Set();
  for (const entry of banned.patterns) {
    for (const key of ['id', 'name', 'pattern', 'flags', 'lint_id', 'severity', 'sources']) assert.ok(entry[key] !== undefined, `${entry.id} needs ${key}`);
    assert.ok(!ids.has(entry.id), `duplicate ${entry.id}`);
    ids.add(entry.id);
    assert.doesNotThrow(() => new RegExp(entry.pattern, entry.flags), entry.id);
    for (const source of entry.sources) assert.ok(banned.sources.some((s) => s.id === source), `${entry.id} cites unknown source ${source}`);
  }
  assert.equal(bannedPatterns().length, banned.patterns.length, 'lint.mjs reads every pattern from the data');
});

test('the core lint catches one pattern from each earlier list', () => {
  for (const [text, id] of [
    ['At its core, the build passed.', 'voice.ai-cadence'],
    ['It is not a tool, it is a habit. The build passed.', 'voice.ai-cadence'],
    ['The build passed. Let me know if you need anything.', 'voice.chatbot-artifact'],
    ['We will delve into the build. The build passed.', 'voice.ai-writing'],
    ['The build passed in order to ship.', 'voice.ai-writing'],
    ['The build serves as proof. The build passed.', 'voice.ai-writing'],
    ['The build passed!', 'voice.ai-writing'],
    ['In summary, the build passed.', 'voice.ai-cadence'],
  ]) assert.ok(lintDraft(text).failures.some((f) => f.id === id), `${id} expected for: ${text}`);
  assert.equal(lintDraft('The build passed. I still need to check the live page.').passed, true);
});

test('every positive specimen passes the core lint', async () => {
  const system = await load('src/voice-system.json');
  for (const spec of system.specimens.filter((s) => s.polarity === 'positive')) {
    const result = lintDraft(spec.text, spec.profile ? { profile: spec.profile } : {});
    assert.equal(result.passed, true, `${spec.id}: ${JSON.stringify(result.failures)}`);
  }
});

test('LinkedIn profile composes the v2 dimensions and states its rules', async () => {
  const system = await load('src/voice-system.json');
  const profile = (system.profiles || []).find((p) => p.id === 'linkedin');
  assert.ok(profile, 'profiles needs linkedin');
  for (const key of ['name', 'status', 'job', 'context', 'length', 'required', 'avoid', 'structures', 'checks', 'banned_patterns', 'decisions', 'sources', 'overlay', 'test_ids']) assert.ok(profile[key], `linkedin needs ${key}`);
  assert.equal(profile.context.platform, 'linkedin');
  assert.equal(profile.context.form, 'post');
  for (const [dimension, value] of Object.entries(profile.context)) assert.ok(system.dimensions[dimension].values.includes(value), `${dimension}=${value}`);
  assert.ok(system.platforms.some((p) => p.id === profile.context.platform));
  const text = JSON.stringify(profile).toLowerCase();
  for (const phrase of ['hashtag', 'closing question', 'title', 'years of experience', 'lesson', 'specific observation', 'teammate', 'article']) assert.ok(text.includes(phrase), `linkedin profile must state: ${phrase}`);
  assert.doesNotMatch(JSON.stringify(profile), privateTerms);
  assert.ok(system.tests.some((t) => t.id === 'profile.linkedin'));
});

test('LinkedIn profile records how each source conflict was resolved', async () => {
  const system = await load('src/voice-system.json');
  const profile = system.profiles.find((p) => p.id === 'linkedin');
  assert.deepEqual(profile.sources.map((s) => s.id).sort(), ['archived-linkedin-transformer', 'company-linkedin-recipe', 'voice-tuner-linkedin-mix'].sort());
  for (const topic of ['closing-question', 'hashtags', 'length', 'credentials', 'structure', 'company-narrative']) {
    const decision = profile.decisions.find((d) => d.topic === topic);
    assert.ok(decision && decision.decision && decision.sources.length >= 2, `decision needed: ${topic}`);
  }
  assert.match(profile.overlay, /stricter/i);
});

test('LinkedIn lint catches each profile rule', () => {
  const good = 'A team spent two weeks on a dashboard that four people opened.\n\nThe usage log had the answer the whole time. Nobody had looked at it.';
  assert.equal(lintDraft(good, { profile: 'linkedin' }).passed, true, JSON.stringify(lintDraft(good, { profile: 'linkedin' }).failures));
  for (const [bad, id] of [
    [`${good}\n\n#Leadership #AI`, 'linkedin.hashtag'],
    [`${good}\n\nWhat has your experience been?`, 'linkedin.closing-question'],
    [`As a founder with 15 years of experience, I see this often.\n\n${good}`, 'linkedin.credential'],
    [`${good}\n\nThe lesson: look at the log first.`, 'linkedin.lesson-sentence'],
    [`${good}\n\nComment below and follow for more.`, 'linkedin.call-to-action'],
    [`${good}\n\n${'More detail. '.repeat(120)}`, 'linkedin.length'],
  ]) assert.ok(lintDraft(bad, { profile: 'linkedin' }).failures.some((f) => f.id === id), `${id} expected`);
  assert.equal(lintDraft(`${good}\n\n#Leadership`).failures.some((f) => f.id === 'linkedin.hashtag'), false, 'profile rules apply only with the profile');
  assert.ok(lintDraft(good, { profile: 'unknown' }).failures.some((f) => f.id === 'contract.unknown-profile'));
});

test('LinkedIn specimens: a worked example passes and a near miss breaks several rules', async () => {
  const system = await load('src/voice-system.json');
  const specs = system.specimens.filter((s) => s.profile === 'linkedin');
  const positive = specs.filter((s) => s.polarity === 'positive');
  const negative = specs.filter((s) => s.polarity === 'negative');
  assert.equal(positive.length, 1);
  assert.equal(negative.length, 1);
  assert.equal(lintDraft(positive[0].text, { profile: 'linkedin' }).passed, true);
  assert.equal(positive[0].provenance.source_class, 'synthetic');
  const ids = new Set(lintDraft(negative[0].text, { profile: 'linkedin' }).failures.map((f) => f.id));
  assert.ok(ids.size >= 4, `near miss should break at least 4 rules, broke ${[...ids]}`);
  for (const spec of specs) assert.doesNotMatch(spec.text, privateTerms);
});

test('"the answer" in plain prose is not a chatbot phrase, but a sentence-start opener is', () => {
  assert.equal(lintDraft('The log had the answer the whole time.').passed, true);
  assert.ok(lintDraft('Good point. The answer: ship it.').failures.some((f) => f.id === 'voice.chatbot-artifact'));
});

test('an allow pattern cancels only the match it covers, and every match is checked', () => {
  for (const text of [
    'Other comprehensive income rose. Our rollout plan showcases the vendor journey.',
    'The vendor showcased a tool. Enhanced credit terms apply.',
    'The firm serves as agent. The new hire serves as a mascot for the cause.',
    'Crucially, the build passed.',
    'The line runs North–South.',
    'Shipped ✔ today.',
  ]) assert.equal(lintDraft(text).passed, false, text);
  assert.equal(lintDraft('Other comprehensive income rose 4%.').passed, true);
  assert.equal(lintDraft('The bank serves as agent for the loan.').passed, true);
});

test('LinkedIn rules see normalized text and catch common variants', () => {
  const body = 'A team spent two weeks on a dashboard that four people opened.\n\nThe usage log had the answer the whole time.';
  for (const [tail, id] of [
    ['\n\nHere’s what you can do next time.', 'linkedin.lesson-sentence'],
    ['\n\nKey\ntakeaway: look first.', 'linkedin.lesson-sentence'],
    ['\n\nWhat would you do?\nhttps://example.com/post', 'linkedin.closing-question'],
    ['\n\nHe asked, “Why?”', 'linkedin.closing-question'],
    ['\n\nAs CEO of a startup, I see this.', 'linkedin.credential'],
    ['\n\nI have 20 years in the field.', 'linkedin.credential'],
    ['\n\nTwo decades in energy taught me this.', 'linkedin.credential'],
  ]) assert.ok(lintDraft(body + tail, { profile: 'linkedin' }).failures.some((f) => f.id === id), `${id}: ${tail}`);
  for (const tail of ['\n\nThe lesson plan for new hires changed.', '\n\nThe crew was thrilled to see it work.', '\n\nTheir thoughts? Mostly cost. The rest was noise.']) {
    const r = lintDraft(body + tail, { profile: 'linkedin' });
    assert.equal(r.passed, true, `${tail}: ${JSON.stringify(r.failures)}`);
  }
  assert.equal(lintDraft('x'.repeat(1400) + '🙂'.repeat(50), { profile: 'linkedin' }).failures.some((f) => f.id === 'linkedin.length'), false, 'length counts characters, not UTF-16 units');
  assert.equal(lintDraft(body, { profile: null }).passed, true, 'a null profile means no profile');
});

test('LinkedIn length counts the real post, including line breaks and spaces', () => {
  const paragraph = `${'Short line of text. '.repeat(5).trim()}\n\n`;
  let post = '';
  while ([...post].length < 1590) post += paragraph;
  post = [...post].slice(0, 1590).join('');
  assert.equal([...post].length, 1590);
  const failure = lintDraft(post, { profile: 'linkedin' }).failures.find((f) => f.id === 'linkedin.length');
  assert.ok(failure, 'a 1,590-character post is over the 1,500 limit');
  assert.match(failure.message, /1590 characters/);
});

test('authorization claims are blocked, but factual business events pass', () => {
  for (const text of [
    'We signed our first utility customer in March.',
    'We signed two new partners this quarter.',
    'We committed the fix on Tuesday.',
    'The board approved the budget in June.',
    'We signed our first utility customer in March.',
    'We signed a new partner who runs a large data center.',
  ]) {
    const r = lintDraft(text);
    assert.equal(r.failures.some((f) => f.id === 'boundary.authorization-claim'), false, `${text} ${JSON.stringify(r.failures)}`);
  }
  for (const text of [
    'We signed the contract.',
    'I signed off on the budget.',
    'Thomas committed to the deadline.',
    'I approve the invoice.',
    'We have authorized the payment.',
    'We signed a two-year contract with Acme.',
    'I signed the new lease.',
    'We signed our new master services agreement.',
  ]) assert.ok(lintDraft(text).failures.some((f) => f.id === 'boundary.authorization-claim'), text);
});

test('a closing question followed by hashtags or a link is still a closing question', () => {
  const body = 'A team spent two weeks on a dashboard that four people opened.\n\nThe usage log had the answer the whole time.';
  for (const tail of ['\n\nWhat would you do? #Leadership', '\n\nWhat would you do? #Leadership #AI', '\n\nWhat would you do?\n#Leadership', '\n\nWhat would you do? https://example.com/x #AI']) {
    const ids = lintDraft(body + tail, { profile: 'linkedin' }).failures.map((f) => f.id);
    assert.ok(ids.includes('linkedin.closing-question'), `${JSON.stringify(tail)}: ${ids}`);
  }
  for (const tail of ['\n\nRead it: https://www.linkedin.com/share?url=https://example.com/post', '\n\nRead it: https://l.co/r?u=https://example.com/post #metering']) assert.equal(lintDraft(body + tail, { profile: 'linkedin' }).failures.some((f) => f.id === 'linkedin.closing-question'), false, `a ? inside a URL is not a question: ${tail}`);
  const r = lintDraft(`${body}\n\nHe asked why. #notaquestion`, { profile: 'linkedin' });
  assert.equal(r.failures.some((f) => f.id === 'linkedin.closing-question'), false, 'a hashtag alone is not a question');
});
