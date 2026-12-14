import { describe, expect, it } from 'vitest';
import { locationText, programFromChoice } from '../src/views/toolLocation';

describe('choosing where a program is, on Settings, Tools', () => {
  it('a Mac app becomes the program inside it', () => {
    expect(programFromChoice('kindle-previewer', '/Applications/Kindle Previewer 3.app', 'Kindle Previewer').path)
      .toBe('/Applications/Kindle Previewer 3.app/Contents/MacOS/Kindle Previewer 3');
    expect(programFromChoice('typst', '/Applications/Typst.app/', 'Typst').path).toBe('/Applications/Typst.app/Contents/MacOS/Typst');
  });

  it('a Windows program or a plain program is used as chosen', () => {
    expect(programFromChoice('git', 'C:\\Program Files\\Git\\bin\\git.exe', 'Git')).toEqual({ path: 'C:\\Program Files\\Git\\bin\\git.exe' });
    expect(programFromChoice('java', '/usr/bin/java', 'Java')).toEqual({ path: '/usr/bin/java' });
  });

  it('EPUBCheck must be its .jar file', () => {
    expect(programFromChoice('epubcheck', '/Users/me/epubcheck-5/epubcheck.jar', 'EPUBCheck')).toEqual({ path: '/Users/me/epubcheck-5/epubcheck.jar' });
    const wrong = programFromChoice('epubcheck', '/Users/me/epubcheck-5', 'EPUBCheck');
    expect(wrong.path).toBe('');
    expect(wrong.problem).toMatch(/ends in \.jar/);
  });

  it('a document instead of a program is refused in words', () => {
    const res = programFromChoice('typst', '/Users/me/Desktop/notes.pdf', 'Typst');
    expect(res.path).toBe('');
    expect(res.problem).toBe('This file is not the Typst program. Choose the program itself: on a Mac, the app in Applications; on Windows, the file ending in .exe.');
  });

  it('the location line says where the program comes from', () => {
    expect(locationText(true, '/opt/app/typst', 'bundled')).toBe('/opt/app/typst (comes with the app)');
    expect(locationText(true, '/usr/local/bin/git', 'configured')).toBe('/usr/local/bin/git (chosen by you)');
    expect(locationText(true, '/usr/bin/git', 'path')).toBe('/usr/bin/git');
    expect(locationText(false, undefined, 'missing')).toBe('Not found on this computer.');
  });
});
