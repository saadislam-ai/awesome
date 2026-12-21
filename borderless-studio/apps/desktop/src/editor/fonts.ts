/**
 * Loads book fonts into the web view so that the editor shows text in the
 * same typeface the book is printed in: the fonts shipped with the app and
 * the ones in the open book's own fonts folder. The font files are read
 * through the Host, so nothing is fetched from the internet. A font that is
 * only installed on the computer needs no loading: the web view finds it by
 * its name.
 */
import { DEFAULT_TYPED_FONT, fontInfo, loadFontFiles, type Host } from '@borderless/core';

const loaded = new Set<string>();

async function loadFamily(host: Host, family: string): Promise<void> {
  const info = fontInfo(family);
  if (!info) return;
  // A font of a book is loaded once for each book folder it comes from.
  const key = `${info.folder ?? ''}|${info.family}`;
  if (loaded.has(key)) return;
  loaded.add(key);
  try {
    const { resources } = await host.paths();
    const files = await loadFontFiles(host, resources, info);
    await Promise.all(files.map(async (f) => {
      try {
        const face = new FontFace(info.family, f.data.buffer.slice(f.data.byteOffset, f.data.byteOffset + f.data.byteLength) as ArrayBuffer, { style: f.style, weight: String(f.weight) });
        await face.load();
        document.fonts.add(face);
      } catch {
        /* a font file the web view cannot read only means the editor falls back to a system font */
      }
    }));
  } catch {
    loaded.delete(key);
  }
}

/**
 * Load the chosen editor font plus the Bangla fallback, so Bengali text always
 * shapes correctly. A typewriter face also brings Courier Prime, which fills
 * in the letters a worn typewriter face lacks.
 */
export async function loadEditorFonts(host: Host, family: string): Promise<void> {
  const extra = fontInfo(family)?.kind === 'typewriter' ? [DEFAULT_TYPED_FONT] : [];
  await Promise.all([family, 'Noto Serif Bengali', ...extra].map((f) => loadFamily(host, f)));
}

export function editorFontStack(family: string): string {
  if (fontInfo(family)?.kind === 'typewriter') {
    return `"${family}", "${DEFAULT_TYPED_FONT}", "Noto Serif Bengali", "Courier New", Courier, monospace`;
  }
  return `"${family}", "Noto Serif Bengali", Georgia, "Times New Roman", serif`;
}

/** Load the face typed passages are shown in (the book's choice, Courier Prime unless changed). */
export async function loadTypedFont(host: Host, family: string): Promise<void> {
  await loadFamily(host, family);
}

/**
 * CSS variables for emphasis in the editor. A typewriter face without an
 * italic or a bold shows emphasis underlined, as the printed book does,
 * instead of a slanted or smeared imitation made by the browser.
 */
export function editorEmphasisVars(family: string): Record<string, string> {
  const info = fontInfo(family);
  if (!info || info.kind !== 'typewriter') return {};
  const vars: Record<string, string> = {};
  if (!info.hasItalic) Object.assign(vars, { '--editor-em-style': 'normal', '--editor-em-line': 'underline' });
  if (!info.hasBold) Object.assign(vars, { '--editor-strong-weight': '400', '--editor-strong-line': 'underline' });
  return vars;
}
