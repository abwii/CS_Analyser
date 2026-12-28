import type { VetoFormat, VetoOrder } from '../types'

export const VETO_FORMATS: VetoFormat[] = ['BO1', 'BO3']

/** Who bans when in a best of one, on seven maps. A best of three always alternates. */
export const VETO_ORDERS: { value: VetoOrder; label: string }[] = [
  { value: 'esl', label: 'ESL and FACEIT: 1, 2, 2, 1 bans' },
  { value: 'major', label: 'Major: 2, 3, 1 bans' },
  { value: 'alternate', label: 'One ban each in turn' },
]
