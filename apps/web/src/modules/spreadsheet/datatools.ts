/**
 * OfficeForge Suite - data tools: remove duplicates, text to columns, Flash Fill,
 * regex find and replace, Goal Seek
 * Designed and built by Arpit Mishra - https://arpitmishra.online
 */
import { activeBook, activeRange, activeSheet, engine } from './univer';
import { coerce } from './io';

type Cell = string | number | boolean | null;

function requireRange() {
  const range = activeRange();
  if (!range) throw new Error('Select some cells first');
  return range;
}

const values = (range: NonNullable<ReturnType<typeof activeRange>>) => range.getValues() as Cell[][];

/* --------------------------------------------------------- remove duplicates */

export function removeDuplicates(hasHeader: boolean, columns: number[] | null): { removed: number; kept: number } {
  const range = requireRange();
  const grid = values(range);
  const head = hasHeader ? grid.slice(0, 1) : [];
  const body = hasHeader ? grid.slice(1) : grid;
  const cols = columns ?? grid[0].map((_, i) => i);
  const seen = new Set<string>();
  const unique = body.filter((row) => {
    const key = cols.map((c) => `${typeof row[c]}:${String(row[c] ?? '').trim().toLowerCase()}`).join('\u0001');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const removed = body.length - unique.length;
  if (removed > 0) {
    const blank = Array<Cell>(grid[0].length).fill('');
    range.setValues([...head, ...unique, ...Array.from({ length: removed }, () => blank)] as never);
  }
  return { removed, kept: unique.length };
}

/* ----------------------------------------------------------- text to columns */

export function textToColumns(delimiter: string, mergeRepeats: boolean): { rows: number; columns: number } {
  const range = requireRange();
  if (range.getWidth() !== 1) throw new Error('Select a single column to split');
  const source = values(range).map((r) => String(r[0] ?? ''));
  const splitter = delimiter === ' ' && mergeRepeats ? /\s+/ : null;
  const parts = source.map((text) => {
    if (text === '') return [''];
    let out = splitter ? text.trim().split(splitter) : text.split(delimiter);
    if (mergeRepeats && !splitter) out = out.filter((p, i) => p !== '' || i === 0);
    return out.map((p) => p.trim());
  });
  const width = Math.max(...parts.map((p) => p.length));
  if (width < 2) throw new Error('That delimiter does not appear in the selected cells');
  const grid = parts.map((p) => Array.from({ length: width }, (_, i) => coerce(p[i] ?? '')));
  activeSheet().getRange(range.getRow(), range.getColumn(), grid.length, width).setValues(grid as never);
  return { rows: grid.length, columns: width };
}

/* ---------------------------------------------------------------- Flash Fill */

const TRANSFORMS: Record<string, (s: string) => string> = {
  same: (s) => s,
  upper: (s) => s.toUpperCase(),
  lower: (s) => s.toLowerCase(),
  title: (s) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase(),
  initial: (s) => s.charAt(0),
  initialUpper: (s) => s.charAt(0).toUpperCase(),
};

type Step =
  | { kind: 'literal'; text: string }
  | { kind: 'token'; col: number; pos: number; fromEnd: boolean; transform: string }
  | { kind: 'whole'; col: number; transform: string };

const tokenize = (s: string) => s.split(/[^A-Za-z0-9\u00C0-\uFFFF]+/).filter(Boolean);

function applyStep(step: Step, inputs: string[]): string | null {
  if (step.kind === 'literal') return step.text;
  const src = inputs[step.col] ?? '';
  if (step.kind === 'whole') return TRANSFORMS[step.transform](src);
  const tokens = tokenize(src);
  const token = step.fromEnd ? tokens[tokens.length - 1 - step.pos] : tokens[step.pos];
  return token === undefined ? null : TRANSFORMS[step.transform](token);
}

function applyProgram(program: Step[], inputs: string[]): string | null {
  let out = '';
  for (const step of program) {
    const part = applyStep(step, inputs);
    if (part === null) return null;
    out += part;
  }
  return out;
}

/** Every way to build `target` from tokens of the inputs plus short literals. */
function synthesize(inputs: string[], target: string, limit = 400): Step[][] {
  const atoms: { step: Step; text: string }[] = [];
  inputs.forEach((src, col) => {
    for (const transform of ['same', 'upper', 'lower', 'title']) {
      const text = TRANSFORMS[transform](src);
      if (text) atoms.push({ step: { kind: 'whole', col, transform }, text });
    }
    const tokens = tokenize(src);
    tokens.forEach((tok, pos) => {
      for (const transform of Object.keys(TRANSFORMS)) {
        const text = TRANSFORMS[transform](tok);
        if (!text) continue;
        atoms.push({ step: { kind: 'token', col, pos, fromEnd: false, transform }, text });
        atoms.push({ step: { kind: 'token', col, pos: tokens.length - 1 - pos, fromEnd: true, transform }, text });
      }
    });
  });
  // Longer matches first, so whole words win over single initials.
  atoms.sort((a, b) => b.text.length - a.text.length);

  const results: Step[][] = [];
  const walk = (at: number, program: Step[], literals: number) => {
    if (results.length >= limit || program.length > 8) return;
    if (at === target.length) {
      results.push(program);
      return;
    }
    for (const atom of atoms) {
      if (target.startsWith(atom.text, at)) walk(at + atom.text.length, [...program, atom.step], literals);
    }
    if (literals < 6) {
      const last = program[program.length - 1];
      const ch = target[at];
      const next = last?.kind === 'literal'
        ? [...program.slice(0, -1), { kind: 'literal', text: last.text + ch } as Step]
        : [...program, { kind: 'literal', text: ch } as Step];
      walk(at + 1, next, literals + 1);
    }
  };
  walk(0, [], 0);
  return results;
}

const literalCost = (p: Step[]) => p.reduce((n, s) => n + (s.kind === 'literal' ? s.text.replace(/[^A-Za-z0-9]/g, '').length * 3 + 1 : 0), 0);

/**
 * Select the column to fill, with one or more examples typed at the top.
 * The columns to its left in the same rows are the inputs.
 */
export function flashFill(): { filled: number } {
  const range = requireRange();
  if (range.getWidth() !== 1) throw new Error('Select the single column you want filled, including your example cells');
  const col = range.getColumn();
  if (col === 0) throw new Error('Flash Fill needs source data in the columns to the left');
  const row = range.getRow();
  const height = range.getHeight();
  const sheet = activeSheet();

  // Use up to 4 columns immediately to the left as inputs.
  const inputCols = Math.min(4, col);
  const inputs = (sheet.getRange(row, col - inputCols, height, inputCols).getValues() as Cell[][]).map((r) => r.map((v) => String(v ?? '')));
  const targets = values(range).map((r) => String(r[0] ?? ''));

  const examples = targets.map((t, i) => ({ t, i })).filter((e) => e.t !== '');
  if (examples.length === 0) throw new Error('Type at least one example in the first cell of the selection');
  if (examples.length === height) throw new Error('Every selected cell already has a value. Leave the cells to fill empty.');

  const candidates = synthesize(inputs[examples[0].i], examples[0].t)
    .filter((p) => p.some((s) => s.kind !== 'literal'))
    .filter((p) => examples.every((e) => applyProgram(p, inputs[e.i]) === e.t))
    .sort((a, b) => literalCost(a) - literalCost(b) || a.length - b.length);
  if (candidates.length === 0) throw new Error('No pattern links your examples to the columns on the left. Add another example and try again.');

  const program = candidates[0];
  let filled = 0;
  const out = targets.map((t, i) => {
    if (t !== '') return [t];
    if (inputs[i].every((s) => s === '')) return [''];
    const v = applyProgram(program, inputs[i]);
    if (v === null) return [''];
    filled++;
    return [v];
  });
  range.setValues(out as never);
  return { filled };
}

/* --------------------------------------------------- regex find and replace */

export interface RegexOptions {
  pattern: string;
  replacement: string;
  regex: boolean;
  matchCase: boolean;
  wholeCell: boolean;
  scope: 'selection' | 'sheet' | 'workbook';
  includeFormulas: boolean;
}

function buildRegex(o: RegexOptions): RegExp {
  if (!o.pattern) throw new Error('Enter something to find');
  let source = o.regex ? o.pattern : o.pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (o.wholeCell) source = `^(?:${source})$`;
  try {
    return new RegExp(source, o.matchCase ? 'g' : 'gi');
  } catch (err) {
    throw new Error(`Invalid regular expression: ${(err as Error).message}`);
  }
}

/** Count matches, or replace them when `apply` is true. */
export function regexReplace(o: RegexOptions, apply: boolean): { cells: number; matches: number } {
  const re = buildRegex(o);
  const book = activeBook();
  const targets =
    o.scope === 'workbook'
      ? book.getSheets().map((s) => s.getDataRange())
      : o.scope === 'sheet'
        ? [activeSheet().getDataRange()]
        : [requireRange()];
  let cells = 0;
  let matches = 0;
  for (const range of targets) {
    const grid = values(range);
    const formulas = range.getFormulas();
    let changed = false;
    const next = grid.map((row, r) =>
      row.map((v, c) => {
        const formula = formulas[r]?.[c];
        if (formula) {
          if (!o.includeFormulas) return { f: formula };
          const hits = formula.match(re);
          if (!hits) return { f: formula };
          cells++;
          matches += hits.length;
          changed = true;
          return { f: formula.replace(re, o.replacement) };
        }
        if (v === null || v === '' || typeof v === 'boolean') return { v };
        const text = String(v);
        const hits = text.match(re);
        if (!hits) return { v };
        cells++;
        matches += hits.length;
        changed = true;
        return { v: coerce(text.replace(re, o.replacement)) };
      }),
    );
    if (apply && changed) range.setValues(next as never);
  }
  return { cells, matches };
}

/* ----------------------------------------------------------------- Goal Seek */

async function recalc() {
  const formula = engine().api.getFormula();
  formula.executeCalculation();
  await formula.onCalculationResultApplied(4000).catch(() => undefined);
}

/**
 * Change `changingCell` until the formula in `targetCell` equals `goal`.
 * Uses the secant method with a bisection fallback, like Excel's Goal Seek.
 */
export async function goalSeek(targetCell: string, goal: number, changingCell: string): Promise<{ found: boolean; value: number; result: number; iterations: number }> {
  const sheet = activeSheet();
  const target = sheet.getRange(targetCell.trim().toUpperCase());
  const input = sheet.getRange(changingCell.trim().toUpperCase());
  if (!target.getFormula()) throw new Error(`${targetCell.toUpperCase()} must contain a formula`);
  if (input.getFormula()) throw new Error(`${changingCell.toUpperCase()} must contain a plain number, not a formula`);
  const original = Number(input.getValue()) || 0;

  const evaluate = async (x: number) => {
    input.setValue(x);
    await recalc();
    const y = Number(target.getValue());
    if (!Number.isFinite(y)) throw new Error('The formula did not return a number');
    return y - goal;
  };

  const tolerance = Math.max(1e-7, Math.abs(goal) * 1e-9);
  let x0 = original;
  let f0: number;
  try {
    f0 = await evaluate(x0);
  } catch (err) {
    input.setValue(original);
    throw err;
  }
  if (Math.abs(f0) <= tolerance) return { found: true, value: x0, result: f0 + goal, iterations: 0 };
  let x1 = x0 === 0 ? 1 : x0 * 1.1 + 0.01;
  let f1 = await evaluate(x1);
  let bracket: [number, number, number, number] | null = f0 * f1 < 0 ? [x0, f0, x1, f1] : null;

  let iterations = 1;
  for (; iterations <= 60 && Math.abs(f1) > tolerance; iterations++) {
    let x2: number;
    if (bracket && iterations % 4 === 0) x2 = (bracket[0] + bracket[2]) / 2;
    else if (f1 === f0) x2 = x1 + (Math.abs(x1) + 1) * 0.5;
    else x2 = x1 - (f1 * (x1 - x0)) / (f1 - f0);
    if (!Number.isFinite(x2)) break;
    const f2 = await evaluate(x2);
    if (bracket) {
      if (bracket[1] * f2 < 0) bracket = [bracket[0], bracket[1], x2, f2];
      else bracket = [x2, f2, bracket[2], bracket[3]];
    } else if (f1 * f2 < 0) bracket = [x1, f1, x2, f2];
    x0 = x1;
    f0 = f1;
    x1 = x2;
    f1 = f2;
  }
  const found = Math.abs(f1) <= tolerance * 1000 || Math.abs(f1) < 1e-4;
  if (!found) {
    input.setValue(original);
    await recalc();
  }
  return { found, value: x1, result: f1 + goal, iterations };
}
