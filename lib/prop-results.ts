export type PropResultStatus = 'hit' | 'miss' | 'push' | 'pending';

export function gradePropResult(input: {
  actualValue: number | undefined;
  line: number;
  direction: 'over' | 'under' | null | undefined;
}): PropResultStatus {
  if (
    input.actualValue === undefined
    || !Number.isFinite(input.actualValue)
    || !Number.isFinite(input.line)
    || input.direction === undefined
  ) {
    return 'pending';
  }
  if (input.actualValue === input.line) return 'push';
  return (
    input.direction === 'over'
      ? input.actualValue > input.line
      : input.actualValue < input.line
  ) ? 'hit' : 'miss';
}
