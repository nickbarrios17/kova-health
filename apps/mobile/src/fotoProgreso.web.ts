/** Web: el selector da el archivo original, así que se redibuja para achicarlo y sacarle el EXIF (ubicación incluida). */
import { KovaError } from '@kova/domain';
import * as ImagePicker from 'expo-image-picker';

const MAX = 1600;

export interface FotoElegida { jpeg: ArrayBuffer; uri: string }

export async function elegirFotos(_fromCamera: boolean): Promise<FotoElegida[]> {
  const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: false, allowsMultipleSelection: true });
  const out: FotoElegida[] = [];
  // De a una: varias fotos grandes abiertas a la vez pueden agotar la memoria del celular.
  for (const a of res.assets ?? []) out.push({ jpeg: await achicar(a.uri), uri: a.uri });
  return out;
}

async function achicar(uri: string): Promise<ArrayBuffer> {
  const img = new window.Image();
  img.src = uri;
  try {
    await img.decode();
  } catch {
    throw new KovaError('INVALID_INPUT', 'No pudimos abrir esa imagen. Probá con una JPG o PNG.');
  }
  const k = Math.min(1, MAX / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.naturalWidth * k);
  canvas.height = Math.round(img.naturalHeight * k);
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', 0.8));
  if (!blob) throw new KovaError('INVALID_INPUT', 'No pudimos abrir esa imagen. Probá con una JPG o PNG.');
  return blob.arrayBuffer();
}
