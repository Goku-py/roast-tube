/**
 * Model resolution: the default identifier and the GEMINI_MODEL override.
 *
 * The default is a pinned, documented model id rather than a `-latest` alias, because every report
 * records the model that wrote it. These tests exist so that a change to the default is a deliberate
 * edit to an asserted value rather than an accident.
 *
 * They do NOT prove anything about the live API: no request is made here and no key is configured.
 */

import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GEMINI_MODEL,
  GEMINI_API_KEY_ENV,
  GEMINI_MODEL_ENV,
  createGeminiClient,
  readGeminiConfig,
} from '../../src/lib/ai/gemini';

describe('default model', () => {
  it('is the documented stable model', () => {
    expect(DEFAULT_GEMINI_MODEL).toBe('gemini-3.8-flash');
  });

  it('reads configuration from the documented environment variable names', () => {
    expect(GEMINI_API_KEY_ENV).toBe('GEMINI_API_KEY');
    expect(GEMINI_MODEL_ENV).toBe('GEMINI_MODEL');
  });
});

describe('readGeminiConfig', () => {
  it('reports no key and the default model for an empty environment', () => {
    const config = readGeminiConfig({});
    expect(config.apiKey).toBeNull();
    expect(config.model).toBe(DEFAULT_GEMINI_MODEL);
  });

  it('reports no key when the key is blank', () => {
    expect(readGeminiConfig({ [GEMINI_API_KEY_ENV]: '   ' }).apiKey).toBeNull();
  });

  it('trims the key', () => {
    expect(readGeminiConfig({ [GEMINI_API_KEY_ENV]: '  key-value  ' }).apiKey).toBe('key-value');
  });

  it('prefers the environment model over the default', () => {
    expect(readGeminiConfig({ [GEMINI_MODEL_ENV]: 'gemini-9.9-flash' }).model).toBe('gemini-9.9-flash');
  });

  it('falls back to the default when the model override is blank', () => {
    // A whitespace-only override is a misconfiguration, not a request for a model named "   ".
    expect(readGeminiConfig({ [GEMINI_MODEL_ENV]: '   ' }).model).toBe(DEFAULT_GEMINI_MODEL);
  });

  it('ignores non-string values', () => {
    const config = readGeminiConfig({ [GEMINI_API_KEY_ENV]: undefined, [GEMINI_MODEL_ENV]: undefined });
    expect(config.apiKey).toBeNull();
    expect(config.model).toBe(DEFAULT_GEMINI_MODEL);
  });
});

describe('createGeminiClient model selection', () => {
  it('uses the default model when only a key is given', () => {
    const client = createGeminiClient({ apiKey: 'not-a-real-key', env: {} });
    expect(client).not.toBeNull();
    expect(client?.model).toBe(DEFAULT_GEMINI_MODEL);
  });

  it('honours the GEMINI_MODEL override', () => {
    const client = createGeminiClient({
      env: { [GEMINI_MODEL_ENV]: 'gemini-override-flash' },
      apiKey: 'not-a-real-key',
    });
    expect(client?.model).toBe('gemini-override-flash');
  });

  it('honours an explicit model argument over the environment', () => {
    const client = createGeminiClient({
      env: { [GEMINI_MODEL_ENV]: 'gemini-from-env' },
      apiKey: 'not-a-real-key',
      model: 'gemini-explicit',
    });
    expect(client?.model).toBe('gemini-explicit');
  });

  it('returns null, rather than throwing, when no key is configured', () => {
    expect(createGeminiClient({ env: {} })).toBeNull();
  });

  it('never exposes the key on the returned client', () => {
    const client = createGeminiClient({ apiKey: 'super-secret-value', env: {} });
    expect(JSON.stringify(Object.keys(client ?? {}))).not.toContain('super-secret-value');
    expect(Object.values(client ?? {})).not.toContain('super-secret-value');
  });
});
