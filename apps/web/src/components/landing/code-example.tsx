'use client';

import { useState } from 'react';
import { CopyButton } from '@/components/copy-button';
import { cn } from '@/lib/utils';

const EXAMPLES = {
  JavaScript: `const url = \`\${GRIDBASE_URL}/api/v1/bases/\${BASE_ID}/tables/\${TABLE_ID}/records\`;

const response = await fetch(url, {
  method: 'POST',
  headers: {
    Authorization: \`Bearer \${API_KEY}\`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({
    records: [{ values: { Name: 'Bakery website', Price: 1250 } }],
  }),
});`,
  Python: `import requests

url = f"{GRIDBASE_URL}/api/v1/bases/{BASE_ID}/tables/{TABLE_ID}/records"

response = requests.post(
    url,
    headers={"Authorization": f"Bearer {API_KEY}"},
    json={
        "records": [
            {"values": {"Name": "Bakery website", "Price": 1250}},
        ],
    },
)`,
  curl: `curl "$GRIDBASE_URL/api/v1/bases/$BASE_ID/tables/$TABLE_ID/records" \\
  -H "Authorization: Bearer $API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "records": [
      { "values": { "Name": "Bakery website", "Price": 1250 } }
    ]
  }'`,
};
type Language = keyof typeof EXAMPLES;

export function CodeExample() {
  const [language, setLanguage] = useState<Language>('JavaScript');
  return (
    <div className="min-w-0 overflow-hidden rounded-xl border bg-card">
      <div className="flex items-center justify-between gap-3 border-b px-3 py-2">
        <div role="group" aria-label="Language" className="flex gap-1">
          {(Object.keys(EXAMPLES) as Language[]).map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={name === language}
              onClick={() => setLanguage(name)}
              className={cn(
                'h-8 cursor-pointer rounded-lg px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
                name === language ? 'bg-secondary font-medium' : 'text-muted-foreground',
              )}
            >
              {name}
            </button>
          ))}
        </div>
        <CopyButton text={EXAMPLES[language]} label="Copy example" />
      </div>
      {/* As tall as the longest example, so the page does not jump. */}
      <pre
        tabIndex={0}
        className="min-h-92 overflow-x-auto p-5 font-mono text-[0.8rem] leading-6 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
      >
        {EXAMPLES[language]}
      </pre>
    </div>
  );
}
