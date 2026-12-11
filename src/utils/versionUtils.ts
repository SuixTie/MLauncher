/**
 * Общая утилита для извлечения версии из имени файла.
 * Используется во всех страницах для определения версии мода/ресурспака/шейдера.
 */
export function extractVersionFromFilename(filename: string): string {
  const s = filename.replace(/\.(jar|zip)$/i, '');

  const allMatches: Array<{ ver: string; index: number; isMcVer: boolean }> = [];
  const re = /[\s\-_+]v?(\d+\.\d+(?:\.\d+)?(?:\.\d+)?)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s)) !== null) {
    const ver = m[1];
    const prefix = s.slice(0, m.index).toLowerCase().replace(/[\s\-_+]$/, '');
    const isMcVer = /(?:mc|minecraft)$/.test(prefix);
    allMatches.push({ ver, index: m.index, isMcVer });
  }

  if (allMatches.length === 0) return '';

  const nonMc = allMatches.filter(x => !x.isMcVer);
  if (nonMc.length > 0) {
    return nonMc[nonMc.length - 1].ver;
  }

  return allMatches[allMatches.length - 1].ver;
}