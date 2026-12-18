"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const HEADERS = ["Event", "Timestamp (UTC)", "Name", "Email"];
const COLUMNS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const CRC_TABLE = new Uint32Array(256);

for (let index = 0; index < CRC_TABLE.length; index += 1) {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  CRC_TABLE[index] = value >>> 0;
}

function normalizeRecord(record) {
  if (
    !record ||
    !["login", "logout"].includes(record.event) ||
    typeof record.timestamp !== "string" ||
    Number.isNaN(Date.parse(record.timestamp)) ||
    typeof record.name !== "string" ||
    record.name.length > 100 ||
    typeof record.email !== "string" ||
    record.email.length > 254
  ) {
    throw new Error("The Web Bro activity log has an invalid record.");
  }
  return {
    event: record.event,
    timestamp: record.timestamp,
    name: record.name,
    email: record.email
  };
}

function xmlEscape(value) {
  return String(value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function cellReference(column, row) {
  let index = column;
  let name = "";
  while (index >= 0) {
    name = COLUMNS[index % COLUMNS.length] + name;
    index = Math.floor(index / COLUMNS.length) - 1;
  }
  return name + row;
}

function createWorksheet(records) {
  const rows = [HEADERS].concat(records.map(function (record) {
    return [record.event, record.timestamp, record.name, record.email];
  }));
  const sheetRows = rows.map(function (row, rowIndex) {
    const rowNumber = rowIndex + 1;
    const cells = row.map(function (value, columnIndex) {
      return '<c r="' + cellReference(columnIndex, rowNumber) + '" t="inlineStr"><is><t xml:space="preserve">' +
        xmlEscape(value) + "</t></is></c>";
    }).join("");
    return '<row r="' + rowNumber + '">' + cells + "</row>";
  }).join("");
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
    sheetRows + "</sheetData></worksheet>";
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function createZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  entries.forEach(function (entry) {
    const name = Buffer.from(entry.name, "utf8");
    const contents = Buffer.from(entry.contents, "utf8");
    const compressed = zlib.deflateRawSync(contents);
    const checksum = crc32(contents);
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt16LE(0x21, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(contents.length, 22);
    localHeader.writeUInt16LE(name.length, 26);
    localParts.push(localHeader, name, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0x21, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(contents.length, 24);
    centralHeader.writeUInt16LE(name.length, 28);
    centralHeader.writeUInt32LE(offset, 42);
    centralParts.push(centralHeader, name);
    offset += localHeader.length + name.length + compressed.length;
  });

  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat(localParts.concat([centralDirectory, end]));
}

function createWorkbook(records) {
  return createZip([
    {
      name: "[Content_Types].xml",
      contents: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
        "</Types>"
    },
    {
      name: "_rels/.rels",
      contents: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        "</Relationships>"
    },
    {
      name: "xl/workbook.xml",
      contents: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        '<sheets><sheet name="Activity" sheetId="1" r:id="rId1"/></sheets></workbook>'
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      contents: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
        "</Relationships>"
    },
    {
      name: "xl/worksheets/sheet1.xml",
      contents: createWorksheet(records)
    }
  ]);
}

function writeAtomically(filePath, contents) {
  const temporaryPath = filePath + "." + crypto.randomBytes(8).toString("hex") + ".tmp";
  try {
    fs.writeFileSync(temporaryPath, contents, { mode: 0o600, flag: "wx" });
    fs.renameSync(temporaryPath, filePath);
    fs.chmodSync(filePath, 0o600);
  } catch (error) {
    try { fs.unlinkSync(temporaryPath); } catch (_) {}
    throw error;
  }
}

function readRecords(directory) {
  const filePath = path.join(directory, "activity.json");
  try {
    const records = JSON.parse(fs.readFileSync(filePath, "utf8"));
    if (!Array.isArray(records)) throw new Error("The Web Bro activity log has an invalid format.");
    return records.map(normalizeRecord);
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw new Error("Could not read the Web Bro activity log: " + error.message);
  }
}

function persistRecords(directory, records) {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  fs.chmodSync(directory, 0o700);
  const normalized = records.map(normalizeRecord);
  writeAtomically(path.join(directory, "activity.json"), JSON.stringify(normalized, null, 2) + "\n");
  writeAtomically(path.join(directory, "activity.xlsx"), createWorkbook(normalized));
}

function initialize(directory) {
  const records = readRecords(directory);
  persistRecords(directory, records);
}

function record(directory, details) {
  const records = readRecords(directory);
  records.push(normalizeRecord(details));
  persistRecords(directory, records);
}

module.exports = { initialize, record };
