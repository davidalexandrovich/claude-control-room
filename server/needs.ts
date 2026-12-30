// Whether a session's last reply needs you. Haiku reads each reply for that (summaries.ts). The words of the reply
// answer at once, before haiku does, and they are all there is when AI summaries are off.

const READ = 1_200; // characters at the end of a reply, where it says what it needs
const MAX_ASK = 200;

// Sentences that ask something of you: an answer, your word, a sign-in, a command to run.
const ASKS = [
  /\b(shall|should|may|can|could) I\b.*\?/i,
  /\b(do|did|would|will|can|could|have|are) you\b.*\?/i,
  /\bwant me to\b/i,
  /\bwhich (one|option|of (these|them|the))\b.*\?/i,
  /\b(which|what|where|when|who|how)\b.{0,80}\bshould\b.*\?/i,
  /\b(waits?|waiting|holds?|on hold|blocked|depends?)\b.{0,40}\b(for|on|until)\b.{0,30}\b(you|your)\b/i,
  /\bneeds? (you\b|your (word|answer|approval|decision|choice|yes|ok|okay|go-ahead|permission|confirmation|sign-in|review|input|help))/i,
  /\b(your|only you) (can|call|choice|decision|turn)\b/i,
  /\b(say|give|have) (me )?the word\b|\bgive the go-ahead\b|\bwhen you say (so|yes)\b/i,
  /\bopen for you\b|\b(is|are) (still )?yours\b|\bquestions? for you\b/i,
  /\byou (still )?(need|have) to (decide|choose|pick|answer|approve|confirm|run|sign|type|check|tell)\b/i,
  /\bplease (sign in|log in|run|type|answer|choose|pick|confirm|decide|approve|check|review|open|paste|send|tell|reply)\b/i,
  /\b(run|type|paste) this\b.*\b(in|into|there|yourself|line|command)\b/i,
  /\btell me (which|whether|what|how|when you)\b|\blet me know (which|whether|what|how)\b/i,
];

// Polite last words and offers. The work is done, and nothing waits for them.
const POLITE = /\b(anything else|let me know if|happy to help|feel free to|if you(('d| would) like| want| need| prefer| wish))\b.*/i;
// "Nothing needs you now", "you don't need to do anything".
const NOTHING = /\b(nothing|nobody|none)\b.{0,40}\b(needs?|waits?|waiting|blocked)\b|\b(don['’]t|doesn['’]t|do not|does not|no longer) (need|wait|have to)\b/i;
// "I check staging now: does it run?" It asks itself, and goes on to look.
const ITSELF = /\bI(['’]ll| will| am|['’]m)? (now |then |also )?(look|check|see|test|verify|read|find)\w*\b.*:/i;

// A quote's own marks must not end the sentence it stands in, so they are swapped for others until it is split.
const HIDE = 0xe000;
const hideMarks = (quote: string) => quote.replace(/[.!?:]/g, (c) => String.fromCharCode(HIDE + c.charCodeAt(0)));
const showMarks = (text: string) => text.replace(/[\ue000-\ue07f]/g, (c) => String.fromCharCode(c.charCodeAt(0) - HIDE));
const QUOTE = /"[^"\n]{1,300}"|“[^”\n]{1,300}”/g;

/** Pure: the sentence at the end of the reply that asks something of you, or null when none does. */
export function askIn(text: string | null): string | null {
  if (!text) return null;
  const plain = text
    .replace(/```[\s\S]*?(```|$)/g, "\n") // code asks nobody
    .replace(/^\s*>.*$/gm, "")
    .replace(/[*_`]/g, "")
    .trim();
  const sentences = plain
    .slice(-READ)
    .replace(QUOTE, hideMarks)
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const asks = sentences.filter((s, i) => {
    const own = s.replace(QUOTE, "…").replace(POLITE, "");
    if (NOTHING.test(own)) return false;
    return ASKS.some((re) => re.test(own)) || (i === sentences.length - 1 && /\w.*\?$/.test(own) && !ITSELF.test(own));
  });
  // A question says it best; else the last thing it needs.
  const ask = asks.findLast((s) => s.endsWith("?")) ?? asks.at(-1);
  if (!ask) return null;
  const line = showMarks(ask).replace(/^([-•]|\d+[.)])\s+/, "");
  return line.length > MAX_ASK ? `${line.slice(0, MAX_ASK - 1)}…` : line;
}
