/**
 * Settings, Tools: turning the file chosen for a program into the path the
 * app runs. On a Mac a program is a folder ending in .app; the program itself
 * is inside it, under Contents/MacOS. EPUBCheck is a .jar file that Java runs.
 */
import type { ToolId } from '@borderless/core';

export interface ChosenProgram {
  /** The path to store in the settings, or '' when the choice cannot be used. */
  path: string;
  /** What is wrong with the choice, in words, when it cannot be used. */
  problem?: string;
}

const lastPart = (p: string): string => p.split(/[\\/]/).filter(Boolean).pop() ?? p;

export function programFromChoice(tool: ToolId, chosen: string, name: string): ChosenProgram {
  let p = chosen.trim().replace(/[\\/]+$/, '');
  if (!p) return { path: '', problem: 'No file was chosen.' };
  if (tool === 'epubcheck') {
    return /\.jar$/i.test(p)
      ? { path: p }
      : { path: '', problem: 'EPUBCheck is a file whose name ends in .jar, for example epubcheck.jar. Choose that file.' };
  }
  const app = /^(.*)\.app$/i.exec(lastPart(p));
  if (app) p = `${p}/Contents/MacOS/${app[1]}`;
  if (/\.(pdf|txt|docx?|zip|dmg|msi|jar)$/i.test(p)) {
    return { path: '', problem: `This file is not the ${name} program. Choose the program itself: on a Mac, the app in Applications; on Windows, the file ending in .exe.` };
  }
  return { path: p };
}

/** Where the app looks for a program, in words, for the Location line. */
export function locationText(found: boolean, path: string | undefined, source: string): string {
  if (!found || !path) return 'Not found on this computer.';
  if (source === 'bundled') return `${path} (comes with the app)`;
  if (source === 'configured') return `${path} (chosen by you)`;
  return path;
}
