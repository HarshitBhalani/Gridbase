import type { FieldOptions } from '@gridbase/shared';

/** The kinds of addresses that a browser can open without running a program. */
const HARMLESS = ['http:', 'https:', 'mailto:', 'tel:'];

/** Undefined for everything that must not be opened, such as "javascript:...". */
export function safeAddress(text: string): string | undefined {
  try {
    const { protocol, href } = new URL(text);
    return HARMLESS.includes(protocol) ? href : undefined;
  } catch {
    return undefined;
  }
}

/** Such as example.com/page */
const WITHOUT_PROTOCOL = /^[\p{L}\d-]+(\.[\p{L}\d-]+)+([:/?#]|$)/u;
const EMAIL = /^[^\s@]+@[^\s@]+$/;
/** An extension after the number is left out. */
const PHONE = /^(\+?[\d\s().*#/-]+)(?:(?:,|;|x|ext\.?)\s*\d+)?$/i;

/** What opens with a click on a text of this format: a page, a new email or a call. */
export function addressOf(
  format: FieldOptions['format'],
  text: string,
): { href: string; label: string } | undefined {
  const trimmed = text.trim();
  switch (format) {
    case 'url': {
      const href =
        safeAddress(trimmed) ??
        (WITHOUT_PROTOCOL.test(trimmed) ? safeAddress(`https://${trimmed}`) : undefined);
      return href ? { href, label: `Open ${trimmed}` } : undefined;
    }
    case 'email':
      return EMAIL.test(trimmed)
        ? {
            href: `mailto:${encodeURIComponent(trimmed).replace('%40', '@')}`,
            label: `Write to ${trimmed}`,
          }
        : undefined;
    case 'phone': {
      const [, written = ''] = PHONE.exec(trimmed) ?? [];
      // In "+44 (0)20 …", the zero is only for calls within the country.
      const number = written.replace(/^(\s*\+.*?)\(0\)/, '$1').replaceAll(/[^+\d*#]/g, '');
      return /\d{3}/.test(number)
        ? {
            href: `tel:${encodeURIComponent(number).replace('%2B', '+')}`,
            label: `Call ${trimmed}`,
          }
        : undefined;
    }
    default:
      return undefined;
  }
}
