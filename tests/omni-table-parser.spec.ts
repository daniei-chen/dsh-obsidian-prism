import { describe, expect, it } from 'vitest'
import { parseDelimitedTable, parseJsonLinesTable, parseTable } from '../src/theme/client/ui/OmniSidePane.tsx'

describe('Omni upstream table parsers', () => {
  it('keeps quoted commas, escaped quotes, embedded newlines, and CRLF rows', () => {
    const table = parseDelimitedTable('name,description\r\n"Ada, Lovelace","line one\nline two"\r\n"He said ""hi""",ok')
    expect(table.headers).toEqual(['name', 'description'])
    expect(table.rows).toEqual([
      ['Ada, Lovelace', 'line one\nline two'],
      ['He said "hi"', 'ok'],
    ])
  })

  it('detects tabs and pads ragged rows without dropping empty cells', () => {
    const table = parseTable('a\tb\tc\n1\t2\n3\t\t4', 'items.tsv')
    expect(table.delimiter).toBe('\t')
    expect(table.headers).toEqual(['a', 'b', 'c'])
    expect(table.rows).toEqual([['1', '2', ''], ['3', '', '4']])
  })

  it('builds a stable JSONL union and retains malformed input', () => {
    const table = parseJsonLinesTable('{"id":1,"name":"one"}\nnot-json\n{"name":"two","extra":{"ok":true}}')
    expect(table.headers).toEqual(['id', 'name', '_raw_invalid', 'extra'])
    expect(table.rows).toEqual([
      ['1', 'one', '', ''],
      ['', '', 'not-json', ''],
      ['', 'two', '', '{"ok":true}'],
    ])
    expect(table.malformedCount).toBe(1)
  })

  it('returns an empty table object for empty input', () => {
    expect(parseTable('', 'empty.csv')).toEqual({ headers: [], rows: [], delimiter: ',' })
  })
})
