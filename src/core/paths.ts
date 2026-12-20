// Portable relative-path rules for members of an editable source.
// Pure string checks: the server still verifies canonical containment on disk.

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i
const SEGMENT = /^[A-Za-z0-9_][A-Za-z0-9 ._-]{0,95}$/

export type PathProblem =
  | 'empty'
  | 'too-long'
  | 'absolute'
  | 'drive'
  | 'scheme'
  | 'backslash'
  | 'control'
  | 'traversal'
  | 'segment'
  | 'reserved'

/** Returns null when `path` is a safe relative member path, otherwise the first problem found. */
export function relativePathProblem(path: string): PathProblem | null {
  if (path.length === 0) return 'empty'
  if (path.length > 240) return 'too-long'
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(path)) return 'control'
  if (path.includes('\\')) return 'backslash'
  if (path.startsWith('/')) return 'absolute'
  if (/^[A-Za-z]:/.test(path)) return 'drive'
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(path)) return 'scheme'
  for (const segment of path.split('/')) {
    if (segment === '..' || segment === '.') return 'traversal'
    if (!SEGMENT.test(segment) || segment.endsWith('.') || segment.endsWith(' ')) return 'segment'
    if (WINDOWS_RESERVED.test(segment)) return 'reserved'
  }
  return null
}

export function describePathProblem(problem: PathProblem): string {
  switch (problem) {
    case 'empty':
      return 'is empty'
    case 'too-long':
      return 'is longer than 240 characters'
    case 'absolute':
      return 'must be relative, not absolute'
    case 'drive':
      return 'must not name a drive'
    case 'scheme':
      return 'must be a local file, not a URL or remote reference'
    case 'backslash':
      return 'must use forward slashes'
    case 'control':
      return 'contains control characters'
    case 'traversal':
      return 'escapes the project directory'
    case 'segment':
      return 'contains an unsupported file name'
    case 'reserved':
      return 'uses a reserved Windows device name'
  }
}
