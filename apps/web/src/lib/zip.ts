/** OfficeForge Suite - by Arpit Mishra (https://arpitmishra.online) */

export interface NamedBytes {
  name: string;
  bytes: Uint8Array;
}

/** Bundle files into one .zip archive. */
export async function zipFiles(files: NamedBytes[]): Promise<Uint8Array> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  for (const f of files) zip.file(f.name, f.bytes);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
