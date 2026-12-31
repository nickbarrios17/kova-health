/** Una foto de la cámara, o varias de la galería, como JPEG comprimido. El base64 del selector sale de recomprimir la imagen, sin EXIF ni ubicación. */
import { KovaError } from '@kova/domain';
import * as ImagePicker from 'expo-image-picker';

export interface FotoElegida { jpeg: ArrayBuffer; uri: string }

export async function elegirFotos(fromCamera: boolean): Promise<FotoElegida[]> {
  const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.5, base64: true, allowsEditing: false, exif: false };
  if (fromCamera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
    throw new KovaError('FORBIDDEN', 'Sin permiso de cámara. Podés elegir una foto de la galería.');
  }
  const res = fromCamera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync({ ...opts, allowsMultipleSelection: true, orderedSelection: true, selectionLimit: 10 });
  return (res.assets ?? []).flatMap((a) => (a.base64 ? [{ jpeg: bytesDe(a.base64), uri: a.uri }] : []));
}

function bytesDe(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}
