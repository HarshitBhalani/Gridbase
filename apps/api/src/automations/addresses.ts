import { lookup } from 'node:dns';
import { BlockList, isIP, type LookupFunction } from 'node:net';

/** Private networks, this computer, and everything else that is not a public address. */
const blocked = new BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  // Also where cloud providers hand out passwords to their servers.
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
] as const) {
  blocked.addSubnet(address, prefix, 'ipv4');
}
// These can lead to a private IPv4 address, or are only for examples.
blocked.addSubnet('2001::', 23, 'ipv6');
blocked.addSubnet('2001:db8::', 32, 'ipv6');
blocked.addSubnet('2002::', 16, 'ipv6');
const publicIPv6 = new BlockList();
publicIPv6.addSubnet('2000::', 3, 'ipv6');

export function isPublic(address: string): boolean {
  if (isIP(address) === 4) return !blocked.check(address, 'ipv4');
  return (
    isIP(address) === 6 && publicIPv6.check(address, 'ipv6') && !blocked.check(address, 'ipv6')
  );
}

export class PrivateAddressError extends Error {}

/**
 * Finds the address of a host, but only a public one. The connection then uses the address that was
 * checked, so the name cannot point somewhere else a moment later.
 */
export const publicLookup: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { ...options, all: true }, (error, addresses) => {
    const [first] = addresses ?? [];
    if (error || !first) return callback(error ?? new Error('Not found'), []);
    if (!addresses.every(({ address }) => isPublic(address))) {
      return callback(new PrivateAddressError(), []);
    }
    return options.all ? callback(null, addresses) : callback(null, first.address, first.family);
  });
};
