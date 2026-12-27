import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanTranscriptLocally,
  sanitizeTextForSpeech,
  shouldAllowSpokenSymbols,
} from './voiceFlow';

test('shouldAllowSpokenSymbols stays false by default and turns true only when asked', () => {
  assert.equal(shouldAllowSpokenSymbols('How do I fix blurry display scaling?'), false);
  assert.equal(shouldAllowSpokenSymbols('Read the screen settings'), false);
  assert.equal(shouldAllowSpokenSymbols('Read the exact symbols in that line'), true);
  assert.equal(shouldAllowSpokenSymbols('Please spell it out character by character'), true);
  assert.equal(shouldAllowSpokenSymbols('Include the punctuation and spaces'), true);
});

test('sanitizeTextForSpeech removes markdown, tags, technical symbols, emojis, and extra spaces', () => {
  const input =
    '[STEP:1/2] [BOX:10,20,30,40] **Display & Scale** — set `1920 × 1080`   |   check #display_settings 🚀 [Docs](https://example.com/guide)';
  const out = sanitizeTextForSpeech(input, false);
  assert.equal(out.includes('**'), false);
  assert.equal(out.includes('`'), false);
  assert.equal(out.includes('['), false);
  assert.equal(out.includes(']'), false);
  assert.equal(out.includes('#'), false);
  assert.equal(out.includes('_'), false);
  assert.equal(out.includes('|'), false);
  assert.equal(out.includes('🚀'), false);
  assert.equal(out.includes('https://'), false);
  assert.match(out, /1920 by 1080/);
  assert.match(out, /display settings/);
  assert.match(out, /Docs/);
  assert.equal(/\s{2,}/.test(out), false);
});

test('sanitizeTextForSpeech keeps symbols when explicitly requested', () => {
  const out = sanitizeTextForSpeech('[BOX:1,2,3,4] a_b * c', true);
  assert.equal(out.includes('[BOX:'), false); // Internal overlay tags never spoken
  assert.equal(out, 'a_b * c');
});

test('cleanTranscriptLocally removes fillers and applies full-clause self-corrections', () => {
  const r1 = cleanTranscriptLocally('um open chrome no actually open display settings');
  assert.equal(r1.cleanedText, 'Open display settings');
  assert.equal(r1.hadCorrection, true);

  const r2 = cleanTranscriptLocally('turn on night light scratch that check display scaling');
  assert.equal(r2.cleanedText, 'Check display scaling');
  assert.equal(r2.hadCorrection, true);
});

test('cleanTranscriptLocally applies inline value and phrase replacements', () => {
  const r1 = cleanTranscriptLocally('change the scale to 150 percent wait sorry make it 125 percent');
  assert.equal(r1.cleanedText, 'Change the scale to 125 percent');
  assert.equal(r1.hadCorrection, true);

  const r2 = cleanTranscriptLocally('how do I fix uh the audio no the screen scaling');
  assert.equal(r2.cleanedText, 'How do I fix the screen scaling');
  assert.equal(r2.hadCorrection, true);

  const r3 = cleanTranscriptLocally('turn on HDR I mean turn on night light');
  assert.equal(r3.cleanedText, 'Turn on night light');
  assert.equal(r3.hadCorrection, true);
});

test('cleanTranscriptLocally leaves clean sentences intact without false corrections', () => {
  const r = cleanTranscriptLocally('What settings can I see right now?');
  assert.equal(r.cleanedText, 'What settings can I see right now?');
  assert.equal(r.hadCorrection, false);

  const r2 = cleanTranscriptLocally('Why is there no sound coming from my speakers?');
  assert.equal(r2.cleanedText, 'Why is there no sound coming from my speakers?');
  assert.equal(r2.hadCorrection, false);
});

test('cleanTranscriptLocally collapses stuttered repeated words', () => {
  const r = cleanTranscriptLocally('check the the display resolution');
  assert.equal(r.cleanedText, 'Check the display resolution');
  assert.equal(r.hadCorrection, true);
});
