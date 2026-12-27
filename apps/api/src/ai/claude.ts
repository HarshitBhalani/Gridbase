import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { AiModel } from '@gridbase/shared';
import {
  BadRequestException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { z } from 'zod';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';

/** Hosts such as Vercel stop waiting for an answer after two minutes. */
const TIME_LIMIT = 100_000;
const CHECK_TIME_LIMIT = 15_000;
/** Also counts what the model thinks before it answers. */
const MAX_TOKENS = 16_000;

export interface Connection {
  key: string;
  model: AiModel;
}

export interface Question<T> {
  system: string;
  content: string;
  /** The shape of the answer. */
  answer: z.ZodType<T>;
  effort: 'low' | 'medium';
}

/** Talks to Claude with the key of a workspace. */
@Injectable()
export class Claude {
  constructor(@Inject(ENV) private readonly env: Env) {}

  /** Fails unless the key works and may use the model. Costs nothing. */
  async check({ key, model }: Connection): Promise<void> {
    await this.client(key)
      .models.retrieve(model, undefined, { signal: AbortSignal.timeout(CHECK_TIME_LIMIT) })
      .catch(explain);
  }

  /** `signal` ends it early, so that nobody pays for an answer that is not wanted anymore. */
  async ask<T>(
    { key, model }: Connection,
    { system, content, answer, effort }: Question<T>,
    signal: AbortSignal,
  ): Promise<T> {
    const format = betaZodOutputFormat(answer);
    const message = await this.client(key)
      .beta.messages.create(
        {
          model,
          max_tokens: MAX_TOKENS,
          system,
          messages: [{ role: 'user', content }],
          output_config: { effort, format },
          // When the safety checks of a model stop a harmless request, another one answers it.
          ...(model !== 'claude-haiku-5-5' && {
            fallbacks: 'default',
            betas: ['server-side-fallback-2026-07-01'],
          }),
        },
        { signal: AbortSignal.any([signal, AbortSignal.timeout(TIME_LIMIT)]) },
      )
      .catch(explain);

    if (message.stop_reason === 'refusal') {
      throw new BadRequestException(
        'Claude declined to answer this. Change the text and try again.',
      );
    }
    const text = message.content.findLast((block) => block.type === 'text')?.text;
    try {
      if (message.stop_reason === 'end_turn' && text) return format.parse(text);
    } catch {
      // Not in the shape that was asked for.
    }
    throw new ServiceUnavailableException(
      'The answer of Claude was not complete. Try again, or ask for less at once.',
    );
  }

  private client(apiKey: string) {
    // Everything is given here, so that nothing is taken from the settings of the computer.
    return new Anthropic({ apiKey, authToken: null, baseURL: this.env.CLAUDE_API_URL });
  }
}

/** Says what went wrong in words that help the people of the workspace. */
function explain(error: unknown): never {
  if (!(error instanceof Anthropic.APIError)) throw error;
  if (error instanceof Anthropic.AuthenticationError) {
    throw new BadRequestException('Claude does not accept this key. It may have been deleted.');
  }
  if (error instanceof Anthropic.NotFoundError) {
    throw new BadRequestException('This key cannot use the chosen model. Choose another one.');
  }
  if (error instanceof Anthropic.APIUserAbortError) {
    throw new ServiceUnavailableException('Claude took too long to answer. Try again.');
  }
  const code = error.errorCode;
  if (error instanceof Anthropic.RateLimitError && code !== 'enforced_spend_limit_reached') {
    throw new ServiceUnavailableException(
      'Claude gets too many requests with this key. Wait a minute and try again.',
    );
  }
  // Such as an account without credit, which Anthropic explains best.
  if (error.status && error.status < 500) {
    throw new BadRequestException(`Anthropic answered: ${error.apiMessage ?? error.status}`);
  }
  throw new ServiceUnavailableException('Claude cannot be reached right now. Try again later.');
}
