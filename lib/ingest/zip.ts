import AdmZip from "adm-zip";

export interface ZipEntry {
  name: string;
  buffer: Buffer;
}

export function unzip(buf: Buffer): ZipEntry[] {
  const zip = new AdmZip(buf);
  return zip
    .getEntries()
    .filter((e) => !e.isDirectory && !e.entryName.startsWith("__MACOSX/"))
    .map((e) => ({ name: e.entryName, buffer: e.getData() }));
}
