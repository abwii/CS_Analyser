import { expect, it } from 'vitest'
import { formatFileSize } from './fileSize'

it('picks the unit', () => {
  expect([0, 900, 311_649_027, 1_440_000_000].map(formatFileSize)).toEqual(['0 kB', '1 kB', '312 MB', '1.4 GB'])
})
