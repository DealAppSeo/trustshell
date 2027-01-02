/**
 * The one-breath explanations shown by components/tip.tsx. Plain words only, and nothing the product
 * cannot do today. The full entries, each with its status, are in lib/glossary.ts.
 */
export const PLAIN = {
  pai: 'Personal AI: a helper that works from your goals and rules. Today it advises and drafts. It cannot act on your accounts.',
  model: 'The AI that writes an answer, such as the ones behind ChatGPT, Claude or Gemini.',
  open: 'An AI model anyone may download and run. Many companies host these for free or for very little.',
  engine: 'Our server. It passes your request to an AI model and sends the answer back.',
  publicId: 'A random code that stands for your PAI. It holds no name and no answer of yours.',
  repid: "An agent's public score. It moves when the agent's work is checked, and anyone can look it up.",
  zk: 'A kind of proof that can hide the details behind it. Ours shows that a score clears a bar. Today the score is still public.',
  erc8004: 'A shared public register for AI agents, so different apps can look up the same agent.',
  x402: 'A way for software to pay software over the web, one small payment at a time.',
  family: 'Models made by different companies. They tend to make different mistakes, so agreement means more.',
} as const;
export type PlainWord = keyof typeof PLAIN;
