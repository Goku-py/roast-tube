/**
 * The site-wide social preview (1200×630) for the landing page and any route without its own image.
 *
 * Same rules as the share card: Satori ignores stylesheets, so every style is inline and every
 * element with more than one child declares `display: 'flex'`. No custom font is loaded — the
 * default sans is enough and avoids shipping a TTF buffer. Share pages override this with their
 * own `generateMetadata` image.
 */

import { ImageResponse } from 'next/og';
import {
  OG_CARD_INK,
  OG_CARD_MUTED,
  OG_CARD_PAPER,
  OG_CARD_TINT,
  OG_CARD_TINT_2,
  OG_CARD_VERMILION,
} from '@/lib/share/card-theme';

export const alt = 'RoastTube — your YouTube taste, on file';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function Image(): ImageResponse {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          position: 'relative',
          background: OG_CARD_TINT,
          padding: '44px',
        }}
      >
        <div
          style={{
            position: 'absolute',
            top: '-120px',
            right: '-80px',
            width: '420px',
            height: '420px',
            borderRadius: '50%',
            background: 'rgba(234, 88, 12, 0.14)',
          }}
        />
        <div
          style={{
            position: 'absolute',
            bottom: '-140px',
            left: '-60px',
            width: '360px',
            height: '360px',
            borderRadius: '50%',
            background: OG_CARD_TINT_2,
          }}
        />

        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            flexGrow: 1,
            background: OG_CARD_PAPER,
            border: `3px solid ${OG_CARD_INK}`,
            borderRadius: '26px',
            padding: '48px 56px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div
              style={{
                display: 'flex',
                fontSize: '46px',
                fontWeight: 700,
                letterSpacing: '-1px',
                color: OG_CARD_INK,
              }}
            >
              <span>Roast</span>
              <span style={{ color: OG_CARD_VERMILION }}>Tube</span>
            </div>
            <div
              style={{
                display: 'flex',
                fontSize: '18px',
                fontWeight: 600,
                letterSpacing: '4px',
                color: OG_CARD_MUTED,
              }}
            >
              A DETERMINISTIC ROAST
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div
              style={{
                display: 'flex',
                fontSize: '82px',
                fontWeight: 700,
                lineHeight: 1.05,
                letterSpacing: '-3px',
                color: OG_CARD_INK,
                maxWidth: '900px',
              }}
            >
              Your YouTube taste, on file.
            </div>
            <div
              style={{
                display: 'flex',
                marginTop: '22px',
                fontSize: '28px',
                lineHeight: 1.45,
                color: OG_CARD_MUTED,
                maxWidth: '860px',
              }}
            >
              What you liked, saved and subscribed to, scored and roasted. Every claim carries its
              own evidence.
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', fontSize: '22px', color: OG_CARD_MUTED }}>
              Nothing invented.
            </div>
            <div
              style={{
                display: 'flex',
                padding: '14px 26px',
                borderRadius: '999px',
                background: OG_CARD_VERMILION,
                color: '#ffffff',
                fontSize: '22px',
                fontWeight: 600,
              }}
            >
              Get roasted too
            </div>
          </div>
        </div>
      </div>
    ),
    size,
  );
}
