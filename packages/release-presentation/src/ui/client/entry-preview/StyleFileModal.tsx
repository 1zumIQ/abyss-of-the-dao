'use client';

import { CodeViewer, useSourceFacts } from '@daoyuan/ui/code-viewer';

import { EntryModalFrame, type PreviewFrameProps } from './EntryModalFrame';
import styles from './entry-preview.module.css';

/** A style file under its own name, with its path on the code. */
export function StyleFileModal({ path, css, wholeByteLength, ...frame }: PreviewFrameProps & Readonly<{
  path: string;
  css: string;
  /** The file's size, when `css` is only its beginning; there is then nothing whole to copy. */
  wholeByteLength?: number;
}>) {
  const partial = wholeByteLength !== undefined;
  const facts = useSourceFacts('CSS', css, partial ? { byteLength: wholeByteLength, countLines: false } : undefined);
  return (
    <EntryModalFrame {...frame} kind="style" size="code" title={path.slice(path.lastIndexOf('/') + 1)}>
      <CodeViewer className={styles.code} name={path} meta={facts} source={css} copySource={partial ? null : css} language="css" />
    </EntryModalFrame>
  );
}
