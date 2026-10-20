/**
 * The PNG route has to render for real: a previous version returned a 200 Response whose stream
 * failed in Satori (a `<div>` with several children and no explicit display). Reading the body is
 * what forces the render, so this test checks the bytes, not just the status.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { GET } from '../../app/api/og/share/route';
import { createShare, resetShareStore } from '../../src/lib/share/store';
import { analyze } from '../../src/lib/analysis/index';
import { renderTemplateRoast } from '../../src/lib/ai/template';
import { buildReportPayload } from '../../src/lib/report/payload';
import type { DemoLabel, ReportPayload } from '../../src/lib/report/payload';
import { FIXTURES_BY_NAME } from '../fixtures/synthetic';
import type { SyntheticFixture } from '../fixtures/synthetic';

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47];

function demoLabel(fixture: SyntheticFixture): DemoLabel {
  return {
    fixture: fixture.name,
    label: fixture.name,
    blurb: 'test blurb',
    provenance: 'synthetic',
    note: fixture.notes,
  };
}

function payloadFor(fixture: SyntheticFixture): ReportPayload {
  const analysis = analyze({ activity: fixture.activity, timeZone: fixture.timeZone });
  return buildReportPayload(analysis, renderTemplateRoast(analysis), demoLabel(fixture));
}

function ogRequest(shareId: string): Request {
  return new Request(`http://localhost:3000/api/og/share?shareId=${shareId}`);
}

beforeEach(() => {
  resetShareStore();
});

describe('GET /api/og/share', () => {
  it('renders a real PNG for a stored share', async () => {
    const shareId = await createShare(payloadFor(FIXTURES_BY_NAME.sparse), 'Pratik', null);

    const response = await GET(ogRequest(shareId));

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('image/png');
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect(bytes.length).toBeGreaterThan(1000);
    expect([...bytes.slice(0, 4)]).toEqual(PNG_MAGIC);
  });

  it('renders with a name and picture, the branch the failing card hit', async () => {
    // A data URI keeps the test offline: Satori embeds the bytes and the explicit width/height
    // in the card means it never has to measure a remote image.
    const avatar =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
    const shareId = await createShare(payloadFor(FIXTURES_BY_NAME.sparse), 'Pratik', avatar);

    const response = await GET(ogRequest(shareId));
    const bytes = new Uint8Array(await response.arrayBuffer());

    expect([...bytes.slice(0, 4)]).toEqual(PNG_MAGIC);
  });

  it('rejects a missing or unknown share without rendering', async () => {
    expect((await GET(ogRequest(''))).status).toBe(400);
    expect((await GET(ogRequest('0'.repeat(64)))).status).toBe(404);
  });
});
