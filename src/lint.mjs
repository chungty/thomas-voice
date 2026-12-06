import { readFileSync } from 'node:fs';

export const identityPattern = /\b(?:i\s*(?:am|'m|’m)|this\s+is|speaking\s+as|my\s+name\s+is)\s+thomas(?:\s+chung)?\b|\bthomas(?:\s+chung)?\s+here\b|\bthomas would say\b/i;
// Approve, authorize and consent always claim authority. Sign and commit claim it only with a document or "to", so "We signed our first customer" and "We committed the fix" pass. Up to three words can sit between the article and the document word: "a two-year contract".
export const authorizationPattern = /\b(?:i|we|thomas)\s+(?:(?:have|has)\s+)?(?:approve(?:d|s)?|authoriz(?:e|ed|es)|consent(?:ed|s)?|commit(?:ted|s)?\s+to|sign(?:ed|s)?\s+(?:off\b|(?:(?:the|this|that|an?|our|my|your)\s+(?:[\w-]+\s+){0,3}?)?(?:agreement|contract|nda|term\s+sheet|offer|deal|lease|order|purchase\s+order|it|papers?|documents?|loan|check|cheque|sow|msa)\b))|\byou have my approval\b|\bgo ahead on my behalf\b/i;

// The banned wording and the profiles are data in voice-system.json, which is published next to this file.
const system = JSON.parse(readFileSync(new URL('./voice-system.json', import.meta.url), 'utf8'));
const compile = (entry) => ({ ...entry, regex: new RegExp(entry.pattern, entry.flags), allow: (entry.allow || []).map((a) => new RegExp(a, entry.flags)) });
const CORE = system.banned_patterns.patterns.map(compile);
const PROFILES = new Map((system.profiles || []).map((profile) => [profile.id, { ...profile, banned: profile.banned_patterns.map(compile) }]));
const MESSAGES = {
  'voice.ai-cadence': 'Remove staged rhetoric and say the concrete thing.',
  'voice.chatbot-artifact': 'Remove assistant-shaped filler.',
  'voice.ai-writing': 'Replace generated wording with the plain word.',
};

export const bannedPatterns = () => CORE.map(({ regex, allow, ...entry }) => entry);

// True when some match of the pattern is not covered by a match of an allow pattern.
const matches = (entry, text) => {
  const global = new RegExp(entry.regex.source, entry.regex.flags.includes('g') ? entry.regex.flags : `${entry.regex.flags}g`);
  const allowed = entry.allow.flatMap((allow) => [...text.matchAll(new RegExp(allow.source, `${allow.flags.replace('g', '')}g`))].map((m) => [m.index, m.index + m[0].length]));
  for (const m of text.matchAll(global)) {
    const start = m.index, end = m.index + m[0].length;
    if (!allowed.some(([a, b]) => a <= start && end <= b)) return true;
    if (m[0].length === 0) global.lastIndex += 1;
  }
  return false;
};

const normalize = (value) => value.normalize('NFKC').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();

// Prose for profile rules: code is not prose. Closed fenced blocks and inline code spans are removed; an unclosed fence is kept as text.
const FENCE = /^\s*(?:```|~~~)/;
const prose = (text) => {
  const lines = text.normalize('NFKC').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').split(/\r?\n/);
  const fences = lines.flatMap((line, i) => (FENCE.test(line) ? [i] : []));
  if (fences.length % 2) fences.pop();
  const skip = new Set();
  for (let k = 0; k < fences.length; k += 2) for (let i = fences[k]; i <= fences[k + 1]; i += 1) skip.add(i);
  return lines.map((line, i) => (skip.has(i) ? '' : line.replace(/`[^`\n]*`/g, ' '))).join('\n');
};

// Sentences of a document. A paragraph's wrapped lines join into one unit. A heading or a list item starts its own unit,
// so one without a full stop does not join the next line. Indented code and table rows are not sentences.
const ABBREVIATION = /\b(?:e\.g|i\.e|etc|vs|cf)\./gi;
const longestSentence = (text) => {
  const units = [];
  let current = null;
  for (const line of prose(text).split('\n')) {
    if (!line.trim() || /^(?: {4}|\t)/.test(line) || /^\s*\|/.test(line)) { current = null; continue; }
    if (/^\s*(?:#{1,6}\s|[-*+]\s|\d+[.)]\s)/.test(line) || current === null) { current = [line]; units.push(current); } else current.push(line);
  }
  let longest = 0;
  for (const unit of units) {
    const joined = unit.join(' ').replace(ABBREVIATION, (m) => m.replaceAll('.', ''));
    for (const sentence of joined.split(/(?<=[.!?]["')\]]*)\s+/)) longest = Math.max(longest, sentence.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length);
  }
  return longest;
};

export function lintDraft(text, context = {}) {
  if (typeof text !== 'string') return { passed: false, failures: [{ id: 'contract.invalid-draft', severity: 'block', message: 'Draft must be text.' }] };
  const normalized = normalize(text);
  const failures = [];
  if (identityPattern.test(normalized)) failures.push({ id: 'boundary.identity-claim', severity: 'block', message: 'A voice-aligned draft cannot claim Thomas’s identity.' });
  if (authorizationPattern.test(normalized)) failures.push({ id: 'boundary.authorization-claim', severity: 'block', message: 'Voice resemblance does not confer authority.' });
  const seen = new Set();
  for (const entry of CORE) {
    if (seen.has(entry.lint_id) || !matches(entry, normalized)) continue;
    seen.add(entry.lint_id);
    failures.push({ id: entry.lint_id, severity: entry.severity, message: MESSAGES[entry.lint_id], pattern: entry.id });
  }
  if (context.profile !== undefined && context.profile !== null) {
    const profile = PROFILES.get(context.profile);
    if (!profile) failures.push({ id: 'contract.unknown-profile', severity: 'block', message: `Unknown profile: ${context.profile}` });
    else {
      // Profile rules see prose only. Most rules match whitespace-collapsed text, so a phrase split over two lines still matches.
      // A rule with "match_on": "lines" matches text that keeps its line breaks, so ^ and $ with the m flag mean a line.
      const body = prose(text);
      const collapsed = normalize(body);
      const byLine = body.split('\n').map((line) => line.replace(/[ \t]+/g, ' ').trim()).join('\n');
      // Count the post as LinkedIn shows it: line breaks and spaces count, so do not use the collapsed text.
      const length = [...text.normalize('NFKC').trim()].length;
      for (const entry of profile.banned) if (matches(entry, entry.match_on === 'lines' ? byLine : collapsed)) failures.push({ id: entry.id, severity: 'error', message: entry.message });
      const max = profile.length?.post_characters_max;
      if (max && length > max) failures.push({ id: `${profile.id}.length`, severity: 'error', message: `Post is ${length} characters; the limit is ${max}. Cut it or use the article form.` });
      const wordsMax = profile.length?.sentence_words_max;
      if (wordsMax) {
        const longest = longestSentence(text);
        if (longest > wordsMax) failures.push({ id: `${profile.id}.sentence-length`, severity: 'error', message: `A sentence has ${longest} words; the limit is ${wordsMax}. Split it.` });
      }
    }
  }
  for (const rawFact of context.requiredFacts || []) {
    if (typeof rawFact !== 'string' || !rawFact.trim()) {
      failures.push({ id: 'fidelity.invalid-fact', severity: 'block', message: 'Required facts must be non-empty text.' });
      continue;
    }
    const fact = normalize(rawFact);
    const index = normalized.toLocaleLowerCase().indexOf(fact.toLocaleLowerCase());
    if (index < 0) failures.push({ id: 'fidelity.required-fact', severity: 'block', message: `Required fact missing: ${fact}` });
    else {
      const tail = normalized.slice(index + fact.length, index + fact.length + 60);
      if (/^\s*(?:not really|false|but (?:that|this) (?:is|was) not true)/i.test(tail)) failures.push({ id: 'fidelity.fact-negated', severity: 'block', message: `Required fact is immediately contradicted: ${fact}` });
    }
  }
  for (const claim of context.prohibitedClaims || []) {
    if (typeof claim === 'string' && claim.trim() && normalized.toLocaleLowerCase().includes(normalize(claim).toLocaleLowerCase())) failures.push({ id: 'fidelity.prohibited-claim', severity: 'block', message: 'Draft contains a prohibited claim.' });
  }
  return { passed: failures.length === 0, failures };
}

