/**
 * The landing-page preview has to render for real: Satori fails at stream time, so a 200 with a
 * broken body would otherwise pass. Reading the bytes is the only honest assertion.
 */

import { describe, expect, it } from 'vitest';
import Image, { alt, contentType, size } from '../../app/opengraph-image';

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47];

describe('app/opengraph-image', () => {
  it('renders a 1200x630 PNG under the site-wide metadata', async () => {
    const response = await Image();
    const bytes = new Uint8Array(await response.arrayBuffer());

    expect(Array.from(bytes.slice(0, 4))).toEqual(PNG_MAGIC);
    expect(response.headers.get('content-type')).toContain('image/png');
    expect(size).toEqual({ width: 1200, height: 630 });
    expect(contentType).toBe('image/png');
    expect(alt).toContain('RoastTube');
  });
});
