/**
 * 极简 ZIP 读写，仅依赖 node:zlib。用于安全地重写 OOXML 包里的 XML/元数据条目。
 * 不支持：加密、ZIP64、分卷、未知压缩算法。遇到它们会抛错，宿主据此把文件标为“需复核”。
 */

import { deflateRawSync, inflateRawSync } from 'node:zlib'

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = (c & 1) !== 0 ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1)
    table[n] = c >>> 0
  }
  return table
})()

/** CRC-32（IEEE）。 */
export function crc32(buffer) {
  let crc = 0xFFFFFFFF
  for (let i = 0; i < buffer.length; i += 1) crc = CRC_TABLE[(crc ^ buffer[i]) & 0xFF] ^ (crc >>> 8)
  return (crc ^ 0xFFFFFFFF) >>> 0
}

/** 当前时间的 DOS 日期/时间。 */
function nowDos() {
  const d = new Date()
  const year = Math.max(1980, d.getFullYear())
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2)
  const date = ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
  return { time, date }
}

/**
 * 读取 ZIP 中央目录并解压所有条目。
 * @param {Buffer} input - ZIP 字节。
 * @returns {{name:string,data:Buffer,time:number,date:number}[]} 条目数组（保持原顺序）。
 */
export function readZip(input) {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input)
  if (buffer.length < 22 || buffer.readUInt32LE(0) !== 0x04034b50) throw new Error('不是有效的 ZIP/OOXML 文件')
  const min = Math.max(0, buffer.length - 0x10016)
  let eocd = -1
  for (let i = buffer.length - 22; i >= min; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('ZIP 缺少中央目录结尾记录')
  const disk = buffer.readUInt16LE(eocd + 4)
  const centralDisk = buffer.readUInt16LE(eocd + 6)
  const countDisk = buffer.readUInt16LE(eocd + 8)
  const count = buffer.readUInt16LE(eocd + 10)
  const centralSize = buffer.readUInt32LE(eocd + 12)
  const centralOffset = buffer.readUInt32LE(eocd + 16)
  if (disk !== 0 || centralDisk !== 0 || countDisk !== count || count === 0xFFFF || centralSize === 0xFFFFFFFF || centralOffset === 0xFFFFFFFF) {
    throw new Error('不支持分卷或 ZIP64 压缩包')
  }
  if (centralOffset + centralSize > buffer.length) throw new Error('ZIP 中央目录越界')
  const entries = []
  let pos = centralOffset
  for (let index = 0; index < count; index += 1) {
    if (pos + 46 > buffer.length || buffer.readUInt32LE(pos) !== 0x02014b50) throw new Error('ZIP 中央目录条目损坏')
    const flags = buffer.readUInt16LE(pos + 8)
    const method = buffer.readUInt16LE(pos + 10)
    const time = buffer.readUInt16LE(pos + 12)
    const date = buffer.readUInt16LE(pos + 14)
    const expectedCrc = buffer.readUInt32LE(pos + 16)
    const compressedSize = buffer.readUInt32LE(pos + 20)
    const uncompressedSize = buffer.readUInt32LE(pos + 24)
    const nameLen = buffer.readUInt16LE(pos + 28)
    const extraLen = buffer.readUInt16LE(pos + 30)
    const commentLen = buffer.readUInt16LE(pos + 32)
    const localOffset = buffer.readUInt32LE(pos + 42)
    if ((flags & 0x0001) !== 0) throw new Error('不支持加密 ZIP 条目')
    if (compressedSize === 0xFFFFFFFF || uncompressedSize === 0xFFFFFFFF || localOffset === 0xFFFFFFFF) throw new Error('不支持 ZIP64 条目')
    const name = buffer.subarray(pos + 46, pos + 46 + nameLen).toString('utf8')
    if (localOffset + 30 > buffer.length || buffer.readUInt32LE(localOffset) !== 0x04034b50) throw new Error(`ZIP 本地头损坏：${name}`)
    const localNameLen = buffer.readUInt16LE(localOffset + 26)
    const localExtraLen = buffer.readUInt16LE(localOffset + 28)
    const dataStart = localOffset + 30 + localNameLen + localExtraLen
    const compressed = buffer.subarray(dataStart, dataStart + compressedSize)
    if (compressed.length !== compressedSize) throw new Error(`ZIP 条目数据截断：${name}`)
    let data
    if (method === 0) data = Buffer.from(compressed)
    else if (method === 8) data = inflateRawSync(compressed)
    else throw new Error(`不支持的 ZIP 压缩方法 ${method}：${name}`)
    if (data.length !== uncompressedSize) throw new Error(`ZIP 条目解压长度不符：${name}`)
    if (crc32(data) !== expectedCrc) throw new Error(`ZIP 条目 CRC 不符：${name}`)
    entries.push({ name, data, time, date })
    pos += 46 + nameLen + extraLen + commentLen
  }
  return entries
}

/**
 * 写入新的 ZIP（deflate，UTF-8 文件名）。
 * @param {{name:string,data:Buffer,time?:number,date?:number}[]} entries - 条目。
 * @returns {Buffer} ZIP 字节。
 */
export function writeZip(entries) {
  const chunks = []
  const central = []
  const fallback = nowDos()
  let offset = 0
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8')
    const raw = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data)
    const compressed = deflateRawSync(raw, { level: 6 })
    const crc = crc32(raw)
    const time = entry.time ?? fallback.time
    const date = entry.date ?? fallback.date
    const flags = 0x0800
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(flags, 6)
    local.writeUInt16LE(8, 8)
    local.writeUInt16LE(time, 10)
    local.writeUInt16LE(date, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(compressed.length, 18)
    local.writeUInt32LE(raw.length, 22)
    local.writeUInt16LE(name.length, 26)
    local.writeUInt16LE(0, 28)
    chunks.push(local, name, compressed)
    const c = Buffer.alloc(46)
    c.writeUInt32LE(0x02014b50, 0)
    c.writeUInt16LE(20, 4)
    c.writeUInt16LE(20, 6)
    c.writeUInt16LE(flags, 8)
    c.writeUInt16LE(8, 10)
    c.writeUInt16LE(time, 12)
    c.writeUInt16LE(date, 14)
    c.writeUInt32LE(crc, 16)
    c.writeUInt32LE(compressed.length, 20)
    c.writeUInt32LE(raw.length, 24)
    c.writeUInt16LE(name.length, 28)
    c.writeUInt16LE(0, 30)
    c.writeUInt16LE(0, 32)
    c.writeUInt16LE(0, 34)
    c.writeUInt16LE(0, 36)
    c.writeUInt32LE(0, 38)
    c.writeUInt32LE(offset, 42)
    central.push(c, name)
    offset += local.length + name.length + compressed.length
  }
  const centralBuffer = Buffer.concat(central)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(0, 4)
  eocd.writeUInt16LE(0, 6)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(centralBuffer.length, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20)
  return Buffer.concat([...chunks, centralBuffer, eocd])
}
