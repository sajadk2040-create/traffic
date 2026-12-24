/** Browser-only, single-name probe. Never enumerates installed fonts or sends data. */
export type LocalFontProbeResult = 'available' | 'unconfirmed' | 'unsupported';
type FontProbeFace = { load: () => Promise<unknown> };
type FontProbeConstructor = new (family: string, source: string) => FontProbeFace;
export async function probeDemoLocalMitra(Face: FontProbeConstructor | undefined = typeof FontFace === 'undefined' ? undefined : FontFace, timeoutMs = 2000): Promise<LocalFontProbeResult> {
  if (!Face) return 'unsupported';
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    // No call to document.fonts.add: a successful check doesn't change the letter.
    const face = new Face('__letter_local_mitra_probe__', 'local("B Mitra")');
    const result = await Promise.race([
      face.load().then(() => 'available' as const, () => 'unconfirmed' as const),
      new Promise<'unconfirmed'>(resolve => { timeout = setTimeout(() => resolve('unconfirmed'), timeoutMs); }),
    ]);
    return result;
  } catch { return 'unconfirmed'; }
  finally { if (timeout !== undefined) clearTimeout(timeout); }
}
