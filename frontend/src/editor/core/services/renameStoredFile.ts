import { fileStorage } from "@editor/services/fileStorage";
import { uploadHistoryChain } from "@editor/services/serverStorageUpload";
import type { FileId } from "@editor/types/file";
import type { StirlingFileStub } from "@editor/types/fileContext";

/**
 * Renames a stored file, then its open workspace copy. Storage is written
 * first so a failed write leaves the open copy as it was. Resolves false when
 * storage has no record of the file.
 */
export async function renameStoredFile(
  stub: Pick<StirlingFileStub, "id" | "size" | "lastModified">,
  name: string,
  updateStub: (id: FileId, updates: Partial<StirlingFileStub>) => void,
): Promise<boolean> {
  // quickKey is name|size|lastModified; a stale one would make a re-upload of
  // the original look like a duplicate of the renamed file.
  const quickKey = `${name}|${stub.size}|${stub.lastModified}`;
  const saved = await fileStorage.updateFileMetadata(stub.id, {
    name,
    quickKey,
  });
  if (saved) updateStub(stub.id, { name, quickKey });
  return saved;
}

/**
 * Renames a file from the library. The server record is what every other
 * browser lists, so a server file the user owns is saved back under the new
 * name; if that save fails the old name is put back and the error rethrown.
 */
export async function renameLibraryFile(
  stub: StirlingFileStub,
  name: string,
  updateStub: (id: FileId, updates: Partial<StirlingFileStub>) => void,
): Promise<boolean> {
  const saved = await renameStoredFile(stub, name, updateStub);
  if (
    !saved ||
    stub.remoteStorageId == null ||
    stub.remoteOwnedByCurrentUser === false
  ) {
    return saved;
  }
  try {
    const { updatedAt, chain } = await uploadHistoryChain(
      (stub.originalFileId || stub.id) as FileId,
      stub.remoteStorageId,
    );
    for (const chainStub of chain) {
      updateStub(chainStub.id, { remoteStorageUpdatedAt: updatedAt });
      await fileStorage.updateFileMetadata(chainStub.id, {
        remoteStorageUpdatedAt: updatedAt,
      });
    }
  } catch (error) {
    await renameStoredFile(stub, stub.name, updateStub);
    throw error;
  }
  return true;
}
