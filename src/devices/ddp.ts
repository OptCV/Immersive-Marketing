// DDP (Distributed Display Protocol) for WLED, per http://www.3waylabs.com/ddp/
// and https://kno.wled.ge/interfaces/ddp/ (checked 2026-12-20):
//   10-byte header · byte 0 flags: version 1 (0x40) | PUSH (0x01) on the last packet
//   byte 1: sequence 1–15 in the low nibble, incremented per packet (0 = unused)
//   byte 2: data type, 0x0B = RGB, 8 bits per channel (spec bit table; its example code uses 0x01)
//   byte 3: destination id, 1 = default output device
//   bytes 4–7: data offset in bytes, big-endian · bytes 8–9: data length, big-endian
//   payload ≤ 1440 bytes (480 RGB pixels) · UDP port 4048 · WLED ignores the timecode (not sent)
// The sender schedules frames itself; nothing here advances an animation clock.
import type { FrameMeta, LightSink } from './sender.ts'

export const DDP_PORT = 4048
export const DDP_HEADER = 10
export const DDP_MAX_DATA = 1440
export const DDP_VERSION_1 = 0x40
export const DDP_PUSH = 0x01
export const DDP_TYPE_RGB8 = 0x0b
export const DDP_ID_DEFAULT = 1

export type DdpPacket = { version: number; push: boolean; seq: number; type: number; id: number; offset: number; length: number; data: Uint8Array }

/** Next sequence number after `seq`, cycling 1–15. */
export const nextSeq = (seq: number) => (seq % 15) + 1

/**
 * Split one frame into DDP packets with byte offsets. Only the last packet
 * carries PUSH. Returns the packets and the sequence number of the last one.
 */
export function ddpPackets(frame: Uint8Array, startSeq: number, maxData = DDP_MAX_DATA): { packets: Uint8Array[]; lastSeq: number } {
  if (maxData < 3 || maxData > DDP_MAX_DATA || maxData % 3 !== 0) throw new Error('DDP payload size must be a multiple of 3 up to 1440')
  const packets: Uint8Array[] = []
  let seq = startSeq
  const total = Math.max(1, Math.ceil(frame.length / maxData))
  for (let i = 0; i < total; i++) {
    const offset = i * maxData
    const data = frame.subarray(offset, Math.min(frame.length, offset + maxData))
    const p = new Uint8Array(DDP_HEADER + data.length)
    const v = new DataView(p.buffer)
    p[0] = DDP_VERSION_1 | (i === total - 1 ? DDP_PUSH : 0)
    p[1] = seq & 0x0f
    p[2] = DDP_TYPE_RGB8
    p[3] = DDP_ID_DEFAULT
    v.setUint32(4, offset)
    v.setUint16(8, data.length)
    p.set(data, DDP_HEADER)
    packets.push(p)
    if (i < total - 1) seq = nextSeq(seq)
  }
  return { packets, lastSeq: seq }
}

export function parseDdp(packet: Uint8Array): DdpPacket {
  if (packet.length < DDP_HEADER) throw new Error(`DDP packet shorter than ${DDP_HEADER} bytes`)
  const v = new DataView(packet.buffer, packet.byteOffset, packet.byteLength)
  const flags = packet[0]!
  const length = v.getUint16(8)
  const hasTime = (flags & 0x10) !== 0
  const start = hasTime ? 14 : DDP_HEADER
  if (packet.length !== start + length) throw new Error(`DDP length field ${length} does not match ${packet.length - start} data bytes`)
  return { version: flags >> 6, push: (flags & DDP_PUSH) !== 0, seq: packet[1]! & 0x0f, type: packet[2]!, id: packet[3]!, offset: v.getUint32(4), length, data: packet.subarray(start) }
}

// ---------------------------------------------------------------- destination

export type Destination = { host: string; port: number }

/**
 * Operator-configured destination, validated strictly: an IPv4 literal (no DNS
 * names), unicast only (no 0.x, broadcast or multicast), port 1–65535. Loopback
 * addresses are accepted for rehearsal with a local test receiver.
 */
export function checkDestination(raw: unknown): { ok: true; destination: Destination } | { ok: false; error: string } {
  const d = raw as { host?: unknown; port?: unknown }
  if (!d || typeof d !== 'object' || typeof d.host !== 'string') return { ok: false, error: 'host is required' }
  const host = d.host.trim()
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (!m) return { ok: false, error: 'host must be an IPv4 address such as 192.168.1.50 (names are not resolved)' }
  const parts = m.slice(1).map(Number)
  if (parts.some((n) => n > 255)) return { ok: false, error: 'host is not a valid IPv4 address' }
  if (parts[0] === 0) return { ok: false, error: 'host 0.x.x.x is not a device address' }
  if (parts[0]! >= 224) return { ok: false, error: 'multicast and broadcast addresses are not allowed; use the controller’s own address' }
  if (parts[3] === 255) return { ok: false, error: 'addresses ending in .255 are usually broadcast; use the controller’s own address' }
  const port = d.port === undefined ? DDP_PORT : Number(d.port)
  if (!Number.isInteger(port) || port < 1 || port > 65535) return { ok: false, error: 'port must be 1–65535 (WLED uses 4048)' }
  return { ok: true, destination: { host, port } }
}

export const isLoopback = (d: Destination) => d.host.startsWith('127.')

// ---------------------------------------------------------------- sink

type UdpSocket = { send(data: Uint8Array, port: number, address: string): boolean; close(): void }

/** Unicast DDP sender. A successful socket write is not proof of delivery. */
export class DdpSink implements LightSink {
  readonly name = 'ddp'
  private seq = 1
  packetsSent = 0
  framesSent = 0

  private constructor(
    private socket: UdpSocket,
    readonly destination: Destination,
  ) {}

  static async open(destination: Destination): Promise<DdpSink> {
    const socket = (await Bun.udpSocket({})) as unknown as UdpSocket
    return new DdpSink(socket, destination)
  }

  async send(bytes: Uint8Array, _meta: FrameMeta): Promise<void> {
    const { packets, lastSeq } = ddpPackets(bytes, this.seq)
    for (const p of packets) {
      if (!this.socket.send(p, this.destination.port, this.destination.host)) throw new Error('the UDP socket refused the packet (send buffer full)')
      this.packetsSent++
    }
    this.seq = nextSeq(lastSeq)
    this.framesSent++
  }

  close(): void {
    this.socket.close()
  }
}
