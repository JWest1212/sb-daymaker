"use client";

// Rebuild Wave 3 (V2, V3, V15, X7, P1). How it works, in three steps: what a
// card says, the heart, and a day out of two saves. The cards here are drawn
// with the real card's styles so the tour shows the site as it is. They are
// examples, not listings, and say so (R1 W8.3). "Been" is hidden (X7), so the
// tour no longer teaches it.

import { BottomSheet } from "@/components/ui/BottomSheet";
import { FIND_THIS_AGAIN, HOW_IT_WORKS } from "@/lib/strings";

const STEP_TITLES = ["Santa Barbara, every day.", "Tap the heart.", "See it as a day."];
const LAST_STEP = STEP_TITLES.length - 1;

function HeartGlyph({ filled }: { filled: boolean }) {
  return (
    <span className={`sbd-heart2 sbd-card2__heart${filled ? " is-saved" : ""}`} aria-hidden="true">
      <svg width="22" height="22" viewBox="0 0 24 24" focusable="false">
        <path
          d="M12 20.5s-7.5-4.6-7.5-10.4A4.3 4.3 0 0 1 12 7.4a4.3 4.3 0 0 1 7.5 2.7c0 5.8-7.5 10.4-7.5 10.4Z"
          strokeWidth="2"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

/** A card drawn like EventCard, with no links and no live heart. */
function ExampleCard({
  pic,
  when,
  title,
  where,
  line,
  saved = false,
}: {
  pic: string;
  when: string;
  title: string;
  where: string;
  line?: string;
  saved?: boolean;
}) {
  return (
    <div className="sbd-card2 sbd-tour__card">
      <img className="sbd-card2__pic" src={`/art/256/${pic}.webp`} alt="" width={96} height={96} decoding="async" />
      <div className="sbd-card2__body">
        <p className="sbd-card2__when">{when}</p>
        <p className="sbd-card2__title">{title}</p>
        <p className="sbd-card2__where">{where}</p>
        {line ? <p className="sbd-card2__line">{line}</p> : null}
      </div>
      <HeartGlyph filled={saved} />
    </div>
  );
}

export function WelcomeTour({
  open,
  step,
  setStep,
  onDismiss,
  onCta,
}: {
  open: boolean;
  step: number;
  setStep: (step: number) => void;
  onDismiss: () => void;
  onCta: () => void;
}) {
  const isLast = step === LAST_STEP;

  return (
    <BottomSheet open={open} onClose={onDismiss} ariaLabel={HOW_IT_WORKS}>
      <div className="sbd-tour" role="group" aria-roledescription="carousel">
        <div className="sbd-tour__top">
          <div className="sbd-tour__dots">
            {STEP_TITLES.map((_, n) => (
              <button
                key={n}
                type="button"
                className={`sbd-tour__dot${n === step ? " is-active" : ""}`}
                aria-label={`Go to step ${n + 1} of ${STEP_TITLES.length}`}
                aria-current={n === step ? "step" : undefined}
                onClick={() => setStep(n)}
              />
            ))}
          </div>
          <button type="button" className="sbd-tour__skip" aria-label="Close" onClick={onDismiss}>
            Skip
          </button>
        </div>

        <p className="sbd-tour__sr" aria-live="polite">
          {`Step ${step + 1} of ${STEP_TITLES.length}: ${STEP_TITLES[step]}`}
        </p>

        <div className={`sbd-tour__panel${step === 0 ? " is-active" : ""}`}>
          <h3 className="sbd-tour__title">{STEP_TITLES[0]}</h3>
          <p className="sbd-tour__body">
            Every card says when, what and where. The heart saves it. Here is an example:
          </p>
          <div className="sbd-tour__art" aria-label="Example card" role="img">
            <ExampleCard
              pic="art-walk-1-night"
              when="Thursday · 5 PM"
              title="First Thursday Art Walk"
              where="Downtown"
              line="Free"
            />
          </div>
        </div>

        <div className={`sbd-tour__panel${step === 1 ? " is-active" : ""}`}>
          <h3 className="sbd-tour__title">{STEP_TITLES[1]}</h3>
          <p className="sbd-tour__body">
            Saved things live <b>on this phone</b>, under Saved. No account, no sign in.
          </p>
          <div className="sbd-tour__art" aria-label="Example card, saved" role="img">
            <ExampleCard pic="band-2-night" when="Saturday · 8 PM" title="Live music at the Soho" where="SOhO · Downtown" saved />
          </div>
        </div>

        <div className={`sbd-tour__panel${step === 2 ? " is-active" : ""}`}>
          <h3 className="sbd-tour__title">{STEP_TITLES[2]}</h3>
          <p className="sbd-tour__body">
            Save two things on the same date and Saved puts them in order, with about how long it takes to get
            from one to the next.
          </p>
          <ol className="sbd-tour__day" aria-label="Example day">
            <li>
              <span className="sbd-tour__day-when">2 PM</span> Santa Barbara Museum of Art
            </li>
            <li className="sbd-tour__day-leg">about 10 min walk</li>
            <li>
              <span className="sbd-tour__day-when">8 PM</span> Live music at the Soho
            </li>
          </ol>
        </div>

        <div className="sbd-tour__foot">
          <button
            type="button"
            className="sbd-tour__back"
            style={{ visibility: step === 0 ? "hidden" : "visible" }}
            onClick={() => setStep(step - 1)}
          >
            Back
          </button>
          {isLast ? (
            <button type="button" className="sbd-btn2" onClick={onCta}>
              See what&rsquo;s happening
            </button>
          ) : (
            <button type="button" className="sbd-btn2" onClick={() => setStep(step + 1)}>
              Next
            </button>
          )}
        </div>
        {isLast ? <p className="sbd-tour__note">{FIND_THIS_AGAIN}</p> : null}
      </div>
    </BottomSheet>
  );
}
