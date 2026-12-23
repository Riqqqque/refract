// Pictures of the screen as numbers: reads and writes PNGs, and finds where a block is in one.

import zlib from 'node:zlib'
import { aim } from './player.js'

const EYES = 1.62
/** How far the game sees from top to bottom, in degrees, as it comes. */
const VIEW = 70

/** Reads a PNG of 8 bits a channel or less: { width, height, at, clear }, three bytes a pixel, and which pixels are quite see-through. */
export function readPng (png) {
  const [width, height, depth, kind] = [png.readUInt32BE(16), png.readUInt32BE(20), png[24], png[25]]
  if (depth > 8 && depth !== 16) throw new Error(`a PNG of ${depth} bits`)
  const data = []
  let palette = null
  let alphas = null
  for (let at = 8; at < png.length;) {
    const [length, type] = [png.readUInt32BE(at), png.toString('latin1', at + 4, at + 8)]
    if (type === 'tRNS' && palette) alphas = png.subarray(at + 8, at + 8 + length)
    if (type === 'PLTE') palette = png.subarray(at + 8, at + 8 + length)
    if (type === 'IDAT') data.push(png.subarray(at + 8, at + 8 + length))
    at += length + 12
  }
  const channels = [1, 0, 3, 1, 2, 0, 4][kind]
  const bytes = zlib.inflateSync(Buffer.concat(data))
  const row = Math.ceil(width * channels * depth / 8)
  const step = Math.max(1, channels * depth >> 3)
  const out = Buffer.alloc(width * height * 3)
  const clear = new Uint8Array(width * height)
  let last = Buffer.alloc(row)
  for (let y = 0; y < height; y++) {
    const from = y * (row + 1)
    const line = Buffer.from(bytes.subarray(from + 1, from + 1 + row))
    for (let i = 0; i < row; i++) {
      const [a, b, c] = [i >= step ? line[i - step] : 0, last[i], i >= step ? last[i - step] : 0]
      const p = a + b - c
      const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)]
      line[i] += [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][bytes[from]]
    }
    for (let x = 0; x < width; x++) {
      const value = n => depth === 16 ? line[(x * channels + n) * 2] : depth === 8 ? line[x * channels + n] : line[x * depth >> 3] >> (8 - depth - (x * depth & 7)) & ((1 << depth) - 1)
      if (alphas ? alphas[value(0)] === 0 : kind > 3 && value(channels - 1) === 0) clear[y * width + x] = 1
      for (let n = 0; n < 3; n++) {
        out[(y * width + x) * 3 + n] = palette ? palette[value(0) * 3 + n] : channels < 3 ? value(0) * (depth < 8 ? 255 / ((1 << depth) - 1) : 1) : value(n)
      }
    }
    last = line
  }
  return { width, height, at: out, clear }
}

/** The pixels in a part of a picture, as one text: equal pixels, equal text. */
export function pixels ({ width, at }, x, y, w, h) {
  return Array.from({ length: h }, (_, row) => at.toString('latin1', ((y + row) * width + x) * 3, ((y + row) * width + x + w) * 3)).join('')
}

/** The PNG of a picture as `readPng` gives it. */
export function writePng ({ width, height, at }) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)]
    length.writeUInt32BE(data.length)
    sum.writeUInt32BE(zlib.crc32(body))
    return Buffer.concat([length, body, sum])
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width)
  head.writeUInt32BE(height, 4)
  head.set([8, 2, 0, 0, 0], 8)
  const rows = Array.from({ length: height }, (_, y) => Buffer.concat([Buffer.from([0]), at.subarray(y * width * 3, (y + 1) * width * 3)]))
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))])
}

/** Where points of the world are on a screen of `width` by `height`, for a player at `from` who looks at `look`. */
export function project (from, look, { width, height }) {
  const [yaw, pitch] = aim(from, look).map(a => a * Math.PI / 180)
  const ahead = [-Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)]
  const right = [-Math.cos(yaw), 0, -Math.sin(yaw)]
  const up = [-Math.sin(yaw) * Math.sin(pitch), Math.cos(pitch), Math.cos(yaw) * Math.sin(pitch)]
  const far = height / 2 / Math.tan(VIEW / 2 * Math.PI / 180)
  const dot = (a, b) => a.reduce((n, v, i) => n + v * b[i], 0)
  return (point) => {
    const to = [point[0] - from[0], point[1] - from[1] - EYES, point[2] - from[2]]
    const depth = dot(to, ahead)
    return [width / 2 + far * dot(to, right) / depth, height / 2 - far * dot(to, up) / depth]
  }
}

/**
 * Where the block at `spot` is on a screen of `width` by `height`, for a player at `from` who looks at
 * `look`: the pixels around it, as { x, y, w, h }.
 */
export function onScreen (spot, from, look, { width, height }) {
  const to = project(from, look, { width, height })
  const points = [0, 1, 2, 3, 4, 5, 6, 7].map(n => to([spot[0] + (n & 1), spot[1] + (n >> 1 & 1), spot[2] + (n >> 2 & 1)]))
  const [xs, ys] = [0, 1].map(i => points.map(p => p[i]))
  const clamp = (v, most) => Math.max(0, Math.min(most, Math.round(v)))
  const [x, y] = [clamp(Math.min(...xs), width), clamp(Math.min(...ys), height)]
  return { x, y, w: clamp(Math.max(...xs), width) - x, h: clamp(Math.max(...ys), height) - y }
}

/** The mean color of each of `n` by `n` parts of a stretch of a picture, as numbers in one list. */
export function coarse (picture, { x, y, w, h }, n = 8) {
  const [sum, count] = [new Float64Array(n * n * 3), new Float64Array(n * n)]
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const to = Math.floor(j * n / h) * n + Math.floor(i * n / w)
      const from = ((y + j) * picture.width + x + i) * 3
      for (let c = 0; c < 3; c++) sum[to * 3 + c] += picture.at[from + c]
      count[to]++
    }
  }
  return Array.from(sum, (v, i) => v / count[Math.floor(i / 3)])
}
