/**
 * A shareable card page: nothing but the roast card and a way back to get roasted.
 *
 * Visitors who follow a share link see only the card — no nav, no footer, no site chrome.
 * The card projection is looked up by shareId from the share store (Upstash in production, a
 * process-local Map without credentials); expired or unknown shares get an honest "not found".
 */

import type { Metadata } from 'next';
import { getShare } from '@/lib/share/store';
import { ShareCard } from '@/components/share-card';
import { notFound } from 'next/navigation';

export const dynamic = 'force-dynamic';

/**
 * Social unfurls use the same PNG the download button serves, so the preview and the file cannot
 * drift. Shares are ephemeral and per-person: never indexed.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ shareId: string }>;
}): Promise<Metadata> {
  const { shareId } = await params;
  const share = await getShare(shareId);

  if (share === null) {
    return { title: 'Share not found', robots: { index: false, follow: false } };
  }

  const who = share.name ?? 'Someone';
  const title = `${who} scored ${share.card.score}/100`;
  const description = `${share.card.archetype.label} · ${share.card.headline}`;
  const image = `/api/og/share?shareId=${encodeURIComponent(shareId)}`;

  return {
    title,
    description,
    alternates: { canonical: `/share/${shareId}` },
    robots: { index: false, follow: false },
    openGraph: {
      type: 'website',
      title,
      description,
      images: [{ url: image, width: 640, height: 840, alt: `RoastTube card for ${who}` }],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [image],
    },
  };
}

export default async function SharePage({
  params,
}: {
  params: Promise<{ shareId: string }>;
}): Promise<React.ReactElement> {
  const { shareId } = await params;
  const share = await getShare(shareId);
  if (share === null) notFound();

  return (
    <div className="share-page">
      <main className="share-wrap">
        <ShareCard
          card={share.card}
          name={share.name}
          picture={share.picture}
          shareId={shareId}
        />
      </main>
      <style>{`
        .share-page {
          margin: 0;
          min-height: 100vh;
          background: var(--color-paper-2);
          color: var(--color-ink);
          font-family: var(--font-sans);
        }
        .share-wrap {
          display: flex;
          align-items: center;
          justify-content: center;
          min-height: 100vh;
          padding: 2rem;
        }
      `}</style>
    </div>
  );
}
