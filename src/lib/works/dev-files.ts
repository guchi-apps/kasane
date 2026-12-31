// 開発用の架空の3Dファイル。手元とCIにはドライブが無いので、3D表示とサムネイルを確かめるために作る。
import { crc32, deflateRawSync, deflateSync } from "node:zlib";

/** 幅30×奥行き20×高さ10mmの箱の頂点と三角形 */
const VERTICES = [
  [0, 0, 0], [30, 0, 0], [30, 20, 0], [0, 20, 0],
  [0, 0, 10], [30, 0, 10], [30, 20, 10], [0, 20, 10],
];
const TRIANGLES = [
  [0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4],
  [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7],
];

export function sampleStl(): Buffer {
  const facets = TRIANGLES.map(
    (triangle) =>
      `facet normal 0 0 0\nouter loop\n${triangle.map((i) => `vertex ${VERTICES[i].join(" ")}`).join("\n")}\nendloop\nendfacet`,
  );
  return Buffer.from(`solid sample\n${facets.join("\n")}\nendsolid sample\n`);
}

function samplePng(): Buffer {
  const size = 64;
  const rows: number[] = [];
  for (let y = 0; y < size; y++) {
    rows.push(0);
    for (let x = 0; x < size; x++) {
      const inside = x > 12 && x < 52 && y > 20 && y < 46;
      rows.push(...(inside ? [242, 165, 22] : [37, 43, 51]));
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const checksum = Buffer.alloc(4);
    checksum.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, checksum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(Buffer.from(rows))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function zip(files: [string, Buffer][]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, data] of files) {
    const packed = deflateRawSync(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc32(data), 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 6);
    local.copy(central, 8, 6, 30);
    central.writeUInt32LE(offset, 42);
    locals.push(local, Buffer.from(name), packed);
    centrals.push(central, Buffer.from(name));
    offset += 30 + name.length + packed.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

/** 箱を起こして（30×10×20mm）180mmのプレートの中央へ置く。向きと配置が表示に出るかを確かめられる */
export function sample3mf(): Buffer {
  const vertices = VERTICES.map(([x, y, z]) => `<vertex x="${x}" y="${y}" z="${z}"/>`).join("");
  const triangles = TRIANGLES.map(([a, b, c]) => `<triangle v1="${a}" v2="${b}" v3="${c}"/>`).join("");
  const xml = (text: string) => Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>${text}`);
  return zip([
    [
      "[Content_Types].xml",
      xml(
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>',
      ),
    ],
    [
      "_rels/.rels",
      xml(
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>',
      ),
    ],
    [
      "3D/3dmodel.model",
      xml(
        `<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources><object id="1" type="model"><mesh><vertices>${vertices}</vertices><triangles>${triangles}</triangles></mesh></object></resources><build><item objectid="1" transform="1 0 0 0 0 1 0 -1 0 75 95 0"/></build></model>`,
      ),
    ],
    ["Metadata/plate_1.png", samplePng()],
    // 印刷の確認画面を手元で出すための、架空のスライス結果
    ["Metadata/plate_1.gcode", Buffer.from("; sample\n")],
    [
      "Metadata/slice_info.config",
      xml(
        '<config><plate><metadata key="index" value="1"/><metadata key="printer_model_id" value="N1"/><metadata key="prediction" value="600"/><filament id="1" type="PLA" color="#BCBCBC" used_g="3.2"/></plate></config>',
      ),
    ],
  ]);
}
