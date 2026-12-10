import type { HandoffRecord } from '../types/foundly.ts';

type ConfirmationState = Pick<HandoffRecord, 'status' | 'confirmedByOwner' | 'confirmedByFinder'>;

export function planHandoffConfirmation(current: ConfirmationState, side: 'owner' | 'finder') {
  const flag = side === 'owner' ? 'confirmedByOwner' : 'confirmedByFinder';
  if (current.status !== 'active' || current[flag]) return null;

  const status = current.confirmedByOwner || current.confirmedByFinder ? 'completed' : 'active';
  return { flag, status } as const;
}
