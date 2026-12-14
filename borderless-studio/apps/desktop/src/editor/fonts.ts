/**
 * Loads the bundled book fonts into the web view so that the editor shows
 * text in the same typeface the book is printed in. The font files are read
 * through the Host, so nothing is fetched from the internet.
 */
import { DEFAULT_TYPED_FONT, FONT_CATALOG, fontInfo, joinPath, type Host } from '@borderless/core';

const loaded = new Set<string>();

async function loadFamily(host: Host, family: string): Promise<void> {
  if (loaded.has(family)) return;
  const info = FONT_CATALOG.find((f) => f.family === family);
  if (!info) return;
  loaded.add(family);
  const { resources } = await host.paths();
  const add = async (file: string | undefined, style: 'normal' | 'italic', weight: '400' | '700') => {
    if (!file) return;
    try {
      const data = await host.readBinary(joinPath(resources, 'fonts', info.dir, file));
      const face = new FontFace(family, data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer, { style, weight });
      await face.load();
      document.fonts.add(face);
    } catch {
      /* a missing font file only means the editor falls back to a system serif */
    }
  };
  await Promise.all([
    add(info.files.regular, 'normal', '400'),
    add(info.files.italic, 'italic', '400'),
    add(info.files.bold, 'normal', '700'),
    add(info.files.boldItalic, 'italic', '700'),
  ]);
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
