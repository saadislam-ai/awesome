/**
 * The form for a picture in the text: "Insert a picture" on the Write
 * screen, and a click on a picture in the editor. It asks for a description
 * for readers who cannot see the picture (ebook readers read it aloud), an
 * optional caption printed under it, and how wide it prints. It says when the
 * picture has too few pixels to print sharply at that width.
 */
import { useEffect, useState } from 'react';
import { imageInfo, pictureSharpness, type ImageInfo, type PictureSpec, type PictureWidth } from '@borderless/core';
import { useStore } from '../state/store';
import { FileImage } from '../ui/FileImage';
import { Field, Modal, Seg } from '../ui/kit';

export interface PictureForm {
  picture: PictureSpec;
  /** True for a picture already in the text (the form then offers to remove it). */
  editing: boolean;
}

export function PictureDialog(props: {
  form: PictureForm;
  onSave(picture: PictureSpec): void;
  onRemove(): void;
  /** Choose another file for this picture: resolves to its path in the book, or null. */
  onChooseFile(): Promise<string | null>;
  onClose(): void;
  /** Where the focus goes once the form has closed; true when it was placed (see Modal). */
  returnFocus?(): boolean;
}) {
  const project = useStore((s) => s.project)!;
  const host = useStore((s) => s.host);
  const [p, setP] = useState<PictureSpec>(props.form.picture);
  const [info, setInfo] = useState<ImageInfo | null | 'missing'>(null);
  const [tried, setTried] = useState(false);

  useEffect(() => {
    let alive = true;
    setInfo(null);
    void host.readBinary(project.path(p.src)).then(
      (bytes) => alive && setInfo(imageInfo(bytes)),
      () => alive && setInfo('missing'),
    );
    return () => {
      alive = false;
    };
  }, [host, project, p.src]);

  const sharp = info && info !== 'missing' ? pictureSharpness(info, project.book, p.width) : null;
  const needsAlt = !p.alt.trim();
  const save = () => {
    setTried(true);
    if (needsAlt) return;
    props.onSave({ ...p, alt: p.alt.trim(), caption: p.caption.trim() });
  };
  const chooseAgain = async () => {
    const src = await props.onChooseFile();
    if (src) setP((x) => ({ ...x, src }));
  };

  return (
    <Modal
      title={props.form.editing ? 'Picture' : 'Insert a picture'}
      onClose={props.onClose}
      returnFocus={props.returnFocus}
      footer={
        <>
          {props.form.editing && (
            <button className="btn danger" style={{ marginRight: 'auto' }} onClick={props.onRemove}>Remove the picture from the text</button>
          )}
          <button className="btn" onClick={props.onClose}>Cancel</button>
          <button className="btn primary" onClick={save}>{props.form.editing ? 'Save changes' : 'Insert the picture'}</button>
        </>
      }
    >
      <div className="picture-form">
        <div className="picture-preview">
          {info === 'missing' ? (
            <div className="notice warn small">
              <div className="grow">The picture file "{p.src.replace(/^images\//, '')}" is not in the book's images folder any more.</div>
            </div>
          ) : (
            <FileImage path={project.path(p.src)} version={p.src} alt={p.alt || 'The chosen picture'} />
          )}
          <button className="btn small" onClick={() => void chooseAgain()}>{info === 'missing' ? 'Choose the picture again...' : 'Choose another picture...'}</button>
        </div>
        <div className="picture-fields">
          <Field
            label="Description for readers who cannot see the picture"
            hint="Ebook readers read this aloud. Say in a sentence what the picture shows, for example: The harbour at dawn, with three fishing boats."
            error={tried && needsAlt ? 'Write a short description first. The ebook needs one for every picture.' : undefined}
          >
            <textarea className="textarea" rows={3} autoFocus value={p.alt} onChange={(e) => setP({ ...p, alt: e.target.value })} />
          </Field>
          <Field label="Caption (optional)" hint="Printed under the picture.">
            <input className="input" value={p.caption} onChange={(e) => setP({ ...p, caption: e.target.value })} />
          </Field>
          <Field label="Width on the page">
            <Seg<PictureWidth>
              value={p.width}
              onChange={(width) => setP({ ...p, width })}
              options={[
                { value: 'full', label: 'Full width', title: 'As wide as the text' },
                { value: 'three-quarters', label: 'Three quarters', title: 'Three quarters of the width of the text, centred' },
                { value: 'half', label: 'Half', title: 'Half the width of the text, centred' },
              ]}
            />
          </Field>
          {sharp && <div className={`notice ${sharp.ok ? 'ok' : 'warn'} small`}><div className="grow">{sharp.message}</div></div>}
        </div>
      </div>
    </Modal>
  );
}
