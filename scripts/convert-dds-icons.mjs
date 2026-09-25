// Batch-convert the game's .dds item icons to .png so they render in the browser.
//
// Usage:
//   node scripts/convert-dds-icons.mjs [--in <dir>] [--out <dir>]
//                                      [--limit <n>] [--force] [--concurrency <n>]
//
//   --in           source dir of .dds files   (default: backend/game-data/icons)
//   --out          output dir for .png files  (default: public/icons)
//   --limit N      only process the first N files (for a sample run)
//   --force        re-convert even if the .png already exists
//   --concurrency  parallel workers            (default: 12)
//
// The DDS decoder is self-contained (no native deps). It handles the formats the
// icon set actually uses (uncompressed 8/16/24/32bpp via channel masks) plus the
// common compressed variants (DXT1/DXT3/DXT5) defensively. Anything it cannot
// decode (e.g. BC7/DX10) is logged and skipped — the batch never aborts.

import { existsSync, mkdirSync, readdirSync, readFileSync, appendFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { PNG } from 'pngjs'

const DDPF_ALPHAPIXELS = 0x1
const DDPF_ALPHA = 0x2
const DDPF_FOURCC = 0x4
const DDPF_RGB = 0x40
const DDPF_LUMINANCE = 0x20000

function parseArgs(argv) {
  const args = { in: 'backend/game-data/icons', out: 'public/icons', concurrency: 12, force: false, limit: 0 }

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]
    if (token === '--force') args.force = true
    else if (token === '--in') args.in = argv[(i += 1)]
    else if (token === '--out') args.out = argv[(i += 1)]
    else if (token === '--limit') args.limit = Number.parseInt(argv[(i += 1)], 10) || 0
    else if (token === '--concurrency') args.concurrency = Number.parseInt(argv[(i += 1)], 10) || 12
  }

  return args
}

// Number of set bits and the shift to the lowest set bit, for mask extraction.
function maskInfo(mask) {
  if (mask === 0) return { shift: 0, bits: 0 }
  let shift = 0
  let m = mask >>> 0
  while ((m & 1) === 0) {
    m >>>= 1
    shift += 1
  }
  let bits = 0
  while (m & 1) {
    m >>>= 1
    bits += 1
  }
  return { shift, bits }
}

function scaleChannel(value, bits) {
  if (bits === 0) return 0
  const max = (1 << bits) - 1
  return Math.round((value * 255) / max)
}

// --- Uncompressed decode via channel masks ---------------------------------
function decodeUncompressed(header, buffer, dataOffset) {
  const { width, height, rgbBitCount, rMask, gMask, bMask, aMask, pfFlags } = header
  const bytesPerPixel = rgbBitCount / 8
  const out = Buffer.alloc(width * height * 4)

  const r = maskInfo(rMask)
  const g = maskInfo(gMask)
  const b = maskInfo(bMask)
  const a = maskInfo(aMask)
  const hasAlpha = (pfFlags & DDPF_ALPHAPIXELS) !== 0 && aMask !== 0
  const isLuminance = (pfFlags & DDPF_LUMINANCE) !== 0

  for (let i = 0; i < width * height; i += 1) {
    let pixel = 0
    const base = dataOffset + i * bytesPerPixel
    for (let byte = 0; byte < bytesPerPixel; byte += 1) {
      pixel |= buffer[base + byte] << (8 * byte)
    }
    pixel >>>= 0

    let red
    let green
    let blue
    if (isLuminance) {
      const lum = scaleChannel((pixel & rMask) >>> r.shift, r.bits)
      red = lum
      green = lum
      blue = lum
    } else {
      red = rMask ? scaleChannel((pixel & rMask) >>> r.shift, r.bits) : 0
      green = gMask ? scaleChannel((pixel & gMask) >>> g.shift, g.bits) : 0
      blue = bMask ? scaleChannel((pixel & bMask) >>> b.shift, b.bits) : 0
    }
    const alpha = hasAlpha ? scaleChannel((pixel & aMask) >>> a.shift, a.bits) : 255

    const o = i * 4
    out[o] = red
    out[o + 1] = green
    out[o + 2] = blue
    out[o + 3] = alpha
  }

  return out
}

// --- DXT (BC1/2/3) decode --------------------------------------------------
function rgb565(value) {
  const r = (value >> 11) & 0x1f
  const g = (value >> 5) & 0x3f
  const b = value & 0x1f
  return [(r << 3) | (r >> 2), (g << 2) | (g >> 4), (b << 3) | (b >> 2)]
}

function decodeDxt(header, buffer, dataOffset, fourcc) {
  const { width, height } = header
  const out = Buffer.alloc(width * height * 4)
  const blockBytes = fourcc === 'DXT1' ? 8 : 16
  let offset = dataOffset

  for (let by = 0; by < height; by += 4) {
    for (let bx = 0; bx < width; bx += 4) {
      let alphaValues = null
      let alphaLookup = null

      if (fourcc === 'DXT3') {
        alphaValues = []
        for (let k = 0; k < 8; k += 1) {
          const byte = buffer[offset + k]
          alphaValues.push(((byte & 0x0f) * 255) / 15, ((byte >> 4) * 255) / 15)
        }
        offset += 8
      } else if (fourcc === 'DXT5') {
        const a0 = buffer[offset]
        const a1 = buffer[offset + 1]
        const alpha = [a0, a1]
        if (a0 > a1) {
          for (let k = 1; k < 7; k += 1) alpha.push(((7 - k) * a0 + k * a1) / 7)
        } else {
          for (let k = 1; k < 5; k += 1) alpha.push(((5 - k) * a0 + k * a1) / 5)
          alpha.push(0, 255)
        }
        let bits = 0n
        for (let k = 0; k < 6; k += 1) bits |= BigInt(buffer[offset + 2 + k]) << BigInt(8 * k)
        alphaLookup = (px) => alpha[Number((bits >> BigInt(3 * px)) & 7n)]
        offset += 8
      }

      const c0 = buffer.readUInt16LE(offset)
      const c1 = buffer.readUInt16LE(offset + 2)
      const lookup = buffer.readUInt32LE(offset + 4)
      offset += 8

      const color0 = rgb565(c0)
      const color1 = rgb565(c1)
      const colors = [color0, color1, [0, 0, 0], [0, 0, 0]]
      let punchThrough = false
      if (fourcc !== 'DXT1' || c0 > c1) {
        colors[2] = [
          (2 * color0[0] + color1[0]) / 3,
          (2 * color0[1] + color1[1]) / 3,
          (2 * color0[2] + color1[2]) / 3,
        ]
        colors[3] = [
          (color0[0] + 2 * color1[0]) / 3,
          (color0[1] + 2 * color1[1]) / 3,
          (color0[2] + 2 * color1[2]) / 3,
        ]
      } else {
        colors[2] = [(color0[0] + color1[0]) / 2, (color0[1] + color1[1]) / 2, (color0[2] + color1[2]) / 2]
        colors[3] = [0, 0, 0]
        punchThrough = true
      }

      for (let py = 0; py < 4; py += 1) {
        for (let px = 0; px < 4; px += 1) {
          const x = bx + px
          const y = by + py
          if (x >= width || y >= height) continue
          const idx = py * 4 + px
          const code = (lookup >> (2 * idx)) & 3
          const color = colors[code]
          const o = (y * width + x) * 4
          out[o] = Math.round(color[0])
          out[o + 1] = Math.round(color[1])
          out[o + 2] = Math.round(color[2])
          if (fourcc === 'DXT3') out[o + 3] = Math.round(alphaValues[idx])
          else if (fourcc === 'DXT5') out[o + 3] = Math.round(alphaLookup(idx))
          else out[o + 3] = punchThrough && code === 3 ? 0 : 255
        }
      }
    }
  }

  return out
}

function decodeDds(buffer) {
  if (buffer.length < 128 || buffer.toString('ascii', 0, 4) !== 'DDS ') {
    throw new Error('não é um arquivo DDS válido')
  }

  const height = buffer.readUInt32LE(12)
  const width = buffer.readUInt32LE(16)
  const pfFlags = buffer.readUInt32LE(80)
  const fourcc = buffer.toString('ascii', 84, 88).replace(/\0/g, '').trim()
  const rgbBitCount = buffer.readUInt32LE(88)
  const rMask = buffer.readUInt32LE(92)
  const gMask = buffer.readUInt32LE(96)
  const bMask = buffer.readUInt32LE(100)
  const aMask = buffer.readUInt32LE(104)

  if (!width || !height) throw new Error('dimensões inválidas')

  const header = { width, height, pfFlags, rgbBitCount, rMask, gMask, bMask, aMask }
  const dataOffset = 128

  if (pfFlags & DDPF_FOURCC) {
    if (fourcc === 'DXT1' || fourcc === 'DXT3' || fourcc === 'DXT5') {
      return { width, height, rgba: decodeDxt(header, buffer, dataOffset, fourcc) }
    }
    throw new Error(`formato compactado não suportado: ${fourcc || 'desconhecido'}`)
  }

  if (pfFlags & (DDPF_RGB | DDPF_LUMINANCE | DDPF_ALPHA)) {
    if (![8, 16, 24, 32].includes(rgbBitCount)) {
      throw new Error(`bpp não suportado: ${rgbBitCount}`)
    }
    return { width, height, rgba: decodeUncompressed(header, buffer, dataOffset) }
  }

  throw new Error('formato de pixel não reconhecido')
}

function ddsToPng(inputPath) {
  const buffer = readFileSync(inputPath)
  const { width, height, rgba } = decodeDds(buffer)
  const png = new PNG({ width, height })
  rgba.copy(png.data)
  return PNG.sync.write(png)
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const inDir = resolve(process.cwd(), args.in)
  const outDir = resolve(process.cwd(), args.out)
  const failLog = join(outDir, '_failed.log')

  if (!existsSync(inDir)) {
    console.error(`Diretório de entrada não encontrado: ${inDir}`)
    process.exit(1)
  }
  mkdirSync(outDir, { recursive: true })
  writeFileSync(failLog, '')

  let files = readdirSync(inDir).filter((f) => f.toLowerCase().endsWith('.dds'))
  files.sort()
  if (args.limit > 0) files = files.slice(0, args.limit)

  const total = files.length
  console.log(`Convertendo ${total} ícones: ${inDir} -> ${outDir} (concorrência ${args.concurrency})`)

  let converted = 0
  let skipped = 0
  let failed = 0
  let cursor = 0

  async function worker() {
    while (cursor < files.length) {
      const file = files[cursor]
      cursor += 1
      // Strip the .dds extension case-insensitively (some files use ".DDS"),
      // otherwise the output would become "<name>.DDS.png".
      const base = file.replace(/\.dds$/i, '')
      const outPath = join(outDir, `${base}.png`)

      if (!args.force && existsSync(outPath)) {
        skipped += 1
        continue
      }

      try {
        const png = ddsToPng(join(inDir, file))
        writeFileSync(outPath, png)
        converted += 1
      } catch (error) {
        failed += 1
        appendFileSync(failLog, `${file}\t${error.message}\n`)
      }

      const done = converted + skipped + failed
      if (done % 500 === 0 || done === total) {
        console.log(`  ${done}/${total} (convertidos ${converted}, pulados ${skipped}, falhas ${failed})`)
      }
    }
  }

  await Promise.all(Array.from({ length: Math.max(1, args.concurrency) }, () => worker()))

  console.log(`\nConcluído: ${converted} convertidos, ${skipped} pulados, ${failed} falhas.`)
  if (failed > 0) console.log(`Falhas registradas em: ${failLog}`)
}

main().catch((error) => {
  console.error('Falha na conversão:', error)
  process.exit(1)
})
