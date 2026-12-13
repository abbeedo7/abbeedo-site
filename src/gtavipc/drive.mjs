// Only the reviewed file ID in the build-time catalog can select a Drive destination.
export function drivePage(file) {
  if (file.delivery || !file.driveId) return null;
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(file.driveId)) throw new Error('Invalid Drive file ID');
  return `https://drive.google.com/file/d/${file.driveId}/view?usp=drivesdk`;
}
