/** Keep the downloads local to the browser, separate from the CLI's frame directory. */
export function download(blob: Blob, name: string) {
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = name;
  link.click();
  requestAnimationFrame(() => URL.revokeObjectURL(url));
}

export function record(canvas: HTMLCanvasElement, name: string, done: (saved: boolean) => void) {
  const stream = canvas.captureStream(60);
  const release = () => stream.getTracks().forEach((track) => track.stop());
  try {
    const mimeType = ['video/mp4;codecs=avc1.420034', 'video/webm;codecs=vp9', 'video/webm'].find((type) => MediaRecorder.isTypeSupported(type));
    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: Math.max(16_000_000, 8 * canvas.width * canvas.height) });
    const chunks: Blob[] = [];
    let failed = false;
    recorder.ondataavailable = ({ data }) => { if (data.size) chunks.push(data); };
    recorder.onerror = () => { failed = true; };
    recorder.onstop = () => {
      release();
      const saved = !failed && chunks.length > 0;
      if (saved) download(new Blob(chunks, { type: recorder.mimeType }), name + (recorder.mimeType.startsWith('video/mp4') ? '.mp4' : '.webm'));
      done(saved);
    };
    recorder.start();
    return () => { if (recorder.state !== 'inactive') recorder.stop(); };
  } catch (error) {
    release();
    throw error;
  }
}
