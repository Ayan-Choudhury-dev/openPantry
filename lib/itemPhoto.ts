import * as ImagePicker from 'expo-image-picker';
import { showDialog } from './overlay';

const PHOTO_OPTIONS = {
  mediaTypes: ['images'] as ImagePicker.MediaType[],
  allowsEditing: true,
  aspect: [1, 1] as [number, number],
  quality: 0.7,
};

/** Shoot a square item photo with the camera. Returns null if cancelled/denied. */
export async function takeItemPhoto(): Promise<string | null> {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) {
    showDialog({ title: 'Camera needed', message: 'Allow camera access to photograph an item.', cancelLabel: null });
    return null;
  }
  const result = await ImagePicker.launchCameraAsync(PHOTO_OPTIONS);
  return !result.canceled && result.assets[0] ? result.assets[0].uri : null;
}

/** Pick a square item photo from the gallery. Returns null if cancelled/denied. */
export async function pickItemPhotoFromLibrary(): Promise<string | null> {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) {
    showDialog({ title: 'Permission needed', message: 'Allow photo access to add an item photo.', cancelLabel: null });
    return null;
  }
  const result = await ImagePicker.launchImageLibraryAsync(PHOTO_OPTIONS);
  return !result.canceled && result.assets[0] ? result.assets[0].uri : null;
}
