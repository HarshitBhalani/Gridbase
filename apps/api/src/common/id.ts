import { randomInt } from 'node:crypto';

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';
const LENGTH = 16;

export type IdPrefix =
  | 'wsp'
  | 'base'
  | 'tbl'
  | 'fld'
  | 'opt'
  | 'rec'
  | 'key'
  | 'view'
  | 'ifc'
  | 'pag'
  | 'form'
  | 'file'
  | 'auto'
  | 'run'
  | 'cmt';

/** Random public ID such as `base_4k9x0c7m2q8z1w5t`. The prefix shows what it points to. */
export function newId(prefix: IdPrefix): string {
  let id = '';
  for (let i = 0; i < LENGTH; i++) id += ALPHABET[randomInt(ALPHABET.length)];
  return `${prefix}_${id}`;
}
