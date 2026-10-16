/**
 * Server-only Gemini client.
 *
 * The API key is read from the environment inside this module and nowhere else, is never returned,
 * never logged, and never included in a report. `assertServerRuntime()` refuses to build a client
 * where a browser's globals exist, so a bundler that drags this module into client code fails loudly
 * instead of shipping a key.
 *
 * This file decides nothing about what the model may say — that is prompt.ts and generate.ts. It
 * sends a prompt and returns text.
 */

import { GoogleGenAI } from '@google/genai';

export const GEMINI_API_KEY_ENV = 'GEMINI_API_KEY';
export const GEMINI_MODEL_ENV = 'GEMINI_MODEL';

/**
 * The documented stable Flash model, pinned rather than set to a `-latest` alias, because every
 * report records the model that wrote it and an alias that moves under the app would make past
 * reports unreproducible. Overridable with GEMINI_MODEL.
 *
 * The identifier and the structured-output configuration have not been exercised against the live
 * API from this repository: no API key is configured in this environment, so nothing here is
 * live-verified. See the README/phase report for that caveat.
 */
export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';

/**
 * The deterministic template is the fallback for errors, but a *hang* only reaches it if the request
 * can fail, so the call is bounded. `HttpOptions.timeout` is milliseconds per the installed SDK.
 */
export const REQUEST_TIMEOUT_MS = 20_000;

export interface GeminiClient {
  readonly model: string;
  generateText(prompt: string, responseJsonSchema: Record<string, unknown>): Promise<string>;
}

export interface GeminiConfig {
  apiKey: string | null;
  model: string;
}

export function readGeminiConfig(env: Record<string, string | undefined> = process.env): GeminiConfig {
  const key = env[GEMINI_API_KEY_ENV];
  const model = env[GEMINI_MODEL_ENV];
  return {
    apiKey: typeof key === 'string' && key.trim().length > 0 ? key.trim() : null,
    model: typeof model === 'string' && model.trim().length > 0 ? model.trim() : DEFAULT_GEMINI_MODEL,
  };
}

/**
 * Throws when the module is running somewhere that could ship it to a browser.
 *
 * Read off `globalThis` rather than the bare `window` identifier: this project's tsconfig deliberately
 * has no DOM lib, so a direct reference would not even compile — a second, compile-time guard on the
 * same boundary that this function enforces at runtime.
 */
export function assertServerRuntime(): void {
  const runtime = globalThis as { window?: unknown; document?: unknown };
  if (runtime.window !== undefined || runtime.document !== undefined) {
    throw new Error('the Gemini client is server-only and must never be bundled into client code');
  }
}

export interface CreateGeminiClientOptions {
  /** Defaults to process.env. Passed explicitly by callers that own their configuration. */
  env?: Record<string, string | undefined>;
  apiKey?: string;
  model?: string;
}

/**
 * Returns null when no key is configured, so a deployment with no credentials still renders a full
 * report from the template instead of failing.
 */
export function createGeminiClient(options: CreateGeminiClientOptions = {}): GeminiClient | null {
  assertServerRuntime();

  const config = readGeminiConfig(options.env ?? process.env);
  const apiKey = options.apiKey ?? config.apiKey;
  const model = options.model ?? config.model;
  if (apiKey === null || apiKey.length === 0) return null;

  const ai = new GoogleGenAI({ apiKey });

  return {
    model,
    async generateText(prompt: string, responseJsonSchema: Record<string, unknown>): Promise<string> {
      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        // `responseJsonSchema` is the current JSON-Schema field. In @google/genai 2.30.0 both
        // `responseSchema` and `responseMimeType` are marked deprecated in favour of `responseFormat`,
        // whose shape is not documented well enough here to rely on without a live call.
        //
        // shortcut: no retry or backoff on a transient API failure (rate limiting is Phase 4 work);
        // one failed call falls straight back to the deterministic template.
        config: { responseMimeType: 'application/json', responseJsonSchema, httpOptions: { timeout: REQUEST_TIMEOUT_MS } },
      });

      const text = response.text;
      if (typeof text !== 'string' || text.trim().length === 0) {
        const blocked = response.promptFeedback?.blockReason;
        throw new Error(
          blocked === undefined
            ? 'the model returned no text'
            : `the model declined to answer (${String(blocked)})`,
        );
      }
      return text;
    },
  };
}
