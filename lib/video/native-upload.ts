/** Sends a file's bytes to an address straight from the phone's storage, without loading it into memory. */
import * as FileSystem from "expo-file-system/legacy";

export async function uploadFileBinary(url: string, uri: string, sizeBytes: number): Promise<{ status: number; body: string }> {
  const res = await FileSystem.uploadAsync(url, uri, {
    httpMethod: "POST",
    uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
    headers: {
      "Content-Length": String(sizeBytes),
      "X-Goog-Upload-Offset": "0",
      "X-Goog-Upload-Command": "upload, finalize",
    },
  });
  return { status: res.status, body: res.body };
}
