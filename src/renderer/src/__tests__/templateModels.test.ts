import { expect, it } from 'vitest'
import { indexModels } from '../utils/templateModels'

it('only repairs moved files with an unambiguous name and preserves exact paths', () => {
  const paths = ['D:/one/a.gguf', 'D:/two/A.gguf', 'D:/two/b.gguf']
  const lookup = indexModels(paths.map(path => ({ path, name: path, folder: '', size: 1 })))
  expect(lookup('D:/ONE/A.gguf')).toBe('D:/ONE/A.gguf')
  expect(lookup('C:/old/a.gguf')).toBeUndefined()
  expect(lookup('C:/old/B.gguf')).toBe(paths[2])
  expect(lookup('missing.gguf')).toBeUndefined()
  expect(lookup()).toBeUndefined()
})
