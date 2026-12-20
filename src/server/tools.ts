// Optional external tool discovery. Reports availability and versions only;
// never returns absolute paths to the browser.
export type ToolReport = { name: string; available: boolean; version?: string; neededBy: string }

export async function probeTool(name: string, neededBy: string): Promise<ToolReport> {
  const path = Bun.which(name)
  if (!path) return { name, available: false, neededBy }
  try {
    const proc = Bun.spawn([path, '-version'], { stdout: 'pipe', stderr: 'ignore' })
    const text = await new Response(proc.stdout).text()
    await proc.exited
    const version = text.split(/\r?\n/)[0]?.match(/version\s+(\S+)/)?.[1]
    return { name, available: true, ...(version ? { version } : {}), neededBy }
  } catch {
    return { name, available: false, neededBy }
  }
}

export async function probeOptionalTools(): Promise<ToolReport[]> {
  return Promise.all([probeTool('ffmpeg', 'M3 rendering (T06)'), probeTool('ffprobe', 'M3 inspection (T06)')])
}
