export function validatePhotoSize(file: File): string | null {
  if (file.size === 0) return 'Choose a photo that is not empty.';
  if (file.size > 5 * 1024 * 1024) return 'Photo must not exceed 5 MiB.';
  return null;
}
