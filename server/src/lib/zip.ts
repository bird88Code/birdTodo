/**
 * 最小 ZIP 打包器（store 方式，不压缩）——纯 Node 实现，零依赖。
 *
 * 为什么自己写：备份导出要把上传的附件和备份 JSON 打成单个 ZIP，而项目依赖里
 * 没有 zip 库（规格 §4.2 的「导出 ZIP 附件打包」）；引入压缩库只为了「打包」
 * 这个动作不划算。store 方式的 ZIP 是几十行确定性字节布局，够用且任何解压工具
 * 都能打开。代价是体积不压缩——附件多为图片/文档，收益本来就有限。
 *
 * 布局：每个条目一个 Local File Header（30B）+ 文件名 + 原始数据；
 * 尾部 Central Directory（46B/条目）+ EOCD（22B）。
 * 文件名一律 UTF-8（flags bit 11），中文附件名不需要 OEM 码表。
 */

export interface ZipEntry {
  /** ZIP 内路径，用正斜杠（ZIP 规范），如 `attachments/project/<uid>/说明.txt` */
  name: string;
  data: Buffer;
  mtime?: Date;
}

let crcTable: number[] | null = null;

function crc32(buf: Buffer): number {
  if (!crcTable) {
    crcTable = [];
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) crc = crcTable[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function toDosDateTime(mtime: Date): { dosTime: number; dosDate: number } {
  // DOS 时间按本地时区的 2 秒精度，仅作元信息，解压端不依赖它
  const dosTime = (mtime.getHours() << 11) | (mtime.getMinutes() << 5) | Math.floor(mtime.getSeconds() / 2);
  const dosDate = ((mtime.getFullYear() - 1980) << 9) | ((mtime.getMonth() + 1) << 5) | mtime.getDate();
  return { dosTime, dosDate };
}

/** 打包为 ZIP 字节流。条目数超过 65535 时抛错（个人工作台远达不到）。 */
export function createZip(entries: ZipEntry[]): Buffer {
  if (entries.length > 65535) throw new Error(`ZIP 条目数超限：${entries.length} > 65535`);
  const fileChunks: Buffer[] = [];
  const centralChunks: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name.replace(/\\/g, '/'), 'utf8');
    const crc = crc32(entry.data);
    const size = entry.data.length;
    const { dosTime, dosDate } = toDosDateTime(entry.mtime ?? new Date());

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); // local file header signature
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // flags: UTF-8 文件名
    local.writeUInt16LE(0, 8); // method: store
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(size, 18); // compressed = uncompressed（store）
    local.writeUInt32LE(size, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28); // extra len
    fileChunks.push(local, nameBuf, entry.data);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0); // central directory signature
    cd.writeUInt16LE(20, 4); // version made by
    cd.writeUInt16LE(20, 6); // version needed
    cd.writeUInt16LE(0x0800, 8); // flags
    cd.writeUInt16LE(0, 10); // method
    cd.writeUInt16LE(dosTime, 12);
    cd.writeUInt16LE(dosDate, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(size, 20);
    cd.writeUInt32LE(size, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt16LE(0, 30); // extra
    cd.writeUInt16LE(0, 32); // comment
    cd.writeUInt16LE(0, 34); // disk start
    cd.writeUInt16LE(0, 36); // internal attrs
    cd.writeUInt32LE(0, 38); // external attrs
    cd.writeUInt32LE(offset, 42); // local header offset
    centralChunks.push(cd, nameBuf);

    offset += 30 + nameBuf.length + size;
  }

  const centralBuf = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // EOCD signature
  eocd.writeUInt16LE(0, 4); // disk
  eocd.writeUInt16LE(0, 6); // cd disk
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16); // cd offset
  eocd.writeUInt16LE(0, 20); // comment len

  return Buffer.concat([...fileChunks, centralBuf, eocd]);
}

/** 测试辅助：从 ZIP 字节流解出全部条目（按 central directory 遍历） */
export function readZipEntries(zip: Buffer): { name: string; data: Buffer }[] {
  // EOCD 固定 22B（无注释），从尾部定位
  const eocdSig = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocdSig < 0) throw new Error('不是 ZIP（找不到 EOCD）');
  const count = zip.readUInt16LE(eocdSig + 10);
  const cdOffset = zip.readUInt32LE(eocdSig + 16);

  const out: { name: string; data: Buffer }[] = [];
  let p = cdOffset;
  for (let i = 0; i < count; i += 1) {
    if (zip.readUInt32LE(p) !== 0x02014b50) throw new Error(`central directory 第 ${i} 条签名不符`);
    const method = zip.readUInt16LE(p + 10);
    const crcStored = zip.readUInt32LE(p + 16);
    const size = zip.readUInt32LE(p + 24);
    const nameLen = zip.readUInt16LE(p + 28);
    const extraLen = zip.readUInt16LE(p + 30);
    const commentLen = zip.readUInt16LE(p + 32);
    const localOffset = zip.readUInt32LE(p + 42);
    const name = zip.subarray(p + 46, p + 46 + nameLen).toString('utf8');

    const localNameLen = zip.readUInt16LE(localOffset + 26);
    const localExtraLen = zip.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const data = zip.subarray(dataStart, dataStart + size);
    if (method !== 0) throw new Error(`条目 ${name} 不是 store 方式`);
    if (crc32(data) !== crcStored) throw new Error(`条目 ${name} CRC 校验失败`);
    out.push({ name, data });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}
