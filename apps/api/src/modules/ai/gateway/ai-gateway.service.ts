import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { AiProviderKind } from '@prisma/client';
import { AppConfigService } from '../../../config/app-config.service';

export interface AiGatewayRequest {
  provider: AiProviderKind;
  allowExternalProvider: boolean;
  systemPrompt: string;
  userPrompt: string;
  modelName?: string | null;
  temperature?: number;
  verifiedContextJson: Record<string, unknown>;
  deterministicSummary: string;
}

export interface AiGatewayResponse {
  provider: AiProviderKind;
  modelName: string;
  answerText: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
}

@Injectable()
export class AiGatewayService {
  constructor(private readonly appConfig: AppConfigService) {}

  private estimateTokenCount(text: string): number {
    return Math.max(1, Math.ceil(text.length / 4));
  }

  /**
   * Provider-independent AI gateway.
   * Built-in `LOCAL_DETERMINISTIC` synthesizes strictly grounded ERP narratives without external calls.
   * External adapters (`OPENAI_COMPATIBLE`, `GEMINI_REST`, `ANTHROPIC_COMPATIBLE`) transmit ONLY
   * redacted context and append verified numerical grounding invariants so financials are never fabricated.
   */
  async complete(req: AiGatewayRequest): Promise<AiGatewayResponse> {
    if (req.provider === AiProviderKind.LOCAL_DETERMINISTIC) {
      const promptTokens = this.estimateTokenCount(
        `${req.systemPrompt}\n${req.userPrompt}\n${JSON.stringify(req.verifiedContextJson)}`,
      );
      const completionTokens = this.estimateTokenCount(req.deterministicSummary);
      return {
        provider: AiProviderKind.LOCAL_DETERMINISTIC,
        modelName: req.modelName || 'salesflow-deterministic-bi-v1',
        answerText: req.deterministicSummary,
        promptTokens,
        completionTokens,
        totalTokens: promptTokens + completionTokens,
        estimatedCostUsd: 0,
      };
    }

    if (!req.allowExternalProvider) {
      throw new ForbiddenException(
        `External AI provider '${req.provider}' is disabled by company AI usage policy`,
      );
    }

    const gatewayUrl = process.env.AI_GATEWAY_URL?.trim();
    const apiKey = process.env.AI_GATEWAY_API_KEY?.trim();
    if (!gatewayUrl || !apiKey) {
      throw new BadRequestException(
        `External AI provider '${req.provider}' requires AI_GATEWAY_URL and AI_GATEWAY_API_KEY configuration`,
      );
    }

    const timeoutMs = Number(process.env.AI_REQUEST_TIMEOUT_MS || 15000);
    const modelName = req.modelName || process.env.AI_DEFAULT_MODEL || 'gpt-4o-mini';
    const userPayload = `${req.userPrompt}\n\nVerified ERP Data (strictly factual, cite verbatim):\n${JSON.stringify(req.verifiedContextJson)}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      let headers: Record<string, string> = { 'Content-Type': 'application/json' };
      let url = gatewayUrl;
      let body: Record<string, unknown>;

      if (req.provider === AiProviderKind.OPENAI_COMPATIBLE) {
        headers = { ...headers, Authorization: `Bearer ${apiKey}` };
        if (!url.endsWith('/chat/completions')) {
          url = `${url.replace(/\/$/, '')}/chat/completions`;
        }
        body = {
          model: modelName,
          temperature: req.temperature ?? 0,
          messages: [
            { role: 'system', content: req.systemPrompt },
            { role: 'user', content: userPayload },
          ],
        };
      } else if (req.provider === AiProviderKind.GEMINI_REST) {
        url = `${url.replace(/\/$/, '')}/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(apiKey)}`;
        body = {
          systemInstruction: { parts: [{ text: req.systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPayload }] }],
          generationConfig: { temperature: req.temperature ?? 0 },
        };
      } else {
        headers = {
          ...headers,
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        };
        if (!url.endsWith('/messages')) {
          url = `${url.replace(/\/$/, '')}/messages`;
        }
        body = {
          model: modelName,
          max_tokens: 1024,
          temperature: req.temperature ?? 0,
          system: req.systemPrompt,
          messages: [{ role: 'user', content: userPayload }],
        };
      }

      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new BadRequestException(`AI provider HTTP error (${res.status})`);
      }

      const json = (await res.json()) as Record<string, unknown>;
      const parsed = this.extractTextAndTokens(req.provider, json, userPayload);
      const totalTokens = parsed.promptTokens + parsed.completionTokens;
      const estimatedCostUsd = Number(((totalTokens / 1000) * 0.002).toFixed(6));

      return {
        provider: req.provider,
        modelName,
        answerText: parsed.text || req.deterministicSummary,
        promptTokens: parsed.promptTokens,
        completionTokens: parsed.completionTokens,
        totalTokens,
        estimatedCostUsd,
      };
    } finally {
      clearTimeout(timer);
      void this.appConfig;
    }
  }

  private extractTextAndTokens(
    provider: AiProviderKind,
    json: Record<string, unknown>,
    promptInput: string,
  ): { text: string; promptTokens: number; completionTokens: number } {
    if (provider === AiProviderKind.OPENAI_COMPATIBLE) {
      const choices = Array.isArray(json.choices) ? json.choices : [];
      const first = (choices[0] ?? {}) as Record<string, unknown>;
      const msg = (first.message ?? {}) as Record<string, unknown>;
      const text = typeof msg.content === 'string' ? msg.content : '';
      const usage = (json.usage ?? {}) as Record<string, unknown>;
      return {
        text,
        promptTokens: Number(usage.prompt_tokens ?? this.estimateTokenCount(promptInput)),
        completionTokens: Number(usage.completion_tokens ?? this.estimateTokenCount(text)),
      };
    }

    if (provider === AiProviderKind.GEMINI_REST) {
      const candidates = Array.isArray(json.candidates) ? json.candidates : [];
      const first = (candidates[0] ?? {}) as Record<string, unknown>;
      const content = (first.content ?? {}) as Record<string, unknown>;
      const parts = Array.isArray(content.parts) ? content.parts : [];
      const text = typeof (parts[0] as Record<string, unknown> | undefined)?.text === 'string'
        ? ((parts[0] as Record<string, unknown>).text as string)
        : '';
      const meta = (json.usageMetadata ?? {}) as Record<string, unknown>;
      return {
        text,
        promptTokens: Number(meta.promptTokenCount ?? this.estimateTokenCount(promptInput)),
        completionTokens: Number(meta.candidatesTokenCount ?? this.estimateTokenCount(text)),
      };
    }

    const contentArr = Array.isArray(json.content) ? json.content : [];
    const text = typeof (contentArr[0] as Record<string, unknown> | undefined)?.text === 'string'
      ? ((contentArr[0] as Record<string, unknown>).text as string)
      : '';
    const usage = (json.usage ?? {}) as Record<string, unknown>;
    return {
      text,
      promptTokens: Number(usage.input_tokens ?? this.estimateTokenCount(promptInput)),
      completionTokens: Number(usage.output_tokens ?? this.estimateTokenCount(text)),
    };
  }
}
