// The threads build.js works in: as many versions at once as there are processors and memory for.
import os from 'node:os'
import { Worker } from 'node:worker_threads'

// What the clients, the shapes and the choices of the version in hand take, and what stays free for others.
const EACH = 1.2 * 2 ** 30
const SPARE = 4 * 2 ** 30

export class Lanes {
  /** For `count` versions. `data` gives what lane.js is told at its start, and is only asked when a lane is. */
  constructor (count, data) {
    const most = Math.max(1, Math.min(os.availableParallelism(), Math.max(1, count), Math.floor((os.freemem() - SPARE) / EACH)))
    Object.assign(this, { most, data, all: [], waiting: [], done: 0, has: new Map() })
  }

  /** What lane.js answers for `entry` of clients.js, with the finished pack `zip` or without. */
  ask (entry, zip) {
    return new Promise((resolve, reject) => {
      this.waiting.push({ entry, zip, resolve, reject })
      this.next()
    })
  }

  next () {
    // The lane that made a version reads its pack back.
    for (const work of [...this.waiting]) {
      const own = this.has.get(work.entry)
      const lane = own ? !own.work && own : this.all.find(l => !l.work) ?? this.open()
      if (!lane) continue
      this.waiting.splice(this.waiting.indexOf(work), 1)
      lane.work = work
      if (!own) { this.has.set(work.entry, lane); this.done++ }
      lane.postMessage({ entry: work.entry, zip: work.zip })
    }
  }

  open () {
    if (this.all.length >= this.most) return
    this.known ??= this.data()
    const lane = new Worker(new URL('./lane.js', import.meta.url), { workerData: this.known, resourceLimits: { maxOldGenerationSizeMb: 4096 } })
    lane.on('message', ({ said, error }) => {
      const { resolve, reject } = lane.work
      lane.work = null
      if (error) reject(error)
      else resolve(said)
      this.next()
    })
    lane.on('error', error => lane.work?.reject(error))
    this.all.push(lane)
    return lane
  }

  /** Lets each lane come to its end by itself. */
  close () { for (const lane of this.all) lane.postMessage('done') }
}
