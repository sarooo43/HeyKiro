/**
 * Wispr Flow-style voice post-processing & symbol-free speech normalization.
 *
 * Pure module (zero DOM/network dependencies) so both browser preview,
 * Express server, and unit tests share the exact same behavior.
 */

const ALLOW_SYMBOLS_PATTERNS: RegExp[] = [
  /\b(read|say|speak|pronounce|include|show|list)\b.*\b(symbol|symbols|punctuation|character|characters|spaces?|whitespace|markdown|syntax|backtick|asterisk|slash|underscore|bracket|colon|semicolon|hashtag|percent sign)\b/i,
  /\b(spell(\s+it)?\s+out|character\s+by\s+character|letter\s+by\s+letter|verbatim|exact\s+(text|characters|code|string|punctuation|symbols))\b/i,
  /\bwith\s+(the\s+)?(symbols|punctuation|spaces|formatting)\b/i,
  /\bwhat\s+(symbol|punctuation|character)\b/i,
];

/**
 * Returns true only when the user explicitly asked HeyKiro to pronounce or
 * spell out symbols, punctuation, formatting, or exact spacing.
 */
export function shouldAllowSpokenSymbols(userPrompt?: string): boolean {
  if (!userPrompt) return false;
  const trimmed = userPrompt.trim();
  if (!trimmed) return false;
  return ALLOW_SYMBOLS_PATTERNS.some((rx) => rx.test(trimmed));
}

/**
 * Removes markdown, spatial action tags, emojis, code/technical symbols, and
 * extra whitespace before passing text to any TTS engine so HeyKiro speaks
 * naturally like Wispr Flow instead of reading out "asterisk", "slash",
 * "underscore", or repeated spaces.
 *
 * Normal sentence pauses (period, comma, question mark, exclamation mark,
 * apostrophe) are preserved silently for natural intonation.
 */
export function sanitizeTextForSpeech(rawText: string, allowSymbols = false): string {
  const base = rawText
    // Always strip internal spatial overlay tags so they are never read aloud
    .replace(/\[POINT:[^\]]*\]/g, ' ')
    .replace(/\[BOX:[^\]]*\]/g, ' ')
    .replace(/\[STEP:[^\]]*\]/g, ' ');

  if (allowSymbols) {
    return base.replace(/[ \t]{2,}/g, ' ').replace(/\n+/g, ' ').trim();
  }

  let text = base
    // Remove fenced code blocks' triple backticks while keeping simple readable labels
    .replace(/```[a-zA-Z0-9_-]*\s*/g, ' ')
    .replace(/```/g, ' ')
    // Turn markdown links [Label](url) into just Label
    .replace(/\[([^\]]+)\]\((?:https?:\/\/|mailto:)[^)]+\)/gi, '$1')
    // Replace bare URLs with a clean spoken placeholder
    .replace(/https?:\/\/(?:www\.)?([^/\s]+)[^\s]*/gi, '$1')
    // Strip HTML/XML tags
    .replace(/<[^>]+>/g, ' ')
    // Strip emojis and pictographs
    .replace(/\p{Extended_Pictographic}/gu, ' ')
    // Strip markdown heading, blockquote, and list markers at line starts
    .replace(/^\s*(?:#{1,6}|>+|-|\*|\+|•)\s+/gm, '')
    // Strip inline markdown wrappers while keeping inner text
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    // Humanize common screen/UI math and dimension separators
    .replace(/(\d+)\s*[×xX]\s*(\d+)/g, '$1 by $2')
    .replace(/\s*→\s*|\s*=>\s*|\s*->\s*/g, ', ')
    // Convert technical connectors inside identifiers to spaces
    .replace(/([a-zA-Z0-9])[_/\\|+]+([a-zA-Z0-9])/g, '$1 $2')
    // Replace visual bullets/dividers/dashes with subtle pauses
    .replace(/[·•|—–]/g, ', ')
    // Remove remaining stray symbols that TTS engines pronounce aloud
    .replace(/[*#_~^`[\]{}<>\\/=+$€£¥@&;:"]/g, ' ')
    // Convert hyphenated double dashes and standalone hyphens to spaces
    .replace(/-{2,}/g, ', ')
    .replace(/(^|\s)-(?=\s|$)/g, ' ')
    // Clean up orphaned or duplicated punctuation and extra whitespace
    .replace(/\(\s*\)/g, ' ')
    .replace(/[()]/g, ' ')
    .replace(/\s+([,.?!])/g, '$1')
    .replace(/([,.?!])\s*([,.?!])+/g, '$1')
    .replace(/^\s*[,.\s]+/, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Remove trailing lone comma
  text = text.replace(/,\s*$/, '').trim();
  return text;
}

export interface FlowCleanupResult {
  rawText: string;
  cleanedText: string;
  hadCorrection: boolean;
  removedSummary: string;
  engine: 'ai' | 'local';
}

const FILLER_REGEX =
  /\b(?:um+|uh+|uhh+|erm+|hmm+|ah+|er+|like(?=\s+(?:um+|uh+|the|a|an|to|I|we|you|turn|open|set|change|make|check|show|fix))|you know|sort of|kind of(?=\s+(?:um|uh)))\b[,]?\s*/gi;

const FULL_RESET_MARKERS =
  /\b(?:scratch that|forget that|never\s?mind that|start over|disregard that|delete that|cancel that)\b[,.!?\s]*/i;

const CORRECTION_MARKER_REGEX =
  /[,;\s]*(?:\b(?:no wait|wait no|wait sorry|sorry wait|oops no|oops sorry|oops I mean|oops I meant|oops|oh wait|oh sorry|no actually|actually no|sorry I mean|I mean|I meant|sorry make that|no make that|make that|make it|never\s?mind|actually|rather|correction)\b[,:\s]+|\b(?:no|sorry)\b[,:\s]+(?=(?:the|a|an|my|this|that|make|set|turn|open|check|use|change|put|give|show|fix|point|enable|disable|run|write|send|\d)\b))/gi;

function collapseImmediateRepeats(input: string): string {
  // Collapse stutters like "the the", "I I", "to to"
  return input.replace(/\b([a-zA-Z]+)\s+\1\b/gi, '$1');
}

function finalizeSentence(text: string): string {
  const collapsed = text
    .replace(/\s+([,.?!])/g, '$1')
    .replace(/([,.?!]){2,}/g, '$1')
    .replace(/^\s*[,.\s-]+/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!collapsed) return '';
  return collapsed.charAt(0).toUpperCase() + collapsed.slice(1);
}

/**
 * Finds the best anchor index inside `before` where `after` restarts a phrase
 * or swaps a value/noun (e.g. "change scale to 150 percent" + "125 percent" ->
 * "change scale to 125 percent", or "turn on HDR" + "turn on night light" ->
 * "turn on night light").
 */
function mergeSelfCorrection(before: string, after: string): string {
  const cleanBefore = before.replace(/[,.\s]+$/, '').trim();
  const cleanAfter = after.replace(/^[,.\s]+/, '').trim();
  if (!cleanAfter) return cleanBefore;
  if (!cleanBefore) return cleanAfter;

  const beforeWords = cleanBefore.split(/\s+/);
  const afterWords = cleanAfter.split(/\s+/);

  const norm = (w: string) => w.toLowerCase().replace(/[^a-z0-9]/g, '');
  const firstAfter = norm(afterWords[0]);

  // 1. If the replacement begins with a word that already appeared in `before`
  //    (e.g. "turn on HDR [I mean] turn on night light" or
  //     "how do I fix the audio [no] the screen scaling"), splice from that word.
  if (firstAfter && !['the', 'a', 'an'].includes(firstAfter)) {
    for (let i = beforeWords.length - 1; i >= 0; i--) {
      if (norm(beforeWords[i]) === firstAfter) {
        return [...beforeWords.slice(0, i), ...afterWords].join(' ');
      }
    }
  } else if (firstAfter && afterWords.length >= 2) {
    // For articles ("the", "a", "an"), match the last occurrence in the trailing window
    const startIdx = Math.max(0, beforeWords.length - Math.max(afterWords.length + 2, 4));
    for (let i = beforeWords.length - 1; i >= startIdx; i--) {
      if (norm(beforeWords[i]) === firstAfter) {
        return [...beforeWords.slice(0, i), ...afterWords].join(' ');
      }
    }
  }

  // 2. If replacement is a numeric/unit swap (e.g. "set scale to 150 percent" + "125 percent"
  //    or "remind me at 3pm" + "4pm"), replace from the last numeric token in `before`.
  if (/^\d/.test(afterWords[0])) {
    for (let i = beforeWords.length - 1; i >= 0; i--) {
      if (/^\d/.test(beforeWords[i])) {
        return [...beforeWords.slice(0, i), ...afterWords].join(' ');
      }
    }
  }

  // 3. If the speaker gave a full replacement command with a verb opener or similar length,
  //    replace the whole previous mistaken clause.
  const verbStarters = new Set([
    'open',
    'close',
    'check',
    'turn',
    'set',
    'change',
    'make',
    'show',
    'hide',
    'find',
    'guide',
    'point',
    'run',
    'fix',
    'explain',
    'remind',
    'send',
    'write',
    'search',
    'click',
    'enable',
    'disable',
  ]);
  if (verbStarters.has(firstAfter) || afterWords.length >= beforeWords.length - 1) {
    return cleanAfter;
  }

  // 4. Short tail replacement (e.g. "turn on HDR [actually] Night Light"):
  //    replace the last `afterWords.length` tokens when `before` is longer.
  if (beforeWords.length > afterWords.length) {
    const keepCount = Math.max(1, beforeWords.length - afterWords.length);
    return [...beforeWords.slice(0, keepCount), ...afterWords].join(' ');
  }

  return cleanAfter;
}

/**
 * Deterministic offline Wispr Flow-style transcript cleaner.
 * Strips filler words, stutters, and immediately corrected speech mistakes so
 * only the user's final intended message is kept.
 */
export function cleanTranscriptLocally(rawText: string): FlowCleanupResult {
  const original = rawText.trim();
  if (!original) {
    return {
      rawText: original,
      cleanedText: '',
      hadCorrection: false,
      removedSummary: '',
      engine: 'local',
    };
  }

  let working = original;
  let hadCorrection = false;
  const reasons: string[] = [];

  // 1. Handle hard reset markers ("scratch that", "forget that", "never mind that")
  if (FULL_RESET_MARKERS.test(working)) {
    const parts = working.split(FULL_RESET_MARKERS);
    const tail = parts[parts.length - 1]?.trim() ?? '';
    if (tail) {
      working = tail;
      hadCorrection = true;
      reasons.push('dropped earlier mistake');
    } else {
      working = '';
      hadCorrection = true;
      reasons.push('cancelled phrase');
    }
  }

  // 2. Remove filler words before resolving self-corrections
  const withoutFillers = working.replace(FILLER_REGEX, '');
  if (withoutFillers.replace(/\s+/g, ' ').trim() !== working.replace(/\s+/g, ' ').trim()) {
    hadCorrection = true;
    reasons.push('removed fillers');
    working = withoutFillers;
  }

  // 3. Iteratively resolve inline self-correction markers ("wait no", "actually", "I mean", etc.)
  const matches = Array.from(working.matchAll(CORRECTION_MARKER_REGEX));
  if (matches.length > 0) {
    // Process left-to-right folding each correction onto the running phrase
    let currentBefore = working.slice(0, matches[0].index ?? 0);
    for (let i = 0; i < matches.length; i++) {
      const m = matches[i];
      const afterStart = (m.index ?? 0) + m[0].length;
      const afterEnd = i + 1 < matches.length ? (matches[i + 1].index ?? working.length) : working.length;
      const segmentAfter = working.slice(afterStart, afterEnd);
      currentBefore = mergeSelfCorrection(currentBefore, segmentAfter);
    }
    working = currentBefore;
    hadCorrection = true;
    reasons.push('applied speech correction');
  }

  // 4. Collapse stutters ("the the" -> "the")
  const noRepeats = collapseImmediateRepeats(working);
  if (noRepeats !== working) {
    hadCorrection = true;
    reasons.push('removed repeat');
    working = noRepeats;
  }

  const cleanedText = finalizeSentence(working);

  return {
    rawText: original,
    cleanedText,
    hadCorrection,
    removedSummary: Array.from(new Set(reasons)).join(' · '),
    engine: 'local',
  };
}

/**
 * Cleans raw STT output using the server-side Wispr Flow cleanup endpoint when
 * available, falling back seamlessly to the local deterministic cleaner.
 */
export async function cleanupVoiceTranscript(
  rawText: string,
  enabled = true
): Promise<FlowCleanupResult> {
  const trimmed = rawText.trim();
  if (!trimmed || !enabled) {
    return {
      rawText: trimmed,
      cleanedText: trimmed,
      hadCorrection: false,
      removedSummary: '',
      engine: 'local',
    };
  }

  try {
    const resp = await fetch('/api/voice/cleanup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transcript: trimmed }),
    });
    if (resp.ok) {
      const data = (await resp.json()) as {
        cleanedText?: string;
        hadCorrection?: boolean;
        removedSummary?: string;
      };
      if (typeof data.cleanedText === 'string' && data.cleanedText.trim()) {
        return {
          rawText: trimmed,
          cleanedText: data.cleanedText.trim(),
          hadCorrection: Boolean(data.hadCorrection),
          removedSummary: data.removedSummary?.trim() || '',
          engine: 'ai',
        };
      }
    }
  } catch {
    // Offline or network hiccup — use deterministic local cleaner
  }

  return cleanTranscriptLocally(trimmed);
}
