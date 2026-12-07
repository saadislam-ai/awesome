/**
 * InferenceClient.decode (src/lib/inference.ts): images are decoded in the
 * worker (the File goes over, the pixels stay there), decode errors keep their
 * reason across the worker boundary, and browsers whose workers cannot read
 * pixels fall back to decoding on the page.
 *
 * By Dr. Saad Islam
 */
import { describe, expect, it, vi } from 'vitest'
import { ImageDecodeError, type DecodedImage } from '../src/lib/decode.ts'
import type { WorkerRequest, WorkerResponse } from '../src/lib/inference-protocol.ts'
import { InferenceClient } from '../src/lib/inference.ts'
import type { Manifest } from '../src/lib/manifest.ts'

type Reply = { result: unknown } | { error: string; decodeFailure?: ImageDecodeError['reason'] }

class FakeWorker {
  onmessage: ((e: MessageEvent<WorkerResponse>) => void) | null = null
  onerror: ((e: ErrorEvent) => void) | null = null
  onmessageerror: (() => void) | null = null
  sent: Array<{ msg: WorkerRequest; transfer: Transferable[] }> = []
  private readonly reply: (msg: WorkerRequest) => Reply
  constructor(reply: (msg: WorkerRequest) => Reply) {
    this.reply = reply
  }
  postMessage(msg: WorkerRequest, transfer: Transferable[] = []): void {
    this.sent.push({ msg, transfer })
    queueMicrotask(() => {
      const r = this.reply(msg)
      const data: WorkerResponse =
        'result' in r
          ? { type: 'result', id: msg.id, result: r.result as never }
          : { type: 'error', id: msg.id, message: r.error, decodeFailure: r.decodeFailure }
      this.onmessage?.({ data } as MessageEvent<WorkerResponse>)
    })
  }
  terminate(): void {}
  types(): string[] {
    return this.sent.map((s) => s.msg.type)
  }
}

const info = {
  width: 9459,
  height: 7094,
  naturalWidth: 12000,
  naturalHeight: 9000,
  downscaled: true,
  transparencyLost: false,
}

function pageDecoded(): DecodedImage {
  return {
    data: new Uint8ClampedArray(4 * 6),
    width: 3,
    height: 2,
    naturalWidth: 3,
    naturalHeight: 2,
    downscaled: false,
    transparencyLost: false,
  }
}

function setup(decodeReply: (msg: Extract<WorkerRequest, { type: 'decodeImage' }>) => Reply, workerDecode = true) {
  const worker = new FakeWorker((msg) => {
    switch (msg.type) {
      case 'decodeImage':
        return decodeReply(msg)
      case 'putImage':
        return { result: { imageId: msg.imageId, width: msg.image.width, height: msg.image.height } }
      case 'init':
        return { result: { crossOriginIsolated: true, threads: 4, manifestVersion: msg.manifest.version, workerDecode } }
      default:
        return { result: {} }
    }
  })
  const decodeOnPage = vi.fn(async () => pageDecoded())
  const client = new InferenceClient(() => worker as unknown as Worker, decodeOnPage)
  return { worker, client, decodeOnPage }
}

describe('InferenceClient.decode', () => {
  it('decodes in the worker: the File is posted as is and only sizes come back', async () => {
    const { worker, client, decodeOnPage } = setup((msg) => ({ result: { imageId: msg.imageId, ...info } }))
    const file = new File([new Uint8Array([0xff, 0xd8, 0xff])], 'big.jpg', { type: 'image/jpeg' })
    const handle = await client.decode(file)
    expect(worker.types()).toEqual(['decodeImage'])
    const sent = worker.sent[0]
    expect(sent.msg.type === 'decodeImage' && sent.msg.file).toBe(file)
    expect(sent.transfer).toEqual([])
    expect(handle).toMatchObject({ ...info })
    expect(typeof handle.id).toBe('string')
    expect(sent.msg.type === 'decodeImage' && sent.msg.imageId).toBe(handle.id)
    expect(decodeOnPage).not.toHaveBeenCalled()
  })

  it('rebuilds ImageDecodeError with its reason from the worker', async () => {
    const { client } = setup(() => ({ error: 'This file could not be read as an image. It may be damaged.', decodeFailure: 'unreadable' }))
    const err = await client.decode(new Blob(['x'])).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ImageDecodeError)
    expect((err as ImageDecodeError).reason).toBe('unreadable')
  })

  it('falls back to decoding on the page when the worker cannot read pixels, then stops asking the worker', async () => {
    const { worker, client, decodeOnPage } = setup(() => ({ error: 'no canvas', decodeFailure: 'no-pixel-access' }))
    const first = await client.decode(new Blob(['a']))
    expect(first).toMatchObject({ width: 3, height: 2, naturalWidth: 3, naturalHeight: 2, downscaled: false })
    expect(worker.types()).toEqual(['decodeImage', 'putImage'])
    // The page-decoded pixels are transferred, not copied.
    expect(worker.sent[1].transfer).toHaveLength(1)
    await client.decode(new Blob(['b']))
    expect(worker.types()).toEqual(['decodeImage', 'putImage', 'putImage'])
    expect(decodeOnPage).toHaveBeenCalledTimes(2)
  })

  it('decodes on the page right away when init says the worker cannot', async () => {
    const { worker, client } = setup(() => ({ error: 'should not be asked' }), false)
    await client.init({ version: 'test' } as Manifest)
    await client.decode(new Blob(['a']))
    expect(worker.types()).toEqual(['init', 'putImage'])
  })

  it('does not fall back for other errors', async () => {
    const { client, decodeOnPage } = setup(() => ({ error: 'boom' }))
    await expect(client.decode(new Blob(['a']))).rejects.toThrow('boom')
    expect(decodeOnPage).not.toHaveBeenCalled()
  })
})
