// UDP receiver on 127.0.0.1 that parses DDP and reassembles frames (tests only).
import { parseDdp, type DdpPacket } from '../src/devices/ddp.ts'

// ---------------------------------------------------------------- loopback receiver

export type Receiver = { port: number; packets: DdpPacket[]; raw: Uint8Array[]; close(): void; frames(): Uint8Array[] }

export async function loopbackReceiver(): Promise<Receiver> {
  const packets: DdpPacket[] = []
  const raw: Uint8Array[] = []
  for (let attempt = 0; attempt < 20; attempt++) {
    const port = 20000 + Math.floor(Math.random() * 20000)
    try {
      const socket = await Bun.udpSocket({
        hostname: '127.0.0.1',
        port,
        socket: {
          data(_s, buf) {
            const bytes = new Uint8Array(buf)
            raw.push(bytes)
            packets.push(parseDdp(bytes))
          },
        },
      })
      return {
        port,
        packets,
        raw,
        close: () => socket.close(),
        /** Reassemble frames: data placed at its byte offset, a frame ends at PUSH. */
        frames() {
          const out: Uint8Array[] = []
          let buf: number[] = []
          for (const p of packets) {
            for (let i = 0; i < p.data.length; i++) buf[p.offset + i] = p.data[i]!
            if (p.push) {
              out.push(Uint8Array.from(buf, (v) => v ?? 0))
              buf = []
            }
          }
          return out
        },
      }
    } catch {
      // port in use: try another
    }
  }
  throw new Error('no loopback UDP port available')
}

