/** Una foto de la cámara o la galería como JPEG comprimido. El base64 del selector sale de recomprimir la imagen, sin EXIF ni ubicación. */
import { KovaError } from '@kova/domain';
import * as ImagePicker from 'expo-image-picker';

export async function elegirFoto(fromCamera: boolean): Promise<ArrayBuffer | null> {
  const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.5, base64: true, allowsEditing: false, exif: false };
  if (fromCamera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
    throw new KovaError('FORBIDDEN', 'Sin permiso de cámara. Podés elegir una foto de la galería.');
  }
  const res = fromCamera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
  const b64 = res.canceled ? null : res.assets[0]?.base64;
  if (!b64) return null;
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}
