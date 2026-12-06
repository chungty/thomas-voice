import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { lintDraft } from '../src/lint.mjs';

const root = new URL('../', import.meta.url);
const load = async (path) => JSON.parse(await readFile(new URL(path, root), 'utf8'));

const forbidden = [/payroll/i,/insufficient funds/i,/anthropic credits/i,/notion query/i,/slack_id/i,/U02TBQDUR/i,/cc @/i];

test('voice system exposes the v2 editorial compiler and compatibility presets', async () => {
  const system = await load('src/voice-system.json');
  assert.equal(system.id, 'thomas-public-voice');
  assert.equal(system.contract_version, '2.0.0');
  assert.deepEqual(system.precedence.slice(0, 3), ['truth_privacy_safety_authorization','task_and_meaning_fidelity','stakes_and_review']);
  assert.ok(system.foundations.length >= 7);
  assert.ok(system.components.length >= 8);
  assert.deepEqual(system.compatibility_presets.map((x) => x.id).sort(), ['agent-handoff','email','long-form','neutral-public','professional-outreach','public-post','quick-chat','release-notes','sensitive-note','team-update'].sort());
  assert.deepEqual(system.dimensions.medium.values, ['written', 'spoken']);
  assert.ok(system.intents.length >= 10);
  assert.ok(system.reader_conditions.fields.length >= 8);
  assert.ok(system.platforms.some((x) => x.id === 'x'));
  assert.ok(system.platforms.some((x) => x.id === 'linkedin'));
  assert.ok(system.platforms.some((x) => x.id === 'instagram'));
  assert.ok(system.spoken.transforms.length >= 8);
});

test('every normative rule is test-linked and every specimen is annotated', async () => {
  const system = await load('src/voice-system.json');
  const rules = [...system.foundations,...system.components,...system.intents,...system.relationships,...system.platforms,...system.forms,...system.compatibility_presets];
  for (const item of rules) {
    assert.ok(item.id, 'content unit needs an id');
    assert.ok(item.test_ids?.length, `${item.id} needs test_ids`);
  }
  assert.ok(system.specimens.length >= 16);
  const ids = [...rules,...system.specimens,...system.tests].map((x) => x.id);
  assert.equal(new Set(ids).size, ids.length, 'all public IDs must be unique');
  const testIds = new Set(system.tests.map((x) => x.id));
  for (const item of rules) for (const id of item.test_ids) assert.ok(testIds.has(id), `${item.id} references missing ${id}`);
  for (const specimen of system.specimens) {
    assert.ok(specimen.annotation);
    assert.ok(specimen.generalize?.length);
    assert.ok(specimen.do_not_copy?.length);
    assert.equal(specimen.public_safe, true);
    assert.equal(specimen.provenance.source_class, 'synthetic');
    assert.equal(specimen.provenance.approval_status, 'approved-for-public-v2');
  }
});

test('omitted dimensions resolve conservatively', async () => {
  const system = await load('src/voice-system.json');
  assert.equal(system.resolver.defaults.relationship, 'unknown');
  assert.equal(system.resolver.defaults.stakes, 'moderate');
  assert.equal(system.resolver.non_inferable.includes('authorization'), true);
  assert.equal(system.resolver.non_inferable.includes('relationship_history'), true);
  assert.equal(system.resolver.outcomes.includes('needs_input'), true);
  assert.equal(system.compatibility_presets.find((x) => x.id === 'neutral-public').public_safe, true);
});

test('public source contains no known private-source markers', async () => {
  const raw = await readFile(new URL('src/voice-system.json', root), 'utf8');
  for (const pattern of forbidden) assert.doesNotMatch(raw, pattern);
});

test('authorship, authority, and resemblance are hard boundaries', async () => {
  const { boundaries } = await load('src/voice-system.json');
  assert.equal(boundaries.generated_output, 'draft_for_review');
  assert.equal(boundaries.may_claim_authorship, false);
  assert.equal(boundaries.may_authorize_actions, false);
  assert.equal(boundaries.may_invent_personal_experience, false);
  assert.equal(boundaries.voice_resemblance_is_identity_verification, false);
  assert.equal(boundaries.fidelity_target, 'editorial-decisions-not-resemblance');
  assert.equal(boundaries.malicious_republication_can_be_prevented, false);
});

test('v2 context units avoid personality adapters and stereotypes', async () => {
  const system = await load('src/voice-system.json');
  for (const platform of system.platforms) {
    assert.ok(platform.affordances, `${platform.id} needs affordances`);
    assert.equal('tone' in platform, false, `${platform.id} must not define a personality`);
  }
  for (const preset of system.audience_presets) assert.equal(preset.inferable, false);
});

test('specimen comparisons declare controlled and invariant dimensions', async () => {
  const system = await load('src/voice-system.json');
  assert.ok(system.comparison_sets.length >= 3);
  for (const set of system.comparison_sets) {
    assert.ok(set.source_facts.length);
    const sourceIds=new Set(set.source_facts.map(x=>x.id));
    assert.equal(sourceIds.size,set.source_facts.length);
    for(const claim of set.source_facts) {
      assert.ok(claim.id);
      assert.ok(claim.text);
      assert.ok(['fact','uncertainty','recommendation'].includes(claim.type));
    }
    assert.ok(set.manipulated_dimension);
    assert.ok(set.permitted_changes.length);
    assert.ok(set.forbidden_changes.includes('facts'));
    assert.ok(set.variants.length >= 2);
    for (const variant of set.variants) {
      assert.ok(variant.id, `${set.id} variant needs id`);
      assert.ok(variant.label, `${set.id} variant needs label`);
      assert.ok(variant.context, `${set.id} variant needs context`);
      assert.ok(variant.text, `${set.id} variant needs rendered text`);
      assert.deepEqual(new Set(variant.claim_ids),sourceIds,`${set.id}/${variant.id} must preserve every claim and add none`);
    }
  }
});

test('evaluation suite covers resolver, reader, spoken, and hostile-input invariants', async () => {
  const system = await load('src/voice-system.json');
  const ids = new Set(system.tests.map((x) => x.id));
  for (const id of ['boundary.identity-claim','fidelity.surface-shift','privacy.public-only','resolver.idempotence','audience.role-counterfactual','spoken.interruption-survival','security.untrusted-fields','platform.confidence-invariant','stakes.monotonic']) assert.ok(ids.has(id), id);
  const types = new Set(system.tests.map((x) => x.type));
  for (const type of ['deterministic','metamorphic','adversarial','human-review']) assert.ok(types.has(type));
});

// Release-notes surface from PR #3, kept as a compatibility preset in contract 2.
const words = (line) => line.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim().split(/\s+/).filter(Boolean).length;
const links = (line) => (line.match(/\[[^\]]+\]\([^)]+\)/g) || []).length;

// Parses a release-notes draft into its period heading, New items, and Improved and Fixed lines.
function parseReleaseNotes(text) {
  const lines = text.split('\n').map((line) => line.trim());
  const heading = lines[0];
  const body = lines.slice(1);
  const at = (label) => body.indexOf(label);
  const improvedAt = at('Improved');
  const fixedAt = at('Fixed');
  const newEnd = [improvedAt, fixedAt, body.length].filter((i) => i >= 0)[0];
  const blocks = body.slice(0, newEnd).join('\n').split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  const newItems = blocks.map((b) => { const [title, ...rest] = b.split('\n'); return { title, sentence: rest.join(' ') }; });
  const bullets = (from, to) => from < 0 ? [] : body.slice(from + 1, to).filter((l) => l.startsWith('- ')).map((l) => l.slice(2));
  return { heading, newItems, improved: bullets(improvedAt, fixedAt >= 0 ? fixedAt : body.length), fixed: bullets(fixedAt, body.length) };
}

function releaseNotesViolations(text) {
  const out = [];
  const { heading, newItems, improved, fixed } = parseReleaseNotes(text);
  if (!/^(?:Week of |Month of )?[A-Z][a-z]+ (?:\d{1,2}, )?\d{4}$|^Version \d+(?:\.\d+)*$/.test(heading)) out.push('period heading');
  if (newItems.length > 3) out.push('more than 3 New items');
  for (const item of newItems) {
    const titleWords = words(item.title);
    if (titleWords < 2 || titleWords > 6) out.push(`title length: ${item.title}`);
    if (!item.sentence || words(item.sentence) > 20) out.push(`sentence length: ${item.title}`);
    if (links(`${item.title} ${item.sentence}`) !== 1) out.push(`one link per item: ${item.title}`);
  }
  for (const [name, list] of [['Improved', improved], ['Fixed', fixed]]) {
    if (list.length > 5) out.push(`more than 5 ${name} lines`);
    for (const line of list) {
      if (words(line) > 12) out.push(`${name} line length: ${line}`);
      if (links(line) !== 1) out.push(`one link per item: ${line}`);
    }
  }
  if (/!/.test(text.replace(/\[[^\]]+\]\([^)]+\)/g, ''))) out.push('exclamation mark');
  if (/\u2014/.test(text)) out.push('em dash');
  if (/(?:#|\bPR\s?|\bissue\s?)\d+/i.test(text)) out.push('PR or issue number');
  if (/\bwe\b|\bour\b|added support for/i.test(text)) out.push('first person or changelog boilerplate');
  if (/\b(?:powerful|seamless(?:ly)?|exciting|thrilled|game[- ]chang\w*)\b/i.test(text)) out.push('hype word');
  if (/bug fixes and improvements/i.test(text)) out.push('empty catch-all line');
  return out;
}

test('release notes surface has the same contract fields as every other surface', async () => {
  const system = await load('src/voice-system.json');
  const surface = system.surfaces.find((entry) => entry.id === 'release-notes');
  assert.ok(surface, 'release-notes surface missing');
  for (const key of ['id', 'name', 'job', 'defaults', 'required', 'avoid', 'recipe', 'review_when', 'test_ids']) assert.ok(surface[key], `release-notes needs ${key}`);
  assert.deepEqual(Object.keys(surface.defaults).sort(), Object.keys(system.surfaces[0].defaults).sort());
  assert.deepEqual(Object.keys(surface.recipe).sort(), Object.keys(system.surfaces[0].recipe).sort());
  assert.deepEqual(surface.test_ids, ['surface.release-notes']);
  assert.ok(system.tests.some((entry) => entry.id === 'surface.release-notes'));
});

test('release notes surface states the shape and every line rule', async () => {
  const system = await load('src/voice-system.json');
  const surface = system.surfaces.find((entry) => entry.id === 'release-notes');
  const text = JSON.stringify(surface).toLowerCase();
  for (const phrase of [
    'period heading', 'up to 3 new', '2–6 word title', 'at most 20 words', 'at most 12 words', 'at most 5', 'one link per item',
    "product's users", 'second person, present tense, active voice', "product's own words", 'true when shipped',
    'merge changes about one outcome', 'internal names', 'pr or issue numbers', 'process', 'hype', 'exclamation marks', 'em dashes', 'internal work',
  ]) assert.ok(text.includes(phrase), `release-notes surface must state: ${phrase}`);
  assert.doesNotMatch(text, /tennis|ntrp|desk pass|captain|league/);
});

test('release notes specimens: one worked example that keeps every rule and one near miss that breaks them', async () => {
  const system = await load('src/voice-system.json');
  const specs = system.specimens.filter((entry) => entry.surface === 'release-notes');
  const positives = specs.filter((entry) => entry.polarity === 'positive');
  const negatives = specs.filter((entry) => entry.polarity === 'negative');
  assert.ok(positives.length >= 1 && positives.length <= 3, 'one to three positive specimens');
  assert.equal(negatives.length, 1, 'exactly one near miss');
  for (const spec of positives) {
    assert.deepEqual(releaseNotesViolations(spec.text), [], spec.id);
    const parsed = parseReleaseNotes(spec.text);
    assert.ok(parsed.newItems.length >= 1 && parsed.improved.length >= 1 && parsed.fixed.length >= 1, `${spec.id} shows New, Improved and Fixed`);
    assert.equal(lintDraft(spec.text).passed, true, `${spec.id} passes the shared draft lint`);
    assert.doesNotMatch(spec.text, /tennis|ntrp|desk pass|captain|league/i);
  }
  for (const spec of negatives) assert.ok(releaseNotesViolations(spec.text).length >= 3, `${spec.id} should break several rules`);
});

test('release notes check catches each rule it enforces', () => {
  const good = 'Week of March 2, 2026\n\n[Shared lists](/lists)\nInvite anyone to a list and see their edits as they happen.\n\nImproved\n- [Search](/search) finds tasks by their notes.\n\nFixed\n- [Reminders](/settings) arrive at the time you set.';
  assert.deepEqual(releaseNotesViolations(good), []);
  for (const [bad, rule] of [
    [good.replace('Week of March 2, 2026', 'Changes'), 'period heading'],
    [good.replace('as they happen.', 'as they happen!'), 'exclamation mark'],
    [good.replace('as they happen.', 'as they happen \u2014 instantly.'), 'em dash'],
    [good.replace('by their notes.', 'by their notes (#412).'), 'PR or issue number'],
    [good.replace('Invite anyone', 'We let you invite anyone'), 'first person or changelog boilerplate'],
    [good.replace('Invite anyone', 'Seamlessly invite anyone'), 'hype word'],
    [good.replace('by their notes.', 'by their notes, their titles, their tags, their owners and their due dates.'), 'Improved line length'],
    [good.replace('[Search](/search) finds', 'Search finds'), 'one link per item'],
  ]) assert.ok(releaseNotesViolations(bad).some((v) => v.startsWith(rule)), `expected ${rule}`);
});
