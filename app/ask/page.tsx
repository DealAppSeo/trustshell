'use client';

/**
 * One question, and an honest offer if answering it would cost money.
 *
 * THE OFFER'S TERMS ARE THE TERMS. The engine mints an offer with its own default model
 * for the chosen provider (src/routes/route.ts calls getDefaultModelForProvider), so the
 * provider and model shown here can differ from anything asked for. Showing the request's
 * values back would be a lie in the one place a person is deciding whether to spend, so
 * every field below comes from the offer and is labelled as the offer's.
 *
 * max_usd IS A CEILING, NOT A PRICE. The engine bounds the request at our own rate card
 * and says so in its own comment: "not a guarantee about the provider's eventual invoice."
 * So it reads "at most", never "costs".
 *
 * Nothing here sends a provider key, and nothing approves on its own — approve() runs from
 * a click or not at all. See lib/paid-consent.ts for why the question is captured rather
 * than rebuilt.
 */
import { useEffect, useState } from 'react';
import { askPaid, ceilingUsd, type Offer, type Offered } from '../../lib/paid-consent';

type View =
  | { k: 'idle' }
  | { k: 'asking' }
  | { k: 'answer'; body: unknown; paid: boolean }
  | { k: 'offer'; o: Offered }
  | { k: 'declined' }
  // `spend` is the honest part. An error BEFORE approval cannot have spent anything. An error
  // AFTER approval may have reached the provider with the response lost, so the answer is
  // "unknown", never "nothing". Any non-answer after approval counts as unknown rather than
  // matching the engine's refusal strings: a string that later changes would make this claim
  // "nothing was spent" again, and that is the wrong direction to be wrong in.
  | { k: 'error'; msg: string; spend: 'none' | 'unknown' };

function secondsLeft(offer: Offer): number {
  return Math.max(0, Math.ceil((offer.expires_at - Date.now()) / 1000));
}

function answerText(body: unknown): string | null {
  const a = (body as { answer?: unknown } | null)?.answer;
  return typeof a === 'string' && a.trim() ? a : null;
}

export default function AskPage() {
  const [q, setQ] = useState('');
  const [v, setV] = useState<View>({ k: 'idle' });
  const [left, setLeft] = useState(0);

  // The offer expires whether or not anyone is looking. Count it down so Approve cannot be
  // clicked on an offer the engine will refuse, and say why rather than failing opaquely.
  useEffect(() => {
    if (v.k !== 'offer') return;
    setLeft(secondsLeft(v.o.offer));
    const t = setInterval(() => setLeft(secondsLeft((v as { o: Offered }).o.offer)), 1000);
    return () => clearInterval(t);
  }, [v]);

  const ask = async () => {
    if (!q.trim()) return;
    setV({ k: 'asking' });
    try {
      const r = await askPaid({ prompt: q.trim(), tier_preference: 'auto' });
      if (r.kind === 'answered') setV({ k: 'answer', body: r.body, paid: false });
      else if (r.kind === 'offered') setV({ k: 'offer', o: r });
      else setV({ k: 'error', msg: r.error, spend: 'none' });
    } catch (e) {
      setV({ k: 'error', msg: e instanceof Error ? e.message : String(e), spend: 'none' });
    }
  };

  const settle = async (approved: boolean) => {
    if (v.k !== 'offer') return;
    const o = v.o;
    setV({ k: 'asking' });
    try {
      const r = approved ? await o.approve() : await o.decline();
      if (r.kind === 'answered') setV({ k: 'answer', body: r.body, paid: approved });
      else if (r.kind === 'declined') setV({ k: 'declined' });
      else setV({ k: 'error', msg: r.error, spend: approved ? 'unknown' : 'none' });
    } catch (e) {
      setV({ k: 'error', msg: e instanceof Error ? e.message : String(e), spend: approved ? 'unknown' : 'none' });
    }
  };

  return (
    <div className="min-h-screen">
      <main className="mx-auto w-[min(640px,89%)] pb-10 pt-8 sm:pt-12" data-testid="ask-page">
        <h1 className="text-2xl font-medium text-foreground sm:text-3xl">Ask one question</h1>
        <p className="mt-3 text-base text-muted">
          Free models answer first. If none can, you will be shown the most a paid answer
          could cost before anything is spent.
        </p>

        <textarea
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            // An offer is for the question that was sent. Editing the box closes it, so nobody
            // approves a payment while looking at a different question.
            if (v.k === 'offer') setV({ k: 'idle' });
          }}
          disabled={v.k === 'asking'}
          rows={4}
          data-testid="ask-input"
          aria-label="Your question"
          className="mt-6 w-full rounded border border-border bg-background p-3 text-base text-foreground"
          placeholder="What would you like to know?"
        />
        <button
          type="button"
          onClick={ask}
          disabled={v.k === 'asking' || !q.trim()}
          data-testid="ask-send"
          className="mt-3 min-h-11 rounded border border-border px-4 text-base text-foreground hover:text-accent disabled:opacity-50"
        >
          {v.k === 'asking' ? 'Working…' : 'Ask'}
        </button>

        {v.k === 'offer' && (
          <section data-testid="offer" className="mt-8 rounded border border-border p-4">
            <h2 className="text-lg font-medium text-foreground">A paid answer is available</h2>
            <p className="mt-2 text-base text-muted">
              No free model could answer this. Nothing has been spent, and nothing will be
              unless you approve it below.
            </p>
            <dl className="mt-4 space-y-1 text-base">
              <div>
                <dt className="inline text-muted">Provider offered: </dt>
                <dd className="inline text-foreground" data-testid="offer-provider">{v.o.offer.provider}</dd>
              </div>
              <div>
                <dt className="inline text-muted">Model offered: </dt>
                <dd className="inline text-foreground" data-testid="offer-model">{v.o.offer.model}</dd>
              </div>
              <div>
                <dt className="inline text-muted">Cost: </dt>
                <dd className="inline text-foreground" data-testid="offer-max-usd">
                  at most ${ceilingUsd(v.o.offer.max_usd)}
                </dd>
              </div>
              <div>
                <dt className="inline text-muted">Paid by: </dt>
                <dd className="inline text-foreground" data-testid="offer-payer">
                  {v.o.offer.payer === 'user' ? 'you' : 'TrustShell'}
                </dd>
              </div>
              <div>
                <dt className="inline text-muted">Offer expires in: </dt>
                <dd className="inline text-foreground" data-testid="offer-expiry">{left}s</dd>
              </div>
            </dl>
            <p className="mt-3 text-sm text-muted">
              The provider and model above are what is on offer, which may differ from what you
              asked for. The amount is a ceiling at our rate card, not a quote.
            </p>
            <div className="mt-4 flex gap-4">
              <button
                type="button"
                onClick={() => settle(true)}
                disabled={left === 0}
                data-testid="offer-approve"
                className="min-h-11 rounded border border-border px-4 text-base text-foreground hover:text-accent disabled:opacity-50"
              >
                {left === 0 ? 'Offer expired' : 'Approve this one answer'}
              </button>
              <button
                type="button"
                onClick={() => settle(false)}
                data-testid="offer-decline"
                className="min-h-11 text-base text-muted underline underline-offset-4 hover:text-accent"
              >
                No thanks
              </button>
            </div>
          </section>
        )}

        {v.k === 'declined' && (
          <p className="mt-8 text-base text-foreground" data-testid="declined">
            Declined. No paid call was made and the offer is now void — asking again will quote
            you afresh.
          </p>
        )}

        {v.k === 'answer' && (
          <section className="mt-8" data-testid="answer">
            <p className="text-base text-muted" data-testid="answer-kind">
              {v.paid ? 'Answered with the paid provider you approved.' : 'Answered by a free model. Nothing was spent.'}
            </p>
            <p className="mt-3 whitespace-pre-wrap break-words text-base text-foreground" data-testid="answer-text">
              {answerText(v.body) ?? 'The reply came back without an answer in it.'}
            </p>
            <details className="mt-4">
              <summary className="min-h-11 cursor-pointer py-2 text-base text-muted hover:text-accent">
                Show the technical details
              </summary>
              <pre className="mt-2 overflow-x-auto whitespace-pre-wrap rounded border border-border p-3 text-sm text-foreground">
                {JSON.stringify(v.body, null, 2)}
              </pre>
            </details>
          </section>
        )}

        {v.k === 'error' && (
          <p className="mt-8 text-base text-foreground" data-testid="error">
            Could not answer: {v.msg}.{' '}
            <span data-testid="error-spend">
              {v.spend === 'none'
                ? 'Nothing was spent.'
                : 'You had already approved, so we cannot tell whether the paid call went through. Check the provider before approving again.'}
            </span>
          </p>
        )}
      </main>
    </div>
  );
}
