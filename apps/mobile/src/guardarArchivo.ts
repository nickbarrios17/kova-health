/** Guarda un archivo de texto donde la persona elija (Android abre el selector de carpetas). */
import { Directory } from 'expo-file-system';

/** false si cerró el selector sin elegir. */
export async function guardarArchivo(name: string, text: string, mime: string): Promise<boolean> {
  let dir: Directory;
  try {
    dir = await Directory.pickDirectoryAsync();
  } catch (e) {
    if (/cancel/i.test(String((e as Error)?.message ?? e))) return false;
    throw e;
  }
  await dir.createFile(name, mime).write(text);
  return true;
}
