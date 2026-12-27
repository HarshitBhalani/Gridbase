import {
  DEFAULT_RATING,
  FIELD_TYPES,
  type FieldOptionsInput,
  type FieldType,
} from '@gridbase/shared';
import {
  Banknote,
  Barcode,
  Calendar,
  CalendarClock,
  CalendarPlus,
  CircleChevronDown,
  Hash,
  History,
  Link,
  ListChecks,
  ListOrdered,
  Mail,
  MousePointerClick,
  Paperclip,
  Percent,
  Phone,
  Sigma,
  SquareCheck,
  SquareFunction,
  Star,
  Tally5,
  TextSearch,
  Timer,
  Type,
  UserRound,
  UserRoundPen,
  UserRoundPlus,
  Waypoints,
  type LucideIcon,
} from 'lucide-react';
import { usualCurrency } from '@/lib/currencies';

/** What people choose as the type of a field. Several can share one type, with other options. */
export interface FieldKind {
  type: FieldType;
  /** The options that tell it apart from others of the same type. */
  options?: FieldOptionsInput;
  name: string;
  about: string;
  icon: LucideIcon;
}

/** In the order in which they are offered. The plain version of a type comes first. */
export const FIELD_KINDS: { group: string; kinds: FieldKind[] }[] = [
  {
    group: 'Text',
    kinds: [
      { type: 'TEXT', name: 'Text', about: 'Names, notes and everything else.', icon: Type },
      {
        type: 'TEXT',
        options: { format: 'email' },
        name: 'Email',
        about: 'An address to write to.',
        icon: Mail,
      },
      {
        type: 'TEXT',
        options: { format: 'url' },
        name: 'Link (web address)',
        about: 'A page that opens with a click.',
        icon: Link,
      },
      {
        type: 'TEXT',
        options: { format: 'phone' },
        name: 'Phone',
        about: 'A number to call.',
        icon: Phone,
      },
      {
        type: 'TEXT',
        options: { format: 'barcode' },
        name: 'Barcode',
        about: 'The code on a product or a ticket.',
        icon: Barcode,
      },
    ],
  },
  {
    group: 'Numbers',
    kinds: [
      { type: 'NUMBER', name: 'Number', about: 'Counts, sizes and measurements.', icon: Hash },
      {
        type: 'NUMBER',
        options: { format: 'currency' },
        name: 'Currency',
        about: 'Prices and other amounts of money.',
        icon: Banknote,
      },
      {
        type: 'NUMBER',
        options: { format: 'percent' },
        name: 'Percent',
        about: 'A part of a whole, such as 25%.',
        icon: Percent,
      },
      {
        type: 'NUMBER',
        options: { format: 'duration' },
        name: 'Duration',
        about: 'Hours and minutes, such as 1:30.',
        icon: Timer,
      },
      {
        type: 'NUMBER',
        options: { format: 'rating' },
        name: 'Rating',
        about: 'One star or more.',
        icon: Star,
      },
    ],
  },
  {
    group: 'Dates and choices',
    kinds: [
      { type: 'DATE', name: 'Date', about: 'A day, without a time.', icon: Calendar },
      {
        type: 'DATETIME',
        name: 'Date and time',
        about: 'A moment. Everyone sees it in their own time zone.',
        icon: CalendarClock,
      },
      { type: 'CHECKBOX', name: 'Checkbox', about: 'Yes or no.', icon: SquareCheck },
      { type: 'SELECT', name: 'Select', about: 'One of your choices.', icon: CircleChevronDown },
      {
        type: 'MULTISELECT',
        name: 'Multiple select',
        about: 'Any number of your choices.',
        icon: ListChecks,
      },
    ],
  },
  {
    group: 'People and files',
    kinds: [
      { type: 'USER', name: 'Person', about: 'Someone from the workspace.', icon: UserRound },
      {
        type: 'FILES',
        name: 'Files',
        about: 'Pictures, documents and other files.',
        icon: Paperclip,
      },
    ],
  },
  {
    group: 'From other tables',
    kinds: [
      {
        type: 'LINK',
        name: 'Linked records',
        about: 'Records of another table, such as the client of a project.',
        icon: Waypoints,
      },
      {
        type: 'LOOKUP',
        name: 'Lookup',
        about: 'Shows a field of the linked records.',
        icon: TextSearch,
      },
      {
        type: 'ROLLUP',
        name: 'Rollup',
        about: 'Adds up a field of the linked records, or finds its average, first or last value.',
        icon: Sigma,
      },
      {
        type: 'ROLLUP',
        options: { calculation: 'count' },
        name: 'Count',
        about: 'How many records are linked.',
        icon: Tally5,
      },
    ],
  },
  {
    group: 'Filled in by itself',
    kinds: [
      {
        type: 'FORMULA',
        name: 'Formula',
        about: 'Calculates with the other fields of the record.',
        icon: SquareFunction,
      },
      {
        type: 'BUTTON',
        name: 'Button',
        about: 'Opens a web address that is made for each record.',
        icon: MousePointerClick,
      },
      {
        type: 'AUTONUMBER',
        name: 'Automatic number',
        about: 'Counts the records: 1, 2, 3 and so on.',
        icon: ListOrdered,
      },
      {
        type: 'CREATED_AT',
        name: 'Created at',
        about: 'When the record was added.',
        icon: CalendarPlus,
      },
      {
        type: 'UPDATED_AT',
        name: 'Last changed at',
        about: 'When something in the record was last changed.',
        icon: History,
      },
      {
        type: 'CREATED_BY',
        name: 'Created by',
        about: 'Who added the record.',
        icon: UserRoundPlus,
      },
      {
        type: 'UPDATED_BY',
        name: 'Last changed by',
        about: 'Who last changed something in the record.',
        icon: UserRoundPen,
      },
    ],
  },
];

export const ALL_KINDS = FIELD_KINDS.flatMap(({ kinds }) => kinds);

/** A field, a planned one, or only a type. */
export interface OfSomeKind {
  type: FieldType;
  options?: FieldOptionsInput;
}

export function kindOf({ type, options = {} }: OfSomeKind): FieldKind {
  return ALL_KINDS.findLast(
    (kind) =>
      kind.type === type &&
      Object.entries(kind.options ?? {}).every(
        ([key, value]) => options[key as keyof FieldOptionsInput] === value,
      ),
  )!;
}

/** The names of the plain types. */
export const typeLabels = Object.fromEntries(
  FIELD_TYPES.map((type) => [type, kindOf({ type }).name]),
) as Record<FieldType, string>;

/** What a new field of this kind starts with. */
export function firstOptions({ options }: FieldKind): FieldOptionsInput {
  switch (options?.format) {
    case 'currency':
      return { ...options, currency: usualCurrency() };
    case 'rating':
      return { ...options, max: DEFAULT_RATING };
    default:
      return { ...options };
  }
}
