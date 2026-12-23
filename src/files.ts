import { useStore } from './store';

/** Open the system file picker for one or more PDFs and import what was chosen. */
export function pickPdfs() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'application/pdf,.pdf';
  input.multiple = true;
  input.style.display = 'none';
  input.addEventListener('change', () => {
    const files = [...(input.files ?? [])];
    input.remove();
    if (files.length) void useStore.getState().importFiles(files);
  });
  // iPadOS only opens the picker for inputs that are in the document.
  document.body.appendChild(input);
  input.click();
}

export function isPdf(file: File) {
  return file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
}

/** Whether this device hands files to other apps through its share sheet: a tablet or a phone that can. */
export const sharesFiles = (file: File) => matchMedia('(pointer: coarse)').matches && !!navigator.canShare?.({ files: [file] });

/** The share sheet was dismissed, which is a choice and not a failure. */
export const isDismissed = (error: unknown) => error instanceof DOMException && error.name === 'AbortError';

/** Put a file in the browser's downloads. */
export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Hand a file to the user: the share sheet on a tablet (the reliable way to save there), otherwise a download. */
export async function saveFile(blob: Blob, name: string): Promise<boolean> {
  const file = new File([blob], name, { type: blob.type });
  if (sharesFiles(file)) {
    try {
      await navigator.share({ files: [file], title: name });
      return true;
    } catch (error) {
      // The share sheet was dismissed: nothing was saved.
      if (isDismissed(error)) return false;
    }
  }
  download(blob, name);
  return true;
}

/** Ask for files of the given type. Resolves with an empty list when nothing was chosen. */
export function pickFile(accept: string, capture?: 'environment'): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = !!capture || accept.includes('image');
    if (capture) input.setAttribute('capture', capture);
    input.style.display = 'none';
    input.addEventListener('change', () => {
      resolve([...(input.files ?? [])]);
      input.remove();
    });
    input.addEventListener('cancel', () => {
      resolve([]);
      input.remove();
    });
    document.body.appendChild(input);
    input.click();
  });
}
