import { openKey, sealKey } from './key-box.js';

const SECRET = 'a secret of the server that is long enough';
const KEY = 'sk-ant-api03-abc_DEF-123';

describe('keys at rest', () => {
  it('can be opened again', () => {
    const sealed = sealKey(SECRET, 'wsp_1', KEY);
    expect(openKey(SECRET, 'wsp_1', sealed)).toBe(KEY);
    expect(Buffer.from(sealed, 'base64').toString('latin1')).not.toContain('sk-ant');
    // The same key never looks the same twice.
    expect(sealKey(SECRET, 'wsp_1', KEY)).not.toBe(sealed);
  });

  it('stay closed for others', () => {
    const sealed = sealKey(SECRET, 'wsp_1', KEY);
    expect(openKey(SECRET, 'wsp_2', sealed)).toBeNull();
    expect(openKey(`${SECRET}!`, 'wsp_1', sealed)).toBeNull();
    const changed = Buffer.from(sealed, 'base64');
    changed[20]! ^= 1;
    expect(openKey(SECRET, 'wsp_1', changed.toString('base64'))).toBeNull();
    expect(openKey(SECRET, 'wsp_1', '')).toBeNull();
  });
});
