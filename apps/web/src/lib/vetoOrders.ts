import type { VetoFormat, VetoOrder } from '../types'
import { tr } from './i18n'

export const VETO_FORMATS: VetoFormat[] = ['BO1', 'BO3']

/** Who bans when in a best of one, on seven maps. A best of three always alternates. */
export const VETO_ORDERS: { value: VetoOrder; label: string }[] = [
  { value: 'esl', label: tr('ESL and FACEIT: 1, 2, 2, 1 bans') },
  { value: 'major', label: tr('Major: 2, 3, 1 bans') },
  { value: 'alternate', label: tr('One ban each in turn') },
]
