import type { SeatCapacity } from '../types/index.ts';

export const VALID_SEAT_CAPACITIES: SeatCapacity[] = [40, 42, 44, 45, 46];

export const ENGINE_COVER_SEAT_PAIRS: Array<[string, string]> = [
  ['E-1', 'E-2'],
  ['E-3', 'E-4'],
  ['E-5', 'E-6'],
];

export const ENGINE_COVER_SEATS: string[] = ['E-1', 'E-2', 'E-3', 'E-4', 'E-5', 'E-6'];

export function isValidSeatCapacity(value: unknown): value is SeatCapacity {
  const num = Number(value);
  return num === 40 || num === 42 || num === 44 || num === 45 || num === 46;
}

export function normalizeSeatCapacity(value: unknown, fallback: SeatCapacity = 42): SeatCapacity {
  const num = Number(value);
  if (num === 40 || num === 42 || num === 44 || num === 45 || num === 46) {
    return num;
  }
  return fallback;
}

export function supportsEngineCover(capacity: SeatCapacity): boolean {
  return capacity === 44 || capacity === 45 || capacity === 46;
}

export function hasEx1Seat(capacity: SeatCapacity): boolean {
  return capacity === 42 || capacity === 45 || capacity === 46;
}

export function getStandardRowLetters(capacity: SeatCapacity): string[] {
  if (capacity === 42) {
    return ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'];
  }
  return ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];
}

export interface RearRowConfig {
  rowLetter: string;
  mode: 'five' | 'four_split';
  left?: [string, string];
  right?: [string, string];
  seats: string[];
}

export function getRearRowConfig(capacity: SeatCapacity): RearRowConfig | null {
  if (capacity === 40) {
    return null;
  }
  if (capacity === 42) {
    return {
      rowLetter: 'J',
      mode: 'five',
      seats: ['J1', 'J2', 'J3', 'J4', 'J5'],
    };
  }
  if (capacity === 44 || capacity === 45) {
    return {
      rowLetter: 'K',
      mode: 'four_split',
      left: ['K1', 'K2'],
      right: ['K3', 'K4'],
      seats: ['K1', 'K2', 'K3', 'K4'],
    };
  }
  return {
    rowLetter: 'K',
    mode: 'five',
    seats: ['K1', 'K2', 'K3', 'K4', 'K5'],
  };
}

export function getEffectiveSeatCapacity(
  seatCapacity: SeatCapacity,
  hasEngineCoverSeats?: boolean
): number {
  const base = normalizeSeatCapacity(seatCapacity);
  const engineCount = supportsEngineCover(base) && hasEngineCoverSeats ? 6 : 0;
  return base + engineCount;
}

export function generateValidSeatList(
  capacity: SeatCapacity,
  hasEngineCoverSeats?: boolean
): string[] {
  const normalized = normalizeSeatCapacity(capacity);
  const seats: string[] = [];

  for (const row of getStandardRowLetters(normalized)) {
    seats.push(`${row}1`, `${row}2`, `${row}3`, `${row}4`);
  }

  const rear = getRearRowConfig(normalized);
  if (rear) {
    seats.push(...rear.seats);
  }

  if (hasEx1Seat(normalized)) {
    seats.push('EX-1');
  }

  if (supportsEngineCover(normalized) && hasEngineCoverSeats) {
    seats.push(...ENGINE_COVER_SEATS);
  }

  return seats;
}

export function getSeatPlanDescription(capacity: SeatCapacity): string {
  switch (capacity) {
    case 40:
      return 'A–J (১০ সারি × ৪ = ৪০)';
    case 42:
      return 'A–I (৩৬) + J (৫) + EX-1';
    case 44:
      return 'A–J (৪০) + K (৪, মাঝখানে ফাঁকা)';
    case 45:
      return 'A–J (৪০) + K (৪) + EX-1';
    case 46:
      return 'A–J (৪০) + K (৫) + EX-1';
  }
}
