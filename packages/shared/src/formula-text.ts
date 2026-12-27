import type { FormulaField } from './formula.js';

/** Finds a field by what stands in the braces. An ID wins over a name. */
export function findFormulaField<T extends { id: string; name: string }>(
  fields: T[],
  reference: string,
): T | undefined {
  const name = reference.toLowerCase();
  return (
    fields.find((field) => field.id === reference) ??
    fields.find((field) => field.name === reference) ??
    fields.find((field) => field.name.toLowerCase() === name)
  );
}

/** Quoted text, or a field in braces. The end of either can be missing while someone types. */
const PARTS = /"(?:[^"\\]|\\[^])*"?|'(?:[^'\\]|\\[^])*'?|\{((?:[^}\\]|\\[^])*)(\}?)/g;

export const unescapeName = (name: string) => name.replaceAll(/\\([\\}])/g, '$1').trim();
const escapeName = (name: string) => name.replaceAll(/[\\}]/g, String.raw`\$&`);

/** A field as it is written in a formula. */
export const formulaReference = (name: string) => `{${escapeName(name)}}`;

/** What stands in braces: names and IDs of fields, whether these exist or not. */
export function formulaReferences(text: string): string[] {
  const names = [...text.matchAll(PARTS)].flatMap(([, name, end]) =>
    end ? unescapeName(name!) : [],
  );
  return [...new Set(names)].filter(Boolean);
}

function replaceReferences(text: string, replace: (reference: string) => string | undefined) {
  return text.replaceAll(PARTS, (part, name: string | undefined, end: string | undefined) => {
    const inside = end ? replace(unescapeName(name!)) : undefined;
    return inside === undefined ? part : `{${inside}}`;
  });
}

/** Puts the IDs of fields into a formula, so that fields can be renamed. */
export function storeFormula(text: string, fields: FormulaField[]): string {
  return replaceReferences(text, (reference) => findFormulaField(fields, reference)?.id);
}

/** Puts the names of fields into a formula, for people. A field that is gone stays as its ID. */
export function showFormula(text: string, fields: FormulaField[]): string {
  return replaceReferences(text, (reference) => {
    const field = fields.find(({ id }) => id === reference);
    // A name that would lead to another field is not shown.
    return field && findFormulaField(fields, field.name) === field
      ? escapeName(field.name)
      : undefined;
  });
}
