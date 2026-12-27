import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { json } from 'node:stream/consumers';

export const KEY = 'sk-ant-test-key-1234';

interface Asked {
  model: string;
  system: string;
  messages: { content: string }[];
  output_config: { effort: string; format: { type: string; schema: object } };
  fallbacks?: string;
}

interface Reply {
  status?: number;
  body?: object;
  /** The answer in the shape that was asked for. */
  answer?: unknown;
  stopReason?: string;
}

/** Stands in for the Claude API, so that tests need no real key. */
export async function startClaude() {
  const claude = {
    url: '',
    asked: [] as Asked[],
    headers: {} as IncomingHttpHeaders,
    /** How many requests ended before they were answered. */
    cancelled: 0,
    reply: (() => ({})) as (asked: Asked) => Reply | Promise<Reply>,
    stop: () => server.close(),
  };
  const server = createServer((request, response) => {
    response.on('close', () => {
      if (!response.writableFinished) claude.cancelled++;
    });
    const send = (status: number, body: object) =>
      response
        .writeHead(status, { 'Content-Type': 'application/json', 'X-Should-Retry': 'false' })
        .end(JSON.stringify(body));
    const fail = (status: number, type: string, message: string) =>
      send(status, { type: 'error', error: { type, message } });

    claude.headers = request.headers;
    if (request.headers.authorization !== `Bearer ${KEY}`) {
      return fail(401, 'authentication_error', 'invalid x-api-key');
    }
    if (request.method === 'GET') {
      const id = request.url!.split('/').at(-1);
      if (id === 'claude-haiku-5-5') return fail(404, 'not_found_error', `model: ${id}`);
      return send(200, { type: 'model', id, display_name: id, created_at: '2026-01-01T00:00:00Z' });
    }
    void (async () => {
      const body = (await json(request)) as Asked;
      claude.asked.push(body);
      const { status = 200, body: custom, answer, stopReason } = await claude.reply(body);
      if (custom) return send(status, custom);
      send(status, {
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: body.model,
        content: [
          { type: 'thinking', thinking: '', signature: 'x' },
          ...(answer === undefined ? [] : [{ type: 'text', text: JSON.stringify(answer) }]),
        ],
        stop_reason: stopReason ?? 'end_turn',
        usage: { input_tokens: 1, output_tokens: 1 },
      });
    })();
  }).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  claude.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return claude;
}
