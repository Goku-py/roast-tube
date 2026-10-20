/**
 * Generates a PNG image of a shareable roast card.
 *
 * Reads `shareId` from the query string, looks the report up in the in-memory share
 * store, and renders `ShareCard` to a PNG via `next/og`. The visitor downloads this
 * from the share modal. Runs on the Node runtime because the store uses `crypto`.
 */

import { ImageResponse } from 'next/og';
import { NextResponse } from 'next/server';
import { getShare } from '@/lib/share/store';
import { ShareCard } from '@/components/share-card';
import { OG_CARD_PAPER } from '@/lib/share/card-theme';

export const runtime = 'nodejs';

// shortcut: no font faces loaded (ImageResponse needs buffers); renders in the default sans until the P2 fonts task

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const shareId = url.searchParams.get('shareId');
  if (shareId === null || shareId.length === 0) {
    return new NextResponse('shareId is required', { status: 400 });
  }

  const share = await getShare(shareId);
  if (share === null) {
    return new NextResponse('Share not found or expired', { status: 404 });
  }

  return new ImageResponse(
    (
      <div style={{ width: '640px', height: '840px', background: OG_CARD_PAPER, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <ShareCard card={share.card} name={share.name} picture={share.picture} shareId={shareId} />
      </div>
    ),
    { width: 640, height: 840 },
  );
}
