import { createServer } from 'node:http';
import { json } from 'node:stream/consumers';

export const KEY = 'sk-ant-browser-test-1234';

interface Asked {
  model: string;
  messages: { content: string }[];
}

/** Stands in for the Claude API, at the address that the tests give to the server. */
export async function startClaude() {
  const claude = {
    asked: [] as Asked[],
    /** The answer in the shape that was asked for. */
    reply: (() => ({})) as (content: string) => unknown,
    stop: () => server.close(),
  };
  const server = createServer((request, response) => {
    const send = (status: number, body: object) =>
      response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
    if (request.headers.authorization !== `Bearer ${KEY}`) {
      return send(401, { type: 'error', error: { type: 'authentication_error', message: 'no' } });
    }
    if (request.method === 'GET') {
      return send(200, { type: 'model', id: request.url!.split('/').at(-1) });
    }
    void (async () => {
      const asked = (await json(request)) as Asked;
      claude.asked.push(asked);
      const answer = await claude.reply(asked.messages[0]!.content);
      send(200, {
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: asked.model,
        content: [{ type: 'text', text: JSON.stringify(answer) }],
        stop_reason: 'end_turn',
        usage: { input_tokens: 1, output_tokens: 1 },
      });
    })();
  }).listen(4198);
  await new Promise((resolve) => server.once('listening', resolve));
  return claude;
}

/** The records that a request is about, by their number. */
export function recordsIn(content: string): { record: number; values: Record<string, string> }[] {
  return JSON.parse(/<records>\n(.*)\n<\/records>/.exec(content)![1]!);
}
