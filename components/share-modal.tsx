'use client';

import { useEffect, useRef, useState } from 'react';
import type { ReportPayload } from '@/lib/report/payload';
import { ShareCard } from '@/components/share-card';

/**
 * The share modal: opened from the report dashboard after a scan finishes.
 *
 * The overlay is translucent and shows the exact card the PNG route renders — same `ShareCard`
 * component, just scaled down — with the two actions underneath. Client-side because a real
 * overlay needs open/close state (Escape, scrim click, focus) and "Copy link" needs the
 * clipboard; this is the third and last interactive island (see `tests/unit/app-boundary.test.ts`).
 */

interface ShareModalProps {
  payload: ReportPayload;
  name: string | null;
  picture: string | null;
  shareId: string;
  /** Absolute link from the report route; null falls back to the same-page relative path. */
  shareUrl: string | null;
}

const PREVIEW_WIDTH = 260;
const CARD_WIDTH = 640;

export function ShareModal({
  payload,
  name,
  picture,
  shareId,
  shareUrl,
}: ShareModalProps): React.ReactElement {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const score = payload.score;
  const link = shareUrl ?? `/share/${shareId}`;
  const pngUrl = `/api/og/share?shareId=${shareId}`;
  const fileName = `roasttube-${score}-${payload.archetype.id}.png`;

  function close(): void {
    setOpen(false);
    setCopied(false);
    triggerRef.current?.focus();
  }

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();

    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') close();
    }
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previous;
    };
    // close() only touches state and the trigger ref; no need to re-run per render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => () => {
    if (timerRef.current !== null) clearTimeout(timerRef.current);
  }, []);

  async function copyLink(): Promise<void> {
    try {
      if (navigator.clipboard !== undefined) {
        await navigator.clipboard.writeText(link);
      } else {
        // Fallback for non-secure contexts where the async clipboard API is missing.
        const field = document.createElement('textarea');
        field.value = link;
        field.setAttribute('readonly', '');
        field.style.position = 'fixed';
        field.style.opacity = '0';
        document.body.appendChild(field);
        field.select();
        document.execCommand('copy');
        document.body.removeChild(field);
      }
      setCopied(true);
      if (timerRef.current !== null) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard refused (permissions); the link is still visible for manual copying.
      setCopied(false);
    }
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="btn btn-primary mt-6 px-6 py-3"
        onClick={() => setOpen(true)}
      >
        Share your roast
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-ink/70 p-4 backdrop-blur-sm"
          onClick={close}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Share your roast"
            className="w-full max-w-sm rounded-2xl border border-rule bg-paper p-4 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <p className="text-sm font-bold uppercase tracking-[0.14em] text-ink">
                Share your roast
              </p>
              <button
                ref={closeRef}
                type="button"
                onClick={close}
                aria-label="Close share preview"
                className="rounded-full px-2 py-1 text-xl leading-none text-muted transition-colors hover:text-ink"
              >
                ×
              </button>
            </div>

            {/* The exact PNG artwork, scaled down; nothing here is a mock. */}
            <div
              className="mx-auto overflow-hidden rounded-xl"
              style={{ width: PREVIEW_WIDTH, height: (PREVIEW_WIDTH * 840) / CARD_WIDTH }}
            >
              <div
                className="pointer-events-none select-none"
                style={{
                  width: CARD_WIDTH,
                  transform: `scale(${PREVIEW_WIDTH / CARD_WIDTH})`,
                  transformOrigin: 'top left',
                }}
              >
                <ShareCard
                  card={{
                    score: payload.score,
                    headline: payload.roast.headline.text,
                    archetype: { id: payload.archetype.id, label: payload.archetype.label },
                  }}
                  name={name}
                  picture={picture}
                  shareId={shareId}
                />
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <a
                href={pngUrl}
                download={fileName}
                className="btn btn-ghost flex items-center justify-center px-4 py-3 text-sm"
              >
                Download
              </a>
              <button
                type="button"
                onClick={() => void copyLink()}
                className="btn btn-primary flex items-center justify-center px-4 py-3 text-sm"
              >
                {copied ? 'Copied!' : 'Copy link'}
              </button>
            </div>

            <p aria-live="polite" className="mt-3 text-center text-xs text-muted">
              {copied
                ? 'Link copied — paste it anywhere.'
                : 'The preview is exactly what gets downloaded. Anyone who opens the link sees only your card.'}
            </p>
          </div>
        </div>
      )}
    </>
  );
}
