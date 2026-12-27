import type { ChartGroup, ChartShape } from '@gridbase/shared';
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { formatNumber, formatShort, type NumberOptions } from '@/lib/format';
import { cn } from '@/lib/utils';

const EMPTY = '(Empty)';
const nameOf = ({ label }: ChartGroup) => label ?? EMPTY;

interface ChartProps {
  shape: ChartShape;
  title: string;
  groups: ChartGroup[];
  /** How the numbers look. */
  options?: NumberOptions;
}

export function Chart({ groups, ...props }: ChartProps) {
  const { shape, options } = props;
  const drawn = shape === 'donut' ? groups.filter(({ value }) => (value ?? 0) > 0) : groups;
  if (!drawn.some(({ value }) => value !== null)) {
    return (
      <p className="grid flex-1 place-items-center text-sm text-muted-foreground">
        No records to show.
      </p>
    );
  }
  if (shape === 'bar') return <Bars groups={drawn} options={options} />;
  if (shape === 'donut') return <Donut groups={drawn} options={options} />;
  return <Plot {...props} groups={drawn} />;
}

/** Zero is always part of it, so the length of a bar means something. */
const rangeOf = (groups: ChartGroup[]) => {
  const values = groups.map(({ value }) => value ?? 0);
  return { min: Math.min(0, ...values), max: Math.max(0, ...values) };
};

/** One row for each group, with its number at the end of the bar. */
function Bars({ groups, options }: Pick<ChartProps, 'groups' | 'options'>) {
  const { min, max } = rangeOf(groups);
  const percent = (value: number) => ((value - min) / (max - min || 1)) * 100;
  const texts = groups.map(({ value }) => (value === null ? '–' : formatShort(value, options)));
  const room = `${Math.max(...texts.map((text) => text.length)) + 2}ch`;
  return (
    <ul className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto">
      {groups.map((group, index) => {
        const value = group.value ?? 0;
        const [from, to] = [percent(Math.min(0, value)), percent(Math.max(0, value))];
        return (
          <li
            key={index}
            className="grid grid-cols-[minmax(3rem,30%)_1fr] items-center gap-3 rounded-md px-1 py-1 text-sm hover:bg-muted"
          >
            <span className="truncate" title={nameOf(group)}>
              {nameOf(group)}
            </span>
            <span className="relative h-5 tabular-nums" style={{ marginRight: room }}>
              <span
                className={cn(
                  'absolute inset-y-0 bg-chart-1',
                  value < 0 ? 'rounded-l-sm' : 'rounded-r-sm',
                )}
                style={{ left: `${from}%`, width: `${to - from}%` }}
              />
              <span
                className="absolute inset-y-0 pl-2 leading-5 whitespace-nowrap"
                style={{ left: `${to}%` }}
              >
                {texts[index]}
              </span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function useSize() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(() =>
      setSize({ width: element.clientWidth, height: element.clientHeight }),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, ...size };
}

/** Round numbers that cover the range: 0, 20, 40, 60. */
export function ticksFor({ min, max }: { min: number; max: number }, whole: boolean, wanted = 4) {
  const rough = (max - min || 1) / wanted;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((factor) => factor * power).find((size) => size >= rough)!;
  const size = whole ? Math.max(1, step) : step;
  const from = Math.floor(min / size);
  const to = Math.max(from + 1, Math.ceil(max / size));
  return Array.from({ length: to - from + 1 }, (_, index) => (from + index) * size);
}

/** Times are counted in hours and quarters of an hour, not in hundreds of seconds. */
function unitFor({ min, max }: { min: number; max: number }, options: NumberOptions = {}) {
  if (options.format !== 'duration') return 1;
  const hours = (max - min) / 3600;
  return hours >= 4 ? 3600 : hours >= 1 ? 900 : 60;
}

const CHARACTER = 6.6;
const MAX_LABEL = 110;
const TOP = 10;
const BOTTOM = 28;
const MAX_COLUMN = 24;
const MAX_DOTS = 24;

/** Columns or a line over the groups. Pointing at a group shows its number. */
function Plot({ shape, title, groups, options }: ChartProps) {
  const { ref, width, height } = useSize();
  const [active, setActive] = useState<number>();
  const whole = groups.every(({ value }) => Number.isInteger(value ?? 0));
  const { min, max } = rangeOf(groups);
  const unit = unitFor({ min, max }, options);
  const ticks = ticksFor({ min: min / unit, max: max / unit }, whole || unit > 1).map(
    (tick) => tick * unit,
  );
  const [low, high] = [ticks[0]!, ticks.at(-1)!];
  const left = Math.max(...ticks.map((tick) => formatShort(tick, options).length)) * CHARACTER + 14;
  const band = Math.max(0, width - left - 4) / groups.length;
  const x = (index: number) => left + band * (index + 0.5);
  const y = (value: number) =>
    TOP + ((high - value) / (high - low)) * Math.max(0, height - TOP - BOTTOM);
  const column = Math.min(MAX_COLUMN, Math.max(1, band - 2));

  const longest = Math.max(...groups.map((group) => nameOf(group).length)) * CHARACTER + 14;
  const labelWidth = Math.min(MAX_LABEL, longest);
  // Not every group has room for its name.
  const every = Math.max(1, Math.ceil(labelWidth / band));
  const letters = Math.floor((Math.max(band, labelWidth) - 8) / CHARACTER);
  const short = (text: string) => (text.length > letters ? `${text.slice(0, letters - 1)}…` : text);

  function onPointerMove(event: PointerEvent<SVGSVGElement>) {
    const offset = event.clientX - event.currentTarget.getBoundingClientRect().left - left;
    setActive(Math.max(0, Math.min(groups.length - 1, Math.floor(offset / band))));
  }
  function onKeyDown(event: KeyboardEvent) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    setActive(Math.max(0, Math.min(groups.length - 1, (active ?? (step > 0 ? -1 : 1)) + step)));
  }

  const pointed = active === undefined ? undefined : groups[active];
  return (
    <div ref={ref} className="relative min-h-0 flex-1">
      <table className="sr-only">
        <caption>{title}</caption>
        <tbody>
          {groups.map((group, index) => (
            <tr key={index}>
              <th scope="row">{nameOf(group)}</th>
              <td>{formatNumber(group.value, options)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {width > 0 && (
        <svg
          role="img"
          aria-label={`Chart: ${title}`}
          tabIndex={0}
          width={width}
          height={height}
          className="absolute inset-0 rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          onPointerMove={onPointerMove}
          onPointerLeave={() => setActive(undefined)}
          onBlur={() => setActive(undefined)}
          onKeyDown={onKeyDown}
        >
          {ticks.map((tick) => (
            <g key={tick}>
              <line
                x1={left}
                x2={width}
                y1={y(tick)}
                y2={y(tick)}
                className={tick === 0 ? 'stroke-input' : 'stroke-border'}
              />
              <text
                x={left - 8}
                y={y(tick)}
                dy="0.32em"
                textAnchor="end"
                className="fill-muted-foreground text-[0.6875rem] tabular-nums"
              >
                {formatShort(tick, options)}
              </text>
            </g>
          ))}
          {groups.map((group, index) =>
            index % every === 0 ? (
              <text
                key={index}
                x={x(index)}
                y={height - 8}
                textAnchor="middle"
                className="fill-muted-foreground text-[0.6875rem]"
              >
                {short(nameOf(group))}
              </text>
            ) : null,
          )}
          {shape === 'column' ? (
            groups.map(({ value }, index) =>
              value ? (
                <path
                  key={index}
                  d={columnPath(x(index) - column / 2, column, y(0), y(value))}
                  className={cn(
                    'fill-chart-1',
                    active !== undefined && active !== index && 'opacity-50',
                  )}
                />
              ) : null,
            )
          ) : (
            <>
              {active !== undefined && (
                <line
                  x1={x(active)}
                  x2={x(active)}
                  y1={TOP}
                  y2={height - BOTTOM}
                  className="stroke-input"
                />
              )}
              <path
                d={linePath(
                  groups.map(({ value }, index) => value !== null && [x(index), y(value)]),
                )}
                className="fill-none stroke-chart-1"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {groups.map(({ value }, index) =>
                value !== null && (groups.length <= MAX_DOTS || index === active) ? (
                  <circle
                    key={index}
                    cx={x(index)}
                    cy={y(value)}
                    r={index === active ? 5 : 4}
                    strokeWidth={2}
                    className="fill-chart-1 stroke-card"
                  />
                ) : null,
              )}
            </>
          )}
        </svg>
      )}
      {pointed && (
        <div
          role="status"
          className="pointer-events-none absolute top-0 z-10 max-w-48 rounded-lg bg-popover px-2.5 py-1.5 text-sm shadow-md ring-1 ring-foreground/10"
          style={
            x(active!) > width / 2 ? { right: width - x(active!) + 12 } : { left: x(active!) + 12 }
          }
        >
          <p className="font-semibold tabular-nums">{formatNumber(pointed.value, options)}</p>
          <p className="truncate text-xs text-muted-foreground">{nameOf(pointed)}</p>
        </div>
      )}
    </div>
  );
}

/** Round at the end of the value, straight at the zero line. */
function columnPath(left: number, width: number, zero: number, end: number) {
  const radius = Math.min(4, width / 2, Math.abs(zero - end));
  const inward = end < zero ? radius : -radius;
  return [
    `M${left},${zero}`,
    `V${end + inward}`,
    `Q${left},${end} ${left + radius},${end}`,
    `H${left + width - radius}`,
    `Q${left + width},${end} ${left + width},${end + inward}`,
    `V${zero}Z`,
  ].join('');
}

/** Stops at groups without a value, and goes on after them. */
function linePath(points: (false | [number, number])[]) {
  let started = false;
  return points
    .map((point) => {
      if (!point) {
        started = false;
        return '';
      }
      const command = started ? 'L' : 'M';
      started = true;
      return `${command}${point[0]},${point[1]}`;
    })
    .join('');
}

const COLORS = 7;
const colorOf = (index: number, name: string) =>
  name === OTHER ? 'var(--chart-other)' : `var(--chart-${index + 1})`;
const OTHER = 'Other';
const RADIUS = 46;
const LENGTH = 2 * Math.PI * RADIUS;
const GAP = 1.5;

/** The largest groups keep their order and colour, the rest becomes one group. */
function withOther(groups: ChartGroup[]) {
  const all = groups.map((group) => ({ name: nameOf(group), value: group.value! }));
  if (all.length <= COLORS) return all;
  const largest = new Set(all.toSorted((a, b) => b.value - a.value).slice(0, COLORS - 1));
  const rest = all.filter((group) => !largest.has(group));
  return [
    ...all.filter((group) => largest.has(group)),
    { name: OTHER, value: rest.reduce((sum, { value }) => sum + value, 0) },
  ];
}

function Donut({ groups, options }: Pick<ChartProps, 'groups' | 'options'>) {
  const [active, setActive] = useState<number>();
  const parts = withOther(groups);
  const total = parts.reduce((sum, { value }) => sum + value, 0);
  const starts = parts.map((_, index) =>
    parts.slice(0, index).reduce((sum, { value }) => sum + value, 0),
  );
  const share = (value: number) =>
    (value / total).toLocaleString(undefined, { style: 'percent', maximumFractionDigits: 0 });
  const faded = (index: number) => active !== undefined && active !== index && 'opacity-40';
  const center = formatShort(active === undefined ? total : parts[active]!.value, options);

  return (
    <div className="flex min-h-0 flex-1 flex-wrap items-center justify-center gap-x-8 gap-y-3 overflow-y-auto">
      <svg viewBox="0 0 116 116" aria-hidden className="w-44 shrink-0">
        {parts.map(({ name, value }, index) => (
          <circle
            key={index}
            cx={58}
            cy={58}
            r={RADIUS}
            fill="none"
            stroke={colorOf(index, name)}
            strokeWidth={16}
            strokeDasharray={`${Math.max(0.5, (value / total) * LENGTH - (parts.length > 1 ? GAP : 0))} ${LENGTH}`}
            strokeDashoffset={(-starts[index]! / total) * LENGTH}
            transform="rotate(-90 58 58)"
            className={cn('transition-opacity', faded(index))}
            onPointerEnter={() => setActive(index)}
            onPointerLeave={() => setActive(undefined)}
          />
        ))}
        <text
          x={58}
          y={58}
          dy="0.35em"
          textAnchor="middle"
          // Small enough for the hole in the middle.
          fontSize={Math.min(18, 126 / center.length)}
          className="fill-foreground font-semibold"
        >
          {center}
        </text>
      </svg>
      <ul className="flex max-w-full min-w-40 flex-col gap-1.5 text-sm">
        {parts.map(({ name, value }, index) => (
          <li
            key={index}
            className={cn('flex items-center gap-2 transition-opacity', faded(index))}
            onPointerEnter={() => setActive(index)}
            onPointerLeave={() => setActive(undefined)}
          >
            <span
              className="size-2.5 shrink-0 rounded-[3px]"
              style={{ background: colorOf(index, name) }}
            />
            <span className="min-w-0 flex-1 truncate" title={name}>
              {name}
            </span>
            <span className="pl-3 tabular-nums">{formatShort(value, options)}</span>
            <span className="w-10 text-right text-muted-foreground tabular-nums">
              {share(value)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
