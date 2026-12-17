/**
 * OfficeForge Suite - in-cell sparklines
 * Designed and built by Arpit Mishra - https://arpitmishra.online
 */
const BLOCKS = ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█'];

function flatten(input: unknown, out: number[]) {
  if (Array.isArray(input)) input.forEach((v) => flatten(v, out));
  else if (typeof input === 'number' && Number.isFinite(input)) out.push(input);
  else if (typeof input === 'string' && input.trim() !== '' && Number.isFinite(Number(input))) out.push(Number(input));
}

/** Turn any nesting of numbers into a string of block characters scaled min..max. */
export function sparkline(args: unknown): string {
  const nums: number[] = [];
  flatten(args, nums);
  if (nums.length === 0) return '';
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const span = max - min;
  return nums
    .map((n) => BLOCKS[span === 0 ? 3 : Math.min(BLOCKS.length - 1, Math.floor(((n - min) / span) * BLOCKS.length))])
    .join('');
}
